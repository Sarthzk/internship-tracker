"""India location matching, internship detection, category classification.

All matching is whole-word and case-insensitive, so "India" never matches "Indiana" and
"intern" never matches "internal" or "international".
"""

from __future__ import annotations

import re

from tracker.models import Category, RawPosting


def _words(*phrases: str) -> re.Pattern[str]:
    # Not `\b`: an underscore counts as a word character there, and titles like
    # "Engineering Intern_2027_HW" must still match "intern".
    alternation = "|".join(sorted(phrases, key=len, reverse=True))
    return re.compile(rf"(?<![^\W_])(?:{alternation})(?![^\W_])", re.IGNORECASE)


INDIA = _words(
    "india",
    "bengaluru",
    "bangalore",
    "hyderabad",
    "pune",
    "mumbai",
    "navi mumbai",
    "gurugram",
    "gurgaon",
    "noida",
    "delhi",
    "new delhi",
    "chennai",
    "kolkata",
    "ahmedabad",
    "kochi",
    "thiruvananthapuram",
    "jaipur",
    "indore",
    "chandigarh",
    "coimbatore",
    "mysuru",
    "mysore",
)

INTERNSHIP = _words(
    "intern",
    "interns",
    "internship",
    "internships",
    "summer analyst",
    "summer associate",
    "co-op",
    "apprentice",
    "apprenticeship",
    "industrial trainee",
)

SENIORITY = _words("senior", "staff", "principal", "lead", "manager", "director")
# "Intern" closing its phrase is the job itself, whatever the words around it say.
INTERN_LAST = re.compile(r"(?<![^\W_])interns?(?=\s*(?:$|[-–—/|,:;()\[]))", re.IGNORECASE)

# Checked in this order; the first match wins. Anything tech-looking but unmatched is `other`.
CATEGORY_KEYWORDS: list[tuple[Category, re.Pattern[str]]] = [
    (
        Category.quant,
        re.compile(r"\b(?:quant\w*|trading|trader|algorithmic)\b", re.IGNORECASE),
    ),
    (
        Category.data_ml,
        _words(
            "data science",
            "data scientist",
            "data engineer",
            "data engineering",
            "data analyst",
            "data analytics",
            "analytics",
            "machine learning",
            "deep learning",
            "ml",
            "ai",
            "artificial intelligence",
            "nlp",
            "computer vision",
            "research scientist",
            "applied scientist",
            "applied science",
            "applied sciences",
            "research sciences",
            "research phd",
        ),
    ),
    (
        Category.hardware,
        _words(
            "hardware",
            "vlsi",
            "asic",
            "fpga",
            "rtl",
            "embedded",
            "silicon",
            "chip",
            "analog",
            "circuit",
            "firmware",
            "physical design",
            "design verification",
            "electrical",
            "electronics",
            "semiconductor",
            "hw",  # e.g. Qualcomm "Interim Engineering Intern_2027_HW"
        ),
    ),
    (
        Category.product,
        _words(
            "product manager",
            "product management",
            "associate product manager",
            "apm",
            "product analyst",
            "product design",
            "product designer",
            "ux",
            "ui/ux",
        ),
    ),
    (
        Category.swe,
        _words(
            "software",
            "sde",
            "swe",
            "developer",
            "backend",
            "back-end",
            "frontend",
            "front-end",
            "full stack",
            "full-stack",
            "fullstack",
            "mobile",
            "android",
            "ios",
            "devops",
            "sre",
            "site reliability",
            "cloud",
            "sdet",
            "test automation",
            "programmer",
        ),
    ),
    # After the clearly-software words ("Software Engineer Intern, Manufacturing Systems" is swe)
    # and before the generic ones ("Maintenance Engineering Intern" is core, not swe).
    (
        Category.core,
        _words(
            "mechanical",
            "mechatronics",
            "aerospace",
            "aeronautical",
            "aircraft",
            "airframe",
            "structures",
            "structural",
            "stress",
            "manufacturing",
            "production engineering",
            "industrial engineering",
            "process engineering",
            "maintenance",
            "automotive",
            "powertrain",
            "thermal",
            "hvac",
            "civil",
            "chemical",
            "petroleum",
            "materials",
            "metallurgy",
            "cad",
            "cae",
            "cfd",
            "fea",
            "technical data",
            "technical publications",
        ),
    ),
    (
        Category.swe,
        _words(
            "engineer",
            "engineering",
            "security",
            "infrastructure",
            "platform",
            "qa",
            "technology",
            "technical",
            "tech",
            "it",
        ),
    ),
]

# The same for everything that is not tech, checked only when no tech word above matched.
NON_TECH_KEYWORDS: list[tuple[Category, re.Pattern[str]]] = [
    (
        Category.hr,
        _words(
            "hr",
            "human resource",
            "human resources",
            "people",
            "talent",
            "recruiting",
            "recruiter",
            "recruitment",
            "payroll",
        ),
    ),
    (
        Category.finance,
        _words(
            "finance",
            "financial",
            "accounting",
            "accountant",
            "audit",
            "tax",
            "treasury",
            "cfo",
            "accounts",
        ),
    ),
    (
        Category.marketing,
        _words(
            "marketing",
            "brand",
            "content",
            "video",
            "editor",
            "copywriter",
            "copywriting",
            "social media",
            "graphic",
            "communications",
            "public relations",
            "growth",
        ),
    ),
    (
        Category.business,
        _words(
            "legal",
            "patent",
            "company secretary",
            "counsel",
            "sales",
            "business development",
            "bd",
            "aml",
            "client services",
            "account manager",
            "customer success",
            "customer support",
            "procurement",
            "sourcing",
            "supply chain",
            "operations",
            "administrative",
            "office",
            "compliance",
            "catalogue",
        ),
    ),
    (
        Category.non_tech,
        _words("technician", "medical", "clinical", "wellness", "geoscience", "volunteer"),
    ),
]


def is_india_location(locations: list[str]) -> bool:
    return any(INDIA.search(loc) for loc in locations)


def is_internship(title: str) -> bool:
    """ "Product Manager Intern" is an internship; "Intern Program Manager" is not."""
    if not INTERNSHIP.search(title):
        return False
    return not SENIORITY.search(title) or bool(INTERN_LAST.search(title))


def _tech_category(title: str) -> Category | None:
    for category, pattern in CATEGORY_KEYWORDS:
        if pattern.search(title):
            return category
    return None


# Words that make a role non-tech even when a tech word ("IT Recruitment") is also present.
ALWAYS_NON_TECH = _words(
    "recruiting",
    "recruiter",
    "recruitment",
    "talent acquisition",
    "human resource",
    "human resources",
    "company secretary",
)


# An engineering job named before those words wins: "SDE I Intern, University Talent Acquisition"
# is the recruiting team's name, "Talent Acquisition Intern - Software Engineer hiring" is the job.
ENGINEER = _words("sde", "swe", "software engineer", "software developer", "software development")


def is_tech(title: str) -> bool:
    """Tech keywords win over non-tech ones ("Software Engineer Intern, Finance Systems" is tech),
    except for ALWAYS_NON_TECH words. A title with neither (e.g. "Summer Analyst 2027") counts as
    tech, in `other`."""
    if always := ALWAYS_NON_TECH.search(title):
        engineer = ENGINEER.search(title)
        return engineer is not None and engineer.start() < always.start()
    return _tech_category(title) is not None or _non_tech_kind(title) is None


def _non_tech_kind(title: str) -> Category | None:
    for category, pattern in NON_TECH_KEYWORDS:
        if pattern.search(title):
            return category
    return None


def non_tech_category(title: str) -> Category:
    """For a role already known not to be tech."""
    return _non_tech_kind(title) or Category.non_tech


def classify_category(title: str, department: str | None = None) -> Category:
    """The title decides; the site's department label only helps when the title says nothing
    ("Intern" in the "Software Engineering" department)."""
    return _tech_category(title) or (department and _tech_category(department)) or Category.other


# Some career sites label a posting's category in its own link ("Apprentice---Non-Technology").
NON_TECH_URL = re.compile(r"non[-_ ]?tech(?:nology|nical)?(?![a-z])", re.IGNORECASE)


def keep(posting: RawPosting, *, non_tech: bool = False) -> Category | None:
    """The category if this is an internship in India, else None (drop it).

    `non_tech` says the company's own title rule marks it as not tech."""
    if not is_internship(posting.title) or not is_india_location(posting.locations):
        return None
    if non_tech or NON_TECH_URL.search(posting.url) or not is_tech(posting.title):
        return non_tech_category(posting.title)
    return classify_category(posting.title, posting.department)
