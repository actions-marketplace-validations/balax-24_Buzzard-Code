import React from "react";
import { Folder, Play, CheckCircle2, AlertCircle, FileUp, Sparkles, RotateCcw } from "lucide-react";
import { TaskSummary } from "../../shared/types";
import { BuzzardIcon } from "./BuzzardIcon";

interface SidebarProps {
  workspace: string;
  onChangeWorkspace: () => void;
  model: string;
  planMode: boolean;
  onTogglePlanMode: () => void;
  tasks: TaskSummary[];
  onResumeTask: (taskId: string) => void;
  onOpenImport: () => void;
  onNewChat: () => void;
  isRunning: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  workspace,
  onChangeWorkspace,
  model,
  planMode,
  onTogglePlanMode,
  tasks,
  onResumeTask,
  onOpenImport,
  onNewChat,
  isRunning,
}) => {
  const folderName = workspace ? workspace.split(/[\\/]/).pop() || workspace : "Select Workspace";

  return (
    <div style={{
      width: "280px",
      minWidth: "280px",
      backgroundColor: "var(--bg-secondary)",
      borderRight: "1px solid var(--border-color)",
      display: "flex",
      flexDirection: "column",
      height: "100%",
    }}>
      {/* Brand Header */}
      <div style={{
        padding: "16px",
        borderBottom: "1px solid var(--border-color)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <BuzzardIcon size={24} />
          <span style={{ fontWeight: 700, fontSize: "16px", letterSpacing: "0.5px", color: "#fff" }}>Buzzard Go</span>
        </div>
        <button
          onClick={onNewChat}
          disabled={isRunning}
          title="New Task"
          style={{
            background: "var(--bg-tertiary)",
            border: "1px solid var(--border-color)",
            color: "var(--text-primary)",
            borderRadius: "6px",
            padding: "4px 8px",
            cursor: isRunning ? "not-allowed" : "pointer",
            fontSize: "12px",
            display: "flex",
            alignItems: "center",
            gap: "4px",
          }}
        >
          <RotateCcw size={13} />
          New
        </button>
      </div>

      {/* Workspace Selector */}
      <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border-color)" }}>
        <div style={{ fontSize: "11px", color: "var(--text-secondary)", marginBottom: "4px", textTransform: "uppercase" }}>
          Active Workspace
        </div>
        <button
          onClick={onChangeWorkspace}
          style={{
            width: "100%",
            background: "var(--bg-tertiary)",
            border: "1px solid var(--border-color)",
            borderRadius: "6px",
            padding: "8px 10px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            color: "var(--text-primary)",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <Folder size={16} color="var(--accent-yellow)" />
          <span style={{ fontSize: "13px", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {folderName}
          </span>
        </button>
      </div>

      {/* Plan Mode & Model info */}
      <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border-color)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
          <span style={{ fontSize: "12px", color: "var(--text-secondary)" }}>Plan Mode</span>
          <button
            onClick={onTogglePlanMode}
            style={{
              background: planMode ? "var(--accent-blue)" : "var(--bg-tertiary)",
              color: planMode ? "#fff" : "var(--text-secondary)",
              border: "1px solid var(--border-color)",
              borderRadius: "12px",
              padding: "2px 10px",
              fontSize: "11px",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            {planMode ? "ON" : "OFF"}
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11px", color: "var(--text-muted)" }}>
          <Sparkles size={12} color="var(--accent-green)" />
          <span>Model: {model || "Engine Default"}</span>
        </div>
      </div>

      {/* Task & Import History */}
      <div style={{ flex: 1, overflowY: "auto", padding: "12px 16px" }}>
        <div style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "8px",
          fontSize: "11px",
          color: "var(--text-secondary)",
          textTransform: "uppercase",
        }}>
          <span>Workspace Tasks</span>
          <span style={{ background: "var(--bg-tertiary)", padding: "1px 6px", borderRadius: "10px" }}>
            {tasks.length}
          </span>
        </div>

        {tasks.length === 0 ? (
          <div style={{ fontSize: "12px", color: "var(--text-muted)", padding: "16px 0", textAlign: "center" }}>
            No unfinished tasks found.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {tasks.map((task) => (
              <div
                key={task.taskId}
                style={{
                  background: "var(--bg-tertiary)",
                  border: "1px solid var(--border-color)",
                  borderRadius: "6px",
                  padding: "8px",
                  fontSize: "12px",
                }}
              >
                <div style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginBottom: "4px" }}>
                  {task.goal || task.taskId}
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "var(--text-muted)", fontSize: "11px" }}>
                  <span>Turn {task.turn}</span>
                  <button
                    onClick={() => onResumeTask(task.taskId)}
                    disabled={isRunning}
                    style={{
                      background: "transparent",
                      border: "1px solid var(--border-color)",
                      color: "var(--accent-blue)",
                      borderRadius: "4px",
                      padding: "2px 6px",
                      cursor: isRunning ? "not-allowed" : "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "3px",
                    }}
                  >
                    <Play size={10} /> Resume
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Import External Agent Session Button */}
      <div style={{ padding: "12px 16px", borderTop: "1px solid var(--border-color)" }}>
        <button
          onClick={onOpenImport}
          style={{
            width: "100%",
            background: "var(--bg-tertiary)",
            border: "1px solid var(--border-color)",
            borderRadius: "6px",
            padding: "8px",
            color: "var(--text-primary)",
            fontSize: "12px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px",
            cursor: "pointer",
          }}
        >
          <FileUp size={14} color="var(--accent-blue)" />
          Import External Session
        </button>
      </div>
    </div>
  );
};
