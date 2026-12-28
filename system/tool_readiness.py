"""Which external security tools the offensive arsenal can actually reach here.

The arsenal (``tools/arsenal_*``) shells out to standard
command-line security tools and degrades gracefully when one is missing (see
``FallbackRunner.tool_available``, which resolves a tool with ``shutil.which``).
This module reports, per capability, which of those tools are present, so the
agent and the user can see what the machine can do before an assessment — and
what to install to unlock the rest.

The availability check here uses the same resolution the arsenal uses
(``shutil.which`` on the host), so this report matches what the tools will find
at run time. When work runs inside the Docker sandbox instead, the in-container
toolchain applies; that case is surfaced separately by the caller via the
sandbox/Docker status, not guessed at here.
"""
from __future__ import annotations

import shutil
from dataclasses import dataclass
from typing import Callable, Dict, List, Optional, Tuple

Which = Callable[[str], Optional[str]]


@dataclass(frozen=True)
class Tool:
    """One external command the arsenal may invoke."""

    name: str
    purpose: str
    install: str


@dataclass(frozen=True)
class Capability:
    """A group of tools that together enable one kind of security work."""

    key: str
    title: str
    summary: str
    tools: Tuple[Tool, ...]
    lab_only: bool = False


# Kali/apt names are used as the install hint because that is where this
# toolchain lives; the Windows story is a single note at the top of the report
# (WSL + Kali, or the Docker sandbox), not a per-tool Windows package.
CAPABILITIES: Tuple[Capability, ...] = (
    Capability(
        "recon", "Recon & mapping",
        "Find hosts, services, subdomains and the technology a target runs.",
        (
            Tool("nmap", "Port and service scanning", "apt install nmap"),
            Tool("subfinder", "Passive subdomain discovery", "go install github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest"),
            Tool("amass", "Subdomain enumeration", "apt install amass"),
            Tool("whatweb", "Web technology fingerprinting", "apt install whatweb"),
            Tool("whois", "Domain registration lookup", "apt install whois"),
            Tool("dig", "DNS records", "apt install dnsutils"),
        ),
    ),
    Capability(
        "web", "Web content discovery",
        "Brute-force directories, files and endpoints on a web app.",
        (
            Tool("ffuf", "Fast web fuzzing / dir brute force", "apt install ffuf"),
            Tool("gobuster", "Directory and DNS brute force", "apt install gobuster"),
            Tool("dirb", "Directory brute force", "apt install dirb"),
        ),
    ),
    Capability(
        "vuln", "Vulnerability testing",
        "Scan for known issues and probe for injection flaws.",
        (
            Tool("nuclei", "Template-based vulnerability scanning", "apt install nuclei"),
            Tool("sqlmap", "SQL injection detection and exploitation", "apt install sqlmap"),
            Tool("dalfox", "XSS scanning", "go install github.com/hahwul/dalfox/v2@latest"),
        ),
    ),
    Capability(
        "exploit", "Exploitation & CTF",
        "Search for exploits and build proof-of-concept payloads.",
        (
            Tool("searchsploit", "Exploit-DB search", "apt install exploitdb"),
            Tool("msfvenom", "Payload generation (Metasploit)", "apt install metasploit-framework"),
            Tool("checksec", "Binary protections (pwn/CTF)", "apt install checksec"),
        ),
    ),
    Capability(
        "crack", "Credential & hash cracking",
        "Crack password hashes and archives (CTF, or your own data).",
        (
            Tool("john", "Password hash cracking (John the Ripper)", "apt install john"),
            Tool("hashcat", "GPU hash cracking", "apt install hashcat"),
            Tool("hydra", "Online login brute force (lab/CTF only)", "apt install hydra"),
            Tool("hashid", "Hash type identification", "apt install hashid"),
            Tool("fcrackzip", "ZIP password cracking", "apt install fcrackzip"),
        ),
    ),
    Capability(
        "wifi", "Wireless",
        "Wi-Fi auditing. Needs a compatible adapter in monitor mode.",
        (
            Tool("aircrack-ng", "WPA/WEP cracking", "apt install aircrack-ng"),
            Tool("airodump-ng", "Wireless capture", "apt install aircrack-ng"),
            Tool("hcxpcapngtool", "Capture conversion", "apt install hcxtools"),
        ),
    ),
    Capability(
        "stress", "Load (lab only)",
        "Generate load. Only ever against your own lab range, never a third party.",
        (
            Tool("ab", "HTTP load generation (ApacheBench)", "apt install apache2-utils"),
            Tool("hping3", "Packet generation", "apt install hping3"),
        ),
        lab_only=True,
    ),
)

WINDOWS_NOTE = (
    "Most of these tools are Linux/Kali command-line tools. On Windows, install "
    "WSL with a Kali distribution, or run Buzzard's Docker sandbox, so the arsenal "
    "has a toolchain to use."
)

DOCKER_DESKTOP_URL = "https://www.docker.com/products/docker-desktop/"
BUILD_COMMAND = "buzzard toolchain"


def _setup_steps(sandbox: Optional[Dict[str, object]], host_ready: bool) -> List[Dict[str, str]]:
    """The next concrete step(s) to get a working toolchain, given the current state.

    Preferred route is the Docker sandbox (isolated, matches how the arsenal runs);
    installing on the host directly is offered as the alternative.
    """
    if sandbox is None:
        # Docker state unknown: offer both routes.
        return [
            {"title": "Set up the Docker sandbox", "detail": "Install Docker Desktop, then build the toolchain image.", "link": DOCKER_DESKTOP_URL, "command": ""},
            {"title": "Or install the tools on this computer", "detail": WINDOWS_NOTE, "link": "", "command": ""},
        ]
    if sandbox.get("dockerActive") and sandbox.get("imageBuilt"):
        return []  # ready through the sandbox
    steps: List[Dict[str, str]] = []
    if not sandbox.get("dockerCli"):
        steps.append({"title": "Install Docker Desktop", "detail": "The isolated way to run the security toolchain on Windows.", "link": DOCKER_DESKTOP_URL, "command": ""})
    elif not sandbox.get("dockerActive"):
        steps.append({"title": "Start Docker Desktop", "detail": "Docker is installed but not running.", "link": "", "command": ""})
    elif not sandbox.get("imageBuilt"):
        steps.append({"title": "Build the security toolchain", "detail": "Builds the Docker image with the tools the arsenal uses.", "link": "", "command": BUILD_COMMAND})
    if not host_ready:
        steps.append({"title": "Or install the tools on this computer", "detail": WINDOWS_NOTE, "link": "", "command": ""})
    return steps


def _group_report(cap: Capability, which: Which) -> Dict[str, object]:
    tools: List[Dict[str, object]] = []
    present = 0
    for tool in cap.tools:
        ok = which(tool.name.split()[0]) is not None
        present += 1 if ok else 0
        tools.append({"name": tool.name, "purpose": tool.purpose, "install": tool.install, "present": ok})
    return {
        "key": cap.key,
        "title": cap.title,
        "summary": cap.summary,
        "labOnly": cap.lab_only,
        "tools": tools,
        "present": present,
        "total": len(cap.tools),
        "ready": present > 0,
    }


def check_readiness(which: Which = shutil.which, sandbox: Optional[Dict[str, object]] = None) -> Dict[str, object]:
    """Report, per capability, which external security tools are reachable.

    ``which`` is injectable so the behaviour can be tested without depending on
    what happens to be installed; it defaults to the same ``shutil.which`` the
    arsenal resolves tools with. ``sandbox`` is the Docker toolchain state
    (``dockerCli``/``dockerActive``/``imageBuilt``/``image``) or ``None`` when it
    was not probed; when the sandbox image is built and Docker is running, the
    arsenal runs its tools inside the container, so the toolchain is effectively
    ready regardless of what is on the host.
    """
    groups = [_group_report(cap, which) for cap in CAPABILITIES]
    core = [g for g in groups if not g["labOnly"]]
    ready_core = [g for g in core if g["ready"]]
    host_ready = bool(ready_core)
    sandbox_ready = bool(sandbox and sandbox.get("dockerActive") and sandbox.get("imageBuilt"))
    return {
        "groups": groups,
        "readyCoreGroups": len(ready_core),
        "coreGroups": len(core),
        "anyReady": host_ready,
        "sandbox": sandbox,
        "sandboxReady": sandbox_ready,
        "effectiveReady": sandbox_ready or host_ready,
        "setup": _setup_steps(sandbox, host_ready),
        "windowsNote": WINDOWS_NOTE,
    }
