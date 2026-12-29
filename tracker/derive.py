"""Values worked out from stored data when it is shown (README, site.json), never stored.

Keeping them out of listings.json means changing a rule here never rewrites the data file.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date

from tracker.filters import INDIA, _words, is_tech, non_tech_category
from tracker.models import NON_TECH_CATEGORIES, Category, Company, Listing, Status, Term

REMOTE = "Remote"
INDIA_GENERIC = "India (multiple)"

# Canonical city -> every spelling that means it. Matching is whole-word, like the India filter.
CITIES: dict[str, re.Pattern[str]] = {
    "Bengaluru": _words("bengaluru", "bangalore"),
    "Hyderabad": _words("hyderabad", "secunderabad"),
    "Pune": _words("pune"),
    "Mumbai": _words("mumbai", "navi mumbai", "thane"),
    "Gurugram": _words("gurugram", "gurgaon"),
    "Noida": _words("noida", "greater noida"),
    "Delhi": _words("delhi", "new delhi", "delhi ncr"),
    "Chennai": _words("chennai"),
    "Kolkata": _words("kolkata", "calcutta"),
    "Ahmedabad": _words("ahmedabad"),
    "Kochi": _words("kochi", "cochin"),
    "Thiruvananthapuram": _words("thiruvananthapuram", "trivandrum"),
    "Jaipur": _words("jaipur"),
    "Indore": _words("indore"),
    "Chandigarh": _words("chandigarh", "mohali"),
    "Coimbatore": _words("coimbatore"),
    "Mysuru": _words("mysuru", "mysore"),
}


def _plain(text: str) -> str:
    """Drop accents ("Karnātaka" -> "Karnataka") so spellings compare equal."""
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def canonical_cities(locations: list[str], is_remote: bool) -> list[str]:
    """The cities a listing is in, in the order they are posted, plus "Remote" when remote.

    A posting that only says "India" gets "India (multiple)"; one with no recognisable place gets
    nothing (the quality report lists those strings so the map can grow)."""
    found: list[str] = []
    for location in locations:
        text = _plain(location)
        for city, pattern in CITIES.items():
            if pattern.search(text) and city not in found:
                found.append(city)
    if not found and any(INDIA.search(_plain(loc)) for loc in locations):
        found.append(INDIA_GENERIC)
    if is_remote and REMOTE not in found:
        found.append(REMOTE)
    return found


@dataclass(frozen=True)
class TitleHints:
    term: Term | None = None
    start_year: int | None = None
    batches: tuple[int, ...] = ()


_YEAR = r"(20[2-3]\d)"
_BATCH = re.compile(
    rf"(?:class of|batch(?: of)?|graduating(?: in)?|graduates?(?: of)?)\s*{_YEAR}"
    rf"|{_YEAR}\s*(?:batch|graduates?|passouts?|pass[- ]outs?)",
    re.IGNORECASE,
)
_ANY_YEAR = re.compile(rf"(?<!\d){_YEAR}(?!\d)")
_TERMS = (
    (Term.six_month, re.compile(r"\b(?:6|six)[\s-]*months?\b", re.IGNORECASE)),
    (Term.summer, re.compile(r"\bsummer\b", re.IGNORECASE)),
    (Term.winter, re.compile(r"\bwinter\b", re.IGNORECASE)),
)


def title_hints(title: str) -> TitleHints:
    """What a title itself says. "Class of 2027" is a graduation batch; a bare "2027" (as in
    "IGTC Interns 2027") is the year the internship runs. "FY27" style codes are ambiguous and
    ignored."""
    batches = sorted({int(next(g for g in m.groups() if g)) for m in _BATCH.finditer(title)})
    in_batch = {y for y in batches}
    years = sorted({int(m.group(1)) for m in _ANY_YEAR.finditer(title)} - in_batch)
    term = next((t for t, pattern in _TERMS if pattern.search(title)), None)
    return TitleHints(term, years[0] if len(years) == 1 else None, tuple(batches))


def effective_category(listing: Listing) -> Category:
    """The title's category; when the title says nothing, the one the posting text supports."""
    if is_non_tech(listing):
        kept = listing.category in NON_TECH_CATEGORIES
        return listing.category if kept else non_tech_category(listing.title)
    if listing.category == Category.other and listing.enrichment and listing.enrichment.category:
        return listing.enrichment.category
    return listing.category


STALE_AFTER_DAYS = 90


def is_stale(listing: Listing, today: date) -> bool:
    """Posted by the company more than STALE_AFTER_DAYS ago: no alert, flagged in the README.

    An unknown date is not stale. Some sites bump the date on a re-post, so this misses those."""
    posted = listing.date_posted
    return posted is not None and (today - posted).days > STALE_AFTER_DAYS


def is_non_tech(listing: Listing) -> bool:
    """Not a tech internship: on the website, but not in the channel or the README."""
    # The title is checked again so that a filter fix also reaches what an older filter let in.
    return (
        listing.category in NON_TECH_CATEGORIES
        or not is_tech(listing.title)
        or bool(listing.enrichment and listing.enrichment.non_tech)
    )


def is_unchecked(listing: Listing, companies: Mapping[str, Company]) -> bool:
    """Open at a company that is switched off: nobody checks it any more, so do not show it.

    It is not closed (we do not know that it ended) and comes back if the company is re-enabled."""
    company = companies.get(listing.company_slug)
    return listing.status == Status.open and company is not None and not company.enabled


def batches(listing: Listing) -> list[int]:
    stored = listing.enrichment.eligible_batches if listing.enrichment else None
    return list(stored or title_hints(listing.title).batches)


def term(listing: Listing) -> Term:
    stored = listing.enrichment.term if listing.enrichment else Term.unknown
    return stored if stored != Term.unknown else title_hints(listing.title).term or Term.unknown


def start_year(listing: Listing) -> int | None:
    stored = listing.enrichment.start_year if listing.enrichment else None
    return stored or title_hints(listing.title).start_year


_MBA = re.compile(r"\b(?:mba|pgdm|master of business administration)\b", re.IGNORECASE)
# Upper case "BE", "ME", "BS" and "MS" are degrees; the same letters in lower case are words.
_LEVELS = (
    (
        "UG",
        re.compile(
            r"(?i:bachelor|\bb\.?\s?tech\b|\bb\.\s?e\b|\bb\.?\s?sc\b|\bb\.s\.|\bbca\b|undergrad)"
            r"|\bB[ES]\b"
        ),
    ),
    (
        "PG",
        re.compile(
            r"(?i:master|\bm\.?\s?tech\b|\bm\.\s?e\b|\bm\.?\s?sc\b|\bm\.s\.|\bmca\b|\bph\.?\s?d\b"
            r"|post[- ]?graduat)|\bM[ES]\b"
        ),
    ),
)


def degree_levels(listing: Listing) -> list[str]:
    """UG / PG / MBA, from the degree the posting asks for. A subject alone ("Computer Science")
    names no level."""
    text = (listing.enrichment.degree if listing.enrichment else None) or ""
    rest = _MBA.sub(" ", text)  # "Master of Business Administration" is MBA, not also PG
    found = [name for name, pattern in _LEVELS if pattern.search(rest)]
    return found + ["MBA"] if rest != text else found


# The site and the channel already say this is the stipend.
_STIPEND_WORD = re.compile(r"\bstipend\b\s*(?:of\b|is\b|[:\-–])?", re.IGNORECASE)


def paid(listing: Listing) -> str | None:
    """The stipend, only when it says an amount: "competitive stipend" tells a student nothing."""
    text = (listing.enrichment.stipend if listing.enrichment else None) or ""
    if "[" in text:  # an unfilled template, such as "€[Min]–€[Max pay zone 2]"
        return None
    text = " ".join(_STIPEND_WORD.sub(" ", text).split()).strip(" .,;:-–")
    return text if len(text) <= 80 and any(ch.isdigit() for ch in text) else None
