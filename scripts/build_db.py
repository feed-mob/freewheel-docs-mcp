#!/usr/bin/env python3
"""Build data/db/docs.sqlite (FTS5) from scraped/*.md."""

import os
import re
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRAPED = ROOT / "scraped"
DB_DIR = ROOT / "data" / "db"
DB_PATH = DB_DIR / "docs.sqlite"

META_KEYS = ("Page ID", "URL", "Depth", "Last version", "Created at")


def parse_meta(text: str) -> dict[str, str]:
    meta: dict[str, str] = {}
    for line in text.splitlines():
        m = re.match(r"^\s*-\s+\*\*([^*]+):\*\*\s+(.+?)\s*$", line)
        if m and m.group(1).strip() in META_KEYS:
            meta[m.group(1).strip()] = m.group(2).strip()
    return meta


def parse_title(text: str) -> str:
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("# ") and not s.startswith("# Page"):
            return s.lstrip("# ").strip()
    return ""


def category_for(rel_path: Path) -> str:
    parts = rel_path.parts
    return parts[0] if len(parts) > 1 else "Root"


def iter_docs():
    for md in sorted(SCRAPED.rglob("*.md")):
        rel = md.relative_to(SCRAPED)
        text = md.read_text(encoding="utf-8", errors="replace")
        meta = parse_meta(text)
        title = parse_title(text) or rel.stem
        yield {
            "path": str(rel),
            "title": title,
            "url": meta.get("URL", ""),
            "page_id": meta.get("Page ID", ""),
            "category": category_for(rel),
            "content": text,
        }


def main() -> int:
    if not SCRAPED.is_dir():
        print(f"ERROR: {SCRAPED} not found. Unzip scraped.zip first.", file=sys.stderr)
        return 1
    DB_DIR.mkdir(parents=True, exist_ok=True)
    if DB_PATH.exists():
        DB_PATH.unlink()

    conn = sqlite3.connect(DB_PATH)
    conn.executescript(
        """
        CREATE VIRTUAL TABLE docs USING fts5(
          path UNINDEXED,
          title,
          url UNINDEXED,
          page_id UNINDEXED,
          category UNINDEXED,
          content,
          tokenize='porter unicode61'
        );
        """
    )
    n = 0
    for d in iter_docs():
        conn.execute(
            "INSERT INTO docs(path, title, url, page_id, category, content) VALUES (?,?,?,?,?,?)",
            (d["path"], d["title"], d["url"], d["page_id"], d["category"], d["content"]),
        )
        n += 1
    conn.execute("INSERT INTO docs(docs) VALUES('optimize')")
    conn.commit()
    conn.close()
    size_kb = DB_PATH.stat().st_size // 1024
    print(f"Built {DB_PATH} with {n} docs ({size_kb} KB).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
