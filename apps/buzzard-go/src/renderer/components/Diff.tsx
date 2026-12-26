import React from "react";

const MAX_LINES = 1500;

/** A patch with its added and removed lines coloured. */
export const Diff: React.FC<{ patch: string }> = ({ patch }) => {
  const lines = patch.trimEnd().split("\n");
  return (
    <pre className="diff">
      {lines.slice(0, MAX_LINES).map((line, index) => {
        const kind = /^(\+\+\+|---|diff |index |@@)/.test(line) ? "head" : line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : "";
        return <span key={index} className={kind}>{line || " "}</span>;
      })}
      {lines.length > MAX_LINES && <span className="head">and {lines.length - MAX_LINES} more lines</span>}
    </pre>
  );
};
