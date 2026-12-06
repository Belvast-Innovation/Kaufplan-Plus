from __future__ import annotations

import csv
import datetime as dt
import json
from collections.abc import Mapping
from pathlib import Path

import pytest

import config
from client import Blocked, PoliteClient, Response, Stop

ROBOTS = "User-agent: *\nDisallow: /intern/\nDisallow: /*/pdf/\nAllow: /angebote/\n"
PAGE = Response(200, {"Content-Type": "text/html"}, b"<html>Angebote</html>")
DENIED = Response(403, {"Content-Type": "text/html", "Server": "wall"}, b"<html>no</html>")


class World:
    """A scripted server and a clock that only moves when the client sleeps."""

    def __init__(self, answers: dict[str, list[Response]]) -> None:
        self.answers = answers
        self.requests: list[tuple[str, dict[str, str]]] = []
        self.sleeps: list[float] = []
        self.time = 0.0

    def transport(self, url: str, headers: Mapping[str, str]) -> Response:
        self.requests.append((url, dict(headers)))
        queue = self.answers[url]
        return queue.pop(0) if len(queue) > 1 else queue[0]

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.time += seconds

    def client(self, tmp_path: Path, source: str = "rewe") -> PoliteClient:
        return PoliteClient(
            source,
            data_dir=tmp_path,
            transport=self.transport,
            sleep=self.sleep,
            clock=lambda: self.time,
            now=lambda: dt.datetime(2026, 12, 6, 12, 0, tzinfo=dt.UTC),
        )


BASE = "https://www.rewe.de"


def world(**pages: list[Response]) -> World:
    answers = {f"{BASE}/robots.txt": [Response(200, {}, ROBOTS.encode())]}
    answers.update({f"{BASE}{path}": queue for path, queue in pages.items()})
    return World(answers)


def rows(tmp_path: Path) -> list[dict[str, str]]:
    with (tmp_path / "request_log.csv").open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def test_robots_is_read_before_anything_else(tmp_path: Path) -> None:
    w = world(**{"/angebote/": [PAGE]})
    client = w.client(tmp_path)
    with pytest.raises(Stop, match="was not read"):
        client.get(f"{BASE}/angebote/")
    assert w.requests == []


def test_disallowed_paths_are_not_requested(tmp_path: Path) -> None:
    w = world()
    client = w.client(tmp_path)
    client.robots()
    for path in ("/intern/x", "/frontend/catalogs/7/pdf/a.pdf"):
        with pytest.raises(Stop, match="disallowed"):
            client.get(f"{BASE}{path}")
    assert len(w.requests) == 1


def test_other_hosts_are_refused(tmp_path: Path) -> None:
    client = world().client(tmp_path)
    client.robots()
    with pytest.raises(Stop, match="not a host"):
        client.get("https://example.org/angebote/")
    with pytest.raises(Stop, match="not a host"):
        client.get("http://www.rewe.de/angebote/")


def test_requests_carry_the_browser_headers_and_keep_their_distance(tmp_path: Path) -> None:
    w = world(**{"/angebote/": [PAGE]})
    client = w.client(tmp_path)
    client.robots()
    assert client.get(f"{BASE}/angebote/", referer=f"{BASE}/").text == "<html>Angebote</html>"
    headers = w.requests[1][1]
    assert headers["User-Agent"] == config.USER_AGENT
    assert headers["Accept-Language"].startswith("de-DE")
    assert headers["Referer"] == f"{BASE}/"
    assert w.sleeps == [config.MIN_DELAY_S]


def test_a_new_run_waits_for_the_request_of_the_run_before(tmp_path: Path) -> None:
    w = world(**{"/angebote/": [PAGE]})
    w.client(tmp_path, "netto").load_robots("www.netto-online.de", ROBOTS)
    w.client(tmp_path).robots()
    later = w.client(tmp_path)  # the test's wall clock stands still: no time has passed
    later.load_robots("www.rewe.de", ROBOTS)
    later.get(f"{BASE}/angebote/")
    assert w.sleeps == [config.MIN_DELAY_S]


def test_every_request_is_logged(tmp_path: Path) -> None:
    w = world(**{"/angebote/": [PAGE]})
    client = w.client(tmp_path)
    client.robots()
    client.get(f"{BASE}/angebote/")
    log = rows(tmp_path)
    assert [r["url"] for r in log] == [f"{BASE}/robots.txt", f"{BASE}/angebote/"]
    assert log[1]["status"] == "200"
    assert log[1]["bytes"] == str(len(PAGE.content))
    assert log[1]["user_agent"] == config.USER_AGENT
    assert log[1]["timestamp"] == "2026-12-06T12:00:00+00:00"
    assert (tmp_path / "robots-www.rewe.de-2026-12-06.txt").read_text() == ROBOTS


def test_a_block_is_retried_once_after_a_minute(tmp_path: Path) -> None:
    w = world(**{"/angebote/": [DENIED, PAGE]})
    client = w.client(tmp_path)
    client.robots()
    assert client.get(f"{BASE}/angebote/").status == 200
    assert config.BLOCK_PAUSE_S in w.sleeps
    assert w.requests[1] == w.requests[2]  # the retry is the same request
    assert [r["note"] for r in rows(tmp_path)] == ["", "", "retry after a block"]
    kept = list((tmp_path / "blocked").iterdir())
    assert len(kept) == 1
    assert json.loads(kept[0].read_text())["headers"]["Server"] == "wall"


def test_two_blocks_close_the_source_for_later_runs(tmp_path: Path) -> None:
    w = world(**{"/angebote/": [DENIED], "/angebote/obst/": [PAGE]})
    client = w.client(tmp_path)
    client.robots()
    with pytest.raises(Blocked):
        client.get(f"{BASE}/angebote/")
    assert len(w.requests) == 3
    assert client.sent == 3  # the marker row is not a request
    assert len(list((tmp_path / "blocked").iterdir())) == 2
    later = w.client(tmp_path)
    later.load_robots("www.rewe.de", ROBOTS)
    with pytest.raises(Stop, match="closed"):
        later.get(f"{BASE}/angebote/obst/")
    assert len(w.requests) == 3
    assert w.client(tmp_path, "netto").closed is False


def test_a_challenge_page_with_status_200_counts_as_a_block(tmp_path: Path) -> None:
    page = Response(
        200, {"Content-Type": "text/html"}, b"<script src='/cdn-cgi/challenge-platform/x'>"
    )
    w = world(**{"/angebote/": [page]})
    client = w.client(tmp_path)
    client.robots()
    with pytest.raises(Blocked):
        client.get(f"{BASE}/angebote/")


def test_a_pdf_is_never_taken_for_a_challenge(tmp_path: Path) -> None:
    pdf = Response(200, {"Content-Type": "application/pdf"}, b"%PDF Access Denied")
    w = world(**{"/angebote/a.pdf": [pdf]})
    client = w.client(tmp_path)
    client.robots()
    assert client.get(f"{BASE}/angebote/a.pdf").status == 200


def test_the_budget_holds_over_runs(tmp_path: Path) -> None:
    w = world(**{"/angebote/": [PAGE]})
    first = w.client(tmp_path)
    first.robots()
    for _ in range(config.MAX_REQUESTS - 2):
        first.get(f"{BASE}/angebote/")
    second = w.client(tmp_path)
    second.load_robots("www.rewe.de", ROBOTS)
    second.get(f"{BASE}/angebote/")
    assert second.sent == config.MAX_REQUESTS
    with pytest.raises(Stop, match="used up"):
        second.get(f"{BASE}/angebote/")
    assert len(w.requests) == config.MAX_REQUESTS


def test_a_blocked_robots_txt_stops_the_source(tmp_path: Path) -> None:
    w = World({f"{BASE}/robots.txt": [DENIED]})
    with pytest.raises(Blocked):
        w.client(tmp_path).robots()
