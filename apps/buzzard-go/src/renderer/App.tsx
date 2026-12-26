import React, { useState, useEffect } from "react";
import { Sidebar } from "./components/Sidebar";
import { ChatView } from "./components/ChatView";
import { ApprovalModal } from "./components/ApprovalModal";
import { ImportModal } from "./components/ImportModal";
import { ApprovalRequest, Decision, Message, RunFinishedEvent, TaskSummary, ToolEvent } from "../shared/types";

export const App: React.FC = () => {
  const [workspace, setWorkspace] = useState<string>("");
  const [model, setModel] = useState<string>("");
  const [planMode, setPlanMode] = useState<boolean>(false);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isRunning, setIsRunning] = useState<boolean>(false);

  // Active run state
  const [currentDelta, setCurrentDelta] = useState<string>("");
  const [activeTools, setActiveTools] = useState<ToolEvent[]>([]);
  const [latestEvidence, setLatestEvidence] = useState<string | null>(null);

  // Modals
  const [pendingApproval, setPendingApproval] = useState<ApprovalRequest | null>(null);
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);

  // Initialize runtime on mount
  useEffect(() => {
    // Default initial workspace
    const initDefault = async () => {
      try {
        const info = await window.buzzard.initialize(".");
        setWorkspace(info.workspace);
        setModel(info.model);
        refreshTasks();
      } catch (e) {
        console.error("Initialization error:", e);
      }
    };
    initDefault();

    // Event Subscriptions
    const unsubDelta = window.buzzard.onDelta((text) => {
      setCurrentDelta((prev) => prev + text);
    });

    const unsubToolStarted = window.buzzard.onToolStarted((ev) => {
      setActiveTools((prev) => [...prev, ev]);
    });

    const unsubToolFinished = window.buzzard.onToolFinished((ev) => {
      setActiveTools((prev) =>
        prev.map((t) => (t.tool === ev.tool && t.status === "started" ? { ...t, ...ev } : t))
      );
    });

    const unsubApproval = window.buzzard.onApprovalRequested((req) => {
      setPendingApproval(req);
    });

    const unsubEvidence = window.buzzard.onEvidence((data) => {
      setLatestEvidence(data.report);
    });

    const unsubFinished = window.buzzard.onRunFinished((ev: RunFinishedEvent) => {
      setIsRunning(false);

      // Package assistant message
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}`,
          role: "assistant",
          content: ev.finalAnswer || currentDelta || (ev.status === "completed" ? "Task completed successfully." : `Task ${ev.status}.`),
          timestamp: Date.now(),
          tools: [...activeTools],
          evidence: latestEvidence || undefined,
        },
      ]);

      setCurrentDelta("");
      setActiveTools([]);
      setPendingApproval(null);
      refreshTasks();
    });

    return () => {
      unsubDelta();
      unsubToolStarted();
      unsubToolFinished();
      unsubApproval();
      unsubEvidence();
      unsubFinished();
    };
  }, [currentDelta, activeTools, latestEvidence]);

  const refreshTasks = async () => {
    try {
      const list = await window.buzzard.listTasks();
      setTasks(list || []);
    } catch (e) {
      console.warn("Could not refresh tasks", e);
    }
  };

  const handleChangeWorkspace = async () => {
    const selected = await window.buzzard.selectDirectory();
    if (selected && selected !== workspace) {
      try {
        const info = await window.buzzard.initialize(selected);
        setWorkspace(info.workspace);
        setModel(info.model);
        setMessages([]);
        refreshTasks();
      } catch (e: any) {
        alert(`Failed to switch workspace: ${e.message}`);
      }
    }
  };

  const handleTogglePlanMode = async () => {
    try {
      const next = !planMode;
      const res = await window.buzzard.setPlanMode(next);
      setPlanMode(res);
    } catch (e) {
      console.error(e);
    }
  };

  const handleSendMessage = async (text: string) => {
    const userMsg: Message = {
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsRunning(true);
    setCurrentDelta("");
    setActiveTools([]);
    setLatestEvidence(null);

    try {
      await window.buzzard.startRun(text, planMode);
    } catch (e: any) {
      setIsRunning(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: `Error: ${e.message}`,
          timestamp: Date.now(),
        },
      ]);
    }
  };

  const handleCancelRun = async () => {
    await window.buzzard.cancelRun();
    setIsRunning(false);
  };

  const handleRespondApproval = async (decision: Decision) => {
    if (!pendingApproval) return;
    const reqId = pendingApproval.requestId;
    setPendingApproval(null);
    await window.buzzard.respondApproval(reqId, decision);
  };

  const handleResumeTask = async (taskId: string) => {
    setIsRunning(true);
    setCurrentDelta("");
    setActiveTools([]);
    setLatestEvidence(null);
    try {
      await window.buzzard.resumeRun(taskId);
    } catch (e: any) {
      setIsRunning(false);
      alert(`Failed to resume task: ${e.message}`);
    }
  };

  const handleNewChat = () => {
    setMessages([]);
    setCurrentDelta("");
    setActiveTools([]);
    setLatestEvidence(null);
  };

  return (
    <div style={{ display: "flex", width: "100vw", height: "100vh" }}>
      <Sidebar
        workspace={workspace}
        onChangeWorkspace={handleChangeWorkspace}
        model={model}
        planMode={planMode}
        onTogglePlanMode={handleTogglePlanMode}
        tasks={tasks}
        onResumeTask={handleResumeTask}
        onOpenImport={() => setIsImportOpen(true)}
        onNewChat={handleNewChat}
        isRunning={isRunning}
      />

      <ChatView
        messages={messages}
        currentDelta={currentDelta}
        activeTools={activeTools}
        latestEvidence={latestEvidence}
        onClearEvidence={() => setLatestEvidence(null)}
        isRunning={isRunning}
        onSendMessage={handleSendMessage}
        onCancelRun={handleCancelRun}
      />

      {pendingApproval && (
        <ApprovalModal request={pendingApproval} onRespond={handleRespondApproval} />
      )}

      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImportComplete={(sessionId) => {
          refreshTasks();
          handleResumeTask(sessionId);
        }}
      />
    </div>
  );
};
