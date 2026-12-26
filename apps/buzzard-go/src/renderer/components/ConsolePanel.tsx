import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Buzzard } from "../useBuzzard";

/** Runs any Buzzard command in the open project. */
export const ConsolePanel: React.FC<{ buzzard: Buzzard; onClose: () => void }> = ({ buzzard, onClose }) => {
  const { text, running } = buzzard.state.console;
  const [line, setLine] = useState("");
  const [lines, setLines] = useState<string[]>([]);
  const [back, setBack] = useState(0);
  const output = useRef<HTMLPreElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [text]);
  useEffect(() => {
    if (!running) field.current?.focus();
  }, [running]);
  const recall = (step: number) => {
    const next = Math.min(Math.max(back + step, 0), lines.length);
    setBack(next);
    setLine(next ? lines[lines.length - next] : "");
  };
  return (
    <section className="console" aria-label="Console">
      <header><strong>Console</strong><small>Every Buzzard command, in this project</small><span className="grow" />
        {running && <button className="ghost" onClick={() => void window.buzzard.stopCommand()}>Stop</button>}
        <button className="ghost" onClick={buzzard.clearConsole}>Clear</button><button className="icon" aria-label="Close the console" onClick={onClose}><X size={15} /></button></header>
      <pre ref={output} tabIndex={0}>{text || "Type a command without \"buzzard\", for example: doctor, tools, skills list, bench honesty, --help\n"}</pre>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (running || !line.trim()) return;
        void buzzard.console(line.trim());
        setLines([...lines, line.trim()]);
        setBack(0);
        setLine("");
      }}>
        <label htmlFor="command">buzzard</label>
        <input id="command" ref={field} value={line} disabled={running} spellCheck={false} autoComplete="off" onChange={(event) => setLine(event.target.value)}
               onKeyDown={(event) => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); recall(event.key === "ArrowUp" ? 1 : -1); } }} />
      </form>
    </section>
  );
};
