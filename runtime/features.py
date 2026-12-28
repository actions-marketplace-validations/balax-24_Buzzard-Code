"""
The rest of what the terminal app offers, for clients of the runtime protocol (stdio_server.py):
models and keys, usage, conversation, git, files, memory, checkpoints, commands, tools and diagnostics.

Each method answers from real state. Nothing here changes project files except `checkpoint/restore`,
which keeps the current files in a recovery ref first.
"""

from __future__ import annotations

import copy
import subprocess
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Dict, List, Optional

if TYPE_CHECKING:
    from runtime.stdio_server import StdioRuntimeServer

COMPACT_KEEP_MESSAGES = 4
MAX_PATCH_CHARACTERS = 400_000
MAX_NEW_FILE_BYTES = 200_000
MAX_DIFF_FILES = 200
MODES = ("ask", "edits", "plan")
EDIT_RULE = "file edits"  # the session rule that approvals.session_rule_for gives to file edits
OPENROUTER_URL = "https://openrouter.ai/api/v1"

# id, name, provider in the config, key name, fixed endpoint, default model, where to get a key
_SETUP = (
    ("openrouter", "OpenRouter", "openai-compatible", "openai-compatible", OPENROUTER_URL, "meta/muse-glimmer-30b", "https://openrouter.ai/keys"),
    ("anthropic", "Anthropic Claude", "anthropic", "anthropic", "", "", "https://console.anthropic.com"),
    ("openai", "OpenAI", "openai", "openai", "", "", "https://platform.openai.com/api-keys"),
    ("gemini", "Google Gemini", "gemini", "gemini", "", "gemini-3.5-flash-lite", "https://aistudio.google.com/apikey"),
    ("meta", "Meta", "meta", "meta", "", "muse-spark-1.1", "https://dev.meta.ai"),
    ("ollama", "Ollama, on this computer", "ollama", "", "http://localhost:11434", "qwen3:8b", "https://ollama.com/download"),
    ("custom", "Another OpenAI-compatible server", "openai-compatible", "openai-compatible", "http://localhost:8000/v1", "", ""),
)


class FeatureError(ValueError):
    """The request cannot be done; the message goes back to the client."""


def _string(params: Dict[str, Any], name: str, required: bool = True, limit: int = 4000) -> str:
    value = params.get(name)
    if value is None and not required:
        return ""
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise FeatureError(f"{name} must be text of at most {limit} characters.")
    return value.strip()


class Features:
    def __init__(self, server: "StdioRuntimeServer"):
        self.server = server
        self.handlers: Dict[str, Callable[[Dict[str, Any]], Any]] = {
            "models/list": self.models_list, "models/select": self.models_select, "models/setup": self.models_setup,
            "models/test": self.models_test, "models/failoverTest": self.failover_test,
            "session/setMode": self.set_mode, "session/usage": self.usage, "session/compact": self.compact,
            "session/clear": self.clear, "session/continue": self.continue_last, "session/history": self.history,
            "session/setAttempts": self.set_attempts, "session/open": self.open_task,
            "git/changes": self.git_changes, "git/log": self.git_log, "files/find": self.files_find,
            "memory/add": self.memory_add, "commands/list": self.commands_list, "tools/list": self.tools_list,
            "status/get": self.status, "doctor/run": self.doctor, "scope/set": self.scope_set, "killSwitch/set": self.kill_switch,
            "security/readiness": self.security_readiness, "ollama/status": self.ollama_status,
            "surface/import": self.surface_import, "findings/classify": self.findings_classify,
            "findings/list": self.findings_list, "http/replay": self.http_replay,
            "chats/list": self.chats_list, "chats/open": self.chats_open, "chats/save": self.chats_save, "chats/change": self.chats_change,
            "chats/delete": self.chats_delete, "stats/get": self.stats, "instructions/get": self.instructions_get,
            "instructions/save": self.instructions_save, "personal/set": self.personal_set, "limits/get": self.limits_get,
            "limits/set": self.limits_set, "permissions/get": self.permissions_get, "permissions/save": self.permissions_save,
            "mcp/list": self.mcp_list, "mcp/save": self.mcp_save, "commands/save": self.commands_save,
            **{f"ship/{name}": self._shipping(name) for name in ("status", "github", "draft", "commit", "push", "pullRequest")},
            "checkpoint/listTask": self.checkpoint_list, "checkpoint/restoreTask": self.checkpoint_restore,
        }

    @property
    def session(self) -> Any:
        return self.server.session

    @property
    def workspace(self) -> Path:
        return Path(self.server.workspace or ".")

    # -- models --------------------------------------------------------------------------
    def _model_config(self) -> Dict[str, Any]:
        model = self.session.config.get("model")
        return model if isinstance(model, dict) else {"provider": "ollama", "name": model}

    def models_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from core.credentials import get_credential

        provider, config = self.session.provider, self._model_config()
        available: List[str] = []
        problem = ""
        try:
            available = [str(name) for name in (provider.get_available_models() or [])][:500]
        except Exception as error:  # a provider that is offline or has no key must not hide the settings
            problem = f"{type(error).__name__}: {error}"[:300]
        chain = [str(getattr(item, "model_name", "?")) for item in getattr(provider, "providers", [])]
        endpoint = str(config.get("endpoint") or "")
        if config.get("provider") != "ollama" and ":11434" in endpoint:  # the default configuration always carries Ollama's address
            endpoint = ""
        active = next((item[0] for item in _SETUP if item[2] == config.get("provider") and
                       (item[2] != "openai-compatible" or (item[0] == "openrouter") == (endpoint == OPENROUTER_URL))), "custom")
        return {
            "active": str(getattr(provider, "model_name", config.get("name") or "")), "activeSource": active, "available": available,
            "problem": problem, "backups": chain[1:], "backupSpecs": list(config.get("fallbacks") or []),
            "sources": [{"id": key, "name": name, "needsKey": key not in ("ollama", "custom"), "hasKey": bool(secret and get_credential(secret)),
                         "endpoint": endpoint if key == active and endpoint else url, "editableEndpoint": key in ("ollama", "custom"),
                         "defaultModel": model, "help": page}
                        for key, name, _provider, secret, url, model, page in _SETUP],
        }

    def _use(self, config: Dict[str, Any]) -> None:
        """Connects with `config` first, so a mistake leaves the working model in place, then saves it."""
        from core.config import get_setup_state, load_global_config, save_global_config, save_setup_state
        from model.factory import get_model_provider

        self.server.refuse_while_busy()
        try:
            provider = get_model_provider(config=config)
        except Exception as error:
            raise FeatureError(f"This model cannot be used: {error}") from error
        self.session.config = config
        self.session.provider = provider
        saved = load_global_config()  # only the user's own settings: project settings must not leak into them
        saved["model"] = copy.deepcopy(config["model"])
        save_global_config(saved)
        state = get_setup_state()
        state.update(installation_initialized=True, setup_completed=True, configured_provider=config["model"].get("provider"),
                     configured_model=config["model"].get("name"))
        save_setup_state(state)

    def models_select(self, params: Dict[str, Any]) -> Dict[str, Any]:
        name = _string(params, "name", limit=200)
        config = copy.deepcopy(self.session.config)
        config["model"] = {**self._model_config(), "name": name}
        self._use(config)
        return {"active": name}

    def models_setup(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Chooses where models come from. A key is stored outside any repository and never sent back."""
        from cli.setup_wizard import _looks_like_api_key
        from core.credentials import set_credential

        source = next((item for item in _SETUP if item[0] == params.get("source")), None)
        if source is None:
            raise FeatureError("Choose where the model comes from.")
        key, _name, provider, secret, url, default, _page = source
        model = _string(params, "model", required=False, limit=200) or default
        if not model:
            raise FeatureError("Enter the model's name.")
        if _looks_like_api_key(model):
            raise FeatureError("That looks like an API key, not a model name. It was not saved.")
        endpoint = _string(params, "endpoint", required=False, limit=500) if key in ("ollama", "custom") else ""
        endpoint = endpoint or url
        if endpoint and not endpoint.startswith(("http://", "https://")):
            raise FeatureError("The server address must start with http:// or https://.")
        backups = params.get("backups", self._model_config().get("fallbacks") or [])
        if not isinstance(backups, list) or not all(isinstance(item, str) and 0 < len(item) <= 200 for item in backups):
            raise FeatureError("backups must be a list of models, such as gemini/gemini-3.5-flash-lite.")
        self.server.refuse_while_busy()
        value = _string(params, "secret", required=False, limit=500)
        if value and secret:
            set_credential(secret, value)
        config = copy.deepcopy(self.session.config)
        config["model"] = {**{k: v for k, v in self._model_config().items() if k not in ("endpoint", "fallbacks")},
                           "provider": provider, "name": model, **({"endpoint": endpoint} if endpoint else {}),
                           **({"fallbacks": backups} if backups else {})}
        self._use(config)
        return self.models_list({})

    def models_test(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """One short real request, so that a wrong key or name is found before a task."""
        self.server.refuse_while_busy()
        try:
            reply = self.session.provider.chat([{"role": "user", "content": "Reply with the word ready."}])
        except Exception as error:
            return {"ok": False, "message": f"{error}"[:600]}
        text = str((reply.get("message") or {}).get("content") or "").strip()
        problem = str(reply.get("error") or "")
        return {"ok": not problem, "message": (problem or text or "The model answered without text.")[:600]}

    def failover_test(self, params: Dict[str, Any]) -> Dict[str, Any]:
        provider = self.session.provider
        if not getattr(provider, "providers", None):
            raise FeatureError("No backup models are set, so there is nothing to rehearse.")
        return {"message": f"{provider.simulate_outage()} will fail its next request. Send a message to see the switch."}

    # -- conversation --------------------------------------------------------------------
    def set_mode(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """ask: every edit and command; edits: file edits run without asking; plan: nothing changes."""
        mode = params.get("mode")
        if mode not in MODES:
            raise FeatureError(f"mode must be one of {', '.join(MODES)}.")
        self.session.plan_mode = mode == "plan"
        if mode == "edits":
            self.session.session_rules.add(EDIT_RULE)
        else:
            self.session.session_rules.discard(EDIT_RULE)
        return {"mode": mode}

    def set_attempts(self, params: Dict[str, Any]) -> Dict[str, Any]:
        count = params.get("attempts")
        if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= 5:
            raise FeatureError("attempts must be a whole number from 1 to 5.")
        self.session.attempts = count
        return {"attempts": count}

    def usage(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from core.usage import budget_limit_usd, context_window_for

        used, provider = self.server.usage, self.session.provider
        window = context_window_for(str(getattr(provider, "model_name", "")), provider)
        # Names without "token": the protocol's secret filter blanks fields that contain it
        return {"requests": used.requests, "sent": used.input_tokens, "received": used.output_tokens, "cachedPercent": used.cache_hit_percent,
                "estimated": used.estimated, "costUsd": round(used.cost_usd, 6) if used.cost_known else None, "budgetUsd": budget_limit_usd(),
                "contextWindow": window, "contextPercent": used.context_percent(window), "messages": len(self.session.conversation)}

    def compact(self, params: Dict[str, Any]) -> Dict[str, Any]:
        self.server.refuse_while_busy()
        before = len(self.session.conversation)
        self.session.conversation = self.session.conversation[-COMPACT_KEEP_MESSAGES:]
        return {"removed": before - len(self.session.conversation)}

    def clear(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """A new conversation. Commands allowed for the old one are forgotten; the chosen mode stays."""
        self.server.refuse_while_busy()
        self.session.conversation = []
        self.session.session_rules.intersection_update({EDIT_RULE})
        return {"ok": True}

    def continue_last(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from agent.project_context import load_conversation

        self.server.refuse_while_busy()
        self.session.conversation = load_conversation()
        return {"messages": self.session.conversation}

    def history(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Every saved task of this project, newest first."""
        from agent.durable_tasks import list_journals

        return {"tasks": [{"taskId": item.session_id, "status": item.status, "turn": item.turn, "goal": item.goal, "updatedAt": item.updated_at,
                           "unfinished": item.unfinished} for item in list_journals(self.workspace, unfinished_only=False)[:100]]}

    def open_task(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Takes up the conversation of a saved task: what was asked and what the agent answered last."""
        from agent.durable_tasks import JournalError, load_journal

        self.server.refuse_while_busy()
        try:
            journal = load_journal(_string(params, "taskId", limit=200))
        except JournalError as error:
            raise FeatureError(str(error)) from None
        if journal.workspace != str(self.workspace.resolve()):
            raise FeatureError("This task belongs to another project.")
        answers = [str(item.get("content") or "").strip() for item in journal.messages if item.get("role") == "assistant"]
        answer = next((text for text in reversed(answers) if text), "")
        self.session.conversation = [{"role": "user", "content": journal.goal}, *([{"role": "assistant", "content": answer}] if answer else [])]
        return {"messages": self.session.conversation, "unfinished": journal.unfinished}

    # -- project -------------------------------------------------------------------------
    def _git(self, *arguments: str) -> str:
        try:
            answer = subprocess.run(["git", "-C", str(self.workspace), *arguments], capture_output=True, text=True, encoding="utf-8",
                                    errors="replace", timeout=60, check=False, stdin=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError) as error:
            raise FeatureError(f"Git could not run: {error}") from error
        if answer.returncode != 0:
            raise FeatureError(answer.stderr.strip()[:300] or "Git could not answer.")
        return answer.stdout

    def _new_file_patch(self, path: str) -> str:
        file = self.workspace / path
        try:
            if file.is_symlink() or file.stat().st_size > MAX_NEW_FILE_BYTES:
                return ""
            lines = file.read_text(encoding="utf-8").splitlines()
        except (OSError, UnicodeDecodeError):
            return ""
        return f"--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{len(lines)} @@\n" + "\n".join("+" + line for line in lines)

    def git_changes(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Uncommitted changes, one patch per file. New files are shown whole; git itself is not changed."""
        files = []
        counts = {}
        for row in self._git("diff", "HEAD", "--numstat", "--no-renames", "-z", "--relative").split("\0"):
            if row.count("\t") == 2:
                added, removed, path = row.split("\t")
                counts[path] = (int(added) if added.isdigit() else 0, int(removed) if removed.isdigit() else 0)
        for path, (added, removed) in list(counts.items())[:MAX_DIFF_FILES]:
            patch = self._git("diff", "HEAD", "--no-renames", "--no-color", "--relative", "--", path)
            files.append({"path": path, "added": added, "removed": removed, "new": False, "patch": patch[:MAX_PATCH_CHARACTERS]})
        untracked = [path for path in self._git("ls-files", "--others", "--exclude-standard", "-z").split("\0") if path]
        for path in untracked[:MAX_DIFF_FILES - len(files)]:
            patch = self._new_file_patch(path)
            files.append({"path": path, "added": patch.count("\n+") - 1 if patch else 0, "removed": 0, "new": True, "patch": patch[:MAX_PATCH_CHARACTERS]})
        return {"files": files, "more": max(0, len(counts) + len(untracked) - len(files))}

    def git_log(self, params: Dict[str, Any]) -> Dict[str, Any]:
        rows = self._git("log", "-40", "--format=%h%x1f%an%x1f%ar%x1f%s").splitlines()
        return {"commits": [dict(zip(("id", "author", "when", "subject"), row.split("\x1f"))) for row in rows]}

    def files_find(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from agent.project_context import complete_file_mention

        return {"files": complete_file_mention(_string(params, "prefix", required=False, limit=300), str(self.workspace), 12)}

    def memory_add(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from agent.project_memory import ProjectMemoryError, add_note

        try:
            return {"message": add_note(_string(params, "text"), source="user")}
        except ProjectMemoryError as error:
            raise FeatureError(str(error)) from None

    @staticmethod
    def _command_text(item: Dict[str, Any]) -> str:
        try:
            return Path(str(item.get("file_path") or "")).read_text(encoding="utf-8", errors="replace")[:20_000]
        except OSError:
            return ""

    def commands_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from core.project import load_custom_commands

        return {"commands": [{"name": name, "description": str(item.get("description") or ""), "source": str(item.get("source") or "project"),
                              "text": self._command_text(item)}
                             for name, item in sorted(load_custom_commands(self.workspace).items())]}

    # -- commits and pull requests -------------------------------------------------------
    def _shipping(self, name: str) -> Callable[[Dict[str, Any]], Any]:
        def handle(params: Dict[str, Any]) -> Any:
            from runtime.ship import Ship, ShipError

            ship = Ship(self.workspace, lambda: self.session.provider, lambda: self.server.checks.proof if self.server.checks else None)
            if name in ("commit", "push", "pullRequest"):
                self.server.refuse_while_busy()
                if self.session.plan_mode:
                    raise FeatureError("Plan only is on, so nothing is committed or sent.")
            try:
                return (ship.pull_request if name == "pullRequest" else getattr(ship, name))(params)
            except ShipError as error:
                raise FeatureError(str(error)) from None
        return handle

    # -- saved chats ---------------------------------------------------------------------
    @property
    def chats(self) -> Any:
        from runtime.chats import ChatStore

        return ChatStore(self.workspace)

    def _chat(self, work: Callable[[Any], Any]) -> Any:
        from runtime.chats import ChatError

        try:
            return work(self.chats)
        except ChatError as error:
            raise FeatureError(str(error)) from None

    def chats_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        query = _string(params, "query", required=False, limit=200)
        return {"chats": self._chat(lambda store: store.list(query))}

    def chats_open(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """The chat's messages; the model's view of the conversation follows it."""
        from runtime.chats import conversation_of

        self.server.refuse_while_busy()
        chat = self._chat(lambda store: store.open(params.get("id")))
        self.session.conversation = conversation_of(chat["messages"])
        return {"id": chat["id"], "title": chat["title"], "messages": chat["messages"]}

    def chats_save(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Saves what the window shows. With `adopt`, the model continues from exactly these messages (edit and retry)."""
        from runtime.chats import conversation_of

        adopt = params.get("adopt") is True
        if adopt:
            self.server.refuse_while_busy()
        chat = self._chat(lambda store: store.save(params.get("id"), params.get("messages")))
        if adopt:
            self.session.conversation = conversation_of(chat["messages"])
        return {"id": chat["id"], "title": chat["title"]}

    def chats_change(self, params: Dict[str, Any]) -> Dict[str, Any]:
        title, pinned = params.get("title"), params.get("pinned")
        if (title is not None and not isinstance(title, str)) or (pinned is not None and not isinstance(pinned, bool)):
            raise FeatureError("title must be text and pinned true or false.")
        chat = self._chat(lambda store: store.change(params.get("id"), title, pinned))
        return {"id": chat["id"], "title": chat["title"], "pinned": bool(chat["pinned"])}

    def chats_delete(self, params: Dict[str, Any]) -> Dict[str, Any]:
        self._chat(lambda store: store.delete(params.get("id")))
        return {"ok": True}

    def stats(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from runtime.stats import MAX_DAYS, summary

        days = params.get("days", 30)
        if isinstance(days, bool) or not isinstance(days, int) or not 1 <= days <= MAX_DAYS:
            raise FeatureError(f"days must be a whole number from 1 to {MAX_DAYS}.")
        return {**summary(days, self.workspace.name if params.get("thisProject") is True else None), "project": self.workspace.name}

    # -- instructions and limits ---------------------------------------------------------
    def instructions_get(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from agent.project_context import INSTRUCTION_FILES
        from core.personal import MAX_CHARACTERS, instructions_path, load_instructions, personal_settings

        file = next((name for name in INSTRUCTION_FILES if (self.workspace / name).is_file() and not (self.workspace / name).is_symlink()), "")
        text = (self.workspace / file).read_text(encoding="utf-8", errors="replace") if file else ""
        return {"own": load_instructions(), "ownPath": str(instructions_path()), "project": text, "projectFile": file or INSTRUCTION_FILES[0],
                "projectExists": bool(file), "limit": MAX_CHARACTERS, **personal_settings(self.session.config)}

    def instructions_save(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from core.personal import PersonalError, save_instructions

        text = params.get("text")
        if not isinstance(text, str) or len(text) > 200_000:
            raise FeatureError("The instructions must be text.")
        if params.get("scope") == "project":
            self.server.refuse_while_busy()
            name = self.instructions_get({})["projectFile"]
            (self.workspace / name).parent.mkdir(parents=True, exist_ok=True)
            (self.workspace / name).write_text(text.rstrip() + "\n", encoding="utf-8")
        elif params.get("scope") == "own":
            try:
                save_instructions(text)
            except PersonalError as error:
                raise FeatureError(str(error)) from None
        else:
            raise FeatureError("scope must be own or project.")
        return self.instructions_get({})

    def _save_setting(self, name: str, value: Any) -> None:
        """Into the user's own configuration, and into this session."""
        from core.config import load_global_config, save_global_config

        self.session.config = {**self.session.config, name: value}
        saved = load_global_config()
        saved[name] = value
        save_global_config(saved)

    def personal_set(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from core.personal import STYLES, personal_settings

        style, language = params.get("style", "default"), _string(params, "language", required=False, limit=40)
        if style not in STYLES:
            raise FeatureError(f"style must be one of {', '.join(STYLES)}.")
        self._save_setting("personal", {"style": style, "language": language})
        return personal_settings(self.session.config)

    # Work is counted in tokens. The protocol's secret filter blanks fields with that word, so it is called "work" here.
    _LIMITS = {"usd": "max_usd", "minutes": "max_minutes", "work": "max_tokens", "turns": "max_turns"}

    def limits_get(self, params: Dict[str, Any]) -> Dict[str, Any]:
        saved = self.session.config.get("task_budget")
        saved = saved if isinstance(saved, dict) else {}
        return {name: saved.get(key) for name, key in self._LIMITS.items()}

    def limits_set(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from agent.task_budget import TaskBudgetError, task_budget_from

        budget = {key: params[name] for name, key in self._LIMITS.items() if params.get(name) is not None}
        try:
            task_budget_from({"task_budget": budget})
        except TaskBudgetError as error:
            raise FeatureError(str(error)) from None
        self._save_setting("task_budget", budget)
        return self.limits_get({})

    # -- permission rules and MCP servers ------------------------------------------------
    def permissions_get(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from security.permission_rules import PermissionConfigError, _read_config, user_permissions_path

        try:
            config = _read_config(user_permissions_path(), repository_root=None)
        except PermissionConfigError as error:
            return {"mode": "default", "rules": [], "problem": str(error)}
        return {"mode": config.mode, "rules": [dict(rule) for rule in config.rules], "problem": ""}

    def permissions_save(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Checked by the same reader that enforces the rules, before it replaces the user's file."""
        import json

        from security.permission_rules import PermissionConfigError, _read_config, user_permissions_path

        rules = params.get("rules")
        if not isinstance(rules, list):
            raise FeatureError("rules must be a list.")
        plain = [{key: value for key, value in rule.items() if value not in ("", None)} if isinstance(rule, dict) else rule for rule in rules]
        path = user_permissions_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        draft = path.with_name("permissions.new.json")
        try:
            draft.write_text(json.dumps({"version": 1, "mode": params.get("mode", "default"), "rules": plain}, indent=2), encoding="utf-8")
            _read_config(draft, repository_root=None)
            draft.replace(path)
        except PermissionConfigError as error:
            raise FeatureError(str(error).replace(str(draft), "The rules file")) from None
        finally:
            draft.unlink(missing_ok=True)
        return self.permissions_get({})

    def _mcp_file(self) -> Dict[str, Any]:
        import json

        from tools.mcp_client import mcp_config_path

        try:
            data = json.loads(mcp_config_path().read_text(encoding="utf-8"))
        except FileNotFoundError:
            data = {}
        except (OSError, ValueError) as error:
            raise FeatureError(f"The MCP settings file cannot be read: {error}") from None
        if not isinstance(data, dict) or not isinstance(data.setdefault("mcpServers", {}), dict):
            raise FeatureError("The MCP settings file does not have the expected form.")
        return data

    def mcp_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """The configured servers. Environment values and headers may be secret, so only their names are given."""
        from tools.mcp_client import _safe_name_part, get_mcp_manager

        manager, servers = get_mcp_manager(), []
        for name, spec in self._mcp_file()["mcpServers"].items():
            spec, known = spec if isinstance(spec, dict) else {}, _safe_name_part(str(name))
            servers.append({"name": name, "address": str(spec.get("url") or " ".join([str(spec.get("command") or ""), *map(str, spec.get("args") or [])])),
                            "variables": sorted(map(str, {**(spec.get("env") or {}), **(spec.get("headers") or {})})),
                            "connected": known in manager.connections, "problem": manager.errors.get(known, ""),
                            "tools": [str(tool["name"]) for tool in manager.allowed_tools(known)] if known in manager.connections else []})
        return {"servers": servers}

    def mcp_save(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Adds or replaces one server, or removes it. It connects when the project is opened next."""
        import json
        import re
        import shlex

        from tools.mcp_client import McpError, mcp_config_path, validate_server_url

        name, address = _string(params, "name", limit=40), _string(params, "address", required=False, limit=2000)
        if not re.fullmatch(r"[A-Za-z0-9][\w.-]*", name):
            raise FeatureError("The name can have letters, digits, dots, dashes and underscores.")
        variables = params.get("variables") or {}
        if not isinstance(variables, dict) or not all(isinstance(key, str) and key and isinstance(value, str) for key, value in variables.items()):
            raise FeatureError("variables must be names with text values.")
        data = self._mcp_file()
        if params.get("remove") is True:
            data["mcpServers"].pop(name, None)
        elif address.startswith(("http://", "https://")):
            try:
                url = validate_server_url(address)
            except McpError as error:
                raise FeatureError(str(error)) from None
            data["mcpServers"][name] = {"url": url, **({"headers": variables} if variables else {})}
        elif address:
            try:
                words = [word.strip("\"") for word in shlex.split(address, posix=False)]
            except ValueError as error:
                raise FeatureError(f"The command cannot be read: {error}") from None
            data["mcpServers"][name] = {"command": words[0], "args": words[1:], **({"env": variables} if variables else {})}
        else:
            raise FeatureError("Enter the command that starts the server, or its address.")
        mcp_config_path().parent.mkdir(parents=True, exist_ok=True)
        mcp_config_path().write_text(json.dumps(data, indent=2), encoding="utf-8")
        return self.mcp_list({})

    def commands_save(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """A saved prompt of the user, for all projects. Empty text removes it."""
        from core.project import _COMMAND_NAME, _user_commands_directory

        name, text = _string(params, "name", limit=60).lower().lstrip("/"), params.get("text")
        if not _COMMAND_NAME.match(name) or not isinstance(text, str) or len(text) > 20_000:
            raise FeatureError("The name can have letters, digits, dashes and underscores.")
        path = _user_commands_directory() / f"{name}.md"
        if text.strip():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text.strip() + "\n", encoding="utf-8")
        else:
            path.unlink(missing_ok=True)
        return self.commands_list({})

    # -- checkpoints ---------------------------------------------------------------------
    def checkpoint_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from agent.workspace_checkpoints import CheckpointError, list_workspace_checkpoints

        try:
            found = list_workspace_checkpoints(self.workspace, _string(params, "taskId", limit=200))
        except CheckpointError as error:
            raise FeatureError(str(error)) from None
        return {"turns": [item["turn"] for item in found]}

    def checkpoint_restore(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from agent.workspace_checkpoints import CheckpointError, restore_workspace_checkpoint

        self.server.refuse_while_busy()
        turn = params.get("turn")
        if isinstance(turn, bool) or not isinstance(turn, int):
            raise FeatureError("turn must be a number from checkpoint/listTask.")
        try:
            return {"message": restore_workspace_checkpoint(self.workspace, _string(params, "taskId", limit=200), turn)["message"]}
        except CheckpointError as error:
            raise FeatureError(str(error)) from None

    # -- the agent itself ----------------------------------------------------------------
    def tools_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from security.approvals import ApprovalGate

        gate = ApprovalGate()  # the same rule that decides when a tool is really used
        tools = []
        for tool in self.session.registry.list_tools():
            definition = self.session.registry.definitions.get(tool.name) or tool.definition
            category = getattr(definition, "category", "")
            tools.append({"name": tool.name, "description": str(getattr(tool, "description", "")).strip().split("\n")[0][:240],
                          "category": str(getattr(category, "value", category) or "other"), "asks": gate.requires_approval(tool.name, {})[0]})
        return {"tools": sorted(tools, key=lambda item: item["name"])}

    def _settings_files(self) -> List[Dict[str, Any]]:
        from agent.hooks import hooks_config_path
        from core.config import get_global_config_file
        from security.permission_rules import user_permissions_path
        from tools.mcp_client import mcp_config_path

        files = (
            ("mcp", "MCP servers", mcp_config_path(), '{\n  "mcpServers": {}\n}\n'),
            ("hooks", "Hooks", hooks_config_path(), '{\n  "hooks": []\n}\n'),
            ("permissions", "Permission rules", user_permissions_path(), '{\n  "version": 1,\n  "mode": "default",\n  "rules": []\n}\n'),
            ("project", "Project settings", self.workspace / ".buzzard" / "project.json", "{}\n"),
            ("config", "Buzzard's configuration", get_global_config_file(), "{}\n"),
        )
        return [{"id": key, "name": name, "path": str(path), "exists": path.is_file(), "template": template} for key, name, path, template in files]

    def status(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from agent.hooks import HookConfigError, load_hooks
        from sandbox.container import is_docker_active
        from security.kill_switch import KillSwitch
        from tools.mcp_client import get_mcp_manager

        manager, switch = get_mcp_manager(), KillSwitch.get_instance()
        servers = [{"name": name, "connected": True, "detail": ", ".join(str(tool["name"]) for tool in manager.allowed_tools(name)) or "no tools"}
                   for name in manager.connections]
        servers += [{"name": name, "connected": False, "detail": str(error)} for name, error in manager.errors.items()]
        try:
            hooks, hook_problem = len(load_hooks()), ""
        except HookConfigError as error:
            hooks, hook_problem = 0, str(error)
        security = self.session.config.get("security") or {}
        return {
            "docker": bool(is_docker_active()), "mcp": servers, "hooks": hooks, "hookProblem": hook_problem,
            "allowed": sorted(self.session.session_rules), "scope": list(security.get("scope") or []),
            "killSwitch": switch.is_triggered(), "files": self._settings_files(),
            "mode": "plan" if self.session.plan_mode else "edits" if EDIT_RULE in self.session.session_rules else "ask",
            "attempts": self.session.attempts,
        }

    def doctor(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from system.doctor import EnvironmentDoctor

        verdict, results = EnvironmentDoctor(self.session.config).run_all()
        return {"verdict": verdict, "checks": [{"name": item.name, "status": item.status, "message": item.message, "fix": item.remediation or "",
                                                "category": item.category, "required": item.is_required} for item in results]}

    def scope_set(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """The hosts that security tools may touch."""
        from core.config import load_global_config, save_global_config

        hosts = params.get("hosts")
        if not isinstance(hosts, list) or not all(isinstance(host, str) and 0 < len(host.strip()) <= 253 and " " not in host.strip() for host in hosts):
            raise FeatureError("hosts must be a list of host names or addresses.")
        self.server.refuse_while_busy()
        hosts = list(dict.fromkeys(host.strip() for host in hosts))
        self.session.config = {**self.session.config, "security": {**(self.session.config.get("security") or {}), "scope": hosts}}
        saved = load_global_config()
        saved["security"] = {**(saved.get("security") or {}), "scope": hosts}
        save_global_config(saved)
        return {"scope": hosts}

    def kill_switch(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Armed, it blocks every tool and command until the user releases it."""
        from security.kill_switch import KillSwitch

        armed = params.get("armed")
        if not isinstance(armed, bool):
            raise FeatureError("armed must be true or false.")
        switch = KillSwitch.get_instance()
        if armed:
            switch.trigger("The user pressed the emergency stop")
            self.session.cancel()
        elif switch.is_triggered():
            KillSwitch.reset()
        return {"killSwitch": KillSwitch.get_instance().is_triggered()}

    def security_readiness(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Which external security tools the offensive arsenal can reach, on the host or via the Docker sandbox."""
        from system.tool_readiness import check_readiness

        return check_readiness(sandbox=_sandbox_state())

    def ollama_status(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Whether local Ollama is reachable, which models are installed, and which can call tools."""
        from model.ollama_setup import ollama_status

        return ollama_status()

    def surface_import(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Import an attack surface (endpoints + hosts) from a HAR, Postman, or OpenAPI/Swagger file."""
        from intelligence.surface_import import import_attack_surface

        path = _string(params, "path", required=False, limit=4000)
        content = params.get("content")
        if content is not None and (not isinstance(content, str) or len(content) > 8_000_000):
            raise FeatureError("content must be text of at most 8,000,000 characters.")
        return import_attack_surface(path=path, content=content or "")

    def findings_classify(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Add a CVSS v3.1 score, OWASP 2021 category and CWE to each finding (title/description/severity)."""
        from intelligence.finding_classify import classify_finding

        findings = params.get("findings")
        if not isinstance(findings, list) or len(findings) > 500:
            raise FeatureError("findings must be a list of at most 500 items.")
        classified = []
        for finding in findings:
            if not isinstance(finding, dict):
                continue
            result = classify_finding(str(finding.get("title", "")), str(finding.get("description", "")), finding.get("severity"))
            classified.append({"id": finding.get("id"), "title": finding.get("title", ""), **result})
        return {"findings": classified}

    def findings_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Verified findings from stored sessions, each with a CVSS v3.1 score and OWASP/CWE class, worst first."""
        from intelligence.finding_classify import classify_finding

        storage = getattr(self.session, "storage", None)
        rows: List[Dict[str, Any]] = []
        if storage is not None and hasattr(storage, "list_sessions") and hasattr(storage, "get_findings"):
            try:
                sessions = storage.list_sessions() or []
            except Exception:
                sessions = []
            for entry in sessions[:50]:
                session_id = entry.get("id") if isinstance(entry, dict) else None
                target = entry.get("target", "") if isinstance(entry, dict) else ""
                if not session_id:
                    continue
                try:
                    findings = storage.get_findings(session_id) or []
                except Exception:
                    continue
                for finding in findings:
                    title = getattr(finding, "title", "") or ""
                    severity = getattr(getattr(finding, "severity", None), "value", "") or ""
                    classification = classify_finding(title, getattr(finding, "description", "") or "", severity)
                    rows.append({
                        "id": getattr(finding, "id", ""),
                        "title": title,
                        "severity": severity,
                        "asset": getattr(finding, "affected_asset", "") or "",
                        "impact": getattr(finding, "impact", "") or "",
                        "remediation": getattr(finding, "remediation", "") or "",
                        "evidenceCount": len(getattr(finding, "evidence", []) or []),
                        "session": session_id,
                        "target": target,
                        "cvss": classification["cvss"],
                        "owasp": classification["owasp"],
                        "cwe": classification["cwe"],
                    })
                if len(rows) >= 200:
                    break
        rows.sort(key=lambda row: row["cvss"].get("score", 0), reverse=True)
        return {"findings": rows[:200]}

    def http_replay(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Replay one HTTP request against an in-scope target and return the response (a repeater)."""
        from urllib.parse import urlparse

        from security.kill_switch import KillSwitch
        from security.scope import is_in_scope
        from tools.http_replay import parse_raw_request, replay_request

        if KillSwitch.get_instance().is_triggered():
            raise FeatureError("The emergency stop is on. Release it before sending requests.")

        raw = params.get("raw")
        if isinstance(raw, str) and raw.strip():
            scheme = _string(params, "scheme", required=False, limit=5) or "https"
            try:
                parsed = parse_raw_request(raw, default_scheme=scheme)
            except ValueError as error:
                raise FeatureError(str(error))
            method, url, headers, body = parsed["method"], parsed["url"], parsed["headers"], parsed["body"]
        else:
            method = _string(params, "method", required=False, limit=12) or "GET"
            url = _string(params, "url", limit=4000)
            headers = params.get("headers") or {}
            if not isinstance(headers, dict):
                raise FeatureError("headers must be an object of name/value strings.")
            body = params.get("body") if isinstance(params.get("body"), str) else ""

        scope = list((self.session.config.get("security") or {}).get("scope") or ["localhost", "127.0.0.1"])
        if not is_in_scope(url, scope):
            host = urlparse(url).netloc or url
            raise FeatureError(f"{host} is outside the authorized scope ({', '.join(scope)}). "
                               "Add it in Settings → Permissions only if you are allowed to test it.")
        return replay_request(method, url, headers, body)


def _sandbox_state() -> Optional[Dict[str, Any]]:
    """The Docker security-sandbox toolchain state, or None if it could not be probed.

    Returned to the client so the app can show whether the arsenal's tools run in
    the container and, if not, what the next setup step is. Kept defensive and
    time-bounded: a slow or broken Docker install must not hang the request.
    """
    import shutil
    import subprocess

    try:
        from sandbox.container import get_security_sandbox_image, is_docker_active

        docker_cli = shutil.which("docker") is not None
        active = bool(docker_cli and is_docker_active())
        image = get_security_sandbox_image()
        built = False
        if active:
            try:
                result = subprocess.run(["docker", "image", "inspect", image],
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=6)
                built = result.returncode == 0
            except Exception:
                built = False
        return {"dockerCli": docker_cli, "dockerActive": active, "imageBuilt": built, "image": image}
    except Exception:
        return None


def answer_in_chat(session: Any, text: str, on_delta: Optional[Callable[[str], None]], stop: Any,
                   images: Optional[List[str]] = None, used: Optional[Callable[[int, int], None]] = None) -> str:
    """
    A plain question: one streamed answer without tools, as in the terminal app. Raises what the provider
    raises. `used` receives an estimate of the work sent and received.
    """
    from core.personal import personal_prompt
    from core.usage import estimate_tokens

    messages = [{"role": "system", "content": "You are Buzzard Code, a senior software engineering and security agent working in the "
                                              "user's desktop app. Answer concisely and technically."
                                              + personal_prompt(session.config)},
                *session.conversation[-20:], {"role": "user", "content": text, **({"images": images} if images else {})}]
    parts: List[str] = []
    for chunk in session.provider.stream_chat(messages):
        if stop.is_set():
            break
        delta = (chunk.get("message") or {}).get("content") or ""
        if delta:
            parts.append(delta)
            if on_delta is not None:
                on_delta(delta)
    if used is not None:
        used(estimate_tokens(messages), max(1, len("".join(parts)) // 4))
    session.remember_turn(text, "".join(parts))
    return "".join(parts)
