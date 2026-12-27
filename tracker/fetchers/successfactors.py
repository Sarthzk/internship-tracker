"""Fetcher for SAP SuccessFactors career sites with a server-rendered results table.

`GET https://{host}{path}/search/?title=intern&locationsearch=India&startrow=N`. The title search
is used because the keyword search also matches descriptions (hundreds of hits). The rows read
must add up to the page's own total, so a changed layout fails loudly instead of looking empty.

Sites with the newer JavaScript layout are not supported: they load jobs from `/services/`,
which their robots.txt disallows.
"""

from __future__ import annotations

import html
import re
from datetime import date, datetime
from urllib.parse import urljoin

import httpx

from tracker.fetchers.base import FetchError, get_text, mentions_remote, register
from tracker.models import AtsType, Company, RawPosting

MAX_PAGES = 10

_TOTAL = re.compile(r'class="paginationLabel"[^>]*>.*?of\s*<b>([\d,]+)</b>', re.DOTALL)
_LINK = re.compile(r'<a href="([^"]+/(\d+)/)" class="jobTitle-link">(.*?)</a>', re.DOTALL)
_LOCATION = re.compile(r'class="colLocation.*?class="jobLocation">\s*([^<]*)', re.DOTALL)
_DATE = re.compile(r'class="jobDate">\s*([^<]*?)\s*<')
# "City[, State], IN[, postcode]". Spelled out so towns missing from our city list still match.
_INDIA_CODE = re.compile(r", IN(?:, (?:\d[\d ]*|N/?A))?$")


def _date(text: str) -> date | None:
    for fmt in ("%b %d, %Y", "%d %b %Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            pass
    return None


def normalize(company: Company, page: str) -> list[RawPosting]:
    base = f"https://{company.ats_config['host']}"
    postings = []
    for row in page.split('<tr class="data-row')[1:]:
        link, location = _LINK.search(row), _LOCATION.search(row)
        if not link or not location:
            raise FetchError("successfactors: row without a title link or location")
        # shortcut: "+1 more" places are not read; the first one is in India for this search.
        place = _INDIA_CODE.sub(", India", html.unescape(location.group(1)).strip())
        posted = _DATE.search(row)
        postings.append(
            RawPosting(
                company_slug=company.slug,
                source="successfactors",
                external_id=link.group(2),
                title=html.unescape(link.group(3)).strip(),
                locations=[place] if place else [],
                is_remote=mentions_remote(place),
                url=urljoin(base, html.unescape(link.group(1))),
                date_posted=_date(posted.group(1)) if posted else None,
            )
        )
    return postings


@register(AtsType.successfactors)
async def fetch(company: Company, client: httpx.AsyncClient) -> list[RawPosting]:
    cfg = company.ats_config
    url = f"https://{cfg['host']}{cfg.get('path', '')}/search/"
    postings: list[RawPosting] = []
    for _ in range(MAX_PAGES):
        query = f"title=intern&locationsearch=India&startrow={len(postings)}"
        page = await get_text(client, f"{url}?{query}")
        if not postings and 'id="noresults"' in page:
            return []
        total = _TOTAL.search(page)
        if not total:
            raise FetchError("successfactors: page has no result count")
        found = normalize(company, page)
        postings += found
        if len(postings) >= int(total.group(1).replace(",", "")):
            return postings
        if not found:
            break
    raise FetchError(f"successfactors: read {len(postings)} of {total.group(1)} jobs")
