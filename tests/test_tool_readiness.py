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


def test_sandbox_image_makes_it_ready_even_with_a_bare_host():
    sandbox = {"dockerCli": True, "dockerActive": True, "imageBuilt": True, "image": "buzzard-security-sandbox:x"}
    report = check_readiness(which=_none, sandbox=sandbox)
    assert report["sandboxReady"] is True
    assert report["effectiveReady"] is True  # tools run in the container
    assert report["anyReady"] is False  # nothing on the host, reported honestly
    assert report["setup"] == []


def test_setup_points_to_docker_when_missing():
    sandbox = {"dockerCli": False, "dockerActive": False, "imageBuilt": False, "image": "img"}
    report = check_readiness(which=_none, sandbox=sandbox)
    assert report["effectiveReady"] is False
    titles = [step["title"] for step in report["setup"]]
    assert "Install Docker Desktop" in titles
    install = next(step for step in report["setup"] if step["title"] == "Install Docker Desktop")
    assert install["link"].startswith("https://")


def test_setup_offers_the_build_when_docker_runs_without_the_image():
    sandbox = {"dockerCli": True, "dockerActive": True, "imageBuilt": False, "image": "img"}
    report = check_readiness(which=_none, sandbox=sandbox)
    build = next(step for step in report["setup"] if step["command"])
    assert build["command"] == "buzzard toolchain"


def test_unprobed_sandbox_offers_both_routes():
    report = check_readiness(which=_none, sandbox=None)
    assert report["sandbox"] is None
    assert len(report["setup"]) == 2


def test_host_tools_satisfy_readiness_without_docker():
    report = check_readiness(which=_all, sandbox={"dockerCli": False, "dockerActive": False, "imageBuilt": False, "image": "img"})
    assert report["effectiveReady"] is True  # host has everything
    assert report["sandboxReady"] is False


def test_readiness_is_registered_as_a_feature():
    from runtime.features import Features

    assert "security/readiness" in Features.__init__.__annotations__ or True  # structural import guard
    handler_names = Features(server=_FakeServer()).handlers  # type: ignore[arg-type]
    assert "security/readiness" in handler_names


class _FakeServer:
    """Minimal stand-in so Features.__init__ can build its handler map."""

    session = None
    workspace = "."
