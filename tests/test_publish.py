import hashlib
import hmac
import json

import httpx
import respx

from tracker import publish
from tracker.models import HealthRecord
from tracker.storage import save_health

URL = "https://site.example/api/ingest"


def test_signature_covers_timestamp_and_body():
    body = b'{"a":1}'
    expected = hmac.new(b"s3cret", b"100." + body, hashlib.sha256).hexdigest()
    assert publish.sign("s3cret", 100, body) == expected
    assert publish.sign("s3cret", 101, body) != expected


def test_payload_is_stable_and_carries_site_and_health(tmp_path):
    (tmp_path / "site.json").write_text(json.dumps([{"id": "x"}]))
    save_health(tmp_path / "health.json", {"b": HealthRecord(company_slug="b")})
    body = publish.build_payload(tmp_path)
    assert body == publish.build_payload(tmp_path)
    data = json.loads(body)
    assert data["listings"] == [{"id": "x"}] and data["health"][0]["company_slug"] == "b"


async def send(**kwargs) -> bool:
    async with httpx.AsyncClient() as client:
        return await publish.publish(URL, "k", b"{}", client=client, backoff=0, **kwargs)


async def test_publish_sends_a_valid_signature():
    with respx.mock:
        route = respx.post(URL).respond(200)
        assert await send(now=1000)
    request = route.calls.last.request
    assert request.headers["X-Timestamp"] == "1000"
    assert request.headers["X-Signature"] == publish.sign("k", 1000, b"{}")


async def test_publish_retries_server_errors_but_not_bad_requests():
    with respx.mock:
        route = respx.post(URL).mock(
            side_effect=[httpx.Response(503), httpx.ConnectError("x"), httpx.Response(200)]
        )
        assert await send()
        assert route.call_count == 3
    with respx.mock:
        route = respx.post(URL).respond(401)
        assert not await send()
        assert route.call_count == 1


async def test_cli_skips_without_settings_and_refuses_plain_http(tmp_path, capsys):
    assert await publish.run_cli(tmp_path, {}) == 0
    assert "skipped" in capsys.readouterr().out
    env = {"SITE_INGEST_URL": "http://site.example/api/ingest", "INGEST_SECRET": "k"}
    assert await publish.run_cli(tmp_path, env) == 1
