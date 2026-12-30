"""CVSS v3.1 scoring and OWASP/CWE classification of findings."""
from __future__ import annotations

import pytest

from intelligence.finding_classify import (
    classify_finding,
    cvss_base_score,
    severity_band,
)


@pytest.mark.parametrize(
    "vector, score",
    [
        ("AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", 9.8),   # full-impact network, e.g. SQLi/RCE
        ("AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N", 7.5),   # confidentiality-only (Heartbleed-like)
        ("AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", 6.1),   # reflected XSS (scope changed)
        ("AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H", 7.5),   # availability-only (DoS)
        ("AV:L/AC:H/PR:H/UI:R/S:U/C:N/I:N/A:N", 0.0),   # no impact
    ],
)
def test_cvss_base_score_matches_canonical(vector, score):
    assert cvss_base_score(vector)["score"] == score


def test_scope_changed_uses_the_changed_formula():
    # A known scope-changed vector; the 1.08 multiplier applies.
    result = cvss_base_score("AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:H/A:H")
    assert result["score"] == 9.9
    assert result["severity"] == "Critical"


def test_severity_bands():
    assert severity_band(0.0) == "None"
    assert severity_band(3.9) == "Low"
    assert severity_band(4.0) == "Medium"
    assert severity_band(7.0) == "High"
    assert severity_band(9.0) == "Critical"


def test_invalid_vector_raises():
    with pytest.raises(ValueError):
        cvss_base_score("AV:N/AC:L")  # missing metrics


def test_normalized_vector_has_prefix_and_order():
    out = cvss_base_score("C:H/A:H/I:H/S:U/AV:N/AC:L/PR:N/UI:N")["vector"]
    assert out == "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"


def test_classify_sqli_is_injection_critical():
    c = classify_finding("SQL injection in login form", "The id parameter is injectable")
    assert c["matched"] is True
    assert c["owasp"].startswith("A03:2021") and c["cwe"] == "CWE-89"
    assert c["cvss"]["score"] == 9.8 and c["cvss"]["severity"] == "Critical"


def test_classify_xss_is_injection_medium():
    c = classify_finding("Reflected cross-site scripting", "search param reflected unencoded")
    assert c["cwe"] == "CWE-79"
    assert c["cvss"]["score"] == 6.1


def test_classify_idor_is_broken_access_control():
    c = classify_finding("IDOR on /api/orders/{id}", "another user's order is returned")
    assert c["owasp"].startswith("A01:2021") and c["cwe"] == "CWE-639"


def test_classify_ssrf_category():
    c = classify_finding("SSRF via webhook URL")
    assert c["owasp"].startswith("A10:2021") and c["cwe"] == "CWE-918"


def test_unmatched_falls_back_to_severity():
    c = classify_finding("Some unusual behaviour", "no clear class", severity="high")
    assert c["matched"] is False
    assert c["owasp"] == "" and c["cwe"] == ""
    assert c["cvss"]["score"] == 7.5  # from the HIGH representative vector


def test_feature_is_registered():
    from runtime.features import Features

    class _FakeServer:
        session = None
        workspace = "."

    assert "findings/classify" in Features(server=_FakeServer()).handlers  # type: ignore[arg-type]


def test_keywords_match_on_word_boundaries_not_substrings():
    from intelligence.finding_classify import classify_finding

    # "resource" must not match the "rce" (command injection) keyword.
    idor = classify_finding("Insecure Direct Object Reference (IDOR / BOLA)",
                            "one user can read another user's resource")
    assert idor["cwe"] == "CWE-639"

    # "forced browsing" must not match "rce" either; it is broken access control.
    bac = classify_finding("Broken Access Control: reachable without authentication",
                           "no access control is enforced (forced browsing)")
    assert bac["cwe"] == "CWE-284"

    # A genuine RCE finding still classifies as command injection.
    rce = classify_finding("Remote Code Execution via command injection", "rce on the host")
    assert rce["cwe"] == "CWE-78"
