import { contextBridge, ipcRenderer, IpcRendererEvent } from "electron";
import type { BuzzardApi, EngineEvent } from "../shared/types";

const api: BuzzardApi = {
  open: (workspace) => ipcRenderer.invoke("project:open", workspace),
  request: (method, params) => ipcRenderer.invoke("engine:request", method, params),
  onEvent: (callback) => {
    const listener = (_event: IpcRendererEvent, event: EngineEvent) => callback(event);
    ipcRenderer.on("engine:event", listener);
    return () => ipcRenderer.removeListener("engine:event", listener);
  },
  recentProjects: () => ipcRenderer.invoke("project:recent"),
  chooseProject: () => ipcRenderer.invoke("project:choose"),
  chooseTranscript: () => ipcRenderer.invoke("session:choose"),
  importSession: (source, file) => ipcRenderer.invoke("session:import", source, file),
  openReport: (path) => ipcRenderer.invoke("report:open", path),
  openModelSetup: () => ipcRenderer.invoke("model:setup"),
};

contextBridge.exposeInMainWorld("buzzard", api);
