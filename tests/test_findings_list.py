"""The findings/list feature: aggregate stored findings, classify, sort worst-first."""
from __future__ import annotations

from types import SimpleNamespace


class _Sev:
    def __init__(self, value):
        self.value = value


def _finding(fid, title, severity, evidence=("E1",)):
    return SimpleNamespace(
        id=fid, title=title, severity=_Sev(severity), description="",
        affected_asset="app", impact="data exposed", remediation="patch it", evidence=list(evidence),
    )


class _Storage:
    def __init__(self, data):
        self._data = data  # {session_id: (target, [findings])}

    def list_sessions(self):
        return [{"id": sid, "target": target} for sid, (target, _) in self._data.items()]

    def get_findings(self, session_id):
        return self._data.get(session_id, ("", []))[1]


class _Server:
    def __init__(self, storage):
        self.session = SimpleNamespace(storage=storage)
        self.workspace = "."


def _features(storage):
    from runtime.features import Features

    return Features(server=_Server(storage))  # type: ignore[arg-type]


def test_findings_are_classified_and_sorted_worst_first():
    storage = _Storage({
        "s1": ("shop.local", [_finding("F1", "Reflected XSS in search", "medium"), _finding("F2", "SQL injection in login", "high")]),
        "s2": ("api.local", [_finding("F3", "Missing security headers", "low")]),
    })
    result = _features(storage).findings_list({})
    scores = [row["cvss"]["score"] for row in result["findings"]]
    assert scores == sorted(scores, reverse=True)  # worst first
    top = result["findings"][0]
    assert top["title"] == "SQL injection in login" and top["cvss"]["score"] == 9.8
    assert top["owasp"].startswith("A03:2021") and top["cwe"] == "CWE-89"
    assert top["target"] == "shop.local" and top["evidenceCount"] == 1


def test_no_storage_returns_empty():
    result = _features(None).findings_list({})
    assert result["findings"] == []


def test_storage_errors_are_tolerated():
    class _Broken:
        def list_sessions(self):
            raise RuntimeError("db down")

        def get_findings(self, session_id):
            return []

    assert _features(_Broken()).findings_list({})["findings"] == []
