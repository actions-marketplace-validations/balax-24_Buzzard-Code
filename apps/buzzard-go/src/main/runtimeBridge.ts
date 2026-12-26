import { ChildProcessWithoutNullStreams, spawn } from "child_process";
import { EventEmitter } from "events";
import * as path from "path";
import * as fs from "fs";
import { ApprovalRequest, Decision, RunFinishedEvent, TaskSummary, ToolEvent } from "../shared/types";

interface Pending {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class RuntimeBridge extends EventEmitter {
  private process?: ChildProcessWithoutNullStreams;
  private nextId = 0;
  private readonly pending = new Map<number, Pending>();
  private buffer = "";
  private currentWorkspace: string = "";

  public isRunning(): boolean {
    return this.process !== null && this.process !== undefined && !this.process.killed;
  }

  private resolveEngineCommand(): { command: string; args: string[] } {
    // 1. Packaged frozen binary alongside the electron app
    const appDir = path.dirname(process.execPath);
    const candidateExe = path.join(appDir, "resources", "engine", "buzzard.exe");
    if (fs.existsSync(candidateExe)) {
      return { command: candidateExe, args: ["serve", "--stdio"] };
    }

    // 2. Local repo virtualenv in development
    const repoRoot = path.resolve(__dirname, "../../../..");
    const venvPython = path.join(repoRoot, ".venv", "Scripts", "python.exe");
    if (fs.existsSync(venvPython)) {
      return {
        command: venvPython,
        args: ["-m", "cli.main", "serve", "--stdio"],
      };
    }

    // 3. Fallback to PATH
    return { command: "buzzard", args: ["serve", "--stdio"] };
  }

  public async start(workspace: string): Promise<void> {
    if (this.isRunning()) {
      await this.shutdown();
    }

    this.currentWorkspace = workspace;
    const { command, args } = this.resolveEngineCommand();

    return new Promise((resolve, reject) => {
      const isWindows = process.platform === "win32";
      const needsShell = isWindows && !/\.exe$/i.test(command);

      const child = spawn(command, args, {
        cwd: workspace,
        env: { ...process.env, PYTHONUNBUFFERED: "1" },
        shell: needsShell,
        windowsHide: true,
      });

      this.process = child;
      let started = false;

      child.once("spawn", () => {
        started = true;
        resolve();
      });

      child.once("error", (err) => {
        if (!started) reject(err);
        this.emit("exit", -1);
      });

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => this.handleStdout(chunk));

      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        for (const line of chunk.split(/\r?\n/)) {
          if (line.trim()) this.emit("log", line);
        }
      });

      child.once("exit", (code) => {
        this.process = undefined;
        this.emit("exit", code);
      });
    });
  }

  private handleStdout(chunk: string): void {
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line);
        this.dispatchMessage(msg);
      } catch (e) {
        this.emit("log", `JSON parse error: ${line}`);
      }
    }
  }

  private dispatchMessage(msg: any): void {
    if (typeof msg.id === "number") {
      const p = this.pending.get(msg.id);
      if (p) {
        clearTimeout(p.timer);
        this.pending.delete(msg.id);
        if (msg.error) {
          p.reject(new Error(`[${msg.error.code}] ${msg.error.message}`));
        } else {
          p.resolve(msg.result);
        }
      }
      return;
    }

    // Notification from runtime
    const method = msg.method;
    const params = msg.params || {};

    switch (method) {
      case "run/delta":
        this.emit("delta", params.text || "");
        break;
      case "tool/started":
        this.emit("tool_started", {
          runId: params.runId,
          tool: params.tool,
          arguments: params.arguments,
          status: "started",
        } as ToolEvent);
        break;
      case "tool/completed":
        this.emit("tool_finished", {
          runId: params.runId,
          tool: params.tool,
          durationMs: params.durationMs,
          exitCode: params.exitCode,
          preview: params.preview,
          status: "completed",
        } as ToolEvent);
        break;
      case "tool/failed":
        this.emit("tool_finished", {
          runId: params.runId,
          tool: params.tool,
          durationMs: params.durationMs,
          exitCode: params.exitCode,
          preview: params.preview,
          status: "failed",
        } as ToolEvent);
        break;
      case "approval/requested":
        this.emit("approval_requested", {
          requestId: params.requestId,
          tool: params.tool,
          arguments: params.arguments,
          riskClass: params.riskClass,
          canAllowForSession: params.canAllowForSession,
        } as ApprovalRequest);
        break;
      case "run/evidence":
        this.emit("evidence", {
          runId: params.runId,
          report: params.report,
        });
        break;
      case "run/finished":
        this.emit("run_finished", {
          runId: params.runId,
          status: params.status,
          finalAnswer: params.finalAnswer,
          error: params.error,
          metrics: params.metrics,
        } as RunFinishedEvent);
        break;
    }
  }

  public request<T = any>(method: string, params: Record<string, unknown> = {}, timeoutMs = 60000): Promise<T> {
    if (!this.process || !this.process.stdin.writable) {
      return Promise.reject(new Error("Engine runtime is not running."));
    }

    return new Promise((resolve, reject) => {
      this.nextId += 1;
      const id = this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RPC request '${method}' timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      const line = JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
      this.process!.stdin.write(line);
    });
  }

  public async initialize(workspace: string): Promise<any> {
    return this.request("initialize", {
      protocolVersion: "1.0",
      workspace,
    });
  }

  public async startRun(goal: string, planMode = false, attempts = 1): Promise<string> {
    const res = await this.request<{ runId: string }>("run/start", {
      goal,
      planMode,
      attempts,
    });
    return res.runId;
  }

  public async cancelRun(): Promise<boolean> {
    const res = await this.request<{ cancelled: boolean }>("run/cancel");
    return res.cancelled;
  }

  public async respondApproval(requestId: string, decision: Decision): Promise<boolean> {
    const res = await this.request<{ accepted: boolean }>("approval/respond", {
      requestId,
      decision,
    });
    return res.accepted;
  }

  public async setPlanMode(enabled: boolean): Promise<boolean> {
    const res = await this.request<{ planMode: boolean }>("session/setPlanMode", {
      enabled,
    });
    return res.planMode;
  }

  public async listTasks(): Promise<TaskSummary[]> {
    const res = await this.request<{ tasks: TaskSummary[] }>("task/list");
    return res.tasks;
  }

  public async resumeRun(taskId: string): Promise<string> {
    const res = await this.request<{ runId: string }>("run/resume", {
      taskId,
    });
    return res.runId;
  }

  public async shutdown(): Promise<void> {
    if (this.process) {
      try {
        await this.request("shutdown", {}, 3000);
      } catch (e) {
        // Force kill if graceful shutdown fails
      }
      try {
        this.process.kill();
      } catch (e) {}
      this.process = undefined;
    }
  }

  // Cross-Agent Session Importer execution
  public async importSession(
    sourceType: "claude" | "codex" | "antigravity" | "chatgpt",
    filePath: string,
    workspace: string
  ): Promise<{ success: boolean; sessionId?: string; error?: string }> {
    const { command } = this.resolveEngineCommand();
    return new Promise((resolve) => {
      const args = ["-m", "cli.main", "import", sourceType, filePath, "-w", workspace];
      const child = spawn(command, args, {
        cwd: workspace,
        windowsHide: true,
      });

      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d.toString()));
      child.stderr.on("data", (d) => (stderr += d.toString()));

      child.on("close", (code) => {
        if (code === 0) {
          resolve({ success: true, sessionId: stdout.trim() });
        } else {
          resolve({ success: false, error: stderr || stdout });
        }
      });
    });
  }
}
