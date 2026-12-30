"""Tests for ScopeEngine.validate authorization behavior.

The central guarantee is fail-closed: an empty scope must authorize nothing,
consistent with the free is_in_scope() function used by every enforcement path.
"""

from security.scope import ScopeEngine, is_in_scope


def test_empty_scope_rejects_target():
    engine = ScopeEngine([])
    ok, message = engine.validate("example.com")
    assert ok is False
    assert "scope" in message.lower()


def test_none_scope_rejects_target():
    engine = ScopeEngine()  # defaults to []
    ok, _ = engine.validate("10.0.0.5")
    assert ok is False


def test_validate_matches_free_function_on_empty_scope():
    # Both authorization surfaces must agree: empty scope -> not in scope.
    engine = ScopeEngine([])
    assert engine.validate("example.com")[0] is False
    assert is_in_scope("example.com", []) is False


def test_in_scope_target_is_authorized():
    engine = ScopeEngine(["example.com"])
    ok, message = engine.validate("example.com")
    assert ok is True
    assert "within authorized scope" in message


def test_out_of_scope_target_is_rejected():
    engine = ScopeEngine(["example.com"])
    ok, message = engine.validate("evil.test")
    assert ok is False
    assert "outside authorized" in message
