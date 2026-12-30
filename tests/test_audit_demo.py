"""Tests for the `buzzard audit --demo` self-contained security assessment.

Everything the demo claims must be really observed: a live local target, a proven exploit,
a correct CVSS/OWASP/CWE classification, and a behaviourally verified fix.
"""

from verification.audit_demo import XSS_PAYLOAD, run_demo


def test_demo_proves_exploit_and_verifies_fix():
    result = run_demo()
    assert result.exploited is True
    assert result.fix_verified is True


def test_demo_scope_gate_is_enforced():
    result = run_demo()
    # The loopback target is authorized; the out-of-scope host is refused.
    assert result.scope_in_authorized is True
    assert result.scope_out_rejected is True


def test_demo_before_and_after_patch_differ():
    result = run_demo()
    # Before the patch the raw payload is reflected; after, it is HTML-encoded.
    assert XSS_PAYLOAD in result.vulnerable_response_excerpt
    assert XSS_PAYLOAD not in result.patched_response_excerpt
    assert "&lt;script&gt;" in result.patched_response_excerpt


def test_demo_classifies_finding_as_xss():
    result = run_demo()
    findings = result.report_data["findings"]
    assert len(findings) == 1
    f = findings[0]
    assert f["cwe"] == "CWE-79"
    assert f["owasp"].startswith("A03:2021")
    # Reflected XSS with scope-changed vector scores 6.1 (Medium) under CVSS v3.1.
    assert f["cvss"]["score"] == 6.1
    assert f["cvss"]["severity"] == "Medium"


def test_demo_finding_is_evidence_backed_and_confirmed():
    result = run_demo()
    f = result.report_data["findings"][0]
    assert f["verified"] is True
    assert f["verification_status"] == "VERIFIED"
    assert f["evidence_ids"]  # non-empty: the finding is grounded in captured evidence
