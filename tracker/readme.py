"""README, archive and status page generation.

Everything here is a pure function of the listings and `now`, so a quiet run reproduces the
same text. The only things that change without a real change are the "last updated" date and
the Age column, both at most once a day.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path

from tracker.derive import effective_category, is_non_tech, is_stale, is_unchecked
from tracker.health import is_verifying_drop
from tracker.linkcheck import unexpected
from tracker.models import Category, Company, HealthRecord, Listing, Status, Term, load_companies
from tracker.storage import load_health, load_listings

START = "<!-- LISTINGS:START -->"
END = "<!-- LISTINGS:END -->"
ARCHIVE_DAYS = 90
IST = timezone(timedelta(hours=5, minutes=30))
MAX_LOCATIONS = 3
NONE = "—"

HEADINGS: dict[Category, str] = {
    Category.swe: "Software Engineering",
    Category.data_ml: "Data & ML",
    Category.quant: "Quant & Trading",
    Category.hardware: "Hardware & Silicon",
    Category.product: "Product",
    Category.core: "Core Engineering",
    Category.other: "Other",
}

_ESCAPES = str.maketrans(
    {
        "\\": "\\\\",
        "|": "\\|",
        "`": "\\`",
        "*": "\\*",
        "_": "\\_",
        "<": "&lt;",
        ">": "&gt;",
        "[": "\\[",
        "]": "\\]",
        "\n": " ",
        "\r": " ",
    }
)


def cell(text: object) -> str:
    """Text safe to put inside a markdown table cell."""
    return " ".join(str(text).translate(_ESCAPES).split()) or NONE


def link(url: str) -> str:
    """`[Apply](url)` with the characters that would end the link target percent-encoded."""
    target = url.replace(" ", "%20").replace("(", "%28").replace(")", "%29")
    return f"[Apply]({target})"


def _location(listing: Listing) -> str:
    unique = list(dict.fromkeys(listing.locations))
    places = unique[:MAX_LOCATIONS]
    text = "; ".join(places)
    extra = len(unique) - len(places)
    if extra > 0:
        text += f" +{extra} more"
    if listing.is_remote and "remote" not in text.lower():
        text = f"{text} (Remote)" if text else "Remote"
    return cell(text)


def _batch(listing: Listing) -> str:
    batches = listing.enrichment.eligible_batches if listing.enrichment else None
    return cell(", ".join(str(b) for b in batches)) if batches else NONE


def _duration(listing: Listing) -> str:
    months = listing.enrichment.duration_months if listing.enrichment else None
    return f"{months} mo" if months else NONE


_SEASON_YEAR = re.compile(r"\b(summer|winter|spring|fall|autumn)\W{0,3}(20\d\d)\b", re.IGNORECASE)
_YEAR = re.compile(r"(?<!\d)(202\d)(?!\d)")
_TERM_NAMES = {Term.summer: "Summer", Term.winter: "Winter", Term.six_month: "6 months"}
MAX_DEGREE = 60


def _term(listing: Listing) -> str:
    """The season and year the title states ("Summer 2027"), else what the posting text states."""
    match = _SEASON_YEAR.search(listing.title)
    if match:
        return f"{match.group(1).capitalize()} {match.group(2)}"
    term = listing.enrichment.term if listing.enrichment else Term.unknown
    year = _YEAR.search(listing.title)
    if term in _TERM_NAMES:
        return f"{_TERM_NAMES[term]} {year.group(1)}" if year else _TERM_NAMES[term]
    return year.group(1) if year else NONE


def _role(listing: Listing) -> str:
    """The title, with the required degree in small text under it when the posting states one."""
    degree = listing.enrichment.degree if listing.enrichment else None
    if not degree:
        return cell(listing.title)
    short = degree if len(degree) <= MAX_DEGREE else degree[: MAX_DEGREE - 1].rstrip() + "…"
    return f"{cell(listing.title)}<br><sub>🎓 {cell(short)}</sub>"


def _company(listing: Listing, tags: Mapping[str, str]) -> str:
    """The company name, with its kind (Startup, Fintech, ...) in small text under it."""
    tag = tags.get(listing.company_slug)
    return f"{cell(listing.company)}<br><sub>{cell(tag)}</sub>" if tag else cell(listing.company)


def _local(moment: datetime) -> date:
    return moment.astimezone(IST).date()


def _posted(listing: Listing) -> date:
    return listing.date_posted or _local(listing.first_seen)


def _age(listing: Listing, today: date) -> str:
    flag = " ⚠️" if is_stale(listing, today) else ""
    return f"{max(0, (today - _posted(listing)).days)}d{flag}"


def _count(n: int, singular: str, plural: str | None = None) -> str:
    return f"{n} {singular if n == 1 else plural or singular + 's'}"


def _table(rows: list[str], header: str) -> list[str]:
    columns = header.count("|") - 1
    return [header, "|" + "---|" * columns, *rows]


OPEN_HEADER = "| Company | Role | Location | Term | Batch | Duration | Apply | Age |"
ARCHIVE_HEADER = "| Company | Role | Location | Term | Batch | Duration | Apply | Posted | Closed |"


def render_listings(
    listings: Iterable[Listing], now: datetime, tags: Mapping[str, str] | None = None
) -> str:
    """The generated section (without the markers): summary line plus one table per category."""
    today = _local(now)
    tags = tags or {}
    open_listings = [li for li in listings if li.status == Status.open]
    companies = len({li.company_slug for li in open_listings})
    lines = [
        (
            f"**{_count(len(open_listings), 'open internship')}** across "
            f"{_count(companies, 'company', 'companies')} "
            f"· Last updated: {today.isoformat()} (IST)"
        ),
        "",
    ]
    if not open_listings:
        lines.append("No open internships right now. Check back soon.")
    for category, heading in HEADINGS.items():
        group = [li for li in open_listings if effective_category(li) == category]
        if not group:
            continue
        group.sort(key=lambda li: (-_posted(li).toordinal(), li.company, li.title, li.id))
        rows = [
            f"| {_company(li, tags)} | {_role(li)} | {_location(li)} | {_term(li)} | "
            f"{_batch(li)} | {_duration(li)} | {link(li.url)} | {_age(li, today)} |"
            for li in group
        ]
        lines += [f"### {heading} ({len(group)})", "", *_table(rows, OPEN_HEADER), ""]
    return "\n".join(lines).rstrip() + "\n"


def render_archive(
    listings: Iterable[Listing], now: datetime, tags: Mapping[str, str] | None = None
) -> str:
    """The whole README-archive.md: listings closed in the last ARCHIVE_DAYS days."""
    tags = tags or {}
    cutoff = now - timedelta(days=ARCHIVE_DAYS)
    closed = [
        li
        for li in listings
        if li.status == Status.closed and li.closed_at is not None and li.closed_at >= cutoff
    ]
    closed.sort(key=lambda li: (-(li.closed_at or now).timestamp(), li.company, li.id))
    lines = [
        "# Closed internships (last 90 days)",
        "",
        (
            "Listings that are no longer on the company's career page. "
            "[Back to the open internships](README.md)."
        ),
        "",
        f"**{len(closed)} closed** · Last updated: {_local(now).isoformat()} (IST)",
        "",
    ]
    if closed:
        rows = [
            f"| {_company(li, tags)} | {_role(li)} | {_location(li)} | {_term(li)} | "
            f"{_batch(li)} | {_duration(li)} | {link(li.url)} | {_posted(li).isoformat()} | "
            f"{_local(li.closed_at or now).isoformat()} |"
            for li in closed
        ]
        lines += _table(rows, ARCHIVE_HEADER)
    else:
        lines.append("Nothing closed in the last 90 days.")
    return "\n".join(lines).rstrip() + "\n"


STATUS_HEADER = "| Company | Platform | Status | Last success | Open internships |"
BLOCKED_PREFIX = "BlockedError: "  # how a BlockedError is recorded in HealthRecord.last_error
BLOCKED_RANK = 0.5  # sorts after failing, before OK; counted as tracked but not as failing


def _status(company: Company, record: HealthRecord | None) -> tuple[int, str]:
    """(sort rank, text): failing companies first, then OK, waiting, and not tracked."""
    if not company.enabled:
        return 3, "⏸ not tracked"
    if record is None or record.last_success is None and record.consecutive_failures == 0:
        return 2, "⏳ waiting for the first run"
    if record.consecutive_failures and is_verifying_drop(record):
        return 1, "🔍 verifying a drop in postings"
    if record.consecutive_failures and (record.last_error or "").startswith(BLOCKED_PREFIX):
        return BLOCKED_RANK, "🛡️ blocked by the site's bot protection, will retry"
    if record.consecutive_failures:
        runs = _count(record.consecutive_failures, "run")
        reason = f": {cell(record.last_error)[:70]}" if record.last_error else ""
        return 0, f"⚠️ failing for {runs}{reason}"
    return 1, "✅ OK"


def status_groups(
    companies: Iterable[Company], health: dict[str, HealthRecord]
) -> dict[float, list[Company]]:
    """Companies by status rank: 0 failing, BLOCKED_RANK blocked, 1 OK, 2 waiting, 3 not tracked."""
    groups: dict[float, list[Company]] = {}
    for company in companies:
        groups.setdefault(_status(company, health.get(company.slug))[0], []).append(company)
    return groups


def render_status(
    companies: Iterable[Company],
    health: dict[str, HealthRecord],
    listings: Iterable[Listing],
    now: datetime,
) -> str:
    """The whole STATUS.md: one row per company, so anyone can see what is being watched."""
    open_by_company = Counter(li.company_slug for li in listings if li.status == Status.open)
    rows = []
    for company in companies:
        rank, text = _status(company, health.get(company.slug))
        record = health.get(company.slug)
        last = record.last_success.isoformat() if record and record.last_success else NONE
        rows.append(
            (
                (rank, company.tier, company.name.lower()),
                (
                    f"| {cell(company.name)} | {company.ats} | {text} | {last} | "
                    f"{open_by_company[company.slug]} |"
                ),
            )
        )
    rows.sort(key=lambda row: row[0])
    ranks = Counter(key[0] for key, _ in rows)
    blocked = ranks[BLOCKED_RANK]
    tracked = ranks[0] + ranks[BLOCKED_RANK] + ranks[1] + ranks[2]
    blocked_note = f" · {blocked} blocked by site protection" if blocked else ""
    lines = [
        "# Tracker status",
        "",
        (
            "Live health of every company the tracker watches, refreshed on each run. "
            "[Back to the open internships](README.md)."
        ),
        "",
        (
            f"**{tracked} companies tracked** · {ranks[1]} OK · "
            f"{ranks[0]} failing{blocked_note} · {ranks[3]} not tracked "
            f"· Last updated: {_local(now).isoformat()} (IST)"
        ),
        "",
        *_table([row for _, row in rows], STATUS_HEADER),
    ]
    return "\n".join(lines) + "\n"


def replace_section(readme: str, section: str) -> str:
    """Put `section` between the markers, leaving every other character of `readme` alone.

    A README without markers gets them appended, so hand-written text is never lost."""
    block = f"{START}\n{section}{END}"
    start, end = readme.find(START), readme.find(END)
    if start == -1 or end == -1 or end < start:
        return readme.rstrip("\n") + f"\n\n{block}\n"
    return readme[:start] + block + readme[end + len(END) :]


def write_if_changed(path: Path, text: str) -> bool:
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    path.write_text(text, encoding="utf-8")
    return True


def generate(data_dir: Path, root: Path, now: datetime | None = None) -> bool:
    """Regenerate README.md (generated section only) and README-archive.md. True if changed."""
    now = now or datetime.now(UTC)
    listings = [li for li in load_listings(data_dir / "listings.json") if not is_non_tech(li)]
    companies_path = data_dir / "companies.yaml"
    companies = load_companies(companies_path) if companies_path.exists() else None
    tags = {c.slug: c.tag for c in companies or [] if c.tag}
    if companies is not None:
        # Links held for review (unexpected host) are not published here either.
        by_slug = {c.slug: c for c in companies}
        held = {li.id for li in unexpected(listings, by_slug)}
        listings = [li for li in listings if li.id not in held and not is_unchecked(li, by_slug)]
    readme_path = root / "README.md"
    current = readme_path.read_text(encoding="utf-8") if readme_path.exists() else ""
    changed = write_if_changed(
        readme_path, replace_section(current, render_listings(listings, now, tags))
    )
    changed |= write_if_changed(root / "README-archive.md", render_archive(listings, now, tags))
    if companies is not None:
        status = render_status(companies, load_health(data_dir / "health.json"), listings, now)
        changed |= write_if_changed(root / "STATUS.md", status)
    return changed
