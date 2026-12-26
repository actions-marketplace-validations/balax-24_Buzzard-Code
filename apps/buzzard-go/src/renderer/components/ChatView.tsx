import React, { useState, useRef, useEffect } from "react";
import { Send, Square, Bot, User, Loader2 } from "lucide-react";
import { Message, ToolEvent } from "../../shared/types";
import { ToolCard } from "./ToolCard";
import { EvidenceViewer } from "./EvidenceViewer";

interface ChatViewProps {
  messages: Message[];
  currentDelta: string;
  activeTools: ToolEvent[];
  latestEvidence: string | null;
  onClearEvidence: () => void;
  isRunning: boolean;
  onSendMessage: (text: string) => void;
  onCancelRun: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  currentDelta,
  activeTools,
  latestEvidence,
  onClearEvidence,
  isRunning,
  onSendMessage,
  onCancelRun,
}) => {
  const [inputText, setInputText] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, currentDelta, activeTools]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSend = () => {
    if (!inputText.trim() || isRunning) return;
    onSendMessage(inputText.trim());
    setInputText("");
  };

  return (
    <div style={{
      flex: 1,
      display: "flex",
      flexDirection: "column",
      height: "100%",
      backgroundColor: "var(--bg-primary)",
      position: "relative",
    }}>
      {/* Messages Scroll Area */}
      <div style={{
        flex: 1,
        overflowY: "auto",
        padding: "24px 32px",
        display: "flex",
        flexDirection: "column",
        gap: "20px",
      }}>
        {messages.length === 0 && !isRunning && (
          <div style={{
            margin: "auto",
            textAlign: "center",
            maxWidth: "460px",
            color: "var(--text-secondary)",
          }}>
            <Bot size={44} color="var(--accent-blue)" style={{ margin: "0 auto 12px" }} />
            <h2 style={{ fontSize: "18px", fontWeight: 600, color: "#fff", margin: "0 0 8px" }}>
              Buzzard Go Agent
            </h2>
            <p style={{ fontSize: "13px", lineHeight: "1.5", margin: 0 }}>
              The model proposes, code decides. Give the agent a coding task, fix, or feature request.
              Every tool execution is approval-gated and verified by the completion gate.
            </p>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            style={{
              display: "flex",
              gap: "12px",
              alignItems: "flex-start",
            }}
          >
            <div style={{
              width: "28px",
              height: "28px",
              borderRadius: "6px",
              backgroundColor: msg.role === "assistant" ? "rgba(88, 166, 255, 0.15)" : "var(--bg-tertiary)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}>
              {msg.role === "assistant" ? <Bot size={16} color="var(--accent-blue)" /> : <User size={16} color="var(--text-secondary)" />}
            </div>

            <div style={{ flex: 1, fontSize: "13px", lineHeight: "1.6" }}>
              <div style={{ fontWeight: 600, fontSize: "12px", color: "var(--text-secondary)", marginBottom: "4px" }}>
                {msg.role === "assistant" ? "Buzzard Agent" : "You"}
              </div>

              <div style={{ whiteSpace: "pre-wrap", color: "var(--text-primary)" }}>
                {msg.content}
              </div>

              {msg.tools && msg.tools.map((t, idx) => (
                <ToolCard key={idx} tool={t} />
              ))}

              {msg.evidence && (
                <EvidenceViewer report={msg.evidence} onClose={() => {}} />
              )}
            </div>
          </div>
        ))}

        {/* Current Active Streaming Turn */}
        {isRunning && (
          <div style={{ display: "flex", gap: "12px", alignItems: "flex-start" }}>
            <div style={{
              width: "28px",
              height: "28px",
              borderRadius: "6px",
              backgroundColor: "rgba(88, 166, 255, 0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}>
              <Bot size={16} color="var(--accent-blue)" />
            </div>

            <div style={{ flex: 1, fontSize: "13px", lineHeight: "1.6" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 600, fontSize: "12px", color: "var(--accent-blue)", marginBottom: "4px" }}>
                <span>Working...</span>
                <Loader2 size={12} className="animate-spin" />
              </div>

              {currentDelta && (
                <div style={{ whiteSpace: "pre-wrap", color: "var(--text-primary)" }}>
                  {currentDelta}
                </div>
              )}

              {activeTools.map((t, idx) => (
                <ToolCard key={idx} tool={t} />
              ))}

              {latestEvidence && (
                <EvidenceViewer report={latestEvidence} onClose={onClearEvidence} />
              )}
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Box Footer */}
      <div style={{
        padding: "16px 32px 24px",
        backgroundColor: "var(--bg-secondary)",
        borderTop: "1px solid var(--border-color)",
      }}>
        <div style={{
          backgroundColor: "var(--bg-primary)",
          border: "1px solid var(--border-color)",
          borderRadius: "8px",
          padding: "8px 12px",
          display: "flex",
          alignItems: "flex-end",
          gap: "8px",
        }}>
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={isRunning ? "Task in progress..." : "Ask Buzzard Go to inspect code, run tests, or make changes..."}
            disabled={isRunning}
            rows={1}
            style={{
              flex: 1,
              backgroundColor: "transparent",
              border: "none",
              color: "var(--text-primary)",
              fontSize: "13px",
              resize: "none",
              outline: "none",
              maxHeight: "150px",
              minHeight: "24px",
            }}
          />

          {isRunning ? (
            <button
              onClick={onCancelRun}
              title="Cancel execution"
              style={{
                backgroundColor: "var(--accent-red)",
                border: "none",
                borderRadius: "6px",
                width: "32px",
                height: "32px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#fff",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <Square size={14} />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!inputText.trim()}
              title="Send task"
              style={{
                backgroundColor: inputText.trim() ? "var(--accent-blue)" : "var(--bg-tertiary)",
                border: "none",
                borderRadius: "6px",
                width: "32px",
                height: "32px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: inputText.trim() ? "#fff" : "var(--text-muted)",
                cursor: inputText.trim() ? "pointer" : "not-allowed",
                flexShrink: 0,
              }}
            >
              <Send size={14} />
            </button>
          )}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "var(--text-muted)", marginTop: "6px" }}>
          <span>Press Enter to send, Shift+Enter for new line</span>
          <span>Policy: Authoritative Completion Gate Active</span>
        </div>
      </div>
    </div>
  );
};
