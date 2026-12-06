"""Settings of the experiment. Change them here, not in the code."""

from __future__ import annotations

from pathlib import Path

DATA_DIR = Path(__file__).parent / "data"  # git-ignored: raw responses, logs, results

# A common desktop browser. Sent with every request, together with `HEADERS`.
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)
HEADERS = {
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "de-DE,de;q=0.9,en;q=0.5",
}

MIN_DELAY_S = 5.0  # between two requests of the experiment, whatever the source
MAX_REQUESTS = 30  # per source, over all runs; retries count
BLOCK_PAUSE_S = 60.0  # before the one retry of a blocked request
TIMEOUT_S = 60.0
MAX_BYTES = 250_000_000

# Base address of each source. Requests to other hosts are refused unless the host is added to
# `EXTRA_HOSTS` of the source; its robots.txt is then read and obeyed like the main one.
SOURCES = {
    "rewe": "https://www.rewe.de",
    "netto": "https://www.netto-online.de",
}
EXTRA_HOSTS: dict[str, tuple[str, ...]] = {"rewe": (), "netto": ()}
