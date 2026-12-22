"""Quadeye: a Zoho Recruit board. It stays a custom fetcher only so its listing ids keep their
`custom:` prefix. Do not go back to the JSON feed on www.quadeye.com: its robots.txt disallows
/api/, and the ids it returns do not open a posting."""

from __future__ import annotations

import httpx

from tracker.fetchers.base import register_custom
from tracker.fetchers.zoho_recruit import careers_url, fetch_board
from tracker.models import Company, RawPosting

HOST = "quadeye.zohorecruit.in"
CAREERS = careers_url(HOST)


@register_custom("quadeye")
async def fetch(company: Company, client: httpx.AsyncClient) -> list[RawPosting]:
    return await fetch_board(company, client, HOST, "custom")
