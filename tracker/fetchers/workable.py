"""Fetcher for Workable job boards.

`GET https://apply.workable.com/api/v1/widget/accounts/{account}` is the public feed behind
Workable's own careers widget. It returns every published job in one response. Workable throttles
clients that ask for accounts that do not exist, so never guess account names in bulk.
"""

from __future__ import annotations

import httpx

from tracker.fetchers.base import (
    FetchError,
    get_json,
    mentions_remote,
    parse_iso_date,
    register,
)
from tracker.models import AtsType, Company, RawPosting

API = "https://apply.workable.com/api/v1/widget/accounts/{account}"


def _location(loc: dict) -> str:
    return ", ".join(str(loc[key]) for key in ("city", "country") if loc.get(key))


def normalize(company: Company, payload: object) -> list[RawPosting]:
    if not isinstance(payload, dict) or not isinstance(payload.get("jobs"), list):
        raise FetchError("workable: response has no jobs list")
    account = company.ats_config["account"]
    postings = []
    for job in payload["jobs"]:
        if not isinstance(job, dict) or not job.get("shortcode") or not job.get("title"):
            raise FetchError("workable: job without shortcode or title")
        places = (_location(loc) for loc in job.get("locations") or [job])
        locations = list(dict.fromkeys(place for place in places if place))
        postings.append(
            RawPosting(
                company_slug=company.slug,
                source="workable",
                external_id=str(job["shortcode"]),
                title=str(job["title"]).strip(),
                locations=locations,
                is_remote=job.get("telecommuting") is True or mentions_remote(*locations),
                url=f"https://apply.workable.com/{account}/j/{job['shortcode']}/",
                date_posted=parse_iso_date(job.get("published_on")),
                department=job.get("department") or None,
            )
        )
    return postings


@register(AtsType.workable)
async def fetch(company: Company, client: httpx.AsyncClient) -> list[RawPosting]:
    url = API.format(account=company.ats_config["account"])
    return normalize(company, await get_json(client, url))
