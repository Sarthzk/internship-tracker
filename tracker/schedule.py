"""Which companies are due in this run. Pure and stateless: no stored "last checked" times."""

from __future__ import annotations

import zlib
from datetime import datetime

from tracker.models import AtsType, Company

RUN_INTERVAL_MINUTES = 15
# Workday blocks us when asked too often, so it is read less than the other platforms: half the
# companies per run, and boards that have never given an India internship every 2 hours.
WORKDAY_MINUTES = 30
WORKDAY_QUIET_MINUTES = 120


def is_due(company: Company, now: datetime, *, has_listings: bool = True) -> bool:
    """True if `company` should be fetched in the run that starts at `now`.

    The day is cut into 15-minute slots; a company with `check_every_minutes: 30` runs in one slot
    out of two. A per-company offset (a stable hash of its slug) spreads such companies over
    the slots so they do not all land in the same run. Companies on the default interval are
    always due."""
    minutes = company.check_every_minutes
    if company.ats == AtsType.workday:
        minutes = max(minutes, WORKDAY_MINUTES if has_listings else WORKDAY_QUIET_MINUTES)
    every = minutes // RUN_INTERVAL_MINUTES
    if every <= 1:
        return True
    slot = (now.hour * 60 + now.minute) // RUN_INTERVAL_MINUTES
    return (slot + zlib.crc32(company.slug.encode())) % every == 0
