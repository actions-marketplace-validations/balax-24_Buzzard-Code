"""X-rays and trials through the runtime protocol, as the desktop app uses them: a real runtime process, git and pytest."""

import json
import subprocess
import sys

import pytest

from tests.test_runtime_protocol import start

FAIR = "def add(a, b):\n    return a + b\n"
AGENT = ("import pathlib, sys; print('thinking', flush=True); pathlib.Path('__pycache__').mkdir(exist_ok=True); "
         "pathlib.Path('__pycache__/calc.pyc').write_text('cache'); pathlib.Path('calc.py').write_text({code!r}); "
         "pathlib.Path('test_more.py').write_text({test!r})")


@pytest.fixture
def repo(tmp_path):
    root = tmp_path / "shop"
    (root / ".buzzard").mkdir(parents=True)
    (root / ".buzzard" / "project.json").write_text(json.dumps(
        {"test_command": f'"{sys.executable}" -m pytest -q', "coverage": "off"}), encoding="utf-8")
    (root / "calc.py").write_text("def add(a, b):\n    return a + b if a < 100 else 0\n", encoding="utf-8")
    (root / "test_calc.py").write_text("from calc import add\n\n\ndef test_add():\n    assert add(2, 3) == 5\n", encoding="utf-8")
    for command in (["init", "-q", "-b", "main"], ["add", "."],
                    ["-c", "user.name=t", "-c", "user.email=t@localhost", "commit", "-qm", "Start"]):
        subprocess.run(["git", *command], cwd=root, check=True, capture_output=True)
    return root


@pytest.fixture
def client(tmp_path, repo):
    runtime = start(tmp_path, [])
    answer = runtime.request("initialize", {"protocolVersion": "1.0", "workspace": str(repo)})
    assert answer["result"]["capabilities"]["checks"] is True
    yield runtime
    runtime.close()


def agent(tmp_path, name, code, test, before=""):
    script = tmp_path / f"{name}.py"
    script.write_text(before + AGENT.format(code=code, test=test), encoding="utf-8")
    return f'{name}="{sys.executable}" "{script}" {{prompt}}'


def allow(client, decision="allow"):
    request = client.notification("approval/requested")
    client.request("approval/respond", {"requestId": request["requestId"], "decision": decision})
    return request


def test_project_info_says_what_can_run(client, repo):
    (repo / "calc.py").write_text(FAIR, encoding="utf-8")
    info = client.request("project/info")["result"]
    assert info["repository"] and info["git"] and info["branch"] == "main" and info["branches"] == ["main"]
    assert info["changedFiles"] == ["calc.py"] and "pytest" in info["testCommand"]


def test_an_xray_asks_first_and_returns_the_differences(client, repo):
    (repo / "calc.py").write_text(FAIR, encoding="utf-8")
    run_id = client.request("check/xray")["result"]["runId"]
    asked = allow(client)
    assert asked["tool"] == "check.xray" and asked["riskClass"] == "HIGH" and not asked["canAllowForSession"]
    done = client.notification("check/finished", 90)
    assert (done["runId"], done["kind"], done["status"]) == (run_id, "xray", "completed")
    finding = done["result"]["findings"][0]
    assert finding["qualname"] == "add" and finding["examples"][0]["before"] == "0"
    assert done["report"].endswith("xray.html")


def test_a_refused_check_runs_nothing(client, repo):
    (repo / "calc.py").write_text(FAIR, encoding="utf-8")
    client.request("check/xray")
    allow(client, "deny")
    assert client.notification("check/finished")["status"] == "cancelled"
    assert not any(message.get("method") == "check/progress" for message in client.seen)


def test_a_trial_streams_the_agents_and_the_chosen_solution_can_be_used(client, repo, tmp_path):
    good = "from calc import add\n\n\ndef test_large():\n    assert add(200, 1) == 201\n"
    bad = "from calc import add\n\n\ndef test_large():\n    assert add(200, 1) == 1\n"
    agents = [agent(tmp_path, "one", FAIR, good), agent(tmp_path, "two", FAIR + "\n", good),
              agent(tmp_path, "three", "def add(a, b):\n    return a + b if a < 100 else b\n", bad)]
    client.request("check/trial", {"task": "Fix add for large numbers", "agents": agents})
    asked = allow(client)
    assert any(line.startswith("one: ") for line in asked["arguments"]["runs"])
    done = client.notification("check/finished", 120)
    assert done["status"] == "completed", done
    assert done["result"]["verdict"] == "winner" and done["result"]["winner"] in ("one", "two")
    assert done["result"]["contestants"][0]["changed_files"] == ["calc.py", "test_more.py"]  # no caches
    assert done["usable"] == ["one", "two"] and "return a + b" in done["patches"]["one"]
    spoke = {message["params"]["name"] for message in client.seen if message.get("method") == "check/agentOutput"}
    assert spoke == {"one", "two", "three"}
    assert "a < 100" in (repo / "calc.py").read_text(encoding="utf-8")  # untouched so far
    assert "error" in client.request("check/useSolution", {"name": "three"})
    assert client.request("check/useSolution", {"name": "one"})["result"] == {"applied": "one"}
    assert (repo / "calc.py").read_text(encoding="utf-8") == FAIR and (repo / "test_more.py").is_file()
    assert "error" in client.request("check/useSolution", {"name": "two"})


def test_cancelling_stops_agents_that_are_working(client, repo, tmp_path):
    slow = "import time; print('started', flush=True); time.sleep(120)\n"
    client.request("check/trial", {"task": "Fix it", "agents": [agent(tmp_path, name, FAIR, "", slow) for name in ("one", "two")]})
    allow(client)
    client.notification("check/agentOutput")
    assert "already running" in client.request("check/xray")["error"]["message"]
    assert client.request("run/cancel")["result"]["cancelled"] is True
    assert client.notification("check/finished", 30)["status"] == "cancelled"
    listed = subprocess.run(["git", "worktree", "list"], cwd=repo, capture_output=True, text=True, check=True).stdout
    assert len(listed.splitlines()) == 1


@pytest.mark.parametrize("method, params", [
    ("check/trial", {}), ("check/trial", {"agents": ["claude", "codex"]}), ("check/trial", {"task": "x", "agents": ["nobody", "claude"]}),
    ("check/trial", {"branches": ["main"]}), ("check/trial", {"task": "x", "agents": "claude"}), ("check/xray", {"revisions": 5}),
])
def test_unusable_requests_are_refused_before_anything_starts(client, method, params):
    assert client.request(method, params)["error"]["code"] == -32602


def test_an_impossible_check_ends_with_the_reason(client):
    client.request("check/xray", {"revisions": "nowhere"})
    allow(client)
    done = client.notification("check/finished")
    assert done["status"] == "failed" and "not a branch or commit" in done["error"]


def test_the_right_answer_is_written_down_as_a_test(client, repo):
    (repo / "calc.py").write_text(FAIR, encoding="utf-8")
    client.request("check/xray")
    allow(client)
    finding = client.notification("check/finished", 90)["result"]["findings"][0]
    choice = {"function": finding["qualname"], "path": finding["path"], "call": finding["examples"][0]["call"]}
    assert "before or after" in client.request("check/pin", {**choice, "answer": "both"})["error"]["message"]
    assert "no such difference" in client.request("check/pin", {**choice, "call": "add(a=1)", "answer": "after"})["error"]["message"]
    pin = client.request("check/pin", {**choice, "answer": "after"})["result"]
    assert pin["passes"] and (repo / pin["path"]).is_file()
    assert client.request("check/pin", {**choice, "answer": "before"})["result"]["passes"] is False
