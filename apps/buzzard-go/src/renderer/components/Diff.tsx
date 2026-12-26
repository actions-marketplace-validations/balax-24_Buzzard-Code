import React from "react";

const MAX_LINES = 1500;
const NOISE = /^(index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode|similarity index)/;

/** The lines worth reading: file names only when there are several files, and no Git bookkeeping. */
function readable(patch: string): string[] {
  const lines = patch.trimEnd().split("\n");
  const files = lines.filter((line) => line.startsWith("diff --git ")).length;
  let header = lines.some((line) => line.startsWith("@@")); // a bare edit has no header at all
  return lines.flatMap((line) => {
    if (line.startsWith("diff --git ")) {
      header = true;
      return files > 1 ? [`# ${line.slice(line.lastIndexOf(" b/") + 3)}`] : [];
    }
    if (line.startsWith("@@")) header = false;
    return header && NOISE.test(line) ? [] : [line];
  });
}

/** A patch with its added and removed lines coloured. */
export const Diff: React.FC<{ patch: string }> = ({ patch }) => {
  const lines = readable(patch);
  return (
    <pre className="diff" tabIndex={0}>
      {lines.slice(0, MAX_LINES).map((line, index) => {
        const kind = /^(@@|# )/.test(line) ? "head" : line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : "";
        return <span key={index} className={kind}>{line || " "}</span>;
      })}
      {lines.length > MAX_LINES && <span className="head">and {lines.length - MAX_LINES} more lines</span>}
    </pre>
  );
};
