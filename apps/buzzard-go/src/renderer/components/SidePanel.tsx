import React from "react";
import { ExternalLink, RefreshCw, X } from "lucide-react";
import { Buzzard } from "../useBuzzard";
import { Diff } from "./Diff";

type Tab = "changes" | "commits";

export const SidePanel: React.FC<{ buzzard: Buzzard; tab: Tab; setTab: (tab: Tab) => void; onClose: () => void; onCommit: () => void }> = ({ buzzard, tab, setTab, onClose, onCommit }) => {
  const { state } = buzzard;
  const files = state.changes?.files ?? [];
  const edit = async (file: string) => {
    const opened = await window.buzzard.openInEditor(file);
    if (!opened.ok) buzzard.problem(opened.error);
  };
  return (
    <aside className="panel" aria-label="Project changes">
      <header>
        <div className="tabs">
          <button aria-pressed={tab === "changes"} onClick={() => setTab("changes")}>Changes</button>
          <button aria-pressed={tab === "commits"} onClick={() => setTab("commits")}>Commits</button>
        </div>
        <span className="grow" />
        {files.length > 0 && <button className="ghost" onClick={onCommit}>Commit</button>}
        <button className="icon" aria-label="Look again" onClick={() => void buzzard.load("changes", "commits")}><RefreshCw size={14} /></button>
        <button className="icon" aria-label="Close" onClick={onClose}><X size={15} /></button>
      </header>
      <div className="content">
        {tab === "changes" && !files.length && <p className="soft">{state.project?.repository ? "Nothing has changed since the last commit." : "This folder has no Git history yet."}</p>}
        {tab === "changes" && files.map((file) => (
          <details key={file.path} className="file" open={files.length <= 4}>
            <summary><span className="cut" title={file.path}>{file.path}</span>{file.new && <small>New</small>}<small className="plus">+{file.added}</small>{!file.new && <small className="minus">-{file.removed}</small>}
              <button className="icon" aria-label={`Open ${file.path} in your editor`} onClick={(event) => { event.preventDefault(); void edit(file.path); }}><ExternalLink size={13} /></button></summary>
            {file.patch ? <Diff patch={file.patch} /> : <p className="soft">Not shown: this file is binary or large.</p>}
          </details>
        ))}
        {tab === "changes" && (state.changes?.more ?? 0) > 0 && <p className="soft">And {state.changes!.more} more files.</p>}
        {tab === "commits" && (state.commits.length ? <ul className="plain">{state.commits.map((commit) => <li key={commit.id}><p>{commit.subject}</p><small><code>{commit.id}</code> {commit.author}, {commit.when}</small></li>)}</ul> : <p className="soft">There are no commits yet.</p>)}
      </div>
    </aside>
  );
};
