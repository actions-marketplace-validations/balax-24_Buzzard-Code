"""
Builds Buzzard's engine for the desktop app: one folder that runs without Python being installed.

A fresh virtual environment holds only what the engine needs, so nothing from the developer's
environment (torch and the like) can slip in. The result goes to apps/buzzard-go/engine, which
electron-builder copies into the installer.

Usage:
    python packaging/build_app_engine.py [output-dir]
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PYTHON = "3.13"
PYINSTALLER = "pyinstaller==6.22.3"
# pytest runs with the user's Python, never inside the engine. Playwright brings its own browser
# driver (over 100 MB); without it the page_* tools report that it is missing.
LEFT_OUT = ("pytest", "playwright")
EXCLUDED = ("torch", "transformers", "peft", "trl", "datasets", "accelerate", "bitsandbytes", "numpy", "pandas", "scipy",
            "matplotlib", "IPython", "tkinter", "training", *LEFT_OUT)
# The public repository keeps the packages at its top level instead of inside security_agent
PACKAGES = ["security_agent"] if (ROOT / "security_agent").is_dir() else sorted(
    folder.name for folder in ROOT.iterdir() if (folder / "__init__.py").is_file() and folder.name not in ("tests", "training"))
DATA = {
    "tui/styles.tcss": "tui",
    "verification/xray_worker.py": "verification",  # copied out and run by the project's Python
}


def run(*command: str) -> None:
    print("+", " ".join(command[:6]), "...", flush=True)
    subprocess.run(command, cwd=ROOT, check=True)


def write_notices(environment: Path, target: Path) -> None:
    """The licence texts of every package inside the engine; their licences ask for it."""
    parts = []
    for folder in sorted(environment.rglob("*.dist-info"), key=lambda path: path.name.lower()):
        texts = [path for path in folder.rglob("*") if path.is_file() and path.name.upper().startswith(("LICEN", "COPYING", "NOTICE"))]
        parts += [f"{'=' * 80}\n{folder.name.removesuffix('.dist-info')}\n{'=' * 80}\n",
                  *(path.read_text(encoding="utf-8", errors="replace") + "\n" for path in sorted(texts))]
    target.write_text("".join(parts), encoding="utf-8")


def build(output: Path) -> Path:
    uv = shutil.which("uv") or str(ROOT / ".venv" / ("Scripts/uv.exe" if os.name == "nt" else "bin/uv"))
    work = ROOT / "build" / "app-engine"
    environment = work / "venv"
    python = str(environment / ("Scripts/python.exe" if os.name == "nt" else "bin/python"))
    requirements = [item for item in tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]["dependencies"]
                    if not item.startswith(LEFT_OUT)]
    run(uv, "venv", "--quiet", "--clear", "--python", PYTHON, str(environment))
    run(uv, "pip", "install", "--quiet", "--python", python, PYINSTALLER, *requirements)
    command = [python, "-m", "PyInstaller", "--noconfirm", "--clean", "--log-level", "WARN", "--onedir", "--console", "--name", "buzzard",
               "--distpath", str(work / "dist"), "--workpath", str(work / "work"), "--specpath", str(work),
               "--paths", str(ROOT), "--collect-all", "textual", "--collect-all", "rich"]
    for name in PACKAGES:
        command += ["--collect-submodules", name]
    for source, target in DATA.items():
        command += ["--add-data", f"{ROOT / source}{os.pathsep}{target}"]
    for name in EXCLUDED:
        command += ["--exclude-module", name]
    run(*command, str(ROOT / "packaging" / "buzzard_entry.py"))
    if output.exists():
        shutil.rmtree(output)
    shutil.copytree(work / "dist" / "buzzard", output)
    write_notices(environment, output / "THIRD_PARTY_LICENSES.txt")
    return output / ("buzzard.exe" if os.name == "nt" else "buzzard")


if __name__ == "__main__":
    program = build(Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "apps" / "buzzard-go" / "engine")
    run(str(program), "--version")
    size = sum(file.stat().st_size for file in program.parent.rglob("*") if file.is_file())
    print(f"Engine: {program} ({size / 1_000_000:.0f} MB)")
