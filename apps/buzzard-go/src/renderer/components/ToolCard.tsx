import React from "react";
import { ToolEvent } from "../../shared/types";

const LABELS = { started: "Running", completed: "Done", failed: "Failed", stopped: "Stopped" };

export const ToolCard: React.FC<{ tool: ToolEvent }> = ({ tool }) => {
  const values = tool.arguments ?? {};
  const subject = values.path ?? values.file_path ?? values.command ?? values.query ?? values.pattern ?? "";
  return (
    <details className="tool" data-status={tool.status}>
      <summary><code>{tool.tool}</code> <span>{String(subject).slice(0, 160)}</span>
        <small>{LABELS[tool.status]}{tool.durationMs !== undefined && `, ${(tool.durationMs / 1000).toFixed(1)} s`}</small></summary>
      <pre>{JSON.stringify(values, null, 2)}{tool.preview ? `\n\n${tool.preview}` : ""}</pre>
    </details>
  );
};
