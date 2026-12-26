import React, { useEffect, useRef } from "react";
import { ApprovalRequest, Decision } from "../../shared/types";
import { Diff } from "./Diff";

const TITLES: Record<string, [title: string, allow: string]> = {
  "check.xray": ["Run this project's code?", "Run the X-ray"],
  "check.trial": ["Run these agents and their code?", "Start the trial"],
};

const prefixed = (text: unknown, sign: string) => String(text ?? "").split("\n").map((line) => sign + line).join("\n");

const Details: React.FC<{ request: ApprovalRequest }> = ({ request: { tool, arguments: values } }) => {
  if (tool.startsWith("check.") && Array.isArray(values.runs)) {
    return (
      <>
        <p>On your computer, this runs:</p>
        <ul className="runs">{values.runs.map((item, index) => <li key={index}><code>{String(item)}</code></li>)}</ul>
        <p className="soft">{String(values.note ?? "")}</p>
      </>
    );
  }
  const file = values.path ?? values.file_path;
  if (values.old_str !== undefined && values.new_str !== undefined) {
    return <><p>File: <code>{String(file)}</code></p><Diff patch={`${prefixed(values.old_str, "-")}\n${prefixed(values.new_str, "+")}`} /></>;
  }
  if (typeof values.command === "string") return <pre>{values.command}</pre>;
  return <pre>{JSON.stringify(values, null, 2)}</pre>;
};

/** The engine waits until this is answered. Escape refuses. */
export const ApprovalModal: React.FC<{ request: ApprovalRequest; onDecide: (decision: Decision) => void }> = ({ request, onDecide }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, allow] = TITLES[request.tool] ?? [`Allow ${request.tool}?`, "Allow once"];
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [request.requestId]);
  return (
    <dialog ref={dialog} aria-labelledby="approval-title" onCancel={(event) => { event.preventDefault(); onDecide("deny"); }}>
      <h2 id="approval-title">{title}</h2>
      <div className="details"><Details request={request} /></div>
      <div className="actions">
        <button autoFocus onClick={() => onDecide("deny")}>Don't run it</button>
        {request.canAllowForSession && <button onClick={() => onDecide("allow_session")}>Allow until I close the project</button>}
        <button className="primary" onClick={() => onDecide("allow")}>{allow}</button>
      </div>
    </dialog>
  );
};
