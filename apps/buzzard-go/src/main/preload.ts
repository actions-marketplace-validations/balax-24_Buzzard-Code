import { contextBridge, ipcRenderer } from "electron";
import { ApprovalRequest, BuzzardElectronAPI, Decision, RunFinishedEvent, TaskSummary, ToolEvent } from "../shared/types";

const api: BuzzardElectronAPI = {
  initialize: (workspace: string) => ipcRenderer.invoke("runtime:initialize", workspace),
  startRun: (goal: string, planMode?: boolean, attempts?: number) =>
    ipcRenderer.invoke("runtime:startRun", goal, planMode, attempts),
  cancelRun: () => ipcRenderer.invoke("runtime:cancelRun"),
  respondApproval: (requestId: string, decision: Decision) =>
    ipcRenderer.invoke("runtime:respondApproval", requestId, decision),
  setPlanMode: (enabled: boolean) => ipcRenderer.invoke("runtime:setPlanMode", enabled),
  listTasks: () => ipcRenderer.invoke("runtime:listTasks"),
  resumeRun: (taskId: string) => ipcRenderer.invoke("runtime:resumeRun", taskId),

  importSession: (sourceType: "claude" | "codex" | "antigravity" | "chatgpt", filePath: string) =>
    ipcRenderer.invoke("runtime:importSession", sourceType, filePath),

  selectDirectory: () => ipcRenderer.invoke("dialog:selectDirectory"),
  selectFile: (filters) => ipcRenderer.invoke("dialog:selectFile", filters),

  onDelta: (callback: (text: string) => void) => {
    const subscription = (_event: any, text: string) => callback(text);
    ipcRenderer.on("runtime:delta", subscription);
    return () => ipcRenderer.removeListener("runtime:delta", subscription);
  },

  onToolStarted: (callback: (event: ToolEvent) => void) => {
    const subscription = (_event: any, event: ToolEvent) => callback(event);
    ipcRenderer.on("runtime:tool_started", subscription);
    return () => ipcRenderer.removeListener("runtime:tool_started", subscription);
  },

  onToolFinished: (callback: (event: ToolEvent) => void) => {
    const subscription = (_event: any, event: ToolEvent) => callback(event);
    ipcRenderer.on("runtime:tool_finished", subscription);
    return () => ipcRenderer.removeListener("runtime:tool_finished", subscription);
  },

  onApprovalRequested: (callback: (request: ApprovalRequest) => void) => {
    const subscription = (_event: any, req: ApprovalRequest) => callback(req);
    ipcRenderer.on("runtime:approval_requested", subscription);
    return () => ipcRenderer.removeListener("runtime:approval_requested", subscription);
  },

  onEvidence: (callback: (data: { runId: string; report: string }) => void) => {
    const subscription = (_event: any, data: { runId: string; report: string }) => callback(data);
    ipcRenderer.on("runtime:evidence", subscription);
    return () => ipcRenderer.removeListener("runtime:evidence", subscription);
  },

  onRunFinished: (callback: (event: RunFinishedEvent) => void) => {
    const subscription = (_event: any, event: RunFinishedEvent) => callback(event);
    ipcRenderer.on("runtime:run_finished", subscription);
    return () => ipcRenderer.removeListener("runtime:run_finished", subscription);
  },

  onLog: (callback: (line: string) => void) => {
    const subscription = (_event: any, line: string) => callback(line);
    ipcRenderer.on("runtime:log", subscription);
    return () => ipcRenderer.removeListener("runtime:log", subscription);
  },
};

contextBridge.exposeInMainWorld("buzzard", api);
