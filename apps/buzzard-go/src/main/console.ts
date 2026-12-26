import { ChildProcess, execFile, spawn } from "child_process";
import { EngineProgram } from "./engine";

/** Commands that need a terminal of their own, or that this app already is or replaces. */
const ELSEWHERE: Record<string, string> = {
  tui: "This app replaces the terminal app.", go: "This app replaces the terminal app.", serve: "The app runs this itself.",
  server: "The app runs this itself.", client: "The app does this itself.", setup: "Choose a model in Settings, Models.",
  uninstall: "Remove Buzzard Go in Windows Settings, Apps.", mcp: "Other agents start this themselves; see the documentation.",
};

/** Splits a command line like a shell does with quotes, without running one: nothing in it is ever interpreted. */
export function splitLine(line: string): string[] {
  const words: string[] = [];
  let word = "", quote = "", started = false;
  for (const letter of line.trim()) {
    if (quote) {
      if (letter === quote) quote = "";
      else word += letter;
    } else if (letter === '"' || letter === "'") {
      quote = letter;
      started = true;
    } else if (/\s/.test(letter)) {
      if (word || started) words.push(word);
      word = "";
      started = false;
    } else word += letter;
  }
  if (quote) throw new Error("A quotation mark is not closed.");
  if (word || started) words.push(word);
  return words;
}

/** The arguments for Buzzard's own command line. Throws with the reason when a command cannot run here. */
export function commandArguments(line: string): string[] {
  const words = splitLine(line);
  if (words[0] === "buzzard" || words[0] === "buzzard-code") words.shift();
  if (!words.length) return ["--help"];
  const reason = ELSEWHERE[words[0]];
  if (reason && !words.includes("--help")) throw new Error(reason);
  return words;
}

/** Runs one `buzzard …` command at a time in the open project. The console is for Buzzard's commands only, not a shell. */
export class CommandRunner {
  private child?: ChildProcess;

  constructor(private readonly program: () => EngineProgram, private readonly output: (text: string) => void,
              private readonly ended: (code: number | null) => void) {}

  start(line: string, workspace: string): void {
    if (this.child) throw new Error("A command is still running.");
    const { command, args } = this.program();
    const child = spawn(command, [...args, ...commandArguments(line)], {
      cwd: workspace, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32",
      env: { ...process.env, PYTHONUTF8: "1", PYTHONUNBUFFERED: "1", NO_COLOR: "1", COLUMNS: "120", TERM: "dumb" },
    });
    this.child = child;
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      // eslint-disable-next-line no-control-regex
      stream.on("data", (text: string) => this.output(text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")));
    }
    const finish = (code: number | null): void => {
      if (this.child !== child) return;
      this.child = undefined;
      this.ended(code);
    };
    child.once("error", (error) => {
      this.output(`${error.message}\n`);
      finish(null);
    });
    child.once("close", finish);
  }

  /** Ends the command and everything it started. */
  stop(): void {
    const id = this.child?.pid;
    if (!id) return;
    if (process.platform === "win32") execFile("taskkill", ["/pid", String(id), "/t", "/f"], { windowsHide: true }, () => undefined);
    else process.kill(-id, "SIGTERM");
  }
}
