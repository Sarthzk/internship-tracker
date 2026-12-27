"""SAP SuccessFactors career sites (the server-rendered results table)."""

from datetime import date

import pytest
import respx

from tracker.fetchers import FetchError, get_fetcher
from tracker.http import make_client
from tracker.linkcheck import is_allowed
from tracker.models import Company

SEARCH = "https://careers.acme.com/acme/search/"
ACME = Company(
    name="Acme",
    slug="acme",
    tier=2,
    ats="successfactors",
    ats_config={"host": "careers.acme.com", "path": "/acme"},
    enabled=True,
)


def row(job_id: int, title: str, location: str, posted: str = "") -> str:
    link = f'<a href="/acme/job/Pune-R&amp;D/{job_id}/" class="jobTitle-link">{title}</a>'
    place = f'<span class="jobLocation">\n {location}\n </span>'
    day = f'<span class="jobDate">{posted}\n </span>' if posted else ""
    return f"""<tr class="data-row">
<td class="colTitle"><span class="jobTitle hidden-phone">{link}</span>
<div class="jobdetail-phone"><a class="jobTitle-link" href="#">{title}</a></div></td>
<td class="colLocation hidden-phone">{place}</td>
<td class="colDate">{day}</td></tr>"""


def page(first: int, total: int, *rows: str) -> str:
    last = first + len(rows) - 1
    label = f"Results <b>{first} – {last}</b> of <b>{total}</b>"
    return f'<span class="paginationLabel">{label}</span><table>{"".join(rows)}</table>'


async def run():
    async with make_client(delay=0, backoff=0) as client:
        postings = await get_fetcher(ACME)(ACME, client)
    assert all(p.source == "successfactors" and is_allowed(p.url, ACME) for p in postings)
    return postings


@respx.mock
async def test_reads_every_page_of_the_india_intern_search():
    route = respx.get(SEARCH)
    route.side_effect = [
        respx.MockResponse(
            html=page(1, 2, row(11, "Tax &amp; Audit Intern", "Delhi, IN", "Dec 12, 2026"))
        ),
        respx.MockResponse(
            html=page(2, 2, row(22, "Intern", "Baddi, HP, IN, 173205", "19 Dec 2026"))
        ),
    ]
    first, second = await run()
    assert dict(route.calls[0].request.url.params) == {
        "title": "intern",
        "locationsearch": "India",
        "startrow": "0",
    }
    assert route.calls[1].request.url.params["startrow"] == "1"
    assert (first.external_id, first.title) == ("11", "Tax & Audit Intern")
    assert first.url == "https://careers.acme.com/acme/job/Pune-R&D/11/"
    assert first.locations == ["Delhi, India"] and first.date_posted == date(2026, 12, 12)
    # The country code is spelled out, so towns outside our city list still count as India.
    assert second.locations == ["Baddi, HP, India"] and second.date_posted == date(2026, 12, 19)


@respx.mock
async def test_other_countries_stay_as_posted_and_extra_places_are_dropped():
    html = page(
        1,
        2,
        row(1, "Intern", "Indianapolis, IN, US, 46204"),
        row(2, "Intern", 'Mumbai, MH, IN, 400028\n <small class="nobr">+1 more&hellip;</small>'),
    )
    respx.get(SEARCH).respond(200, html=html)
    us, india = await run()
    assert us.locations == ["Indianapolis, IN, US, 46204"]
    assert india.locations == ["Mumbai, MH, India"] and india.date_posted is None


@respx.mock
async def test_no_results_page_is_an_empty_board():
    respx.get(SEARCH).respond(200, html='<div id="noresults">no open positions</div>')
    assert await run() == []


@respx.mock
@pytest.mark.parametrize(
    "html",
    [
        "<html>new layout</html>",  # no result count
        page(1, 5),  # fewer rows than the count promises
        page(1, 9999, row(1, "Intern", "Delhi, IN")),  # more than we are willing to page
        page(1, 1, '<tr class="data-row"><td>no link</td></tr>'),
    ],
)
async def test_an_unreadable_page_fails_instead_of_looking_empty(html):
    respx.get(SEARCH).respond(200, html=html)
    with pytest.raises(FetchError):
        await run()
