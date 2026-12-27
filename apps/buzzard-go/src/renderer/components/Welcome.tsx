import React, { useEffect, useState } from "react";
import { Folder, FolderOpen } from "lucide-react";
import { AppIcon } from "./BuzzardMark";
import { UpdateButton } from "./Update";

interface Props {
  opening: boolean;
  problem: string | null;
  onOpen: (folder: string) => Promise<void>;
  onChoose: () => Promise<void>;
}
const nameOf = (folder: string) => folder.split(/[\\/]/).filter(Boolean).pop();

export const Welcome: React.FC<Props> = ({ opening, problem, onOpen, onChoose }) => {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => void window.buzzard.recentProjects().then(setRecent), []);
  return (
    <main className="welcome">
      <div className="dragbar" />
      <AppIcon size={76} />
      <h1>Buzzard Go</h1>
      <p className="soft">A coding agent that has to prove its work, and a judge for all the others.</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="primary" onClick={() => void onChoose()} disabled={opening}><FolderOpen size={16} aria-hidden /> {opening ? "Opening…" : "Open a project"}</button>
      <UpdateButton busy={opening} />
      {recent.length > 0 && (
        <section>
          <h2>Recent</h2>
          {recent.map((folder) => (
            <button key={folder} className="row" onClick={() => void onOpen(folder)} disabled={opening}><Folder size={16} aria-hidden /><strong>{nameOf(folder)}</strong><small className="cut">{folder}</small></button>
          ))}
        </section>
      )}
      <button className="link credit" onClick={() => void window.buzzard.openHelp("https://balaharish.is-a.dev")}>Developed by Balaharish Saravanan</button>
      <small>Version {__APP_VERSION__}</small>
    </main>
  );
};
