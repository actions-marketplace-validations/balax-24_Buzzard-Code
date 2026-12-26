import { useCallback, useEffect, useReducer } from "react";
import type {
  AgentInfo, ApprovalRequest, EngineEvent, EngineInfo, ProjectInfo, TaskSummary, ToolEvent, TrialFinished, XrayFinished,
} from "../shared/types";

export interface Message {
  role: "user" | "assistant";
  text: string;
  tools: ToolEvent[];
  evidence?: string;
}

export type Work = "xray" | "trial" | "chat";

export interface State {
  engine: EngineInfo | null;
  opening: boolean;
  project: ProjectInfo | null;
  agents: AgentInfo[] | null;
  tasks: TaskSummary[];
  working: Work | null;
  stopping: boolean;
  steps: string[];
  lanes: Record<string, string>; // what each agent of the running trial has printed
  xray: XrayFinished | null;
  trial: TrialFinished | null;
  used: string | null; // the solution of the last trial that is now in the project
  approval: ApprovalRequest | null;
  messages: Message[];
  live: Message | null;
  planMode: boolean;
  problem: string | null;
}

type Action =
  | { type: "opening" }
  | { type: "opened"; engine: EngineInfo }
  | { type: "loaded"; project?: ProjectInfo; agents?: AgentInfo[]; tasks?: TaskSummary[] }
  | { type: "working"; work: Work; message?: string }
  | { type: "stopping" }
  | { type: "answered" }
  | { type: "used"; name: string }
  | { type: "planMode"; enabled: boolean }
  | { type: "newChat" }
  | { type: "problem"; text: string | null }
  | { type: "event"; event: EngineEvent };

export const initial: State = {
  engine: null, opening: false, project: null, agents: null, tasks: [], working: null, stopping: false, steps: [], lanes: {}, xray: null,
  trial: null, used: null, approval: null, messages: [], live: null, planMode: false, problem: null,
};

const MAX_LANE_CHARACTERS = 20_000;
const emptyReply = (): Message => ({ role: "assistant", text: "", tools: [] });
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
      const { status, finalAnswer, error } = event.params;
      const live = state.live ?? emptyReply();
      const text = finalAnswer || live.text || (status === "cancelled" ? "Stopped." : "");
      const failed = status === "completed" || status === "cancelled" ? "" : `${text ? "\n\n" : ""}${error || `The task ended as "${status}".`}`;
      return { ...state, ...idle, live: null, messages: [...state.messages, {
        ...live, text: text + failed, tools: live.tools.map((tool) => (tool.status === "started" ? { ...tool, status: "stopped" as const } : tool)),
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
      return event.params.kind === "xray" ? { ...next, xray: event.params } : { ...next, trial: event.params, used: null };
    }
    case "engine/exited":
      return { ...initial, messages: state.messages, problem: event.params.message };
  }
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "opening":
      return { ...initial, opening: true };
    case "opened":
      return { ...state, opening: false, engine: action.engine };
    case "loaded": {
      const { type: _type, ...loaded } = action;
      return { ...state, ...loaded };
    }
    case "working": {
      const next = { ...state, working: action.work, stopping: false, steps: [], problem: null };
      if (action.work === "xray") return { ...next, xray: null };
      if (action.work === "trial") return { ...next, trial: null, lanes: {}, used: null };
      const asked: Message[] = action.message ? [{ role: "user", text: action.message, tools: [] }] : [];
      return { ...next, live: emptyReply(), messages: [...state.messages, ...asked] };
    }
    case "stopping":
      return { ...state, stopping: true, approval: null };
    case "answered":
      return { ...state, approval: null };
    case "used":
      return { ...state, used: action.name };
    case "planMode":
      return { ...state, planMode: action.enabled };
    case "newChat":
      return { ...state, messages: [], live: null };
    case "problem":
      return { ...state, opening: false, ...(action.text && !state.engine ? initial : {}), problem: action.text };
    case "event":
      return onEvent(state, action.event);
  }
}

/** The app's whole state, and everything the screens can do. */
export function useBuzzard() {
  const [state, dispatch] = useReducer(reducer, initial);

  const refresh = useCallback(async () => {
    const [project, tasks] = await Promise.all([
      window.buzzard.request<ProjectInfo>("project/info"), window.buzzard.request<{ tasks: TaskSummary[] }>("task/list"),
    ]);
    dispatch({ type: "loaded", ...(project.ok ? { project: project.value } : {}), ...(tasks.ok ? { tasks: tasks.value.tasks } : {}) });
  }, []);

  const loadAgents = useCallback(async () => {
    const answer = await window.buzzard.request<{ agents: AgentInfo[] }>("agents/list");
    if (answer.ok) dispatch({ type: "loaded", agents: answer.value.agents });
  }, []);

  useEffect(() => window.buzzard.onEvent((event) => {
    dispatch({ type: "event", event });
    if (event.method === "run/finished" || event.method === "check/finished") void refresh();
  }), [refresh]);

  // Files change outside the app, so the project is looked at again when the user comes back
  useEffect(() => {
    const look = () => void (state.engine && !state.working && refresh());
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [state.engine, state.working, refresh]);

  const open = useCallback(async (folder: string) => {
    dispatch({ type: "opening" });
    const answer = await window.buzzard.open(folder);
    if (!answer.ok) return dispatch({ type: "problem", text: answer.error });
    dispatch({ type: "opened", engine: answer.value });
    await refresh();
    await loadAgents();
  }, [refresh, loadAgents]);

  const start = useCallback(async (work: Work, method: "check/xray" | "check/trial" | "run/start" | "run/resume",
                                   params: Record<string, unknown>, message?: string) => {
    dispatch({ type: "working", work, message });
    const answer = await window.buzzard.request(method, params);
    if (answer.ok) return;
    if (work === "chat") dispatch({ type: "event", event: { method: "run/finished", params: { runId: "", status: "failed", error: answer.error } } });
    else dispatch({ type: "event", event: { method: "check/finished", params: { runId: "", kind: work, status: "failed", error: answer.error } } });
  }, []);

  const ask = useCallback(async <T,>(method: Parameters<typeof window.buzzard.request>[0], params: Record<string, unknown>, done: (value: T) => Action) => {
    const answer = await window.buzzard.request<T>(method, params);
    dispatch(answer.ok ? done(answer.value) : { type: "problem", text: answer.error });
    return answer.ok;
  }, []);

  return {
    state, open, refresh, loadAgents, start,
    stop: () => {
      dispatch({ type: "stopping" });
      void window.buzzard.request("run/cancel");
    },
    decide: (decision: string) => {
      if (state.approval) void window.buzzard.request("approval/respond", { requestId: state.approval.requestId, decision });
      dispatch({ type: "answered" });
    },
    useSolution: async (name: string) => {
      if (await ask("check/useSolution", { name }, () => ({ type: "used", name }))) await refresh();
    },
    setPlanMode: (enabled: boolean) => ask<{ planMode: boolean }>("session/setPlanMode", { enabled }, (value) => ({ type: "planMode", enabled: value.planMode })),
    newChat: () => dispatch({ type: "newChat" }),
    setProblem: (text: string | null) => dispatch({ type: "problem", text }),
  };
}
export type Buzzard = ReturnType<typeof useBuzzard>;
