import React from "react";
import { AlertTriangle, Check, ShieldAlert, X } from "lucide-react";
import { ApprovalRequest, Decision } from "../../shared/types";

interface ApprovalModalProps {
  request: ApprovalRequest;
  onRespond: (decision: Decision) => void;
}

export const ApprovalModal: React.FC<ApprovalModalProps> = ({ request, onRespond }) => {
  const isHighRisk = request.riskClass.toUpperCase() === "HIGH";

  // Parse preview diff or arguments
  const renderPreview = () => {
    const args = request.arguments;
    if (request.tool === "file_edit" && args.old_str !== undefined && args.new_str !== undefined) {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <div style={{ color: "var(--text-muted)", fontSize: "11px", marginBottom: "4px" }}>
            File: <strong>{String(args.path || "")}</strong>
          </div>
          <div className="diff-del">- {String(args.old_str)}</div>
          <div className="diff-add">+ {String(args.new_str)}</div>
        </div>
      );
    }

    if (request.tool === "terminal.execute" || request.tool === "shell_execute") {
      return (
        <div>
          <div style={{ color: "var(--text-muted)", fontSize: "11px", marginBottom: "4px" }}>Command:</div>
          <pre style={{
            margin: 0,
            padding: "8px",
            backgroundColor: "var(--bg-secondary)",
            borderRadius: "4px",
            color: "var(--accent-yellow)",
          }}>
            {String(args.command || "")}
          </pre>
        </div>
      );
    }

    return (
      <pre style={{
        margin: 0,
        padding: "8px",
        backgroundColor: "var(--bg-secondary)",
        borderRadius: "4px",
        maxHeight: "180px",
        overflowY: "auto",
      }}>
        {JSON.stringify(args, null, 2)}
      </pre>
    );
  };

  return (
    <div style={{
      position: "fixed",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: "rgba(0, 0, 0, 0.75)",
      backdropFilter: "blur(2px)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 1000,
    }}>
      <div style={{
        width: "550px",
        maxWidth: "90%",
        backgroundColor: "var(--bg-primary)",
        border: `1px solid ${isHighRisk ? "var(--accent-red)" : "var(--accent-yellow)"}`,
        borderRadius: "8px",
        boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
        overflow: "hidden",
      }}>
        {/* Header */}
        <div style={{
          padding: "12px 16px",
          backgroundColor: isHighRisk ? "rgba(248, 81, 73, 0.1)" : "rgba(210, 153, 34, 0.1)",
          borderBottom: "1px solid var(--border-color)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <AlertTriangle size={18} color={isHighRisk ? "var(--accent-red)" : "var(--accent-yellow)"} />
            <span style={{ fontWeight: 600, fontSize: "14px" }}>Approval Required</span>
          </div>
          <span style={{
            fontSize: "10px",
            fontWeight: 700,
            padding: "2px 6px",
            borderRadius: "4px",
            backgroundColor: isHighRisk ? "var(--accent-red)" : "var(--accent-yellow)",
            color: "#000",
          }}>
            {request.riskClass.toUpperCase()} RISK
          </span>
        </div>

        {/* Content */}
        <div style={{ padding: "16px" }}>
          <div style={{ fontSize: "13px", marginBottom: "8px" }}>
            The agent is requesting permission to execute: <strong style={{ color: "var(--accent-blue)" }}>{request.tool}</strong>
          </div>

          <div style={{
            padding: "10px",
            backgroundColor: "var(--bg-tertiary)",
            border: "1px solid var(--border-color)",
            borderRadius: "6px",
            fontSize: "12px",
            marginBottom: "16px",
          }}>
            {renderPreview()}
          </div>

          {/* Action Buttons */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "8px" }}>
            <button
              onClick={() => onRespond("deny")}
              style={{
                backgroundColor: "var(--bg-tertiary)",
                border: "1px solid var(--border-color)",
                color: "var(--accent-red)",
                borderRadius: "6px",
                padding: "6px 12px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <X size={14} /> Deny
            </button>

            {request.canAllowForSession && (
              <button
                onClick={() => onRespond("allow_session")}
                style={{
                  backgroundColor: "var(--bg-tertiary)",
                  border: "1px solid var(--border-color)",
                  color: "var(--text-primary)",
                  borderRadius: "6px",
                  padding: "6px 12px",
                  fontSize: "12px",
                  cursor: "pointer",
                }}
              >
                Allow for this Session
              </button>
            )}

            <button
              onClick={() => onRespond("allow")}
              style={{
                backgroundColor: "var(--accent-green)",
                border: "none",
                color: "#000",
                borderRadius: "6px",
                padding: "6px 16px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <Check size={14} /> Allow Once
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
