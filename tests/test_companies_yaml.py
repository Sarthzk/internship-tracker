import re
from pathlib import Path

from tracker.fetchers import get_fetcher
from tracker.filters import keep
from tracker.models import RawPosting, load_companies

COMPANIES_YAML = Path(__file__).resolve().parent.parent / "data" / "companies.yaml"


def test_companies_yaml_loads():
    companies = load_companies(COMPANIES_YAML)
    assert len(companies) >= 50


def test_companies_have_unique_slugs_and_names():
    companies = load_companies(COMPANIES_YAML)
    slugs = [c.slug for c in companies]
    names = [c.name for c in companies]
    assert len(slugs) == len(set(slugs))
    assert len(names) == len(set(names))


def test_every_company_has_a_careers_url():
    for c in load_companies(COMPANIES_YAML):
        assert c.careers_url and c.careers_url.startswith("https://"), c.slug


def test_verified_entries_from_verified_endpoints_doc():
    by_slug = {c.slug: c for c in load_companies(COMPANIES_YAML)}
    assert by_slug["razorpay"].ats == "greenhouse"
    assert by_slug["razorpay"].ats_config == {"board_token": "razorpaysoftwareprivatelimited"}
    assert by_slug["cred"].ats_config == {"site": "cred"}
    assert by_slug["nvidia"].ats_config["tenant"] == "nvidia"
    assert by_slug["microsoft"].ats == "eightfold"
    assert by_slug["jpmorgan-chase"].ats_config == {
        "host": "jpmc.fa.oraclecloud.com",
        "site": "CX_1001",
    }
    assert by_slug["adobe"].ats == "phenom"


def test_custom_companies():
    by_slug = {c.slug: c for c in load_companies(COMPANIES_YAML)}
    for slug in ("amazon", "atlassian", "goldman-sachs"):
        assert by_slug[slug].ats == "custom" and by_slug[slug].enabled
        assert "Custom fetcher" in by_slug[slug].notes
    for slug in ("google", "apple"):
        assert by_slug[slug].ats == "custom" and by_slug[slug].notes


def test_only_companies_with_a_built_fetcher_type_are_enabled():
    # A company is only switched on once its fetcher exists (and passed the cloud check).
    for c in load_companies(COMPANIES_YAML):
        if c.enabled:
            assert get_fetcher(c) is not None, c.slug


def test_unresolved_companies_are_still_listed():
    unresolved = {c.name for c in load_companies(COMPANIES_YAML) if c.ats == "unknown"}
    assert len(unresolved) == 11  # Cohesity resolved to Workday in Phase 10
    assert {"Zomato", "Media.net", "Persistent Systems"} <= unresolved


def test_platform_report_verified_companies():
    by_slug = {c.slug: c for c in load_companies(COMPANIES_YAML)}
    expected = {
        "uber": "oracle_hcm",
        "qualcomm": "eightfold",
        "paypal": "eightfold",
        "morgan-stanley": "eightfold",
        "intel": "workday",
        "visa": "workday",
        "mastercard": "workday",
        "browserstack": "workday",
        "sprinklr": "workday",
    }
    for slug, ats in expected.items():
        assert by_slug[slug].ats == ats, slug
        if get_fetcher(by_slug[slug]) is None:
            assert not by_slug[slug].enabled, slug


def test_coursera_is_not_fetched_after_its_board_was_removed():
    by_slug = {c.slug: c for c in load_companies(COMPANIES_YAML)}
    assert not by_slug["coursera"].enabled


def test_removed_companies_are_gone():
    slugs = {c.slug for c in load_companies(COMPANIES_YAML)}
    assert not {"dream11", "sharechat"} & slugs


def test_every_enabled_company_has_a_tag():
    missing = [c.slug for c in load_companies(COMPANIES_YAML) if c.enabled and not c.tag]
    assert not missing, missing


def test_no_run_queues_too_many_companies_on_one_platform():
    """Companies of a platform without a gate (tracker.main.PLATFORM_CONCURRENCY) share one request
    slot per host, so too many of them would push the last ones past the per-company timeout.
    Gated platforms cannot time out that way, but Workday dominates the run time: 58 boards
    take about 290 s of the 600 s job limit, so 80 (about 400 s) is the alarm line."""
    from collections import Counter

    from tracker.main import PLATFORM_CONCURRENCY

    enabled = [c for c in load_companies(COMPANIES_YAML) if c.enabled]
    for ats, n in Counter(c.ats for c in enabled).items():
        if ats in PLATFORM_CONCURRENCY:
            continue
        assert n <= 60, (ats, n)
    workday = sum(
        1 + len(c.ats_config.get("extra_sites", [])) for c in enabled if c.ats == "workday"
    )
    assert workday <= 80, workday


def test_every_company_uses_the_default_interval():
    """All companies are checked in every run: no per-company slower interval."""
    assert {c.check_every_minutes for c in load_companies(COMPANIES_YAML)} == {15}


def test_phase_10_entries_from_the_platform_report():
    by_slug = {c.slug: c for c in load_companies(COMPANIES_YAML)}
    assert by_slug["target"].ats_config == {
        "host": "target.wd5.myworkdayjobs.com",
        "tenant": "target",
        "site": "targetcareers",
    }
    assert by_slug["citi"].ats == "eightfold"
    assert by_slug["nokia"].ats == "oracle_hcm"
    assert by_slug["bosch"].ats_config == {"company_id": "BoschGroup"}


def test_boards_that_robots_txt_disallows_are_not_read():
    """Checked by hand on 2026-12-22; see the notes in companies.yaml."""
    blocked = {
        "CaterpillarCareers",
        "Cohesity_Careers",
        "panwexternalcareers",
        "Visa_Talent_Portal",
    }
    enabled = [c for c in load_companies(COMPANIES_YAML) if c.enabled and c.ats == "workday"]
    read = {
        s for c in enabled for s in [c.ats_config["site"], *c.ats_config.get("extra_sites", [])]
    }
    assert not read & blocked
    assert next(c for c in enabled if c.slug == "equifax").ats_config["site"] != "External"


def test_core_engineering_roles_are_not_excluded_at_industrial_companies():
    by_slug = {c.slug: c for c in load_companies(COMPANIES_YAML)}
    for slug in ("airbus", "caterpillar", "cummins", "eaton", "ge-vernova", "johnson-controls"):
        for word in ("mechanical", "manufacturing", "structures"):
            assert not any(
                re.search(p, word, re.IGNORECASE) for p in by_slug[slug].exclude_titles
            ), slug


def test_a_repeated_key_in_companies_yaml_is_an_error_not_silently_dropped(tmp_path):
    import pytest
    import yaml

    path = tmp_path / "companies.yaml"
    path.write_text(
        "companies:\n"
        "  - {name: Acme, slug: acme, tier: 1, ats: greenhouse, ats_config: {board_token: acme}}\n"
        "  - name: Beta\n"
        "    slug: beta\n"
        "    tier: 1\n"
        "    ats: greenhouse\n"
        "    ats_config: {board_token: beta}\n"
        "    notes: first\n"
        "    notes: second\n",
        encoding="utf-8",
    )
    with pytest.raises(yaml.YAMLError, match="duplicate key 'notes'"):
        load_companies(path)


def test_yaml_merge_keys_still_load(tmp_path):
    path = tmp_path / "companies.yaml"
    path.write_text(
        "base: &base {tier: 1, ats: greenhouse}\n"
        "companies:\n"
        "  - {<<: *base, name: Acme, slug: acme, ats_config: {board_token: acme}}\n",
        encoding="utf-8",
    )
    assert [c.slug for c in load_companies(path)] == ["acme"]


def test_non_tech_employers_keep_keywordless_titles_out_of_tech():
    company = {c.slug: c for c in load_companies(COMPANIES_YAML)}["snitch"]

    def category(title: str) -> str:
        posting = RawPosting(
            company_slug=company.slug,
            source="keka",
            external_id="1",
            title=title,
            locations=["Bengaluru, India"],
            url="https://snitch.keka.com/careers/jobdetails/1",
        )
        non_tech = any(re.search(p, title, re.IGNORECASE) for p in company.non_tech_titles)
        return keep(posting, non_tech=non_tech).value

    assert category("Category Intern - Long Tail") == "non_tech"
    assert category("Software Engineer Intern") == "swe"
    assert category("Data Science Intern") == "data_ml"
