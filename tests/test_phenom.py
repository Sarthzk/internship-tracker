from datetime import date

import httpx
import pytest
import respx
from curl_cffi.requests.errors import CurlError

from tracker.fetchers import FetchError, get_fetcher, phenom
from tracker.fetchers.phenom import fetch
from tracker.http import USER_AGENT
from tracker.models import Company

COMPANY = Company(
    name="Adobe",
    slug="adobe",
    tier=1,
    ats="phenom",
    ats_config={"host": "careers.adobe.com"},
    enabled=True,
)
URL = "https://careers.adobe.com/widgets"


@pytest.fixture(autouse=True)
def curl_session(monkeypatch):
    sessions = []

    class HttpxSession:
        def __init__(self, *, timeout, trust_env, headers):
            assert headers == {"User-Agent": USER_AGENT}  # no browser imitation
            assert timeout == phenom.TIMEOUT_SECONDS
            assert trust_env is True
            self.client = httpx.AsyncClient(timeout=timeout, trust_env=trust_env, headers=headers)
            self.request_count = 0
            sessions.append(self)

        async def __aenter__(self):
            await self.client.__aenter__()
            return self

        async def __aexit__(self, *exc_info):
            await self.client.__aexit__(*exc_info)

        async def request(self, method, url, **kwargs):
            self.request_count += 1
            return await self.client.request(method, url, **kwargs)

    monkeypatch.setattr(phenom, "AsyncSession", HttpxSession)
    monkeypatch.setattr(phenom, "REQUEST_DELAY_SECONDS", 0)
    monkeypatch.setattr(phenom, "BACKOFF_SECONDS", 0)
    monkeypatch.setattr(phenom, "PACED_SUFFIXES", {})
    return sessions


def job(n: int, **overrides) -> dict:
    data = {
        "jobId": f"R{n}",
        "title": f"2027 Intern {n}",
        "multi_location": ["Bangalore, Karnātaka, India"],
        "location": "Bangalore, Karnātaka, India",
        "postedDate": "2026-10-19T00:00:00.000+0000",
        "descriptionTeaser": "long text that must not be kept",
    }
    data.update(overrides)
    return data


def reply(jobs: list[dict], total: int | None = None) -> dict:
    total = len(jobs) if total is None else total
    return {"refineSearch": {"totalHits": total, "data": {"jobs": jobs}}}


async def run():
    return await fetch(COMPANY, None)


def test_registered_for_phenom():
    assert get_fetcher(COMPANY) is fetch


async def test_normalizes_and_asks_for_india_interns():
    with respx.mock:
        route = respx.post(URL).respond(200, json=reply([job(1)]))
        [p] = await run()
    body = route.calls.last.request.read().decode()
    assert '"keywords":"intern"' in body.replace(" ", "") and "India" in body
    assert p.external_id == "R1" and p.source == "phenom" and p.title == "2027 Intern 1"
    assert p.locations == ["Bangalore, Karnātaka, India"]
    assert p.url == "https://careers.adobe.com/us/en/job/R1"
    assert p.date_posted == date(2026, 10, 19)
    assert "descriptionTeaser" not in p.model_dump()


async def test_falls_back_to_single_location_and_custom_locale():
    company = COMPANY.model_copy(
        update={"ats_config": {"host": "careers.adobe.com", "locale": "in/en"}}
    )
    with respx.mock:
        respx.post(URL).respond(200, json=reply([job(1, multi_location=None)]))
        [p] = await fetch(company, None)
    assert p.locations == ["Bangalore, Karnātaka, India"]
    assert p.url == "https://careers.adobe.com/in/en/job/R1"


async def test_pages_until_total_hits():
    jobs = [job(n) for n in range(60)]
    with respx.mock:
        route = respx.post(URL).mock(
            side_effect=[
                respx.MockResponse(200, json=reply(jobs[:50], total=60)),
                respx.MockResponse(200, json=reply(jobs[50:], total=60)),
            ]
        )
        postings = await run()
    assert len(postings) == 60 and route.call_count == 2


async def test_no_matches_is_empty():
    with respx.mock:
        respx.post(URL).respond(200, json=reply([]))
        assert await run() == []


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"refineSearch": {"data": {"jobs": "no"}, "totalHits": 1}},
        {"refineSearch": {"data": {"jobs": []}}},
        reply([], total=3),  # claims 3, returns none
        reply([{"title": "x"}]),
    ],
)
async def test_unexpected_shape_raises(payload):
    with respx.mock:
        respx.post(URL).respond(200, json=payload)
        with pytest.raises(FetchError):
            await run()


async def test_http_error_is_not_retried():
    with respx.mock:
        route = respx.post(URL).respond(403)
        with pytest.raises(FetchError, match="403"):
            await run()
    assert route.call_count == 1


async def test_retries_server_errors():
    with respx.mock:
        route = respx.post(URL).mock(
            side_effect=[
                respx.MockResponse(503),
                respx.MockResponse(200, json=reply([job(1)])),
            ]
        )
        postings = await run()
    assert len(postings) == 1
    assert route.call_count == 2


async def test_retries_network_errors(curl_session, monkeypatch):
    session_class = phenom.AsyncSession

    class FailingOnceSession(session_class):
        async def request(self, method, url, **kwargs):
            if self.request_count == 0:
                self.request_count += 1
                raise CurlError("network error", code=7)
            return await super().request(method, url, **kwargs)

    monkeypatch.setattr(phenom, "AsyncSession", FailingOnceSession)
    with respx.mock:
        route = respx.post(URL).respond(200, json=reply([job(1)]))
        postings = await run()
    assert len(postings) == 1
    assert route.call_count == 1
    assert len(curl_session) == 1 and curl_session[0].request_count == 2


async def test_cloudflare_challenge_is_not_retried():
    with respx.mock:
        route = respx.post(URL).respond(
            429, headers={"cf-mitigated": "challenge"}, text="<html>Just a moment</html>"
        )
        with pytest.raises(FetchError, match="Cloudflare challenge"):
            await run()
    assert route.call_count == 1
