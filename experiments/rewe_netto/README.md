# REWE / Netto feasibility experiment

> **Archived, for reference only.** The experiment is finished and this branch is not meant to be
> merged. Result: both sites turn scripted requests away (403 on the first page after robots.txt,
> also on the one retry), so fetching their offers from a server is not possible without
> circumventing the block, which this project does not do. Nothing here runs on a schedule.

Answers one question: can the offers of REWE and Netto Marken-Discount be read and structured with
the project's current stack (requests, BeautifulSoup, lxml, pypdf)? It is an experiment, not a
feature: nothing here is part of the scraper, the site or any workflow.

Rules the code enforces:

- robots.txt is fetched first and every request is checked against it, with the scraper's parser
  (wildcards included).
- Requests are serial, at least 5 seconds apart, and 30 at most per source over all runs (the
  request log is the counter).
- A 403, a 429 or a bot challenge page is retried once, unchanged, after 60 seconds. If that fails
  too, the source is closed for good and the response headers are kept.
- Everything fetched and everything parsed from it stays in `data/`, which git ignores. Tests use
  hand-written samples only.

Run by hand, from this directory:

```sh
uv run --project ../../scraper python fetch_pages.py rewe robots
uv run --project ../../scraper python fetch_pages.py rewe get <url> [--referer <url>]
uv run --project ../../scraper ruff check . && uv run --project ../../scraper ruff format --check .
uv run --project ../../scraper mypy && uv run --project ../../scraper pytest
```
