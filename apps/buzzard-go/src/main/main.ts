import { app, BrowserWindow, dialog, ipcMain } from "electron";
import * as path from "path";
import { RuntimeBridge } from "./runtimeBridge";
import { Decision } from "../shared/types";

let mainWindow: BrowserWindow | null = null;
const bridge = new RuntimeBridge();
let currentWorkspace = process.cwd();

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0f1117",
    titleBarStyle: "hiddenInset",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // Forward bridge events to renderer
  bridge.on("delta", (text) => mainWindow?.webContents.send("runtime:delta", text));
  bridge.on("tool_started", (ev) => mainWindow?.webContents.send("runtime:tool_started", ev));
  bridge.on("tool_finished", (ev) => mainWindow?.webContents.send("runtime:tool_finished", ev));
  bridge.on("approval_requested", (req) => mainWindow?.webContents.send("runtime:approval_requested", req));
  bridge.on("evidence", (data) => mainWindow?.webContents.send("runtime:evidence", data));
  bridge.on("run_finished", (ev) => mainWindow?.webContents.send("runtime:run_finished", ev));
  bridge.on("log", (line) => mainWindow?.webContents.send("runtime:log", line));

  // In development, load from Vite dev server if available, otherwise built html
  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// App lifecycle
app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", async () => {
  await bridge.shutdown();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// IPC Handlers
ipcMain.handle("runtime:initialize", async (_event, workspace: string) => {
  currentWorkspace = workspace;
  await bridge.start(workspace);
  return bridge.initialize(workspace);
});

ipcMain.handle("runtime:startRun", async (_event, goal: string, planMode?: boolean, attempts?: number) => {
  return bridge.startRun(goal, planMode, attempts);
});

ipcMain.handle("runtime:cancelRun", async () => {
  return bridge.cancelRun();
});

ipcMain.handle("runtime:respondApproval", async (_event, requestId: string, decision: Decision) => {
  return bridge.respondApproval(requestId, decision);
});

ipcMain.handle("runtime:setPlanMode", async (_event, enabled: boolean) => {
  return bridge.setPlanMode(enabled);
});

ipcMain.handle("runtime:listTasks", async () => {
  return bridge.listTasks();
});

ipcMain.handle("runtime:resumeRun", async (_event, taskId: string) => {
  return bridge.resumeRun(taskId);
});

ipcMain.handle("runtime:importSession", async (_event, sourceType: any, filePath: string) => {
  return bridge.importSession(sourceType, filePath, currentWorkspace);
});

// Native file / folder pickers
ipcMain.handle("dialog:selectDirectory", async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle("dialog:selectFile", async (_event, filters) => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: filters || [
      { name: "Transcripts & Exports", extensions: ["jsonl", "json", "txt"] },
      { name: "All Files", extensions: ["*"] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});
