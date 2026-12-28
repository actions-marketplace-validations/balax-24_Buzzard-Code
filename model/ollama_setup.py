"""Local Ollama setup helper for the desktop app.

Answers three questions the Local-model screen needs: is Ollama reachable, which
models are installed, and — the one that actually matters for an autonomous agent —
which installed models declare tool-calling. A model that cannot call tools cannot
drive the agent reliably, however capable or uncensored it is otherwise.

Network access is injectable (``client``) so the behaviour is testable without a
running Ollama. The reachability and per-model lookups mirror what
``model.ollama`` uses at run time (``/api/tags`` and ``/api/show``).
"""
from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

DEFAULT_HOST = "http://localhost:11434"
MAX_MODELS_PROBED = 25

# Suggestions only. Each is pulled by the user (never auto-pulled), and once installed
# this screen shows a real tool-calling check per model, so nothing here is overclaimed.
RECOMMENDED: List[Dict[str, str]] = [
    {"name": "dolphin3:8b", "note": "Dolphin 3.0 (Llama 3.1 8B) — uncensored, supports tool calling. ~5 GB.", "pull": "ollama pull dolphin3:8b"},
    {"name": "hermes3:8b", "note": "Nous Hermes 3 (8B) — strong tool calling, lightly aligned. ~5 GB.", "pull": "ollama pull hermes3:8b"},
    {"name": "qwen3:8b", "note": "Qwen3 (8B) — excellent tool calling and <think> reasoning; not uncensored. ~5 GB.", "pull": "ollama pull qwen3:8b"},
]


def resolve_host(host: Optional[str] = None) -> str:
    resolved = (host or os.environ.get("OLLAMA_HOST", DEFAULT_HOST)).strip() or DEFAULT_HOST
    return resolved[:-1] if resolved.endswith("/") else resolved


def _model_has_tools(client: Any, host: str, name: str) -> bool:
    try:
        show = client.post(f"{host}/api/show", json={"name": name}, timeout=4.0)
        caps = (show.json().get("capabilities") or []) if show.status_code == 200 else []
        return "tools" in caps
    except Exception:
        return False


def ollama_status(client: Any = None, host: Optional[str] = None) -> Dict[str, Any]:
    """Whether Ollama is reachable, the installed models, and which can call tools."""
    host = resolve_host(host)
    owns_client = client is None
    if owns_client:
        import httpx

        client = httpx.Client(timeout=4.0)
    try:
        try:
            tags = client.get(f"{host}/api/tags")
            reachable = tags.status_code == 200
        except Exception:
            return {"reachable": False, "host": host, "installed": [], "recommended": RECOMMENDED, "toolCapable": 0}
        if not reachable:
            return {"reachable": False, "host": host, "installed": [], "recommended": RECOMMENDED, "toolCapable": 0}

        installed: List[Dict[str, Any]] = []
        tool_capable = 0
        for entry in (tags.json().get("models") or [])[:MAX_MODELS_PROBED]:
            name = entry.get("name") if isinstance(entry, dict) else None
            if not name:
                continue
            tools = _model_has_tools(client, host, name)
            tool_capable += 1 if tools else 0
            installed.append({"name": name, "tools": tools})
        return {
            "reachable": True,
            "host": host,
            "installed": installed,
            "recommended": RECOMMENDED,
            "toolCapable": tool_capable,
        }
    finally:
        if owns_client:
            try:
                client.close()
            except Exception:
                pass
