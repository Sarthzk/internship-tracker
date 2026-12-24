from datetime import timedelta

from tests.test_enrich import NOW, listing
from tracker import history


def test_counts_by_month_and_keeps_months_whose_postings_were_deleted(tmp_path):
    a, b = listing(1), listing(2)
    slug, this_month = a.company_slug, history.month(a.first_seen)
    old = {slug: {"2020-01": 4, this_month: 9}, "gone": {"2020-02": 1}}
    counted = history.count([a, b], old, NOW)
    # Old months survive; a recent month is recounted, so a corrected filter lowers it.
    assert counted == {slug: {"2020-01": 4, this_month: 2}, "gone": {"2020-02": 1}}
    later = NOW + timedelta(days=400)
    assert history.count([], counted, later) == counted

    assert history.generate(tmp_path, [a, b], NOW)
    assert not history.generate(tmp_path, [a, b], NOW)  # a quiet run leaves the file alone
