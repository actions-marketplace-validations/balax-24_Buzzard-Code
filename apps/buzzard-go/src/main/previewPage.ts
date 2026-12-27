// The previewed page, in a view of its own beside the app. It is a stranger here: no preload, no access to the app, its own cookies.
import { BrowserWindow, dialog, Rectangle, Session, session, shell, WebContentsView } from "electron";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { PreviewSource, PreviewState } from "../shared/types";
import { answers, detect, DevServer, isLocal, serveFolder } from "./preview";

const OFF: PreviewState = { status: "off", kind: "command", address: "", title: "", errors: [], problem: "", log: "", blocked: "" };
const MAX_ERRORS = 20;

export class Preview {
  state: PreviewState = OFF;
  private view: WebContentsView | null = null;
  private server: DevServer | null = null;
  private folder: { close: () => void } | null = null;
  private run = 0; // a stop during a start makes that start end quietly

  constructor(private readonly window: () => BrowserWindow | null, private readonly memory: () => string, private readonly emit: (state: PreviewState) => void) {}

  // -- what was agreed to ------------------------------------------------------------
  private agreed(): Record<string, string> {
    try {
      const saved: unknown = JSON.parse(fs.readFileSync(this.memory(), "utf8"));
      return typeof saved === "object" && saved !== null ? (saved as Record<string, string>) : {};
    } catch {
      return {}; // nothing was agreed to yet
    }
  }

  source(workspace: string): PreviewSource {
    const command = this.agreed()[workspace];
    return typeof command === "string" ? { kind: "command", value: command, note: "" } : detect(workspace);
  }

  /** A box of the system's own, so that nothing shown in the app can answer it. Asked once for each command of a project. */
  private async allowed(workspace: string, command: string): Promise<boolean> {
    const saved = this.agreed();
    if (saved[workspace] === command) return true;
    const window = this.window();
    if (!window) return false;
    const { response } = await dialog.showMessageBox(window, {
      type: "question", title: "Buzzard Go", message: "Start this project's server?", detail: `${command}\n\nin ${workspace}\n\nIt runs as you, on your computer, until you stop the preview.`,
      buttons: ["Start", "Cancel"], defaultId: 1, cancelId: 1, noLink: true,
    });
    if (response !== 0) return false;
    fs.writeFileSync(this.memory(), JSON.stringify({ ...saved, [workspace]: command }, null, 2));
    return true;
  }

  // -- start and stop ----------------------------------------------------------------
  async start(workspace: string, kind: PreviewSource["kind"], value: string): Promise<void> {
    await this.stop();
    const run = ++this.run;
    const current = () => run === this.run;
    try {
      let address = value.trim();
      if (kind === "command") {
        if (!address) throw new Error("Enter the command that starts this project.");
        if (address.length > 1000 || /[\r\n]/.test(address)) throw new Error("Enter one command.");
        if (!(await this.allowed(workspace, address)) || !current()) return;
        this.set({ ...OFF, status: "starting", kind });
        const server = new DevServer((ended) => {
          if (this.server === ended && this.state.status === "running") this.set({ ...this.state, status: "failed", problem: "The server stopped.", log: ended.log });
        });
        this.server = server;
        address = await server.start(address, workspace);
      } else if (kind === "folder") {
        const root = fs.realpathSync(path.resolve(workspace, address)), top = fs.realpathSync(workspace);
        if (root !== top && !root.startsWith(top + path.sep)) throw new Error("This folder is outside the project.");
        const served = await serveFolder(root);
        if (!current()) return served.close();
        this.folder = served;
        address = served.address;
      } else {
        if (!/^\w+:\/\//.test(address)) address = `http://${address}`;
        if (!isLocal(address)) throw new Error("A preview shows only addresses on this computer, such as http://localhost:3000.");
      }
      if (!current()) return;
      this.set({ ...OFF, status: "starting", kind, address });
      if (!(await answers(address))) throw new Error(`Nothing answers at ${address}.`);
      if (!current()) return;
      this.set({ ...this.state, status: "running" });
      await this.open(workspace, address);
    } catch (error) {
      if (!current()) return;
      const log = this.server?.log ?? "";
      await this.close();
      this.set({ ...OFF, status: "failed", kind, problem: error instanceof Error ? error.message : String(error), log });
    }
  }

  async stop(): Promise<void> {
    this.run += 1;
    await this.close();
    if (this.state.status !== "off") this.set(OFF);
  }

  private async close(): Promise<void> {
    const { view, server, folder } = this;
    this.view = this.server = this.folder = null;
    if (view) {
      this.window()?.contentView.removeChildView(view);
      view.webContents.close();
    }
    folder?.close();
    await server?.stop();
  }

  // -- the page ----------------------------------------------------------------------
  private session(workspace: string): Session {
    const own = session.fromPartition(`persist:preview-${createHash("sha256").update(workspace).digest("hex").slice(0, 16)}`);
    own.setPermissionRequestHandler((_page, _permission, answer) => answer(false));
    own.setPermissionCheckHandler(() => false);
    own.removeAllListeners("will-download");
    own.on("will-download", (event) => event.preventDefault());
    return own;
  }

  private async open(workspace: string, address: string): Promise<void> {
    const window = this.window();
    if (!window) return;
    const view = new WebContentsView({ webPreferences: { session: this.session(workspace), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
    this.view = view;
    view.setVisible(false); // until the panel says where
    window.contentView.addChildView(view);
    const page = view.webContents;
    const change = (part: Partial<PreviewState>) => {
      if (this.view === view) this.set({ ...this.state, ...part });
    };
    const stay = (event: { preventDefault: () => void }, url: string) => {
      if (isLocal(url)) return;
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) change({ blocked: url.slice(0, 2000) });
    };
    page.on("will-navigate", (event) => stay(event, event.url));
    page.on("will-redirect", (event) => { if (event.isMainFrame) stay(event, event.url); });
    page.setWindowOpenHandler(({ url }) => {
      if (isLocal(url)) void page.loadURL(url).catch(() => undefined);
      else if (/^https?:\/\//i.test(url)) change({ blocked: url.slice(0, 2000) });
      return { action: "deny" };
    });
    page.on("did-start-navigation", (event) => { if (event.isMainFrame && !event.isSameDocument) change({ errors: [], blocked: "", problem: "" }); });
    page.on("did-navigate", () => change({ address: page.getURL() }));
    page.on("did-navigate-in-page", (_event, url, main) => { if (main) change({ address: url }); });
    page.on("page-title-updated", (_event, title) => change({ title: title.slice(0, 200) }));
    page.on("console-message", ({ level, message }) => {
      const text = message.slice(0, 1000);
      if (level === "error" && !this.state.errors.includes(text)) change({ errors: [...this.state.errors, text].slice(-MAX_ERRORS) });
    });
    page.on("did-fail-load", (_event, code, reason, url, main) => { if (main && code !== -3) change({ problem: `${url} did not load: ${reason}` }); });
    page.on("render-process-gone", (_event, { reason }) => change({ problem: `The page stopped working (${reason}). Reload it.` }));
    await page.loadURL(address).catch(() => undefined); // did-fail-load has said why
  }

  /** Where the panel has room for the page, or null while something else must be on top. */
  place(where: Rectangle | null): void {
    if (!this.view) return;
    if (where) this.view.setBounds(where);
    this.view.setVisible(where !== null);
  }

  async go(where: string): Promise<void> {
    const page = this.view?.webContents;
    if (!page) return;
    if (where === "reload") return page.reload();
    if (where === "back") return page.navigationHistory.canGoBack() ? page.navigationHistory.goBack() : undefined;
    const address = new URL(where, page.getURL() || this.state.address).href;
    if (!isLocal(address)) throw new Error("A preview shows only addresses on this computer.");
    await page.loadURL(address).catch(() => undefined);
  }

  /** Opens the page, or the link that was stopped, in the user's own browser. */
  async outside(link: boolean): Promise<void> {
    const url = link ? this.state.blocked : this.state.address;
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url);
    if (link) this.set({ ...this.state, blocked: "" });
  }

  async picture(): Promise<Buffer> {
    if (!this.view) throw new Error("There is no page to photograph.");
    const image = await this.view.webContents.capturePage();
    if (image.isEmpty()) throw new Error("The page could not be photographed.");
    return image.toPNG();
  }

  private set(state: PreviewState): void {
    this.state = state;
    this.emit(state);
  }
}
