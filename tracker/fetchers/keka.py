"""Fetcher for Keka career portals (`https://{host}/careers`), common among Indian startups.

The portal page contains the company's organisation id; the feed its own embed script uses,
`/careers/api/embedjobs/default/active/{org id}`, then returns every open job as JSON. An unknown
or private portal redirects to an error page without an id, so it fails instead of looking empty.
"""

from __future__ import annotations

import re

import httpx

from tracker.fetchers.base import (
    FetchError,
    get_json,
    get_text,
    mentions_remote,
    parse_iso_date,
    register,
)
from tracker.models import AtsType, Company, RawPosting

_ORG_ID = re.compile(r"/ats/documents/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/")


def _location(loc: dict) -> str:
    parts = (loc.get("city") or loc.get("name"), loc.get("countryName"))
    return ", ".join(str(part) for part in parts if part)


def normalize(company: Company, payload: object) -> list[RawPosting]:
    if not isinstance(payload, list):
        raise FetchError("keka: response is not a list")
    host = company.ats_config["host"]
    postings = []
    for job in payload:
        if not isinstance(job, dict) or not job.get("id") or not job.get("title"):
            raise FetchError("keka: job without id or title")
        places = (_location(loc) for loc in job.get("jobLocations") or [])
        locations = list(dict.fromkeys(place for place in places if place))
        postings.append(
            RawPosting(
                company_slug=company.slug,
                source="keka",
                external_id=str(job["id"]),
                title=str(job["title"]).strip(),
                locations=locations,
                is_remote=mentions_remote(*locations),
                url=f"https://{host}/careers/jobdetails/{job['id']}",
                date_posted=parse_iso_date(job.get("publishedOn")),
                description=job.get("description"),
                department=job.get("departmentName"),
            )
        )
    return postings


@register(AtsType.keka)
async def fetch(company: Company, client: httpx.AsyncClient) -> list[RawPosting]:
    base = f"https://{company.ats_config['host']}/careers"
    match = _ORG_ID.search(await get_text(client, base))
    if match is None:
        raise FetchError("keka: careers page has no organisation id")
    url = f"{base}/api/embedjobs/default/active/{match.group(1)}"
    return normalize(company, await get_json(client, url))
