"""Pydantic models."""

from __future__ import annotations

import re
import unicodedata
from datetime import UTC, date, datetime
from enum import StrEnum
from pathlib import Path
from typing import Annotated, Any, Literal

import yaml
from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    SerializerFunctionWrapHandler,
    model_serializer,
    model_validator,
)


def _to_utc(value: datetime) -> datetime:
    return value.astimezone(UTC)


UtcDatetime = Annotated[AwareDatetime, AfterValidator(_to_utc)]
"""A timezone-aware datetime, normalized to UTC. Naive datetimes are rejected."""

# A form's field label that ended up inside the title ("Job Posting Title Apprentice Hiring").
_FORM_LABEL = re.compile(
    r"^(?:job\s+posting\s+title|posting\s+title|job\s+title)\b[\s:|–—-]*", re.IGNORECASE
)
_YEARS = re.compile(r"\b(20\d\d)\s*([-–])\s*(20\d\d)\b")


def clean_title(title: str) -> str:
    """Tidy a posting's title. Runs on every posting and every stored listing."""
    visible = "".join(ch for ch in title if unicodedata.category(ch) != "Cf")
    text = " ".join(visible.split())
    text = _FORM_LABEL.sub("", text) or text  # a title that is only a label stays as it is
    return _YEARS.sub(r"\1\2\3", text)


Title = Annotated[str, AfterValidator(clean_title)]

BatchYear = Annotated[int, Field(ge=2000, le=2100)]

Source = Literal[
    "greenhouse",
    "lever",
    "ashby",
    "smartrecruiters",
    "workday",
    "eightfold",
    "oracle_hcm",
    "phenom",
    "keka",
    "zoho_recruit",
    "freshteam",
    "workable",
    "successfactors",
    "custom",
    "community",
]

SLUG_PATTERN = r"^[a-z0-9]+(-[a-z0-9]+)*$"

# ats_config keys a company needs once its ATS is known. `custom` and `unknown` have no schema,
# and `phenom` only needs a host, checked by its fetcher.
REQUIRED_ATS_CONFIG: dict[str, tuple[str, ...]] = {
    "greenhouse": ("board_token",),
    "lever": ("site",),
    "ashby": ("site",),
    "smartrecruiters": ("company_id",),
    "workday": ("host", "tenant", "site"),
    "eightfold": ("host", "domain"),
    "oracle_hcm": ("host", "site"),
    "keka": ("host",),
    "zoho_recruit": ("host",),
    "freshteam": ("host",),
    "workable": ("account",),
    "successfactors": ("host",),
}


class AtsType(StrEnum):
    greenhouse = "greenhouse"
    lever = "lever"
    ashby = "ashby"
    smartrecruiters = "smartrecruiters"
    workday = "workday"
    eightfold = "eightfold"
    oracle_hcm = "oracle_hcm"
    phenom = "phenom"
    keka = "keka"
    zoho_recruit = "zoho_recruit"
    freshteam = "freshteam"
    workable = "workable"
    successfactors = "successfactors"
    custom = "custom"
    unknown = "unknown"


class Category(StrEnum):
    swe = "swe"
    data_ml = "data_ml"
    quant = "quant"
    hardware = "hardware"
    product = "product"
    core = "core"  # mechanical, aerospace, civil, manufacturing and other core engineering
    other = "other"  # the title does not say; counted as tech
    # Everything below is not tech: on the website, never in the channel or the README.
    finance = "finance"
    hr = "hr"
    marketing = "marketing"
    business = "business"  # sales, legal, operations, supply chain
    non_tech = "non_tech"  # any other field


NON_TECH_CATEGORIES = frozenset(
    {Category.finance, Category.hr, Category.marketing, Category.business, Category.non_tech}
)


class Status(StrEnum):
    open = "open"
    closed = "closed"


class Term(StrEnum):
    summer = "summer"
    winter = "winter"
    six_month = "six_month"
    other = "other"
    unknown = "unknown"


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


HOSTNAME = re.compile(r"(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")


CompanyTag = Literal[
    "Big Tech",
    "Startup",
    "Fintech",
    "SaaS",
    "AI",
    "Quant",
    "Semiconductor",
    "Bank",
    "Finance",
    "Industrial",
    "Consumer",
    "Consulting",
    "Media",
]


class Company(_Model):
    """One entry in data/companies.yaml."""

    name: str
    slug: str = Field(pattern=SLUG_PATTERN)  # our internal id, not the ATS board token
    tier: Literal[1, 2]  # 1 = must-have, 2 = nice-to-have
    ats: AtsType
    ats_config: dict[str, Any] = Field(default_factory=dict)
    careers_url: str | None = Field(default=None, pattern=r"^https?://\S+$")
    enabled: bool = False
    notes: str | None = None
    # How often to check this company, in minutes: a multiple of 15 (the run interval). All
    # companies use the default; a larger value would be for a site that rate-limits us.
    check_every_minutes: int = Field(default=15, ge=15, le=1440)
    # Regular expressions (case-insensitive) for titles to drop at this company, e.g. fake postings.
    exclude_titles: list[str] = Field(default_factory=list)
    # The same, for roles that look like tech internships but are not (e.g. a bank's non-technology
    # apprenticeship program): kept for the website, left out of the channel and the README.
    non_tech_titles: list[str] = Field(default_factory=list)
    # Extra hostnames posting links may use (e.g. the company's own careers site). Links on any
    # other host are held for review instead of being posted; see tracker/linkcheck.py.
    link_hosts: list[str] = Field(default_factory=list)
    # What kind of company this is; shown under the company name in the README.
    tag: CompanyTag | None = None

    @model_validator(mode="after")
    def _check_ats_and_config(self) -> Company:
        for pattern in self.exclude_titles + self.non_tech_titles:
            try:
                re.compile(pattern)
            except re.error as exc:
                raise ValueError(f"company {self.slug!r}: bad title pattern: {exc}") from exc
        for host in self.link_hosts:
            if not HOSTNAME.fullmatch(host):
                raise ValueError(f"company {self.slug!r}: bad link_hosts entry {host!r}")
        if self.check_every_minutes % 15:
            raise ValueError(f"company {self.slug!r}: check_every_minutes must be a multiple of 15")
        if self.enabled and self.ats == AtsType.unknown:
            raise ValueError(f"company {self.slug!r} is enabled but ats is 'unknown'")
        missing = [k for k in REQUIRED_ATS_CONFIG.get(self.ats, ()) if not self.ats_config.get(k)]
        if missing:
            raise ValueError(f"company {self.slug!r} ({self.ats}) is missing ats_config: {missing}")
        return self


class RawPosting(_Model):
    """A posting as returned by a fetcher, before filtering. Never persisted."""

    company_slug: str
    source: Source
    external_id: str
    title: Title
    locations: list[str]
    is_remote: bool = False
    url: str
    date_posted: date | None = None
    # In-memory only, for enrichment. Excluded from serialization.
    description: str | None = Field(default=None, exclude=True, repr=False)
    # The site's own department or team label, used only to classify a vague title.
    department: str | None = Field(default=None, exclude=True, repr=False)


ENRICHMENT_VERSION = 3
"""Bumped when the extraction gains fields; open listings with an older version are redone."""


class Enrichment(_Model):
    eligible_batches: list[BatchYear] | None = None
    term: Term = Term.unknown
    duration_months: int | None = Field(default=None, ge=1, le=24)
    stipend: str | None = None
    degree: str | None = None
    # Version 2: the posting's own words decide these, never the title alone.
    category: Category | None = None  # only used when the title-based category is `other`
    non_tech: bool = False  # the text shows it is not a tech internship
    start_year: BatchYear | None = None  # the year it runs/starts; NOT a graduation batch
    # Version 3: skills the text names, from the fixed list in tracker/skills.py.
    skills: list[str] = Field(default_factory=list)
    version: int = 1
    model: str
    enriched_at: UtcDatetime

    @model_serializer(mode="wrap")
    def _omit_defaults_of_version_2(self, handler: SerializerFunctionWrapHandler) -> dict[str, Any]:
        """Leave the version-2 fields out while they hold their defaults, so enrichments made
        before them stay byte-for-byte as stored (no one-time rewrite of listings.json)."""
        data = handler(self)
        for key, default in (
            ("category", None),
            ("non_tech", False),
            ("start_year", None),
            ("skills", []),
            ("version", 1),
        ):
            if data.get(key) == default:
                data.pop(key, None)
        return data


class Listing(_Model):
    id: str
    company: str
    company_slug: str
    title: Title
    category: Category
    locations: list[str]
    is_remote: bool
    url: str
    source: Source
    external_id: str
    date_posted: date | None = None
    first_seen: UtcDatetime
    # A date, not a datetime: it only changes once a day, so runs don't commit noise.
    last_seen: date
    status: Status = Status.open
    missed_runs: int = Field(default=0, ge=0)
    closed_at: UtcDatetime | None = None
    notified: bool = False
    enrichment: Enrichment | None = None

    @staticmethod
    def make_id(source: str, company_slug: str, external_id: str) -> str:
        return f"{source}:{company_slug}:{external_id}"

    @model_validator(mode="after")
    def _id_matches_parts(self) -> Listing:
        expected = self.make_id(self.source, self.company_slug, self.external_id)
        if self.id != expected:
            raise ValueError(f"id {self.id!r} does not match expected {expected!r}")
        return self


class HealthRecord(_Model):
    """Per-company fetcher health, stored in data/health.json.

    Only fields that change when something actually happens are stored (no per-run timestamps),
    so a quiet run leaves health.json byte-for-byte unchanged.
    """

    company_slug: str
    last_success: date | None = None  # day of the last successful fetch
    consecutive_failures: int = Field(default=0, ge=0)
    last_error: str | None = None
    last_count: int | None = Field(
        default=None, ge=0
    )  # postings at the last zero / non-zero change
    # When a fetch first returned 0 postings after a previous non-zero one.
    zero_since: UtcDatetime | None = None
    # True once the owner was told this company is failing; cleared when they're told it recovered.
    failure_alerted: bool = False


class _UniqueKeyLoader(yaml.SafeLoader):
    """SafeLoader that refuses a repeated key. Plain YAML keeps the last one and drops the
    others without a word, which once hid a company's current note behind a stale one."""

    def construct_mapping(self, node: yaml.MappingNode, deep: bool = False) -> dict:
        seen = set()
        for key_node, _ in node.value:
            if key_node.tag == "tag:yaml.org,2002:merge":  # `<<: *anchor`, not a real key
                continue
            key = self.construct_object(key_node, deep=deep)
            if key in seen:
                raise yaml.constructor.ConstructorError(
                    None, None, f"duplicate key {key!r}", key_node.start_mark
                )
            seen.add(key)
        return super().construct_mapping(node, deep)


def load_companies(path: Path) -> list[Company]:
    """Load and validate data/companies.yaml (a mapping with a `companies` list)."""
    raw = yaml.load(path.read_text(encoding="utf-8"), Loader=_UniqueKeyLoader) or {}
    return [Company.model_validate(entry) for entry in raw.get("companies") or []]
