import type { Buzzard, Screen } from "./useBuzzard.ts";

/** What a command may do besides using the engine. */
export interface Shell {
  buzzard: Buzzard;
  show: (screen: Screen, tab?: string) => void;
  panel: (tab: "changes" | "commits" | "preview") => void;
  toggleConsole: () => void;
  chooseModel: () => void;
  importSession: () => void;
}
export interface Command {
  name: string;
  help: string;
  hint?: string;
  run: (shell: Shell, words: string[], text: string) => void | Promise<void>;
}

const REVIEW = "Review the uncommitted git diff of this repository for bugs and risks. Do not change any files.";
const TEST = "Run this project's test suite and report the results. Do not change any files.";
const settings = (tab: string) => ({ show }: Shell) => show("settings", tab);

/** The chat as Markdown, for a file. */
export const asMarkdown = (buzzard: Buzzard): string =>
  buzzard.state.messages.filter((item) => item.role !== "note")
    .map((item) => `## ${item.role === "user" ? "You" : "Buzzard"}\n\n${item.text}${item.evidence ? `\n\n${item.evidence}` : ""}`).join("\n\n") + "\n";

async function memory({ buzzard, show }: Shell, words: string[], text: string): Promise<void> {
  const [action, ...rest] = words;
  if (!action || action === "list") return show("settings", "memory");
  const request = action === "add" ? buzzard.request<{ message: string }>("memory/add", { text: text.replace(/^add\s+/, "") })
    : action === "forget" ? buzzard.request<{ message: string }>("memory/forget", { number: Number(rest[0]) })
    : action === "clear" ? buzzard.request<{ message: string }>("memory/clear")
    : action === "on" || action === "off" ? buzzard.request<{ message: string }>("memory/setEnabled", { enabled: action === "on" })
    : null;
  if (!request) return buzzard.note("Use /memory add <text>, forget <number>, clear, on or off.");
  const done = await request;
  if (done) buzzard.note(done.message);
}

async function scope({ buzzard, show }: Shell, [action, host]: string[]): Promise<void> {
  const hosts = buzzard.state.status?.scope ?? [];
  if (!host || (action !== "add" && action !== "remove")) return show("settings", "safety");
  const done = await buzzard.request<{ scope: string[] }>("scope/set", { hosts: action === "add" ? [...hosts, host] : hosts.filter((item) => item !== host) });
  if (done) buzzard.note(`Authorized scope: ${done.scope.join(", ") || "nothing"}.`);
  await buzzard.load("status");
}

async function stopEverything({ buzzard }: Shell, armed: boolean): Promise<void> {
  if (await buzzard.request("killSwitch/set", { armed })) {
    buzzard.note(armed ? "Emergency stop is on: every tool and command is blocked. Type /resume to release it." : "Emergency stop is off.");
  }
  await buzzard.load("status");
}

export const COMMANDS: Command[] = [
  { name: "xray", help: "See which answers your change alters", run: ({ show }) => show("xray") },
  { name: "trial", help: "Give one task to several agents", run: ({ show }) => show("trial") },
  { name: "team", help: "Split a goal into parallel subtasks", run: ({ show }) => show("team") },
  { name: "gate", help: "Check your commits like a pull request", run: ({ show }) => show("gate") },
  { name: "commit", help: "Commit your changes", run: ({ show }) => show("ship") },
  { name: "pr", help: "Open a pull request, with proof", run: ({ show }) => show("ship") },
  { name: "preview", help: "See the website you are building", run: ({ panel }) => panel("preview") },
  { name: "review", help: "Review the uncommitted changes", run: ({ buzzard }) => void buzzard.send(REVIEW) },
  { name: "test", help: "Run the tests and report", run: ({ buzzard }) => void buzzard.send(TEST) },
  { name: "diff", help: "Show the uncommitted changes", run: ({ panel }) => panel("changes") },
  { name: "git", help: "Show what changed in the project", run: ({ panel }) => panel("changes") },
  { name: "log", help: "Show recent commits", run: ({ panel }) => panel("commits") },
  { name: "undo", help: "Take back the agent's latest edit", run: async ({ buzzard }) => {
    const done = await buzzard.request<{ message: string }>("edit/undo");
    if (done) buzzard.note(done.message);
    await buzzard.load("changes");
  } },
  { name: "plan", help: "Plan only: no edits or commands", run: async ({ buzzard }) => {
    const plan = buzzard.state.status?.mode !== "plan";
    await buzzard.setMode(plan ? "plan" : "ask");
    buzzard.note(plan ? "Plan only is on. Edits and commands are refused." : "Plan only is off. Buzzard asks before each edit and command.");
  } },
  { name: "attempts", hint: "1-5", help: "Try each task several times and keep the best", run: async ({ buzzard }, [count]) => {
    if (!/^[1-5]$/.test(count ?? "")) return buzzard.note(`Each task runs ${buzzard.state.status?.attempts ?? 1} time(s). Use /attempts 1 to 5.`);
    await buzzard.setAttempts(Number(count));
    buzzard.note(count === "1" ? "Each task runs once." : `Each task now runs ${count} times in separate copies, and the completion gate keeps the best one.`);
  } },
  { name: "model", hint: "name", help: "Change the model", run: async ({ buzzard, chooseModel }, [name]) => {
    if (!name) return chooseModel();
    if (await buzzard.selectModel(name)) buzzard.note(`The model is now ${name}.`);
  } },
  { name: "models", help: "List the available models", run: ({ chooseModel }) => chooseModel() },
  { name: "providers", help: "Choose where models come from", run: settings("models") },
  { name: "failover", hint: "test", help: "Backup models, and rehearsing an outage", run: async ({ buzzard, show }, [action]) => {
    if (action !== "test") return show("settings", "models");
    const done = await buzzard.request<{ message: string }>("models/failoverTest");
    if (done) buzzard.note(done.message);
  } },
  { name: "usage", help: "Tokens, cost and context", run: settings("usage") },
  { name: "stats", help: "What Buzzard did over time", run: ({ show }) => show("stats") },
  { name: "instructions", help: "How Buzzard should work and answer", run: settings("instructions") },
  { name: "settings", help: "Appearance, notifications and more", run: settings("general") },
  { name: "context", help: "How full the model's context is", run: settings("usage") },
  { name: "compact", help: "Forget all but the latest messages", run: async ({ buzzard }) => {
    const done = await buzzard.request<{ removed: number }>("session/compact");
    if (done) buzzard.note(`Removed ${done.removed} older message(s) from what the model sees.`);
    await buzzard.load("usage");
  } },
  { name: "memory", hint: "add <text>", help: "What Buzzard remembers about this project", run: memory },
  { name: "files", help: "Mention a file: type @ and its name", run: ({ buzzard }) => buzzard.note("Type @ and part of a name to mention a file, such as @pricing.py. Its content goes along with your message.") },
  { name: "commands", help: "Your own commands", run: settings("prompts") },
  { name: "tasks", hint: "resume <id>", help: "Saved tasks of this project", run: async ({ buzzard }, [action, id]) => {
    const task = buzzard.state.history.find((item) => item.taskId === id);
    if (action === "resume" && task) return void buzzard.resume(task);
    const open = buzzard.state.history.filter((item) => item.unfinished);
    buzzard.note(open.length ? `Unfinished tasks:\n\n${open.slice(0, 15).map((item) => `- \`${item.taskId}\` ${item.goal}`).join("\n")}\n\nContinue one with \`/tasks resume <id>\`, or in the list on the left.` : "There are no unfinished tasks in this project.");
  } },
  { name: "history", help: "Earlier tasks", run: ({ buzzard }) => buzzard.note(buzzard.state.history.length
    ? buzzard.state.history.slice(0, 20).map((item) => `- \`${item.taskId}\` ${item.status}: ${item.goal}`).join("\n") : "There are no earlier tasks in this project.") },
  { name: "continue", help: "Take up the last conversation", run: async ({ buzzard }) => {
    if (!(await buzzard.continueLast())) buzzard.note("There is no earlier conversation in this project.");
  } },
  { name: "import", help: "Continue a session from another agent", run: ({ importSession }) => importSession() },
  { name: "export", help: "Save this chat to a file", run: async ({ buzzard }) => {
    const saved = await window.buzzard.exportChat(asMarkdown(buzzard));
    if (!saved.ok) buzzard.problem(saved.error);
    else if (saved.value) buzzard.note(`Saved to ${saved.value}.`);
  } },
  { name: "clear", help: "Start a new chat", run: ({ buzzard }) => void buzzard.newChat() },
  { name: "status", help: "Buzzard's state at a glance", run: settings("diagnostics") },
  { name: "doctor", help: "Check that everything works", run: settings("diagnostics") },
  { name: "tools", help: "What the agent can use", run: settings("tools") },
  { name: "mcp", help: "Connected MCP servers", run: settings("connections") },
  { name: "permissions", help: "What runs without asking", run: settings("safety") },
  { name: "scope", hint: "add <host>", help: "Hosts that security tools may touch", run: scope },
  { name: "sandbox", help: "Docker isolation", run: settings("safety") },
  { name: "kill", help: "Emergency stop: block everything now", run: (shell) => stopEverything(shell, true) },
  { name: "resume", help: "Release the emergency stop", run: (shell) => stopEverything(shell, false) },
  { name: "console", help: "Run any Buzzard command", run: ({ toggleConsole }) => toggleConsole() },
  { name: "version", help: "The version", run: settings("about") },
  { name: "help", help: "Everything Buzzard can do", run: settings("about") },
  { name: "exit", help: "Close Buzzard Go", run: () => window.close() },
];

/** Runs a typed `/command`. False when it is neither built in nor one of the user's own. */
export function runCommand(shell: Shell, line: string): boolean {
  const [name, ...words] = line.slice(1).trim().split(/\s+/);
  const command = COMMANDS.find((item) => item.name === name.toLowerCase());
  if (command) {
    void command.run(shell, words, line.slice(1).trim().slice(name.length).trim());
    return true;
  }
  if (!shell.buzzard.state.commands.some((item) => item.name === name.toLowerCase())) return false;
  void shell.buzzard.send(line); // the engine replaces it with the saved prompt
  return true;
}
