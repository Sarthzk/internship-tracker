"""Quadeye: its Zoho Recruit careers page embeds every opening (about 25) as JSON in a hidden
`<input id="jobs">`. No server-side filtering, so India and "intern" are picked out by the filters
later. Do not go back to the JSON feed on www.quadeye.com: its robots.txt disallows /api/, and the
ids it returns do not open a posting. If the layout changes the fetch fails instead of returning
an empty list."""

from __future__ import annotations

import json
from html.parser import HTMLParser

import httpx

from tracker.fetchers.base import (
    FetchError,
    mentions_remote,
    parse_iso_date,
    register_custom,
)
from tracker.models import Company, RawPosting

CAREERS = "https://quadeye.zohorecruit.in/jobs/Careers"


class _JobsInput(HTMLParser):
    value: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "input" and dict(attrs).get("id") == "jobs":
            self.value = dict(attrs).get("value")


def extract_jobs(html: str) -> list[object]:
    parser = _JobsInput()
    parser.feed(html)
    if parser.value is None:
        raise FetchError("quadeye: careers page has no embedded jobs")
    try:
        jobs = json.loads(parser.value)
    except ValueError as exc:
        raise FetchError("quadeye: embedded jobs are not valid JSON") from exc
    if not isinstance(jobs, list):
        raise FetchError("quadeye: embedded jobs are not a list")
    return jobs


def _place(job: dict) -> str:
    parts = [str(job.get(key) or "") for key in ("City", "State", "Country")]
    return ", ".join(p for p in parts if p and p != "None")


def normalize(company: Company, jobs: list[object]) -> list[RawPosting]:
    postings = []
    for job in jobs:
        if not isinstance(job, dict) or not job.get("id") or not job.get("Posting_Title"):
            raise FetchError("quadeye: opening without id or title")
        if str(job.get("Publish")).lower() == "false":
            continue
        place = _place(job)
        postings.append(
            RawPosting(
                company_slug=company.slug,
                source="custom",
                external_id=str(job["id"]),
                title=str(job["Posting_Title"]).strip(),
                locations=[place] if place else [],
                is_remote=mentions_remote(place),
                url=f"{CAREERS}/{job['id']}",
                date_posted=parse_iso_date(job.get("Date_Opened")),
            )
        )
    return postings


@register_custom("quadeye")
async def fetch(company: Company, client: httpx.AsyncClient) -> list[RawPosting]:
    response = await client.get(CAREERS)
    if response.status_code != 200:
        raise FetchError(f"HTTP {response.status_code} from {response.url.host}")
    return normalize(company, extract_jobs(response.text))
