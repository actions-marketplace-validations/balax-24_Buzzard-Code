"""Commit, push and pull request through the runtime protocol: real git with a local server, and a stand-in for `gh`."""

import json
import os
import subprocess
import sys

import pytest

from tests.test_runtime_checks import FAIR, allow, repo  # noqa: F401 (repo is a fixture)
from tests.test_runtime_features import open_client, problem, value  # noqa: F401 (open_client is a fixture)

GH = '''import json, os, sys
log = os.environ["GH_LOG"]
with open(log, "a", encoding="utf-8") as file:
    file.write(json.dumps([sys.argv[1:], sys.stdin.read() if "create" in sys.argv else ""]) + "\\n")
if sys.argv[1:3] == ["pr", "create"]: print("https://github.com/owner/shop/pull/7")
'''


def git(root, *arguments):
    return subprocess.run(["git", *arguments], cwd=root, check=True, capture_output=True, text=True, encoding="utf-8").stdout.strip()


@pytest.fixture
def shop(repo, tmp_path, monkeypatch):  # noqa: F811
    """The project with a server that Git takes for github.com/owner/shop, and a `gh` that writes down what it is asked."""
    git(tmp_path, "init", "-q", "--bare", "-b", "main", "server.git")
    git(repo, "config", "user.name", "Tester")
    git(repo, "config", "user.email", "tester@localhost")
    git(repo, "remote", "add", "origin", "https://github.com/owner/shop.git")
    git(repo, "config", f"url.{(tmp_path / 'server.git').as_uri()}.insteadOf", "https://github.com/owner/shop.git")
    git(repo, "push", "-q", "-u", "origin", "main")
    folder = tmp_path / "bin"
    folder.mkdir()
    (folder / "gh.py").write_text(GH, encoding="utf-8")
    if os.name == "nt":
        (folder / "gh.cmd").write_text(f'@"{sys.executable}" "%~dp0gh.py" %*\n', encoding="utf-8")
    else:
        (folder / "gh").write_text(f'#!/bin/sh\nexec "{sys.executable}" "{folder / "gh.py"}" "$@"\n', encoding="utf-8")
        (folder / "gh").chmod(0o755)
    monkeypatch.setenv("PATH", f"{folder}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setenv("GH_LOG", str(tmp_path / "gh.log"))
    return repo


def asked(tmp_path):
    return [json.loads(line) for line in (tmp_path / "gh.log").read_text(encoding="utf-8").splitlines()]


def test_a_commit_holds_exactly_the_chosen_files(open_client, shop):  # noqa: F811
    (shop / "calc.py").write_text(FAIR, encoding="utf-8")
    (shop / "my notes.md").write_text("one\n", encoding="utf-8")
    (shop / "left out.md").write_text("two\n", encoding="utf-8")
    (shop / "test_calc.py").write_text("changed = 1\n", encoding="utf-8")
    git(shop, "add", "test_calc.py")  # staged by the user for later: it must not slip in
    client = open_client()
    assert {item["path"] for item in value(client, "ship/status")["files"]} == {"calc.py", "my notes.md", "left out.md", "test_calc.py"}
    done = value(client, "ship/commit", {"message": "Fix add\n\nLarge numbers were lost.", "paths": ["calc.py", "my notes.md"], "branch": "fix/add"})
    assert done["branch"] == "fix/add"
    assert git(shop, "show", "--name-only", "--format=%B", "HEAD").split("\n") == ["Fix add", "", "Large numbers were lost.", "", "", "calc.py", "my notes.md"]
    assert git(shop, "diff", "--cached", "--name-only") == "test_calc.py"
    (shop / "my notes.md").unlink()
    value(client, "ship/commit", {"message": "Remove the notes", "paths": ["my notes.md"]})
    assert git(shop, "show", "--name-status", "--format=", "HEAD") == "D\tmy notes.md"
    assert [item["subject"] for item in value(client, "ship/status")["commits"]] == ["Remove the notes", "Fix add"]


def test_secrets_unknown_files_and_bad_names_are_refused(open_client, shop):  # noqa: F811
    (shop / ".env").write_text("KEY=1\n", encoding="utf-8")
    (shop / "calc.py").write_text(FAIR, encoding="utf-8")
    client = open_client()
    assert {"path": ".env", "private": True} in value(client, "ship/status")["files"]
    assert "secrets" in problem(client, "ship/commit", {"message": "x", "paths": [".env"]})
    assert "no uncommitted changes" in problem(client, "ship/commit", {"message": "x", "paths": ["../other.txt"]})
    assert "at least one file" in problem(client, "ship/commit", {"message": "x", "paths": []})
    assert "what the commit does" in problem(client, "ship/commit", {"message": " ", "paths": ["calc.py"]})
    assert "branch name" in problem(client, "ship/commit", {"message": "x", "paths": ["calc.py"], "branch": "--force"})
    value(client, "session/setMode", {"mode": "plan"})
    for method in ("ship/commit", "ship/push", "ship/pullRequest"):
        assert "Plan only" in problem(client, method, {"message": "x", "paths": ["calc.py"]})
    assert git(shop, "rev-list", "--count", "HEAD") == "1"


def test_a_failing_hook_leaves_everything_as_it_was(open_client, shop):  # noqa: F811
    hook = shop / ".git" / "hooks" / "pre-commit"
    hook.parent.mkdir(exist_ok=True)
    hook.write_text("#!/bin/sh\necho 'format your code' >&2\nexit 1\n", encoding="utf-8", newline="\n")
    hook.chmod(0o755)
    (shop / "new.py").write_text("x = 1\n", encoding="utf-8")
    client = open_client()
    assert "format your code" in problem(client, "ship/commit", {"message": "Add new", "paths": ["new.py"], "branch": "add-new"})
    assert git(shop, "status", "--porcelain") == "?? new.py"
    assert git(shop, "branch", "--format=%(refname:short)") == "main" == git(shop, "branch", "--show-current")


def test_the_model_drafts_the_message_and_a_plain_one_replaces_an_unusable_answer(open_client, shop):  # noqa: F811
    (shop / "calc.py").write_text(FAIR, encoding="utf-8")
    client = open_client({"content": "```\nFix add for large numbers\n```"}, {"content": "word " * 60})
    assert value(client, "ship/draft", {"paths": ["calc.py"]}) == {"message": "Fix add for large numbers", "note": ""}
    plain = value(client, "ship/draft", {"paths": ["calc.py"]})
    assert plain["message"] == "Update calc.py" and plain["note"]


def test_a_push_never_overwrites_newer_work(open_client, shop, tmp_path):  # noqa: F811
    git(tmp_path, "clone", "-q", "server.git", "other")
    other = tmp_path / "other"
    git(other, "-c", "user.name=o", "-c", "user.email=o@localhost", "commit", "-q", "--allow-empty", "-m", "Theirs")
    git(other, "push", "-q")
    (shop / "calc.py").write_text(FAIR, encoding="utf-8")
    client = open_client()
    value(client, "ship/commit", {"message": "Mine", "paths": ["calc.py"]})
    assert value(client, "ship/status")["unsent"] == 1
    assert "newer commits" in problem(client, "ship/push")
    assert git(tmp_path / "server.git", "log", "-1", "--format=%s", "main") == "Theirs"


def test_a_pull_request_carries_proof_for_exactly_its_commits(open_client, shop, tmp_path):  # noqa: F811
    client = open_client()
    assert "goes from another branch" in problem(client, "ship/pullRequest", {"title": "x"})
    (shop / "calc.py").write_text(FAIR, encoding="utf-8")
    value(client, "ship/commit", {"message": "Fix add", "paths": ["calc.py"], "branch": "fix/add"})
    send = {"title": "Fix add & more", "body": "Large numbers were lost.", "proof": True, "draft": True}
    assert "after the check" in problem(client, "ship/pullRequest", send)  # nothing was checked yet
    base = value(client, "ship/status")["base"]
    client.request("check/ship", {"base": base})
    assert allow(client)["tool"] == "check.ship"
    done = client.notification("check/finished", 120)
    assert done["status"] == "completed", done
    assert done["result"]["passed"] and done["result"]["changedAnswers"] == 1
    assert value(client, "ship/status")["proof"]["current"] is True
    answer = value(client, "ship/pullRequest", send)
    assert (answer["url"], answer["opened"]) == ("https://github.com/owner/shop/pull/7", True)
    arguments, body = asked(tmp_path)[-1]
    assert arguments[:2] == ["pr", "create"] and arguments[arguments.index("--base") + 1] == "main" and "--draft" in arguments
    assert body.startswith("Large numbers were lost.") and "The completion gate passed" in body
    assert "`add` in `calc.py`" in body and "→" in body and "Approvals" not in body
    assert git(tmp_path / "server.git", "log", "-1", "--format=%s", "fix/add") == "Fix add"
    git(shop, "commit", "-q", "--allow-empty", "-m", "Later")
    assert value(client, "ship/status")["proof"]["current"] is False
    assert "after the check" in problem(client, "ship/pullRequest", send)


def test_a_project_without_a_server_can_still_commit(open_client, repo):  # noqa: F811
    git(repo, "config", "user.name", "Tester")
    git(repo, "config", "user.email", "tester@localhost")
    (repo / "calc.py").write_text(FAIR, encoding="utf-8")
    client = open_client()
    status = value(client, "ship/status")
    assert (status["branch"], status["remote"], status["base"], status["github"], status["unsent"]) == ("main", "", "", "", 0)
    assert "no remote" in problem(client, "ship/push")
    value(client, "ship/commit", {"message": "Fix add", "paths": ["calc.py"], "branch": "fix/add"})
    status = value(client, "ship/status")
    assert (status["base"], [item["subject"] for item in status["commits"]], status["author"]) == ("main", ["Fix add"], "Tester <tester@localhost>")
