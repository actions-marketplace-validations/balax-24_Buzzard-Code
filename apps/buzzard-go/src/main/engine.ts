import { ChildProcessWithoutNullStreams, execFile, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { EngineEvent, EngineInfo } from "../shared/types";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer?: NodeJS.Timeout;
}

export interface EngineProgram {
  command: string;
  args: string[];
  cwd?: string;
}

/** The engine inside the installed app, or the repository's own Python during development. */
export function findEngine(resources: string, repository: string): EngineProgram {
  const packaged = path.join(resources, "engine", process.platform === "win32" ? "buzzard.exe" : "buzzard");
  if (fs.existsSync(packaged)) return { command: packaged, args: [] };
  const python = path.join(repository, ".venv", ...(process.platform === "win32" ? ["Scripts", "python.exe"] : ["bin", "python"]));
  if (fs.existsSync(python)) return { command: python, args: ["-P", "-m", "cli.main"] };
  throw new Error("Buzzard's engine is missing from this installation. Please install Buzzard Go again.");
}

/**
 * One engine process for one project, spoken to over its stdin and stdout. There is no network port.
 * Opening another project starts a new process, because the engine fixes its project at the start.
 */
export class Engine {
  private child?: ChildProcessWithoutNullStreams;
  private nextId = 0;
  private buffer = "";
  private lastErrors: string[] = [];
  private readonly pending = new Map<number, Pending>();

  constructor(private readonly program: () => EngineProgram, private readonly emit: (event: EngineEvent) => void) {}

  async open(workspace: string): Promise<EngineInfo> {
    await this.close();
    const { command, args } = this.program();
    const child = spawn(command, [...args, "serve", "--stdio"], {
      cwd: workspace,
      env: { ...process.env, PYTHONUNBUFFERED: "1" },
      windowsHide: true,
    });
    this.child = child;
    this.buffer = "";
    this.lastErrors = [];
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => this.read(chunk));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      this.lastErrors = [...this.lastErrors, ...chunk.split(/\r?\n/).filter((line) => line.trim())].slice(-5);
    });
    child.stdin.on("error", () => undefined); // the exit handler below reports a broken pipe
    const ended = (reason: string): void => {
      if (this.child !== child) return; // closed on purpose, or already replaced
      this.child = undefined;
      this.rejectAll(reason);
      this.emit({ method: "engine/exited", params: { message: reason } });
    };
    child.once("error", (error) => ended(`Buzzard's engine could not start: ${error.message}`));
    child.once("exit", (code) => ended(`Buzzard's engine stopped (code ${code}). ${this.lastErrors.at(-1) ?? ""}`.trim()));
    return this.request<EngineInfo>("initialize", { protocolVersion: "1.0", workspace }, 90_000);
  }

  request<T>(method: string, params: Record<string, unknown> = {}, timeoutMs = 60_000): Promise<T> {
    const child = this.child;
    if (!child) return Promise.reject(new Error("No project is open."));
    return new Promise<T>((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Buzzard's engine did not answer in time."));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }

  /** Lets the engine stop a running task and remove its temporary copies, then makes sure it is gone. */
  async close(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = undefined;
    this.rejectAll("The project was closed.");
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => child.kill(), 12_000);
      child.once("exit", () => {
        clearTimeout(force);
        resolve();
      });
      child.stdin.end();
    });
  }

  importSession(source: string, file: string, workspace: string): Promise<string> {
    const { command, args } = this.program();
    return new Promise((resolve, reject) => {
      execFile(command, [...args, "import", source, file, "--workspace", workspace],
        { windowsHide: true, timeout: 120_000, encoding: "utf8", env: { ...process.env, PYTHONUTF8: "1", COLUMNS: "400" } },
        (error, stdout, stderr) => {
          const session = /session:\s+(\S+)/.exec(stdout)?.[1];
          if (session) resolve(session);
          else reject(new Error((stderr || stdout || error?.message || "The session could not be read.").trim().slice(-400)));
        });
    });
  }

  private read(chunk: string): void {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let message: { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message: string } };
      try {
        message = JSON.parse(line);
      } catch {
        continue; // not a protocol message
      }
      if (typeof message.id === "number") {
        const waiting = this.pending.get(message.id);
        this.pending.delete(message.id);
        clearTimeout(waiting?.timer);
        if (message.error) waiting?.reject(new Error(message.error.message));
        else waiting?.resolve(message.result);
      } else if (message.method) {
        this.emit({ method: message.method, params: message.params ?? {} } as EngineEvent);
      }
    }
  }

  private rejectAll(reason: string): void {
    for (const waiting of this.pending.values()) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error(reason));
    }
    this.pending.clear();
  }
}
