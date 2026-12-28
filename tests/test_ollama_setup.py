"""Local Ollama setup status for the desktop app."""
from __future__ import annotations

import pytest

from model.ollama_setup import DEFAULT_HOST, ollama_status, resolve_host


class _Resp:
    def __init__(self, status_code: int, payload):
        self.status_code = status_code
        self._payload = payload

    def json(self):
        return self._payload


class _FakeClient:
    """Stubs /api/tags and /api/show; ``capabilities`` maps a model name to its caps."""

    def __init__(self, tags, capabilities, raise_on_get=False):
        self._tags = tags
        self._caps = capabilities
        self._raise = raise_on_get

    def get(self, url):
        if self._raise:
            raise ConnectionError("refused")
        return _Resp(200, {"models": self._tags})

    def post(self, url, json=None, timeout=None):
        name = (json or {}).get("name")
        return _Resp(200, {"capabilities": self._caps.get(name, [])})


def test_unreachable_when_get_fails():
    report = ollama_status(client=_FakeClient([], {}, raise_on_get=True))
    assert report["reachable"] is False
    assert report["installed"] == []
    assert report["toolCapable"] == 0
    assert report["recommended"]  # suggestions are offered even when offline


def test_lists_installed_models_and_flags_tool_support():
    client = _FakeClient(
        tags=[{"name": "dolphin3:8b"}, {"name": "llava:7b"}, {"name": "hermes3:8b"}],
        capabilities={"dolphin3:8b": ["completion", "tools"], "llava:7b": ["completion", "vision"], "hermes3:8b": ["completion", "tools"]},
    )
    report = ollama_status(client=client)
    assert report["reachable"] is True
    assert report["toolCapable"] == 2
    by_name = {model["name"]: model["tools"] for model in report["installed"]}
    assert by_name == {"dolphin3:8b": True, "llava:7b": False, "hermes3:8b": True}


def test_no_models_installed_is_reachable_with_zero_tool_capable():
    report = ollama_status(client=_FakeClient([], {}))
    assert report["reachable"] is True
    assert report["installed"] == []
    assert report["toolCapable"] == 0


def test_resolve_host_default_and_env(monkeypatch):
    monkeypatch.delenv("OLLAMA_HOST", raising=False)
    assert resolve_host() == DEFAULT_HOST
    monkeypatch.setenv("OLLAMA_HOST", "http://box:11434/")
    assert resolve_host() == "http://box:11434"  # trailing slash stripped
    assert resolve_host("http://explicit:1/") == "http://explicit:1"


def test_recommended_entries_have_pull_commands():
    report = ollama_status(client=_FakeClient([], {}))
    assert all(rec["pull"].startswith("ollama pull ") and rec["note"] for rec in report["recommended"])


def test_feature_is_registered():
    from runtime.features import Features

    class _FakeServer:
        session = None
        workspace = "."

    assert "ollama/status" in Features(server=_FakeServer()).handlers  # type: ignore[arg-type]
