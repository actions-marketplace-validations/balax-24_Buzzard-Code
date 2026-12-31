"""Multi-role access-control matrix: automated Broken Access Control / IDOR / BOLA testing.

Broken Access Control (OWASP A01) is the #1 real-world web/API bug and the hardest for a
single-session scanner to find, because it is only visible when the *same* request is replayed
under *different* authorization contexts. This module does exactly that: given a list of endpoints
and 2+ auth contexts (roles — e.g. ``admin``, ``userA``, ``userB``, ``anon``, each a set of request
headers), it replays every endpoint under every role and diffs the responses to flag two classic,
high-confidence signals:

- **Missing authentication / forced browsing (CWE-284):** an *unauthenticated* role receives the
  same 2xx response as an authenticated role, so the endpoint enforces no access control at all.
- **IDOR / BOLA (CWE-639):** two *distinct* authenticated users receive an *identical* 2xx body for
  the same object-scoped request, so one user can read another user's resource.

The rules are deliberately conservative (they require a successful response under the lower-privilege
context *and* body agreement) so a properly protected endpoint — one that returns 401/403 to the
anonymous role, or user-specific data that differs per user — does not produce a false positive.

Sending is done through the shipped :func:`replay_request` repeater; the caller is responsible for
having placed every target host in the authorized scope. Header *values* (tokens, cookies) are
supplied by the caller and never emitted in findings — only role names and response shapes are.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional

from security.scope import is_in_scope
from tools.http_replay import replay_request

# Header names that indicate an authenticated request. Their *values* are never returned.
_AUTH_HEADERS = {
    "authorization", "cookie", "x-api-key", "api-key",
    "x-auth-token", "x-access-token", "x-session-token",
}


@dataclass
class AuthContext:
    """One authorization context (role) to replay requests under."""

    role: str
    headers: Dict[str, str] = field(default_factory=dict)

    def is_authenticated(self) -> bool:
        return any(name.lower() in _AUTH_HEADERS for name in self.headers)

    def credential_key(self) -> tuple:
        """A hashable identity for the context's credentials, so two roles sharing the same
        token are treated as the same principal (and never flagged against each other)."""
        return tuple(sorted(
            (name.lower(), value) for name, value in self.headers.items()
            if name.lower() in _AUTH_HEADERS
        ))


def _as_context(ctx: Any) -> AuthContext:
    if isinstance(ctx, AuthContext):
        return ctx
    return AuthContext(role=str(ctx.get("role", "role")), headers=dict(ctx.get("headers") or {}))


def _ok(response: Dict[str, Any]) -> bool:
    status = response.get("status")
    return isinstance(status, int) and 200 <= status < 300


def _bodies_identical(a: Dict[str, Any], b: Dict[str, Any]) -> bool:
    ba, bb = a.get("bodyPreview", ""), b.get("bodyPreview", "")
    return bool(ba.strip()) and ba == bb


@dataclass
class AccessMatrixResult:
    """Findings plus the raw role×endpoint status grid (for the evidence table)."""

    findings: List[Dict[str, Any]]
    evidence: List[Dict[str, Any]]
    grid: List[Dict[str, Any]]  # one row per endpoint: {method, url, statuses: {role: status|error}}


def check_access_matrix(
    endpoints: List[Dict[str, Any]],
    contexts: List[Any],
    *,
    scope: Optional[List[str]] = None,
    client: Any = None,
    progress: Callable[[str], None] = lambda message: None,
) -> AccessMatrixResult:
    """Replay every endpoint under every context and flag Broken Access Control / IDOR.

    ``endpoints`` is a list of ``{"method", "url"}`` dicts (the shape ``surface_import`` produces).
    ``contexts`` is a list of :class:`AuthContext` (or ``{"role", "headers"}`` dicts). When ``scope``
    is given, any endpoint whose URL is not in scope is skipped rather than sent.
    """
    ctxs = [_as_context(c) for c in contexts]
    findings: List[Dict[str, Any]] = []
    evidence: List[Dict[str, Any]] = []
    grid: List[Dict[str, Any]] = []
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    for endpoint in endpoints:
        method = str(endpoint.get("method", "GET")).upper()
        url = endpoint.get("url", "")
        if not url:
            continue
        if scope is not None and not is_in_scope(url, scope):
            progress(f"skipping out-of-scope endpoint {url}")
            continue

        responses: Dict[str, Dict[str, Any]] = {}
        statuses: Dict[str, Any] = {}
        for ctx in ctxs:
            resp = replay_request(method, url, headers=ctx.headers or None, client=client)
            responses[ctx.role] = resp
            statuses[ctx.role] = resp.get("status", resp.get("error", "error"))
        grid.append({"method": method, "url": url, "statuses": statuses})
        progress(f"{method} {url}: " + ", ".join(f"{r}={s}" for r, s in statuses.items()))

        anon_ctxs = [c for c in ctxs if not c.is_authenticated()]
        authed_ctxs = [c for c in ctxs if c.is_authenticated()]

        # Rule 1: missing authentication — an unauthenticated role gets the same 2xx as an authed one.
        missing_auth = False
        for anon in anon_ctxs:
            ra = responses[anon.role]
            if not _ok(ra):
                continue
            for authed in authed_ctxs:
                rc = responses[authed.role]
                if _ok(rc) and _bodies_identical(ra, rc):
                    eid = f"EVI-AC-{len(evidence) + 1:03d}"
                    evidence.append({
                        "id": eid, "type": "ACCESS_MATRIX", "target": url, "timestamp": now,
                        "description": (
                            f"{method} {url} returned the same 2xx response to the unauthenticated role "
                            f"'{anon.role}' as to the authenticated role '{authed.role}' "
                            f"(HTTP {ra.get('status')}, {ra.get('bodyLength')} bytes)."
                        ),
                    })
                    findings.append({
                        "id": f"FIND-AC-{len(findings) + 1:02d}",
                        "title": "Broken Access Control: endpoint reachable without authentication",
                        "severity": "HIGH",
                        "confidence": "CONFIRMED",
                        "affected_asset": url,
                        "description": (
                            f"`{method} {url}` returns the same successful response to an unauthenticated "
                            f"client ('{anon.role}') as to an authenticated one ('{authed.role}'), so the "
                            f"endpoint enforces no access control (forced browsing)."
                        ),
                        "impact": "Anyone on the network can reach data or functionality that should "
                                  "require authentication.",
                        "verification": (
                            f"Replayed `{method} {url}` as '{anon.role}' (no credentials) and as "
                            f"'{authed.role}'; both returned HTTP {ra.get('status')} with an identical body."
                        ),
                        "evidence": [eid],
                        "remediation": "Require and verify authentication on this endpoint; deny "
                                       "unauthenticated requests with 401/403.",
                    })
                    missing_auth = True
                    break
            if missing_auth:
                break

        if missing_auth:
            continue  # missing auth is the root cause; don't also report IDOR for this endpoint

        # Rule 2: IDOR / BOLA — two distinct authenticated users get an identical 2xx body.
        for i in range(len(authed_ctxs)):
            found = False
            for j in range(i + 1, len(authed_ctxs)):
                ci, cj = authed_ctxs[i], authed_ctxs[j]
                if ci.credential_key() == cj.credential_key():
                    continue  # same principal
                ri, rj = responses[ci.role], responses[cj.role]
                if _ok(ri) and _ok(rj) and _bodies_identical(ri, rj):
                    eid = f"EVI-AC-{len(evidence) + 1:03d}"
                    evidence.append({
                        "id": eid, "type": "ACCESS_MATRIX", "target": url, "timestamp": now,
                        "description": (
                            f"{method} {url} returned an identical 2xx body to two distinct users "
                            f"('{ci.role}' and '{cj.role}'), indicating the resource is not scoped to its owner."
                        ),
                    })
                    findings.append({
                        "id": f"FIND-AC-{len(findings) + 1:02d}",
                        "title": "Insecure Direct Object Reference (IDOR / BOLA)",
                        "severity": "HIGH",
                        "confidence": "CONFIRMED",
                        "affected_asset": url,
                        "description": (
                            f"`{method} {url}` returns the same object to two different authenticated users "
                            f"('{ci.role}' and '{cj.role}'), so one user can read another user's resource."
                        ),
                        "impact": "An authenticated user can access other users' records by changing the "
                                  "object identifier in the request.",
                        "verification": (
                            f"Replayed `{method} {url}` as '{ci.role}' and as '{cj.role}' (different "
                            f"credentials); both returned HTTP {ri.get('status')} with a byte-identical body."
                        ),
                        "evidence": [eid],
                        "remediation": "Enforce an ownership/authorization check that ties the requested "
                                       "object to the authenticated principal.",
                    })
                    found = True
                    break
            if found:
                break

    return AccessMatrixResult(findings=findings, evidence=evidence, grid=grid)
