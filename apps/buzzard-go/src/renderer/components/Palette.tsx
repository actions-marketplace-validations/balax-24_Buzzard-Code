import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChatSummary } from "../../shared/types";
import { COMMANDS, Shell } from "../commands";

interface Entry { key: string; label: string; help: string; run: () => void }

/** Ctrl+K: finds chats by their text, and every command. */
export const Palette: React.FC<{ shell: Shell; onClose: () => void }> = ({ shell, onClose }) => {
  const { buzzard, show } = shell;
  const [text, setText] = useState("");
  const [chats, setChats] = useState<ChatSummary[]>(buzzard.state.chats);
  const [chosen, setChosen] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => void window.buzzard.request<{ chats: ChatSummary[] }>("chats/list", { query: text }).then((answer) => {
      if (current && answer.ok) setChats(answer.value.chats);
    }), 120);
    return () => { current = false; clearTimeout(timer); };
  }, [text]);
  const busy = buzzard.state.working !== null;
  const entries = useMemo<Entry[]>(() => {
    const words = text.toLowerCase();
    return [
      ...(busy ? [] : chats.slice(0, text ? 12 : 6).map((chat) => ({ key: chat.id, label: chat.title, help: chat.snippet || "Chat", run: () => { show("chat"); void buzzard.openChat(chat.id); } }))),
      ...COMMANDS.filter((item) => `${item.name} ${item.help}`.toLowerCase().includes(words)).map((item) => ({
        key: `/${item.name}`, label: item.help, help: `/${item.name}`, run: () => void item.run(shell, [], "") })),
    ];
  }, [text, chats, busy, buzzard, shell, show]);
  const take = (entry?: Entry) => {
    if (!entry) return;
    dialog.current?.close();
    entry.run();
  };
  return (
    <dialog ref={dialog} className="palette" aria-label="Search" onClose={onClose} onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
      <input autoFocus aria-label="Search chats and commands" placeholder="Search chats and commands" value={text} onChange={(event) => { setText(event.target.value); setChosen(0); }}
             onKeyDown={(event) => {
               const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
               if (move && entries.length) { event.preventDefault(); setChosen((chosen + move + entries.length) % entries.length); }
               if (event.key === "Enter") { event.preventDefault(); take(entries[chosen]); }
             }} />
      <div className="options" role="listbox" aria-label="Results">
        {entries.map((entry, index) => (
          <button key={entry.key} role="option" aria-selected={index === chosen} tabIndex={-1} onClick={() => take(entry)}
                  ref={index === chosen ? (element) => { element?.scrollIntoView({ block: "nearest" }); } : undefined}><span className="cut">{entry.label}</span><small className="cut">{entry.help}</small></button>
        ))}
        {!entries.length && <p className="soft">Nothing found.</p>}
      </div>
    </dialog>
  );
};
