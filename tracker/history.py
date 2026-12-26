"""data/history.json: how many postings we first saw at each company, month by month.

listings.json drops postings 180 days after they close, so older months are kept from the
previous file instead of being recounted.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from datetime import datetime, timedelta
from pathlib import Path

from tracker.derive import is_non_tech
from tracker.diff import RETAIN_CLOSED_DAYS
from tracker.models import Listing

History = dict[str, dict[str, int]]  # company slug -> "YYYY-MM" -> postings


def month(moment: datetime) -> str:
    return moment.strftime("%Y-%m")


def count(listings: Iterable[Listing], old: History, now: datetime) -> History:
    # A month that starts inside the retention window cannot have lost postings: recount it.
    complete = month(now - timedelta(days=RETAIN_CLOSED_DAYS))
    fresh: History = {}
    for li in listings:
        # shortcut: tech only, because older months never had the others; add them after six months.
        if not is_non_tech(li):
            months = fresh.setdefault(li.company_slug, {})
            months[month(li.first_seen)] = months.get(month(li.first_seen), 0) + 1
    for slug, months in old.items():
        for key, value in months.items():
            if key <= complete:
                kept = fresh.setdefault(slug, {})
                kept[key] = max(kept.get(key, 0), value)
    return fresh


def generate(data_dir: Path, listings: Iterable[Listing], now: datetime) -> bool:
    """Write data/history.json. True if the file changed."""
    from tracker.readme import write_if_changed

    path = data_dir / "history.json"
    old: History = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    text = json.dumps(count(listings, old, now), indent=2, sort_keys=True) + "\n"
    return write_if_changed(path, text)
