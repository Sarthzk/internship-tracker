"""Orchestration + CLI (python -m tracker)."""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import logging
import os
import re
import zlib
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx

from tracker import enrich as enrichment
from tracker import fetchers, publish, quality, readme, site_export
from tracker.derive import is_non_tech, is_stale
from tracker.descriptions import can_fetch, fetch_description, to_text
from tracker.diff import MergeResult, merge, prune_closed
from tracker.fetchers.base import BlockedError
from tracker.filters import keep
from tracker.guards import find_id_churn
from tracker.health import (
    is_previous_run,
    is_recovery,
    record_fetch,
    run_gap_message,
    should_send_crash_alert,
)
from tracker.http import make_client
from tracker.linkcheck import unexpected
from tracker.models import (
    AtsType,
    Company,
    Listing,
    RawPosting,
    Status,
    load_companies,
)
from tracker.notify import (
    MAX_ALERT_MESSAGES,
    MAX_CHARS,
    Sender,
    Telegram,
    deliver,
    digest_due,
    format_churn,
    format_crash,
    format_daily_digest,
    format_health_check,
    format_held,
    format_recovered,
    format_tracking_started,
    is_health_request,
    plan_alerts,
)
from tracker.readme import BLOCKED_RANK, status_groups
from tracker.schedule import is_due
from tracker.storage import load_health, load_listings, save_health, save_listings
from tracker.validate import MAX_TEXT, DataError, check_files, check_listings

log = logging.getLogger(__name__)

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
GITHUB_API = "https://api.github.com"
FETCH_TIMEOUT = 120.0  # seconds one company may take, including paging and retries
# At most this many companies of a platform are fetched at once. The wait for a free slot does not
# count against FETCH_TIMEOUT, so a long queue never makes the companies at its back time out.
# Workday: its servers answer HTTP 429 to bursts (see tracker.http.PACED_SUFFIXES).
# Eightfold: all its companies already share one request queue (tracker.http.SHARED_HOST_SUFFIXES),
# so one at a time costs no time, and a company waiting in that queue no longer runs its timeout.
# Greenhouse, Lever, Ashby, SmartRecruiters: each serves all its companies from one API host, which
# tracker.http serializes with a 1 s gap, so without a gate the last of ~100 companies would wait
# longer than FETCH_TIMEOUT. Three at a time keeps the host busy and the wait short.
PLATFORM_CONCURRENCY = {
    AtsType.workday: 3,
    AtsType.eightfold: 1,
    AtsType.greenhouse: 3,
    AtsType.lever: 3,
    AtsType.ashby: 3,
    AtsType.smartrecruiters: 3,
    AtsType.keka: 3,
    AtsType.zoho_recruit: 3,
    AtsType.freshteam: 3,
    AtsType.workable: 3,
}


@dataclass
class FetchOutcome:
    company: Company
    postings: list[RawPosting] | None = None
    error: str | None = None
    skipped: bool = False  # not asked: the platform had blocked us too often this run


@dataclass
class RunSummary:
    ok: list[str] = field(default_factory=list)
    failed: dict[str, str] = field(default_factory=dict)
    merge: MergeResult = field(default_factory=lambda: MergeResult(listings=[]))
    wrote: bool = False
    alerts_sent: int = 0  # listings delivered to Telegram this run
    alerts_pending: int = 0  # listings still waiting (no sender, or a send failed)

    @property
    def open_count(self) -> int:
        return sum(1 for li in self.merge.listings if li.status == "open")


# After this many Workday blocks in one run, leave Workday alone until the next run.
WORKDAY_BLOCK_LIMIT = 3


def make_gates() -> dict[AtsType, asyncio.Semaphore]:
    return {ats: asyncio.Semaphore(n) for ats, n in PLATFORM_CONCURRENCY.items()}


async def fetch_company(
    company: Company,
    client: httpx.AsyncClient,
    timeout: float = FETCH_TIMEOUT,
    gate: asyncio.Semaphore | None = None,
    blocked: list[str] | None = None,
) -> FetchOutcome:
    """Never raises: one company failing must not crash the run.

    A company that takes longer than `timeout` seconds counts as failed, so one stuck site
    cannot use up the whole run's time limit."""
    fetch = fetchers.get_fetcher(company)
    if fetch is None:
        return FetchOutcome(company, error=f"no fetcher for ats={company.ats}")
    try:
        async with gate or contextlib.nullcontext():
            if blocked is not None and len(blocked) >= WORKDAY_BLOCK_LIMIT:
                return FetchOutcome(company, skipped=True)
            postings = await asyncio.wait_for(fetch(company, client), timeout)
        return FetchOutcome(company, postings=postings)
    except TimeoutError:
        return FetchOutcome(company, error=f"TimeoutError: no answer within {timeout:.0f}s")
    except Exception as exc:  # noqa: BLE001 - deliberately broad, see docstring
        if blocked is not None and isinstance(exc, BlockedError):
            blocked.append(company.slug)
        # Message only: httpx errors can embed request URLs.
        return FetchOutcome(company, error=f"{type(exc).__name__}: {exc}"[:300])


def _title_in(title: str, patterns: Sequence[str]) -> bool:
    return any(re.search(pattern, title, re.IGNORECASE) for pattern in patterns)


def build_listings(
    company: Company,
    postings: list[RawPosting],
    now: datetime,
    malformed: set[str] | None = None,
) -> list[Listing]:
    """Filter to India internships and turn them into (not yet merged) Listings.

    The ids of postings dropped as malformed are added to `malformed` (if given): they are still
    on the site, so the merge must not count them as gone."""
    listings: dict[str, Listing] = {}
    for posting in postings:
        if _title_in(posting.title, company.exclude_titles):
            continue
        category = keep(posting, non_tech=_title_in(posting.title, company.non_tech_titles))
        if category is None:
            continue
        # One malformed posting must not stop the whole run at the data check: drop it here.
        texts = [posting.title, *posting.locations]
        if not posting.url.startswith("https://") or any(
            len(text) > MAX_TEXT or URL_IN_TEXT.search(text) for text in texts
        ):
            log.warning("%s: dropped a malformed posting (%s)", company.slug, posting.external_id)
            if malformed is not None:
                malformed.add(Listing.make_id(posting.source, company.slug, posting.external_id))
            continue
        listing_id = Listing.make_id(posting.source, company.slug, posting.external_id)
        listings[listing_id] = Listing(
            id=listing_id,
            company=company.name,
            company_slug=company.slug,
            title=posting.title,
            category=category,
            locations=posting.locations,
            is_remote=posting.is_remote,
            url=posting.url,
            source=posting.source,
            external_id=posting.external_id,
            date_posted=posting.date_posted,
            first_seen=now,
            last_seen=now.date(),
        )
    return list(listings.values())


async def run(
    companies: Sequence[Company],
    client: httpx.AsyncClient,
    data_dir: Path,
    *,
    dry_run: bool = False,
    now: datetime | None = None,
    sender: Sender | None = None,
    pause: float = 2.0,
    channel: Sender | None = None,
    enricher: tuple[enrichment.Completer, str, int] | None = None,
) -> RunSummary:
    now = now or datetime.now(UTC)
    enabled = [c for c in companies if c.enabled]
    listings_path, health_path = data_dir / "listings.json", data_dir / "health.json"
    existing = load_listings(listings_path)
    posted = {li.company_slug for li in existing}
    # The others are left untouched this run.
    due = [c for c in enabled if is_due(c, now, has_listings=c.slug in posted)]
    # A different order each run, so an early stop does not always skip the same companies.
    due.sort(key=lambda c: zlib.crc32(f"{c.slug}{now:%d%H%M}".encode()))
    gates = make_gates()
    blocked: list[str] = []  # Workday companies blocked in this run
    outcomes = await asyncio.gather(
        *(
            fetch_company(
                c,
                client,
                gate=gates.get(c.ats),
                blocked=blocked if c.ats == AtsType.workday else None,
            )
            for c in due
        )
    )
    skipped = [o for o in outcomes if o.skipped]
    if skipped:
        log.warning("workday: %d blocked, %d left for the next run", len(blocked), len(skipped))
    outcomes = [o for o in outcomes if not o.skipped]  # as if not due: nothing is recorded

    health = load_health(health_path)
    summary = RunSummary()
    fetched: dict[str, list[Listing]] = {}
    succeeded: dict[str, bool] = {}
    first_fetch: set[str] = set()  # companies fetched successfully for the very first time
    inline: dict[str, str] = {}  # descriptions that came with the job list (in memory only)
    malformed: set[str] = set()  # on the site, but dropped as malformed: not "missing"

    for outcome in outcomes:
        slug = outcome.company.slug
        count = None if outcome.postings is None else len(outcome.postings)
        previous = health.get(slug)
        record, ok = record_fetch(previous, slug, count=count, error=outcome.error, now=now)
        health[slug] = record
        succeeded[slug] = ok
        if ok and (previous is None or previous.last_success is None):
            first_fetch.add(slug)
        if ok and outcome.postings is not None:
            fetched[slug] = build_listings(outcome.company, outcome.postings, now, malformed)
            for posting in outcome.postings:
                if posting.description:
                    inline[Listing.make_id(posting.source, slug, posting.external_id)] = to_text(
                        posting.description
                    )
            summary.ok.append(slug)
        else:
            summary.failed[slug] = record.last_error or "unknown error"
            log.warning("%s: fetch failed: %s", slug, record.last_error)

    summary.merge = merge(existing, fetched, succeeded, now, unchanged=malformed)
    summary.merge.listings = prune_closed(summary.merge.listings, now)
    errors, _ = check_listings(summary.merge.listings, {c.slug for c in companies})
    if errors:  # before anything is sent or saved
        raise DataError("; ".join(errors[:5]))
    if not dry_run:
        if enricher is not None:
            await _enrich(summary.merge.listings, enabled, inline, client, enricher)
        await _notify(summary, enabled, first_fetch, sender, pause, channel, now)
        changed = save_listings(listings_path, summary.merge.listings)
        changed |= save_health(health_path, health)
        summary.wrote = changed
    return summary


# A web address inside a title or location would turn into a live link on GitHub: never genuine.
URL_IN_TEXT = re.compile(r"https?://|www\.", re.IGNORECASE)
CHANNEL_DAILY_CAP = 30  # public channel alerts per 24 h; a flood beyond that goes to the owner
BULK_FIRST_FETCH = 5  # a company's earliest batch this big is its first fetch, not alerts
ENRICH_TIMEOUT = 150  # seconds for the whole step; whatever is done by then is kept


def alerts_sent_since(listings: Sequence[Listing], since: datetime, silent: set[str]) -> int:
    """How many listings were really announced since `since`, for the channel's daily cap.

    `notified` is also set, without any alert, for non-tech listings, a company's first fetch and
    listings held back as a site change, and those must not use up the cap. This run's are in `silent`. The
    first-fetch batches of earlier runs are recognised as a company's earliest batch of
    BULK_FIRST_FETCH or more listings first seen at the same moment. Later batches of that size
    are real alerts (a flood) and do count."""
    earliest: dict[str, datetime] = {}
    for li in listings:
        earliest[li.company_slug] = min(li.first_seen, earliest.get(li.company_slug, li.first_seen))
    recent = [
        li
        for li in listings
        if li.notified
        and li.first_seen >= since
        and li.id not in silent
        and not is_non_tech(li)
        and not is_stale(li, li.first_seen.date())
    ]
    batch = Counter((li.company_slug, li.first_seen) for li in recent)
    return sum(
        1
        for li in recent
        if not (
            li.first_seen == earliest[li.company_slug]
            and batch[(li.company_slug, li.first_seen)] >= BULK_FIRST_FETCH
        )
    )


async def _enrich(
    listings: list[Listing],
    companies: Sequence[Company],
    inline: Mapping[str, str],
    client: httpx.AsyncClient,
    enricher: tuple[enrichment.Completer, str, int],
) -> None:
    """Add batch / duration / stipend to open listings that have none. Never raises."""
    completer, model, cap = enricher
    by_slug = {c.slug: c for c in companies}
    candidates = [
        li
        for li in listings
        if enrichment.needs_enrichment(li)
        and li.company_slug in by_slug
        and (li.id in inline or can_fetch(li))
    ]
    # Listings not yet announced first, so alerts carry the details; then the newest.
    candidates.sort(key=lambda li: (li.notified, -li.first_seen.timestamp()))

    async def describe(listing: Listing) -> str | None:
        return inline.get(listing.id) or await fetch_description(
            listing, by_slug[listing.company_slug], client
        )

    try:
        done = await asyncio.wait_for(
            enrichment.enrich_new(completer, model, candidates, describe, max_per_run=cap),
            ENRICH_TIMEOUT,
        )
        log.info("enriched %d listing(s)", done)
    except TimeoutError:
        log.warning("enrichment stopped after %d s; the rest continues next run", ENRICH_TIMEOUT)


async def _notify(
    summary: RunSummary,
    enabled: Sequence[Company],
    first_fetch: set[str],
    sender: Sender | None,
    pause: float,
    channel: Sender | None = None,
    now: datetime | None = None,
) -> None:
    """Send Telegram alerts and record `notified` before the data is saved.

    New-listing alerts go to the public channel when there is one, otherwise to the owner. Everything
    about how the tracker itself is doing (health, summaries, churn) goes only to the owner."""
    listings = summary.merge.listings
    names = {c.slug: c.name for c in enabled}

    silent: set[str] = set()  # marked notified without an alert: must not use up the channel cap

    # A company seen for the first time gets one summary instead of one message per listing.
    if first_fetch:
        counts = {names[s]: 0 for s in first_fetch}
        for li in listings:
            if li.company_slug in first_fetch and li.status == Status.open and not li.notified:
                li.notified = True
                silent.add(li.id)
                counts[li.company] += 1
        if sender is not None and not await sender.send(format_tracking_started(counts)):
            log.warning("could not send the 'now tracking' summary")

    # Listings replaced wholesale (ids changed) are not alerts; tell the owner once instead.
    churn = find_id_churn(summary.merge, first_fetch)
    if churn:
        held = {listing_id for ids, _ in churn.values() for listing_id in ids}
        silent |= held
        for li in listings:
            if li.id in held:
                li.notified = True
        report = {names.get(slug, slug): (len(ids), gone) for slug, (ids, gone) in churn.items()}
        if sender is not None and not await sender.send(format_churn(report)):
            log.warning("could not send the 'possible site change' message")

    # The channel is for fresh tech internships. The rest are stored but never alerted.
    today = (now or datetime.now(UTC)).date()
    for li in listings:
        if (is_non_tech(li) or is_stale(li, today)) and not li.notified:
            li.notified = True
            silent.add(li.id)

    pending = [li for li in listings if li.status == Status.open and not li.notified]

    # A link to a host we do not expect for that company is never posted; the owner reviews it.
    held = unexpected(pending, {c.slug: c for c in enabled})
    if held:
        held_ids = {li.id for li in held}
        pending = [li for li in pending if li.id not in held_ids]
        fresh = [li for li in held if li.id in summary.merge.new_ids]  # tell the owner once
        if fresh and sender is not None and not await sender.send(format_held(fresh)):
            log.warning("could not send the 'held for review' message")

    # The public channel gets at most CHANNEL_DAILY_CAP alerts a day; the rest go to the owner.
    to_channel: list[Listing] = []
    if channel is not None:
        since = (now or datetime.now(UTC)) - timedelta(hours=24)
        recent = alerts_sent_since(listings, since, silent)
        room = max(CHANNEL_DAILY_CAP - recent, 0)
        to_channel, pending = pending[:room], pending[room:]
        if pending:
            log.warning("channel daily cap reached: %d alert(s) go to the owner", len(pending))

    delivered: set[str] = set()
    sent_to = [(channel, to_channel), (sender, pending)]
    for destination, batch in sent_to:
        if destination is None or not batch:
            continue
        # At most MAX_ALERT_MESSAGES per run; the rest stay un-notified and go out next run.
        delivered |= await deliver(destination, plan_alerts(batch)[:MAX_ALERT_MESSAGES], pause)
    waiting = to_channel + pending + held
    for li in waiting:
        if li.id in delivered:
            li.notified = True
    summary.alerts_sent = len(delivered)
    summary.alerts_pending = len(waiting) - len(delivered)


def print_summary(summary: RunSummary, dry_run: bool) -> None:
    prefix = "[dry run] " if dry_run else ""
    print(f"{prefix}companies OK: {len(summary.ok)}, failed: {len(summary.failed)}")
    for slug, error in sorted(summary.failed.items()):
        print(f"  FAILED {slug}: {error}")
    print(
        f"{prefix}new: {len(summary.merge.new_ids)}, closed: {len(summary.merge.closed_ids)}, "
        f"reopened: {len(summary.merge.reopened_ids)}, total open: {summary.open_count}"
    )
    if not dry_run:
        print(f"Telegram: {summary.alerts_sent} sent, {summary.alerts_pending} waiting")
    by_id = {li.id: li for li in summary.merge.listings}
    for listing_id in summary.merge.new_ids:
        li = by_id[listing_id]
        print(f"  NEW {li.company}: {li.title} ({'; '.join(li.locations)}) {li.url}")


@dataclass
class PreviousRun:
    started: datetime
    conclusion: str | None  # "success", "failure", "cancelled", ...
    number: int | None = None  # the workflow's sequential run number


async def previous_run(
    client: httpx.AsyncClient, env: Mapping[str, str] | None = None
) -> PreviousRun | None:
    """The last finished scrape run other than this one, from the GitHub API.

    Only works inside GitHub Actions (GITHUB_TOKEN, GITHUB_REPOSITORY); returns None otherwise or
    on any error, since a missing check must never break a run."""
    env = os.environ if env is None else env
    token, repo = env.get("GITHUB_TOKEN", ""), env.get("GITHUB_REPOSITORY", "")
    if not token or not repo:
        return None
    try:
        response = await client.get(
            f"{GITHUB_API}/repos/{repo}/actions/workflows/scrape.yml/runs",
            params={"status": "completed", "per_page": 5},
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )
        response.raise_for_status()
        runs = response.json()["workflow_runs"]
        this_run = env.get("GITHUB_RUN_ID", "")
        for run in runs:
            if str(run["id"]) != this_run:
                started = datetime.fromisoformat(run["run_started_at"])
                return PreviousRun(started, run.get("conclusion"), run.get("run_number"))
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        log.warning("could not look up the previous run: %s", type(exc).__name__)
    return None


def digest_text(summary: RunSummary, companies: Sequence[Company], now: datetime) -> str:
    """The 9 AM message built from this run's results."""
    names = {c.slug: c.name for c in companies}
    failing = {names.get(slug, slug): error for slug, error in summary.failed.items()}
    since = now - timedelta(hours=24)
    new_last_day = sum(
        1 for li in summary.merge.listings if li.status == Status.open and li.first_seen >= since
    )
    enabled = sum(1 for c in companies if c.enabled)
    data_line = quality.digest_line(quality.measure(summary.merge.listings))
    return format_daily_digest(enabled, failing, summary.open_count, new_last_day, data_line)


async def answer_health_check(
    telegram: Telegram, companies: Sequence[Company], data_dir: Path
) -> None:
    """Reply to a "health check" the owner texted the bot. Asked again next run if the reply fails."""
    texts, offset = await telegram.owner_messages()
    if offset is None:
        return
    if any(is_health_request(text) for text in texts):
        health = load_health(data_dir / "health.json")
        groups = status_groups(companies, health)
        counts = {
            "ok": len(groups.get(1, [])),
            "blocked": len(groups.get(BLOCKED_RANK, [])),
            "failing": len(groups.get(0, [])),
            "waiting": len(groups.get(2, [])),
            "not_tracked": len(groups.get(3, [])),
        }
        failing = {c.name: health[c.slug].last_error or "" for c in groups.get(0, [])}
        if not await telegram.send(format_health_check(counts, failing)):
            return
    await telegram.confirm(offset)


def _this_run_number() -> int | None:
    value = os.environ.get("GITHUB_RUN_NUMBER", "")
    return int(value) if value.isdigit() else None


async def _run_cli(dry_run: bool, data_dir: Path) -> int:
    companies = load_companies(data_dir / "companies.yaml")
    async with make_client() as client:
        sender = None if dry_run else Telegram.from_env(client)
        channel = None if dry_run else Telegram.channel_from_env(client)
        previous = await previous_run(client) if sender is not None else None
        if previous is not None and not is_previous_run(previous.number, _this_run_number()):
            log.warning("ignoring the previous-run lookup: it is not the run right before this one")
            previous = None
        conclusion = previous.conclusion if previous else None
        if sender is not None:
            event = os.environ.get("GITHUB_EVENT_NAME", "unknown")
            gap = run_gap_message(previous.started if previous else None, datetime.now(UTC), event)
            if gap:
                await sender.send(gap)
        try:
            summary = await run(
                companies,
                client,
                data_dir,
                dry_run=dry_run,
                sender=sender,
                channel=channel,
                enricher=None if dry_run else enrichment.from_env(),
            )
        except Exception as exc:
            # Only the first failed run alerts; while it keeps failing, stay quiet.
            if sender is not None and should_send_crash_alert(conclusion):
                await sender.send(format_crash(exc))
            raise
        if sender is not None:
            now = datetime.now(UTC)
            if is_recovery(conclusion):
                await sender.send(format_recovered())
            if digest_due(now, previous.started if previous else None):
                await sender.send(digest_text(summary, companies, now))
            if isinstance(sender, Telegram):
                await answer_health_check(sender, companies, data_dir)
    print_summary(summary, dry_run)
    return 0


async def _check_cli(slugs: list[str], data_dir: Path) -> int:
    """Fetch the named companies (enabled or not) and print counts. Saves and sends nothing.

    Used by the cloud-check workflow to see whether a site answers from GitHub's servers.
    """
    companies = {c.slug: c for c in load_companies(data_dir / "companies.yaml")}
    unknown = [s for s in slugs if s not in companies]
    if unknown:
        print(f"unknown company slugs: {', '.join(unknown)}")
        return 2
    async with make_client() as client:
        gates = make_gates()
        outcomes = await asyncio.gather(
            *(fetch_company(companies[s], client, gate=gates.get(companies[s].ats)) for s in slugs)
        )
    failed = 0
    for outcome in outcomes:
        c = outcome.company
        if outcome.postings is None:
            failed += 1
            print(f"FAIL {c.slug}: {outcome.error}")
            continue
        kept = [p for p in outcome.postings if keep(p) is not None]
        print(
            f"OK   {c.slug}: {len(outcome.postings)} postings, {len(kept)} India tech internships"
        )
    return 1 if failed else 0


async def _channel_test_cli() -> int:
    """Send one message to the public channel: CHANNEL_MESSAGE if set (an announcement from the
    owner), otherwise a test message proving the bot can post there."""
    text = os.environ.get("CHANNEL_MESSAGE", "").strip()
    async with make_client() as client:
        channel = Telegram.channel_from_env(client)
        if channel is None:
            print("TELEGRAM_BOT_TOKEN / TELEGRAM_CHANNEL_ID are not set")
            return 2
        ok = await channel.send(
            text[:MAX_CHARS] or "✅ Connected. New India tech internships will be posted here."
        )
    print("channel message sent" if ok else "channel message FAILED (is the bot an admin?)")
    return 0 if ok else 1


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="tracker", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    run_parser = sub.add_parser("run", help="fetch, filter, diff and save")
    run_parser.add_argument("--dry-run", action="store_true", help="do not write any files")
    run_parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    check_parser = sub.add_parser("check", help="fetch some companies and print counts only")
    check_parser.add_argument("--companies", required=True, help="comma-separated company slugs")
    check_parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    validate_parser = sub.add_parser("validate", help="check the data files; exit 1 on errors")
    validate_parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    channel_parser = sub.add_parser(
        "channel-test", help="send one test message to the public channel"
    )
    quality_parser = sub.add_parser("quality", help="how complete category/batch/term/city are")
    quality_parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    publish_parser = sub.add_parser("publish", help="send site.json + health to the website")
    publish_parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    site_parser = sub.add_parser("site", help="regenerate data/site.json for the website")
    site_parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    readme_parser = sub.add_parser("readme", help="regenerate README.md and README-archive.md")
    readme_parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    for p in (
        run_parser,
        check_parser,
        readme_parser,
        validate_parser,
        channel_parser,
        quality_parser,
        site_parser,
        publish_parser,
    ):
        p.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args(argv)

    logging.basicConfig(
        level=logging.INFO if args.verbose else logging.WARNING,
        format="%(levelname)s %(name)s: %(message)s",
    )
    # httpx logs every request URL at INFO, and Telegram URLs contain the bot token.
    for noisy in ("httpx", "httpcore"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    if args.command == "channel-test":
        return asyncio.run(_channel_test_cli())
    if args.command == "validate":
        errors, warnings = check_files(args.data_dir)
        for line in warnings:
            print(f"warning: {line}")
        for line in errors:
            print(f"ERROR: {line}")
        print("data OK" if not errors else f"{len(errors)} error(s)")
        return 1 if errors else 0
    if args.command == "publish":
        return asyncio.run(publish.run_cli(args.data_dir))
    if args.command == "quality":
        print(quality.report(quality.measure(load_listings(args.data_dir / "listings.json"))))
        return 0
    if args.command == "site":
        changed = site_export.generate(args.data_dir, datetime.now(UTC))
        print("site.json updated." if changed else "site.json already up to date.")
        return 0
    if args.command == "readme":
        changed = readme.generate(args.data_dir, args.data_dir.parent)
        print("README updated." if changed else "README already up to date.")
        return 0
    if args.command == "check":
        slugs = [s.strip() for s in args.companies.split(",") if s.strip()]
        return asyncio.run(_check_cli(slugs, args.data_dir))
    return asyncio.run(_run_cli(args.dry_run, args.data_dir))
