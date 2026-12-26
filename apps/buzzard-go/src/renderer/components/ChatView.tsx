import React, { useEffect, useRef, useState } from "react";
import { Buzzard, Message } from "../useBuzzard";
import { ImportModal } from "./ImportModal";
import { ToolCard } from "./ToolCard";

const Reply: React.FC<{ message: Message; working?: boolean }> = ({ message, working }) => (
  <article className={`message ${message.role}`}>
    <h3>{message.role === "user" ? "You" : "Buzzard"}{working && <span className="pulse" role="status" aria-label="Working" />}</h3>
    {message.tools.map((tool, index) => <ToolCard key={index} tool={tool} />)}
    {message.text && <div className="text">{message.text}</div>}
    {message.evidence && <pre className="evidence">{message.evidence.replace(/\*\*/g, "")}</pre>}
  </article>
);

export const ChatView: React.FC<{ buzzard: Buzzard }> = ({ buzzard }) => {
  const { state, start, stop } = buzzard;
  const [text, setText] = useState("");
  const [importing, setImporting] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const busy = state.working !== null;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" }); // no return value: it is a promise, and React would call it
  }, [state.messages.length, state.live]);

  const send = () => {
    if (!text.trim() || busy) return;
    void start("chat", "run/start", { goal: text.trim(), planMode: state.planMode }, text.trim());
    setText("");
  };

  return (
    <section className="page chat">
      <div className="talk">
        {state.messages.length === 0 && !state.live && (
          <>
            <h1>Ask Buzzard.</h1>
            <p className="lead">It asks before every edit and command, and it can't call a task done until your tests pass.</p>
            {state.project && !state.project.modelConfigured ? (
              <div className="note">
                <p>Chat needs an AI model. Setup opens in a separate window, where you pick one and enter its key. X-ray and trials work without this.</p>
                <button className="primary" onClick={() => void window.buzzard.openModelSetup()}>Choose a model</button>
                <button onClick={() => state.engine && void buzzard.open(state.engine.workspace)}>I've finished setup</button>
              </div>
            ) : <p className="soft">Model: {state.engine?.model}. <button className="link" onClick={() => void window.buzzard.openModelSetup()}>Change it</button></p>}
            {state.tasks.length > 0 && (
              <>
                <h2>Unfinished tasks</h2>
                <ul className="recent">
                  {state.tasks.slice(0, 8).map((task) => (
                    <li key={task.taskId}><button disabled={busy} onClick={() => void start("chat", "run/resume", { taskId: task.taskId }, `Continue: ${task.goal}`)}>
                      <strong>{task.goal || task.taskId}</strong><small>Continue from step {task.turn}</small></button></li>
                  ))}
                </ul>
              </>
            )}
            <button className="link" onClick={() => setImporting(true)}>Continue a session from another agent</button>
          </>
        )}
        {state.messages.map((message, index) => <Reply key={index} message={message} />)}
        {state.live && <Reply message={state.live} working />}
        <div ref={end} />
      </div>
      <form className="ask" onSubmit={(event) => { event.preventDefault(); send(); }}>
        <label htmlFor="ask" className="hidden">Your request</label>
        <textarea id="ask" rows={2} value={text} disabled={busy} placeholder={busy ? "Working…" : "Fix the failing test in pricing.py"}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }} />
        <div className="controls">
          <label className="check"><input type="checkbox" checked={state.planMode} disabled={busy} onChange={(event) => void buzzard.setPlanMode(event.target.checked)} /> Plan only, change nothing</label>
          {state.messages.length > 0 && !busy && <button type="button" onClick={buzzard.newChat}>Clear the chat</button>}
          {state.working === "chat" ? <button type="button" onClick={stop} disabled={state.stopping}>{state.stopping ? "Stopping…" : "Stop"}</button>
            : <button className="primary" disabled={busy || !text.trim()}>Send</button>}
        </div>
      </form>
      {importing && <ImportModal onClose={() => setImporting(false)} onImported={(taskId) => {
        setImporting(false);
        void start("chat", "run/resume", { taskId }, "Continue the imported session");
      }} />}
    </section>
  );
};
