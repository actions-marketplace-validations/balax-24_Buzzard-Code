import React, { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronDown, Paperclip, Square, X } from "lucide-react";
import { Attachment, Mode, Reply } from "../../shared/types";
import { COMMANDS, runCommand, Shell } from "../commands";
import { usePrefs } from "../prefs";

const MODES: Record<Mode, [name: string, help: string]> = {
  ask: ["Ask first", "Asks before every edit and command"], edits: ["Edit freely", "Edits files without asking; still asks before commands"], plan: ["Plan only", "Reads and plans; changes nothing"],
};
interface Option { value: string; label: string; help: string }

const ModelMenu: React.FC<{ shell: Shell; onClose: () => void }> = ({ shell, onClose }) => {
  const { buzzard, show } = shell;
  const models = buzzard.state.models;
  const [filter, setFilter] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) onClose(); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [onClose]);
  const found = (models?.available ?? []).filter((name) => name.toLowerCase().includes(filter.toLowerCase())).slice(0, 60);
  const pick = (name: string) => { onClose(); void buzzard.selectModel(name); };
  return (
    <div className="menu models" ref={box} onKeyDown={(event) => event.key === "Escape" && onClose()}>
      <input autoFocus aria-label="Find or type a model" placeholder="Find or type a model" value={filter} onChange={(event) => setFilter(event.target.value)}
             onKeyDown={(event) => { if (event.key === "Enter" && filter.trim()) { event.preventDefault(); pick(found[0] ?? filter.trim()); } }} />
      <div className="options">{found.map((name) => <button type="button" key={name} aria-current={name === models?.active} onClick={() => pick(name)}>{name}</button>)}</div>
      {models?.problem && <p className="soft">The list could not be loaded: {models.problem}</p>}
      {!found.length && !models?.problem && <p className="soft">{filter ? `Press Enter to use "${filter}".` : "This provider lists no models. Type a name."}</p>}
      <button type="button" className="link" onClick={() => { onClose(); show("settings", "models"); }}>Providers and keys</button>
    </div>
  );
};

export const Composer: React.FC<{ shell: Shell; modelMenu: boolean; setModelMenu: (open: boolean) => void }> = ({ shell, modelMenu, setModelMenu }) => {
  const { buzzard } = shell;
  const { state } = buzzard;
  const [text, setText] = useState("");
  const [options, setOptions] = useState<Option[]>([]);
  const [chosen, setChosen] = useState(0);
  const [sent, setSent] = useState<string[]>([]);
  const [back, setBack] = useState(0);
  const [pictures, setPictures] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const { sendWith } = usePrefs();
  const field = useRef<HTMLTextAreaElement>(null);
  const busy = state.working !== null;
  const mode = state.status?.mode ?? "ask";
  const attempts = state.status?.attempts ?? 1;

  useEffect(() => {
    if (!field.current) return;
    field.current.style.height = "auto";
    field.current.style.height = `${Math.min(field.current.scrollHeight, 260)}px`;
  }, [text]);
  useEffect(() => {
    if (!busy) field.current?.focus();
  }, [busy, state.engine]);

  useEffect(() => { // "/" lists commands, "@" finds files
    setChosen(0);
    const slash = /^\/([\w-]*)$/.exec(text);
    if (slash) {
      const own = state.commands.map((item) => ({ value: `/${item.name} `, label: `/${item.name}`, help: item.description || "Your command" }));
      const all = COMMANDS.map((item) => ({ value: item.hint ? `/${item.name} ` : `/${item.name}`, label: `/${item.name}${item.hint ? ` ${item.hint}` : ""}`, help: item.help }));
      return setOptions([...own, ...all].filter((item) => item.label.slice(1).startsWith(slash[1].toLowerCase())));
    }
    const mention = /(?:^|\s)@([\w./\\-]*)$/.exec(text);
    if (!mention) return setOptions([]);
    let current = true;
    void window.buzzard.request<{ files: string[] }>("files/find", { prefix: mention[1] }).then((answer) => {
      if (current && answer.ok) setOptions(answer.value.files.map((file) => ({ value: text.slice(0, text.length - mention[1].length) + file + " ", label: file, help: "" })));
    });
    return () => { current = false; };
  }, [text, state.commands]);

  const send = (value = text) => {
    const line = value.trim();
    if (!line) return;
    if (line.startsWith("/") && !line.slice(1).split(/\s/)[0].includes("/")) {
      if (busy && !/^\/(kill|console|settings|usage|status|diff|git|log)\b/.test(line)) return buzzard.problem("Buzzard is working. Stop it first, or wait.");
      if (!runCommand(shell, line)) return buzzard.problem(`There is no command ${line.split(/\s/)[0]}. Type / to see them all.`);
    } else if (state.working === "chat") buzzard.setQueue([...state.queue, { text: line, pictures }]);
    else if (busy) return buzzard.problem("A check is running. Stop it first, or wait.");
    else void buzzard.send(line, pictures.map((item) => item.path));
    setPictures([]);
    setSent((lines) => [...lines, line]);
    setBack(0);
    setText("");
  };
  /** Pictures go along with the message; other files are mentioned in it. */
  const add = (answer: Reply<Attachment | Attachment[]>) => {
    if (!answer.ok) return buzzard.problem(answer.error);
    const files = Array.isArray(answer.value) ? answer.value : [answer.value];
    setPictures((list) => [...list, ...files.filter((file) => file.picture)].slice(0, 10));
    const mentions = files.filter((file) => !file.picture).map((file) => `@${file.path} `).join("");
    if (mentions) setText((value) => (value && !value.endsWith(" ") ? `${value} ` : value) + mentions);
    field.current?.focus();
  };
  const receive = async (files: FileList) => {
    for (const file of [...files].slice(0, 10)) add(await window.buzzard.attach(file.name || "picture.png", await file.arrayBuffer()));
  };
  const take = (option: Option) => {
    setText(option.value);
    if (option.value.startsWith("/") && !option.value.endsWith(" ")) send(option.value);
    field.current?.focus();
  };
  const recall = (step: number) => {
    const next = Math.min(Math.max(back + step, 0), sent.length);
    setBack(next);
    setText(next ? sent[sent.length - next] : "");
  };
  const onKey = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (options.length) {
      if (move) { event.preventDefault(); return setChosen((chosen + move + options.length) % options.length); }
      if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) { event.preventDefault(); return take(options[chosen]); }
      if (event.key === "Escape") { event.preventDefault(); return setOptions([]); }
    }
    if (event.key === "Enter" && (sendWith === "ctrl" ? event.ctrlKey || event.metaKey : !event.shiftKey)) { event.preventDefault(); return send(); }
    if (event.key === "Escape" && state.working === "chat") return buzzard.stop();
    if (move && (!text || back > 0)) { event.preventDefault(); recall(-move); }
  };

  return (
    <div className="composer" data-dragging={dragging} onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
         onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
         onDrop={(event) => { event.preventDefault(); setDragging(false); void receive(event.dataTransfer.files); }}>
      {options.length > 0 && (
        <div className="menu options" role="listbox" id="suggestions" aria-label="Suggestions">
          {options.map((option, index) => (
            <button type="button" key={option.label} role="option" aria-selected={index === chosen} tabIndex={-1}
                    ref={index === chosen ? (element) => { element?.scrollIntoView({ block: "nearest" }); } : undefined} onClick={() => take(option)}>
              <code>{option.label}</code><small>{option.help}</small>
            </button>
          ))}
        </div>
      )}
      {modelMenu && <ModelMenu shell={shell} onClose={() => setModelMenu(false)} />}
      {state.queue.length > 0 && (
        <ol className="queue" aria-label="Waiting messages">
          {state.queue.map((item, index) => <li key={index}><span className="cut">{item.text}</span><small>{state.working ? "Next" : "Waiting"}</small>
            {!state.working && index === 0 && <button className="ghost" onClick={() => { buzzard.setQueue(state.queue.slice(1)); void buzzard.send(item.text, item.pictures.map((picture) => picture.path)); }}>Send now</button>}
            <button className="icon" aria-label="Do not send this" onClick={() => buzzard.setQueue(state.queue.filter((_, place) => place !== index))}><X size={13} /></button></li>)}
        </ol>
      )}
      {pictures.length > 0 && (
        <div className="pictures">{pictures.map((item) => (
          <figure key={item.path}>{item.preview ? <img src={item.preview} alt={item.path} /> : <figcaption className="cut">{item.path}</figcaption>}
            <button className="icon" aria-label={`Remove ${item.path}`} onClick={() => setPictures(pictures.filter((other) => other !== item))}><X size={13} /></button></figure>))}</div>
      )}
      <label htmlFor="message" className="hidden">Message</label>
      <textarea id="message" ref={field} rows={1} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={onKey} aria-controls="suggestions"
                onPaste={(event) => { if (event.clipboardData.files.length) { event.preventDefault(); void receive(event.clipboardData.files); } }}
                placeholder={state.working === "chat" ? "Type the next message. It is sent when Buzzard is done. Escape stops." : "Describe a task, or type / for commands and @ for files"} />
      <div className="tools">
        <button type="button" className="icon" aria-label="Attach pictures or files" title="Attach pictures or files" onClick={() => void window.buzzard.chooseAttachments().then(add)}><Paperclip size={16} /></button>
        <label className="pick" title={MODES[mode][1]}><span className="hidden">Permissions</span>
          <select value={mode} disabled={busy} onChange={(event) => void buzzard.setMode(event.target.value as Mode)}>
            {Object.entries(MODES).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
        <label className="pick" title="Runs a task several times in separate copies and keeps the best verified result"><span className="hidden">Attempts</span>
          <select value={attempts} disabled={busy} onChange={(event) => void buzzard.setAttempts(Number(event.target.value))}>
            {[1, 2, 3, 4, 5].map((count) => <option key={count} value={count}>{count === 1 ? "1 attempt" : `Best of ${count}`}</option>)}
          </select></label>
        <span className="grow" />
        {state.usage?.contextPercent != null && <small title="How full the model's context was at the last request">{state.usage.contextPercent}% context</small>}
        <button type="button" className="ghost" disabled={busy} aria-expanded={modelMenu} onClick={() => setModelMenu(!modelMenu)}><span className="cut">{state.models?.active || state.engine?.model}</span><ChevronDown size={14} aria-hidden /></button>
        {state.working === "chat" ? <button type="button" className="round" onClick={buzzard.stop} disabled={state.stopping} aria-label="Stop"><Square size={13} fill="currentColor" /></button>
          : <button type="button" className="round" onClick={() => send()} disabled={!text.trim()} aria-label="Send"><ArrowUp size={17} /></button>}
      </div>
    </div>
  );
};
