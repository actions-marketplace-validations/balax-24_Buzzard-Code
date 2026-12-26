import React, { useCallback, useEffect, useState } from "react";
import { DoctorReport, ModelSource, Status, ToolInfo } from "../../shared/types";
import { COMMANDS, Shell } from "../commands";
import { Buzzard } from "../useBuzzard";

const TABS: [id: string, name: string][] = [
  ["models", "Models"], ["usage", "Usage"], ["memory", "Memory"], ["safety", "Safety"], ["connections", "Connections"], ["commands", "Commands"],
  ["tools", "Tools"], ["diagnostics", "Diagnostics"], ["about", "About"],
];
type Part = React.FC<{ shell: Shell }>;
const SITE = "https://balax-24.github.io/Buzzard-Code/";

const FileButton: React.FC<{ buzzard: Buzzard; id: string }> = ({ buzzard, id }) => {
  const file = buzzard.state.status?.files.find((item) => item.id === id);
  const open = async () => {
    const answer = await window.buzzard.openSettingsFile(id);
    if (!answer.ok) buzzard.problem(answer.error);
    await buzzard.load("status");
  };
  return file ? <div className="item"><span><strong>{file.name}</strong><small className="cut">{file.path}</small></span><button onClick={() => void open()}>{file.exists ? "Edit" : "Create"}</button></div> : null;
};

const Models: Part = ({ shell: { buzzard } }) => {
  const { models } = buzzard.state;
  const [picked, setPicked] = useState<string | null>(null);
  const [model, setModel] = useState("");
  const [secret, setSecret] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [backups, setBackups] = useState<string | null>(null);
  const [test, setTest] = useState<{ ok: boolean; message: string } | "running" | null>(null);
  if (!models) return <p className="soft">Loading…</p>;
  const source: ModelSource = models.sources.find((item) => item.id === (picked ?? models.activeSource)) ?? models.sources[0];
  const isActive = source.id === models.activeSource;
  const choose = (id: string) => { setPicked(id); setModel(""); setSecret(""); setEndpoint(""); setTest(null); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const done = await buzzard.request("models/setup", {
      source: source.id, model: model.trim() || (isActive ? models.active : ""), secret, ...(source.editableEndpoint ? { endpoint: endpoint.trim() || source.endpoint } : {}),
      ...(backups !== null ? { backups: backups.split(",").map((item) => item.trim()).filter(Boolean) } : {}),
    });
    if (!done) return;
    setSecret("");
    setTest("running");
    await buzzard.load("models", "project");
    setTest(await buzzard.request<{ ok: boolean; message: string }>("models/test"));
  };
  return (
    <form onSubmit={(event) => void save(event)}>
      <p>Now using <strong>{models.active || "no model"}</strong>{models.backups.length > 0 && <>, with {models.backups.join(", ")} as backup</>}.</p>
      <div className="field"><label htmlFor="source">Where models come from</label>
        <select id="source" value={source.id} onChange={(event) => choose(event.target.value)}>{models.sources.map((item) => <option key={item.id} value={item.id}>{item.name}{item.hasKey ? " (key saved)" : ""}</option>)}</select></div>
      {source.editableEndpoint && <div className="field"><label htmlFor="endpoint">Server address</label><input id="endpoint" value={endpoint || source.endpoint} onChange={(event) => setEndpoint(event.target.value)} /></div>}
      {source.id !== "ollama" && (
        <div className="field"><label htmlFor="secret">API key</label>
          <input id="secret" type="password" autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)} />
          <small>{source.hasKey ? "A key is saved. Leave this empty to keep it. " : ""}Keys are stored on this computer, outside your projects.{source.help && <> <button type="button" className="link" onClick={() => void window.buzzard.openHelp(source.help)}>Get a key</button></>}</small></div>
      )}
      {source.id === "ollama" && <p className="soft">Ollama runs models on your own computer. <button type="button" className="link" onClick={() => void window.buzzard.openHelp(source.help)}>Get Ollama</button></p>}
      <div className="field"><label htmlFor="model">Model</label>
        <input id="model" list="names" value={model || (isActive ? models.active : source.defaultModel)} onChange={(event) => setModel(event.target.value)} spellCheck={false} />
        <datalist id="names">{isActive && models.available.map((name) => <option key={name} value={name} />)}</datalist></div>
      <div className="field"><label htmlFor="backups">Backup models (optional)</label>
        <input id="backups" value={backups ?? models.backupSpecs.join(", ")} onChange={(event) => setBackups(event.target.value)} spellCheck={false} />
        <small>Used in this order when the model fails, for example gemini/gemini-3.5-flash-lite. A backup receives your code when it takes over.</small></div>
      <div className="line"><button className="primary" disabled={buzzard.state.working !== null || test === "running"}>Save and test</button>
        {test === "running" ? <span className="soft" role="status">Asking the model…</span> : test && <span role="status" className={test.ok ? "fine" : "wrong"}>{test.ok ? `It works. The model said: ${test.message}` : `It does not work: ${test.message}`}</span>}</div>
    </form>
  );
};

const Usage: Part = ({ shell: { buzzard } }) => {
  const { usage, models } = buzzard.state;
  useEffect(() => void buzzard.load("usage"), []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!usage) return null;
  const about = usage.estimated ? "about " : "";
  const count = (value: number) => value.toLocaleString("en");
  return (
    <>
      <p>Since you opened this project, with {models?.active}.</p>
      <dl>
        <dt>Requests</dt><dd>{count(usage.requests)}</dd><dt>Tokens sent</dt><dd>{about}{count(usage.sent)}{usage.cachedPercent !== null && `, ${usage.cachedPercent}% from the cache`}</dd>
        <dt>Tokens received</dt><dd>{about}{count(usage.received)}</dd><dt>Cost</dt><dd>{usage.costUsd !== null ? `about $${usage.costUsd.toFixed(4)}` : "unknown for this model"}</dd>
        <dt>Budget</dt><dd>{usage.budgetUsd ? `$${usage.budgetUsd.toFixed(2)}` : "none"}</dd>
        <dt>Context</dt><dd>{usage.contextWindow ? `${usage.contextPercent ?? 0}% of ${count(usage.contextWindow)} tokens` : "unknown for this model"}</dd><dt>Messages kept</dt><dd>{usage.messages}</dd>
      </dl>
      <button onClick={async () => { await buzzard.request("session/compact"); await buzzard.load("usage"); }}>Forget all but the latest messages</button>
    </>
  );
};

const Memory: Part = ({ shell: { buzzard } }) => {
  const [data, setData] = useState<{ enabled: boolean; notes: { text: string; source: string }[] } | null>(null);
  const [text, setText] = useState("");
  const { request } = buzzard;
  const load = useCallback(async () => setData(await request("memory/list")), [request]);
  useEffect(() => void load(), [load]);
  const change = async (method: "memory/add" | "memory/forget" | "memory/clear" | "memory/setEnabled", params: Record<string, unknown> = {}) => {
    if (await request(method, params)) setText("");
    await load();
  };
  if (!data) return null;
  return (
    <>
      <p>What Buzzard remembers about this project between chats. It is stored outside the project, and secrets are refused.</p>
      <label className="check"><input type="checkbox" checked={data.enabled} onChange={(event) => void change("memory/setEnabled", { enabled: event.target.checked })} /> Use memory in this project</label>
      <form className="line" onSubmit={(event) => { event.preventDefault(); if (text.trim()) void change("memory/add", { text: text.trim() }); }}>
        <input aria-label="Something to remember" placeholder="Prices are in cents" value={text} onChange={(event) => setText(event.target.value)} /><button disabled={!text.trim()}>Remember</button></form>
      {data.notes.map((note, index) => <div key={index} className="item"><span>{note.text}<small>{note.source === "user" ? "From you" : "From Buzzard"}</small></span><button onClick={() => void change("memory/forget", { number: index + 1 })}>Forget</button></div>)}
      {!data.notes.length && <p className="soft">Nothing yet.</p>}
      {data.notes.length > 1 && <button onClick={() => void change("memory/clear")}>Forget everything</button>}
    </>
  );
};

const Safety: Part = ({ shell: { buzzard } }) => {
  const status = buzzard.state.status as Status;
  const [host, setHost] = useState("");
  const setScope = async (hosts: string[]) => {
    if (await buzzard.request("scope/set", { hosts })) setHost("");
    await buzzard.load("status");
  };
  const stop = async (armed: boolean) => {
    await buzzard.request("killSwitch/set", { armed });
    await buzzard.load("status");
  };
  return (
    <>
      <h3>What runs without asking</h3>
      <p>{status.allowed.length ? `In this chat: ${status.allowed.join(", ")}.` : "Nothing in this chat."} You choose this below the message box and in each question.</p>
      <FileButton buzzard={buzzard} id="permissions" />
      <h3>Emergency stop</h3>
      <div className="item"><span>{status.killSwitch ? "On: every tool and command is blocked." : "Blocks every tool and command at once, until you release it."}</span>
        <button className={status.killSwitch ? "primary" : "danger"} onClick={() => void stop(!status.killSwitch)}>{status.killSwitch ? "Release" : "Stop everything"}</button></div>
      <h3>Isolation</h3>
      <p>{status.docker ? "Docker is running, so untrusted projects and security tools can be isolated." : "Docker is not running. Commands you allow run on this computer without isolation, and security tools stay blocked."}</p>
      <h3>Hosts that security tools may touch</h3>
      <p className="soft">Add only what you own or have written permission to test.</p>
      {status.scope.map((item) => <div key={item} className="item"><code>{item}</code><button onClick={() => void setScope(status.scope.filter((other) => other !== item))}>Remove</button></div>)}
      <form className="line" onSubmit={(event) => { event.preventDefault(); if (host.trim()) void setScope([...status.scope, host.trim()]); }}>
        <input aria-label="Host to add" placeholder="staging.example.com" value={host} onChange={(event) => setHost(event.target.value)} /><button disabled={!host.trim()}>Add host</button></form>
    </>
  );
};

const Connections: Part = ({ shell: { buzzard } }) => {
  const status = buzzard.state.status as Status;
  return (
    <>
      <h3>MCP servers</h3>
      <p className="soft">Extra tools from other programs. After editing the file, open the project again to connect.</p>
      {status.mcp.map((server) => <div key={server.name} className="item"><span><strong>{server.name}</strong><small>{server.detail}</small></span><span className={`tag ${server.connected ? "good" : "bad"}`}>{server.connected ? "Connected" : "Failed"}</span></div>)}
      <FileButton buzzard={buzzard} id="mcp" />
      <h3>Hooks</h3>
      <p className={status.hookProblem ? "wrong" : "soft"}>{status.hookProblem || `${status.hooks} set up. Your own commands before and after tools, and when a task ends.`}</p>
      <FileButton buzzard={buzzard} id="hooks" />
      <h3>Settings files</h3>
      <FileButton buzzard={buzzard} id="project" /><FileButton buzzard={buzzard} id="config" />
    </>
  );
};

const Commands: Part = ({ shell: { buzzard } }) => (
  <>
    <p>Save a prompt as <code>.buzzard/commands/name.md</code> in the project, or <code>~/.buzzard/commands/name.md</code> for all projects, then type <code>/name</code>. <code>$ARGUMENTS</code> becomes what you type after it.</p>
    {buzzard.state.commands.map((item) => <div key={item.name} className="item"><span><code>/{item.name}</code><small>{item.description}</small></span><small>{item.source === "user" ? "Yours" : "This project"}</small></div>)}
    {!buzzard.state.commands.length && <p className="soft">You have none yet.</p>}
    <h3>Built in</h3>
    {COMMANDS.map((item) => <div key={item.name} className="item"><code>/{item.name}{item.hint ? ` ${item.hint}` : ""}</code><small>{item.help}</small></div>)}
  </>
);

const Tools: Part = ({ shell: { buzzard: { request } } }) => {
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [filter, setFilter] = useState("");
  useEffect(() => void request<{ tools: ToolInfo[] }>("tools/list").then((answer) => setTools(answer?.tools ?? [])), [request]);
  const words = filter.toLowerCase();
  const found = tools.filter((tool) => `${tool.name} ${tool.description} ${tool.category}`.toLowerCase().includes(words));
  return (
    <>
      <div className="field"><label htmlFor="find">Find a tool</label><input id="find" value={filter} onChange={(event) => setFilter(event.target.value)} /><small>{found.length} of {tools.length} tools</small></div>
      {found.map((tool) => <div key={tool.name} className="item"><span><code>{tool.name}</code><small>{tool.description}</small></span>{tool.asks && <small>Asks first</small>}</div>)}
    </>
  );
};

const Diagnostics: Part = ({ shell: { buzzard: { request } } }) => {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async () => {
    setBusy(true);
    setReport(await request<DoctorReport>("doctor/run"));
    setBusy(false);
  }, [request]);
  useEffect(() => void run(), [run]);
  const names = { PASS: ["good", "Fine"], WARN: ["mid", "Notice"], FAIL: ["bad", "Problem"] } as const;
  return (
    <>
      <div className="line"><button onClick={() => void run()} disabled={busy}>{busy ? "Checking…" : "Check again"}</button></div>
      {report?.checks.map((check, index) => <div key={index} className="item"><span><strong>{check.name}</strong><small>{check.message}{check.status !== "PASS" && check.fix && <><br />{check.fix}</>}</small></span><span className={`tag ${names[check.status][0]}`}>{names[check.status][1]}</span></div>)}
    </>
  );
};

const About: Part = ({ shell }) => {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? "dark");
  return (
    <>
      <p>The model proposes. Code decides.</p>
      <div className="field"><label htmlFor="theme">Appearance</label><select id="theme" value={theme} onChange={(event) => { setTheme(event.target.value); applyTheme(event.target.value); }}><option value="dark">Dark</option><option value="light">Light</option><option value="system">Same as Windows</option></select></div>
      <h3>Keyboard</h3>
      <dl><dt>New chat</dt><dd>Ctrl+N</dd><dt>Changes</dt><dd>Ctrl+B</dd><dt>Console</dt><dd>Ctrl+J</dd><dt>Settings</dt><dd>Ctrl+,</dd><dt>New line</dt><dd>Shift+Enter</dd><dt>Stop a task</dt><dd>Escape</dd></dl>
      <h3>More</h3>
      <div className="line"><button onClick={() => void window.buzzard.openHelp(SITE)}>Website</button><button onClick={() => void window.buzzard.openHelp("https://github.com/balax-24/Buzzard-Code")}>Source code</button>
        <button onClick={() => { shell.toggleConsole(); void shell.buzzard.console("--help"); }}>All command-line commands</button></div>
    </>
  );
};

export function applyTheme(theme: string): void {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("theme", theme);
}

const PARTS: Record<string, Part> = { models: Models, usage: Usage, memory: Memory, safety: Safety, connections: Connections, commands: Commands, tools: Tools, diagnostics: Diagnostics, about: About };

export const SettingsView: React.FC<{ shell: Shell; tab: string; setTab: (tab: string) => void }> = ({ shell, tab, setTab }) => {
  const Open = PARTS[tab] ?? Models;
  return (
    <section className="settings">
      <nav aria-label="Settings">{TABS.map(([id, name]) => <button key={id} className="row" aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>{name}</button>)}</nav>
      <div className="sheet"><h1>{TABS.find(([id]) => id === tab)?.[1]}</h1>{shell.buzzard.state.status ? <Open shell={shell} /> : <p className="soft">Loading…</p>}</div>
    </section>
  );
};
