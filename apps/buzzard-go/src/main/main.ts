import { app, BrowserWindow, dialog, ipcMain, Menu, MenuItemConstructorOptions, nativeTheme, screen, shell } from "electron";
import { execFile, spawn } from "child_process";
import { autoUpdater } from "electron-updater";
import * as fs from "fs";
import * as path from "path";
import { EngineEvent, ImportSource, Reply, Status, WINDOW_METHODS } from "../shared/types";
import { BAR_HEIGHT, colours, isTheme, MIN_HEIGHT, MIN_WIDTH, reachable, readWindow, SavedWindow, writeWindow } from "./appearance";
import { addAttachment, attachFile } from "./attachments";
import { CommandRunner } from "./console";
import { Engine, findEngine } from "./engine";
import { Preview } from "./previewPage";
import { Updates } from "./updates";

const MAX_RECENT = 8;
const IMPORT_SOURCES: ImportSource[] = ["claude", "codex", "antigravity", "chatgpt"];
const REPOSITORY = path.resolve(__dirname, "../../../..");

const APP_ID = "com.buzzard.go"; // the appId in package.json: Windows finds the shortcut, its icon and its name by it
const testing = Boolean(process.env.BUZZARD_GO_TEST);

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
const runner = new CommandRunner(program,
  (text) => window?.webContents.send("engine:event", { method: "console/output", params: { text } }),
  (code) => window?.webContents.send("engine:event", { method: "console/ended", params: { code } }));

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
    await preview.stop();
    const info = await engine.open(folder);
    workspace = info.workspace;
    remember(folder);
    return info;
  }));

/** These wait for other programs or a server. */
const SLOW = new Set(["models/test", "doctor/run", "models/list", "ship/github", "ship/draft", "ship/commit", "ship/push", "ship/pullRequest"]);
const pages = new Set<string>(); // the pull requests that the engine itself named may be opened

ipcMain.handle("engine:request", (_event, method: unknown, params: unknown) =>
  reply(async () => {
    if (!(WINDOW_METHODS as readonly unknown[]).includes(method)) throw new Error("Unknown request.");
    const slow = SLOW.has(method as string);
    const value = await engine.request(method as string, (params ?? {}) as Record<string, unknown>, slow ? 180_000 : 60_000);
    if (method === "ship/github" || method === "ship/pullRequest") {
      const { url, pullRequest } = value as { url?: string; pullRequest?: string | null };
      for (const page of [url, pullRequest]) if (page && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(pull\/\d+$|compare\/)/.test(page)) pages.add(page);
    }
    return value;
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

ipcMain.handle("settings:open", (_event, id: unknown) =>
  reply(async () => {
    const { files } = await engine.request<Status>("status/get"); // the engine decides which files these are
    const file = files.find((item) => item.id === id);
    if (!file) throw new Error("Unknown settings file.");
    if (!fs.existsSync(file.path)) {
      fs.mkdirSync(path.dirname(file.path), { recursive: true });
      fs.writeFileSync(file.path, file.template, { flag: "wx" });
    }
    await openAsText(file.path);
    return null;
  }));

ipcMain.handle("file:open", (_event, file: unknown) =>
  reply(async () => {
    if (typeof file !== "string" || !workspace) throw new Error("No file was chosen.");
    const target = fs.realpathSync(path.resolve(workspace, file));
    if (!target.startsWith(fs.realpathSync(workspace) + path.sep)) throw new Error("This file is outside the project.");
    await openAsText(target);
    return null;
  }));

/** Opens a file in an editor. Never through its file type, which would run scripts and programs. */
async function openAsText(file: string): Promise<void> {
  if (process.platform === "win32") {
    const code = await new Promise<boolean>((resolve) => {
      execFile("where", ["code.cmd"], { windowsHide: true }, (error) => resolve(!error));
    });
    if (code) await shell.openExternal(`vscode://file/${encodeURI(file.replace(/\\/g, "/"))}`);
    else spawn("notepad.exe", [file], { detached: true, stdio: "ignore" }).unref();
  } else shell.showItemInFolder(file);
}

const HELP_PAGES = ["https://openrouter.ai/", "https://console.anthropic.com", "https://platform.openai.com/", "https://aistudio.google.com/",
  "https://dev.meta.ai", "https://ollama.com/", "https://balax-24.github.io/Buzzard-Code/", "https://github.com/balax-24",
  "https://balaharish.is-a.dev", "https://www.linkedin.com/in/balah4rish-saravanan"];
ipcMain.handle("help:open", async (_event, url: unknown) => {
  if (typeof url === "string" && (pages.has(url) || HELP_PAGES.some((page) => url.startsWith(page)))) await shell.openExternal(url);
});

ipcMain.handle("attach:add", (_event, name: unknown, data: unknown) =>
  reply(async () => {
    if (!workspace) throw new Error("Open a project first.");
    if (typeof name !== "string" || !(data instanceof ArrayBuffer)) throw new Error("This file cannot be attached.");
    return addAttachment(workspace, name, Buffer.from(data));
  }));

ipcMain.handle("attach:choose", () =>
  reply(async () => {
    if (!window || !workspace) return [];
    const chosen = await dialog.showOpenDialog(window, { title: "Attach files", defaultPath: workspace, properties: ["openFile", "multiSelections"] });
    return chosen.canceled ? [] : chosen.filePaths.map((file) => attachFile(workspace, file));
  }));

ipcMain.handle("chat:export", (_event, text: unknown) =>
  reply(async () => {
    if (typeof text !== "string" || !window) return null;
    const chosen = await dialog.showSaveDialog(window, { title: "Save this chat", defaultPath: "buzzard-chat.md", filters: [{ name: "Markdown", extensions: ["md"] }] });
    if (chosen.canceled || !chosen.filePath) return null;
    fs.writeFileSync(chosen.filePath, text, "utf8");
    return chosen.filePath;
  }));

ipcMain.handle("console:run", (_event, line: unknown) =>
  reply(async () => {
    if (typeof line !== "string" || line.length > 8000) throw new Error("Type a command.");
    if (!workspace) throw new Error("Open a project first.");
    runner.start(line, workspace);
    return null;
  }));
ipcMain.handle("console:stop", () => runner.stop());

// --- preview ------------------------------------------------------------------------------------

const preview = new Preview(() => window, () => path.join(app.getPath("userData"), "preview-commands.json"), (state) => window?.webContents.send("preview:changed", state));
const inProject = (): string => {
  if (!workspace) throw new Error("Open a project first.");
  return workspace;
};
ipcMain.handle("preview:source", () => reply(async () => preview.source(inProject())));
ipcMain.handle("preview:state", () => preview.state);
ipcMain.handle("preview:start", (_event, kind: unknown, value: unknown) =>
  reply(async () => {
    if ((kind !== "command" && kind !== "folder" && kind !== "address") || typeof value !== "string") throw new Error("Choose what to show.");
    await preview.start(inProject(), kind, value);
    return null;
  }));
ipcMain.handle("preview:stop", () => preview.stop());
ipcMain.on("preview:place", (_event, where: unknown) => {
  const box = where as { x: number; y: number; width: number; height: number } | null;
  if (!box) return preview.place(null);
  const [x, y, width, height] = [box.x, box.y, box.width, box.height].map((value) => Math.round(Number(value) * zoom));
  if ([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0) preview.place({ x, y, width, height });
});
ipcMain.handle("preview:go", (_event, where: unknown) =>
  reply(async () => {
    if (typeof where !== "string" || where.length > 2000) throw new Error("Enter an address.");
    await preview.go(where);
    return null;
  }));
ipcMain.handle("preview:outside", (_event, link: unknown) => preview.outside(link === true));
ipcMain.handle("preview:picture", () => reply(async () => addAttachment(inProject(), "page.png", await preview.picture())));

// --- updates ------------------------------------------------------------------------------------

const updates = new Updates(app.isPackaged && process.platform === "win32" ? autoUpdater : null, (state) => window?.webContents.send("update:changed", state));
ipcMain.handle("update:state", () => updates.state);
ipcMain.handle("update:automatic", (_event, on: unknown) => updates.setAutomatic(on === true));
ipcMain.handle("update:check", () => updates.check(true));
ipcMain.handle("update:install", () =>
  reply(async () => {
    if (updates.state.status !== "ready") throw new Error("There is no downloaded update.");
    runner.stop();
    await Promise.all([preview.stop(), engine.close()]); // the installer replaces the engine's files
    closing = true;
    updates.install();
    return null;
  }));

// --- window -------------------------------------------------------------------------------------

const windowFile = () => path.join(app.getPath("userData"), "window.json");
let look: SavedWindow = { maximized: false, theme: "dark" };
let zoom = 1;

/** On Windows the app draws its own title bar; the system adds only the three buttons, in the app's colours. */
const ownBar = process.platform === "win32";
const overlay = () => ({ ...colours(nativeTheme.shouldUseDarkColors), height: Math.round(BAR_HEIGHT * zoom) - 1 });
function paint(): void {
  if (!window) return;
  window.setBackgroundColor(colours(nativeTheme.shouldUseDarkColors).color);
  if (ownBar) window.setTitleBarOverlay(overlay());
}
nativeTheme.on("updated", paint);

ipcMain.handle("window:look", (_event, theme: unknown, factor: unknown) => {
  if (!isTheme(theme) || typeof factor !== "number" || !(factor >= 0.75 && factor <= 1.5)) return;
  look = { ...look, theme };
  zoom = factor;
  nativeTheme.themeSource = theme;
  paint();
});

/** The usual menu of a right click: spelling, and cut, copy and paste. */
function showMenu(params: Electron.ContextMenuParams): void {
  const { editFlags: can, isEditable, misspelledWord, dictionarySuggestions, selectionText } = params;
  const items: MenuItemConstructorOptions[] = [];
  if (isEditable && misspelledWord) {
    for (const word of dictionarySuggestions.slice(0, 4)) items.push({ label: word, click: () => window?.webContents.replaceMisspelling(word) });
    if (items.length) items.push({ type: "separator" });
  }
  if (isEditable) items.push({ role: "undo", enabled: can.canUndo }, { role: "redo", enabled: can.canRedo }, { type: "separator" }, { role: "cut", enabled: can.canCut });
  if (isEditable || selectionText.trim()) items.push({ role: "copy", enabled: can.canCopy });
  if (isEditable) items.push({ role: "paste", enabled: can.canPaste }, { type: "separator" }, { role: "selectAll", enabled: can.canSelectAll });
  if (items.length && window) Menu.buildFromTemplate(items).popup({ window });
}

function createWindow(): void {
  look = readWindow(windowFile());
  nativeTheme.themeSource = look.theme;
  const place = reachable(look.bounds, screen.getAllDisplays().map((display) => display.workArea));
  window = new BrowserWindow({
    width: 1360,
    height: 880,
    ...place,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    skipTaskbar: testing,
    title: "Buzzard Go",
    icon: app.isPackaged ? undefined : path.join(REPOSITORY, "apps/buzzard-go/resources/icon.ico"), // the packaged program contains it
    backgroundColor: colours(nativeTheme.shouldUseDarkColors).color,
    ...(ownBar ? { titleBarStyle: "hidden" as const, titleBarOverlay: overlay() } : {}),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.once("ready-to-show", () => {
    if (testing) { // drawn, but off the screen and without taking the focus
      window?.setPosition(-4000, 0);
      window?.showInactive();
    } else if (look.maximized) window?.maximize();
    else window?.show();
  });
  window.on("close", () => {
    if (window && !testing) writeWindow(windowFile(), { ...look, bounds: window.getNormalBounds(), maximized: window.isMaximized() });
  });
  window.webContents.on("context-menu", (_event, params) => showMenu(params));
  window.webContents.on("did-start-navigation", () => preview.place(null)); // a reload: the panel places it again
  window.on("focus", () => window?.flashFrame(false));
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => {
    if (event.url !== window?.webContents.getURL()) event.preventDefault(); // only a reload is allowed
  });
  window.on("closed", () => (window = null));
  void window.loadFile(path.join(__dirname, "../renderer/index.html"));
}

app.setAppUserModelId(APP_ID);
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
    runner.stop();
    void Promise.all([preview.stop(), engine.close()]).finally(() => app.quit());
  });
}
