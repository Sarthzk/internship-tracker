from datetime import UTC, datetime, timedelta

import pytest
import respx

from tracker.derive import STALE_AFTER_DAYS
from tracker.http import make_client
from tracker.main import main, run
from tracker.models import Company
from tracker.storage import load_health, load_listings

T0 = datetime(2026, 10, 20, 12, 0, tzinfo=UTC)

GH = "https://boards-api.greenhouse.io/v1/boards/acme/jobs"
LV = "https://api.lever.co/v0/postings/beta"


def companies() -> list[Company]:
    return [
        Company(
            name="Acme",
            slug="acme",
            tier=1,
            ats="greenhouse",
            ats_config={"board_token": "acme"},
            enabled=True,
        ),
        Company(
            name="Beta", slug="beta", tier=1, ats="lever", ats_config={"site": "beta"}, enabled=True
        ),
        Company(
            name="Off", slug="off", tier=1, ats="lever", ats_config={"site": "off"}, enabled=False
        ),
    ]


def gh_jobs(*jobs: tuple[str, str], first_id: int = 100) -> dict:
    return {
        "jobs": [
            {
                "id": first_id + i,
                "title": title,
                "absolute_url": f"https://job-boards.greenhouse.io/acme/jobs/{first_id + i}",
                "location": {"name": location},
            }
            for i, (title, location) in enumerate(jobs)
        ]
    }


async def go(tmp_path, now=T0, **kwargs):
    async with make_client(delay=0, backoff=0) as client:
        return await run(companies(), client, tmp_path, now=now, **kwargs)


async def test_end_to_end_filters_saves_and_survives_one_failure(tmp_path):
    with respx.mock:
        respx.get(GH).respond(
            200,
            json=gh_jobs(
                ("Software Engineer Intern", "Bengaluru, India"),
                ("Software Engineer Intern", "Indianapolis, IN"),
                ("Senior Engineer", "Pune"),
                ("Marketing Intern", "Mumbai"),
            ),
        )
        respx.get(LV).respond(500)
        summary = await go(tmp_path)
    assert summary.ok == ["acme"] and list(summary.failed) == ["beta"]
    listings = load_listings(tmp_path / "listings.json")
    assert [(li.external_id, li.category) for li in listings] == [
        ("100", "swe"),
        ("103", "marketing"),
    ]
    health = load_health(tmp_path / "health.json")
    assert health["acme"].last_count == 4 and health["beta"].consecutive_failures == 1
    assert "off" not in health


async def test_second_run_same_day_changes_nothing(tmp_path):
    jobs = gh_jobs(("Software Engineer Intern", "Pune"))
    with respx.mock:
        respx.get(GH).respond(200, json=jobs)
        respx.get(LV).respond(200, json=[])
        first = await go(tmp_path)
        before = {p.name: p.read_bytes() for p in tmp_path.glob("*.json")}
        second = await go(tmp_path, now=T0 + timedelta(minutes=15))
    assert first.wrote is True and second.wrote is False
    assert second.merge.new_ids == []
    assert {p.name: p.read_bytes() for p in tmp_path.glob("*.json")} == before


async def test_failed_fetch_does_not_close_listings(tmp_path):
    with respx.mock:
        gh = respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(200, json=[])
        await go(tmp_path)
        gh.respond(503)
        for i in range(1, 6):
            summary = await go(tmp_path, now=T0 + timedelta(minutes=15 * i))
    assert "acme" in summary.failed
    [li] = load_listings(tmp_path / "listings.json")
    assert li.status == "open" and li.missed_runs == 0


async def test_listing_closes_after_three_successful_misses(tmp_path):
    with respx.mock:
        gh = respx.get(GH).respond(
            200, json=gh_jobs(("Software Engineer Intern", "Pune"), ("Data Intern", "Pune"))
        )
        respx.get(LV).respond(200, json=[])
        await go(tmp_path)
        gh.respond(200, json=gh_jobs(("Data Intern", "Pune"), first_id=101))
        for i in range(1, 4):
            summary = await go(tmp_path, now=T0 + timedelta(minutes=15 * i))
    by_id = {li.external_id: li for li in load_listings(tmp_path / "listings.json")}
    assert by_id["100"].status == "closed" and by_id["101"].status == "open"
    assert summary.merge.closed_ids == ["greenhouse:acme:100"]


async def test_dry_run_writes_nothing(tmp_path):
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(200, json=[])
        summary = await go(tmp_path, dry_run=True)
    assert len(summary.merge.new_ids) == 1
    assert list(tmp_path.iterdir()) == []


async def test_company_without_fetcher_is_a_recorded_failure(tmp_path):
    custom = Company(name="Cust", slug="cust", tier=1, ats="custom", enabled=True)
    async with make_client(delay=0, backoff=0) as client:
        summary = await run([custom], client, tmp_path, now=T0)
    assert "no fetcher" in summary.failed["cust"]


def test_cli_dry_run_prints_summary(tmp_path, capsys):
    (tmp_path / "companies.yaml").write_text(
        "companies:\n  - {name: Acme, slug: acme, tier: 1, ats: greenhouse,"
        " ats_config: {board_token: acme}, enabled: true}\n"
    )
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        code = main(["run", "--dry-run", "--data-dir", str(tmp_path)])
    out = capsys.readouterr().out
    assert code == 0 and "companies OK: 1" in out and "NEW Acme" in out
    assert not (tmp_path / "listings.json").exists()


# --- Telegram wiring ---


class FakeSender:
    def __init__(self) -> None:
        self.sent: list[str] = []
        self.ok = True

    async def send(self, text: str) -> bool:
        if self.ok:
            self.sent.append(text)
        return self.ok


def old_health(tmp_path) -> None:
    """Pretend both companies were fetched successfully before, so it is not a first run."""
    from tracker.models import HealthRecord
    from tracker.storage import save_health

    save_health(
        tmp_path / "health.json",
        {
            "acme": HealthRecord(company_slug="acme", last_success=T0.date(), last_count=1),
            "beta": HealthRecord(company_slug="beta", last_success=T0.date(), last_count=0),
        },
    )


async def test_new_listing_is_sent_once_and_marked_notified(tmp_path):
    old_health(tmp_path)
    sender = FakeSender()
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(200, json=[])
        first = await go(tmp_path, sender=sender, pause=0)
        second = await go(tmp_path, now=T0 + timedelta(minutes=15), sender=sender, pause=0)
    assert len(sender.sent) == 1 and "Software Engineer Intern" in sender.sent[0]
    assert first.alerts_sent == 1 and second.alerts_sent == 0
    [li] = load_listings(tmp_path / "listings.json")
    assert li.notified is True


def gh_dated(job_id: int, posted: str | None) -> dict:
    jobs = gh_jobs(("Software Engineer Intern", "Pune"), first_id=job_id)
    jobs["jobs"][0]["first_published"] = posted
    return jobs


@pytest.mark.parametrize(
    ("age_days", "sends"), [(STALE_AFTER_DAYS, 1), (STALE_AFTER_DAYS + 1, 0), (None, 1)]
)
async def test_only_listings_over_the_age_limit_are_not_alerted(tmp_path, age_days, sends):
    old_health(tmp_path)
    sender = FakeSender()
    posted = None if age_days is None else str(T0.date() - timedelta(days=age_days))
    with respx.mock:
        respx.get(GH).respond(200, json=gh_dated(100, posted))
        respx.get(LV).respond(200, json=[])
        summary = await go(tmp_path, sender=sender, pause=0)
    assert len(sender.sent) == sends and summary.alerts_pending == 0
    [li] = load_listings(tmp_path / "listings.json")
    assert li.notified is True and li.status == "open"


async def test_old_job_under_a_new_id_is_not_alerted_and_is_kept_open(tmp_path):
    old_health(tmp_path)
    sender = FakeSender()
    posted = str(T0.date() - timedelta(days=200))
    with respx.mock:
        route = respx.get(GH)
        respx.get(LV).respond(200, json=[])
        route.respond(200, json=gh_dated(100, posted))
        await go(tmp_path, sender=sender, pause=0)
        route.respond(200, json=gh_dated(999, posted))  # re-indexed: same job, new id
        second = await go(tmp_path, now=T0 + timedelta(minutes=15), sender=sender, pause=0)
    assert sender.sent == [] and second.merge.new_ids == ["greenhouse:acme:999"]
    assert [li.status for li in load_listings(tmp_path / "listings.json")] == ["open", "open"]


async def test_failed_send_is_retried_next_run(tmp_path):
    old_health(tmp_path)
    sender = FakeSender()
    sender.ok = False
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(200, json=[])
        down = await go(tmp_path, sender=sender, pause=0)
        [li] = load_listings(tmp_path / "listings.json")
        assert li.notified is False and down.alerts_pending == 1
        sender.ok = True
        await go(tmp_path, now=T0 + timedelta(minutes=15), sender=sender, pause=0)
    assert len(sender.sent) == 1
    assert load_listings(tmp_path / "listings.json")[0].notified is True


async def test_no_sender_leaves_listings_unnotified(tmp_path):
    old_health(tmp_path)
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(200, json=[])
        summary = await go(tmp_path, sender=None)
    assert summary.alerts_pending == 1
    assert load_listings(tmp_path / "listings.json")[0].notified is False


async def test_first_fetch_sends_one_summary_not_one_per_listing(tmp_path):
    sender = FakeSender()
    with respx.mock:
        respx.get(GH).respond(
            200,
            json=gh_jobs(("Software Engineer Intern", "Pune"), ("Data Science Intern", "Mumbai")),
        )
        respx.get(LV).respond(200, json=[])
        await go(tmp_path, sender=sender, pause=0)
        await go(tmp_path, now=T0 + timedelta(minutes=15), sender=sender, pause=0)
    assert len(sender.sent) == 1 and "Now tracking 2 companies" in sender.sent[0]
    assert "Acme (2)" in sender.sent[0]
    assert all(li.notified for li in load_listings(tmp_path / "listings.json"))


async def test_company_failing_on_first_try_is_not_a_first_fetch_yet(tmp_path):
    sender = FakeSender()
    with respx.mock:
        gh = respx.get(GH).respond(503)
        respx.get(LV).respond(200, json=[])
        await go(tmp_path, sender=sender, pause=0)
        gh.respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        await go(tmp_path, now=T0 + timedelta(minutes=15), sender=sender, pause=0)
    assert any("Acme (1)" in m for m in sender.sent)


async def test_failing_company_sends_no_telegram_alert(tmp_path):
    old_health(tmp_path)
    sender = FakeSender()
    with respx.mock:
        respx.get(GH).respond(503)
        respx.get(LV).respond(200, json=[])
        for i in range(6):
            await go(tmp_path, now=T0 + timedelta(minutes=15 * i), sender=sender, pause=0)
    assert sender.sent == []  # health is asked for with "health check", not pushed


async def test_dry_run_never_sends(tmp_path):
    sender = FakeSender()
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(200, json=[])
        await go(tmp_path, dry_run=True, sender=sender, pause=0)
    assert sender.sent == []


def test_check_command_prints_counts_and_writes_nothing(tmp_path, capsys):
    (tmp_path / "companies.yaml").write_text(
        "companies:\n  - {name: Acme, slug: acme, tier: 1, ats: greenhouse,"
        " ats_config: {board_token: acme}, enabled: false}\n"
    )
    with respx.mock:
        respx.get(GH).respond(
            200, json=gh_jobs(("Software Engineer Intern", "Pune"), ("Chef", "Pune"))
        )
        code = main(["check", "--companies", "acme", "--data-dir", str(tmp_path)])
    assert code == 0
    assert "OK   acme: 2 postings, 1 India tech internships" in capsys.readouterr().out
    assert [p.name for p in tmp_path.iterdir()] == ["companies.yaml"]


def test_check_command_fails_loudly(tmp_path, capsys):
    (tmp_path / "companies.yaml").write_text(
        "companies:\n  - {name: Acme, slug: acme, tier: 1, ats: greenhouse,"
        " ats_config: {board_token: acme}, enabled: true}\n"
    )
    with respx.mock:
        respx.get(GH).respond(404)
        assert main(["check", "--companies", "acme", "--data-dir", str(tmp_path)]) == 1
    assert main(["check", "--companies", "nope", "--data-dir", str(tmp_path)]) == 2


async def test_new_listings_go_to_the_channel_and_failures_are_not_pushed(tmp_path):
    old_health(tmp_path)
    owner, channel = FakeSender(), FakeSender()
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(500)  # Beta keeps failing: that is an owner-only matter
        for n in range(3):
            await go(
                tmp_path,
                now=T0 + timedelta(minutes=10 * n),
                sender=owner,
                channel=channel,
                pause=0,
            )
    assert len(channel.sent) == 1 and "Software Engineer Intern" in channel.sent[0]
    assert all("Software Engineer Intern" not in text for text in owner.sent)
    assert all("Beta" not in text for text in owner.sent + channel.sent)
    [li] = load_listings(tmp_path / "listings.json")
    assert li.notified is True


async def test_listing_alert_falls_back_to_the_owner_without_a_channel(tmp_path):
    old_health(tmp_path)
    owner = FakeSender()
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(200, json=[])
        await go(tmp_path, sender=owner, pause=0)
    assert len(owner.sent) == 1


async def test_failed_channel_send_keeps_the_listing_for_retry(tmp_path):
    old_health(tmp_path)
    owner, channel = FakeSender(), FakeSender()
    channel.ok = False
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(200, json=[])
        await go(tmp_path, sender=owner, channel=channel, pause=0)
    [li] = load_listings(tmp_path / "listings.json")
    assert li.notified is False and owner.sent == []


def test_channel_test_command_without_secrets_exits_cleanly(monkeypatch, capsys):
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.delenv("TELEGRAM_CHANNEL_ID", raising=False)
    assert main(["channel-test"]) == 2
    assert "not set" in capsys.readouterr().out


async def test_platform_gate_limits_concurrency_and_queue_wait_is_not_timed(monkeypatch):
    """Workday companies are fetched a few at a time. A company that waits for a free slot must
    not time out just because the ones ahead of it were slow."""
    import asyncio

    from tracker import fetchers, main
    from tracker.models import Company

    running = 0
    peak = 0

    async def slow_fetch(company, client):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.1)
        running -= 1
        return []

    monkeypatch.setattr(fetchers, "get_fetcher", lambda company: slow_fetch)
    companies = [
        Company(
            name=f"C{i}",
            slug=f"c{i}",
            tier=2,
            ats="workday",
            enabled=True,
            ats_config={"host": "a.wd1.myworkdayjobs.com", "tenant": "t", "site": "s"},
        )
        for i in range(6)
    ]
    gate = asyncio.Semaphore(2)
    # 6 companies x 0.1 s through 2 slots = 0.3 s in total: longer than the 0.25 s timeout, but
    # each company only needs 0.1 s once it has a slot.
    outcomes = await asyncio.gather(
        *(main.fetch_company(c, None, timeout=0.25, gate=gate) for c in companies)
    )
    assert peak == 2
    assert all(o.error is None for o in outcomes)


def test_workday_is_gated():
    from tracker import main
    from tracker.models import AtsType

    assert main.PLATFORM_CONCURRENCY[AtsType.workday] >= 1
    assert AtsType.workday in main.make_gates()


def test_eightfold_companies_wait_for_a_slot_instead_of_running_their_timeout_in_the_queue():
    from tracker import main
    from tracker.models import AtsType

    assert main.PLATFORM_CONCURRENCY[AtsType.eightfold] == 1
    assert AtsType.eightfold in main.make_gates()


async def test_health_check_message_gets_a_reply_and_is_confirmed(tmp_path):
    import json

    from tracker.main import answer_health_check
    from tracker.models import HealthRecord
    from tracker.notify import TELEGRAM_API, Telegram
    from tracker.storage import save_health

    save_health(
        tmp_path / "health.json",
        {
            "acme": HealthRecord(company_slug="acme", last_success=T0.date()),
            "beta": HealthRecord(
                company_slug="beta", consecutive_failures=4, last_error="HTTP 500"
            ),
        },
    )
    url = f"{TELEGRAM_API}/botT/getUpdates"
    asked = {
        "ok": True,
        "result": [{"update_id": 5, "message": {"chat": {"id": 1}, "text": "health check"}}],
    }
    with respx.mock:
        updates = respx.post(url).mock(
            side_effect=[
                respx.MockResponse(200, json=asked),
                respx.MockResponse(200, json={"ok": True, "result": []}),
            ]
        )
        send = respx.post(f"{TELEGRAM_API}/botT/sendMessage").respond(200, json={"ok": True})
        async with make_client(delay=0, backoff=0) as client:
            await answer_health_check(Telegram(client, "T", "1"), companies(), tmp_path)
    reply = json.loads(send.calls.last.request.content)["text"]
    assert "1 working" in reply and "1 failing" in reply and "• Beta: HTTP 500" in reply
    assert json.loads(updates.calls.last.request.content)["offset"] == 6
