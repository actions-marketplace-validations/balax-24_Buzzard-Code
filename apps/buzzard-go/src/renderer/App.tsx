import React, { useEffect, useState } from "react";
import { FolderOpen, Gavel, MessageSquare, ScanLine, X } from "lucide-react";
import { ApprovalModal } from "./components/ApprovalModal";
import { BuzzardMark } from "./components/BuzzardMark";
import { ChatView } from "./components/ChatView";
import { TrialView } from "./components/TrialView";
import { Welcome } from "./components/Welcome";
import { XrayView } from "./components/XrayView";
import { useBuzzard, Work } from "./useBuzzard";

const SCREENS: { id: Work; label: string; icon: typeof Gavel }[] = [
  { id: "xray", label: "X-ray", icon: ScanLine },
  { id: "trial", label: "Trial", icon: Gavel },
  { id: "chat", label: "Chat", icon: MessageSquare },
];

export const App: React.FC = () => {
  const buzzard = useBuzzard();
  const { state } = buzzard;
  const [screen, setScreen] = useState<Work>("xray");
  const folder = state.engine?.workspace.split(/[\\/]/).filter(Boolean).pop();

  const choose = async () => {
    const chosen = await window.buzzard.chooseProject();
    if (chosen) await buzzard.open(chosen);
  };

  useEffect(() => {
    document.title = folder ? `${folder} · Buzzard Go` : "Buzzard Go";
  }, [folder]);

  return (
    <div className="app">
      <nav className="rail" aria-label="Main">
        <div className="brand"><BuzzardMark /> Buzzard Go</div>
        {state.engine && (
          <>
            <button className="project" onClick={() => void choose()} disabled={state.working !== null} title={state.engine.workspace}>
              <FolderOpen size={16} aria-hidden />
              <span><strong>{folder}</strong><small>{state.project?.branch || "Open another project"}</small></span>
            </button>
            {SCREENS.map(({ id, label, icon: Icon }) => (
              <button key={id} className="screen" aria-current={screen === id ? "page" : undefined} onClick={() => setScreen(id)}>
                <Icon size={18} aria-hidden /> {label}
                {state.working === id && <span className="pulse" role="status" aria-label="Working" />}
              </button>
            ))}
          </>
        )}
        <p className="motto">The model proposes.<br />Code decides.</p>
      </nav>
      <main>
        {state.problem && (
          <div className="problem" role="alert">
            <p>{state.problem}</p>
            <button className="quiet" onClick={() => buzzard.setProblem(null)} aria-label="Dismiss"><X size={16} /></button>
          </div>
        )}
        {!state.engine ? <Welcome opening={state.opening} onOpen={buzzard.open} onChoose={choose} />
          : screen === "xray" ? <XrayView buzzard={buzzard} />
          : screen === "trial" ? <TrialView buzzard={buzzard} />
          : <ChatView buzzard={buzzard} />}
      </main>
      {state.approval && <ApprovalModal request={state.approval} onDecide={buzzard.decide} />}
    </div>
  );
};
