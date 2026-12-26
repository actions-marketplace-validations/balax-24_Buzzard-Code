import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FolderOpen, GitCompare, Plus, ScanLine, Scale, Settings as Gear, ShieldCheck, Terminal, Users, X } from "lucide-react";
import { Shell } from "./commands";
import { ApprovalModal } from "./components/ApprovalModal";
import { BuzzardMark } from "./components/BuzzardMark";
import { Chat } from "./components/Chat";
import { ConsolePanel } from "./components/ConsolePanel";
import { GateView } from "./components/GateView";
import { ImportModal } from "./components/ImportModal";
import { SettingsView } from "./components/SettingsView";
import { SidePanel } from "./components/SidePanel";
import { TeamView } from "./components/TeamView";
import { TrialView } from "./components/TrialView";
import { Welcome } from "./components/Welcome";
import { XrayView } from "./components/XrayView";
import { Screen, useBuzzard, Work } from "./useBuzzard";

const CHECKS: { id: Work; label: string; icon: typeof Scale }[] = [
  { id: "xray", label: "X-ray", icon: ScanLine },
  { id: "trial", label: "Trial", icon: Scale },
  { id: "team", label: "Team", icon: Users },
  { id: "gate", label: "Gate", icon: ShieldCheck },
];
const TITLES: Record<Screen, string> = { chat: "Chat", xray: "X-ray", trial: "Trial", team: "Team", gate: "Gate", settings: "Settings" };

export const App: React.FC = () => {
  const buzzard = useBuzzard();
  const { state } = buzzard;
  const [screen, setScreen] = useState<Screen>("chat");
  const [tab, setTab] = useState("models");
  const [panel, setPanel] = useState<"changes" | "commits" | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [modelMenu, setModelMenu] = useState(false);
  const [importing, setImporting] = useState(false);
  const folder = state.engine?.workspace.split(/[\\/]/).filter(Boolean).pop();
  const changed = state.changes ? state.changes.files.length + state.changes.more : 0;
  const busy = state.working !== null;
  const current = new Set([...state.messages, state.live].map((item) => item?.taskId));

  const shell: Shell = useMemo(() => ({
    buzzard,
    show: (next, nextTab) => {
      setScreen(next);
      if (nextTab) setTab(nextTab);
    },
    panel: setPanel,
    toggleConsole: () => setConsoleOpen((open) => !open),
    chooseModel: () => { setScreen("chat"); setModelMenu(true); },
    importSession: () => setImporting(true),
  }), [buzzard]);

  const choose = useCallback(async () => {
    const chosen = await window.buzzard.chooseProject();
    if (chosen) await buzzard.open(chosen);
  }, [buzzard]);
  const newChat = useCallback(() => {
    setScreen("chat");
    if (!busy) void buzzard.newChat();
  }, [buzzard, busy]);

  useEffect(() => {
    document.title = folder ? `${folder} · Buzzard Go` : "Buzzard Go";
  }, [folder]);

  useEffect(() => {
    if (!state.engine) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const action = { n: newChat, j: () => setConsoleOpen((open) => !open), b: () => setPanel((open) => (open ? null : "changes")), ",": () => setScreen("settings") }[event.key.toLowerCase()];
      if (!action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.engine, newChat]);

  if (!state.engine) return <Welcome opening={state.opening} problem={state.problem} onOpen={buzzard.open} onChoose={choose} />;

  return (
    <div className="app">
      <nav className="side" aria-label="Main">
        <div className="brand"><BuzzardMark size={22} /> Buzzard Go</div>
        <button className="row strong" onClick={newChat} disabled={busy} title="Ctrl+N"><Plus size={16} aria-hidden /> New chat</button>
        {CHECKS.map(({ id, label, icon: Icon }) => (
          <button key={id} className="row" aria-current={screen === id ? "page" : undefined} onClick={() => setScreen(id)}>
            <Icon size={16} aria-hidden /> {label}{state.working === id && <span className="dot" role="status" aria-label="Working" />}
          </button>
        ))}
        <h2>Tasks</h2>
        <div className="tasks">
          <button className="row" aria-current={screen === "chat" ? "page" : undefined} onClick={() => setScreen("chat")}>
            <span className="cut">{state.messages.find((item) => item.role === "user")?.text || "Current chat"}</span>
            {state.working === "chat" && <span className="dot" role="status" aria-label="Working" />}
          </button>
          {state.history.filter((task) => !current.has(task.taskId)).map((task) => (
            <button key={task.taskId} className="row soft" disabled={busy} title={task.goal} onClick={() => { setScreen("chat"); void buzzard.openTask(task); }}>
              <span className="cut">{task.goal || task.taskId}</span>{task.unfinished && <small>Unfinished</small>}
            </button>
          ))}
        </div>
        <button className="row" aria-current={screen === "settings" ? "page" : undefined} onClick={() => setScreen("settings")} title="Ctrl+,"><Gear size={16} aria-hidden /> Settings</button>
        <button className="row project" onClick={() => void choose()} disabled={busy} title={`${state.engine.workspace}\nOpen another project`}>
          <FolderOpen size={16} aria-hidden /><span className="cut">{folder}</span><small className="cut">{state.project?.branch}</small>
        </button>
      </nav>
      <div className="center">
        <header className="bar">
          <strong>{TITLES[screen]}</strong>
          {state.status?.killSwitch && <span className="tag bad">Emergency stop is on</span>}
          <span className="grow" />
          <button className="ghost" aria-pressed={consoleOpen} onClick={shell.toggleConsole} title="Ctrl+J"><Terminal size={15} aria-hidden /> Console</button>
          <button className="ghost" aria-pressed={panel !== null} onClick={() => setPanel(panel ? null : "changes")} title="Ctrl+B"><GitCompare size={15} aria-hidden /> Changes{changed > 0 && <span className="count">{changed}</span>}</button>
        </header>
        {state.problem && (
          <div className="problem" role="alert"><p>{state.problem}</p><button className="icon" onClick={() => buzzard.problem(null)} aria-label="Dismiss"><X size={15} /></button></div>
        )}
        <div className="body">
          <main>
            {screen === "chat" && <Chat shell={shell} modelMenu={modelMenu} setModelMenu={setModelMenu} />}
            {screen === "xray" && <XrayView buzzard={buzzard} />}
            {screen === "trial" && <TrialView buzzard={buzzard} />}
            {screen === "team" && <TeamView buzzard={buzzard} />}
            {screen === "gate" && <GateView buzzard={buzzard} />}
            {screen === "settings" && <SettingsView shell={shell} tab={tab} setTab={setTab} />}
          </main>
          {panel && <SidePanel buzzard={buzzard} tab={panel} setTab={setPanel} onClose={() => setPanel(null)} />}
        </div>
        {consoleOpen && <ConsolePanel buzzard={buzzard} onClose={() => setConsoleOpen(false)} />}
      </div>
      {state.approval && <ApprovalModal key={state.approval.requestId} request={state.approval} onDecide={(decision) => buzzard.answer(state.approval!.requestId, decision)} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onImported={(taskId) => {
        setImporting(false);
        setScreen("chat");
        void buzzard.resume({ taskId, goal: "the imported session", status: "", turn: 0, updatedAt: "" });
      }} />}
    </div>
  );
};
