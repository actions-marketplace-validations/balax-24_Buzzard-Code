"""
Saved chats for a desktop client: one JSON file per chat in the user's Buzzard folder, outside any project.

A chat holds what the window shows (messages with their tools, reports and times). What the model sees is
derived from it, so opening, editing or retrying a chat can never leave the two out of step.
"""

from __future__ import annotations

import json
import os
import re
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

MAX_MESSAGES = 2000
MAX_BYTES = 8_000_000
MAX_TITLE = 80
_ID = re.compile(r"^chat-[0-9a-f]{12}$")
_ROLES = ("user", "assistant", "note")


class ChatError(ValueError):
    """The chat cannot be used; the message is for the user."""


def _directory() -> Path:
    return Path(os.environ.get("BUZZARD_HOME") or Path.home() / ".buzzard") / "chats"


def _path(chat_id: Any) -> Path:
    if not isinstance(chat_id, str) or not _ID.match(chat_id):
        raise ChatError("This chat does not exist.")
    return _directory() / f"{chat_id}.json"


def _title(messages: List[Dict[str, Any]]) -> str:
    first = next((str(item["text"]) for item in messages if item["role"] == "user"), "New chat")
    line = " ".join(first.split())
    return line if len(line) <= MAX_TITLE else line[:MAX_TITLE - 1] + "…"


def _checked(messages: Any) -> List[Dict[str, Any]]:
    if not isinstance(messages, list) or len(messages) > MAX_MESSAGES:
        raise ChatError(f"A chat can have at most {MAX_MESSAGES} messages.")
    for item in messages:
        if not isinstance(item, dict) or item.get("role") not in _ROLES or not isinstance(item.get("text"), str):
            raise ChatError("A message of this chat is not valid.")
    return messages


def conversation_of(messages: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    """What the model sees: questions and answers, without the window's notes."""
    return [{"role": item["role"], "content": item["text"]} for item in messages if item["role"] != "note" and item["text"].strip()]


class ChatStore:
    def __init__(self, workspace: Path):
        self.workspace = str(Path(workspace).resolve())

    def _read(self, path: Path) -> Dict[str, Any]:
        try:
            chat = json.loads(path.read_text(encoding="utf-8"))
            _checked(chat["messages"])
        except (OSError, ValueError, KeyError, TypeError) as error:
            raise ChatError("This chat does not exist or cannot be read.") from error
        if chat.get("workspace") != self.workspace:
            raise ChatError("This chat belongs to another project.")
        return chat

    def _write(self, chat: Dict[str, Any]) -> None:
        text = json.dumps(chat, ensure_ascii=False)
        if len(text.encode("utf-8")) > MAX_BYTES:
            raise ChatError("This chat is too long to save. Start a new one.")
        path = _path(chat["id"])
        path.parent.mkdir(parents=True, exist_ok=True)
        handle, temporary = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as file:
                file.write(text)
            os.replace(temporary, path)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise

    def save(self, chat_id: Optional[str], messages: Any) -> Dict[str, Any]:
        """Creates the chat, or replaces its messages. A title that the user gave stays."""
        messages, now = _checked(messages), time.time()
        chat = self._read(_path(chat_id)) if chat_id else {
            "id": f"chat-{uuid.uuid4().hex[:12]}", "workspace": self.workspace, "created": now, "pinned": False, "named": False}
        if not chat.get("named"):
            chat["title"] = _title(messages)
        chat.update(messages=messages, updated=now)
        self._write(chat)
        return chat

    def open(self, chat_id: Any) -> Dict[str, Any]:
        return self._read(_path(chat_id))

    def change(self, chat_id: Any, title: Optional[str] = None, pinned: Optional[bool] = None) -> Dict[str, Any]:
        chat = self._read(_path(chat_id))
        if title is not None:
            title = " ".join(title.split())[:MAX_TITLE]
            if not title:
                raise ChatError("Enter a name.")
            chat.update(title=title, named=True)
        if pinned is not None:
            chat["pinned"] = pinned
        self._write(chat)
        return chat

    def delete(self, chat_id: Any) -> None:
        path = _path(chat_id)
        self._read(path)  # only a chat of this project
        path.unlink()

    def list(self, query: str = "") -> List[Dict[str, Any]]:
        """Pinned chats first, then the newest. With a query, only chats that contain all its words."""
        words, found = query.lower().split(), []
        directory = _directory()
        for path in directory.glob("chat-*.json") if directory.is_dir() else ():
            try:
                chat = self._read(path)
            except ChatError:
                continue  # another project's, or damaged: opening it says so
            snippet = ""
            if words:
                texts = [chat["title"], *(item["text"] for item in chat["messages"] if item["role"] != "note")]
                whole = "\n".join(texts).lower()
                if not all(word in whole for word in words):
                    continue
                snippet = next((_around(text, words[0]) for text in texts[1:] if words[0] in text.lower()), "")
            found.append({"id": chat["id"], "title": chat["title"], "pinned": bool(chat.get("pinned")), "updated": chat["updated"],
                          "messages": sum(item["role"] != "note" for item in chat["messages"]), "snippet": snippet})
        return sorted(found, key=lambda item: (not item["pinned"], -item["updated"]))


def _around(text: str, word: str, width: int = 90) -> str:
    line = " ".join(text.split())
    start = max(line.lower().find(word) - 25, 0)
    return ("…" if start else "") + line[start:start + width] + ("…" if len(line) > start + width else "")
