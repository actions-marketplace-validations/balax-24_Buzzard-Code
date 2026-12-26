import React from "react";
import { Check, ChevronRight, LoaderCircle, Square, X } from "lucide-react";
import { ToolEvent } from "../../shared/types";
import { Diff } from "./Diff";
import { editPatch } from "./ApprovalModal";

const VERBS: [RegExp, string][] = [
  [/^file_(edit|write)|multi_edit|apply_patch|lsp_rename/, "Edit"], [/^file_(read|view)/, "Read"], [/^file_list|code_|search|lsp_/, "Search"],
  [/^terminal|^shell|^process/, "Run"], [/^git_/, "Git"], [/^web_|^page_/, "Browse"], [/^delegate/, "Delegate"], [/test/, "Test"],
];
const ICONS = { started: LoaderCircle, completed: Check, failed: X, stopped: Square };
const LABELS = { started: "Running", completed: "Done", failed: "Failed", stopped: "Stopped" };

export const ToolLine: React.FC<{ tool: ToolEvent }> = ({ tool }) => {
  const values = tool.arguments ?? {};
  const subject = String(values.path ?? values.file_path ?? values.command ?? values.query ?? values.pattern ?? values.task ?? "");
  const Icon = ICONS[tool.status];
  const patch = editPatch(values);
  return (
    <details className="tool" data-status={tool.status}>
      <summary>
        <Icon size={14} aria-label={LABELS[tool.status]} /><span>{VERBS.find(([name]) => name.test(tool.tool))?.[1] ?? tool.tool}</span>
        <code className="cut">{subject || tool.tool}</code>
        {tool.durationMs !== undefined && tool.durationMs >= 1000 && <small>{(tool.durationMs / 1000).toFixed(1)} s</small>}<ChevronRight size={14} className="chevron" aria-hidden />
      </summary>
      {patch ? <Diff patch={patch} /> : <pre>{JSON.stringify(values, null, 2)}</pre>}
      {tool.preview && <pre>{tool.preview}</pre>}
    </details>
  );
};
