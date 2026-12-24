from tests.test_enrich import NOW, listing
from tracker import enrich, site_export
from tracker.models import ENRICHMENT_VERSION, Category, Enrichment
from tracker.skills import find_skills


def test_finds_only_what_the_text_names_in_order():
    assert find_skills("Strong C++ and Python; SQL a plus.") == ["C++", "Python", "SQL"]
    assert find_skills("JavaScript, Node.js and React Native") == [
        "JavaScript",
        "Node.js",
        "React",
    ]
    assert find_skills("You will excel, react to changes, spark ideas and go far.") == []
    assert find_skills("React to incidents quickly. Swift action matters.") == []
    assert len(find_skills("Python Java SQL AWS Docker Linux Git")) == 5


async def test_older_enrichment_gets_skills_without_asking_the_model():
    class Never:
        async def complete(self, system, user):
            raise AssertionError("the model must not be asked")

    li = listing(1)
    li.enrichment = Enrichment(model="m", enriched_at=NOW, version=2, category=Category.swe)

    async def describe(_):
        return "We use Python and Docker."

    assert await enrich.enrich_new(Never(), "m", [li], describe, now=NOW, pause=0) == 1
    assert li.enrichment.skills == ["Python", "Docker"]
    assert li.enrichment.category == Category.swe
    assert li.enrichment.version == ENRICHMENT_VERSION
    assert site_export.to_record(li)["skills"] == ["Python", "Docker"]
