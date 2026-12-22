import json
from datetime import date
from html import escape

import pytest
import respx

from tracker.fetchers import FetchError, get_fetcher
from tracker.fetchers.custom import quadeye
from tracker.http import make_client
from tracker.models import Company

COMPANY = Company(name="Quadeye", slug="quadeye", tier=1, ats="custom", ats_config={}, enabled=True)


def opening(n: int, **overrides) -> dict:
    data = {
        "id": f"19989300000{n}",
        "Posting_Title": f"Intern - Systems Engineer {n}",
        "City": "Gurgaon",
        "State": "Haryana",
        "Country": "India",
        "Date_Opened": "2026-06-29",
        "Publish": True,
        "Job_Description": '<p>long "quoted" text that must not be kept</p>',
    }
    data.update(overrides)
    return data


def careers_page(jobs: object) -> str:
    value = escape(json.dumps(jobs))
    return f'<input type="hidden" value="[]" id="meta"><input value="{value}" id="jobs">'


async def run():
    async with make_client(delay=0, backoff=0) as client:
        return await quadeye.fetch(COMPANY, client)


def test_registered():
    assert get_fetcher(COMPANY) is quadeye.fetch


async def test_normalizes():
    with respx.mock:
        respx.get(quadeye.CAREERS).respond(200, html=careers_page([opening(1)]))
        [p] = await run()
    assert p.external_id == "199893000001" and p.title == "Intern - Systems Engineer 1"
    assert p.locations == ["Gurgaon, Haryana, India"]
    assert p.url == "https://quadeye.zohorecruit.in/jobs/Careers/199893000001"
    assert p.date_posted == date(2026, 6, 29)
    assert "long" not in str(p.model_dump())


async def test_skips_unpublished_and_ignores_none_places():
    jobs = [opening(1, Publish=False), opening(2, City=None, State=None, Country="India")]
    with respx.mock:
        respx.get(quadeye.CAREERS).respond(200, html=careers_page(jobs))
        [p] = await run()
    assert p.external_id == "199893000002" and p.locations == ["India"]


async def test_empty_is_empty():
    with respx.mock:
        respx.get(quadeye.CAREERS).respond(200, html=careers_page([]))
        assert await run() == []


@pytest.mark.parametrize(
    "html",
    [
        "<html>new layout</html>",
        '<input id="jobs" value="not json">',
        careers_page({"data": []}),
        careers_page([{"Posting_Title": "no id"}]),
    ],
)
async def test_unexpected_page_raises(html):
    with respx.mock:
        respx.get(quadeye.CAREERS).respond(200, html=html)
        with pytest.raises(FetchError):
            await run()


async def test_http_error_raises():
    with respx.mock:
        respx.get(quadeye.CAREERS).respond(404)
        with pytest.raises(FetchError, match="404"):
            await run()
