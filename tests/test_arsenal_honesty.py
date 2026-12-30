"""Honesty tests for arsenal fallback chains.

When a real external binary (aircrack-ng suite, john, hashcat) is not available,
the pure-Python fallback must report failure rather than fabricate success.
This upholds the zero-hallucination contract: the agent never claims an attack
step succeeded when it did not run.
"""

from tools import arsenal


def _invoke_python_fallback(chain, kwargs):
    """The last strategy in each chain is the pure-Python fallback."""
    _name, strategy = chain[-1]
    return strategy(None, kwargs)


def test_wifi_monitor_fallback_reports_failure():
    ok, summary, detail = _invoke_python_fallback(
        arsenal._wifi_monitor_chain(), {"interface": "wlan0"}
    )
    assert ok is False
    assert "airmon-ng" in summary or "airmon-ng" in detail


def test_wifi_capture_fallback_reports_failure():
    ok, summary, detail = _invoke_python_fallback(
        arsenal._wifi_capture_chain(), {"interface": "wlan0"}
    )
    assert ok is False
    assert "airodump-ng" in summary or "airodump-ng" in detail
    # Must not fabricate a completed capture.
    assert "complete" not in summary.lower()


def test_crack_file_fallback_reports_failure():
    ok, summary, detail = _invoke_python_fallback(
        arsenal._crack_file_chain(), {"file": "/tmp/hashes.txt"}
    )
    assert ok is False
    assert "john" in detail.lower() or "hashcat" in detail.lower()
    # Must not fabricate an analysis result.
    assert "analyzed" not in summary.lower()
