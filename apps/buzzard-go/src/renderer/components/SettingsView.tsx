import { UpdateStatus } from "./Update";
import React, { useCallback, useEffect, useState } from "react";
import { DoctorReport, ModelSource, OllamaStatus, Readiness, Status, Surface, ToolInfo } from "../../shared/types";
import { COMMANDS, Shell } from "../commands";
import { Buzzard } from "../useBuzzard";
import { General, Instructions, Limits, McpServers, Prompts, Rules } from "./SettingsForms";

const TABS: [id: string, name: string][] = [
  ["general", "General"], ["models", "Models"], ["instructions", "Instructions"], ["prompts", "Saved prompts"], ["memory", "Memory"], ["usage", "Usage and limits"],
  ["safety", "Permissions"], ["connections", "Connections"], ["tools", "Tools"], ["diagnostics", "Diagnostics"], ["about", "About"],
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

const LocalModel: React.FC<{ buzzard: Buzzard }> = ({ buzzard }) => {
  const [status, setStatus] = useState<OllamaStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const answer = await buzzard.request<OllamaStatus>("ollama/status", {});
    if (answer) setStatus(answer);
  }, [buzzard]);
  useEffect(() => { void load(); }, [load]);
  const use = async (name: string) => {
    setBusy(true);
    await buzzard.request("models/setup", { source: "ollama", model: name });
    await buzzard.load("models", "project");
    setBusy(false);
  };
  if (!status) return <p className="soft">Checking for a local model…</p>;
  return (
    <div className="local">
      <h3>Local model (Ollama)</h3>
      {!status.reachable ? (
        <p className="soft">Ollama isn’t running at <code>{status.host}</code>. Install it and start it to run an uncensored model on your own computer.{" "}
          <button className="link" onClick={() => void window.buzzard.openHelp("https://ollama.com/download")}>Get Ollama</button></p>
      ) : (
        <>
          <p className={status.toolCapable ? "fine" : "wrong"}>
            {status.installed.length === 0
              ? "Ollama is running, but no models are installed yet. Pull one below."
              : `${status.installed.length} model${status.installed.length === 1 ? "" : "s"} installed, ${status.toolCapable} able to call tools.`}
          </p>
          {status.installed.length > 0 && (
            <p className="soft">A model needs tool-calling to drive the agent. “No tools” models can still chat.</p>
          )}
          {status.installed.map((item) => (
            <div key={item.name} className="item">
              <span><code>{item.name}</code> <small className={item.tools ? "fine" : "cut"}>{item.tools ? "tools ✓" : "no tools"}</small></span>
              <button disabled={busy} onClick={() => void use(item.name)}>Use</button>
            </div>
          ))}
        </>
      )}
      <h4>Recommended uncensored models</h4>
      <p className="soft">Pull one in a terminal (each is a few GB). After it downloads, it appears above with a tool-calling check.</p>
      {status.recommended.map((rec) => (
        <div key={rec.name} className="item" style={{ display: "block" }}>
          <div><strong>{rec.name}</strong></div>
          <small className="cut">{rec.note}</small>
          <div><code>{rec.pull}</code> <button className="link" onClick={() => void navigator.clipboard.writeText(rec.pull)}>Copy</button></div>
        </div>
      ))}
    </div>
  );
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
  const preset = (id: string, presetModel: string, presetEndpoint = "") => { setPicked(id); setSecret(""); setTest(null); setEndpoint(presetEndpoint); setModel(presetModel); };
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
    <>
    <LocalModel buzzard={buzzard} />
    <form onSubmit={(event) => void save(event)}>
      <h3>Any model</h3>
      <p>Now using <strong>{models.active || "no model"}</strong>{models.backups.length > 0 && <>, with {models.backups.join(", ")} as backup</>}.</p>
      <div className="field"><label>Uncensored, hosted — one click, then paste a key</label>
        <div className="line">
          <button type="button" onClick={() => preset("openrouter", "cognitivecomputations/dolphin-mistral-24b-venice-edition")}>OpenRouter · Dolphin</button>
          <button type="button" onClick={() => preset("custom", "venice-uncensored", "https://api.venice.ai/api/v1")}>Venice</button>
        </div>
        <small>These models aren’t censored, so they won’t refuse security tasks, and they’re fast enough for autonomous runs. Picking one fills the endpoint and model below — add your API key and Save and test. (They drive the agent through Buzzard’s text tool format.)</small>
      </div>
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
    </>
  );
};

const Usage: Part = ({ shell }) => {
  const { buzzard } = shell;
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
      <Limits shell={shell} />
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

const SecurityTools: React.FC<{ shell: Shell }> = ({ shell }) => {
  const { buzzard } = shell;
  const [ready, setReady] = useState<Readiness | null>(null);
  const [open, setOpen] = useState(false);
  const [building, setBuilding] = useState(false);
  const load = useCallback(async () => {
    const answer = await buzzard.request<Readiness>("security/readiness", {});
    if (answer) setReady(answer);
  }, [buzzard]);
  useEffect(() => { void load(); }, [load]);
  const running = buzzard.state.console.running;
  useEffect(() => {
    if (building && !running) { setBuilding(false); void load(); }  // re-check once the build finishes
  }, [building, running, load]);
  const build = () => {
    setBuilding(true);
    shell.toggleConsole();
    void buzzard.console("toolchain");  // streams `buzzard toolchain` (builds the Docker image) in the console
  };
  if (!ready) return <p className="soft">Checking which security tools are installed…</p>;
  const sandbox = ready.sandbox;
  return (
    <>
      <p className={ready.effectiveReady ? "fine" : "wrong"}>
        {ready.sandboxReady
          ? `Ready: security tools run in the Docker sandbox (${sandbox?.image}).`
          : ready.anyReady
            ? `${ready.readyCoreGroups} of ${ready.coreGroups} capabilities ready on this computer.`
            : "No security tools yet, so the arsenal has nothing to run."}
        {" "}<button className="link" onClick={() => setOpen((v) => !v)}>{open ? "Hide" : "Details"}</button>
      </p>
      {ready.setup.length > 0 && (
        <ol className="setup">
          {ready.setup.map((step, index) => (
            <li key={index}>
              <strong>{step.title}</strong>
              {step.detail && <div><small className="cut">{step.detail}</small></div>}
              {step.link && <div><a href={step.link} target="_blank" rel="noreferrer">{step.link}</a></div>}
              {step.command && <div><code>{step.command}</code> <button className="link" onClick={() => void navigator.clipboard.writeText(step.command)}>Copy</button>
                <button className="primary" disabled={running || building} onClick={build}>{building ? "Building…" : "Build now"}</button></div>}
            </li>
          ))}
        </ol>
      )}
      {open && sandbox && (
        <p className="soft">Docker: {sandbox.dockerCli ? (sandbox.dockerActive ? "running" : "installed, not running") : "not installed"}. Toolchain image: {sandbox.imageBuilt ? "built" : "not built"}.</p>
      )}
      {open && <p className="soft">On this computer (used directly when Docker is off):</p>}
      {open && ready.groups.map((group) => (
        <div key={group.key} className="item" style={{ display: "block" }}>
          <div><strong>{group.title}</strong> <small className={group.ready ? "fine" : "cut"}>{group.present}/{group.total}{group.labOnly ? " · lab only" : ""}</small></div>
          <small className="cut">{group.summary}</small>
          <div>{group.tools.map((tool) => (
            <code key={tool.name} title={`${tool.purpose} — ${tool.install}`} className={tool.present ? "fine" : "cut"} style={{ marginRight: 8 }}>
              {tool.present ? "✓" : "–"} {tool.name}
            </code>
          ))}</div>
        </div>
      ))}
    </>
  );
};

const ImportSurface: React.FC<{ buzzard: Buzzard; scope: string[]; addHosts: (hosts: string[]) => void }> = ({ buzzard, scope, addHosts }) => {
  const [path, setPath] = useState("");
  const [result, setResult] = useState<Surface | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!path.trim()) return;
    setBusy(true);
    const answer = await buzzard.request<Surface>("surface/import", { path: path.trim() });
    if (answer) setResult(answer);
    setBusy(false);
  };
  const newHosts = result && !("error" in result) ? result.hosts.filter((h) => !scope.includes(h)) : [];
  return (
    <>
      <h3>Import an attack surface</h3>
      <p className="soft">Point at a HAR capture (browser DevTools → Network → “Save all as HAR”), a Postman collection, or an OpenAPI/Swagger file. Buzzard reads the endpoints so the agent can test the real surface. Only parameter names are read, never values.</p>
      <form className="line" onSubmit={(event) => { event.preventDefault(); void run(); }}>
        <input aria-label="File to import" placeholder="C:\path\to\app.har" value={path} onChange={(event) => setPath(event.target.value)} spellCheck={false} />
        <button disabled={busy || !path.trim()}>{busy ? "Reading…" : "Import"}</button>
      </form>
      {result && ("error" in result ? (
        <p className="wrong">{result.error}</p>
      ) : (
        <div>
          <p className="fine">{result.format}: {result.count} endpoint{result.count === 1 ? "" : "s"} across {result.hosts.length} host{result.hosts.length === 1 ? "" : "s"}{result.truncated ? " (showing the first 500)" : ""}.</p>
          {newHosts.length > 0 && <p><button className="primary" onClick={() => addHosts(newHosts)}>Add {newHosts.length} host{newHosts.length === 1 ? "" : "s"} to scope</button></p>}
          {result.endpoints.slice(0, 12).map((endpoint, index) => (
            <div key={index} className="item"><span><code>{endpoint.method}</code> <small className="cut">{endpoint.host}{endpoint.path}</small>{endpoint.hasAuth && <small className="fine"> · auth</small>}{endpoint.query.length > 0 && <small className="cut"> · {endpoint.query.length} param{endpoint.query.length === 1 ? "" : "s"}</small>}</span></div>
          ))}
          {result.count > 12 && <p className="soft">…and {result.count - 12} more.</p>}
        </div>
      ))}
    </>
  );
};

const Safety: Part = ({ shell }) => {
  const { buzzard } = shell;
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
      <p>{status.allowed.length ? `Without asking, this chat may run: ${status.allowed.join(", ")}.` : "In this chat, Buzzard asks before every edit and command."} You choose this below the message box and in each question.</p>
      <Rules shell={shell} />
      <h3>Emergency stop</h3>
      <div className="item"><span>{status.killSwitch ? "On: every tool and command is blocked." : "Blocks every tool and command at once, until you release it."}</span>
        <button className={status.killSwitch ? "primary" : "danger"} onClick={() => void stop(!status.killSwitch)}>{status.killSwitch ? "Release" : "Stop everything"}</button></div>
      <h3>Isolation</h3>
      <p>{status.docker ? "Docker is running, so untrusted projects and security tools can be isolated." : "Docker is not running. Commands you allow run on this computer without isolation, and security tools stay blocked."}</p>
      <h3>Security tools</h3>
      <SecurityTools shell={shell} />
      <h3>Hosts that security tools may touch</h3>
      <p className="soft">Add only what you own or have written permission to test.</p>
      {status.scope.map((item) => <div key={item} className="item"><code>{item}</code><button onClick={() => void setScope(status.scope.filter((other) => other !== item))}>Remove</button></div>)}
      <form className="line" onSubmit={(event) => { event.preventDefault(); if (host.trim()) void setScope([...status.scope, host.trim()]); }}>
        <input aria-label="Host to add" placeholder="staging.example.com" value={host} onChange={(event) => setHost(event.target.value)} /><button disabled={!host.trim()}>Add host</button></form>
      <ImportSurface buzzard={buzzard} scope={status.scope} addHosts={(hosts) => void setScope([...status.scope, ...hosts])} />
    </>
  );
};

const Connections: Part = ({ shell }) => {
  const { buzzard } = shell;
  const status = buzzard.state.status as Status;
  return (
    <>
      <McpServers shell={shell} />
      <h3>Hooks</h3>
      <p className={status.hookProblem ? "wrong" : "soft"}>{status.hookProblem || `${status.hooks} set up. Your own commands before and after tools, and when a task ends.`}</p>
      <FileButton buzzard={buzzard} id="hooks" />
      <h3>Settings files</h3>
      <FileButton buzzard={buzzard} id="mcp" /><FileButton buzzard={buzzard} id="permissions" />
      <FileButton buzzard={buzzard} id="project" /><FileButton buzzard={buzzard} id="config" />
    </>
  );
};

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

const DEVELOPER = {
  name: "Balaharish Saravanan", work: "AI agents, security and autonomous systems",
  links: [["Portfolio", "https://balaharish.is-a.dev"], ["GitHub", "https://github.com/balax-24"], ["LinkedIn", "https://www.linkedin.com/in/balah4rish-saravanan"]],
};

const About: Part = ({ shell }) => (
  <>
    <p>Buzzard Go {__APP_VERSION__}. The model proposes. Code decides.</p>
    <UpdateStatus busy={shell.buzzard.state.working !== null} />
    <section className="developer" aria-label="Developer">
      <small>Developed by</small><strong>{DEVELOPER.name}</strong><p className="soft">{DEVELOPER.work}</p>
        <div className="line">{DEVELOPER.links.map(([name, url]) => <button key={name} onClick={() => void window.buzzard.openHelp(url)}>{name}</button>)}</div>
    </section>
    <h3>Keyboard</h3>
    <dl><dt>New chat</dt><dd>Ctrl+N</dd><dt>Search chats and commands</dt><dd>Ctrl+K</dd><dt>Changes</dt><dd>Ctrl+B</dd><dt>Console</dt><dd>Ctrl+J</dd><dt>Settings</dt><dd>Ctrl+,</dd><dt>Earlier messages</dt><dd>Up arrow, in an empty message box</dd><dt>Stop a task</dt><dd>Escape</dd></dl>
    <h3>Commands</h3>
    {COMMANDS.map((item) => <div key={item.name} className="item"><code>/{item.name}{item.hint ? ` ${item.hint}` : ""}</code><small>{item.help}</small></div>)}
    <h3>More</h3>
    <div className="line"><button onClick={() => void window.buzzard.openHelp(SITE)}>Website</button><button onClick={() => void window.buzzard.openHelp("https://github.com/balax-24/Buzzard-Code")}>Source code</button>
      <button onClick={() => { shell.toggleConsole(); void shell.buzzard.console("--help"); }}>All command-line commands</button></div>
  </>
);

const PARTS: Record<string, Part> = { general: General, models: Models, instructions: Instructions, prompts: Prompts, usage: Usage, memory: Memory, safety: Safety, connections: Connections, tools: Tools, diagnostics: Diagnostics, about: About };

export const SettingsView: React.FC<{ shell: Shell; tab: string; setTab: (tab: string) => void }> = ({ shell, tab, setTab }) => {
  const Open = PARTS[tab] ?? General;
  return (
    <section className="settings">
      <nav aria-label="Settings">{TABS.map(([id, name]) => <button key={id} className="row" aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>{name}</button>)}</nav>
      <div className="sheet"><h1>{TABS.find(([id]) => id === tab)?.[1]}</h1>{shell.buzzard.state.status ? <Open shell={shell} /> : <p className="soft">Loading…</p>}</div>
    </section>
  );
};
