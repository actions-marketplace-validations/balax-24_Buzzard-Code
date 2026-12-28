import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChartColumn, FolderOpen, GitCompare, GitPullRequest, Globe, Plus, Repeat2, ScanLine, Scale, Search, Settings as Gear, ShieldAlert, ShieldCheck, Terminal, Users, X } from "lucide-react";
import { Shell } from "./commands";
import { ApprovalModal } from "./components/ApprovalModal";
import { AppIcon } from "./components/BuzzardMark";
import { Chat } from "./components/Chat";
import { ChatList } from "./components/ChatList";
import { ConsolePanel } from "./components/ConsolePanel";
import { GateView } from "./components/GateView";
import { ImportModal } from "./components/ImportModal";
import { Palette } from "./components/Palette";
import { PreviewPanel } from "./components/PreviewPanel";
import { SettingsView } from "./components/SettingsView";
import { ShipView } from "./components/ShipView";
import { SidePanel } from "./components/SidePanel";
import { StatsView } from "./components/StatsView";
import { FindingsView } from "./components/FindingsView";
import { ReplayView } from "./components/ReplayView";
import { TeamView } from "./components/TeamView";
import { TrialView } from "./components/TrialView";
import { UpdateButton } from "./components/Update";
import { Welcome } from "./components/Welcome";
import { XrayView } from "./components/XrayView";
import type { PreviewState } from "../shared/types";
import { getPrefs } from "./prefs";
import { Screen, useBuzzard } from "./useBuzzard";

const CHECKS: { id: Screen; label: string; icon: typeof Scale }[] = [
  { id: "xray", label: "X-ray", icon: ScanLine },
  { id: "trial", label: "Trial", icon: Scale },
  { id: "team", label: "Team", icon: Users },
  { id: "gate", label: "Gate", icon: ShieldCheck },
  { id: "ship", label: "Ship", icon: GitPullRequest },
  { id: "findings", label: "Findings", icon: ShieldAlert },
  { id: "replay", label: "Replay", icon: Repeat2 },
  { id: "stats", label: "Stats", icon: ChartColumn },
];
const TITLES: Record<Screen, string> = { chat: "Chat", xray: "X-ray", trial: "Trial", team: "Team", gate: "Gate", ship: "Ship", findings: "Findings", replay: "HTTP replay", stats: "Stats", settings: "Settings" };

export const App: React.FC = () => {
  const buzzard = useBuzzard();
  const { state } = buzzard;
  const [screen, setScreen] = useState<Screen>("chat");
  const [tab, setTab] = useState("general");
  const [panel, setPanel] = useState<"changes" | "commits" | "preview" | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [modelMenu, setModelMenu] = useState(false);
  const [importing, setImporting] = useState(false);
  const [searching, setSearching] = useState(false);
  const folder = state.engine?.workspace.split(/[\\/]/).filter(Boolean).pop();
  const changed = state.changes ? state.changes.files.length + state.changes.more : 0;
  const busy = state.working !== null;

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
    void window.buzzard.previewState().then(setPreview);
    return window.buzzard.onPreview(setPreview);
  }, []);

  const { open } = buzzard;
  useEffect(() => { // once, when the window opens
    if (getPrefs().reopen) void window.buzzard.recentProjects().then(([last]) => (last ? open(last) : undefined));
  }, [open]);

  useEffect(() => {
    if (!state.engine) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const action = { n: newChat, k: () => setSearching(true), j: () => setConsoleOpen((open) => !open), b: () => setPanel((open) => (open ? null : "changes")), ",": () => setScreen("settings") }[event.key.toLowerCase()];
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
        <div className="brand"><AppIcon size={24} /> Buzzard Go</div>
        <button className="row strong" onClick={newChat} disabled={busy} title="Ctrl+N"><Plus size={16} aria-hidden /> New chat</button>
        <button className="row" onClick={() => setSearching(true)} title="Ctrl+K"><Search size={16} aria-hidden /> Search</button>
        {CHECKS.map(({ id, label, icon: Icon }) => (
          <button key={id} className="row" aria-current={screen === id ? "page" : undefined} onClick={() => setScreen(id)}>
            <Icon size={16} aria-hidden /> {label}{state.working === id && <span className="dot" role="status" aria-label="Working" />}
          </button>
        ))}
        <ChatList buzzard={buzzard} active={screen === "chat"} onOpen={() => setScreen("chat")} />
        <UpdateButton busy={busy} />
        <button className="row" aria-current={screen === "settings" ? "page" : undefined} onClick={() => setScreen("settings")} title="Ctrl+,"><Gear size={16} aria-hidden /> Settings</button>
        <button className="row project" onClick={() => void choose()} disabled={busy} title={`${state.engine.workspace}\nOpen another project`}>
          <FolderOpen size={16} aria-hidden /><span className="cut">{folder}</span><small className="cut">{state.project?.branch}</small>
        </button>
      </nav>
      <div className="center">
        <header className="bar">
          <strong className="cut">{screen === "chat" ? state.chats.find((chat) => chat.id === state.chatId)?.title ?? "New chat" : TITLES[screen]}</strong>
          {state.status?.killSwitch && <span className="tag bad">Emergency stop is on</span>}
          <span className="grow" />
          <button className="ghost" aria-pressed={consoleOpen} onClick={shell.toggleConsole} title="Ctrl+J"><Terminal size={15} aria-hidden /> Console</button>
          <button className="ghost" aria-pressed={panel === "preview"} onClick={() => setPanel(panel === "preview" ? null : "preview")} title="See the website you are building"><Globe size={15} aria-hidden /> Preview{preview?.status === "running" && <span className="dot" role="status" aria-label="Running" />}</button>
          <button className="ghost" aria-pressed={panel === "changes" || panel === "commits"} onClick={() => setPanel(panel === "changes" || panel === "commits" ? null : "changes")} title="Ctrl+B"><GitCompare size={15} aria-hidden /> Changes{changed > 0 && <span className="count">{changed}</span>}</button>
        </header>
        {state.problem && (
          <div className="problem" role="alert"><p>{state.problem}</p><button className="icon" onClick={() => buzzard.problem(null)} aria-label="Dismiss"><X size={15} /></button></div>
        )}
        <div className="body">
          <main>
            {screen === "chat" && <Chat shell={shell} modelMenu={modelMenu} setModelMenu={setModelMenu} />}
            {screen === "xray" && <XrayView shell={shell} />}
            {screen === "trial" && <TrialView buzzard={buzzard} />}
            {screen === "team" && <TeamView buzzard={buzzard} />}
            {screen === "gate" && <GateView buzzard={buzzard} />}
            {screen === "ship" && <ShipView buzzard={buzzard} />}
            {screen === "findings" && <FindingsView buzzard={buzzard} />}
            {screen === "replay" && <ReplayView buzzard={buzzard} />}
            {screen === "stats" && <StatsView buzzard={buzzard} />}
            {screen === "settings" && <SettingsView shell={shell} tab={tab} setTab={setTab} />}
          </main>
          {panel === "preview" && preview && <PreviewPanel buzzard={buzzard} state={preview} covered={Boolean(state.approval) || searching || importing} onClose={() => setPanel(null)} onAsk={() => setScreen("chat")} />}
          {(panel === "changes" || panel === "commits") && <SidePanel buzzard={buzzard} tab={panel} setTab={setPanel} onClose={() => setPanel(null)} onCommit={() => setScreen("ship")} />}
        </div>
        {consoleOpen && <ConsolePanel buzzard={buzzard} onClose={() => setConsoleOpen(false)} />}
      </div>
      {state.approval && <ApprovalModal key={state.approval.requestId} request={state.approval} onDecide={(decision) => buzzard.answer(state.approval!.requestId, decision)} />}
      {searching && <Palette shell={shell} onClose={() => setSearching(false)} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onImported={(taskId) => {
        setImporting(false);
        setScreen("chat");
        void buzzard.resume({ taskId, goal: "the imported session", status: "", turn: 0, updatedAt: "" });
      }} />}
    </div>
  );
};
