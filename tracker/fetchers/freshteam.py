"""Fetcher for Freshteam career portals (`https://{host}/jobs`): one HTML page with every job.

Each job is a link carrying `data-portal-*` attributes, which the page's own filters rely on. A
page without the job list container fails; a list with no jobs in it is really empty.
"""

from __future__ import annotations

from html.parser import HTMLParser

import httpx

from tracker.fetchers.base import FetchError, get_text, mentions_remote, register
from tracker.models import AtsType, Company, RawPosting


class _JobList(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.has_list = False
        self.jobs: list[dict[str, str]] = []
        self._in_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {key: value or "" for key, value in attrs}
        if a.get("data-portal-id") == "job-role-list":
            self.has_list = True
        if tag == "a" and "data-portal-title" in a and a.get("href", "").startswith("/jobs/"):
            self.jobs.append(
                {
                    "path": a["href"],
                    "title": "",
                    "location": a.get("data-portal-location", ""),
                    "remote": a.get("data-portal-remote-location", ""),
                }
            )
        self._in_title = bool(self.jobs) and a.get("class") == "job-title"

    def handle_endtag(self, tag: str) -> None:
        self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.jobs[-1]["title"] += data


def normalize(company: Company, html: str) -> list[RawPosting]:
    page = _JobList()
    page.feed(html)
    if not page.has_list:
        raise FetchError("freshteam: page has no job list")
    postings = []
    for job in page.jobs:
        title = " ".join(job["title"].split())
        if not title:
            raise FetchError("freshteam: job without a title")
        location = job["location"].strip()
        postings.append(
            RawPosting(
                company_slug=company.slug,
                source="freshteam",
                external_id=job["path"].split("/")[2],
                title=title,
                locations=[location] if location else [],
                is_remote=job["remote"] == "true" or mentions_remote(location),
                url=f"https://{company.ats_config['host']}{job['path']}",
            )
        )
    return postings


@register(AtsType.freshteam)
async def fetch(company: Company, client: httpx.AsyncClient) -> list[RawPosting]:
    url = f"https://{company.ats_config['host']}/jobs"
    return normalize(company, await get_text(client, url))
