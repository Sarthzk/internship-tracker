"""W0: cities, title hints, description-backed category, non-tech, backfill, site.json, quality."""

import json
from datetime import timedelta

import pytest
import respx

from tests.test_enrich import NOW, FakeCompleter, listing, reply
from tests.test_enrich_pipeline import JOB, go
from tests.test_main import GH, LV, T0, FakeSender, gh_jobs, old_health
from tracker import quality, site_export
from tracker.derive import canonical_cities, effective_category, paid, title_hints
from tracker.enrich import (
    Extraction,
    enrich_new,
    merge_enrichment,
    needs_enrichment,
    validate,
)
from tracker.models import (
    ENRICHMENT_VERSION,
    Category,
    Enrichment,
    Listing,
    RawPosting,
    Status,
    Term,
)
from tracker.storage import load_listings

CITY_CASES = [
    (["Bangalore Area"], False, ["Bengaluru"]),
    (["Bengaluru, Karnātaka, India"], False, ["Bengaluru"]),
    (["IND19-01-Bengaluru-EPIP 122 (Phase II)"], False, ["Bengaluru"]),
    (["Gurugram, HR, India"], False, ["Gurugram"]),
    (["Gurgaon"], False, ["Gurugram"]),
    (["Pune-Maharashtra-India"], False, ["Pune"]),
    (["Mumbai, Nirlon Knowledge Park"], False, ["Mumbai"]),
    (["India, Multiple Locations, Multiple Locations"], False, ["India (multiple)"]),
    (["Hyderabad", "Remote - India"], True, ["Hyderabad", "Remote"]),
    (["Indianapolis"], False, []),
    (["Pune", "India"], False, ["Pune"]),
]


@pytest.mark.parametrize(("locations", "remote", "expected"), CITY_CASES)
def test_canonical_cities(locations, remote, expected):
    assert canonical_cities(locations, remote) == expected


TITLE_CASES = [
    ("IGTC Interns 2027", None, 2027, ()),
    ("BITs Interns Jan -June 2027", None, 2027, ()),
    ("SWE Intern - Class of 2027", None, None, (2027,)),
    ("2028 Graduates Software Intern", None, None, (2028,)),
    ("Summer Intern 2026 (6 months)", Term.six_month, 2026, ()),
    ("Winter Intern", Term.winter, None, ()),
    ("Adobe Intern FY27", None, None, ()),  # FY codes are ambiguous: never guessed
    ("Intern 2026 / 2027", None, None, ()),  # two years: no single start year
]


@pytest.mark.parametrize(("title", "term", "year", "batches"), TITLE_CASES)
def test_title_hints(title, term, year, batches):
    hints = title_hints(title)
    assert (hints.term, hints.start_year, hints.batches) == (term, year, batches)


TEXT_ROLE = "You will join the clinical affairs team and support hospital trials in 2027."


def test_category_and_non_tech_need_a_phrase_from_the_text():
    ok = validate(
        Extraction(category=Category.swe, evidence="support hospital trials in 2027"), TEXT_ROLE
    )
    assert ok["category"] == Category.swe
    assert "category" not in validate(
        Extraction(category=Category.swe, evidence="builds distributed systems"), TEXT_ROLE
    )
    assert "category" not in validate(Extraction(category=Category.swe), TEXT_ROLE)
    assert validate(Extraction(non_tech=True, evidence="clinical affairs team"), TEXT_ROLE)[
        "non_tech"
    ]
    assert "non_tech" not in validate(Extraction(non_tech=True), TEXT_ROLE)
    # A contact in the quote is never accepted.
    assert not validate(Extraction(category=Category.swe, evidence="t.me/join clinical"), TEXT_ROLE)


def test_start_year_must_appear_in_the_text():
    assert validate(Extraction(start_year=2027), TEXT_ROLE)["start_year"] == 2027
    assert "start_year" not in validate(Extraction(start_year=2031), TEXT_ROLE)


def test_effective_category_uses_the_text_only_when_the_title_says_nothing():
    li = listing(1)
    li.category = Category.other
    li.enrichment = Enrichment(model="m", enriched_at=NOW, category=Category.data_ml)
    assert effective_category(li) == Category.data_ml
    li.category = Category.swe
    assert effective_category(li) == Category.swe


def old(**fields) -> Enrichment:
    return Enrichment(model="old", enriched_at=NOW, **fields)


def test_backfill_candidates_and_merge_keep_stored_values():
    li = listing(1)
    assert needs_enrichment(li)  # none yet
    li.enrichment = old(eligible_batches=[2027], term=Term.summer, stipend="INR 50,000")
    assert needs_enrichment(li)  # version 1
    li.enrichment = old(version=ENRICHMENT_VERSION)
    assert not needs_enrichment(li)
    li.status = Status.closed
    li.enrichment = old()
    assert not needs_enrichment(li)  # closed listings are not redone

    fresh = Enrichment(
        model="new",
        enriched_at=NOW,
        version=ENRICHMENT_VERSION,
        eligible_batches=[2030],
        term=Term.winter,
        category=Category.swe,
    )
    merged = merge_enrichment(old(eligible_batches=[2027], term=Term.summer, stipend="x"), fresh)
    assert merged.eligible_batches == [2027] and merged.term == Term.summer
    assert merged.stipend == "x" and merged.category == Category.swe and merged.model == "new"


async def test_backfill_redoes_old_enrichment_without_losing_it():
    li = listing(1)
    li.enrichment = old(eligible_batches=[2027])
    completer = FakeCompleter(reply(category="swe", evidence="software systems", start_year=2027))

    async def describe(_):
        return "Software systems intern 2027"

    assert await enrich_new(completer, "m", [li], describe, now=NOW, pause=0) == 1
    assert li.enrichment.eligible_batches == [2027]
    assert li.enrichment.category == Category.swe and li.enrichment.version == ENRICHMENT_VERSION


async def test_non_tech_listing_is_only_on_the_website(tmp_path):
    old_health(tmp_path)
    sender = FakeSender()
    completer = FakeCompleter(reply(non_tech=True, evidence="clinical affairs team"))
    with respx.mock:
        respx.get(GH).respond(200, json=gh_jobs(("Software Engineer Intern", "Pune")))
        respx.get(LV).respond(200, json=[])
        respx.get(JOB).respond(200, json={"content": "You join the clinical affairs team."})
        await go(tmp_path, completer, sender=sender)
    [li] = load_listings(tmp_path / "listings.json")
    assert li.enrichment.non_tech and li.notified and sender.sent == []
    assert [r["category"] for r in site_export.build([li], T0)] == ["non_tech"]


def test_site_json_is_slim_stable_and_leaves_out_hidden_listings():
    open_li, closed_recent, closed_old = listing(1), listing(2), listing(3)
    open_li.locations = ["Bangalore Area"]
    open_li.enrichment = old(eligible_batches=[2027], category=Category.data_ml)
    open_li.category = Category.other
    for li, days in ((closed_recent, 5), (closed_old, 90)):
        li.status = Status.closed
        li.closed_at = NOW - timedelta(days=days)
    records = site_export.build([closed_old, open_li, closed_recent], NOW)
    assert [r["id"] for r in records] == [open_li.id, closed_recent.id]
    first = records[0]
    assert first["category"] == "data_ml" and first["cities"] == ["Bengaluru"]
    assert first["batches"] == [2027]
    assert set(first) == {
        "id", "company", "company_slug", "title", "category", "cities", "is_remote", "url",
        "first_seen", "date_posted", "batches", "term", "start_year", "duration_months",
        "status", "closed_at", "degrees", "stipend", "skills",
    }  # fmt: skip
    text = site_export.site_text(records)
    assert text == site_export.site_text(json.loads(text))  # round-trips byte for byte


def test_quality_counts_only_open_listings():
    a, b, closed = listing(1), listing(2), listing(3)
    a.category = Category.other
    b.locations = ["Atlantis"]
    closed.status = Status.closed
    q = quality.measure([a, b, closed])
    assert (q.total, q.other, q.with_city) == (2, 1, 1)
    assert q.unmapped["Atlantis"] == 1 and "category 'other': 1 (50.0%)" in quality.report(q)
    assert "other" in quality.digest_line(q)


def test_site_command_writes_the_file_once(tmp_path, capsys):
    from tracker.main import main
    from tracker.storage import save_listings

    save_listings(tmp_path / "listings.json", [listing(1)])
    assert main(["site", "--data-dir", str(tmp_path)]) == 0
    assert "updated" in capsys.readouterr().out
    assert main(["site", "--data-dir", str(tmp_path)]) == 0
    assert "up to date" in capsys.readouterr().out
    assert json.loads((tmp_path / "site.json").read_text())[0]["cities"] == ["Bengaluru"]


def test_version_2_fields_are_left_out_until_set():
    plain = json.loads(old(eligible_batches=[2027]).model_dump_json())
    assert not {"category", "non_tech", "start_year", "version"} & set(plain)
    full = json.loads(
        old(version=ENRICHMENT_VERSION, category=Category.swe, non_tech=True).model_dump_json()
    )
    assert (
        full["version"] == ENRICHMENT_VERSION
        and full["category"] == "swe"
        and full["non_tech"] is True
    )


def test_degree_levels_and_stipend_shown_on_the_site():
    def record(degree=None, stipend=None):
        enrichment = Enrichment(
            degree=degree,
            stipend=stipend,
            term="unknown",
            model="m",
            enriched_at="2026-12-01T00:00:00+00:00",
        )
        li = listing(1)
        li.enrichment = enrichment
        return site_export.to_record(li)

    for text, expected in {
        "B.Tech / B.E. / MCA / B.Sc. in CS": ["UG", "PG"],
        "BE(Mechanical or Aeronautical)": ["UG"],
        "Bachelor’s or Master’s degree": ["UG", "PG"],
        "PhD, MS by Research": ["PG"],
        "Master of Business Administration (MBA)": ["MBA"],
        "PGDM/MBA specializing in Finance": ["MBA"],
        "Computer Science or Engineering": [],
        "a degree-seeking post-secondary institution, to be completed": [],
    }.items():
        assert record(degree=text)["degrees"] == expected, text
    assert record(stipend="40 K monthly")["stipend"] == "40 K monthly"
    assert record(stipend="Competitive internship stipend")["stipend"] is None
    assert site_export.to_record(listing(2))["degrees"] == []


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        ("Job Posting Title Apprentice Hiring for 2027- 2028", "Apprentice Hiring for 2027-2028"),
        ("Job Title: Software  Intern\u200b", "Software Intern"),
        ("Job Titles Research Intern", "Job Titles Research Intern"),
        ("Posting Title", "Posting Title"),
    ],
)
def test_titles_are_cleaned_when_fetched_and_when_loaded(raw, clean):
    stored = listing(1).model_dump(mode="json") | {"title": raw}
    assert Listing.model_validate(stored).title == clean
    assert (
        RawPosting(
            company_slug="a", source="greenhouse", external_id="1", title=raw, locations=[], url="u"
        ).title
        == clean
    )


@pytest.mark.parametrize(
    ("raw", "shown"),
    [
        ("₹25,000/month stipend", "₹25,000/month"),
        ("Stipend of INR 50,000 per month.", "INR 50,000 per month"),
        ("25,000 per month for 6 months", "25,000 per month for 6 months"),
        ("€[Min]–€[Max pay zone 2 / check local guidelines]", None),
        ("Competitive internship stipend", None),
    ],
)
def test_stipend_does_not_repeat_its_own_label(raw, shown):
    li = listing(1)
    li.enrichment = Enrichment(
        stipend=raw, term="unknown", model="m", enriched_at="2026-12-01T00:00:00+00:00"
    )
    assert paid(li) == shown
