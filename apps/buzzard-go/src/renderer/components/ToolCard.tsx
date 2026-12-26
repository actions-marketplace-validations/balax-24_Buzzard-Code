import React, { useState } from "react";
import { Terminal, FileCode, Globe, Eye, CheckCircle2, XCircle, Loader2, ChevronDown, ChevronRight } from "lucide-react";
import { ToolEvent } from "../../shared/types";

interface ToolCardProps {
  tool: ToolEvent;
}

export const ToolCard: React.FC<ToolCardProps> = ({ tool }) => {
  const [expanded, setExpanded] = useState(false);

  const getToolIcon = (name: string) => {
    if (name.includes("terminal") || name.includes("shell") || name.includes("process")) {
      return <Terminal size={14} color="var(--accent-yellow)" />;
    }
    if (name.includes("file") || name.includes("edit") || name.includes("patch")) {
      return <FileCode size={14} color="var(--accent-blue)" />;
    }
    if (name.includes("web") || name.includes("page") || name.includes("browser")) {
      return <Globe size={14} color="var(--accent-green)" />;
    }
    return <Eye size={14} color="var(--text-secondary)" />;
  };

  const isPending = tool.status === "started";
  const isFailed = tool.status === "failed";

  return (
    <div style={{
      margin: "8px 0",
      backgroundColor: "var(--bg-secondary)",
      border: `1px solid ${isFailed ? "var(--accent-red)" : "var(--border-color)"}`,
      borderRadius: "6px",
      fontSize: "12px",
      overflow: "hidden",
    }}>
      <div
        onClick={() => setExpanded(!expanded)}
        style={{
          padding: "8px 12px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          cursor: "pointer",
          backgroundColor: isPending ? "rgba(88, 166, 255, 0.05)" : "transparent",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          {getToolIcon(tool.tool)}
          <span style={{ fontWeight: 600, color: "var(--text-primary)" }}>{tool.tool}</span>
          {tool.arguments && (
            <span style={{ color: "var(--text-muted)", fontSize: "11px", maxWidth: "350px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {JSON.stringify(tool.arguments)}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          {tool.durationMs !== undefined && (
            <span style={{ fontSize: "11px", color: "var(--text-muted)" }}>
              {(tool.durationMs / 1000).toFixed(2)}s
            </span>
          )}

          {isPending && <Loader2 size={14} className="animate-spin" color="var(--accent-blue)" />}
          {tool.status === "completed" && <CheckCircle2 size={14} color="var(--accent-green)" />}
          {isFailed && <XCircle size={14} color="var(--accent-red)" />}

          {expanded ? <ChevronDown size={14} color="var(--text-muted)" /> : <ChevronRight size={14} color="var(--text-muted)" />}
        </div>
      </div>

      {expanded && (
        <div style={{
          padding: "8px 12px",
          borderTop: "1px solid var(--border-color)",
          backgroundColor: "var(--bg-primary)",
          maxHeight: "220px",
          overflowY: "auto",
        }}>
          {tool.arguments && (
            <div style={{ marginBottom: "6px" }}>
              <div style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "2px" }}>Arguments:</div>
              <pre style={{ margin: 0, color: "var(--text-secondary)" }}>
                {JSON.stringify(tool.arguments, null, 2)}
              </pre>
            </div>
          )}

          {tool.preview && (
            <div>
              <div style={{ fontSize: "11px", color: "var(--text-muted)", marginBottom: "2px" }}>Output Preview:</div>
              <pre style={{ margin: 0, color: "var(--text-secondary)", whiteSpace: "pre-wrap" }}>
                {tool.preview}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
