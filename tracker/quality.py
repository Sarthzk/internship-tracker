"""How filterable the data is: the numbers behind the website's filters.

`python -m tracker quality` prints them; the daily digest carries one line.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field

from tracker.derive import (
    batches,
    canonical_cities,
    effective_category,
    is_non_tech,
    term,
)
from tracker.models import Category, Listing, Status, Term


@dataclass
class Quality:
    total: int = 0
    other: int = 0
    with_batch: int = 0
    with_term: int = 0
    with_city: int = 0
    unmapped: Counter[str] = field(default_factory=Counter)

    def pct(self, count: int) -> float:
        return round(100 * count / self.total, 1) if self.total else 0.0


def measure(listings: Iterable[Listing]) -> Quality:
    """Quality over open, tech listings (what the website shows)."""
    q = Quality()
    for li in listings:
        if li.status != Status.open or is_non_tech(li):
            continue
        q.total += 1
        q.other += effective_category(li) == Category.other
        q.with_batch += bool(batches(li))
        q.with_term += term(li) != Term.unknown
        if canonical_cities(li.locations, li.is_remote):
            q.with_city += 1
        else:
            q.unmapped.update(li.locations)
    return q


def report(q: Quality) -> str:
    lines = [
        f"open tech listings: {q.total}",
        f"  category 'other': {q.other} ({q.pct(q.other)}%)",
        f"  batch known:      {q.with_batch} ({q.pct(q.with_batch)}%)",
        f"  term known:       {q.with_term} ({q.pct(q.with_term)}%)",
        f"  canonical city:   {q.with_city} ({q.pct(q.with_city)}%)",
    ]
    if q.unmapped:
        lines.append("location strings with no city (top 20):")
        lines += [f"  {n:>3}  {loc}" for loc, n in q.unmapped.most_common(20)]
    return "\n".join(lines)


def digest_line(q: Quality) -> str:
    return (
        f"Data: {q.pct(q.other)}% other · batch {q.pct(q.with_batch)}% · "
        f"term {q.pct(q.with_term)}% · city {q.pct(q.with_city)}%"
    )
