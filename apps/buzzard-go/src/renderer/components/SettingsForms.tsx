import React, { useCallback, useEffect, useState } from "react";
import { CustomCommand, Instructions as InstructionSet, Limits as SavedLimits, McpServer, PermissionRule, Permissions, ReplyStyle } from "../../shared/types";
import { Shell } from "../commands";
import { Prefs, setPrefs, usePrefs } from "../prefs";

type Part = React.FC<{ shell: Shell }>;

const Choice = <T extends string>({ id, label, value, options, onChange, help }: { id: string; label: string; value: T; options: [T, string][]; onChange: (value: T) => void; help?: string }) => (
  <div className="field"><label htmlFor={id}>{label}</label>
    <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)}>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>{help && <small>{help}</small>}</div>
);
const Switch: React.FC<{ label: string; help?: string; checked: boolean; onChange: (checked: boolean) => void }> = ({ label, help, checked, onChange }) => (
  <label className="item switch"><span>{label}{help && <small>{help}</small>}</span><input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} /></label>
);
/** Shows "Saved" for a moment after `save` succeeded. */
function useSaved(): [boolean, (done: unknown) => void] {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);
  return [saved, useCallback((done) => setSaved(Boolean(done)), [])];
}
const Saved: React.FC<{ show: boolean }> = ({ show }) => <span role="status" className="fine">{show ? "Saved" : ""}</span>;

export const General: Part = () => {
  const prefs = usePrefs();
  const set = (change: Partial<Prefs>) => setPrefs(change);
  return (
    <>
      <Choice id="theme" label="Appearance" value={prefs.theme} onChange={(theme) => set({ theme })} options={[["dark", "Dark"], ["light", "Light"], ["system", "Same as Windows"]]} />
      <Choice id="size" label="Text size" value={prefs.size} onChange={(size) => set({ size })} options={[["small", "Small"], ["normal", "Normal"], ["large", "Large"]]} />
      <Choice id="sendWith" label="Send a message with" value={prefs.sendWith} onChange={(sendWith) => set({ sendWith })} options={[["enter", "Enter (Shift+Enter for a new line)"], ["ctrl", "Ctrl+Enter (Enter for a new line)"]]} />
      <Choice id="evidence" label="Show the evidence report" value={prefs.evidence} onChange={(evidence) => set({ evidence })} options={[["failed", "Open when something needs your attention"], ["always", "Always open"]]} />
      <Switch label="Notify me" help="When Buzzard is done or needs an answer, and this window is in the background" checked={prefs.notify} onChange={(notify) => set({ notify })} />
      <Switch label="Open the last project at the start" checked={prefs.reopen} onChange={(reopen) => set({ reopen })} />
      <Switch label="Update automatically" help="Asks GitHub for a new version at the start and every 6 hours, and downloads it. Nothing about you or your projects is sent" checked={prefs.autoUpdate} onChange={(autoUpdate) => set({ autoUpdate })} />
    </>
  );
};

const STYLES: [ReplyStyle, string][] = [["default", "Balanced"], ["short", "Short: the result, and what I must know"], ["detailed", "Detailed: reasons and alternatives"], ["teach", "Teach me while you work"], ["plain", "Plain words: I am not a programmer"]];
const LEARN = "Look through this project and write BUZZARD.md for coding agents: what it does, how to run and test it, how the folders are organised, and the conventions the code already follows. Keep it under 60 lines and state only what you checked.";

export const Instructions: Part = ({ shell: { buzzard, show } }) => {
  const { request } = buzzard;
  const [saved, setSaved] = useState<InstructionSet | null>(null);
  const [own, setOwn] = useState("");
  const [project, setProject] = useState("");
  const [language, setLanguage] = useState("");
  const [ownDone, setOwnDone] = useSaved();
  const [projectDone, setProjectDone] = useSaved();
  const take = useCallback((value: InstructionSet | null) => {
    if (!value) return;
    setSaved(value); setOwn(value.own); setProject(value.project); setLanguage(value.language);
  }, []);
  useEffect(() => void request<InstructionSet>("instructions/get").then(take), [request, take]);
  if (!saved) return <p className="soft">Loading…</p>;
  const save = async (scope: "own" | "project", text: string) => {
    const done = await request<InstructionSet>("instructions/save", { scope, text });
    if (!done) return false;
    setSaved(done);
    return true;
  };
  const personal = async (change: Partial<Pick<InstructionSet, "style" | "language">>) => {
    const done = await request<Pick<InstructionSet, "style" | "language">>("personal/set", { style: saved.style, language: saved.language, ...change });
    if (done) setSaved({ ...saved, ...done });
  };
  return (
    <>
      <Choice id="style" label="How should Buzzard answer?" value={saved.style} options={STYLES} onChange={(style) => void personal({ style })} />
      <form className="field" onSubmit={(event) => { event.preventDefault(); void personal({ language: language.trim() }); }}>
        <label htmlFor="language">Language of the answers</label><input id="language" list="languages" value={language} placeholder="The language I write in" onChange={(event) => setLanguage(event.target.value)} onBlur={() => { if (language.trim() !== saved.language) void personal({ language: language.trim() }); }} />
        <datalist id="languages">{["English", "Tamil", "Hindi", "Telugu", "Malayalam", "Kannada", "Spanish", "French", "German", "Arabic", "Chinese", "Japanese"].map((name) => <option key={name} value={name} />)}</datalist></form>
      <form onSubmit={async (event) => { event.preventDefault(); setOwnDone(await save("own", own)); }}>
        <div className="field"><label htmlFor="own">Your instructions, for every project</label>
          <textarea id="own" rows={7} maxLength={saved.limit} value={own} onChange={(event) => setOwn(event.target.value)} placeholder={"I like small functions and clear names.\nAlways add a test for a bug you fix.\nAsk me before adding a package."} />
          <small>{own.length.toLocaleString("en")} of {saved.limit.toLocaleString("en")} characters. They shape the work. They never change what needs your approval.</small></div>
        <div className="line"><button className="primary" disabled={own === saved.own}>Save</button><Saved show={ownDone} /></div></form>
      <form onSubmit={async (event) => { event.preventDefault(); setProjectDone(await save("project", project)); await buzzard.load("changes"); }}>
        <div className="field"><label htmlFor="project">Instructions of this project</label>
          <textarea id="project" className="mono" rows={12} value={project} onChange={(event) => setProject(event.target.value)} placeholder="How to run and test it, and the conventions to follow." />
          <small>{saved.projectExists ? "Saved" : "Will be saved"} in <code>{saved.projectFile}</code> in the project, so everyone who works on it shares them. Buzzard reads the first {saved.limit.toLocaleString("en")} characters.</small></div>
        <div className="line"><button className="primary" disabled={project === saved.project || buzzard.state.working !== null}>Save</button>
          {!saved.projectExists && <button type="button" disabled={buzzard.state.working !== null} onClick={() => { show("chat"); void buzzard.send(LEARN); }}>Have Buzzard write them</button>}<Saved show={projectDone} /></div></form>
    </>
  );
};

const LIMITS: [name: keyof SavedLimits, label: string, help: string, step: string][] = [
  ["usd", "Cost in dollars", "Works for models with a known price", "0.01"], ["minutes", "Minutes", "", "1"], ["work", "Tokens", "Sent and received together", "1000"], ["turns", "Steps", "One step is one answer of the model, up to 500", "1"],
];
export const Limits: Part = ({ shell: { buzzard: { request } } }) => {
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [done, setDone] = useSaved();
  const take = useCallback((limits: SavedLimits | null) => limits && setValues(Object.fromEntries(Object.entries(limits).map(([name, value]) => [name, value === null ? "" : String(value)]))), []);
  useEffect(() => void request<SavedLimits>("limits/get").then(take), [request, take]);
  if (!values) return null;
  return (
    <form onSubmit={async (event) => {
      event.preventDefault();
      const saved = await request<SavedLimits>("limits/set", Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()).map(([name, value]) => [name, Number(value)])));
      take(saved);
      setDone(saved);
    }}>
      <h3>Limits for one task</h3><p className="soft">At a limit, the task pauses and you can continue it. Leave a field empty for no limit.</p>
      <div className="quarters">{LIMITS.map(([name, label, help, step]) => <div key={name} className="field"><label htmlFor={`limit-${name}`}>{label}</label>
        <input id={`limit-${name}`} type="number" min="0" step={step} value={values[name]} onChange={(event) => setValues({ ...values, [name]: event.target.value })} />{help && <small>{help}</small>}</div>)}</div>
      <div className="line"><button className="primary">Save</button><Saved show={done} /></div>
    </form>
  );
};

const TARGETS: Record<string, [tool: string, argument: string, label: string, example: string]> = {
  command: ["terminal.execute", "command", "Commands like", "npm test*"], edit: ["file_edit", "path", "Editing files like", "src/*.py"], write: ["file_write", "path", "Creating files like", "docs/*"], tool: ["", "", "The tool", "mcp.files.read"],
};
const EFFECTS: Record<PermissionRule["effect"], string> = { allow: "Allow", ask: "Always ask", deny: "Never allow" };
const inWords = (rule: PermissionRule) => {
  const known = Object.values(TARGETS).find(([tool, argument]) => tool && tool === rule.tool && argument === rule.argument);
  return known ? `${known[2]} ${rule.pattern}` : `${rule.tool}${rule.argument ? ` when ${rule.argument} is like ${rule.pattern}` : ""}`;
};
export const Rules: Part = ({ shell: { buzzard: { request } } }) => {
  const [saved, setSaved] = useState<Permissions | null>(null);
  const [effect, setEffect] = useState<PermissionRule["effect"]>("allow");
  const [target, setTarget] = useState("command");
  const [pattern, setPattern] = useState("");
  useEffect(() => void request<Permissions>("permissions/get").then(setSaved), [request]);
  if (!saved) return null;
  const save = async (change: Partial<Permissions>) => {
    const done = await request<Permissions>("permissions/save", { mode: saved.mode, rules: saved.rules, ...change });
    if (done) setSaved(done);
    return Boolean(done);
  };
  const [tool, argument, , example] = TARGETS[target];
  return (
    <>
      <h3>Rules for every project</h3>
      {saved.problem && <p className="wrong">{saved.problem}</p>}
      <Choice id="mode" label="In general" value={saved.mode} onChange={(mode) => void save({ mode })} options={[["default", "Use the mode under the message box"], ["ask", "Always ask, whatever the mode"], ["accept_edits_ask_commands", "Never ask before editing files"]]} />
      {saved.rules.map((rule, index) => <div key={index} className="item"><span>{EFFECTS[rule.effect]}: {inWords(rule)}</span><button onClick={() => void save({ rules: saved.rules.filter((_, place) => place !== index) })}>Remove</button></div>)}
      <form className="line rule" onSubmit={async (event) => {
        event.preventDefault();
        const text = pattern.trim();
        if (text && await save({ rules: [...saved.rules, tool ? { effect, tool, argument, pattern: text } : { effect, tool: text, argument: "", pattern: "" }] })) setPattern("");
      }}>
        <select aria-label="What the rule does" value={effect} onChange={(event) => setEffect(event.target.value as PermissionRule["effect"])}>{Object.entries(EFFECTS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
        <select aria-label="What the rule is about" value={target} onChange={(event) => setTarget(event.target.value)}>{Object.entries(TARGETS).map(([key, [, , name]]) => <option key={key} value={key}>{name}</option>)}</select>
        <input aria-label="Name or pattern" placeholder={example} value={pattern} onChange={(event) => setPattern(event.target.value)} /><button disabled={!pattern.trim()}>Add rule</button></form>
      <small>* stands for any text. When several rules match, the strictest wins. Allow a command only if every way to finish the pattern is safe.</small>
    </>
  );
};

export const McpServers: Part = ({ shell: { buzzard } }) => {
  const { request, state } = buzzard;
  const [servers, setServers] = useState<McpServer[]>([]);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [variables, setVariables] = useState("");
  const [changed, setChanged] = useState(false);
  useEffect(() => void request<{ servers: McpServer[] }>("mcp/list").then((answer) => answer && setServers(answer.servers)), [request]);
  const save = async (params: Record<string, unknown>) => {
    const answer = await request<{ servers: McpServer[] }>("mcp/save", params);
    if (!answer) return;
    setServers(answer.servers); setChanged(true); setName(""); setAddress(""); setVariables("");
  };
  return (
    <>
      <h3>MCP servers</h3><p className="soft">Extra tools from other programs. A server you add here runs on your computer or receives what the agent sends it, so add only ones you trust.</p>
      {servers.map((server) => (
        <div key={server.name} className="item"><span><strong>{server.name}</strong><small>{server.address}{server.variables.length > 0 && ` (with ${server.variables.join(", ")})`}</small>
          <small className={server.problem ? "wrong" : ""}>{server.problem || (server.connected ? `${server.tools.length} tools: ${server.tools.slice(0, 6).join(", ")}` : "Not connected yet")}</small></span>
          <span className={`tag ${server.connected ? "good" : server.problem ? "bad" : "mid"}`}>{server.connected ? "Connected" : server.problem ? "Failed" : "New"}</span><button onClick={() => void save({ name: server.name, remove: true })}>Remove</button></div>
      ))}
      {changed && <p className="notice line"><span>Open the project again to use the change. Your chats are kept.</span><button disabled={state.working !== null} onClick={() => state.engine && void buzzard.open(state.engine.workspace)}>Open again</button></p>}
      <details><summary>Add a server</summary>
        <form onSubmit={(event) => {
          event.preventDefault();
          const pairs = variables.split("\n").map((line) => /^\s*([^=:\s]+)\s*[=:]\s*(.*)$/.exec(line)).filter((match): match is RegExpExecArray => match !== null).map((match) => [match[1], match[2].trim()]);
          void save({ name: name.trim(), address: address.trim(), variables: Object.fromEntries(pairs) });
        }}>
          <div className="field"><label htmlFor="mcp-name">Name</label><input id="mcp-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="github" /></div>
          <div className="field"><label htmlFor="mcp-address">Command that starts it, or its https address</label><input id="mcp-address" className="mono" value={address} onChange={(event) => setAddress(event.target.value)} placeholder="npx -y @modelcontextprotocol/server-github" /></div>
          <div className="field"><label htmlFor="mcp-variables">Variables or headers (optional)</label><textarea id="mcp-variables" className="mono" rows={3} value={variables} onChange={(event) => setVariables(event.target.value)} placeholder="NAME=value, one per line" /><small>Stored on this computer in your Buzzard folder. Values are not shown again.</small></div>
          <button className="primary" disabled={!name.trim() || !address.trim()}>Add server</button></form></details>
    </>
  );
};

export const Prompts: Part = ({ shell: { buzzard } }) => {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [done, setDone] = useSaved();
  const save = async (which: string, value: string) => {
    const saved = await buzzard.request("commands/save", { name: which, text: value });
    await buzzard.load("commands");
    return saved !== null;
  };
  const edit = (item: CustomCommand) => { setName(item.name); setText(item.text); document.getElementById("prompt-name")?.focus(); };
  return (
    <>
      <p>Save a request that you make often, then type <code>/name</code> in any chat. <code>$ARGUMENTS</code> becomes what you type after the name.</p>
      {buzzard.state.commands.map((item) => <div key={item.name} className="item"><span><code>/{item.name}</code><small>{item.description || item.text.slice(0, 120)}</small></span>
        {item.source === "user" ? <span className="line"><button onClick={() => edit(item)}>Change</button><button onClick={() => void save(item.name, "")}>Delete</button></span> : <small>From this project</small>}</div>)}
      <form onSubmit={async (event) => { event.preventDefault(); const saved = await save(name.trim(), text); setDone(saved); if (saved) { setName(""); setText(""); } }}>
        <div className="field"><label htmlFor="prompt-name">Name</label><input id="prompt-name" value={name} onChange={(event) => setName(event.target.value.replace(/^\//, "").replace(/\s+/g, "-"))} placeholder="release-notes" /></div>
        <div className="field"><label htmlFor="prompt-text">Request</label><textarea id="prompt-text" rows={5} value={text} onChange={(event) => setText(event.target.value)} placeholder="Write release notes for version $ARGUMENTS from the commits since the last tag. Do not change any files." /></div>
        <div className="line"><button className="primary" disabled={!name.trim() || !text.trim()}>Save</button><Saved show={done} /></div></form>
    </>
  );
};
