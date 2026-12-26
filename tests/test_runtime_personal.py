"""Saved chats, instructions, limits, rules, MCP settings, images and statistics of the desktop app."""

import base64
import json
from datetime import date, datetime

import pytest

from agent.loop import AgentLoop
from core.personal import personal_prompt, save_instructions
from model.images import ollama_messages
from runtime.chats import ChatError, ChatStore, conversation_of
from runtime.stats import _file, record, summary
from tests.test_runtime_checks import repo  # noqa: F401 (a fixture)
from tests.test_runtime_features import open_client, problem, value  # noqa: F401 (open_client is a fixture)

PIXEL = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")


def say(role, text):
    return {"role": role, "text": text}


# --- chats --------------------------------------------------------------------------------------

def test_chats_are_kept_per_project_named_pinned_and_searched(tmp_path):
    store = ChatStore(tmp_path / "a")
    first = store.save(None, [say("user", "Fix the  refund\nbug"), say("assistant", "The rounding was wrong in refund_total.")])
    second = store.save(None, [say("user", "Add a coupon")])
    assert (first["title"], [item["id"] for item in store.list()]) == ("Fix the refund bug", [second["id"], first["id"]])
    store.change(first["id"], title="Refunds", pinned=True)
    store.save(first["id"], [say("user", "Fix the refund bug"), say("assistant", "Done"), say("note", "saved")])
    top = store.list()[0]
    assert (top["title"], top["pinned"], top["messages"]) == ("Refunds", True, 2)
    assert [item["title"] for item in store.list("coupon ADD")] == ["Add a coupon"] and store.list("nothing like this") == []
    other = ChatStore(tmp_path / "b")
    assert other.list() == []
    for action in (other.open, other.delete):
        with pytest.raises(ChatError, match="another project"):
            action(first["id"])
    store.delete(second["id"])
    assert len(store.list()) == 1


@pytest.mark.parametrize("bad", ["../x", "chat-1", None, 5, "chat-000000000000"])
def test_a_chat_id_never_reaches_other_files(tmp_path, bad):
    with pytest.raises(ChatError):
        ChatStore(tmp_path).open(bad)


def test_the_model_sees_the_edited_chat_not_the_old_one(open_client):  # noqa: F811
    client = open_client({"content": "Hello."})
    saved = value(client, "chats/save", {"messages": [say("user", "one"), say("assistant", "two"), say("note", "n"), say("user", "three")]})
    assert value(client, "session/usage")["messages"] == 0
    value(client, "chats/save", {"id": saved["id"], "messages": [say("user", "one"), say("assistant", "two")], "adopt": True})
    assert value(client, "session/usage")["messages"] == 2
    value(client, "session/clear")
    assert [item["text"] for item in value(client, "chats/open", {"id": saved["id"]})["messages"]] == ["one", "two"]
    assert value(client, "session/usage")["messages"] == 2
    assert "not valid" in problem(client, "chats/save", {"messages": [{"role": "system", "text": "x"}]})
    assert conversation_of([say("note", "x"), say("user", "y"), say("assistant", " ")]) == [{"role": "user", "content": "y"}]


# --- instructions, limits, rules, servers -------------------------------------------------------

def test_personal_instructions_reach_the_prompt():
    assert personal_prompt({}) == ""
    save_instructions("Always use British spelling.")
    prompt = personal_prompt({"personal": {"style": "short", "language": "Tamil"}})
    assert "Always use British spelling." in prompt and "Tamil" in prompt and "Keep replies short" in prompt and "cannot change approval" in prompt
    assert "Keep replies" not in personal_prompt({"personal": {"style": "nonsense"}})


def test_instructions_and_limits_are_saved_where_they_belong(open_client, repo):  # noqa: F811
    client = open_client()
    assert value(client, "instructions/get")["projectExists"] is False
    saved = value(client, "instructions/save", {"scope": "project", "text": "Prices are in cents."})
    assert saved["projectFile"] == "BUZZARD.md" and (repo / "BUZZARD.md").read_text(encoding="utf-8") == "Prices are in cents.\n"
    assert value(client, "instructions/save", {"scope": "own", "text": "Be kind."})["own"] == "Be kind."
    assert value(client, "personal/set", {"style": "teach", "language": "Tamil"}) == {"style": "teach", "language": "Tamil"}
    assert "style must be" in problem(client, "personal/set", {"style": "rude"})
    assert value(client, "limits/set", {"usd": 1.5, "minutes": 20}) == {"usd": 1.5, "minutes": 20, "work": None, "turns": None}
    assert "error" in client.request("limits/set", {"usd": -1})
    assert value(client, "limits/get")["usd"] == 1.5


def test_permission_rules_are_checked_before_they_replace_the_old_ones(open_client):  # noqa: F811
    client = open_client()
    rule = {"effect": "allow", "tool": "terminal.execute", "argument": "command", "pattern": "npm test*"}
    assert value(client, "permissions/save", {"mode": "default", "rules": [rule]})["rules"] == [rule]
    assert "effect must be" in problem(client, "permissions/save", {"mode": "default", "rules": [{"effect": "maybe", "tool": "x"}]})
    assert value(client, "permissions/get")["rules"] == [rule]


def test_mcp_servers_are_added_and_their_secrets_stay_hidden(open_client, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.setenv("BUZZARD_MCP_CONFIG", str(tmp_path / "mcp.json"))
    client = open_client()
    listed = value(client, "mcp/save", {"name": "files", "address": 'npx -y "@example/files" "C:/my shop"', "variables": {"SHOP_KEY": "hidden-value"}})
    assert listed["servers"][0]["address"] == "npx -y @example/files C:/my shop" and listed["servers"][0]["variables"] == ["SHOP_KEY"]
    assert "hidden-value" not in json.dumps(client.seen)
    assert "error" in client.request("mcp/save", {"name": "web", "address": "http://example.com/mcp"})  # not encrypted
    assert value(client, "mcp/save", {"name": "files", "remove": True}) == {"servers": []}


def test_saved_prompts_can_be_written_and_removed(open_client):  # noqa: F811
    client = open_client()
    assert value(client, "commands/save", {"name": "/ship", "text": "Release $ARGUMENTS"})["commands"][0]["text"] == "Release $ARGUMENTS\n"
    assert value(client, "commands/save", {"name": "ship", "text": ""}) == {"commands": []}
    assert "name can have" in problem(client, "commands/save", {"name": "../x", "text": "y"})


# --- images -------------------------------------------------------------------------------------

def test_pictures_go_along_with_a_message(tmp_path, repo):  # noqa: F811
    picture = repo / "shot.png"
    picture.write_bytes(PIXEL)
    seen = []

    class Provider:
        model_name = "stub"

        def capabilities(self):
            return {"native_tools": True}

        def chat(self, messages, tools=None, options=None):
            seen.append([message.get("images") for message in messages if message["role"] == "user"])
            return {"message": {"role": "assistant", "content": "A dot."}, "done": True, "metrics": {}}

    from storage.db import StorageManager
    from tools.filesystem import set_active_workspace
    from tools.registry import create_authoritative_registry

    set_active_workspace(str(repo))
    AgentLoop(provider=Provider(), storage_manager=StorageManager(), registry=create_authoritative_registry(), quiet=True).run(
        "Explain the picture in this project", target="localhost", images=[str(picture)])
    assert seen[0][-1] == [str(picture)]
    assert ollama_messages([{"role": "user", "content": "x", "images": [str(picture)]}])[0]["images"] == [base64.b64encode(PIXEL).decode()]


def test_only_pictures_of_the_project_are_accepted(open_client, repo, tmp_path):  # noqa: F811
    (tmp_path / "outside.png").write_bytes(PIXEL)
    client = open_client()
    assert "outside" in problem(client, "run/start", {"goal": "Look", "images": ["../outside.png"]})
    assert "not found" in problem(client, "run/start", {"goal": "Look", "images": ["missing.png"]})


# --- statistics ---------------------------------------------------------------------------------

def test_statistics_add_up_and_survive_a_damaged_line(monkeypatch):
    from runtime import stats

    def at(day, hour=12):
        monkeypatch.setattr(stats.time, "time", lambda: datetime(2026, 12, day, hour).timestamp())
    at(20); record("task", "shop", "big", "completed", verified=True, cost=0.5, sent=900, received=100, seconds=60)  # noqa: E702
    at(24); record("task", "shop", "small", "failed", verified=False, sent=50, received=50)  # noqa: E702
    at(25); record("xray", "shop", "", "completed", found=2)  # noqa: E702
    at(26); record("chat", "blog", "small", "completed", sent=10, received=10)  # noqa: E702
    with _file().open("a", encoding="utf-8") as file:
        file.write('{"at": 17')
    whole = summary(7, today=date(2026, 12, 26))
    assert [day["count"] for day in whole["days"]] == [1, 0, 0, 0, 1, 1, 1]
    assert (whole["total"]["tasks"], whole["total"]["verified"], whole["total"]["judged"], whole["total"]["found"], whole["total"]["cost"]) == (2, 1, 2, 2, 0.5)
    assert [(row["name"], row["work"]) for row in whole["models"]] == [("big", 1000), ("small", 120)]
    assert whole["streak"] == {"current": 3, "longest": 3} and whole["activeDays"] == 4
    assert summary(7, "blog", date(2026, 12, 26))["total"]["count"] == 1
    text = _file().read_text(encoding="utf-8")
    assert "prompt" not in text and "goal" not in text


def test_finished_work_is_counted(open_client):  # noqa: F811
    client = open_client()
    client.request("run/start", {"goal": "Explain calc.py"})
    client.notification("run/finished", 60)
    total = value(client, "stats/get", {"days": 7, "thisProject": True})
    assert total["total"]["tasks"] == 1 and total["days"][-1]["count"] == 1 and total["project"] == "shop"
    assert "days must be" in problem(client, "stats/get", {"days": 0})
