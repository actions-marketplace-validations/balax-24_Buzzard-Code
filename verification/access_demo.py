"""`buzzard access --demo`: a real multi-role access-control (IDOR / BOLA) assessment.

No model, API key, Docker or outbound network. A small local API is served on ``127.0.0.1`` with
three endpoints that exercise the matrix precisely:

- ``GET /api/me``         — correctly protected: returns the caller's own profile, 401 for anon.
  (Negative control: the matrix must NOT flag it.)
- ``GET /api/orders/1001`` — IDOR: requires a token but returns order 1001 to *any* user, so two
  different users get an identical body.
- ``GET /admin``          — missing authentication: no token check at all, so anon and users alike
  get the same admin page.

The matrix is replayed under four roles (``admin``, ``userA``, ``userB``, ``anon``) through the real
:func:`check_access_matrix`, and must flag exactly the IDOR and the missing-auth endpoints while
leaving the protected one alone — proving both detection and precision.
"""

from __future__ import annotations

import json
import threading
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Dict, List
from urllib.parse import urlsplit

from intelligence.access_matrix import AuthContext, check_access_matrix

# token -> username. anon sends no Authorization header.
_TOKENS = {"admin-tok": "admin", "alice-tok": "alice", "bob-tok": "bob"}


def _make_handler():
    class _Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args: Any) -> None:
            return

        def _user(self):
            auth = self.headers.get("Authorization", "")
            token = auth[len("Bearer "):].strip() if auth.startswith("Bearer ") else ""
            return _TOKENS.get(token)

        def _send(self, status: int, body: str) -> None:
            data = body.encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:  # noqa: N802 (http.server API)
            path = urlsplit(self.path).path
            user = self._user()
            if path == "/api/me":
                # Correctly protected: owner-scoped data, denied to anon.
                if not user:
                    self._send(401, json.dumps({"error": "authentication required"}))
                else:
                    self._send(200, json.dumps({"user": user, "email": f"{user}@demo.local"}))
            elif path == "/api/orders/1001":
                # IDOR: authenticated, but returns order 1001 to ANY user (no ownership check).
                if not user:
                    self._send(401, json.dumps({"error": "authentication required"}))
                else:
                    self._send(200, json.dumps({"order": 1001, "owner": "alice", "total": "42.00"}))
            elif path == "/admin":
                # Missing authentication: no token check at all.
                self._send(200, json.dumps({"panel": "admin", "users": 3, "revenue": "9000.00"}))
            else:
                self._send(404, json.dumps({"error": "not found"}))

    return _Handler


@dataclass
class AccessDemoResult:
    target: str
    base_url: str
    scope: List[str]
    grid: List[Dict[str, Any]]
    report_data: Dict[str, Any]
    flagged_assets: List[str]
    idor_detected: bool
    missing_auth_detected: bool
    protected_endpoint_not_flagged: bool
    steps: List[str] = field(default_factory=list)


def run_demo(progress: Callable[[str], None] = lambda message: None) -> AccessDemoResult:
    """Serve the local multi-role API, run the access matrix, and build the report."""
    server = ThreadingHTTPServer(("127.0.0.1", 0), _make_handler())
    host, port = server.server_address[0], server.server_address[1]
    base_url = f"http://{host}:{port}"
    target = f"{host}:{port}"
    scope = [host]
    steps: List[str] = []

    thread = threading.Thread(target=server.serve_forever, name="buzzard-access-demo", daemon=True)
    thread.start()
    try:
        contexts = [
            AuthContext("admin", {"Authorization": "Bearer admin-tok"}),
            AuthContext("userA", {"Authorization": "Bearer alice-tok"}),
            AuthContext("userB", {"Authorization": "Bearer bob-tok"}),
            AuthContext("anon", {}),
        ]
        endpoints = [
            {"method": "GET", "url": f"{base_url}/api/me"},
            {"method": "GET", "url": f"{base_url}/api/orders/1001"},
            {"method": "GET", "url": f"{base_url}/admin"},
        ]
        progress(f"replaying {len(endpoints)} endpoints under {len(contexts)} roles (scope={scope})...")
        matrix = check_access_matrix(endpoints, contexts, scope=scope, progress=progress)

        flagged = [f["affected_asset"] for f in matrix.findings]
        idor = any("IDOR" in f["title"] for f in matrix.findings)
        missing_auth = any("without authentication" in f["title"] for f in matrix.findings)
        protected_ok = not any(f["affected_asset"].endswith("/api/me") for f in matrix.findings)
        steps.append(f"matrix: {len(matrix.findings)} finding(s); /api/me correctly not flagged={protected_ok}")

        from reports.report_generator import ReportGenerator

        report_data = ReportGenerator().generate_report_data(
            session_id="access-demo",
            target=target,
            scope=scope,
            goal="Multi-role access-control assessment (IDOR / BOLA)",
            findings=matrix.findings,
            evidence_list=matrix.evidence,
            observations=steps,
        )
        progress(f"findings classified: {len(report_data.get('findings', []))} confirmed")

        return AccessDemoResult(
            target=target,
            base_url=base_url,
            scope=scope,
            grid=matrix.grid,
            report_data=report_data,
            flagged_assets=flagged,
            idor_detected=idor,
            missing_auth_detected=missing_auth,
            protected_endpoint_not_flagged=protected_ok,
            steps=steps,
        )
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
