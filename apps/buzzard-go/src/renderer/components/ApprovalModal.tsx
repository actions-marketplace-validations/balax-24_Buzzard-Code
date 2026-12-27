import React, { useEffect, useRef } from "react";
import { ApprovalRequest, Decision } from "../../shared/types";
import { Diff } from "./Diff";

const TITLES: Record<string, [title: string, allow: string]> = {
  "check.xray": ["Run this project's code?", "Run the X-ray"],
  "check.trial": ["Run these agents and their code?", "Start the trial"],
  "check.gate": ["Run this project's tests?", "Run the gate"],
  "check.ship": ["Run this project's code?", "Check the commits"],
  "check.team": ["Let agents work on this?", "Start the team"],
  "terminal.execute": ["Run this command?", "Run it"],
  file_edit: ["Edit this file?", "Edit it"],
  file_write: ["Write this file?", "Write it"],
};
const prefixed = (text: unknown, sign: string) => String(text ?? "").split("\n").map((line) => sign + line).join("\n");

/** An edit as a patch, or null when the arguments are not an edit. */
export function editPatch(values: Record<string, unknown>): string | null {
  if (values.old_str !== undefined && values.new_str !== undefined) return `${prefixed(values.old_str, "-")}\n${prefixed(values.new_str, "+")}`;
  if (typeof values.patch === "string") return values.patch;
  if (Array.isArray(values.edits)) return values.edits.map((edit) => editPatch(edit as Record<string, unknown>) ?? "").join("\n@@\n");
  if (typeof values.content === "string" && (values.path ?? values.file_path) !== undefined) return prefixed(values.content, "+");
  return null;
}

const Details: React.FC<{ request: ApprovalRequest }> = ({ request: { tool, arguments: values } }) => {
  if (tool.startsWith("check.") && Array.isArray(values.runs)) {
    return <><p>On your computer, this will run:</p><ul>{values.runs.map((item, index) => <li key={index}><code>{String(item)}</code></li>)}</ul><p className="soft">{String(values.note ?? "")}</p></>;
  }
  const patch = editPatch(values);
  if (patch) return <><p><code>{String(values.path ?? values.file_path ?? "")}</code></p><Diff patch={patch} /></>;
  if (typeof values.command === "string") return <pre className="block">{values.command}</pre>;
  return <pre className="block">{JSON.stringify(values, null, 2)}</pre>;
};

/** The engine waits until this is answered. Escape refuses. */
export const ApprovalModal: React.FC<{ request: ApprovalRequest; onDecide: (decision: Decision) => void }> = ({ request, onDecide }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const refuse = useRef<HTMLButtonElement>(null);
  const [title, allow] = TITLES[request.tool] ?? [`Allow ${request.tool}?`, "Allow once"];
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    refuse.current?.focus(); // so that a stray Enter never allows anything
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="approval-title" onCancel={(event) => { event.preventDefault(); onDecide("deny"); }}>
      <h2 id="approval-title">{title}</h2>
      <div className="details"><Details request={request} /></div>
      <div className="actions">
        <button ref={refuse} onClick={() => onDecide("deny")}>Don't allow</button>
        {request.canAllowForSession && <button onClick={() => onDecide("allow_session")}>Allow in this chat</button>}
        <button className="primary" onClick={() => onDecide("allow")}>{allow}</button>
      </div>
    </dialog>
  );
};
