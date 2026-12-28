"""A scope-gated HTTP replay tool (a "repeater").

Takes a raw HTTP request — the kind you copy out of browser DevTools or a proxy — or a structured
one, lets it be tampered with, and replays it against a target, returning the full response so the
tester can see exactly how the server reacts. This is the manual counterpart to the arsenal's
automated probes, useful for confirming an injection, an access-control gap, or a logic flaw by hand.

Safety: this module only parses and sends. The *scope check* that decides whether a URL may be hit
is enforced by the caller (the `http/replay` feature) using the assessment scope, so a request can
never be replayed against a host the user has not authorized. Redirects are not followed, so the raw
response is shown and no out-of-scope host is reached by a 3xx.
"""
from __future__ import annotations

import time
from typing import Any, Dict, Optional
from urllib.parse import urlparse

MAX_BODY_PREVIEW = 16000
# Headers the client must recompute itself; a stale value from a copied request breaks the send.
_DROP_ON_SEND = {"content-length", "accept-encoding", "connection"}


def parse_raw_request(raw: str, default_scheme: str = "https") -> Dict[str, Any]:
    """Parse a raw HTTP request (request line + headers + blank line + body) into parts.

    The URL is taken from an absolute request-line target, else built from the ``Host`` header and
    ``default_scheme``. Raises ``ValueError`` with a readable message on malformed input.
    """
    text = (raw or "").replace("\r\n", "\n").replace("\r", "\n")
    head, _, body = text.partition("\n\n")
    lines = [line for line in head.split("\n")]
    if not lines or not lines[0].strip():
        raise ValueError("The request is empty.")
    parts = lines[0].split()
    if len(parts) < 2:
        raise ValueError("The first line must look like: GET /path HTTP/1.1")
    method, target = parts[0].upper(), parts[1]

    headers: Dict[str, str] = {}
    for line in lines[1:]:
        if not line.strip() or ":" not in line:
            continue
        key, _, value = line.partition(":")
        if key.strip():
            headers[key.strip()] = value.strip()

    if target.startswith(("http://", "https://")):
        url = target
    else:
        host = headers.get("Host") or headers.get("host")
        if not host:
            raise ValueError("No Host header and the request target is not an absolute URL, so the host is unknown.")
        scheme = default_scheme if default_scheme in ("http", "https") else "https"
        path = target if target.startswith("/") else "/" + target
        url = f"{scheme}://{host}{path}"
    return {"method": method, "url": url, "headers": headers, "body": body}


def replay_request(method: str, url: str, headers: Optional[Dict[str, str]] = None,
                   body: Any = "", client: Any = None, timeout: float = 20.0) -> Dict[str, Any]:
    """Send one request and return a summary of the response (status, timing, headers, body preview).

    Does not follow redirects and does not raise on HTTP error status; network errors are returned as
    ``{"error": ...}``. ``client`` is injectable for testing. The caller must have already checked
    that ``url`` is in the authorized scope.
    """
    scheme = urlparse(url).scheme
    if scheme not in ("http", "https"):
        return {"error": "Only http:// and https:// URLs can be replayed."}

    send_headers = {k: v for k, v in (headers or {}).items() if k.lower() not in _DROP_ON_SEND}
    content = body.encode("utf-8", "replace") if isinstance(body, str) else (body or b"")

    owns_client = client is None
    if owns_client:
        import httpx

        client = httpx.Client(timeout=timeout, follow_redirects=False)
    try:
        start = time.time()
        response = client.request(method.upper(), url, headers=send_headers or None, content=content)
        elapsed_ms = int((time.time() - start) * 1000)
        text = response.text
        return {
            "status": response.status_code,
            "reason": getattr(response, "reason_phrase", ""),
            "elapsedMs": elapsed_ms,
            "headers": dict(response.headers),
            "bodyLength": len(response.content),
            "bodyPreview": text[:MAX_BODY_PREVIEW],
            "truncated": len(text) > MAX_BODY_PREVIEW,
        }
    except Exception as error:
        return {"error": f"Request failed: {error}"}
    finally:
        if owns_client:
            try:
                client.close()
            except Exception:
                pass
