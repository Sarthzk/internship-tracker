"""Fetcher for Zoho Recruit career pages (`https://{host}/jobs/Careers`).

The page embeds every opening as JSON in a hidden `<input id="jobs">`. No server-side filtering.
If the layout changes the fetch fails instead of returning an empty list.
"""

from __future__ import annotations

import json
from html.parser import HTMLParser

import httpx

from tracker.fetchers.base import (
    FetchError,
    get_text,
    mentions_remote,
    parse_iso_date,
    register,
)
from tracker.models import AtsType, Company, RawPosting, Source


def careers_url(host: str) -> str:
    return f"https://{host}/jobs/Careers"


class _JobsInput(HTMLParser):
    value: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "input" and dict(attrs).get("id") == "jobs":
            self.value = dict(attrs).get("value")


def extract_jobs(html: str) -> list[object]:
    parser = _JobsInput()
    parser.feed(html)
    if parser.value is None:
        raise FetchError("zoho: careers page has no embedded jobs")
    try:
        jobs = json.loads(parser.value)
    except ValueError as exc:
        raise FetchError("zoho: embedded jobs are not valid JSON") from exc
    if not isinstance(jobs, list):
        raise FetchError("zoho: embedded jobs are not a list")
    return jobs


def _place(job: dict) -> str:
    parts = [str(job.get(key) or "") for key in ("City", "State", "Country")]
    return ", ".join(p for p in parts if p and p != "None")


def normalize(company: Company, host: str, jobs: list[object], source: Source) -> list[RawPosting]:
    postings = []
    for job in jobs:
        if not isinstance(job, dict) or not job.get("id") or not job.get("Posting_Title"):
            raise FetchError("zoho: opening without id or title")
        if str(job.get("Publish")).lower() == "false":
            continue
        place = _place(job)
        postings.append(
            RawPosting(
                company_slug=company.slug,
                source=source,
                external_id=str(job["id"]),
                title=str(job["Posting_Title"]).strip(),
                locations=[place] if place else [],
                is_remote=job.get("Remote_Job") is True or mentions_remote(place),
                url=f"{careers_url(host)}/{job['id']}",
                date_posted=parse_iso_date(job.get("Date_Opened")),
                description=job.get("Job_Description"),
            )
        )
    return postings


async def fetch_board(
    company: Company, client: httpx.AsyncClient, host: str, source: Source
) -> list[RawPosting]:
    return normalize(company, host, extract_jobs(await get_text(client, careers_url(host))), source)


@register(AtsType.zoho_recruit)
async def fetch(company: Company, client: httpx.AsyncClient) -> list[RawPosting]:
    return await fetch_board(company, client, company.ats_config["host"], "zoho_recruit")
