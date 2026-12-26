import React, { useState } from "react";
import { FileUp, FolderOpen, X, CheckCircle, AlertCircle, Loader2 } from "lucide-react";

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportComplete: (sessionId: string) => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({ isOpen, onClose, onImportComplete }) => {
  const [sourceType, setSourceType] = useState<"claude" | "codex" | "antigravity" | "chatgpt">("claude");
  const [filePath, setFilePath] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; error?: boolean } | null>(null);

  if (!isOpen) return null;

  const handleBrowseFile = async () => {
    let filters: { name: string; extensions: string[] }[] = [];
    if (sourceType === "chatgpt") {
      filters = [{ name: "ChatGPT Export", extensions: ["json"] }];
    } else {
      filters = [{ name: "Transcript JSONL", extensions: ["jsonl", "json"] }];
    }

    const selected = await window.buzzard.selectFile(filters);
    if (selected) {
      setFilePath(selected);
      setStatusMsg(null);
    }
  };

  const handleImport = async () => {
    if (!filePath.trim()) {
      setStatusMsg({ text: "Please select a valid transcript file.", error: true });
      return;
    }

    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await window.buzzard.importSession(sourceType, filePath);
      if (res.success && res.sessionId) {
        setStatusMsg({ text: `Import successful: ${res.sessionId}`, error: false });
        setTimeout(() => {
          onImportComplete(res.sessionId!);
          onClose();
        }, 1200);
      } else {
        setStatusMsg({ text: res.error || "Failed to import session.", error: true });
      }
    } catch (e: any) {
      setStatusMsg({ text: e.message || "An unexpected error occurred.", error: true });
    } finally {
      setLoading(false);
    }
  };

  const getSourceHint = () => {
    switch (sourceType) {
      case "claude":
        return "~/.claude/projects/.../*.jsonl";
      case "codex":
        return "~/.codex/sessions/.../*.jsonl";
      case "antigravity":
        return "~/.gemini/antigravity/brain/.../transcript.jsonl";
      case "chatgpt":
        return "conversations.json from ChatGPT data export";
    }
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
        width: "500px",
        maxWidth: "90%",
        backgroundColor: "var(--bg-primary)",
        border: "1px solid var(--border-color)",
        borderRadius: "8px",
        boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
        overflow: "hidden",
      }}>
        {/* Header */}
        <div style={{
          padding: "12px 16px",
          backgroundColor: "var(--bg-secondary)",
          borderBottom: "1px solid var(--border-color)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <FileUp size={16} color="var(--accent-blue)" />
            <span style={{ fontWeight: 600, fontSize: "14px" }}>Import External Session</span>
          </div>
          <button onClick={onClose} style={{ background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "14px" }}>
          <div>
            <label style={{ fontSize: "12px", color: "var(--text-secondary)", display: "block", marginBottom: "6px" }}>
              Agent Transcript Source
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              {[
                { id: "claude", label: "Claude Code" },
                { id: "codex", label: "Codex CLI" },
                { id: "antigravity", label: "Antigravity" },
                { id: "chatgpt", label: "ChatGPT Export" },
              ].map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    setSourceType(s.id as any);
                    setStatusMsg(null);
                  }}
                  style={{
                    backgroundColor: sourceType === s.id ? "var(--accent-blue)" : "var(--bg-tertiary)",
                    color: sourceType === s.id ? "#fff" : "var(--text-primary)",
                    border: "1px solid var(--border-color)",
                    borderRadius: "6px",
                    padding: "8px",
                    fontSize: "12px",
                    fontWeight: 500,
                    cursor: "pointer",
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label style={{ fontSize: "12px", color: "var(--text-secondary)", display: "block", marginBottom: "6px" }}>
              Transcript File Path
            </label>
            <div style={{ display: "flex", gap: "8px" }}>
              <input
                type="text"
                value={filePath}
                onChange={(e) => setFilePath(e.target.value)}
                placeholder={getSourceHint()}
                style={{
                  flex: 1,
                  backgroundColor: "var(--bg-secondary)",
                  border: "1px solid var(--border-color)",
                  borderRadius: "6px",
                  padding: "8px 10px",
                  color: "var(--text-primary)",
                  fontSize: "12px",
                }}
              />
              <button
                onClick={handleBrowseFile}
                style={{
                  backgroundColor: "var(--bg-tertiary)",
                  border: "1px solid var(--border-color)",
                  borderRadius: "6px",
                  padding: "0 12px",
                  color: "var(--text-primary)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  fontSize: "12px",
                }}
              >
                <FolderOpen size={14} /> Browse
              </button>
            </div>
            <div style={{ fontSize: "11px", color: "var(--text-muted)", marginTop: "4px" }}>
              Typical path: {getSourceHint()}
            </div>
          </div>

          {statusMsg && (
            <div style={{
              padding: "8px 12px",
              borderRadius: "6px",
              fontSize: "12px",
              backgroundColor: statusMsg.error ? "rgba(248, 81, 73, 0.1)" : "rgba(63, 185, 80, 0.1)",
              color: statusMsg.error ? "var(--accent-red)" : "var(--accent-green)",
              border: `1px solid ${statusMsg.error ? "var(--accent-red)" : "var(--accent-green)"}`,
              display: "flex",
              alignItems: "center",
              gap: "6px",
            }}>
              {statusMsg.error ? <AlertCircle size={14} /> : <CheckCircle size={14} />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {/* Footer buttons */}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "8px" }}>
            <button
              onClick={onClose}
              disabled={loading}
              style={{
                backgroundColor: "var(--bg-tertiary)",
                border: "1px solid var(--border-color)",
                color: "var(--text-secondary)",
                borderRadius: "6px",
                padding: "6px 12px",
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleImport}
              disabled={loading || !filePath.trim()}
              style={{
                backgroundColor: "var(--accent-blue)",
                border: "none",
                color: "#fff",
                borderRadius: "6px",
                padding: "6px 16px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: loading || !filePath.trim() ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              {loading && <Loader2 size={13} className="animate-spin" />}
              Import & Attach
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
