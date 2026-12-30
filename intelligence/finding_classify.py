"""Score and classify a security finding: CVSS v3.1 base score, OWASP Top 10 (2021), and CWE.

Buzzard's findings carry a human/agent severity label but no standardized score or framework
mapping, which compliance-oriented reports need. This module adds that:

- ``cvss_base_score`` implements the CVSS v3.1 base-score formula exactly (the specification's
  weights and Roundup), so a vector string yields the same score any CVSS calculator would give.
- ``classify_finding`` infers the vulnerability class from the finding's title and description
  (findings have no explicit type field), picks a representative CVSS vector, OWASP 2021 category
  and CWE for that class, and computes the score. When nothing matches, it still produces a score
  from the finding's own severity so every finding is ranked.

The representative vectors are reasonable defaults for triage, not a substitute for a human CVSS
assessment of the specific instance; the vector is always returned so it can be reviewed.
"""
from __future__ import annotations

import math
import re
from typing import Dict, List, Optional, Tuple

# --- CVSS v3.1 base score -----------------------------------------------------------------------

_AV = {"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.2}
_AC = {"L": 0.77, "H": 0.44}
_UI = {"N": 0.85, "R": 0.62}
_PR_UNCHANGED = {"N": 0.85, "L": 0.62, "H": 0.27}
_PR_CHANGED = {"N": 0.85, "L": 0.68, "H": 0.5}
_CIA = {"H": 0.56, "L": 0.22, "N": 0.0}


def _roundup(value: float) -> float:
    """CVSS v3.1 Roundup: round up to the nearest 0.1, per the specification's integer method."""
    int_input = round(value * 100000)
    if int_input % 10000 == 0:
        return int_input / 100000.0
    return (math.floor(int_input / 10000) + 1) / 10.0


def severity_band(score: float) -> str:
    if score <= 0.0:
        return "None"
    if score < 4.0:
        return "Low"
    if score < 7.0:
        return "Medium"
    if score < 9.0:
        return "High"
    return "Critical"


def parse_vector(vector: str) -> Dict[str, str]:
    """Parse a CVSS vector string into its metric map (ignores an optional ``CVSS:3.x`` prefix)."""
    metrics: Dict[str, str] = {}
    for part in (vector or "").split("/"):
        if ":" not in part:
            continue
        key, _, val = part.partition(":")
        key = key.strip().upper()
        if key.startswith("CVSS"):
            continue
        metrics[key] = val.strip().upper()
    return metrics


def cvss_base_score(vector: str) -> Dict[str, object]:
    """Compute the CVSS v3.1 base score and severity band from a vector string."""
    m = parse_vector(vector)
    try:
        scope_changed = m.get("S", "U") == "C"
        av, ac, ui = _AV[m["AV"]], _AC[m["AC"]], _UI[m["UI"]]
        pr = (_PR_CHANGED if scope_changed else _PR_UNCHANGED)[m["PR"]]
        conf, integ, avail = _CIA[m["C"]], _CIA[m["I"]], _CIA[m["A"]]
    except KeyError as error:
        raise ValueError(f"Incomplete or invalid CVSS vector: missing {error}") from error

    iss = 1 - (1 - conf) * (1 - integ) * (1 - avail)
    if scope_changed:
        impact = 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15
    else:
        impact = 6.42 * iss
    exploitability = 8.22 * av * ac * pr * ui

    if impact <= 0:
        score = 0.0
    elif scope_changed:
        score = _roundup(min(1.08 * (impact + exploitability), 10))
    else:
        score = _roundup(min(impact + exploitability, 10))
    return {"score": score, "severity": severity_band(score), "vector": _normalize_vector(m)}


def _normalize_vector(m: Dict[str, str]) -> str:
    order = ["AV", "AC", "PR", "UI", "S", "C", "I", "A"]
    return "CVSS:3.1/" + "/".join(f"{k}:{m[k]}" for k in order if k in m)


# --- Vulnerability taxonomy ---------------------------------------------------------------------

# Each class: keywords (matched in title+description), OWASP 2021 category, CWE, representative vector.
# Ordered most specific first so e.g. "SQL injection" matches before a bare "injection".
_TAXONOMY: List[Tuple[Tuple[str, ...], str, str, str, str]] = [
    (("sql injection", "sqli", "sql inj"), "A03:2021 – Injection", "CWE-89", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"),
    (("command injection", "os command", "rce", "remote code execution", "code execution"), "A03:2021 – Injection", "CWE-78", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"),
    (("server-side template", "ssti", "template injection"), "A03:2021 – Injection", "CWE-1336", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"),
    (("stored xss", "reflected xss", "cross-site scripting", "xss"), "A03:2021 – Injection", "CWE-79", "AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N"),
    (("ldap injection", "xpath injection", "nosql injection", "injection"), "A03:2021 – Injection", "CWE-74", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:L/A:N"),
    (("ssrf", "server-side request forgery"), "A10:2021 – Server-Side Request Forgery", "CWE-918", "AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:L/A:N"),
    (("idor", "insecure direct object", "broken object level", "bola"), "A01:2021 – Broken Access Control", "CWE-639", "AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N"),
    (("broken access control", "access control", "privilege escalation", "unauthorized access", "forced browsing"), "A01:2021 – Broken Access Control", "CWE-284", "AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N"),
    (("path traversal", "directory traversal", "local file inclusion", "lfi", "arbitrary file read"), "A01:2021 – Broken Access Control", "CWE-22", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N"),
    (("open redirect",), "A01:2021 – Broken Access Control", "CWE-601", "AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N"),
    (("csrf", "cross-site request forgery"), "A01:2021 – Broken Access Control", "CWE-352", "AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:H/A:N"),
    (("authentication bypass", "auth bypass", "broken authentication", "weak password", "default credentials", "brute force", "credential stuffing", "no rate limit"), "A07:2021 – Identification and Authentication Failures", "CWE-287", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N"),
    (("session fixation", "session token", "weak session", "jwt", "insecure session"), "A07:2021 – Identification and Authentication Failures", "CWE-384", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:L/A:N"),
    (("insecure deserialization", "deserialization", "untrusted data"), "A08:2021 – Software and Data Integrity Failures", "CWE-502", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"),
    (("xxe", "xml external entity"), "A05:2021 – Security Misconfiguration", "CWE-611", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N"),
    (("security misconfiguration", "misconfiguration", "directory listing", "default configuration", "verbose error", "debug enabled"), "A05:2021 – Security Misconfiguration", "CWE-16", "AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N"),
    (("sensitive data exposure", "information disclosure", "cleartext", "unencrypted", "weak cipher", "weak tls", "hardcoded secret", "exposed secret", "exposed api key"), "A02:2021 – Cryptographic Failures", "CWE-311", "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N"),
    (("outdated", "vulnerable component", "known vulnerability", "outdated library", "end-of-life", "unpatched"), "A06:2021 – Vulnerable and Outdated Components", "CWE-1104", "AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:L/A:N"),
    (("ssrf log", "insufficient logging", "no logging", "missing monitoring"), "A09:2021 – Security Logging and Monitoring Failures", "CWE-778", "AV:N/AC:H/PR:N/UI:N/S:U/C:N/I:L/A:N"),
    (("business logic", "insecure design", "race condition", "mass assignment"), "A04:2021 – Insecure Design", "CWE-840", "AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:L/A:N"),
]

# Fallback representative vectors by the finding's own severity, when no class matches.
_SEVERITY_VECTOR = {
    "CRITICAL": "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
    "HIGH": "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
    "MEDIUM": "AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:L/A:N",
    "LOW": "AV:N/AC:H/PR:L/UI:R/S:U/C:L/I:N/A:N",
    "INFO": "AV:N/AC:H/PR:H/UI:R/S:U/C:N/I:N/A:N",
}


def classify_finding(title: str, description: str = "", severity: Optional[str] = None) -> Dict[str, object]:
    """Classify a finding into a CVSS score, OWASP 2021 category and CWE.

    Matches the vulnerability class from ``title`` + ``description``. When no class matches, the
    score is derived from ``severity`` (critical/high/medium/low/info) so every finding is ranked.
    """
    text = f"{title or ''} {description or ''}".lower()
    for keywords, owasp, cwe, vector in _TAXONOMY:
        # Match on word boundaries so short keywords like "rce" do not match inside
        # unrelated words such as "resou(rce)" or "fo(rce)d".
        if any(re.search(r"\b" + re.escape(keyword) + r"\b", text) for keyword in keywords):
            return {
                "vulnClass": keywords[0],
                "owasp": owasp,
                "cwe": cwe,
                "cvss": cvss_base_score(vector),
                "matched": True,
            }
    sev = (severity or "MEDIUM").upper()
    vector = _SEVERITY_VECTOR.get(sev, _SEVERITY_VECTOR["MEDIUM"])
    return {
        "vulnClass": "",
        "owasp": "",
        "cwe": "",
        "cvss": cvss_base_score(vector),
        "matched": False,
    }
