import React, { useState } from "react";
import { Download } from "lucide-react";
import { useUpdate } from "../updates";

const RELEASES = "https://github.com/balax-24/Buzzard-Code/releases";
/** Restarts into the new version. On success the window closes, so only a failure comes back. */
function useRestart(): [problem: string, restart: () => void] {
  const [problem, setProblem] = useState("");
  return [problem, () => void window.buzzard.installUpdate().then((answer) => { if (!answer.ok) setProblem(answer.error); })];
}

/** Appears in the side bar once a new version is ready. */
export const UpdateButton: React.FC<{ busy: boolean }> = ({ busy }) => {
  const update = useUpdate();
  const [problem, restart] = useRestart();
  if (update.status !== "ready") return null;
  return (
    <button className="row update" disabled={busy} onClick={restart} title={problem || (busy ? "Buzzard is working. Restart when it is done." : `Version ${update.version} is ready`)}>
      <Download size={16} aria-hidden /> Restart to update<small>{update.version}</small>
    </button>
  );
};

/** The state of updates in Settings, About. */
export const UpdateStatus: React.FC<{ busy: boolean }> = ({ busy }) => {
  const update = useUpdate();
  const [problem, restart] = useRestart();
  const text = {
    off: "Updates work in the installed Windows app.",
    idle: "",
    checking: "Looking for a new version…",
    current: "You have the newest version.",
    downloading: update.status === "downloading" ? `Downloading ${update.version}: ${update.percent}%` : "",
    ready: update.status === "ready" ? `Version ${update.version} is ready. It is installed when you restart or close the app.` : "",
    failed: "The update did not work. Check your connection and try again, or download it from the releases page.",
  }[update.status];
  return (
    <div className="line">
      {update.status === "ready" ? <button className="primary" disabled={busy} onClick={restart}>Restart to update</button>
        : <button disabled={update.status === "off" || update.status === "checking" || update.status === "downloading"} onClick={() => void window.buzzard.checkUpdate()}>Check for updates</button>}
      <button onClick={() => void window.buzzard.openHelp(RELEASES)}>What's new</button>
      <span role="status" className="soft">{problem || (busy && update.status === "ready" ? "Buzzard is working. Restart when it is done." : text)}</span>
    </div>
  );
};
