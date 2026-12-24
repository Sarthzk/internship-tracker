"""data/site.json: the slim, public copy of the listings that the website reads.

Only fields the site shows. No descriptions (rule 2), no `notified`/`missed_runs` bookkeeping.
Same rules as the README: links on unexpected hosts, non-tech postings and open listings of
switched-off companies are left out.
Sorted and stable, so a quiet run leaves the file identical.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from tracker import history
from tracker.derive import (
    batches,
    canonical_cities,
    degree_levels,
    effective_category,
    is_non_tech,
    is_unchecked,
    paid,
    start_year,
    term,
)
from tracker.linkcheck import unexpected
from tracker.models import Company, Listing, Status, load_companies
from tracker.storage import load_listings

CLOSED_DAYS = 30


def to_record(listing: Listing) -> dict[str, Any]:
    enrichment = listing.enrichment
    return {
        "id": listing.id,
        "company": listing.company,
        "company_slug": listing.company_slug,
        "title": listing.title,
        "category": effective_category(listing).value,
        "cities": canonical_cities(listing.locations, listing.is_remote),
        "is_remote": listing.is_remote,
        "url": listing.url,
        "first_seen": listing.first_seen.isoformat(),
        "date_posted": listing.date_posted.isoformat() if listing.date_posted else None,
        "batches": batches(listing),
        "term": term(listing).value,
        "start_year": start_year(listing),
        "duration_months": enrichment.duration_months if enrichment else None,
        "degrees": degree_levels(listing),
        "stipend": paid(listing),
        "skills": enrichment.skills if enrichment else [],
        "status": listing.status.value,
        "closed_at": listing.closed_at.isoformat() if listing.closed_at else None,
    }


def build(
    listings: Iterable[Listing], now: datetime, companies: Mapping[str, Company] | None = None
) -> list[dict[str, Any]]:
    """Open listings plus those closed in the last CLOSED_DAYS days, sorted by id."""
    listings = list(listings)
    held = {li.id for li in unexpected(listings, companies)} if companies else set()
    cutoff = now - timedelta(days=CLOSED_DAYS)

    def shown(li: Listing) -> bool:
        if li.id in held or is_non_tech(li) or is_unchecked(li, companies or {}):
            return False
        if li.status == Status.open:
            return True
        return li.closed_at is not None and li.closed_at >= cutoff

    return [to_record(li) for li in sorted(listings, key=lambda li: li.id) if shown(li)]


def site_text(records: list[dict[str, Any]]) -> str:
    return json.dumps(records, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def generate(data_dir: Path, now: datetime) -> bool:
    """Write data/site.json. True if the file changed."""
    from tracker.readme import write_if_changed

    companies_path = data_dir / "companies.yaml"
    companies = (
        {c.slug: c for c in load_companies(companies_path)} if companies_path.exists() else None
    )
    listings = load_listings(data_dir / "listings.json")
    history.generate(data_dir, listings, now)
    return write_if_changed(data_dir / "site.json", site_text(build(listings, now, companies)))
