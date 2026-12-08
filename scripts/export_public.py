"""Write an anonymized, links-only copy of a feed for publishing (a website, a shared drive).

    python export_public.py --out ./my-feed --to ./public-copy
    python export_public.py --out ./my-feed --to ./public-copy --no-groups    # also hide group/channel names
    python export_public.py --out ./my-feed --to ./public-copy --replace      # overwrite an existing copy

data/feed.js in a normal build holds EVERYTHING: author names, people's messages, replies, reactions
and uploaded files. This copy keeps only link items with their URL, preview, AI summary, topics and dates.
Dropped: authors, message text beyond the URLs, comments, reactions, attachments, discussion and media-only
items, and who re-shared a link. The page hides the sections that become empty, so it needs no special mode.
Only index.html, app.js, styles.css, data/feed.js and the preview images still in use are written.
"""
from __future__ import annotations

import argparse
import copy
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from feedlib import emit, load_store  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, required=True, help="the built feed folder")
    ap.add_argument("--to", type=Path, required=True, help="where to write the public copy")
    ap.add_argument("--no-groups", action="store_true", help="drop group/channel names too")
    ap.add_argument("--replace", action="store_true", help="overwrite --to if it already has files")
    a = ap.parse_args()
    src, dst = a.out.resolve(), a.to.resolve()
    if dst == src:
        sys.exit("--to must be a different folder from --out.")
    if dst.exists() and any(dst.iterdir()):
        if not a.replace:
            sys.exit(f"{dst} already has files. Pass --replace to overwrite it.")
        shutil.rmtree(dst)
    st = load_store(src)

    pub = {"version": 1, "config": copy.deepcopy(st["config"]), "imports": st["imports"], "items": {}}
    for pid, p in st["items"].items():
        if p.get("kind") != "link" or not p.get("urls"):
            continue
        q = {k: copy.deepcopy(v) for k, v in p.items()
             if k in ("id", "kind", "channel", "channels", "date", "urls", "domain", "previews", "imported", "topics", "summary")}
        q.update(author="", text=" ".join(p["urls"]), comments=[], reactions=[], attachments=[],
                 shares=[{"channel": s.get("channel", ""), "author": "", "date": s.get("date", 0), "text": ""} for s in p.get("shares", [])])
        if a.no_groups:
            q.update(channel="", channels=[])
            for s in q["shares"]:
                s["channel"] = ""
        q["previews"] = [{"url": v.get("url", ""), "title": v.get("title", ""), "description": v.get("description", ""),
                          "image": v.get("image", "")} for v in q.get("previews", [])]
        pub["items"][pid] = q

    dst.mkdir(parents=True, exist_ok=True)
    images = {v["image"] for q in pub["items"].values() for v in q["previews"] if v.get("image") and not re.match(r"^(https?:|data:)", v["image"])}
    missing = 0
    for rel in images:
        f = src / rel
        if f.is_file():
            (dst / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, dst / rel)
        else:
            missing += 1
    rep = emit(dst, pub)   # writes data/feed.js + template files only; no store.json, sources or caches
    size = sum(f.stat().st_size for f in dst.rglob("*") if f.is_file())
    dropped = len(st["items"]) - len(pub["items"])
    print(f"Public copy: {dst / 'index.html'}  ({rep['posts']} links, {len(images) - missing} images, "
          f"{dropped} non-link items dropped, {size / 1e6:.1f} MB)")
    print("Removed: author names, messages, replies, reactions, attachments" + (", group names" if a.no_groups else "")
          + ". Check the copy before publishing: summaries can still quote what a linked page says.")


if __name__ == "__main__":
    main()
