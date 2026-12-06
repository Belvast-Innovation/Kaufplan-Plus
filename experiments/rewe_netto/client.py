"""The only code of the experiment that talks HTTP: serial, slow, counted and logged."""

from __future__ import annotations

import csv
import datetime as dt
import json
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol
from urllib.parse import urlsplit

from kef_scraper.robots import Rule, is_allowed, parse_rules

import config

LOG_NAME = "request_log.csv"
LOG_FIELDS = ("timestamp", "source", "url", "user_agent", "status", "bytes", "seconds", "note")
CLOSED = "blocked twice: source closed"  # a marker row, not a request
BLOCK_STATUS = frozenset({403, 429})
# Text of the challenge pages of the bot managers seen on these sites.
CHALLENGE_MARKERS = ("challenge-platform", "cf-chl", "Just a moment...", "Access Denied")


class Stop(RuntimeError):
    """The experiment may not send this request. Nothing was sent."""


class Blocked(Stop):
    """The source answered 403, 429 or a challenge page twice. The source is closed."""


@dataclass(frozen=True, slots=True)
class Response:
    status: int
    headers: Mapping[str, str]
    content: bytes

    @property
    def text(self) -> str:
        return self.content.decode("utf-8", errors="replace")


class Transport(Protocol):
    def __call__(self, url: str, headers: Mapping[str, str]) -> Response: ...


def http_transport(url: str, headers: Mapping[str, str]) -> Response:
    import requests

    resp = requests.get(
        url, headers=dict(headers), timeout=config.TIMEOUT_S, allow_redirects=False, stream=True
    )
    content = resp.raw.read(config.MAX_BYTES + 1, decode_content=True)
    if len(content) > config.MAX_BYTES:
        raise Stop(f"{url}: larger than {config.MAX_BYTES} bytes")
    return Response(resp.status_code, dict(resp.headers), content)


def is_challenge(resp: Response) -> bool:
    if resp.status in BLOCK_STATUS:
        return True
    kind = resp.headers.get("Content-Type", resp.headers.get("content-type", ""))
    if "html" not in kind:
        return False
    head = resp.content[:20_000].decode("utf-8", errors="replace")
    return any(marker in head for marker in CHALLENGE_MARKERS)


class PoliteClient:
    """Requests of one source.

    The request log in `data_dir` is the memory between runs: it holds the number of requests
    sent so far and whether the source was closed after a block.
    """

    def __init__(
        self,
        source: str,
        *,
        data_dir: Path | None = None,
        transport: Transport = http_transport,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        now: Callable[[], dt.datetime] = lambda: dt.datetime.now(dt.UTC),
    ) -> None:
        self.source = source
        self.base = config.SOURCES[source]
        self.hosts = (urlsplit(self.base).netloc, *config.EXTRA_HOSTS[source])
        self.data_dir = config.DATA_DIR if data_dir is None else data_dir
        self._transport = transport
        self._sleep = sleep
        self._clock = clock
        self._now = now
        self._last: float | None = None
        self._rules: dict[str, list[Rule]] = {}

    # --- the log ---

    @property
    def log_path(self) -> Path:
        return self.data_dir / LOG_NAME

    def _all_rows(self) -> list[dict[str, str]]:
        if not self.log_path.exists():
            return []
        with self.log_path.open(newline="", encoding="utf-8") as f:
            return list(csv.DictReader(f))

    def _rows(self) -> list[dict[str, str]]:
        return [row for row in self._all_rows() if row["source"] == self.source]

    @property
    def sent(self) -> int:
        return sum(1 for row in self._rows() if row["note"] != CLOSED)

    @property
    def closed(self) -> bool:
        return any(row["note"] == CLOSED for row in self._rows())

    def _log(self, url: str, resp: Response, seconds: float, note: str) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        new = not self.log_path.exists()
        with self.log_path.open("a", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, LOG_FIELDS)
            if new:
                writer.writeheader()
            writer.writerow(
                {
                    "timestamp": self._now().isoformat(timespec="seconds"),
                    "source": self.source,
                    "url": url,
                    "user_agent": config.USER_AGENT,
                    "status": resp.status,
                    "bytes": len(resp.content),
                    "seconds": f"{seconds:.2f}",
                    "note": note,
                }
            )

    def _keep_headers(self, url: str, resp: Response) -> None:
        blocked = self.data_dir / "blocked"
        blocked.mkdir(parents=True, exist_ok=True)
        stamp = self._now().strftime("%Y%m%dT%H%M%S")
        record = {"url": url, "status": resp.status, "headers": dict(resp.headers)}
        path = blocked / f"{self.source}-{stamp}-{self.sent}.json"
        path.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")

    # --- requests ---

    def _send(self, url: str, referer: str | None, note: str) -> Response:
        if self.closed:
            raise Stop(f"{self.source}: closed after a block")
        if self.sent >= config.MAX_REQUESTS:
            raise Stop(f"{self.source}: {config.MAX_REQUESTS} requests used up")
        wait = config.MIN_DELAY_S - self._since_last()
        if wait > 0:
            self._sleep(wait)
        headers = {"User-Agent": config.USER_AGENT, **config.HEADERS}
        if referer:
            headers["Referer"] = referer
        start = self._clock()
        try:
            resp = self._transport(url, headers)
        finally:
            self._last = self._clock()
        self._log(url, resp, self._last - start, note)
        return resp

    def _since_last(self) -> float:
        """Seconds since the last request of the experiment, in this run or an earlier one."""
        if self._last is not None:
            return self._clock() - self._last
        stamps = [row["timestamp"] for row in self._all_rows()]
        if not stamps:
            return config.MIN_DELAY_S
        return (self._now() - dt.datetime.fromisoformat(max(stamps))).total_seconds()

    def _fetch(self, url: str, referer: str | None) -> Response:
        resp = self._send(url, referer, "")
        if not is_challenge(resp):
            return resp
        self._keep_headers(url, resp)
        self._sleep(config.BLOCK_PAUSE_S)
        resp = self._send(url, referer, "retry after a block")
        if not is_challenge(resp):
            return resp
        self._keep_headers(url, resp)
        self._log(url, resp, 0.0, CLOSED)
        raise Blocked(f"{url}: status {resp.status} twice")

    def robots(self, host: str | None = None) -> str:
        """Fetch and keep robots.txt of the source's host (or of one of its extra hosts)."""
        host = host or self.hosts[0]
        if host not in self.hosts:
            raise Stop(f"{host}: not a host of {self.source}")
        resp = self._fetch(f"https://{host}/robots.txt", None)
        if resp.status == 404:
            text = ""  # no robots.txt: nothing is disallowed
        elif resp.status == 200:
            text = resp.text
        else:
            raise Stop(f"robots.txt of {host}: status {resp.status}")
        self.data_dir.mkdir(parents=True, exist_ok=True)
        day = self._now().date().isoformat()
        (self.data_dir / f"robots-{host}-{day}.txt").write_text(text, encoding="utf-8")
        self._rules[host] = parse_rules(text, config.USER_AGENT)
        return text

    def load_robots(self, host: str, text: str) -> None:
        """Use a robots.txt saved by an earlier run of the same day."""
        self._rules[host] = parse_rules(text, config.USER_AGENT)

    def allowed(self, url: str) -> bool:
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.netloc not in self.hosts:
            raise Stop(f"{url}: not a host of {self.source}")
        if parts.netloc not in self._rules:
            raise Stop(f"{parts.netloc}: robots.txt was not read")
        path = parts.path or "/"
        return is_allowed(
            self._rules[parts.netloc], path + (f"?{parts.query}" if parts.query else "")
        )

    def get(self, url: str, *, referer: str | None = None) -> Response:
        if not self.allowed(url):
            raise Stop(f"{url}: disallowed by robots.txt")
        return self._fetch(url, referer)
