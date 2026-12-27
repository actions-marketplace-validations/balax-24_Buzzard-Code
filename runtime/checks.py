"""
X-rays and trials for the runtime protocol (stdio_server.py), so a desktop app or editor can run them.

A check runs on the runtime's one task thread, like an agent's task, so only one of them runs at a time.
Checks execute the project's code, and a trial also starts other coding agents. The runtime therefore
asks the client first, through the same approval request that edits and commands use.

Cancelling takes effect at the next step of a check; agents that are working are stopped at once.
"""

from __future__ import annotations

import logging
import shutil
import subprocess
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from agent.run_session import DENY, ApprovalRequest

logger = logging.getLogger(__name__)

MAX_TASK_CHARACTERS = 8000
MAX_BRANCHES = 200


class CheckInputError(ValueError):
    """The request is not usable; the message goes back to the client."""


class _Cancelled(Exception):
    """Raised at the next progress step after the client cancelled."""


def _text(params: Dict[str, Any], name: str, limit: int = 300) -> Optional[str]:
    value = params.get(name)
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > limit:
        raise CheckInputError(f"{name} must be a string of at most {limit} characters.")
    return value.strip() or None


def _names(params: Dict[str, Any], name: str) -> List[str]:
    value = params.get(name) or []
    if not isinstance(value, list) or not all(isinstance(item, str) and 0 < len(item) <= 500 for item in value):
        raise CheckInputError(f"{name} must be a list of names.")
    return value


class Checks:
    """The check methods of one runtime. `notify` sends to the client, `ask` waits for its approval."""

    def __init__(self, workspace: Path, notify: Callable[[str, Dict[str, Any]], None],
                 ask: Callable[[ApprovalRequest], str], stop: threading.Event,
                 provider: Callable[[], Any] = lambda: None,
                 finished: Callable[[str, float, str, int], None] = lambda kind, started, status, found: None):
        self.workspace = workspace
        self.notify = notify
        self.ask = ask
        self.stop = stop
        self.provider = provider
        self.finished = finished  # (kind, start time, status, differences found), for the statistics
        self._patches: Dict[str, bytes] = {}  # the cleared solutions of the last trial
        self.proof: Any = None  # what the last check/ship found (ship.Proof)
        self._findings: List[Any] = []  # the last X-ray of this project's current files

    # -- information ---------------------------------------------------------------------
    def _git(self, *arguments: str) -> Optional[str]:
        try:
            answer = subprocess.run(["git", "-C", str(self.workspace), *arguments], capture_output=True, text=True,
                                    encoding="utf-8", errors="replace", timeout=30, check=False, stdin=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError):
            return None
        return answer.stdout if answer.returncode == 0 else None

    def project_info(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """What a client needs to say why a check cannot run here, before anybody starts one."""
        from cli.setup_wizard import is_first_run
        from verification.coding_verifier import detect_project_test_runner, list_changed_files, load_project_settings

        has_git = shutil.which("git") is not None
        has_commit = has_git and self._git("rev-parse", "--verify", "--quiet", "HEAD") is not None
        configured = load_project_settings(self.workspace).get("test_command")
        command = configured if isinstance(configured, str) and configured.strip() else (
            detect_project_test_runner(str(self.workspace)).get("command"))
        return {
            "git": has_git,
            "repository": has_commit,
            "python": shutil.which("python") is not None or shutil.which("python3") is not None,
            "branch": (self._git("rev-parse", "--abbrev-ref", "HEAD") or "").strip() if has_commit else "",
            "branches": (self._git("for-each-ref", "--sort=-committerdate", f"--count={MAX_BRANCHES}",
                                   "--format=%(refname:short)", "refs/heads") or "").split() if has_commit else [],
            "changedFiles": list_changed_files(self.workspace) if has_commit else [],
            "testCommand": command or "",
            "modelConfigured": not is_first_run(),
        }

    def agents_list(self, params: Dict[str, Any]) -> Dict[str, Any]:
        from agent.trial_agents import PRESETS, agent_status

        with ThreadPoolExecutor(max_workers=len(PRESETS)) as pool:
            found = list(pool.map(agent_status, PRESETS))
        return {"agents": [{"name": item.name, "installed": item.program is not None, "signedIn": item.signed_in,
                            "advice": item.advice} for item in found]}

    # -- checks --------------------------------------------------------------------------
    def xray(self, params: Dict[str, Any]) -> Tuple[str, Callable[[], None]]:
        """Returns (run id, work for the task thread). Raises CheckInputError before anything starts."""
        from verification.xray import run_xray
        from verification.xray_demo import run_demo
        from verification.xray_report import save_report

        revisions, only, demo = _text(params, "revisions"), _text(params, "function"), params.get("demo") is True

        def work(progress: Callable[[str], None]) -> Dict[str, Any]:
            change = ""
            self._findings = []
            if demo:
                result, directory, change = run_demo(progress)
            else:
                result, directory = run_xray(self.workspace, revisions, only=only, progress=progress)
                self._findings = result.findings
            return {"result": {**result.to_dict(), "change": change}, "report": str(save_report(result, directory, change))}

        return self._check("xray", work, None if demo else {
            "runs": ["the project's tests, once", "the affected functions, old and new, with many inputs"],
            "note": "Writing files, starting programs and using the network are refused while functions are called with "
                    "made-up inputs. That prevents accidents; it is not a sandbox."})

    def trial(self, params: Dict[str, Any]) -> Tuple[str, Callable[[], None]]:
        """Like xray(). Either agents with a task, or existing branches."""
        from agent.trial_agents import parse_agents, trial_agents
        from verification.trial import DEFAULT_TASK, TrialError, trial_branches
        from verification.trial_demo import run_demo
        from verification.trial_report import save_case

        task, base = _text(params, "task", MAX_TASK_CHARACTERS), _text(params, "base")
        agents, branches, demo = _names(params, "agents"), _names(params, "branches"), params.get("demo") is True
        runs = ["the project's tests, with every solution's code and tests"]
        specs = []
        if not demo:
            if bool(agents) == bool(branches):
                raise CheckInputError("Give either agents or branches.")
            if agents and not task:
                raise CheckInputError("The agents need a task.")
            if branches and len(branches) < 2:
                raise CheckInputError("A trial needs at least two branches.")
            try:
                specs = parse_agents(agents) if agents else []
            except TrialError as error:
                raise CheckInputError(str(error)) from None
            runs = [*(f"{spec.name}: {' '.join(spec.command)}" for spec in specs), *runs]

        def output(name: str, text: str) -> None:
            self.notify("check/agentOutput", {"name": name, "text": text})

        def work(progress: Callable[[str], None]) -> Dict[str, Any]:
            self._patches = {}
            if demo:
                result, directory = run_demo(progress=progress)
            elif specs:
                result, directory = trial_agents(self.workspace, task or "", specs, progress=progress, output=output, stop=self.stop)
            else:
                result, directory = trial_branches(self.workspace, branches, base, task or DEFAULT_TASK, progress=progress)
            if not demo:
                self._patches = {item.name: result.patches[item.name] for item in result.contestants
                                 if item.cleared and result.patches.get(item.name)}
            return {"result": result.to_dict(), "usable": sorted(self._patches), "report": str(save_case(result, directory)),
                    "patches": {name: patch.decode("utf-8", "replace")[:200_000] for name, patch in result.patches.items()}}

        return self._check("trial", work, None if demo else {
            "runs": runs, "note": "Agents and tests run as you, on your computer, without isolation. Each agent works on its own "
                                  "copy; your files stay as they are."})

    def _gate(self, base: str, title: Optional[str], progress: Callable[[str], None]) -> Any:
        """Runs the completion gate in a separate checkout of HEAD."""
        from verification.pr_gate import run_pr_gate
        from verification.reproduce_first import BaseCheckout, check_directory
        from verification.trial_runners import remove_link, share_node_modules

        progress("checking out the committed code")
        bench = check_directory(self.workspace).parent.parent / "gate" / uuid.uuid4().hex[:12]
        shared = None
        try:
            with BaseCheckout(self.workspace, bench / "checkout") as checkout:
                settings = ".buzzard/project.json"
                if (self.workspace / settings).is_file() and not (checkout.path / settings).exists():
                    checkout.copy_in([settings])
                shared = share_node_modules(self.workspace, bench)
                progress("running the tests and the other checks")
                try:
                    return run_pr_gate(checkout.path, base, title)
                finally:
                    if shared is not None:  # first, so that removing the checkout cannot follow it into the project
                        remove_link(shared)
        finally:
            shutil.rmtree(bench, ignore_errors=True)

    def gate(self, params: Dict[str, Any]) -> Tuple[str, Callable[[], None]]:
        """The completion gate on the commits since a branch or commit, in a separate checkout of HEAD."""
        base, title = self._base(params), _text(params, "title", 1000)

        def work(progress: Callable[[str], None]) -> Dict[str, Any]:
            result = self._gate(base, title, progress)
            return {"result": {"passed": result.passed, "message": result.message, "base": result.base, "head": result.head}, "text": result.report}

        return self._check("gate", work, {"runs": ["the project's tests, on the committed code"],
                                          "note": "This happens in a separate copy; your files and branch stay as they are."})

    @staticmethod
    def _base(params: Dict[str, Any]) -> str:
        base = _text(params, "base")
        if not base or base.startswith("-") or ".." in base:
            raise CheckInputError("Choose the branch or commit to compare with.")
        return base

    def ship(self, params: Dict[str, Any]) -> Tuple[str, Callable[[], None]]:
        """The gate and an X-ray of the same commits, kept as the proof for a pull request (ship.py)."""
        from runtime.ship import Proof, proof_text
        from verification.xray import XrayError, run_xray

        base, title = self._base(params), _text(params, "title", 1000)

        def work(progress: Callable[[str], None]) -> Dict[str, Any]:
            self.proof = None
            result = self._gate(base, title, progress)
            xray, note = None, ""
            changed = (self._git("diff", "--name-only", f"{result.base}..{result.head}") or "").splitlines()
            if any(path.endswith(".py") for path in changed):
                progress("comparing the old and the new answers")
                try:
                    xray, _directory = run_xray(self.workspace, f"{result.base}..{result.head}", progress=progress)
                except XrayError as error:
                    note = f"could not run: {error}"[:300]
                if xray is not None and xray.status == "not_checked":
                    xray, note = None, xray.note or "found no function that it could compare."
            self.proof = Proof(result.head, base, result.passed, proof_text(result, base, xray, note))
            return {"result": {"passed": result.passed, "message": result.message, "changedAnswers": len(xray.different) if xray else 0},
                    "text": self.proof.text}

        return self._check("ship", work, {"runs": ["the project's tests, on the committed code", "the changed functions, old and new, with many inputs"],
                                          "note": "This happens in separate copies; your files and branch stay as they are."})

    def team(self, params: Dict[str, Any]) -> Tuple[str, Callable[[], None]]:
        """Subtasks at the same time: given ones, or planned from a goal by the model and then reviewed by it."""
        from agent.parallel import MAX_SUBTASKS, ParallelError, default_worker_command, render, run_parallel
        from agent.team import render as render_team, run_team
        from verification.coding_verifier import CodingVerifier

        goal, tasks = _text(params, "goal", MAX_TASK_CHARACTERS), [task.strip() for task in _names(params, "tasks") if task.strip()]
        commands, review = params.get("allowCommands") is True, params.get("review") is not False
        if bool(goal) == bool(tasks):
            raise CheckInputError("Give either a goal or a list of subtasks.")
        if tasks and not 2 <= len(tasks) <= MAX_SUBTASKS:
            raise CheckInputError(f"Give between 2 and {MAX_SUBTASKS} subtasks.")
        worker = default_worker_command(True, commands)
        whole = goal or "Implement these changes: " + "; ".join(tasks)

        def verify(merged: Path) -> Any:
            return CodingVerifier(workspace=str(merged)).verify_task(whole)

        def work(progress: Callable[[str], None]) -> Dict[str, Any]:
            try:
                if goal:
                    result: Any = run_team(self.workspace, goal, self.provider(), worker, verify, review, progress, self.stop)
                    text = render_team(result)
                else:
                    result = run_parallel(self.workspace, tasks, worker, verify, progress=progress, stop=self.stop)
                    text = render(result)
            except ParallelError as error:
                raise CheckInputError(str(error)) from None
            if self.stop.is_set():
                raise _Cancelled
            return {"result": result.to_dict(), "text": text}

        rights = "edit files and run commands" if commands else "edit files, but not run commands,"
        return self._check("team", work, {
            "runs": [*([f"plan and split up: {goal}"] if goal else tasks), "the project's tests, on the merged changes"],
            "note": f"The agents may {rights} in their own copies of the project without asking. The merged changes reach your files "
                    "only when the completion gate passes" + (" and the review approves them." if goal and review else ".")})

    def _check(self, kind: str, work: Callable[[Callable[[str], None]], Dict[str, Any]],
               approval: Optional[Dict[str, Any]]) -> Tuple[str, Callable[[], None]]:
        run_id = f"{kind}-{uuid.uuid4().hex[:8]}"

        def progress(text: str) -> None:
            if self.stop.is_set():
                raise _Cancelled
            self.notify("check/progress", {"runId": run_id, "text": text})

        def run() -> None:
            from verification.pr_gate import GateError
            from verification.trial import TrialError
            from verification.xray import XrayError

            started = time.monotonic()
            finished: Dict[str, Any] = {"runId": run_id, "kind": kind, "status": "completed"}
            try:
                if approval is not None and self.ask(ApprovalRequest(
                        f"approval-{uuid.uuid4().hex[:10]}", f"check.{kind}", approval, "HIGH", None)) == DENY:
                    raise _Cancelled
                finished.update(work(progress))
            except _Cancelled:
                finished["status"] = "cancelled"
            except (TrialError, XrayError, GateError, CheckInputError) as error:
                finished.update(status="cancelled" if self.stop.is_set() else "failed", error=str(error))
            except Exception as error:  # the client must always hear that the check ended
                logger.exception("%s failed", kind)
                finished.update(status="failed", error=f"{type(error).__name__}: {error}")
            if approval is not None:  # the built-in examples are not the user's work
                findings = (finished.get("result") or {}).get("findings") or []
                self.finished(kind, started, finished["status"], sum(bool(item.get("different")) for item in findings))
            self.notify("check/finished", finished)

        return run_id, run

    def pin(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Writes the chosen answer of one difference from the last X-ray into the project as a test, and runs that test."""
        from verification.xray import XrayError
        from verification.xray_pin import write_pin

        name, path, call, answer = (_text(params, key, 2000) for key in ("function", "path", "call", "answer"))
        found = next(((finding, example) for finding in self._findings if (finding.qualname, finding.path) == (name, path)
                      for example in finding.examples if example.call == call), None)
        if found is None:
            raise CheckInputError("The last X-ray has no such difference. X-ray the change again.")
        try:
            return write_pin(self._git_root(), *found, answer or "").to_dict()
        except XrayError as error:
            raise CheckInputError(str(error)) from None

    def _git_root(self) -> Path:
        """X-rays look at the whole repository, so their paths start there."""
        return Path((self._git("rev-parse", "--show-toplevel") or str(self.workspace)).strip())

    def use_solution(self, params: Dict[str, Any]) -> Dict[str, Any]:
        """Applies one cleared solution of the last trial to the project; nothing changes when it does not fit."""
        from verification.trial import TrialError, apply_patch

        name = _text(params, "name")
        if name not in self._patches:
            raise CheckInputError("The last trial has no cleared solution with that name.")
        try:
            apply_patch(self.workspace, self._patches[name])
        except TrialError as error:
            raise CheckInputError(str(error)) from None
        self._patches = {}  # the project is different now, so the other solutions no longer fit
        return {"applied": name}
