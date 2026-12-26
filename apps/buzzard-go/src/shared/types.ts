export interface ApprovalRequest {
  requestId: string;
  tool: string;
  arguments: Record<string, unknown>;
  riskClass: string;
  canAllowForSession: boolean;
}

export type Decision = "allow" | "allow_session" | "deny";

export interface TaskSummary {
  taskId: string;
  status: string;
  turn: number;
  goal: string;
  updatedAt: string;
}

export interface ToolEvent {
  runId: string;
  tool: string;
  arguments?: Record<string, unknown>;
  durationMs?: number;
  exitCode?: number;
  preview?: string;
  status: "started" | "completed" | "failed";
}

export interface RunFinishedEvent {
  runId: string;
  status: "completed" | "failed" | "cancelled" | "blocked";
  finalAnswer?: string;
  error?: string;
  metrics?: {
    modelCalls?: number;
    turns?: number;
    inputCount?: number;
    outputCount?: number;
    elapsedSeconds?: number;
    costUsd?: number | null;
  };
}

export interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
  tools?: ToolEvent[];
  evidence?: string;
}

export interface BuzzardElectronAPI {
  // Runtime methods
  initialize: (workspace: string) => Promise<{
    protocolVersion: string;
    model: string;
    provider: string;
    workspace: string;
  }>;
  startRun: (goal: string, planMode?: boolean, attempts?: number) => Promise<string>;
  cancelRun: () => Promise<boolean>;
  respondApproval: (requestId: string, decision: Decision) => Promise<boolean>;
  setPlanMode: (enabled: boolean) => Promise<boolean>;
  listTasks: () => Promise<TaskSummary[]>;
  resumeRun: (taskId: string) => Promise<string>;

  // Session Importers
  importSession: (sourceType: "claude" | "codex" | "antigravity" | "chatgpt", filePath: string) => Promise<{
    success: boolean;
    sessionId?: string;
    title?: string;
    messageCount?: number;
    error?: string;
  }>;

  // Native Dialogs
  selectDirectory: () => Promise<string | null>;
  selectFile: (filters?: { name: string; extensions: string[] }[]) => Promise<string | null>;

  // Event Listeners from Main to Renderer
  onDelta: (callback: (text: string) => void) => () => void;
  onToolStarted: (callback: (event: ToolEvent) => void) => () => void;
  onToolFinished: (callback: (event: ToolEvent) => void) => () => void;
  onApprovalRequested: (callback: (request: ApprovalRequest) => void) => () => void;
  onEvidence: (callback: (data: { runId: string; report: string }) => void) => () => void;
  onRunFinished: (callback: (event: RunFinishedEvent) => void) => () => void;
  onLog: (callback: (line: string) => void) => () => void;
}

declare global {
  interface Window {
    buzzard: BuzzardElectronAPI;
  }
}
