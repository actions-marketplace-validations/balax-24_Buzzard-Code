"""Tests for the multi-role access-control matrix (Broken Access Control / IDOR / BOLA).

Driven through the self-contained demo, which serves a real local API with an IDOR endpoint, a
missing-authentication endpoint, and a correctly protected endpoint, then runs the real matrix.
"""

from verification.access_demo import run_demo


def test_demo_detects_idor_and_missing_auth():
    result = run_demo()
    assert result.idor_detected is True
    assert result.missing_auth_detected is True


def test_demo_does_not_flag_the_protected_endpoint():
    # /api/me returns per-user data and denies anon; it must not be reported.
    result = run_demo()
    assert result.protected_endpoint_not_flagged is True
    assert not any(a.endswith("/api/me") for a in result.flagged_assets)


def test_demo_flags_exactly_the_two_vulnerable_endpoints():
    result = run_demo()
    flagged = {a.rsplit("/", 1)[-1] if "orders" not in a else "orders" for a in result.flagged_assets}
    assert "admin" in flagged
    assert "orders" in flagged
    assert len(result.report_data["findings"]) == 2


def test_demo_findings_are_classified_correctly():
    result = run_demo()
    by_cwe = {f["cwe"]: f for f in result.report_data["findings"]}
    # IDOR -> CWE-639, missing access control -> CWE-284, both OWASP A01.
    assert "CWE-639" in by_cwe
    assert "CWE-284" in by_cwe
    for f in result.report_data["findings"]:
        assert f["owasp"].startswith("A01:2021")
        assert f["verified"] is True


def test_matrix_grid_records_every_role():
    result = run_demo()
    for row in result.grid:
        assert set(row["statuses"].keys()) == {"admin", "userA", "userB", "anon"}
