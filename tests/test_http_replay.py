"""Scope-gated HTTP replay (repeater): raw-request parsing, send, and the scope gate."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from tools.http_replay import parse_raw_request, replay_request


def test_parse_raw_request_from_host_header():
    raw = "POST /login HTTP/1.1\nHost: shop.local\nContent-Type: application/json\n\n{\"u\":\"a\"}"
    parsed = parse_raw_request(raw, default_scheme="http")
    assert parsed["method"] == "POST"
    assert parsed["url"] == "http://shop.local/login"
    assert parsed["headers"]["Content-Type"] == "application/json"
    assert parsed["body"] == '{"u":"a"}'


def test_parse_raw_request_absolute_url_wins():
    parsed = parse_raw_request("GET https://api.test/x?y=1 HTTP/1.1\nHost: ignored.test\n")
    assert parsed["url"] == "https://api.test/x?y=1"


def test_parse_raw_request_errors():
    with pytest.raises(ValueError):
        parse_raw_request("")
    with pytest.raises(ValueError):
        parse_raw_request("GET")  # no target
    with pytest.raises(ValueError):
        parse_raw_request("GET /x HTTP/1.1\nUser-Agent: z\n")  # no Host, relative path


class _Resp:
    def __init__(self, status=200, body=b"hello"):
        self.status_code = status
        self.reason_phrase = "OK"
        self.headers = {"Content-Type": "text/plain"}
        self.content = body
        self.text = body.decode()


class _Client:
    def __init__(self):
        self.last = None

    def request(self, method, url, headers=None, content=None):
        self.last = {"method": method, "url": url, "headers": headers or {}, "content": content}
        return _Resp()


def test_replay_sends_and_summarizes_and_drops_content_length():
    client = _Client()
    result = replay_request("get", "http://localhost/x", {"Content-Length": "999", "X-Test": "1"}, "body", client=client)
    assert result["status"] == 200 and result["bodyLength"] == 5 and result["bodyPreview"] == "hello"
    assert "Content-Length" not in client.last["headers"]  # recomputed, stale value dropped
    assert client.last["headers"]["X-Test"] == "1"
    assert client.last["content"] == b"body"


def test_replay_rejects_non_http_scheme():
    assert "error" in replay_request("GET", "ftp://x/y")


def test_replay_network_error_is_returned():
    class _Boom:
        def request(self, *a, **k):
            raise ConnectionError("refused")

    assert "error" in replay_request("GET", "http://localhost/", client=_Boom())


# --- the scope gate in the feature ---------------------------------------------------------------

def _features(scope):
    from runtime.features import Features
    from security.kill_switch import KillSwitch

    KillSwitch.reset()
    server = SimpleNamespace(session=SimpleNamespace(config={"security": {"scope": scope}}), workspace=".")
    return Features(server=server)  # type: ignore[arg-type]


def test_out_of_scope_request_is_refused():
    from runtime.features import FeatureError

    feat = _features(["shop.local"])
    with pytest.raises(FeatureError, match="outside the authorized scope"):
        feat.http_replay({"raw": "GET / HTTP/1.1\nHost: evil.example\n", "scheme": "https"})


def test_kill_switch_blocks_replay():
    from runtime.features import FeatureError
    from security.kill_switch import KillSwitch

    feat = _features(["shop.local"])
    KillSwitch.get_instance().trigger("test")
    try:
        with pytest.raises(FeatureError, match="emergency stop"):
            feat.http_replay({"raw": "GET / HTTP/1.1\nHost: shop.local\n"})
    finally:
        KillSwitch.reset()


def test_feature_is_registered():
    assert "http/replay" in _features(["localhost"]).handlers
