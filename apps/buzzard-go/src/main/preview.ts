// What a preview shows: the project's own development server, or a folder with a finished page. The page itself is in previewPage.ts.
import { ChildProcess, execFile, spawn } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import type { PreviewSource } from "../shared/types";

const FOLDERS = ["", "public", "dist", "build", "site", "www", "docs"];
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8", ".mp4": "video/mp4",
};
const MAX_LOG = 20_000;

/** How this project is most likely shown. The user sees and can change it before anything runs. */
export function detect(workspace: string): PreviewSource {
  try {
    const { scripts = {} } = JSON.parse(fs.readFileSync(path.join(workspace, "package.json"), "utf8")) as { scripts?: Record<string, unknown> };
    const script = ["dev", "start", "serve"].find((name) => typeof scripts[name] === "string");
    if (script) {
      const has = (file: string) => fs.existsSync(path.join(workspace, file));
      const manager = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lock") || has("bun.lockb") ? "bun" : "npm";
      return { kind: "command", value: `${manager} run ${script}`, note: has("node_modules") ? "" : `Its packages are not installed yet. Run ${manager} install first.` };
    }
  } catch {
    // no package.json, or one that cannot be read: look further
  }
  if (fs.existsSync(path.join(workspace, "manage.py"))) return { kind: "command", value: "python manage.py runserver", note: "" };
  const folder = FOLDERS.find((name) => fs.existsSync(path.join(workspace, name, "index.html")));
  return folder === undefined ? { kind: "command", value: "", note: "" } : { kind: "folder", value: folder, note: "" };
}

/** Only this computer: a preview never shows the internet. */
export function isLocal(address: string): boolean {
  try {
    const { protocol, hostname, username, password } = new URL(address);
    return /^https?:$/.test(protocol) && !username && !password
      && (hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(hostname));
  } catch {
    return false;
  }
}

// eslint-disable-next-line no-control-regex
export const plain = (text: string): string => text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");

/** The address that a development server printed. */
export function findAddress(log: string): string | null {
  const found = /https?:\/\/(?:localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1?\])(?::\d+)?(?![\w@-]|\.\w)(?:\/[^\s"'<>)\]]*)?/i.exec(log)?.[0];
  if (!found) return null;
  const address = found.replace(/0\.0\.0\.0|\[::\]/, "localhost").replace(/[.,;]+$/, "");
  return isLocal(address) ? address : null;
}

/** The project's own command, with everything it starts. */
export class DevServer {
  log = "";
  private child?: ChildProcess;

  constructor(private readonly ended: (server: DevServer) => void) {}

  /** Resolves with the address once the server prints it. */
  start(command: string, workspace: string, wait = 90_000): Promise<string> {
    const env: NodeJS.ProcessEnv = { ...process.env, BROWSER: "none", PYTHONUNBUFFERED: "1" };
    for (const name of Object.keys(env)) if (name.startsWith("ELECTRON_")) delete env[name];
    const child = spawn(command, { cwd: workspace, shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32", env });
    this.child = child;
    return new Promise((resolve, reject) => {
      const fail = (reason: string) => reject(new Error(reason));
      const timer = setTimeout(() => fail("The command runs, but it printed no address. If you know it, enter the address instead."), wait);
      for (const stream of [child.stdout, child.stderr]) {
        stream.setEncoding("utf8");
        stream.on("data", (text: string) => {
          this.log = (this.log + plain(text)).slice(-MAX_LOG);
          const complete = this.log.slice(0, this.log.lastIndexOf("\n") + 1); // an address may arrive in two pieces
          const address = findAddress(complete);
          if (address) {
            clearTimeout(timer);
            resolve(address);
          }
        });
      }
      child.once("error", (error) => fail(error.message));
      child.once("close", (code) => {
        clearTimeout(timer);
        if (this.child === child) {
          this.child = undefined;
          this.ended(this);
        }
        fail(`The command ended${code === null ? "" : ` with code ${code}`} before the page was ready.`);
      });
    });
  }

  async stop(): Promise<void> {
    const child = this.child;
    this.child = undefined;
    if (!child?.pid) return;
    const id = child.pid;
    await new Promise<void>((resolve) => {
      const enough = setTimeout(resolve, 5000);
      child.once("close", () => { clearTimeout(enough); resolve(); });
      if (process.platform === "win32") execFile("taskkill", ["/pid", String(id), "/t", "/f"], { windowsHide: true }, () => undefined);
      else {
        try {
          process.kill(-id, "SIGTERM");
        } catch {
          resolve(); // it has ended already
        }
      }
    });
  }
}

/** The file for a request, or null. Hidden files, such as .env and .git, and anything outside the folder are never served. */
export function fileFor(root: string, url: string): string | null {
  try {
    const parts = decodeURIComponent(new URL(url, "http://localhost").pathname).split(/[\\/]+/).filter(Boolean);
    if (parts.some((part) => part.startsWith(".") || part.includes("\0") || part.includes(":"))) return null;
    let file = path.join(root, ...parts);
    if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    const real = fs.realpathSync(file), top = fs.realpathSync(root);
    return (real === top || real.startsWith(top + path.sep)) && fs.statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}

/** Shows a folder with a finished page. Reachable from this computer only. */
export function serveFolder(root: string): Promise<{ address: string; close: () => void }> {
  const server = http.createServer((request, response) => {
    const local = isLocal(`http://${request.headers.host ?? ""}`); // refuses other sites that point their name at this computer
    const file = local && (request.method === "GET" || request.method === "HEAD") ? fileFor(root, request.url ?? "/") : null;
    if (!file) {
      response.writeHead(local ? 404 : 403, { "Content-Type": "text/plain; charset=utf-8" }).end("There is no such file in this folder.");
      return;
    }
    response.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", "Cache-Control": "no-store" });
    if (request.method === "HEAD") response.end();
    else fs.createReadStream(file).on("error", () => response.destroy()).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const place = server.address();
      resolve({ address: `http://127.0.0.1:${typeof place === "object" && place ? place.port : 0}/`, close: () => { server.close(); server.closeAllConnections(); } });
    });
  });
}

/** Waits until something answers there; any answer will do. */
export async function answers(address: string, wait = 20_000): Promise<boolean> {
  const end = Date.now() + wait;
  while (Date.now() < end) {
    try {
      await fetch(address, { redirect: "manual", signal: AbortSignal.timeout(5000) });
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  return false;
}
