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
  unfinished?: boolean;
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
  examples: XrayExample[];
}
export interface XrayExample {
  call: string;
  before: string;
  after: string;
  source: string;
  code: string | null;
  before_code: string | null;
  after_code: string | null;
}
/** A test written from a chosen answer. */
export interface Pin {
  path: string;
  test: string;
  passes: boolean;
  already: boolean;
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
  differences: { first: string; second: string; status: XrayResult["status"]; inputs?: number; note: string; findings: XrayFinding[] }[];
  answers: { witness: string; accused: string; test: string; outcome: "agrees" | "contradicts" | "not_comparable" }[];
  contradictions: { test: string; witness: string; contradicted_by: string[]; ruling: "upheld" | "disputed" | "overruled"; message: string }[];
}

export interface GateResult {
  passed: boolean;
  message: string;
  base: string;
  head: string;
}
export interface GateFinished extends CheckEnd {
  kind: "gate";
  result?: GateResult;
  text?: string;
}
export interface ShipFinished extends CheckEnd {
  kind: "ship";
  result?: { passed: boolean; message: string; changedAnswers: number };
  text?: string;
}
export interface ShipStatus {
  branch: string;
  default: string;
  remote: string;
  base: string; // what the commits are compared with
  github: string; // "owner/name", or empty
  files: { path: string; private: boolean }[];
  commits: { id: string; subject: string }[];
  unsent: number;
  pushed: boolean;
  author: string;
  proof: { passed: boolean; current: boolean; text: string } | null;
}
export interface ShipGithub {
  ready: boolean;
  reason: "" | "none" | "missing" | "signedOut";
  pullRequest: string | null;
}
export interface TeamFinished extends CheckEnd {
  kind: "team";
  result?: { applied: boolean; error?: string | null };
  text?: string;
}

export interface ModelSource {
  id: string;
  name: string;
  needsKey: boolean;
  hasKey: boolean;
  endpoint: string;
  editableEndpoint: boolean;
  defaultModel: string;
  help: string;
}
export interface Models {
  active: string;
  activeSource: string;
  available: string[];
  problem: string;
  backups: string[];
  backupSpecs: string[];
  sources: ModelSource[];
}
export type Mode = "ask" | "edits" | "plan";
export interface Usage {
  requests: number;
  sent: number;
  received: number;
  cachedPercent: number | null;
  estimated: boolean;
  costUsd: number | null;
  budgetUsd: number | null;
  contextWindow: number | null;
  contextPercent: number | null;
  messages: number;
}
export interface Status {
  docker: boolean;
  mcp: { name: string; connected: boolean; detail: string }[];
  hooks: number;
  hookProblem: string;
  allowed: string[];
  scope: string[];
  killSwitch: boolean;
  files: { id: string; name: string; path: string; exists: boolean; template: string }[];
  mode: Mode;
  attempts: number;
}
export interface ChangedFile {
  path: string;
  added: number;
  removed: number;
  new: boolean;
  patch: string;
}
export interface Commit {
  id: string;
  author: string;
  when: string;
  subject: string;
}
export interface DoctorReport {
  verdict: "PASS" | "WARN" | "FAIL";
  checks: { name: string; status: "PASS" | "WARN" | "FAIL"; message: string; fix: string; category: string; required: boolean }[];
}
export interface ToolInfo {
  name: string;
  description: string;
  category: string;
  asks: boolean;
}
export interface CustomCommand {
  name: string;
  description: string;
  source: string;
  text: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  pinned: boolean;
  updated: number;
  messages: number;
  snippet: string;
}
export type ReplyStyle = "default" | "short" | "detailed" | "teach" | "plain";
export interface Instructions {
  own: string;
  ownPath: string;
  project: string;
  projectFile: string;
  projectExists: boolean;
  limit: number;
  style: ReplyStyle;
  language: string;
}
/** Limits for one task; `work` counts tokens. */
export interface Limits {
  usd: number | null;
  minutes: number | null;
  work: number | null;
  turns: number | null;
}
export interface PermissionRule {
  effect: "allow" | "ask" | "deny";
  tool: string;
  argument: string;
  pattern: string;
}
export interface Permissions {
  mode: "default" | "ask" | "accept_edits_ask_commands";
  rules: PermissionRule[];
  problem: string;
}
export interface McpServer {
  name: string;
  address: string;
  variables: string[];
  connected: boolean;
  problem: string;
  tools: string[];
}
export interface StatsShare {
  name: string;
  count: number;
  work: number;
  cost: number;
}
export interface Stats {
  days: { date: string; count: number; work: number; cost: number }[];
  total: { count: number; tasks: number; completed: number; judged: number; verified: number; requests: number; sent: number; received: number; cached: number; seconds: number; found: number; cost: number | null };
  kinds: Record<string, number>;
  models: StatsShare[];
  projects: StatsShare[];
  streak: { current: number; longest: number };
  activeDays: number;
  project: string;
}
/** A file that goes along with a message: a picture, or a file to mention. */
export interface Attachment {
  path: string;
  picture: boolean;
  preview?: string;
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
  | { method: "check/finished"; params: XrayFinished | TrialFinished | GateFinished | TeamFinished | ShipFinished }
  | { method: "engine/exited"; params: { message: string } }
  | { method: "console/output"; params: { text: string } }
  | { method: "console/ended"; params: { code: number | null } };

/** Requests the window may send. The main process refuses anything else. */
export const WINDOW_METHODS = [
  "project/info", "agents/list", "check/xray", "check/trial", "check/useSolution", "check/pin",
  "check/gate", "check/team", "check/ship", "ship/status", "ship/github", "ship/draft", "ship/commit", "ship/push", "ship/pullRequest", "run/start", "run/cancel", "run/resume", "approval/respond", "edit/undo",
  "models/list", "models/select", "models/setup", "models/test", "models/failoverTest",
  "session/setMode", "session/setAttempts", "session/usage", "session/compact", "session/clear", "session/continue", "session/history", "session/open",
  "git/changes", "git/log", "files/find", "memory/list", "memory/add", "memory/forget", "memory/clear", "memory/setEnabled",
  "commands/list", "tools/list", "status/get", "doctor/run", "scope/set", "killSwitch/set", "security/readiness", "ollama/status", "surface/import", "findings/classify", "findings/list", "http/replay",
  "chats/list", "chats/open", "chats/save", "chats/change", "chats/delete", "stats/get", "instructions/get", "instructions/save", "personal/set",
  "limits/get", "limits/set", "permissions/get", "permissions/save", "mcp/list", "mcp/save", "commands/save",
  "checkpoint/listTask", "checkpoint/restoreTask",
] as const;
export type WindowMethod = (typeof WINDOW_METHODS)[number];

/** A result of `security/readiness`: which external security tools are present. */
export type ReadinessTool = { name: string; purpose: string; install: string; present: boolean };
export type ReadinessGroup = {
  key: string;
  title: string;
  summary: string;
  labOnly: boolean;
  tools: ReadinessTool[];
  present: number;
  total: number;
  ready: boolean;
};
export type ReadinessSandbox = { dockerCli: boolean; dockerActive: boolean; imageBuilt: boolean; image: string };
export type ReadinessStep = { title: string; detail: string; link: string; command: string };
/** A result of `ollama/status`: local Ollama reachability and installed models. */
export type OllamaModel = { name: string; tools: boolean };
export type OllamaRecommended = { name: string; note: string; pull: string };
export type OllamaStatus = {
  reachable: boolean;
  host: string;
  installed: OllamaModel[];
  recommended: OllamaRecommended[];
  toolCapable: number;
};

/** A result of `http/replay`: the response to a replayed request. */
export type ReplayResult =
  | { status: number; reason: string; elapsedMs: number; headers: Record<string, string>; bodyLength: number; bodyPreview: string; truncated: boolean }
  | { error: string };

/** A result of `findings/list`: stored findings scored and classified, worst first. */
export type Cvss = { score: number; severity: string; vector: string };
export type FindingRow = {
  id: string;
  title: string;
  severity: string;
  asset: string;
  impact: string;
  remediation: string;
  evidenceCount: number;
  session: string;
  target: string;
  cvss: Cvss;
  owasp: string;
  cwe: string;
};
export type FindingsList = { findings: FindingRow[] };

/** A result of `surface/import`: endpoints and hosts parsed from a HAR/Postman/OpenAPI file. */
export type SurfaceEndpoint = { method: string; url: string; host: string; path: string; query: string[]; headers: string[]; hasAuth: boolean; body: string[] };
export type Surface = { format: string; count: number; truncated: boolean; endpoints: SurfaceEndpoint[]; hosts: string[] } | { error: string };

export type Readiness = {
  groups: ReadinessGroup[];
  readyCoreGroups: number;
  coreGroups: number;
  anyReady: boolean;
  sandbox: ReadinessSandbox | null;
  sandboxReady: boolean;
  effectiveReady: boolean;
  setup: ReadinessStep[];
  windowsNote: string;
};

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string };

export type UpdateState =
  | { status: "off" | "idle" | "checking" | "current" | "failed" }
  | { status: "downloading"; version: string; percent: number }
  | { status: "ready"; version: string };

/** How a preview is started: a command of the project, a folder with a finished page, or an address that is already running. */
export interface PreviewSource {
  kind: "command" | "folder" | "address";
  value: string;
  note: string;
}
export interface PreviewState {
  status: "off" | "starting" | "running" | "failed";
  kind: PreviewSource["kind"];
  address: string;
  title: string;
  errors: string[]; // from the page's console
  problem: string;
  log: string; // the end of what the server printed, when it failed
  blocked: string; // a link out of the project that was not followed
}

export interface BuzzardApi {
  open: (workspace: string) => Promise<Reply<EngineInfo>>;
  request: <T>(method: WindowMethod, params?: Record<string, unknown>) => Promise<Reply<T>>;
  onEvent: (callback: (event: EngineEvent) => void) => () => void;
  recentProjects: () => Promise<string[]>;
  chooseProject: () => Promise<string | null>;
  chooseTranscript: () => Promise<string | null>;
  importSession: (source: ImportSource, file: string) => Promise<Reply<string>>;
  openReport: (path: string) => Promise<void>;
  openSettingsFile: (id: string) => Promise<Reply<null>>;
  openInEditor: (file: string) => Promise<Reply<null>>;
  openHelp: (url: string) => Promise<void>;
  setLook(theme: "dark" | "light" | "system", zoom: number): void;
  attach: (name: string, data: ArrayBuffer) => Promise<Reply<Attachment>>;
  chooseAttachments: () => Promise<Reply<Attachment[]>>;
  exportChat: (text: string) => Promise<Reply<string | null>>;
  runCommand: (line: string) => Promise<Reply<null>>;
  stopCommand: () => Promise<void>;
  previewSource: () => Promise<Reply<PreviewSource>>;
  previewState: () => Promise<PreviewState>;
  onPreview: (callback: (state: PreviewState) => void) => () => void;
  startPreview: (kind: PreviewSource["kind"], value: string) => Promise<Reply<null>>;
  stopPreview: () => Promise<void>;
  placePreview: (where: { x: number; y: number; width: number; height: number } | null) => void;
  goPreview: (where: string) => Promise<Reply<null>>;
  previewOutside: (link: boolean) => Promise<void>;
  previewPicture: () => Promise<Reply<Attachment>>;
  updateState: () => Promise<UpdateState>;
  onUpdate: (callback: (state: UpdateState) => void) => () => void;
  setAutoUpdate: (on: boolean) => void;
  checkUpdate: () => Promise<void>;
  installUpdate: () => Promise<Reply<null>>;
}

declare global {
  /** From package.json, filled in by Vite. */
  const __APP_VERSION__: string;
  interface Window {
    buzzard: BuzzardApi;
  }
}
