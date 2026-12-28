"""Import a web/API attack surface from HAR / Postman / OpenAPI / Swagger."""
from __future__ import annotations

import json

import pytest

from intelligence.surface_import import (
    SurfaceError,
    import_attack_surface,
    parse_attack_surface,
)


def test_har_endpoints_hosts_and_redaction():
    har = {
        "log": {
            "entries": [
                {"request": {
                    "method": "post", "url": "https://api.example.com/login?next=/home",
                    "queryString": [{"name": "next", "value": "/home"}],
                    "headers": [{"name": "Authorization", "value": "Bearer SECRET-TOKEN"}, {"name": "Content-Type", "value": "application/json"}],
                    "postData": {"params": [{"name": "username", "value": "alice"}, {"name": "password", "value": "hunter2"}]},
                }},
            ]
        }
    }
    surface = parse_attack_surface(json.dumps(har))
    assert surface["format"] == "HAR"
    assert surface["hosts"] == ["api.example.com"]
    ep = surface["endpoints"][0]
    assert ep["method"] == "POST" and ep["path"] == "/login"
    assert ep["query"] == ["next"] and ep["body"] == ["password", "username"]
    assert ep["hasAuth"] is True
    # Values must never appear anywhere in the result.
    blob = json.dumps(surface)
    assert "SECRET-TOKEN" not in blob and "hunter2" not in blob and "alice" not in blob


def test_har_dedup_merges_repeated_calls():
    entry = {"request": {"method": "GET", "url": "https://x.io/items?a=1", "queryString": [{"name": "a"}], "headers": []}}
    entry2 = {"request": {"method": "GET", "url": "https://x.io/items?b=2", "queryString": [{"name": "b"}], "headers": []}}
    surface = parse_attack_surface(json.dumps({"log": {"entries": [entry, entry2]}}))
    assert surface["count"] == 1  # same method+path collapsed
    assert surface["endpoints"][0]["query"] == ["a", "b"]  # params unioned


def test_postman_collection_nested_folders():
    collection = {
        "info": {"name": "My API", "schema": "https://schema.getpostman.com/json/collection/v2.1.0/"},
        "item": [
            {"name": "folder", "item": [
                {"name": "create", "request": {"method": "POST",
                    "url": {"raw": "https://api.site.test/v1/users?debug=1", "query": [{"key": "debug"}]},
                    "header": [{"key": "X-Api-Key", "value": "k"}],
                    "body": {"mode": "urlencoded", "urlencoded": [{"key": "email"}, {"key": "name"}]}}},
            ]},
        ],
    }
    surface = parse_attack_surface(json.dumps(collection))
    assert surface["format"] == "Postman"
    ep = surface["endpoints"][0]
    assert ep["method"] == "POST" and ep["host"] == "api.site.test" and ep["path"] == "/v1/users"
    assert ep["query"] == ["debug"] and ep["body"] == ["email", "name"] and ep["hasAuth"] is True


def test_openapi_3_with_servers_and_request_body():
    spec = {
        "openapi": "3.0.0",
        "servers": [{"url": "https://prod.api.test/v2"}],
        "paths": {
            "/pets": {
                "get": {"parameters": [{"name": "limit", "in": "query"}, {"name": "X-Trace", "in": "header"}]},
                "post": {"requestBody": {"content": {"application/json": {"schema": {"properties": {"name": {}, "tag": {}}}}}}},
            }
        },
    }
    surface = parse_attack_surface(json.dumps(spec))
    assert surface["format"] == "OpenAPI"
    assert surface["hosts"] == ["prod.api.test"]
    by_method = {e["method"]: e for e in surface["endpoints"]}
    assert by_method["GET"]["query"] == ["limit"] and by_method["GET"]["headers"] == ["X-Trace"]
    assert by_method["POST"]["body"] == ["name", "tag"]


def test_swagger_2_host_basepath_schemes():
    spec = {
        "swagger": "2.0", "host": "legacy.test", "basePath": "/api", "schemes": ["https"],
        "paths": {"/ping": {"get": {"parameters": [{"name": "q", "in": "query"}]}}},
    }
    surface = parse_attack_surface(json.dumps(spec))
    assert surface["format"] == "Swagger"
    ep = surface["endpoints"][0]
    assert ep["host"] == "legacy.test" and ep["path"] == "/api/ping" and ep["query"] == ["q"]


def test_openapi_yaml_is_accepted():
    yaml_spec = "openapi: 3.0.0\nservers:\n  - url: https://y.test\npaths:\n  /a:\n    get: {}\n"
    surface = parse_attack_surface(yaml_spec)
    assert surface["format"] == "OpenAPI"
    assert surface["endpoints"][0]["host"] == "y.test"


def test_unrecognised_document_raises():
    with pytest.raises(SurfaceError):
        parse_attack_surface(json.dumps({"hello": "world"}))


def test_import_from_content_and_missing_file():
    ok = import_attack_surface(content=json.dumps({"log": {"entries": []}}))
    assert ok["format"] == "HAR" and ok["count"] == 0
    missing = import_attack_surface(path="/no/such/file.har")
    assert "error" in missing
    empty = import_attack_surface()
    assert "error" in empty


def test_import_from_real_file(tmp_path):
    spec = {"openapi": "3.0.0", "servers": [{"url": "https://f.test"}], "paths": {"/x": {"get": {}}}}
    file = tmp_path / "api.json"
    file.write_text(json.dumps(spec), encoding="utf-8")
    result = import_attack_surface(path=str(file))
    assert result["format"] == "OpenAPI" and result["hosts"] == ["f.test"]


def test_feature_is_registered():
    from runtime.features import Features

    class _FakeServer:
        session = None
        workspace = "."

    assert "surface/import" in Features(server=_FakeServer()).handlers  # type: ignore[arg-type]
