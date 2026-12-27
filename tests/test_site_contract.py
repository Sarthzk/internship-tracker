"""The website (a separate repository) reads data/site.json by these field names."""

from datetime import UTC, date, datetime

from tracker.models import Listing
from tracker.site_export import to_record

FIELDS = """id company company_slug title category cities is_remote url first_seen date_posted
batches term start_year duration_months degrees stipend skills status closed_at""".split()  # noqa: SIM905


def test_site_json_field_names_do_not_change_unnoticed() -> None:
    listing = Listing(
        id="greenhouse:acme:1",
        company="Acme",
        company_slug="acme",
        title="Software Intern",
        category="swe",
        locations=["Pune"],
        is_remote=False,
        url="https://example.com/1",
        source="greenhouse",
        external_id="1",
        first_seen=datetime(2026, 12, 1, tzinfo=UTC),
        last_seen=date(2026, 12, 1),
    )
    missing = set(FIELDS) - set(to_record(listing))
    assert not missing, f"the website needs {missing}"
