import React, { useEffect, useRef, useState } from "react";
import { ImportSource } from "../../shared/types";

const SOURCES: Record<ImportSource, [name: string, place: string]> = {
  claude: ["Claude Code", ".claude\\projects\\…\\*.jsonl"],
  codex: ["Codex", ".codex\\sessions\\…\\*.jsonl"],
  antigravity: ["Antigravity", ".gemini\\antigravity\\brain\\…\\transcript.jsonl"],
  chatgpt: ["ChatGPT", "conversations.json from ChatGPT's data export"],
};

export const ImportModal: React.FC<{ onClose: () => void; onImported: (taskId: string) => void }> = ({ onClose, onImported }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<ImportSource>("claude");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const choose = async () => {
    const file = await window.buzzard.chooseTranscript();
    if (!file) return;
    setBusy(true);
    setError("");
    const answer = await window.buzzard.importSession(source, file);
    setBusy(false);
    if (answer.ok) onImported(answer.value);
    else setError(answer.error);
  };

  return (
    <dialog ref={dialog} aria-labelledby="import-title" onClose={onClose}>
      <h2 id="import-title">Continue another agent's session</h2>
      <div className="field">
        <label htmlFor="source">Where is it from?</label>
        <select id="source" value={source} onChange={(event) => setSource(event.target.value as ImportSource)}>
          {Object.entries(SOURCES).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <small>Usually in your user folder: {SOURCES[source][1]}</small>
      </div>
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="actions">
        <button onClick={() => dialog.current?.close()}>Cancel</button>
        <button className="primary" disabled={busy} onClick={() => void choose()}>{busy ? "Reading…" : "Choose the file"}</button>
      </div>
    </dialog>
  );
};
