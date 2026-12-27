import { contextBridge, ipcRenderer, IpcRendererEvent, webFrame } from "electron";
import type { BuzzardApi, EngineEvent, UpdateState } from "../shared/types";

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
  openSettingsFile: (id) => ipcRenderer.invoke("settings:open", id),
  openInEditor: (file) => ipcRenderer.invoke("file:open", file),
  openHelp: (url) => ipcRenderer.invoke("help:open", url),
  setLook: (theme, zoom) => {
    webFrame.setZoomFactor(Math.min(Math.max(zoom, 0.75), 1.5));
    void ipcRenderer.invoke("window:look", theme, zoom);
  },
  attach: (name, data) => ipcRenderer.invoke("attach:add", name, data),
  chooseAttachments: () => ipcRenderer.invoke("attach:choose"),
  exportChat: (text) => ipcRenderer.invoke("chat:export", text),
  runCommand: (line) => ipcRenderer.invoke("console:run", line),
  stopCommand: () => ipcRenderer.invoke("console:stop"),
  updateState: () => ipcRenderer.invoke("update:state"),
  onUpdate: (callback) => {
    const listener = (_event: IpcRendererEvent, state: UpdateState) => callback(state);
    ipcRenderer.on("update:changed", listener);
    return () => ipcRenderer.removeListener("update:changed", listener);
  },
  setAutoUpdate: (on) => void ipcRenderer.invoke("update:automatic", on),
  checkUpdate: () => ipcRenderer.invoke("update:check"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
};

contextBridge.exposeInMainWorld("buzzard", api);
