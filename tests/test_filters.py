import pytest

from tracker.filters import (
    classify_category,
    is_india_location,
    is_internship,
    is_tech,
    keep,
)
from tracker.models import Category, RawPosting


@pytest.mark.parametrize(
    "locations,expected",
    [
        (["Bengaluru, Karnataka, India"], True),
        (["Remote - India"], True),
        (["Pune"], True),
        (["Navi Mumbai"], True),
        (["gurgaon"], True),
        (["Indianapolis, IN"], False),
        (["Indiana"], False),
        (["Indiana, USA", "London"], False),
        (["San Francisco", "Hyderabad"], True),
        ([], False),
    ],
)
def test_is_india_location(locations, expected):
    assert is_india_location(locations) is expected


@pytest.mark.parametrize(
    "title,expected",
    [
        ("Software Engineer Intern", True),
        ("Interim Engineering Intern_2027_HW", True),
        ("Interim Engineer", False),
        ("Summer Analyst 2027", True),
        ("Engineering Internship - Summer 2027", True),
        ("SDE Co-op", True),
        ("Interns - Data", True),
        ("Internal Tools Engineer", False),
        ("International Sales Manager", False),
        ("Senior Intern Program Manager", False),
        ("Intern Lead", False),
        ("Manager, Internship Programs", False),
        ("Product Manager Intern", True),
        ("Associate Product Manager - Intern (2027)", True),
        ("Unpaid Intern / Volunteer - Lead, Learning", True),
        ("Software Engineer", False),
    ],
)
def test_is_internship(title, expected):
    assert is_internship(title) is expected


@pytest.mark.parametrize(
    "title,expected",
    [
        ("Quantitative Research Intern", Category.quant),
        ("Trading Intern", Category.quant),
        ("Machine Learning Intern", Category.data_ml),
        ("Data Science Intern", Category.data_ml),
        ("VLSI Design Intern", Category.hardware),
        ("Product Management Intern", Category.product),
        ("Software Engineer Intern", Category.swe),
        ("Backend Developer Intern", Category.swe),
        ("Summer Analyst 2027", Category.other),
        ("Interim Engineering Intern_2027_HW", Category.hardware),
        ("Interim Engineering Intern_2027_SW", Category.swe),
        ("Research Sciences INTERN", Category.data_ml),
        ("Applied Sciences INTERN", Category.data_ml),
        ("2027 Intern - Research PhD Intern", Category.data_ml),
        ("Security Research INTERN", Category.swe),
        ("Technical Data Authoring Intern - Airframe", Category.core),
        ("Intern - Maintenance Engineering & Services", Category.core),
        ("Internship - Technical Data", Category.core),
        ("Mechanical Engineering Intern", Category.core),
        ("Aerospace Structures Intern", Category.core),
        ("Manufacturing Engineering Intern", Category.core),
        ("Civil Engineering Intern", Category.core),
        ("Software Engineer Intern, Manufacturing Systems", Category.swe),
        ("Technical Data Analyst Intern", Category.data_ml),
        ("Engineering Intern", Category.swe),
        ("Technology Intern", Category.swe),
    ],
)
def test_classify_category(title, expected):
    assert classify_category(title) is expected


@pytest.mark.parametrize(
    "title,expected",
    [
        ("Software Engineer Intern", True),
        ("Summer Analyst 2027", True),
        ("Software Engineer Intern, Finance Systems", True),
        ("Marketing Intern", False),
        ("HR Intern", False),
        ("Human Resource Business Patner-Intern", False),
        ("Legal Intern", False),
        ("Sales Development Intern", False),
        ("Finance Operations Intern", False),
        ("Video Editor Intern", False),
        ("Financial Analyst Intern", False),
        ("Interim Patent Intern", False),
        ("Intern, Company Secretary", False),
        ("CFO Intern", False),
        ("Technician Apprentice", False),
        ("Engineering Technician Intern", True),
        ("Talent Acquisition Intern - IT Recruitment", False),
        ("HR Recruiter Intern, Engineering", False),
        ("Social Media Intern", False),
    ],
)
def test_is_tech(title, expected):
    assert is_tech(title) is expected


def posting(title: str, locations: list[str]) -> RawPosting:
    return RawPosting(
        company_slug="acme",
        source="lever",
        external_id="1",
        title=title,
        locations=locations,
        url="https://example.com/1",
    )


def test_keep_requires_all_three():
    assert keep(posting("Software Engineer Intern", ["Bengaluru"])) is Category.swe
    assert keep(posting("Software Engineer Intern", ["Indianapolis, IN"])) is None
    assert keep(posting("Software Engineer", ["Bengaluru"])) is None


@pytest.mark.parametrize(
    "title,expected",
    [
        ("Marketing Intern", Category.marketing),
        ("Graphic Designer - Intern", Category.marketing),
        ("Talent Acquisition Intern - IT Recruitment", Category.hr),
        ("Talent Acquisition Intern - Software Engineer hiring", Category.hr),
        ("SDE I Intern, Amazon University Talent Acquisition", Category.swe),
        ("Junior Payroll & HR Operations Intern", Category.hr),
        ("Corporate Finance Intern", Category.finance),
        ("Legal Intern", Category.business),
        ("BD - Intern", Category.business),
        ("Intern, Accounts Receivables", Category.finance),
        ("Inside Sales - Internship", Category.business),
        ("Technician Apprentice", Category.non_tech),
        ("Summer Analyst 2027", Category.other),
    ],
)
def test_every_kind_of_internship_is_kept(title, expected):
    assert keep(posting(title, ["Pune"])) is expected


def test_a_company_rule_marks_a_title_as_non_tech():
    apprentice = posting("Technology Apprentice Hiring", ["Pune"])
    assert keep(apprentice) is Category.swe
    assert keep(apprentice, non_tech=True) is Category.non_tech


def test_postings_labelled_non_technology_in_their_link_are_non_tech():
    from tracker.models import RawPosting

    def posting(url: str) -> RawPosting:
        return RawPosting(
            company_slug="db",
            source="workday",
            external_id="1",
            title="Apprentice",
            locations=["Mumbai, India"],
            url=url,
        )

    assert (
        keep(posting("https://db.example/job/Mumbai/Apprentice---Non-Technology_R1"))
        is Category.non_tech
    )
    assert (
        keep(posting("https://db.example/job/Mumbai/Apprentice---Technology_R1")) is Category.other
    )
    assert keep(posting("https://db.example/job/Pune/Nontechnical-Intern_R2")) is Category.non_tech


def test_department_only_decides_when_the_title_says_nothing():
    assert classify_category("Intern", "Software Engineering") is Category.swe
    assert classify_category("Intern", "Data Science") is Category.data_ml
    assert classify_category("Intern", "Sales") is Category.other
    assert classify_category("Intern", None) is Category.other
    assert classify_category("Data Science Intern", "Software Engineering") is Category.data_ml
