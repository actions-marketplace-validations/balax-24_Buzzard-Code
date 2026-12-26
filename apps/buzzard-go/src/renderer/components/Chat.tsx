import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, History, ScanLine, ShieldCheck } from "lucide-react";
import { Shell } from "../commands";
import { Buzzard, Message } from "../useBuzzard";
import { Composer } from "./Composer";
import { Markdown } from "./Markdown";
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

const Item: React.FC<{ message: Message; shell: Shell; working?: boolean; last?: boolean }> = ({ message, shell, working, last }) => {
  const { buzzard, show } = shell;
  const python = buzzard.state.changes?.files.some((file) => file.path.endsWith(".py"));
  if (message.role === "user") return <article className="user">{message.text}</article>;
  if (message.role === "note") return <article className="note"><Markdown text={message.text} /></article>;
  const passed = message.evidence && !/✕/.test(message.evidence);
  return (
    <article className="reply" data-failed={message.failed}>
      {message.tools.length > 0 && <div className="toolbox">{message.tools.map((tool, index) => <ToolLine key={index} tool={tool} />)}</div>}
      {message.text && <Markdown text={message.text} />}
      {working && <p className="thinking" role="status"><span className="dot" aria-hidden /> {buzzard.state.stopping ? "Stopping" : "Working"}</p>}
      {message.evidence && (
        <details className="evidence" open={!passed}>
          <summary><ShieldCheck size={15} aria-hidden /> Evidence report <ChevronRight size={14} className="chevron" aria-hidden /></summary>
          <Markdown text={message.evidence.replace(/^\*\*Evidence Report\*\*\s*/, "")} />
        </details>
      )}
      {!working && message.taskId && message.tools.length > 0 && (
        <div className="after">
          {last && python && <button className="ghost" disabled={buzzard.state.working !== null} onClick={() => { show("xray"); void buzzard.check("xray", {}); }}><ScanLine size={14} aria-hidden /> X-ray the changes</button>}
          <Rewind buzzard={buzzard} taskId={message.taskId} />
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
          <button onClick={() => show("xray")}><strong>X-ray my changes</strong><small>{changed ? `See which answers ${changed} changed file${changed === 1 ? "" : "s"} alter${changed === 1 ? "s" : ""}` : "See which answers a change alters"}</small></button>
          <button onClick={() => show("trial")}><strong>Put agents on trial</strong><small>Same task, several agents, and their tests judge</small></button>
          <button onClick={() => void buzzard.send("Review the uncommitted git diff of this repository for bugs and risks. Do not change any files.")}><strong>Review my changes</strong><small>Bugs and risks before you commit</small></button>
          {last ? <button onClick={() => void buzzard.resume(last)}><strong>Continue where you stopped</strong><small className="cut">{last.goal}</small></button>
            : <button onClick={() => shell.importSession()}><strong>Continue another agent's session</strong><small>Claude Code, Codex, Antigravity or ChatGPT</small></button>}
        </div>
      </section>
    );
  }
  return (
    <section className="chat">
      <div className="list" ref={list} onScroll={({ currentTarget: box }) => { follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80; }}>
        {state.messages.map((message, index) => <Item key={index} message={message} shell={shell} last={index === state.messages.length - 1} />)}
        {state.live && <Item message={state.live} shell={shell} working />}
      </div>
      {composer}
    </section>
  );
};
