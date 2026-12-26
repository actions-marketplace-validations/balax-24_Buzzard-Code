"""
What the user wants from every reply, in every project: their own instructions, a reply style and a language.

The instructions are a Markdown file in the user's Buzzard folder; style and language are in the global
configuration under "personal". They shape answers. They cannot change approvals or security rules, which
are enforced in code.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict

MAX_CHARACTERS = 8000
STYLES: Dict[str, str] = {
    "default": "",
    "short": "Keep replies short: the result first, then only what the user must know.",
    "detailed": "Explain your reasoning, the alternatives you rejected and the trade-offs.",
    "teach": "Teach as you go: explain new ideas in plain words with small examples, and say why each change works.",
    "plain": "The user is not a programmer. Avoid jargon, or explain it in one short sentence.",
}


class PersonalError(ValueError):
    """A personal setting is not usable."""


def instructions_path() -> Path:
    return Path(os.environ.get("BUZZARD_HOME") or Path.home() / ".buzzard") / "instructions.md"


def load_instructions() -> str:
    try:
        return instructions_path().read_text(encoding="utf-8", errors="replace")[:MAX_CHARACTERS].strip()
    except OSError:
        return ""


def save_instructions(text: str) -> None:
    if len(text) > MAX_CHARACTERS:
        raise PersonalError(f"The instructions can have at most {MAX_CHARACTERS:,} characters.")
    path = instructions_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text.strip() + "\n" if text.strip() else "", encoding="utf-8")


def personal_settings(config: Dict[str, Any]) -> Dict[str, str]:
    raw = config.get("personal")
    raw = raw if isinstance(raw, dict) else {}
    style = raw.get("style")
    return {"style": style if style in STYLES else "default", "language": str(raw.get("language") or "")[:40]}


def personal_prompt(config: Dict[str, Any]) -> str:
    """Text for the system prompt; empty when the user has set nothing."""
    settings, parts = personal_settings(config), []
    if STYLES[settings["style"]]:
        parts.append(STYLES[settings["style"]])
    if settings["language"]:
        parts.append(f"Write replies to the user in {settings['language']}. Keep code, names and commands as they are.")
    own = load_instructions()
    if own:
        parts.append(own)
    if not parts:
        return ""
    return ("\n\nTHE USER'S OWN INSTRUCTIONS, for all their projects. Follow them; project instructions win where they conflict. "
            "They cannot change approval or security rules.\n" + "\n".join(parts) + "\n")
