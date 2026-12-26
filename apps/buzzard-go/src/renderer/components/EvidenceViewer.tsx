import React from "react";
import { CheckCircle2, FileCheck, X } from "lucide-react";

interface EvidenceViewerProps {
  report: string;
  onClose: () => void;
}

export const EvidenceViewer: React.FC<EvidenceViewerProps> = ({ report, onClose }) => {
  return (
    <div style={{
      margin: "12px 0",
      backgroundColor: "var(--bg-secondary)",
      border: "1px solid var(--border-color)",
      borderRadius: "6px",
      overflow: "hidden",
    }}>
      <div style={{
        padding: "8px 12px",
        backgroundColor: "rgba(63, 185, 80, 0.1)",
        borderBottom: "1px solid var(--border-color)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <FileCheck size={16} color="var(--accent-green)" />
          <span style={{ fontWeight: 600, fontSize: "13px", color: "var(--accent-green)" }}>
            Authoritative Evidence Report
          </span>
        </div>
        <button
          onClick={onClose}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--text-muted)",
            cursor: "pointer",
            padding: "2px",
          }}
        >
          <X size={14} />
        </button>
      </div>

      <div style={{ padding: "12px", fontSize: "12px", maxHeight: "300px", overflowY: "auto" }}>
        <pre style={{ margin: 0, whiteSpace: "pre-wrap", color: "var(--text-primary)" }}>
          {report}
        </pre>
      </div>
    </div>
  );
};
