"""
Turns a difference that an X-ray found into a test, once somebody has said which answer is right.

The test is ordinary pytest code in the project, so it keeps guarding the behaviour without Buzzard.
Choosing the old answer usually gives a failing test: the bug is then written down and ready to be fixed.
"""

from __future__ import annotations

import ast
import re
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Dict, List, Tuple

from verification.test_integrity import is_test_path
from verification.xray import Example, Finding, XrayError, _interpreter

FILE_NAME = "test_xray_pins.py"
ANSWERS = ("before", "after")
_HEADER = '"""Behaviour that somebody chose after an X-ray (buzzard xray). Ordinary tests: edit or remove them freely."""\n'


@dataclass
class Pin:
    path: str
    test: str
    passes: bool
    already: bool = False
    output: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def can_pin(example: Example) -> bool:
    return bool(example.code and example.before_code and example.after_code and example.before_code != example.after_code)


def test_source(finding: Finding, example: Example, answer: str) -> Tuple[str, str, str]:
    """(import line, test name, test body) for one example. Raises XrayError when it cannot be written as code."""
    if answer not in ANSWERS:
        raise XrayError("choose the answer before or after the change")
    if not can_pin(example):
        raise XrayError("this difference cannot be written as a simple test, because its input or answer is not a plain value")
    expected = example.before_code if answer == "before" else example.after_code
    kind, _, value = str(expected).partition(" ")
    owner = finding.qualname.split(".")[0]
    words = re.sub(r"[\W_]+", "_", f"{finding.qualname}_{re.sub(r'^[^(]*', '', str(example.code))}").strip("_").lower()
    name = f"test_{words[:70].strip('_')}"
    if kind == "raises":
        body = f"    with pytest.raises({value}):\n        {example.code}\n"
    elif value in ("None", "True", "False"):
        body = f"    assert {example.code} is {value}\n"
    elif re.fullmatch(r"-?\d+\.\d+(e[+-]?\d+)?", value):
        body = f"    assert {example.code} == pytest.approx({value})\n"
    else:
        body = f"    assert {example.code} == {value}\n"
    return f"from {finding.module} import {owner}", name, body


def _pin_file(root: Path) -> Path:
    """Beside the project's own tests: in tests/ when it holds test files, else in the project folder."""
    for folder in ("tests", "test"):
        if (root / folder).is_dir() and any(is_test_path(f"{folder}/{item.name}") and item.suffix == ".py" for item in (root / folder).iterdir()):
            return root / folder / FILE_NAME
    return root / FILE_NAME


def _merge(existing: str, imports: str, name: str, body: str) -> Tuple[str, str, bool]:
    """(new file text, name used, whether the same test was already there)"""
    tree = ast.parse(existing) if existing.strip() else ast.Module(body=[], type_ignores=[])
    functions = {item.name: item for item in tree.body if isinstance(item, ast.FunctionDef)}
    wanted = ast.dump(ast.parse(f"def x():\n{body}").body[0].body[0])
    for found in functions.values():
        if len(found.body) == 1 and ast.dump(found.body[0]) == wanted:
            return existing, found.name, True
    number, unique = 2, name
    while unique in functions:
        unique, number = f"{name}_{number}", number + 1
    text = existing if existing.strip() else f"{_HEADER}"
    lines = {line.strip() for line in text.splitlines()}
    missing = [line for line in (["import pytest", imports] if "pytest." in body else [imports]) if line not in lines]
    if missing:
        last = max((item.end_lineno or 0 for item in ast.parse(text).body if isinstance(item, (ast.Import, ast.ImportFrom))), default=0)
        rows = text.splitlines()
        if not last:  # the first import goes after the module's description
            last = len(rows)
            missing.insert(0, "")
        rows[last:last] = missing
        text = "\n".join(rows) + "\n"
    return f"{text.rstrip()}\n\n\ndef {unique}():\n{body}", unique, False


def write_pin(root: Path, finding: Finding, example: Example, answer: str) -> Pin:
    """Adds the test to the project and runs only that test."""
    imports, name, body = test_source(finding, example, answer)
    file = _pin_file(root)
    existing = file.read_text(encoding="utf-8") if file.is_file() else ""
    try:
        text, name, already = _merge(existing, imports, name, body)
        ast.parse(text)
    except SyntaxError as error:
        raise XrayError(f"{file.name} is not valid Python, so no test was added: {error}") from error
    if not already:
        file.write_text(text, encoding="utf-8")
    relative = file.relative_to(root).as_posix()
    python, _arguments = _interpreter(root, root)
    try:
        ran = subprocess.run([python, "-m", "pytest", "-q", "-p", "no:cacheprovider", f"{relative}::{name}"], cwd=root, capture_output=True,
                             text=True, encoding="utf-8", errors="replace", timeout=50, check=False, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError) as error:
        raise XrayError(f"the test was added to {relative}, but it could not be run: {error}") from error
    if ran.returncode not in (0, 1):  # 1: the test ran and failed, which is an answer; anything else is a broken setup
        raise XrayError(f"the test was added to {relative}, but pytest could not run it: {(ran.stdout + ran.stderr).strip()[-300:]}")
    return Pin(relative, name, ran.returncode == 0, already, ran.stdout.strip()[-1500:])


def pin_all(root: Path, findings: List[Finding], answer: str) -> List[Pin]:
    """One test per difference that can be written as code."""
    return [write_pin(root, finding, example, answer) for finding in findings for example in finding.examples if can_pin(example)]
