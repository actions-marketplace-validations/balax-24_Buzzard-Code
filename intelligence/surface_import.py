"""Import a web/API attack surface from a HAR capture, Postman collection, or OpenAPI/Swagger spec.

Turns a file the user already has — a browser DevTools "Save all as HAR", a Postman export, or an
OpenAPI/Swagger document — into a normalized list of endpoints (method, URL, host, path, and the
*names* of query/header/body parameters) plus the set of hosts involved, so an assessment can be
pointed at the real surface instead of blindly crawling. This directly answers "test this web app":
hand it the app's own traffic or API spec and it knows exactly what to probe.

Values are never returned — only parameter and header *names*. A HAR or Postman export routinely
contains session cookies, tokens and personal data in header and parameter values; returning only
names gives the agent what it needs to fuzz each input without carrying those secrets around.
"""
from __future__ import annotations

import json
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

MAX_ENDPOINTS = 500
MAX_BYTES = 20 * 1024 * 1024

# Headers whose presence is worth noting (auth-bearing) but whose values must never be returned.
SENSITIVE_HEADERS = {
    "authorization", "proxy-authorization", "cookie", "set-cookie", "x-api-key", "api-key",
    "x-auth-token", "x-access-token", "x-csrf-token", "x-xsrf-token", "authentication",
}
_HTTP_METHODS = {"get", "post", "put", "delete", "patch", "head", "options"}


class SurfaceError(ValueError):
    """The content is not a recognised HAR, Postman collection, or OpenAPI/Swagger document."""


def _host(url: str) -> str:
    try:
        netloc = urlparse(url).netloc
        return netloc.split("@")[-1]  # drop any user:pass@ prefix
    except Exception:
        return ""


def _endpoint(method: Any, url: str, query=(), headers=(), body=()) -> Dict[str, Any]:
    header_names = [str(h) for h in headers if h]
    return {
        "method": str(method or "GET").upper(),
        "url": url or "",
        "host": _host(url or ""),
        "path": (urlparse(url).path if url else "") or "/",
        "query": sorted({str(q) for q in query if q}),
        "headers": sorted({str(h) for h in header_names}),
        "hasAuth": any(h.lower() in SENSITIVE_HEADERS for h in header_names),
        "body": sorted({str(b) for b in body if b}),
    }


def _from_har(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    endpoints = []
    for entry in (data.get("log", {}).get("entries") or []):
        request = entry.get("request") or {}
        url = request.get("url") or ""
        if not url:
            continue
        query = [q.get("name") for q in (request.get("queryString") or []) if isinstance(q, dict)]
        headers = [h.get("name") for h in (request.get("headers") or []) if isinstance(h, dict)]
        body = [p.get("name") for p in ((request.get("postData") or {}).get("params") or []) if isinstance(p, dict)]
        endpoints.append(_endpoint(request.get("method"), url, query, headers, body))
    return endpoints


def _from_postman(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    endpoints: List[Dict[str, Any]] = []

    def walk(items: Any) -> None:
        for item in items or []:
            if not isinstance(item, dict):
                continue
            if "item" in item:  # a folder
                walk(item.get("item"))
                continue
            request = item.get("request")
            if not request:
                continue
            if isinstance(request, str):
                request = {"method": "GET", "url": request}
            url = request.get("url")
            query: List[Any] = []
            if isinstance(url, dict):
                raw = url.get("raw") or ""
                query = [q.get("key") for q in (url.get("query") or []) if isinstance(q, dict)]
            else:
                raw = url or ""
            headers = [h.get("key") for h in (request.get("header") or []) if isinstance(h, dict)]
            body: List[Any] = []
            node = request.get("body") or {}
            mode = node.get("mode")
            if mode in ("urlencoded", "formdata"):
                body = [p.get("key") for p in (node.get(mode) or []) if isinstance(p, dict)]
            elif mode == "raw":
                try:
                    parsed = json.loads(node.get("raw") or "")
                    if isinstance(parsed, dict):
                        body = list(parsed.keys())
                except Exception:
                    pass
            endpoints.append(_endpoint(request.get("method"), raw, query, headers, body))

    walk(data.get("item"))
    return endpoints


def _openapi_base(data: Dict[str, Any]) -> str:
    for server in (data.get("servers") or []):
        if isinstance(server, dict) and server.get("url"):
            return str(server["url"]).rstrip("/")
    host = data.get("host")  # Swagger 2
    if host:
        scheme = (data.get("schemes") or ["https"])[0]
        return f"{scheme}://{host}{data.get('basePath') or ''}".rstrip("/")
    return ""


def _from_openapi(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    base = _openapi_base(data)
    endpoints: List[Dict[str, Any]] = []
    for path, operations in (data.get("paths") or {}).items():
        if not isinstance(operations, dict):
            continue
        shared = operations.get("parameters") or []
        for method, operation in operations.items():
            if method.lower() not in _HTTP_METHODS:
                continue
            operation = operation if isinstance(operation, dict) else {}
            params = [p for p in (list(operation.get("parameters") or []) + list(shared)) if isinstance(p, dict)]
            query = [p.get("name") for p in params if p.get("in") == "query"]
            headers = [p.get("name") for p in params if p.get("in") == "header"]
            body = [p.get("name") for p in params if p.get("in") in ("body", "formData")]
            request_body = operation.get("requestBody")  # OpenAPI 3
            if isinstance(request_body, dict):
                for media in (request_body.get("content") or {}).values():
                    schema = (media or {}).get("schema") or {}
                    body += list((schema.get("properties") or {}).keys())
            url = (base + path) if base else path
            endpoints.append(_endpoint(method, url, query, headers, body))
    return endpoints


def _load(content: str) -> Any:
    text = (content or "").strip()
    if not text:
        raise SurfaceError("The file is empty.")
    try:
        return json.loads(text)
    except Exception:
        pass
    try:
        import yaml

        return yaml.safe_load(text)
    except Exception as error:
        raise SurfaceError("Could not parse the file as JSON or YAML.") from error


def _detect_and_parse(data: Any) -> tuple[str, List[Dict[str, Any]]]:
    if not isinstance(data, dict):
        raise SurfaceError("Expected a HAR, Postman collection, or OpenAPI/Swagger document.")
    if isinstance(data.get("log"), dict) and "entries" in data["log"]:
        return "HAR", _from_har(data)
    if "item" in data and isinstance(data.get("info"), dict):
        return "Postman", _from_postman(data)
    if isinstance(data.get("paths"), dict):
        fmt = "OpenAPI" if data.get("openapi") else "Swagger" if data.get("swagger") else "OpenAPI"
        return fmt, _from_openapi(data)
    raise SurfaceError("Unrecognised document: expected a HAR, Postman collection, or OpenAPI/Swagger spec.")


def _dedup(endpoints: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Collapse repeated calls to the same (method, path-less-query), merging parameter names."""
    merged: Dict[tuple, Dict[str, Any]] = {}
    for endpoint in endpoints:
        key = (endpoint["method"], endpoint["url"].split("?", 1)[0])
        if key in merged:
            existing = merged[key]
            for field in ("query", "headers", "body"):
                existing[field] = sorted(set(existing[field]) | set(endpoint[field]))
            existing["hasAuth"] = existing["hasAuth"] or endpoint["hasAuth"]
        else:
            merged[key] = dict(endpoint)
    return list(merged.values())


def parse_attack_surface(content: str) -> Dict[str, Any]:
    """Parse HAR / Postman / OpenAPI content into a normalized attack surface."""
    fmt, endpoints = _detect_and_parse(_load(content))
    endpoints = _dedup(endpoints)
    hosts = sorted({e["host"] for e in endpoints if e["host"]})
    return {
        "format": fmt,
        "count": len(endpoints),
        "truncated": len(endpoints) > MAX_ENDPOINTS,
        "endpoints": endpoints[:MAX_ENDPOINTS],
        "hosts": hosts,
    }


def import_attack_surface(path: str = "", content: str = "") -> Dict[str, Any]:
    """Import an attack surface from a local file (``path``) or raw ``content``.

    Returns the parsed surface, or ``{"error": ...}`` on a problem. Read-only, no network.
    """
    import os

    text = content or ""
    if path and not text:
        if not os.path.isfile(path):
            return {"error": f"No file at {path}"}
        if os.path.getsize(path) > MAX_BYTES:
            return {"error": "That file is larger than 20 MB; export a smaller capture."}
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as handle:
                text = handle.read()
        except OSError as error:
            return {"error": f"Could not read the file: {error}"}
    if not text.strip():
        return {"error": "Give a file path or paste the file's content."}
    try:
        return parse_attack_surface(text)
    except SurfaceError as error:
        return {"error": str(error)}
