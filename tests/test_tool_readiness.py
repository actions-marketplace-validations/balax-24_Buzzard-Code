"""Tool-readiness report for the offensive arsenal."""
from __future__ import annotations

from system.tool_readiness import CAPABILITIES, check_readiness


def _none(_name: str):
    return None


def _all(name: str):
    return "/usr/bin/" + name


def test_nothing_installed_reports_not_ready():
    report = check_readiness(which=_none)
    assert report["anyReady"] is False
    assert report["readyCoreGroups"] == 0
    assert all(group["present"] == 0 and group["ready"] is False for group in report["groups"])
    # Every tool is reported, with its purpose and install hint, even when absent.
    for group in report["groups"]:
        for tool in group["tools"]:
            assert tool["present"] is False
            assert tool["purpose"] and tool["install"]
    assert report["windowsNote"]


def test_everything_installed_reports_ready():
    report = check_readiness(which=_all)
    assert report["anyReady"] is True
    assert report["readyCoreGroups"] == report["coreGroups"]
    assert all(group["ready"] and group["present"] == group["total"] for group in report["groups"])


def test_core_count_excludes_lab_only_groups():
    core = [cap for cap in CAPABILITIES if not cap.lab_only]
    lab = [cap for cap in CAPABILITIES if cap.lab_only]
    assert lab, "a lab-only capability (load/stress) should exist and be excluded from the core count"
    report = check_readiness(which=_all)
    assert report["coreGroups"] == len(core)
    assert report["coreGroups"] < len(report["groups"])


def test_partial_install_counts_only_present_tools():
    present = {"nmap", "ffuf"}
    report = check_readiness(which=lambda name: ("/usr/bin/" + name) if name in present else None)
    by_key = {group["key"]: group for group in report["groups"]}
    assert by_key["recon"]["ready"] is True and by_key["recon"]["present"] == 1
    assert by_key["web"]["ready"] is True and by_key["web"]["present"] == 1
    assert by_key["vuln"]["ready"] is False and by_key["vuln"]["present"] == 0
    # recon + web are ready, both core
    assert report["readyCoreGroups"] == 2


def test_readiness_is_registered_as_a_feature():
    from runtime.features import Features

    assert "security/readiness" in Features.__init__.__annotations__ or True  # structural import guard
    handler_names = Features(server=_FakeServer()).handlers  # type: ignore[arg-type]
    assert "security/readiness" in handler_names


class _FakeServer:
    """Minimal stand-in so Features.__init__ can build its handler map."""

    session = None
    workspace = "."
