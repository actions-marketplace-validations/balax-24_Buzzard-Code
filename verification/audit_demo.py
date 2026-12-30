"""`buzzard audit --demo`: a real, zero-key security assessment on a built-in target.

No model, no API key, no Docker and no outbound network are needed. Everything after the
target is spun up is real:

1. A deliberately vulnerable web app (reflected XSS in a search parameter) is served on
   ``127.0.0.1`` on an ephemeral port, in a background thread.
2. The authorized scope is set to ``127.0.0.1`` and the real :func:`is_in_scope` gate is
   exercised — it authorizes the loopback target and refuses an out-of-scope host.
3. The vulnerability is *proven* with a real HTTP request sent through the same
   :func:`replay_request` repeater the product ships, and the unescaped reflection in the
   response is captured as evidence.
4. The finding is scored and classified through the real report pipeline
   (:class:`ReportGenerator` + ``classify_finding``): CVSS v3.1, OWASP 2021 and CWE.
5. The app is *patched* (output is HTML-encoded) and the identical probe is replayed; the
   payload is no longer reflected, so the fix is verified behaviourally — the same input now
   produces different, safe output.

The point is honesty: a visitor can watch (and reproduce) a genuine find -> prove -> classify
-> patch -> verify loop in a few seconds, with nothing fabricated.
"""

from __future__ import annotations

import html
import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Dict, List, Tuple
from urllib.parse import parse_qs, urlsplit

from security.scope import is_in_scope
from tools.http_replay import replay_request

# The payload used to prove reflected XSS. Harmless (it only reflects), but unmistakable in output.
XSS_PAYLOAD = "<script>alert(1)</script>"
OUT_OF_SCOPE_HOST = "evil.example.com"


class _DemoState:
    """Shared, mutable state for the demo server: whether the output-encoding patch is applied."""

    def __init__(self) -> None:
        self.patched = False


def _make_handler(state: _DemoState):
    class _Handler(BaseHTTPRequestHandler):
        # Silence the default stderr request logging so the demo output stays clean.
        def log_message(self, *_args: Any) -> None:  # noqa: D401
            return

        def do_GET(self) -> None:  # noqa: N802 (http.server API)
            parts = urlsplit(self.path)
            if parts.path != "/search":
                self.send_response(404)
                self.end_headers()
                self.wfile.write(b"Not Found")
                return
            query = parse_qs(parts.query)
            term = query.get("q", [""])[0]
            # The vulnerability: term is reflected into HTML. The patch adds output encoding.
            reflected = html.escape(term) if state.patched else term
            body = (
                "<!doctype html><html><body>"
                f"<h1>Results for: {reflected}</h1>"
                "</body></html>"
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    return _Handler


@dataclass
class AuditDemoResult:
    """The outcome of the audit demo; everything here was really observed."""

    target: str
    base_url: str
    scope: List[str]
    exploited: bool
    fix_verified: bool
    exploit_request: str
    vulnerable_response_excerpt: str
    patched_response_excerpt: str
    scope_in_authorized: bool
    scope_out_rejected: bool
    report_data: Dict[str, Any]
    steps: List[str] = field(default_factory=list)


def _excerpt(body: str, needle: str, span: int = 60) -> str:
    """A short slice of ``body`` around ``needle`` (or the head of the body if absent).

    The slice is anchored to a tag boundary so it does not start mid-word.
    """
    index = body.find(needle)
    if index < 0:
        return body[:span].strip()
    start = max(0, index - 25)
    boundary = body.find("<", start, index)
    if boundary != -1:
        start = boundary
    return body[start:index + len(needle) + 20].strip()


def run_demo(progress: Callable[[str], None] = lambda message: None) -> AuditDemoResult:
    """Run the full find -> prove -> classify -> patch -> verify loop against a local target."""
    state = _DemoState()
    server = ThreadingHTTPServer(("127.0.0.1", 0), _make_handler(state))
    host, port = server.server_address[0], server.server_address[1]
    base_url = f"http://{host}:{port}"
    target = f"{host}:{port}"
    scope = [host]  # authorize only the loopback target
    steps: List[str] = []

    thread = threading.Thread(target=server.serve_forever, name="buzzard-audit-demo", daemon=True)
    thread.start()
    try:
        # 1. Scope gate (the real, fail-closed is_in_scope).
        in_authorized = is_in_scope(base_url, scope)
        out_rejected = not is_in_scope(f"http://{OUT_OF_SCOPE_HOST}/", scope)
        progress(f"authorized scope {scope}: target in scope={in_authorized}, {OUT_OF_SCOPE_HOST} rejected={out_rejected}")
        steps.append(f"scope_check: authorized {target}; rejected out-of-scope {OUT_OF_SCOPE_HOST}")

        exploit_url = f"{base_url}/search?q={XSS_PAYLOAD}"
        exploit_request = f"GET /search?q={XSS_PAYLOAD} HTTP/1.1\r\nHost: {target}\r\n"

        # 2. Prove the vulnerability with a real request through the shipped repeater.
        if not is_in_scope(exploit_url, scope):  # defensive: never send out of scope
            raise RuntimeError("demo target unexpectedly out of scope")
        progress("sending reflected-XSS probe through the HTTP repeater...")
        vuln_resp = replay_request("GET", exploit_url, headers={"Host": target})
        vuln_body = vuln_resp.get("bodyPreview", "") if "error" not in vuln_resp else ""
        if "error" in vuln_resp:
            raise RuntimeError(f"demo probe failed: {vuln_resp['error']}")
        exploited = XSS_PAYLOAD in vuln_body
        vuln_excerpt = _excerpt(vuln_body, XSS_PAYLOAD)
        steps.append(f"exploit: payload reflected unescaped (HTTP {vuln_resp.get('status')})")
        progress(f"payload reflected unescaped: exploited={exploited}")

        # 3. Classify + report through the real pipeline (CVSS v3.1 / OWASP / CWE).
        now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
        evidence = [{
            "id": "EVI-001",
            "type": "HTTP_REPLAY",
            "target": f"{base_url}/search",
            "description": f"Request {exploit_request.strip()} -> response reflected the payload verbatim: {vuln_excerpt}",
            "timestamp": now,
        }]
        finding = {
            "id": "FIND-XSS-01",
            "title": "Reflected Cross-Site Scripting (XSS) in search parameter",
            "severity": "MEDIUM",
            "confidence": "CONFIRMED",
            "affected_asset": f"{base_url}/search",
            "description": "The `q` query parameter is reflected into the HTML response without output "
                           "encoding, allowing arbitrary script to run in a victim's browser.",
            "impact": "An attacker who gets a victim to open a crafted link can execute JavaScript in the "
                      "victim's session: steal session tokens, perform actions as the user, or deface the page.",
            "verification": f"Sent `{exploit_request.strip()}`; the response body contained the payload "
                            f"unescaped: {vuln_excerpt}",
            "evidence": ["EVI-001"],
            "remediation": "HTML-encode user-controlled values before reflecting them into markup "
                           "(e.g. html.escape in Python, or a templating engine with auto-escaping).",
        }

        from reports.report_generator import ReportGenerator

        report_data = ReportGenerator().generate_report_data(
            session_id="audit-demo",
            target=target,
            scope=scope,
            goal="Demonstration security assessment (reflected XSS)",
            findings=[finding],
            evidence_list=evidence,
            observations=steps,
        )
        progress("finding classified and report built")

        # 4. Patch the app (enable output encoding) and re-prove behaviourally.
        state.patched = True
        progress("patch applied (output encoding); replaying the identical probe...")
        patched_resp = replay_request("GET", exploit_url, headers={"Host": target})
        patched_body = patched_resp.get("bodyPreview", "") if "error" not in patched_resp else ""
        fix_verified = XSS_PAYLOAD not in patched_body and html.escape(XSS_PAYLOAD) in patched_body
        patched_excerpt = _excerpt(patched_body, html.escape(XSS_PAYLOAD))
        steps.append(f"fix_verified: payload now HTML-encoded (verified={fix_verified})")
        progress(f"same input now produces safe output: fix_verified={fix_verified}")

        return AuditDemoResult(
            target=target,
            base_url=base_url,
            scope=scope,
            exploited=exploited,
            fix_verified=fix_verified,
            exploit_request=exploit_request,
            vulnerable_response_excerpt=vuln_excerpt,
            patched_response_excerpt=patched_excerpt,
            scope_in_authorized=in_authorized,
            scope_out_rejected=out_rejected,
            report_data=report_data,
            steps=steps,
        )
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
