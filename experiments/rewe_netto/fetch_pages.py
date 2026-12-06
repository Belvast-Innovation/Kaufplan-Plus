"""Fetch single pages by hand and keep them in `data/raw/`.

python fetch_pages.py <source> robots [--host <host>]
python fetch_pages.py <source> check <url>            # robots.txt verdict, no request
python fetch_pages.py <source> get <url> [--referer <url>] [--name <file name>]
"""

from __future__ import annotations

import argparse
import datetime as dt
import re
import sys
from urllib.parse import urlsplit

import config
from client import PoliteClient, Stop


def _file_name(url: str) -> str:
    parts = urlsplit(url)
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", f"{parts.netloc}{parts.path}").strip("_")
    return stem if "." in parts.path.rsplit("/", 1)[-1] else f"{stem}.html"


def _load_saved_robots(client: PoliteClient) -> None:
    """robots.txt is only good for the day it was fetched."""
    day = dt.datetime.now(dt.UTC).date().isoformat()
    for host in client.hosts:
        saved = client.data_dir / f"robots-{host}-{day}.txt"
        if saved.exists():
            client.load_robots(host, saved.read_text(encoding="utf-8"))


def main(argv: list[str] | None = None, client: PoliteClient | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", choices=sorted(config.SOURCES))
    parser.add_argument("action", choices=["robots", "check", "get"])
    parser.add_argument("url", nargs="?")
    parser.add_argument("--host")
    parser.add_argument("--referer")
    parser.add_argument("--name")
    args = parser.parse_args(argv)
    client = client or PoliteClient(args.source)
    try:
        if args.action == "robots":
            text = client.robots(args.host)
            print(f"robots.txt: {len(text)} characters; {client.sent} requests so far")
            return 0
        if not args.url:
            parser.error("a URL is required")
        _load_saved_robots(client)
        if args.action == "check":
            print("allowed" if client.allowed(args.url) else "disallowed")
            return 0
        resp = client.get(args.url, referer=args.referer)
    except Stop as e:
        print(f"stopped: {e}", file=sys.stderr)
        return 2
    raw = client.data_dir / "raw" / args.source
    raw.mkdir(parents=True, exist_ok=True)
    path = raw / (args.name or _file_name(args.url))
    path.write_bytes(resp.content)
    kind = resp.headers.get("Content-Type", resp.headers.get("content-type", "?"))
    location = resp.headers.get("Location", resp.headers.get("location", ""))
    print(f"{resp.status} {kind} {len(resp.content)} bytes -> {path.name} {location}".rstrip())
    print(f"{client.sent} of {config.MAX_REQUESTS} requests used")
    return 0


if __name__ == "__main__":
    sys.exit(main())
