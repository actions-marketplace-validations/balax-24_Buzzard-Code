import { useEffect, useMemo, useReducer, useRef } from "react";
import type { Dispatch } from "react";
import { getPrefs } from "./prefs.ts";
import type {
  AgentInfo, ApprovalRequest, Attachment, ChatSummary, ChangedFile, Commit, CustomCommand, EngineEvent, EngineInfo, GateFinished, Mode, Models, ProjectInfo, ShipFinished, Status,
  TaskSummary, TeamFinished, ToolEvent, TrialFinished, Usage, WindowMethod, XrayFinished,
} from "../shared/types";

export interface Message {
  role: "user" | "assistant" | "note";
  text: string;
  tools: ToolEvent[];
  evidence?: string;
  taskId?: string;
  failed?: boolean;
  at?: number; // milliseconds
  seconds?: number;
  model?: string;
  pictures?: string[];
}
export interface Outgoing {
  text: string;
  pictures: Attachment[];
}

export type Check = "xray" | "trial" | "gate" | "team" | "ship";
export type Work = Check | "chat";
export type Screen = Work | "stats" | "findings" | "replay" | "settings";

export interface State {
  engine: EngineInfo | null;
  opening: boolean;
  project: ProjectInfo | null;
  status: Status | null;
  models: Models | null;
  usage: Usage | null;
  agents: AgentInfo[] | null;
  history: TaskSummary[];
  chats: ChatSummary[];
  chatId: string | null;
  queue: Outgoing[]; // sent one after another while Buzzard works
  commands: CustomCommand[];
  changes: { files: ChangedFile[]; more: number } | null;
  commits: Commit[];
  working: Work | null;
  stopping: boolean;
  steps: string[];
  lanes: Record<string, string>; // what each agent of the running trial has printed
  xray: XrayFinished | null;
  trial: TrialFinished | null;
  gate: GateFinished | null;
  team: TeamFinished | null;
  ship: ShipFinished | null;
  used: string | null; // the solution of the last trial that is now in the project
  approval: ApprovalRequest | null;
  messages: Message[];
  live: Message | null;
  problem: string | null;
  console: { text: string; running: boolean };
}

type Loaded = Partial<Pick<State, "project" | "status" | "models" | "usage" | "agents" | "history" | "chats" | "commands" | "changes" | "commits">>;
type Action =
  | { type: "opening" }
  | { type: "opened"; engine: EngineInfo }
  | { type: "loaded"; values: Loaded }
  | { type: "working"; work: Work; message?: string; pictures?: string[] }
  | { type: "queue"; queue: Outgoing[] }
  | { type: "saved"; id: string }
  | { type: "started"; taskId: string }
  | { type: "stopping" }
  | { type: "answered" }
  | { type: "used"; name: string }
  | { type: "chat"; messages: Message[]; id: string | null }
  | { type: "note"; text: string }
  | { type: "problem"; text: string | null }
  | { type: "console"; line: string }
  | { type: "clearConsole" }
  | { type: "event"; event: EngineEvent };

export const initial: State = {
  engine: null, opening: false, project: null, status: null, models: null, usage: null, agents: null, history: [], chats: [], chatId: null, queue: [], commands: [], changes: null,
  commits: [], working: null, stopping: false, steps: [], lanes: {}, xray: null, trial: null, gate: null, team: null, ship: null, used: null, approval: null,
  messages: [], live: null, problem: null, console: { text: "", running: false },
};

const MAX_LANE_CHARACTERS = 20_000;
const MAX_CONSOLE_CHARACTERS = 200_000;
const EDITING_TOOLS = new Set(["file_edit", "file_write", "multi_edit", "apply_patch", "file_move", "lsp_rename", "terminal.execute"]);
export const say = (role: Message["role"], text: string): Message => ({ role, text, tools: [], at: Date.now() });
const idle = { working: null, stopping: false, approval: null } as const;

function onEvent(state: State, event: EngineEvent): State {
  switch (event.method) {
    case "run/delta":
      return state.live ? { ...state, live: { ...state.live, text: state.live.text + event.params.text } } : state;
    case "tool/started":
      // The engine announces a tool when it is chosen, and once more without arguments when it runs
      if (state.live?.tools.some((tool) => tool.tool === event.params.tool && tool.status === "started") && !Object.keys(event.params.arguments ?? {}).length) return state;
      return state.live ? { ...state, live: { ...state.live, tools: [...state.live.tools, { ...event.params, status: "started" }] } } : state;
    case "tool/completed":
    case "tool/failed": {
      if (!state.live) return state;
      const tools = [...state.live.tools];
      const index = tools.findIndex((tool) => tool.tool === event.params.tool && tool.status === "started");
      if (index < 0) return state;
      tools[index] = { ...tools[index], ...event.params, status: event.method === "tool/failed" ? "failed" : "completed" };
      return { ...state, live: { ...state.live, tools } };
    }
    case "run/evidence":
      return state.live ? { ...state, live: { ...state.live, evidence: event.params.report } } : state;
    case "run/finished": {
      const { status, finalAnswer, error, runId } = event.params;
      const live = state.live ?? say("assistant", "");
      const text = finalAnswer || live.text || (status === "cancelled" ? "Stopped." : "");
      const failed = status !== "completed" && status !== "cancelled";
      const why = failed ? `${text ? "\n\n" : ""}${error || `The task ended as "${status}".`}` : "";
      return { ...state, ...idle, live: null, messages: [...state.messages, {
        ...live, text: text + why, failed, taskId: runId || live.taskId, model: state.models?.active || state.engine?.model,
        at: Date.now(), seconds: live.at ? Math.round((Date.now() - live.at) / 1000) : undefined,
        tools: live.tools.map((tool) => (tool.status === "started" ? { ...tool, status: "stopped" as const } : tool)),
      }] };
    }
    case "approval/requested":
      return { ...state, approval: event.params };
    case "check/progress":
      return { ...state, steps: [...state.steps, event.params.text] };
    case "check/agentOutput": {
      const text = (state.lanes[event.params.name] ?? "") + event.params.text;
      return { ...state, lanes: { ...state.lanes, [event.params.name]: text.slice(-MAX_LANE_CHARACTERS) } };
    }
    case "check/finished": {
      const next = { ...state, ...idle };
      if (event.params.status === "failed") next.problem = event.params.error ?? "The check could not finish.";
      if (event.params.status !== "completed") return next;
      return { ...next, [event.params.kind]: event.params, ...(event.params.kind === "trial" ? { used: null } : {}) };
    }
    case "console/output":
      return { ...state, console: { ...state.console, text: (state.console.text + event.params.text).slice(-MAX_CONSOLE_CHARACTERS) } };
    case "console/ended": {
      const code = event.params.code;
      return { ...state, console: { running: false, text: `${state.console.text}${code ? `\n[ended with code ${code}]` : ""}\n` } };
    }
    case "engine/exited":
      return { ...initial, messages: state.messages, queue: state.queue, console: state.console, problem: event.params.message };
  }
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "opening":
      return { ...initial, opening: true };
    case "opened":
      return { ...state, opening: false, engine: action.engine };
    case "loaded":
      return { ...state, ...action.values };
    case "working": {
      const next = { ...state, working: action.work, stopping: false, steps: [], problem: null };
      if (action.work !== "chat") return { ...next, [action.work]: null, ...(action.work === "trial" ? { lanes: {}, used: null } : {}) };
      return { ...next, live: say("assistant", ""), messages: action.message
        ? [...state.messages, { ...say("user", action.message), ...(action.pictures?.length ? { pictures: action.pictures } : {}) }] : state.messages };
    }
    case "started":
      return state.live ? { ...state, live: { ...state.live, taskId: action.taskId } } : state;
    case "queue":
      return { ...state, queue: action.queue };
    case "saved":
      return { ...state, chatId: action.id };
    case "stopping":
      return { ...state, stopping: true, approval: null };
    case "answered":
      return { ...state, approval: null };
    case "used":
      return { ...state, used: action.name };
    case "chat":
      return { ...state, messages: action.messages, chatId: action.id, live: null, queue: [] };
    case "note":
      return { ...state, messages: [...state.messages, say("note", action.text)] };
    case "problem":
      return { ...state, opening: false, ...(action.text && !state.engine ? initial : {}), problem: action.text };
    case "console":
      return { ...state, console: { running: true, text: `${state.console.text}> buzzard ${action.line}\n` } };
    case "clearConsole":
      return { ...state, console: { ...state.console, text: "" } };
    case "event":
      return onEvent(state, action.event);
  }
}

const METHODS = { xray: "check/xray", trial: "check/trial", gate: "check/gate", team: "check/team", ship: "check/ship" } as const;

/** Everything the screens can do. */
function createActions(dispatch: Dispatch<Action>) {
  const problem = (text: string | null) => dispatch({ type: "problem", text });
  /** Asks the engine; a refusal is shown at the top of the window. */
  const request = async <T,>(method: WindowMethod, params: Record<string, unknown> = {}): Promise<T | null> => {
    const answer = await window.buzzard.request<T>(method, params);
    if (answer.ok) return answer.value;
    problem(answer.error);
    return null;
  };
  const load = async (...parts: (keyof Loaded)[]): Promise<void> => {
    const quiet = async <T,>(method: WindowMethod): Promise<T | undefined> => {
      const answer = await window.buzzard.request<T>(method);
      return answer.ok ? answer.value : undefined;
    };
    const loaders: Record<keyof Loaded, () => Promise<Loaded>> = {
      project: async () => ({ project: await quiet<ProjectInfo>("project/info") }),
      status: async () => ({ status: await quiet<Status>("status/get") }),
      models: async () => ({ models: await quiet<Models>("models/list") }),
      usage: async () => ({ usage: await quiet<Usage>("session/usage") }),
      agents: async () => ({ agents: (await quiet<{ agents: AgentInfo[] }>("agents/list"))?.agents }),
      history: async () => ({ history: (await quiet<{ tasks: TaskSummary[] }>("session/history"))?.tasks }),
      chats: async () => ({ chats: (await quiet<{ chats: ChatSummary[] }>("chats/list"))?.chats }),
      commands: async () => ({ commands: (await quiet<{ commands: CustomCommand[] }>("commands/list"))?.commands }),
      changes: async () => ({ changes: (await quiet<State["changes"] & object>("git/changes")) ?? null }),
      commits: async () => ({ commits: (await quiet<{ commits: Commit[] }>("git/log"))?.commits }),
    };
    await Promise.all(parts.map(async (part) => {
      const values = await loaders[part]();
      if (values[part] !== undefined) dispatch({ type: "loaded", values });
    }));
  };
  const start = async (work: Work, method: WindowMethod, params: Record<string, unknown>, message?: string, pictures?: string[]) => {
    dispatch({ type: "working", work, message, pictures });
    const answer = await window.buzzard.request<{ runId: string }>(method, params);
    if (answer.ok) return work === "chat" ? dispatch({ type: "started", taskId: answer.value.runId }) : undefined;
    const failed = { runId: "", status: "failed" as const, error: answer.error };
    dispatch({ type: "event", event: work === "chat" ? { method: "run/finished", params: failed } : { method: "check/finished", params: { ...failed, kind: work } } });
  };
  return {
    request, load, problem,
    note: (text: string) => dispatch({ type: "note", text }),
    open: async (folder: string) => {
      dispatch({ type: "opening" });
      const answer = await window.buzzard.open(folder);
      if (!answer.ok) return problem(answer.error);
      dispatch({ type: "opened", engine: answer.value });
      await load("project", "status", "history", "chats", "commands", "changes", "usage");
      await load("models", "agents", "commits");
    },
    check: (kind: Check, params: Record<string, unknown>) => start(kind, METHODS[kind], params),
    send: (text: string, pictures: string[] = []) =>
      start("chat", "run/start", { goal: text, route: true, ...(pictures.length ? { images: pictures } : {}) }, text, pictures),
    setQueue: (queue: Outgoing[]) => dispatch({ type: "queue", queue }),
    openChat: async (id: string) => {
      const saved = await request<{ id: string; messages: Message[] }>("chats/open", { id });
      if (saved) dispatch({ type: "chat", messages: saved.messages, id: saved.id });
      await load("usage");
    },
    /** Goes back to just before a message and sends it again, changed or not. Files stay as they are now. */
    resend: async (messages: Message[], index: number, id: string | null, text: string) => {
      const kept = messages.slice(0, index);
      const saved = await request<{ id: string }>("chats/save", { ...(id ? { id } : {}), messages: kept, adopt: true });
      if (!saved) return;
      dispatch({ type: "chat", messages: kept, id: saved.id });
      const pictures = messages[index].pictures ?? [];
      await start("chat", "run/start", { goal: text, route: true, ...(pictures.length ? { images: pictures } : {}) }, text, pictures);
    },
    changeChat: async (id: string, change: { title?: string; pinned?: boolean }) => {
      if (await request("chats/change", { id, ...change })) await load("chats");
    },
    deleteChat: async (id: string, open: boolean) => {
      if (!(await request("chats/delete", { id }))) return;
      if (open && (await request("session/clear"))) dispatch({ type: "chat", messages: [], id: null });
      await load("chats");
    },
    resume: (task: TaskSummary) => start("chat", "run/resume", { taskId: task.taskId }, `Continue: ${task.goal || task.taskId}`),
    openTask: async (task: TaskSummary) => {
      const saved = await request<{ messages: { role: "user" | "assistant"; content: string }[] }>("session/open", { taskId: task.taskId });
      if (saved) dispatch({ type: "chat", messages: saved.messages.map((item) => ({ ...say(item.role, item.content), ...(item.role === "assistant" ? { taskId: task.taskId } : {}) })), id: null });
    },
    continueLast: async () => {
      const saved = await request<{ messages: { role: "user" | "assistant"; content: string }[] }>("session/continue");
      if (saved) dispatch({ type: "chat", messages: saved.messages.map((item) => say(item.role, item.content)), id: null });
      return saved?.messages.length ?? 0;
    },
    newChat: async () => {
      if (await request("session/clear")) dispatch({ type: "chat", messages: [], id: null });
      await load("status", "usage");
    },
    stop: () => {
      dispatch({ type: "stopping" });
      void window.buzzard.request("run/cancel");
    },
    answer: (requestId: string, decision: string) => {
      void window.buzzard.request("approval/respond", { requestId, decision });
      dispatch({ type: "answered" });
    },
    useSolution: async (name: string) => {
      if (!(await request("check/useSolution", { name }))) return;
      dispatch({ type: "used", name });
      await load("project", "changes");
    },
    setMode: async (mode: Mode) => {
      if (await request("session/setMode", { mode })) await load("status");
    },
    setAttempts: async (attempts: number) => {
      if (await request("session/setAttempts", { attempts })) await load("status");
    },
    selectModel: async (name: string) => {
      const done = await request("models/select", { name });
      if (done) await load("models", "project", "usage");
      return done !== null;
    },
    console: async (line: string) => {
      dispatch({ type: "console", line: line.replace(/^buzzard(-code)?\s+/, "") });
      const answer = await window.buzzard.runCommand(line);
      if (!answer.ok) {
        dispatch({ type: "event", event: { method: "console/output", params: { text: `${answer.error}\n` } } });
        dispatch({ type: "event", event: { method: "console/ended", params: { code: 0 } } });
      }
    },
  };
}

/** Tells the user outside the window that something is done or waits for them. */
function announce(event: EngineEvent): void {
  if (!getPrefs().notify || document.hasFocus()) return;
  const text = event.method === "approval/requested" ? ["Buzzard asks", "It needs your answer to continue."]
    : event.method === "run/finished" ? ["Buzzard is done", (event.params.finalAnswer || event.params.error || event.params.status).slice(0, 160)]
    : event.method === "check/finished" ? ["The check is done", event.params.error?.slice(0, 160) ?? "Open Buzzard Go to see the result."] : null;
  if (text) new Notification(text[0], { body: text[1] });
}

/** The app's whole state, and everything the screens can do. */
export function useBuzzard() {
  const [state, dispatch] = useReducer(reducer, initial);
  const actions = useMemo(() => createActions(dispatch), []);
  const { load } = actions;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = window.buzzard.onEvent((event) => {
      dispatch({ type: "event", event });
      announce(event);
      if (event.method === "run/finished" || event.method === "check/finished" || event.method === "console/ended") {
        void load("project", "status", "changes", "commits", "history", "usage");
      } else if (event.method === "tool/completed" && EDITING_TOOLS.has(event.params.tool)) {
        clearTimeout(timer); // several edits in a row: look once
        timer = setTimeout(() => void load("changes"), 400);
      }
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [load]);

  // A chat is saved whenever it has grown. One save at a time, so that a new chat gets exactly one file.
  const { messages, chatId } = state;
  const kept = useRef<{ messages: Message[]; id: string | null; busy: Promise<void> }>({ messages: [], id: null, busy: Promise.resolve() });
  useEffect(() => {
    kept.current.id = chatId;
  }, [chatId]);
  useEffect(() => {
    if (messages === kept.current.messages || !messages.some((item) => item.role === "user")) return;
    kept.current.messages = messages;
    kept.current.busy = kept.current.busy.then(async () => {
      if (kept.current.messages !== messages) return; // a newer state is waiting
      const saved = await window.buzzard.request<{ id: string }>("chats/save", { ...(kept.current.id ? { id: kept.current.id } : {}), messages });
      if (!saved.ok || kept.current.messages !== messages) return;
      kept.current.id = saved.value.id;
      dispatch({ type: "saved", id: saved.value.id });
      await load("chats");
    });
  }, [messages, load]);

  // The next waiting message goes out when Buzzard is free, unless the last one failed or was stopped
  const { queue, working } = state;
  const { send, setQueue } = actions;
  useEffect(() => {
    const last = messages.at(-1);
    if (working || !queue.length || !state.engine || last?.failed || last?.text === "Stopped.") return;
    const [next, ...rest] = queue;
    setQueue(rest);
    void send(next.text, next.pictures.map((item) => item.path));
  }, [working, queue, messages, state.engine, send, setQueue]);

  // Files and settings change outside the app, so they are looked at again when the user comes back
  const watching = state.engine !== null && state.working === null;
  useEffect(() => {
    if (!watching) return;
    const look = () => void load("project", "status", "changes", "commits", "commands");
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [watching, load]);

  return { state, clearConsole: () => dispatch({ type: "clearConsole" }), ...actions };
}
export type Buzzard = ReturnType<typeof useBuzzard>;
