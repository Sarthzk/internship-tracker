"""Keka, Zoho Recruit, Freshteam and Workable: small boards common among Indian startups."""

import json
from datetime import date
from html import escape

import pytest
import respx

from tracker.fetchers import FetchError, get_fetcher
from tracker.http import make_client
from tracker.linkcheck import is_allowed
from tracker.models import Company

ORG = "81c59446-8d3a-4578-adfb-bee3c4631f68"
KEKA = "https://acme.keka.com/careers"
KEKA_PAGE = f'<img src="/ats/documents/{ORG}/orglogo/x.png">'
KEKA_FEED = f"{KEKA}/api/embedjobs/default/active/{ORG}"
ZOHO = "https://acme.zohorecruit.in/jobs/Careers"
FRESHTEAM = "https://acme.freshteam.com/jobs"
WORKABLE = "https://apply.workable.com/api/v1/widget/accounts/acme-1"


def company(ats: str, **config) -> Company:
    return Company(name="Acme", slug="acme", tier=2, ats=ats, ats_config=config, enabled=True)


CONFIGS = {
    "keka": company("keka", host="acme.keka.com"),
    "zoho_recruit": company("zoho_recruit", host="acme.zohorecruit.in"),
    "freshteam": company("freshteam", host="acme.freshteam.com"),
    "workable": company("workable", account="acme-1"),
}


async def run(ats: str):
    async with make_client(delay=0, backoff=0) as client:
        postings = await get_fetcher(CONFIGS[ats])(CONFIGS[ats], client)
    assert all(p.source == ats and is_allowed(p.url, CONFIGS[ats]) for p in postings)
    return postings


def zoho_page(jobs: object) -> str:
    return f'<input value="{escape(json.dumps(jobs))}" id="jobs">'


def freshteam_page(cards: str) -> str:
    return f'<ul data-portal-id="job-role-list" class="open">{cards}</ul>'


CARD = """<a href="/jobs/OqG_9Gjo/sde-intern" class="heading" data-portal-title="sdeintern"
 data-portal-location="Bengaluru, India" data-portal-job-type="3" data-portal-remote-location=false>
 <div class="job-title">SDE &amp; Data
   Intern</div><div class="job-desc text">Long text that is not kept</div></a>"""


async def test_keka():
    job = {
        "id": 171236,
        "title": " DevOps Intern ",
        "jobLocations": [
            {"name": "HQ", "city": "Noida", "countryName": "India"},
            {"city": "Noida", "countryName": "India"},
        ],
        "publishedOn": "2026-11-22T14:14:14.62Z",
        "description": "<p>text</p>",
    }
    with respx.mock:
        respx.get(KEKA).respond(200, html=KEKA_PAGE)
        respx.get(KEKA_FEED).respond(200, json=[job, {"id": 2, "title": "X", "jobLocations": []}])
        first, second = await run("keka")
    assert (first.external_id, first.title) == ("171236", "DevOps Intern")
    assert first.locations == ["Noida, India"] and second.locations == []
    assert first.url == f"{KEKA}/jobdetails/171236" and first.date_posted == date(2026, 11, 22)
    assert "description" not in first.model_dump()


async def test_keka_unknown_portal_fails_instead_of_looking_empty():
    with respx.mock:
        respx.get(KEKA).respond(200, html="<title>Tenant not found</title>")
        with pytest.raises(FetchError, match="organisation id"):
            await run("keka")


@pytest.mark.parametrize("payload", [{"error": "x"}, [{"title": "no id"}]])
async def test_keka_unexpected_feed_raises(payload):
    with respx.mock:
        respx.get(KEKA).respond(200, html=KEKA_PAGE)
        respx.get(KEKA_FEED).respond(200, json=payload)
        with pytest.raises(FetchError):
            await run("keka")


async def test_zoho_recruit():
    job = {"id": "9", "Posting_Title": "SDE Intern", "City": "Noida", "State": None}
    jobs = [
        job | {"Country": "India", "Publish": True, "Date_Opened": "2026-12-01"},
        job | {"id": "10", "Country": None, "City": None, "Remote_Job": True},
        job | {"id": "11", "Publish": False},
    ]
    with respx.mock:
        respx.get(ZOHO).respond(200, html=zoho_page(jobs))
        first, remote = await run("zoho_recruit")
    assert first.locations == ["Noida, India"] and first.url == f"{ZOHO}/9"
    assert first.date_posted == date(2026, 12, 1) and not first.is_remote
    assert remote.is_remote and remote.locations == []


async def test_freshteam():
    with respx.mock:
        respx.get(FRESHTEAM).respond(200, html=freshteam_page(CARD))
        [p] = await run("freshteam")
    assert (p.external_id, p.title) == ("OqG_9Gjo", "SDE & Data Intern")
    assert p.locations == ["Bengaluru, India"] and not p.is_remote
    assert p.url == "https://acme.freshteam.com/jobs/OqG_9Gjo/sde-intern"


async def test_freshteam_empty_list_is_empty_but_a_new_layout_fails():
    with respx.mock:
        respx.get(FRESHTEAM).respond(200, html=freshteam_page(""))
        assert await run("freshteam") == []
        respx.get(FRESHTEAM).respond(200, html="<html>new layout</html>")
        with pytest.raises(FetchError, match="no job list"):
            await run("freshteam")


async def test_workable():
    job = {
        "title": "Full Stack Intern",
        "shortcode": "A77CD637AC",
        "telecommuting": False,
        "published_on": "2026-12-01",
        "city": "Bengaluru",
        "country": "India",
    }
    many = job | {
        "shortcode": "B1",
        "telecommuting": True,
        "locations": [{"city": "Pune", "country": "India"}, {"city": None, "country": "India"}],
    }
    with respx.mock:
        respx.get(WORKABLE).respond(200, json={"name": "Acme", "jobs": [job, many]})
        first, second = await run("workable")
    assert first.locations == ["Bengaluru, India"] and first.date_posted == date(2026, 12, 1)
    assert first.url == "https://apply.workable.com/acme-1/j/A77CD637AC/"
    assert second.locations == ["Pune, India", "India"] and second.is_remote


@pytest.mark.parametrize("payload", [[], {"jobs": None}, {"jobs": [{"title": "no code"}]}])
async def test_workable_unexpected_shape_raises(payload):
    with respx.mock:
        respx.get(WORKABLE).respond(200, json=payload)
        with pytest.raises(FetchError):
            await run("workable")


@pytest.mark.parametrize(
    "ats, url", [("keka", KEKA), ("zoho_recruit", ZOHO), ("workable", WORKABLE)]
)
async def test_http_error_raises(ats, url):
    with respx.mock:
        respx.get(url).respond(403)
        with pytest.raises(FetchError, match="403"):
            await run(ats)
