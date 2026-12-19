import json
import logging
from datetime import UTC, datetime

import httpx
import respx

from tracker.http import make_client
from tracker.models import Listing
from tracker.notify import (
    COMBINE_AT,
    TELEGRAM_API,
    Alert,
    Telegram,
    deliver,
    format_health_check,
    format_listing,
    format_tracking_started,
    is_health_request,
    plan_alerts,
)

NOW = datetime(2026, 10, 20, 12, 0, tzinfo=UTC)
TOKEN = "123456:s3cr3t-token"
CHAT = "987654321"
SEND_URL = f"{TELEGRAM_API}/bot{TOKEN}/sendMessage"


class FakeSender:
    def __init__(self, fail_from: int | None = None) -> None:
        self.sent: list[str] = []
        self.fail_from = fail_from

    async def send(self, text: str) -> bool:
        if self.fail_from is not None and len(self.sent) >= self.fail_from:
            return False
        self.sent.append(text)
        return True


def listing(n: int = 1, company: str = "Acme", **overrides) -> Listing:
    data = {
        "id": f"lever:acme:{n}",
        "company": company,
        "company_slug": "acme",
        "title": f"Software Engineer Intern {n}",
        "category": "swe",
        "locations": ["Bengaluru", "Pune"],
        "is_remote": False,
        "url": f"https://example.com/{n}",
        "source": "lever",
        "external_id": str(n),
        "first_seen": NOW,
        "last_seen": NOW.date(),
    }
    data.update(overrides)
    return Listing.model_validate(data)


# --- message planning ---


def test_format_listing():
    text = format_listing(listing())
    assert "Acme: Software Engineer Intern 1" in text
    assert "Bengaluru; Pune" in text and "https://example.com/1" in text


def test_few_listings_get_one_message_each():
    alerts = plan_alerts([listing(i) for i in range(1, COMBINE_AT)])
    assert len(alerts) == COMBINE_AT - 1
    assert all(len(a.ids) == 1 for a in alerts)


def test_many_listings_are_combined():
    alerts = plan_alerts([listing(i) for i in range(1, COMBINE_AT + 1)])
    assert len(alerts) == 1 and len(alerts[0].ids) == COMBINE_AT
    assert f"{COMBINE_AT} new internships" in alerts[0].text


def test_combined_messages_are_split_to_fit():
    many = [listing(i, title="T" * 140) for i in range(1, 61)]
    alerts = plan_alerts(many)
    assert len(alerts) > 1
    assert all(len(a.text) < 4096 for a in alerts)
    assert sorted(i for a in alerts for i in a.ids) == sorted(li.id for li in many)
    assert f"(1/{len(alerts)})" in alerts[0].text


def test_no_listings_no_alerts():
    assert plan_alerts([]) == []


def test_tracking_started_summary():
    text = format_tracking_started({"Stripe": 1, "Rubrik": 2})
    assert "2 companies" in text and "3 India tech internships" in text
    assert "Rubrik (2), Stripe (1)" in text


# --- delivery ---


async def test_deliver_returns_ids_of_sent_alerts():
    sender = FakeSender()
    alerts = [Alert("a", ["1"]), Alert("b", ["2", "3"])]
    assert await deliver(sender, alerts, pause=0) == {"1", "2", "3"}
    assert sender.sent == ["a", "b"]


async def test_deliver_stops_at_first_failure():
    sender = FakeSender(fail_from=1)
    alerts = [Alert("a", ["1"]), Alert("b", ["2"]), Alert("c", ["3"])]
    assert await deliver(sender, alerts, pause=0) == {"1"}
    assert sender.sent == ["a"]


async def test_deliver_skips_a_message_telegram_refuses_and_keeps_going():
    class Refusing(FakeSender):
        async def send(self, text: str) -> bool | None:
            return None if text == "bad" else await super().send(text)

    sender = Refusing()
    alerts = [Alert("a", ["1"]), Alert("bad", ["2"]), Alert("c", ["3"])]
    assert await deliver(sender, alerts, pause=0) == {"1", "3"}  # "2" stays un-notified
    assert sender.sent == ["a", "c"]


async def test_deliver_stops_when_telegram_refuses_message_after_message():
    class RefuseAll(FakeSender):
        async def send(self, text: str) -> bool | None:
            self.sent.append(text)
            return None

    sender = RefuseAll()
    alerts = [Alert(str(n), [str(n)]) for n in range(10)]
    assert await deliver(sender, alerts, pause=0) == set()
    assert len(sender.sent) == 3  # not ten calls every run when the chat id is wrong


# --- Telegram client ---

OK = {"ok": True, "result": {"message_id": 1}}


async def test_telegram_posts_chat_id_and_text():
    with respx.mock:
        route = respx.post(SEND_URL).respond(200, json=OK)
        async with make_client(delay=0, backoff=0) as client:
            ok = await Telegram(client, TOKEN, CHAT).send("hello & welcome")
    assert ok is True
    body = json.loads(route.calls.last.request.content)
    assert body["chat_id"] == CHAT and body["text"] == "hello & welcome"


async def test_telegram_not_ok_body_counts_as_failure():
    with respx.mock:
        respx.post(SEND_URL).respond(200, json={"ok": False})
        async with make_client(delay=0, backoff=0) as client:
            assert await Telegram(client, TOKEN, CHAT).send("x") is False
    with respx.mock:
        respx.post(SEND_URL).respond(200, text="not json")
        async with make_client(delay=0, backoff=0) as client:
            assert await Telegram(client, TOKEN, CHAT).send("x") is False


async def test_telegram_400_is_this_message_refused_other_errors_stop_the_queue():
    with respx.mock:
        respx.post(SEND_URL).respond(400, json={"ok": False, "description": "Bad Request"})
        async with make_client(delay=0, backoff=0) as client:
            assert await Telegram(client, TOKEN, CHAT).send("x") is None
    for status in (401, 403, 500):
        with respx.mock:
            respx.post(SEND_URL).respond(status, json={"ok": False})
            async with make_client(delay=0, backoff=0) as client:
                assert await Telegram(client, TOKEN, CHAT).send("x") is False


async def test_telegram_http_error_and_network_error_are_failures():
    with respx.mock:
        respx.post(SEND_URL).respond(401, json={"ok": False, "description": "Unauthorized"})
        async with make_client(delay=0, backoff=0) as client:
            assert await Telegram(client, TOKEN, CHAT).send("x") is False
    with respx.mock:
        respx.post(SEND_URL).respond(503)
        async with make_client(delay=0, backoff=0) as client:
            assert await Telegram(client, TOKEN, CHAT).send("x") is False
    with respx.mock:
        respx.post(SEND_URL).mock(side_effect=httpx.ConnectError("boom"))
        async with make_client(delay=0, backoff=0) as client:
            assert await Telegram(client, TOKEN, CHAT).send("x") is False


async def test_bot_token_never_appears_in_logs(caplog):
    caplog.set_level(logging.DEBUG)
    with respx.mock:
        respx.post(SEND_URL).respond(503)
        async with make_client(delay=0, backoff=0) as client:
            await Telegram(client, TOKEN, CHAT).send("x")
    with respx.mock:
        respx.post(SEND_URL).mock(side_effect=httpx.ConnectError("boom"))
        async with make_client(delay=0, backoff=0) as client:
            await Telegram(client, TOKEN, CHAT).send("x")
    assert TOKEN not in caplog.text and "s3cr3t" not in caplog.text


async def test_from_env_skips_with_warning_when_secrets_missing(caplog):
    async with make_client() as client:
        assert Telegram.from_env(client, {}) is None
        assert Telegram.from_env(client, {"TELEGRAM_BOT_TOKEN": "t"}) is None
        assert Telegram.from_env(client, {"TELEGRAM_BOT_TOKEN": "t", "TELEGRAM_CHAT_ID": "1"})
    assert "Telegram alerts are skipped" in caplog.text


# --- guard and digest messages ---


def test_digest_lists_failures_and_totals():
    from tracker.notify import format_daily_digest

    text = format_daily_digest(
        100, {"Microsoft": "FetchError: HTTP 429 from apply.careers.microsoft.com"}, 35, 4
    )
    assert "99 of 100 companies OK" in text and "Microsoft: FetchError" in text
    assert "35 open India internships, 4 new in the last 24 hours" in text
    assert "⚠️" not in format_daily_digest(100, {}, 0, 0)


def test_churn_and_recovered_messages():
    from tracker.notify import format_churn, format_recovered

    text = format_churn({"Acme": (6, 7)})
    assert "Acme: 6 new while 7 known ones vanished" in text and "NOT sent" in text
    assert "running normally" in format_recovered()


async def test_channel_is_only_built_when_token_and_channel_are_set():
    async with make_client(delay=0, backoff=0) as client:
        assert Telegram.channel_from_env(client, {"TELEGRAM_BOT_TOKEN": "t"}) is None
        assert Telegram.channel_from_env(client, {"TELEGRAM_CHANNEL_ID": "@c"}) is None
        env = {"TELEGRAM_BOT_TOKEN": "t", "TELEGRAM_CHANNEL_ID": "@c"}
        assert Telegram.channel_from_env(client, env) is not None


# --- "health check" from the owner ---

UPDATES_URL = f"{TELEGRAM_API}/bot{TOKEN}/getUpdates"


def update(update_id: int, chat: str, text: str) -> dict:
    return {"update_id": update_id, "message": {"chat": {"id": int(chat)}, "text": text}}


async def test_only_the_owners_messages_are_read_and_the_next_offset_is_returned():
    result = [update(7, CHAT, "health check"), update(8, "555", "hi"), update(9, CHAT, "ok")]
    with respx.mock:
        respx.post(UPDATES_URL).respond(200, json={"ok": True, "result": result})
        async with make_client(delay=0, backoff=0) as client:
            texts, offset = await Telegram(client, TOKEN, CHAT).owner_messages()
    assert texts == ["health check", "ok"] and offset == 10


async def test_no_messages_or_a_failed_call_gives_nothing_to_confirm():
    for response in (
        respx.MockResponse(200, json={"ok": True, "result": []}),
        respx.MockResponse(409, json={"ok": False}),
        respx.MockResponse(200, text="not json"),
    ):
        with respx.mock:
            respx.post(UPDATES_URL).mock(return_value=response)
            async with make_client(delay=0, backoff=0) as client:
                assert await Telegram(client, TOKEN, CHAT).owner_messages() == ([], None)


async def test_confirm_sends_the_offset():
    with respx.mock:
        route = respx.post(UPDATES_URL).respond(200, json={"ok": True, "result": []})
        async with make_client(delay=0, backoff=0) as client:
            await Telegram(client, TOKEN, CHAT).confirm(10)
    assert json.loads(route.calls.last.request.content)["offset"] == 10


def test_health_request_wording():
    assert all(
        is_health_request(t) for t in ("health check", " Health Check ", "/health", "status")
    )
    assert not any(is_health_request(t) for t in ("hello", "health checkup", ""))


def test_health_check_reply_has_the_three_counts_and_the_failing_names():
    counts = {"ok": 178, "blocked": 15, "failing": 1, "waiting": 0, "not_tracked": 24}
    text = format_health_check(counts, {"AMD": "ConnectTimeout: "})
    assert "178 working" in text and "15 blocked" in text and "1 failing" in text
    assert "• AMD: ConnectTimeout" in text and "waiting" not in text and "24 not tracked" in text
