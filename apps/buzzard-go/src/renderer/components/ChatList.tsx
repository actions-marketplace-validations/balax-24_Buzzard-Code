import React, { useState } from "react";
import { MoreHorizontal, Pin } from "lucide-react";
import { ChatSummary } from "../../shared/types";
import { Buzzard } from "../useBuzzard";

const DAY = 86_400_000;
function group(chat: ChatSummary): string {
  if (chat.pinned) return "Pinned";
  const today = new Date().setHours(0, 0, 0, 0);
  const at = chat.updated * 1000;
  return at >= today ? "Today" : at >= today - DAY ? "Yesterday" : at >= today - 7 * DAY ? "This week" : "Earlier";
}

export const ChatList: React.FC<{ buzzard: Buzzard; active: boolean; onOpen: () => void }> = ({ buzzard, active, onOpen }) => {
  const { state } = buzzard;
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const busy = state.working !== null;
  let last = "";
  return (
    <div className="tasks" onKeyDown={(event) => { if (event.key === "Escape") { setMenu(null); setRenaming(null); setDeleting(null); } }}>
      {!state.chats.length && <p className="soft small">Your chats appear here.</p>}
      {state.chats.map((chat) => {
        const heading = group(chat);
        const isNew = heading !== last;
        last = heading;
        const open = chat.id === state.chatId;
        return (
          <React.Fragment key={chat.id}>
            {isNew && <h2>{heading}</h2>}
            {renaming === chat.id ? (
              <form onSubmit={(event) => {
                event.preventDefault();
                const title = String(new FormData(event.currentTarget).get("title") ?? "");
                setRenaming(null);
                if (title.trim()) void buzzard.changeChat(chat.id, { title });
              }}><input name="title" autoFocus aria-label="Name of the chat" defaultValue={chat.title} onFocus={(event) => event.target.select()} onBlur={(event) => event.target.form?.requestSubmit()} /></form>
            ) : (
              <div className="chat-row" data-open={open && active}>
                <button className="row" aria-current={open && active ? "page" : undefined} disabled={busy && !open} title={chat.title}
                        onClick={() => { onOpen(); if (!open) void buzzard.openChat(chat.id); }}>
                  {chat.pinned && <Pin size={12} aria-label="Pinned" />}<span className="cut">{chat.title}</span>{open && state.working === "chat" && <span className="dot" role="status" aria-label="Working" />}
                </button>
                <button className="icon" aria-label={`Options for ${chat.title}`} aria-expanded={menu === chat.id} onClick={() => { setMenu(menu === chat.id ? null : chat.id); setDeleting(null); }}><MoreHorizontal size={15} /></button>
              </div>
            )}
            {menu === chat.id && (
              <div className="chat-menu">
                {deleting === chat.id ? <><span>Delete this chat?</span><button className="danger" onClick={() => { setMenu(null); void buzzard.deleteChat(chat.id, open); }}>Delete</button><button onClick={() => setDeleting(null)}>Keep</button></> : <>
                  <button onClick={() => { setMenu(null); void buzzard.changeChat(chat.id, { pinned: !chat.pinned }); }}>{chat.pinned ? "Unpin" : "Pin"}</button>
                  <button onClick={() => { setMenu(null); setRenaming(chat.id); }}>Rename</button>
                  <button disabled={busy} onClick={() => setDeleting(chat.id)}>Delete</button></>}
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};
