"""
What Buzzard did over time, for a client's statistics page. One line per finished task or check in the user's
Buzzard folder. Lines hold numbers, names of models and projects, and results: never prompts, code or answers.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

logger = logging.getLogger(__name__)

MAX_DAYS = 366
_NUMBERS = ("seconds", "requests", "sent", "received", "cached", "found")
_lock = threading.Lock()


def _file() -> Path:
    return Path(os.environ.get("BUZZARD_HOME") or Path.home() / ".buzzard") / "stats" / "activity.jsonl"


def record(kind: str, project: str, model: str, status: str, verified: Optional[bool] = None, cost: Optional[float] = None, **numbers: float) -> None:
    """Adds one finished piece of work. Failing to write must not fail the work itself."""
    line = {"at": round(time.time(), 1), "kind": kind, "project": project, "model": model, "status": status, "verified": verified,
            "cost": cost, **{name: round(float(numbers.get(name) or 0), 2) for name in _NUMBERS}}
    try:
        with _lock:
            _file().parent.mkdir(parents=True, exist_ok=True)
            with _file().open("a", encoding="utf-8") as file:
                file.write(json.dumps(line) + "\n")
    except OSError as error:
        logger.warning("Statistics could not be saved: %s", error)


def _lines() -> Iterator[Dict[str, Any]]:
    try:
        with _file().open(encoding="utf-8") as file:
            for text in file:
                try:
                    line = json.loads(text)
                    float(line["at"])
                except (ValueError, KeyError, TypeError):
                    continue  # cut off by a crash
                yield line
    except FileNotFoundError:
        return


def _streaks(days: List[date], today: date) -> Dict[str, int]:
    active, longest, run = set(days), 0, 0
    previous = None
    for day in sorted(active):
        run = run + 1 if previous is not None and day - previous == timedelta(days=1) else 1
        longest, previous = max(longest, run), day
    current, day = 0, today if today in active else today - timedelta(days=1)  # today may still be to come
    while day in active:
        current, day = current + 1, day - timedelta(days=1)
    return {"current": current, "longest": longest}


def summary(days: int, project: Optional[str] = None, today: Optional[date] = None) -> Dict[str, Any]:
    """Totals, one entry per day (empty days included), and shares by model and project."""
    today = today or date.today()
    days = min(max(int(days), 1), MAX_DAYS)
    start = today - timedelta(days=days - 1)
    daily = {start + timedelta(days=offset): defaultdict(float) for offset in range(days)}
    total: Dict[str, float] = defaultdict(float)
    models: Dict[str, Dict[str, float]] = defaultdict(lambda: defaultdict(float))
    projects: Dict[str, Dict[str, float]] = defaultdict(lambda: defaultdict(float))
    kinds: Dict[str, int] = defaultdict(int)
    seen: List[date] = []
    cost_known = False
    for line in _lines():
        if project and line.get("project") != project:
            continue
        day = datetime.fromtimestamp(float(line["at"])).date()
        seen.append(day)
        if day not in daily:
            continue
        amount = {name: float(line.get(name) or 0) for name in _NUMBERS}
        work = amount["sent"] + amount["received"]
        cost = line.get("cost")
        cost_known = cost_known or cost is not None
        kinds[str(line.get("kind"))] += 1
        for bucket in (daily[day], total, projects[str(line.get("project") or "")], *([models[str(line["model"])]] if line.get("model") and work else [])):
            bucket["count"] += 1
            bucket["work"] += work
            bucket["cost"] += float(cost or 0)
        for name, value in amount.items():
            total[name] += value
        if line.get("kind") == "task":
            total["tasks"] += 1
            total["completed"] += line.get("status") == "completed"
            if line.get("verified") is not None:
                total["judged"] += 1
                total["verified"] += bool(line["verified"])
    share = lambda table: sorted(({"name": name, "count": int(row["count"]), "work": int(row["work"]), "cost": round(row["cost"], 4)}  # noqa: E731
                                  for name, row in table.items() if name), key=lambda row: (-row["work"], -row["count"]))[:12]
    return {
        "days": [{"date": day.isoformat(), "count": int(row["count"]), "work": int(row["work"]), "cost": round(row["cost"], 4)} for day, row in daily.items()],
        "total": {"count": int(total["count"]), "tasks": int(total["tasks"]), "completed": int(total["completed"]), "judged": int(total["judged"]),
                  "verified": int(total["verified"]), "requests": int(total["requests"]), "sent": int(total["sent"]), "received": int(total["received"]),
                  "cached": int(total["cached"]), "seconds": round(total["seconds"]), "found": int(total["found"]),
                  "cost": round(total["cost"], 4) if cost_known else None},
        "kinds": dict(kinds), "models": share(models), "projects": share(projects), "streak": _streaks(seen, today),
        "activeDays": len({day for day in seen if day >= start}),
    }
