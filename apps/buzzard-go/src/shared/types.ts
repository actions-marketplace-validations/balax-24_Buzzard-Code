// What the engine (`buzzard serve --stdio`) sends and accepts. See docs/architecture/RUNTIME_PROTOCOL.md.

export type Decision = "allow" | "allow_session" | "deny";
export type ImportSource = "claude" | "codex" | "antigravity" | "chatgpt";

export interface EngineInfo {
  workspace: string;
  model: string;
  provider: string;
}

export interface ProjectInfo {
  git: boolean;
  repository: boolean;
  python: boolean;
  branch: string;
  branches: string[];
  changedFiles: string[];
  testCommand: string;
  modelConfigured: boolean;
}

export interface AgentInfo {
  name: string;
  installed: boolean;
  signedIn: boolean | null;
  advice: string;
}

export interface ApprovalRequest {
  requestId: string;
  tool: string;
  arguments: Record<string, unknown>;
  riskClass: string;
  canAllowForSession: boolean;
}

export interface TaskSummary {
  taskId: string;
  status: string;
  turn: number;
  goal: string;
  updatedAt: string;
}

export interface ToolEvent {
  tool: string;
  arguments?: Record<string, unknown>;
  durationMs?: number;
  exitCode?: number;
  preview?: string;
  status: "started" | "completed" | "failed" | "stopped";
}

export interface XrayFinding {
  path: string;
  qualname: string;
  line: number;
  changed: boolean;
  because: string;
  inputs: number;
  different: number;
  different_in_tests: number;
  condition: string;
  examples: { call: string; before: string; after: string; source: string }[];
}

export interface XrayResult {
  status: "different" | "same" | "not_checked";
  inputs: number;
  before: string;
  after: string;
  note: string;
  seconds: number;
  change: string;
  findings: XrayFinding[];
  skipped: { path: string; qualname: string; reason: string }[];
}

export interface Contestant {
  name: string;
  error: string;
  cleared: boolean;
  charges: string[];
  changed_files: string[];
  changed_lines: number;
  proving_tests: number;
  coverage_percent: number | null;
  seconds: number;
}

export interface TrialResult {
  verdict: "winner" | "hung_jury" | "no_winner";
  winner: string | null;
  reason: string;
  task: string;
  cross_examined: boolean;
  cross_examination_note: string;
  seconds: number;
  contestants: Contestant[];
  answers: { witness: string; accused: string; test: string; outcome: "agrees" | "contradicts" | "not_comparable" }[];
  contradictions: { test: string; witness: string; contradicted_by: string[]; ruling: "upheld" | "disputed" | "overruled"; message: string }[];
}

interface CheckEnd {
  runId: string;
  status: "completed" | "failed" | "cancelled";
  error?: string;
  report?: string;
}
export interface XrayFinished extends CheckEnd {
  kind: "xray";
  result?: XrayResult;
}
export interface TrialFinished extends CheckEnd {
  kind: "trial";
  result?: TrialResult;
  usable?: string[];
  patches?: Record<string, string>;
}

export interface RunFinished {
  runId: string;
  status: string;
  finalAnswer?: string;
  error?: string;
}

export type EngineEvent =
  | { method: "run/delta"; params: { text: string } }
  | { method: "tool/started" | "tool/completed" | "tool/failed"; params: Omit<ToolEvent, "status"> }
  | { method: "approval/requested"; params: ApprovalRequest }
  | { method: "run/evidence"; params: { report: string } }
  | { method: "run/finished"; params: RunFinished }
  | { method: "check/progress"; params: { runId: string; text: string } }
  | { method: "check/agentOutput"; params: { name: string; text: string } }
  | { method: "check/finished"; params: XrayFinished | TrialFinished }
  | { method: "engine/exited"; params: { message: string } };

/** Requests the window may send. The main process refuses anything else. */
export const WINDOW_METHODS = [
  "project/info", "agents/list", "check/xray", "check/trial", "check/useSolution",
  "run/start", "run/cancel", "run/resume", "task/list", "approval/respond", "session/setPlanMode",
] as const;
export type WindowMethod = (typeof WINDOW_METHODS)[number];

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string };

export interface BuzzardApi {
  open: (workspace: string) => Promise<Reply<EngineInfo>>;
  request: <T>(method: WindowMethod, params?: Record<string, unknown>) => Promise<Reply<T>>;
  onEvent: (callback: (event: EngineEvent) => void) => () => void;
  recentProjects: () => Promise<string[]>;
  chooseProject: () => Promise<string | null>;
  chooseTranscript: () => Promise<string | null>;
  importSession: (source: ImportSource, file: string) => Promise<Reply<string>>;
  openReport: (path: string) => Promise<void>;
  openModelSetup: () => Promise<void>;
}

declare global {
  interface Window {
    buzzard: BuzzardApi;
  }
}
