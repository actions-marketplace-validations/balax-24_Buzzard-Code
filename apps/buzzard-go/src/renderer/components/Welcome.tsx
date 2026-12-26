import React, { useEffect, useState } from "react";

interface Props {
  opening: boolean;
  onOpen: (folder: string) => Promise<void>;
  onChoose: () => Promise<void>;
}

export const Welcome: React.FC<Props> = ({ opening, onOpen, onChoose }) => {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => void window.buzzard.recentProjects().then(setRecent), []);

  return (
    <section className="page welcome">
      <h1>See what your AI's code really does.</h1>
      <p className="lead">Open a project. X-ray a change to see which answers it alters, or give one task to several agents and let their tests judge each other.</p>
      <button className="primary large" onClick={() => void onChoose()} disabled={opening}>{opening ? "Opening…" : "Open a project"}</button>
      {recent.length > 0 && (
        <>
          <h2>Recent projects</h2>
          <ul className="recent">
            {recent.map((folder) => (
              <li key={folder}>
                <button onClick={() => void onOpen(folder)} disabled={opening}>
                  <strong>{folder.split(/[\\/]/).filter(Boolean).pop()}</strong><small>{folder}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
};
