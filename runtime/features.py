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

    def commands_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from core.project import load_custom_commands

        return {"commands": [{"name": name, "description": str(item.get("description") or ""), "source": str(item.get("source") or "project")}
                             for name, item in sorted(load_custom_commands(self.workspace).items())]}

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


def answer_in_chat(session: Any, text: str, on_delta: Optional[Callable[[str], None]], stop: Any) -> str:
    """A plain question: one streamed answer without tools, as in the terminal app. Raises what the provider raises."""
    messages = [{"role": "system", "content": "You are Buzzard Code, a senior software engineering and security agent working in the "
                                              "user's desktop app. Answer concisely and technically."},
                *session.conversation[-20:], {"role": "user", "content": text}]
    parts: List[str] = []
    for chunk in session.provider.stream_chat(messages):
        if stop.is_set():
            break
        delta = (chunk.get("message") or {}).get("content") or ""
        if delta:
            parts.append(delta)
            if on_delta is not None:
                on_delta(delta)
    session.remember_turn(text, "".join(parts))
    return "".join(parts)
