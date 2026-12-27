import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, History, Import, Pencil, RotateCcw, Scale, ScanLine, SearchCheck, ShieldCheck } from "lucide-react";
import { Shell } from "../commands";
import { Buzzard, Message } from "../useBuzzard";
import { Composer } from "./Composer";
import { usePrefs } from "../prefs";
import { CopyButton, Markdown } from "./Markdown";
import { ToolLine } from "./ToolLine";

/** Puts the project's files back to where a task was after one of its steps. */
const Rewind: React.FC<{ buzzard: Buzzard; taskId: string }> = ({ buzzard, taskId }) => {
  const [turns, setTurns] = useState<number[] | null>(null);
  const [turn, setTurn] = useState(0);
  const look = async () => {
    const found = await buzzard.request<{ turns: number[] }>("checkpoint/listTask", { taskId });
    if (!found) return;
    setTurns(found.turns);
    setTurn(found.turns[0] ?? 0);
  };
  const restore = async () => {
    const done = await buzzard.request<{ message: string }>("checkpoint/restoreTask", { taskId, turn });
    setTurns(null);
    if (done) buzzard.note(done.message);
    await buzzard.load("changes", "project");
  };
  if (!turns) return <button className="ghost" disabled={buzzard.state.working !== null} onClick={() => void look()}><History size={14} aria-hidden /> Rewind files</button>;
  if (!turns.length) return <small>This task saved no checkpoints.</small>;
  return (
    <span className="rewind">
      <label>Back to step <select value={turn} onChange={(event) => setTurn(Number(event.target.value))}>{turns.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <button onClick={() => void restore()}>Rewind all project files</button><button className="ghost" onClick={() => setTurns(null)}>Cancel</button>
    </span>
  );
};

/** The user's own message, which can be changed and sent again. */
const Question: React.FC<{ message: Message; index: number; buzzard: Buzzard }> = ({ message, index, buzzard }) => {
  const [text, setText] = useState<string | null>(null);
  const { state } = buzzard;
  if (text !== null) {
    return (
      <form className="edit" onSubmit={(event) => { event.preventDefault(); setText(null); if (text.trim()) void buzzard.resend(state.messages, index, state.chatId, text.trim()); }}>
        <label htmlFor="edit" className="hidden">Your message</label><textarea id="edit" autoFocus rows={Math.min(8, text.split("\n").length + 1)} value={text} onChange={(event) => setText(event.target.value)} />
        <div className="line"><small>The messages after this one are replaced. Files in your project stay as they are.</small><span className="grow" /><button type="button" onClick={() => setText(null)}>Cancel</button><button className="primary">Send again</button></div>
      </form>
    );
  }
  return (
    <article className="question">
      <div className="user">{message.text}{message.pictures?.map((path) => <small key={path}>{path.split("/").pop()}</small>)}</div>
      <div className="acts"><CopyButton text={() => message.text} label="Copy the message" />
        <button className="icon" aria-label="Change and send again" title="Change and send again" disabled={state.working !== null} onClick={() => setText(message.text)}><Pencil size={14} /></button></div>
    </article>
  );
};

const time = (at: number) => new Date(at).toLocaleString([], new Date(at).toDateString() === new Date().toDateString() ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" });
const length = (seconds: number) => (seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`);

const Item: React.FC<{ message: Message; index: number; shell: Shell; working?: boolean; last?: boolean }> = ({ message, index, shell, working, last }) => {
  const prefs = usePrefs();
  const { buzzard, show } = shell;
  const retry = () => {
    const { messages, chatId } = buzzard.state;
    const asked = messages.map((item) => item.role).lastIndexOf("user", index);
    if (asked >= 0) void buzzard.resend(messages, asked, chatId, messages[asked].text);
  };
  const python = buzzard.state.changes?.files.some((file) => file.path.endsWith(".py"));
  if (message.role === "user") return <Question message={message} index={index} buzzard={buzzard} />;
  if (message.role === "note") return <article className="note"><Markdown text={message.text} /></article>;
  const passed = message.evidence && !/✕/.test(message.evidence);
  return (
    <article className="reply" data-failed={message.failed}>
      {message.tools.length > 0 && <div className="toolbox">{message.tools.map((tool, index) => <ToolLine key={index} tool={tool} />)}</div>}
      {message.text && <Markdown text={message.text} />}
      {working && <p className="thinking" role="status"><span className="dot" aria-hidden /> {buzzard.state.stopping ? "Stopping" : "Working"}</p>}
      {message.evidence && (
        <details className="evidence" open={!passed || prefs.evidence === "always"}>
          <summary><ShieldCheck size={15} aria-hidden /> Evidence report <ChevronRight size={14} className="chevron" aria-hidden /></summary>
          <Markdown text={message.evidence.replace(/^\*\*Evidence Report\*\*\s*/, "")} />
        </details>
      )}
      {!working && (
        <div className="after">
          <CopyButton text={() => message.text} label="Copy the answer" />
          {last && <button className="icon" aria-label="Try again" title="Try again" disabled={buzzard.state.working !== null} onClick={retry}><RotateCcw size={14} /></button>}
          <small>{[message.model, message.seconds !== undefined && length(message.seconds), message.at && time(message.at)].filter(Boolean).join(", ")}</small>
          {last && python && message.tools.length > 0 && <button className="ghost" disabled={buzzard.state.working !== null} onClick={() => { show("xray"); void buzzard.check("xray", {}); }}><ScanLine size={14} aria-hidden /> X-ray the changes</button>}
          {message.taskId && message.tools.length > 0 && <Rewind buzzard={buzzard} taskId={message.taskId} />}
        </div>
      )}
    </article>
  );
};

export const Chat: React.FC<{ shell: Shell; modelMenu: boolean; setModelMenu: (open: boolean) => void }> = ({ shell, modelMenu, setModelMenu }) => {
  const { buzzard, show } = shell;
  const { state } = buzzard;
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const empty = state.messages.length === 0 && !state.live;
  const changed = state.changes?.files.length ?? 0;
  useEffect(() => { // stays at the end unless the user has scrolled up to read
    if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [state.messages, state.live]);

  const composer = <Composer shell={shell} modelMenu={modelMenu} setModelMenu={setModelMenu} />;
  if (empty) {
    const last = state.history.find((task) => task.unfinished);
    return (
      <section className="start">
        <h1>What should we work on?</h1>
        {composer}
        {state.project && !state.project.modelConfigured && (
          <p className="hint">Chat needs a model. <button className="link" onClick={() => show("settings", "models")}>Choose one</button> X-ray, Trial and Gate work without it.</p>
        )}
        <div className="ideas">
          <button onClick={() => show("xray")}><ScanLine size={17} aria-hidden /><strong>X-ray my changes</strong><small>{changed ? `See which answers ${changed} changed file${changed === 1 ? "" : "s"} alter${changed === 1 ? "s" : ""}` : "See which answers a change alters"}</small></button>
          <button onClick={() => show("trial")}><Scale size={17} aria-hidden /><strong>Put agents on trial</strong><small>Same task, several agents, and their tests judge</small></button>
          <button onClick={() => void buzzard.send("Review the uncommitted git diff of this repository for bugs and risks. Do not change any files.")}><SearchCheck size={17} aria-hidden /><strong>Review my changes</strong><small>Bugs and risks before you commit</small></button>
          {last ? <button onClick={() => void buzzard.resume(last)}><History size={17} aria-hidden /><strong>Continue where you stopped</strong><small className="cut">{last.goal}</small></button>
            : <button onClick={() => shell.importSession()}><Import size={17} aria-hidden /><strong>Continue another agent's session</strong><small>Claude Code, Codex, Antigravity or ChatGPT</small></button>}
        </div>
      </section>
    );
  }
  return (
    <section className="chat">
      <div className="list" ref={list} onScroll={({ currentTarget: box }) => { follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80; }}>
        {state.messages.map((message, index) => <Item key={index} index={index} message={message} shell={shell} last={index === state.messages.length - 1} />)}
        {state.live && <Item index={state.messages.length} message={state.live} shell={shell} working />}
      </div>
      {composer}
    </section>
  );
};
