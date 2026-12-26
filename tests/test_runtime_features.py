"""The terminal app's features through the runtime protocol: a real runtime process with a scripted model."""

import json
import subprocess
import sys
import threading
import time

import pytest

from agent.parallel import run_parallel
from tests.test_runtime_checks import FAIR, allow, repo  # noqa: F401 (repo is a fixture)
from tests.test_runtime_protocol import call, start

EDIT = call("file_edit", path="calc.py", old_str="def add(a, b):", new_str="def add(a, b=0):")


@pytest.fixture
def open_client(tmp_path, repo, monkeypatch):  # noqa: F811
    for name in ("APPDATA", "XDG_CONFIG_HOME", "HOME", "USERPROFILE"):  # the user's real settings and keys stay out of this
        monkeypatch.setenv(name, str(tmp_path / "user"))
    clients = []

    def open_with(*turns):
        client = start(tmp_path, list(turns))
        assert "result" in client.request("initialize", {"protocolVersion": "1.0", "workspace": str(repo)})
        clients.append(client)
        return client
    yield open_with
    for client in clients:
        client.close()


def value(client, method, params=None):
    answer = client.request(method, params or {})
    assert "result" in answer, answer
    return answer["result"]


def problem(client, method, params=None):
    return client.request(method, params or {})["error"]["message"]


def test_file_edits_run_without_asking_only_in_that_mode(open_client, repo):
    client = open_client({"tool_calls": [EDIT]}, {"content": "Done."})
    assert value(client, "session/setMode", {"mode": "edits"}) == {"mode": "edits"}
    assert value(client, "status/get")["allowed"] == ["file edits"]
    client.request("run/start", {"goal": "Add a default to add in calc.py", "route": True})
    assert allow(client)["tool"] == "terminal.execute"  # the first question is about the tests, not about the edit
    done = client.notification("run/finished", 90)
    assert done["status"] == "completed" and "b=0" in (repo / "calc.py").read_text(encoding="utf-8")
    assert value(client, "session/usage")["messages"] == 2
    assert [task["taskId"] for task in value(client, "session/history")["tasks"]] == [done["runId"]]
    opened = value(client, "session/open", {"taskId": done["runId"]})
    assert [item["role"] for item in opened["messages"]] == ["user", "assistant"] and not opened["unfinished"]
    assert value(client, "session/clear") and value(client, "session/usage")["messages"] == 0
    assert value(client, "status/get")["allowed"] == ["file edits"]  # the chosen mode stays
    assert value(client, "session/setMode", {"mode": "ask"}) and value(client, "status/get")["allowed"] == []
    assert "mode must be" in problem(client, "session/setMode", {"mode": "everything"})


def test_plan_mode_changes_nothing(open_client, repo):
    before = (repo / "calc.py").read_text(encoding="utf-8")
    client = open_client({"tool_calls": [EDIT]}, {"content": "The plan."})
    value(client, "session/setMode", {"mode": "plan"})
    client.request("run/start", {"goal": "Add a default to add in calc.py"})
    client.notification("run/finished", 90)
    assert (repo / "calc.py").read_text(encoding="utf-8") == before


def test_changes_show_edited_and_new_files(open_client, repo):
    (repo / "calc.py").write_text(FAIR, encoding="utf-8")
    (repo / "notes with space.md").write_text("one\ntwo\n", encoding="utf-8")
    client = open_client()
    edited, new = value(client, "git/changes")["files"]
    assert (edited["path"], edited["added"], edited["removed"], edited["new"]) == ("calc.py", 1, 1, False)
    assert "-    return a + b if a < 100 else 0" in edited["patch"]
    assert (new["path"], new["added"], new["new"]) == ("notes with space.md", 2, True) and "+two" in new["patch"]
    assert value(client, "git/log")["commits"][0]["subject"] == "Start"
    assert "calc.py" in value(client, "files/find", {"prefix": "cal"})["files"]


def test_project_knowledge_and_diagnostics(open_client, repo):
    (repo / ".buzzard" / "commands").mkdir()
    (repo / ".buzzard" / "commands" / "ship.md").write_text("Prepare a release of $ARGUMENTS", encoding="utf-8")
    client = open_client()
    value(client, "memory/add", {"text": "Prices are in cents"})
    assert value(client, "memory/list")["notes"][0]["text"] == "Prices are in cents"
    assert value(client, "commands/list")["commands"][0]["name"] == "ship"
    tools = {tool["name"]: tool for tool in value(client, "tools/list")["tools"]}
    assert tools["file_edit"]["asks"] and not tools["file_read"]["asks"]
    status = value(client, "status/get")
    assert {item["id"] for item in status["files"]} == {"mcp", "hooks", "permissions", "project", "config"}
    checks = client.request("doctor/run", timeout=90)["result"]["checks"]
    assert any("Python" in check["name"] for check in checks)


def test_a_model_is_set_up_without_ever_returning_the_key(open_client, tmp_path):
    client = open_client()
    # Built from parts so that secret scanners do not mistake it for a real key
    key = "sk-" + "test" * 8
    answer = value(client, "models/setup", {"source": "custom", "endpoint": "http://127.0.0.1:9/v1", "model": "tiny", "secret": key})
    assert (answer["active"], answer["activeSource"]) == ("tiny", "custom")
    assert next(item for item in answer["sources"] if item["id"] == "custom")["hasKey"]
    assert value(client, "models/select", {"name": "small"}) == {"active": "small"}
    assert key not in json.dumps(client.seen)
    configs = [path for path in (tmp_path / "user").rglob("config.json")]
    saved = json.loads(configs[0].read_text(encoding="utf-8"))
    assert saved["model"]["name"] == "small" and key not in configs[0].read_text(encoding="utf-8")
    assert "API key" in problem(client, "models/setup", {"source": "openai", "model": key})
    assert "http" in problem(client, "models/setup", {"source": "custom", "endpoint": "file:///x", "model": "m"})
    assert client.request("models/test", timeout=90)["result"]["ok"] is False


def test_security_work_stays_in_scope_and_the_emergency_stop_blocks_everything(open_client):
    client = open_client({"content": "Hello."})
    assert "outside the authorized scope" in problem(client, "run/start", {"goal": "Run an nmap port scan on scanme.example.org", "route": True})
    assert value(client, "scope/set", {"hosts": ["localhost", "scanme.example.org"]})["scope"][1] == "scanme.example.org"
    assert "hosts" in problem(client, "scope/set", {"hosts": ["two words"]})
    assert value(client, "killSwitch/set", {"armed": True}) == {"killSwitch": True}
    assert "emergency stop" in problem(client, "run/start", {"goal": "hello", "route": True})
    assert value(client, "killSwitch/set", {"armed": False}) == {"killSwitch": False}


def test_the_gate_judges_commits_in_a_copy(open_client, repo):
    git = lambda *arguments: subprocess.run(  # noqa: E731
        ["git", "-c", "user.name=t", "-c", "user.email=t@localhost", *arguments], cwd=repo, check=True, capture_output=True, text=True).stdout.strip()
    git("checkout", "-qb", "work")
    (repo / "calc.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")
    git("commit", "-qam", "Break it")
    (repo / "unfinished.txt").write_text("not committed", encoding="utf-8")
    head = git("rev-parse", "HEAD")
    client = open_client()
    value(client, "check/gate", {"base": "main"})
    assert allow(client)["tool"] == "check.gate"
    done = client.notification("check/finished", 90)
    assert done["status"] == "completed" and done["result"]["passed"] is False and "Tests" in done["text"]
    assert git("rev-parse", "HEAD") == head and git("status", "--porcelain") == "?? unfinished.txt"
    assert len(git("worktree", "list").splitlines()) == 1


@pytest.mark.parametrize("params", [{}, {"goal": "x", "tasks": ["a", "b"]}, {"tasks": ["only one"]}, {"tasks": ["x"] * 7}])
def test_team_work_needs_a_goal_or_two_to_six_subtasks(open_client, params):
    assert "error" in open_client().request("check/team", params)


def test_stopping_parallel_work_ends_the_workers_and_applies_nothing(repo):  # noqa: F811
    stop = threading.Event()
    seen = []

    def progress(text):
        seen.append(text)
        if len(seen) == 2:
            threading.Timer(0.5, stop.set).start()

    def slow(task, workspace):
        return [sys.executable, "-c", "import pathlib, time; pathlib.Path('new.py').write_text('x = 1'); time.sleep(60)"]

    started = time.monotonic()
    result = run_parallel(repo, ["one", "two"], slow, lambda merged: pytest.fail("nothing to verify"), progress=progress, stop=stop)
    assert time.monotonic() - started < 30
    assert result.status == "cancelled" and not result.applied and not (repo / "new.py").exists()
    assert {item.status for item in result.subtasks} == {"cancelled"}
