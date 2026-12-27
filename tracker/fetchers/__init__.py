"""Fetchers: one module per ATS, each exposing `fetch(company, client)`.

Importing this package registers every built fetcher in `tracker.fetchers.base`.
"""

from tracker.fetchers import (  # noqa: F401  (registers fetchers)
    ashby,
    eightfold,
    freshteam,
    greenhouse,
    keka,
    lever,
    oracle_hcm,
    phenom,
    smartrecruiters,
    successfactors,
    workable,
    workday,
    zoho_recruit,
)
from tracker.fetchers.base import FetchError, get_fetcher
from tracker.fetchers.custom import (  # noqa: F401  (registers fetchers)
    amazon,
    amd,
    apple,
    atlassian,
    barclays,
    goldman,
    google,
    juspay,
    quadeye,
    rippling,
)

__all__ = ["FetchError", "get_fetcher"]
