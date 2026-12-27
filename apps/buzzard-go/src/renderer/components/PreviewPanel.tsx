import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Camera, ExternalLink, Monitor, RefreshCw, Smartphone, Square, X } from "lucide-react";
import { PreviewSource, PreviewState } from "../../shared/types";
import { Buzzard } from "../useBuzzard";

const KINDS: [PreviewSource["kind"], string, string][] = [
  ["command", "A command", "npm run dev"], ["folder", "A folder", "public"], ["address", "An address", "localhost:3000"],
];
const HELP = {
  command: "Starts the project's own server. Windows asks you before a new command runs.",
  folder: "Shows the index.html in this folder of the project. Empty means the project's top folder.",
  address: "For a server that you started yourself, on this computer.",
};

/** What the page reported, for the model. It is quoted, because a page can say anything. */
const reported = (errors: string[]) => errors.slice(-8).map((text) => `> ${text.replace(/\s+/g, " ").slice(0, 400)}`).join("\n");

/** The website being built, beside the chat. The page itself is a separate view that lies over `.stand`. */
export const PreviewPanel: React.FC<{ buzzard: Buzzard; state: PreviewState; covered: boolean; onClose: () => void; onAsk: () => void }> = ({ buzzard, state, covered, onClose, onAsk }) => {
  const [source, setSource] = useState<PreviewSource | null>(null);
  const [phone, setPhone] = useState(false);
  const [address, setAddress] = useState<string | null>(null); // while it is being typed
  const [text, setText] = useState("");
  const [camera, setCamera] = useState(true);
  const stand = useRef<HTMLDivElement>(null);
  const running = state.status === "running";
  const { changes, working, project, queue } = buzzard.state;
  const { problem } = buzzard;

  useEffect(() => {
    void window.buzzard.previewSource().then((answer) => { if (answer.ok) setSource(answer.value); });
  }, []);

  // The view follows the place that the layout gives it, and steps aside for dialogs
  const shown = running && !covered && !state.problem;
  useEffect(() => {
    const box = stand.current;
    if (!shown || !box) return window.buzzard.placePreview(null);
    const place = () => {
      const { x, y, width, height } = box.getBoundingClientRect();
      window.buzzard.placePreview({ x, y, width, height });
    };
    const observer = new ResizeObserver(place);
    observer.observe(box);
    window.addEventListener("resize", place);
    place();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.buzzard.placePreview(null);
    };
  }, [shown, phone, state.errors.length > 0, state.blocked !== ""]);

  // A folder has no server that tells the page about edits
  const seen = useRef(changes);
  useEffect(() => {
    if (seen.current !== changes && running && state.kind === "folder") void window.buzzard.goPreview("reload");
    seen.current = changes;
  }, [changes, running, state.kind]);

  const attempt = useCallback(async (work: Promise<{ ok: boolean; error?: string }>) => {
    const answer = await work;
    if (!answer.ok) problem(answer.error ?? "The preview could not do this.");
  }, [problem]);
  const start = (event: React.FormEvent) => {
    event.preventDefault();
    if (source) void attempt(window.buzzard.startPreview(source.kind, source.value));
  };
  const ask = async (words: string) => {
    const picture = camera ? await window.buzzard.previewPicture() : null;
    if (picture && !picture.ok) return problem(picture.error);
    const message = `${words}\n\n(This is about the page ${state.address}.${picture ? " A picture of it is attached." : ""}${state.errors.length ? ` The page reported these errors, quoted:\n\n${reported(state.errors)}\n\n` : ""})`;
    if (working === "chat") buzzard.setQueue([...queue, { text: message, pictures: picture ? [picture.value] : [] }]);
    else void buzzard.send(message, picture ? [picture.value.path] : []);
    setText("");
    onAsk();
  };
  const canAsk = Boolean(project?.modelConfigured) && (working === null || working === "chat");

  return (
    <aside className="panel preview" aria-label="Preview">
      <header>
        {running ? <>
          <button className="icon" aria-label="Back" title="Back" onClick={() => void window.buzzard.goPreview("back")}><ArrowLeft size={15} /></button>
          <button className="icon" aria-label="Reload the page" title="Reload the page" onClick={() => void window.buzzard.goPreview("reload")}><RefreshCw size={14} /></button>
          <form className="grow" onSubmit={(event) => { event.preventDefault(); if (address !== null) void attempt(window.buzzard.goPreview(address)); setAddress(null); }}>
            <input aria-label="Address" spellCheck={false} value={address ?? state.address} onChange={(event) => setAddress(event.target.value)} onBlur={() => setAddress(null)} /></form>
          <button className="icon" aria-pressed={phone} aria-label={phone ? "Show it full width" : "Show it as on a phone"} title={phone ? "Show it full width" : "Show it as on a phone"} onClick={() => setPhone(!phone)}>{phone ? <Monitor size={15} /> : <Smartphone size={15} />}</button>
          <button className="icon" aria-label="Open in your browser" title="Open in your browser" onClick={() => void window.buzzard.previewOutside(false)}><ExternalLink size={14} /></button>
          <button className="icon" aria-label="Stop the preview" title="Stop the preview" onClick={() => void window.buzzard.stopPreview()}><Square size={12} fill="currentColor" /></button>
        </> : <><strong>Preview</strong><span className="grow" /></>}
        <button className="icon" aria-label="Close" onClick={onClose}><X size={15} /></button>
      </header>
      {!running && (
        <form className="content" onSubmit={start}>
          <p className="soft">See the website you are building while Buzzard works on it.</p>
          {source && <>
            <div className="tabs">{KINDS.map(([kind, name]) => <button key={kind} type="button" aria-pressed={source.kind === kind} onClick={() => setSource({ kind, value: "", note: "" })}>{name}</button>)}</div>
            <div className="field"><label htmlFor="preview-value">{KINDS.find(([kind]) => kind === source.kind)?.[1].replace(/^An? /, "").replace(/^./, (letter) => letter.toUpperCase())}</label>
              <input id="preview-value" className="mono" spellCheck={false} value={source.value} placeholder={KINDS.find(([kind]) => kind === source.kind)?.[2]} disabled={state.status === "starting"} onChange={(event) => setSource({ ...source, value: event.target.value, note: "" })} /><small>{HELP[source.kind]}</small></div>
            {source.note && <p className="notice">{source.note}</p>}
            {state.status === "starting" ? <div className="line"><span className="dot" aria-hidden /><span role="status">Waiting for the page…</span><button type="button" onClick={() => void window.buzzard.stopPreview()}>Stop</button></div>
              : <button className="primary" disabled={source.kind !== "folder" && !source.value.trim()}>Show it</button>}
          </>}
          {state.status === "failed" && <><p className="notice" role="alert">{state.problem}</p>{state.log && <pre className="block">{state.log.trim().split("\n").slice(-25).join("\n")}</pre>}</>}
        </form>
      )}
      {running && <>
        {state.blocked && <div className="strip mid"><span className="cut">Not opened here, because it leaves your project: {state.blocked}</span><button className="ghost" onClick={() => void window.buzzard.previewOutside(true)}>Open in browser</button></div>}
        {state.problem && <div className="strip bad" role="alert"><span>{state.problem}</span><button className="ghost" onClick={() => void window.buzzard.goPreview("reload")}>Reload</button></div>}
        {state.errors.length > 0 && <div className="strip bad"><span className="cut" title={state.errors.join("\n")}>{state.errors.length === 1 ? "1 error" : `${state.errors.length} errors`} on this page: {state.errors.at(-1)}</span>
          <button className="ghost" disabled={!canAsk} onClick={() => void ask("This page has errors. Find the cause in the project and fix it.")}>Have Buzzard fix it</button></div>}
        <div className="frame"><div className="stand" ref={stand} data-phone={phone} /></div>
        <form className="wish" onSubmit={(event) => { event.preventDefault(); if (text.trim() && canAsk) void ask(text.trim()); }}>
          <button type="button" className="icon" aria-pressed={camera} aria-label="Send a picture of the page along" title={camera ? "A picture of the page goes along" : "Without a picture"} onClick={() => setCamera(!camera)}><Camera size={15} /></button>
          <input aria-label="What should change on this page?" placeholder={project?.modelConfigured ? "What should change on this page?" : "Choose a model in Settings to ask for changes"} disabled={!project?.modelConfigured} value={text} onChange={(event) => setText(event.target.value)} />
          <button className="round" aria-label="Send" disabled={!text.trim() || !canAsk}><ArrowUp size={17} /></button>
        </form>
      </>}
    </aside>
  );
};
