import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell } from "electron";
import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { EngineEvent, ImportSource, Reply, WINDOW_METHODS } from "../shared/types";
import { Engine, findEngine } from "./engine";

const MAX_RECENT = 8;
const IMPORT_SOURCES: ImportSource[] = ["claude", "codex", "antigravity", "chatgpt"];
const REPOSITORY = path.resolve(__dirname, "../../../..");

let window: BrowserWindow | null = null;
let workspace = "";
let closing = false;
const reports = new Set<string>(); // only reports the engine itself wrote may be opened

const program = () => findEngine(process.resourcesPath, REPOSITORY);
const engine = new Engine(program, (event: EngineEvent) => {
  if (event.method === "check/finished" && event.params.report) reports.add(event.params.report);
  if (event.method === "approval/requested" || event.method === "check/finished" || event.method === "run/finished") {
    if (window && !window.isFocused()) window.flashFrame(true);
  }
  window?.webContents.send("engine:event", event);
});

// --- recent projects ----------------------------------------------------------------------------

const recentFile = () => path.join(app.getPath("userData"), "recent-projects.json");

function recentProjects(): string[] {
  try {
    const saved: unknown = JSON.parse(fs.readFileSync(recentFile(), "utf8"));
    return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string" && fs.existsSync(item)) : [];
  } catch {
    return []; // nothing saved yet, or an unreadable file: start with an empty list
  }
}

function remember(project: string): void {
  const list = [project, ...recentProjects().filter((item) => item !== project)].slice(0, MAX_RECENT);
  try {
    fs.writeFileSync(recentFile(), JSON.stringify(list, null, 2));
  } catch (error) {
    console.warn("The list of recent projects could not be saved", error);
  }
}

// --- requests from the window -------------------------------------------------------------------

async function reply<T>(work: () => Promise<T>): Promise<Reply<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

ipcMain.handle("project:open", (_event, folder: unknown) =>
  reply(async () => {
    if (typeof folder !== "string" || !path.isAbsolute(folder) || !fs.existsSync(folder)) throw new Error("This folder does not exist any more.");
    const info = await engine.open(folder);
    workspace = info.workspace;
    remember(folder);
    return info;
  }));

ipcMain.handle("engine:request", (_event, method: unknown, params: unknown) =>
  reply(async () => {
    if (!(WINDOW_METHODS as readonly unknown[]).includes(method)) throw new Error("Unknown request.");
    return engine.request(method as string, (params ?? {}) as Record<string, unknown>);
  }));

ipcMain.handle("project:recent", () => recentProjects());

ipcMain.handle("project:choose", async () => {
  if (!window) return null;
  const chosen = await dialog.showOpenDialog(window, { title: "Open a project", properties: ["openDirectory"] });
  return chosen.canceled ? null : chosen.filePaths[0] ?? null;
});

ipcMain.handle("session:choose", async () => {
  if (!window) return null;
  const chosen = await dialog.showOpenDialog(window, {
    title: "Choose a saved session", properties: ["openFile"], filters: [{ name: "Sessions", extensions: ["jsonl", "json"] }],
  });
  return chosen.canceled ? null : chosen.filePaths[0] ?? null;
});

ipcMain.handle("session:import", (_event, source: ImportSource, file: unknown) =>
  reply(async () => {
    if (!IMPORT_SOURCES.includes(source) || typeof file !== "string" || !fs.existsSync(file)) throw new Error("Choose a saved session first.");
    if (!workspace) throw new Error("Open a project first.");
    return engine.importSession(source, file, workspace);
  }));

ipcMain.handle("report:open", async (_event, file: unknown) => {
  if (typeof file === "string" && reports.has(file)) await shell.openPath(file);
});

ipcMain.handle("model:setup", () => {
  // Setup asks for keys in its own terminal window, so that they never pass through this app's window
  const { command, args } = program();
  const line = [command, ...args, "setup"].map((part) => `"${part}"`).join(" ");
  if (process.platform === "win32") {
    spawn("cmd.exe", ["/d", "/s", "/c", `"start "Buzzard setup" ${line}"`], { windowsVerbatimArguments: true, windowsHide: true });
  }
});

// --- window -------------------------------------------------------------------------------------

function createWindow(): void {
  window = new BrowserWindow({
    width: 1240,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: "Buzzard Go",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0e0d14" : "#f3f3f6",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.once("ready-to-show", () => {
    if (process.env.BUZZARD_GO_TEST) { // drawn, but off the screen and without taking the focus
      window?.setPosition(-4000, 0);
      window?.showInactive();
    } else window?.show();
  });
  window.on("focus", () => window?.flashFrame(false));
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => {
    if (event.url !== window?.webContents.getURL()) event.preventDefault(); // only a reload is allowed
  });
  window.on("closed", () => (window = null));
  void window.loadFile(path.join(__dirname, "../renderer/index.html"));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void app.whenReady().then(() => {
    if (process.platform !== "darwin") Menu.setApplicationMenu(null);
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (event) => {
    if (closing) return;
    event.preventDefault(); // the engine removes its temporary copies of the project first
    closing = true;
    void engine.close().finally(() => app.quit());
  });
}
