"""Build (or update) a link-feed page from items in JSON, JSONL or CSV.

    python build_feed.py items.json --out ./my-feed [--config feed.config.json]
    python build_feed.py more.jsonl --out ./my-feed          # incremental: only new items are added
    python build_feed.py --out ./my-feed --emit-only          # re-write the page from data/store.json
    python build_feed.py items.csv --out ./my-feed --title "Design Inspiration" --group-label Boards --item-noun links

The input format is documented in references/schema.md. Re-running with the same input changes nothing;
items with an id (or URL) already in the store keep their likes/notes and get new fields merged in.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from feedlib import (URL_RE, canon_url, clean_url, domain_of, emit, load_store, now_ms, save_image,  # noqa: E402
                     save_store, sha, slugify)

CONFIG_KEYS = {"title", "brand", "groupLabel", "groupLabelSingular", "itemNoun", "itemNounSingular", "groups",
               "groupColors", "taxonomy", "accent", "storageKey", "about", "topicShelves", "audience"}


def read_items(path: Path) -> list[dict]:
    text = path.read_text(encoding="utf-8-sig")
    if path.suffix.lower() == ".csv":
        rows = list(csv.DictReader(text.splitlines()))
        for r in rows:
            for k in ("topics", "groups", "urls"):
                if r.get(k):
                    r[k] = [x.strip() for x in re.split(r"[;|]", r[k]) if x.strip()]
        return rows
    if path.suffix.lower() == ".jsonl":
        return [json.loads(l) for l in text.splitlines() if l.strip()]
    data = json.loads(text)
    if isinstance(data, dict):
        data = data.get("items") or data.get("posts") or data.get("links") or []
    return data


def parse_date(v, fallback: int) -> int:
    if v in (None, ""):
        return fallback
    if isinstance(v, (int, float)) or (isinstance(v, str) and re.fullmatch(r"\d+(\.\d+)?", v)):
        n = float(v)
        return int(n * 1000 if n < 1e12 else n)
    s = str(v).strip().replace("Z", "+00:00")
    for fmt in (None, "%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d"):
        try:
            d = datetime.fromisoformat(s) if fmt is None else datetime.strptime(s, fmt)
            if d.tzinfo is None:
                d = d.replace(tzinfo=timezone.utc)
            return int(d.timestamp() * 1000)
        except ValueError:
            continue
    return fallback


def as_list(v) -> list:
    if v in (None, ""):
        return []
    return v if isinstance(v, list) else [v]


def norm_summary(v):
    if not v:
        return None
    if isinstance(v, str):
        first = re.split(r"(?<=[.!?])\s", v.strip(), maxsplit=1)[0]
        return {"tldr": first, "summary": v.strip(), "key_points": [], "why_it_matters": "", "basis": "partial"}
    return {"tldr": v.get("tldr") or "", "summary": v.get("summary") or "", "key_points": as_list(v.get("key_points")),
            "why_it_matters": v.get("why_it_matters") or "", "content_type": v.get("content_type") or "",
            "basis": v.get("basis") or "partial", "source_via": v.get("source_via") or ""}


def normalize(raw: dict, idx: int, base_ms: int, src_dir: Path, out: Path, default_group: str) -> dict:
    text = (raw.get("text") or raw.get("note") or raw.get("comment") or "").strip()
    urls = [clean_url(u) for u in as_list(raw.get("urls")) or as_list(raw.get("url")) or as_list(raw.get("link"))]
    if not urls:
        urls = [clean_url(u) for u in URL_RE.findall(text)]
    urls = list(dict.fromkeys(u for u in urls if u))
    groups = [str(g) for g in (as_list(raw.get("groups")) or as_list(raw.get("group")) or as_list(raw.get("channel")))]
    if not groups and default_group:
        groups = [default_group]
    files = []
    for f in as_list(raw.get("files")) + as_list(raw.get("attachments")):
        f = {"path": f} if isinstance(f, str) else f
        fp = (src_dir / (f.get("path") or f.get("file") or "")).resolve()
        if fp.is_file():
            is_img = (f.get("type") or "").startswith("image/") or fp.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".gif")
            stored = save_image(fp, out, sha(str(fp), 16)) if is_img else None
            if not stored:
                (out / "media").mkdir(parents=True, exist_ok=True)
                stored = f"media/{sha(str(fp), 16)}{fp.suffix.lower()}"
                (out / stored).write_bytes(fp.read_bytes())
            ftype = "image/webp" if stored.endswith(".webp") else (f.get("type") or "")
            files.append({"file": stored, "name": f.get("name") or fp.name, "type": ftype})

    kind = raw.get("kind") or ("link" if urls else ("media" if files else "discussion"))
    if raw.get("id"):
        pid = "i" + sha(str(raw["id"]), 11)
    elif urls:
        pid = sha(canon_url(urls[0]))
    else:
        pid = sha((text or json.dumps(raw, sort_keys=True)) + str(raw.get("date", "")))

    image = (raw.get("image") or raw.get("thumbnail") or "").strip()
    if image and not re.match(r"^(https?:|data:)", image):
        ip = (src_dir / image).resolve()
        image = save_image(ip, out, sha(str(ip), 16)) if ip.is_file() else ""
    preview = {"url": urls[0] if urls else "", "title": (raw.get("title") or "").strip(),
               "description": (raw.get("description") or raw.get("desc") or "").strip(), "image": image}
    return {
        "id": pid, "_explicit_id": bool(raw.get("id")), "kind": kind, "channel": groups[0] if groups else "", "channels": groups,
        "author": (raw.get("author") or raw.get("by") or "").strip(),
        "date": parse_date(raw.get("date") or raw.get("created") or raw.get("published"), base_ms - idx * 1000),
        "text": text or " ".join(urls), "urls": urls, "domain": domain_of(urls[0]) if urls else "",
        "previews": [preview] if any(preview[k] for k in ("title", "description", "image")) else [],
        "attachments": files,
        "reactions": [r for r in as_list(raw.get("reactions")) if isinstance(r, dict)],
        "comments": [{"author": c.get("author") or "", "date": parse_date(c.get("date"), base_ms), "text": c.get("text") or ""}
                     for c in as_list(raw.get("comments")) if isinstance(c, dict)],
        "shares": [],
        "topics": [str(t) for t in as_list(raw.get("topics") or raw.get("tags"))],
        "summary": norm_summary(raw.get("summary")),
    }


def merge_into(old: dict, new: dict) -> None:
    """Refresh an existing item without losing what earlier steps added (previews, summaries, topics)."""
    for k in ("author", "text", "kind"):
        if new.get(k):
            old[k] = new[k]
    if new["previews"]:
        pv = old["previews"][0] if old.get("previews") else {}
        for k, v in new["previews"][0].items():
            if v:
                pv[k] = v
        old["previews"] = [pv] + (old.get("previews") or [])[1:]
    for k in ("topics", "comments", "reactions", "attachments"):
        if new[k]:
            old[k] = new[k]
    if new["summary"]:
        old["summary"] = new["summary"]
    if new["channels"]:
        old["channels"] = list(dict.fromkeys((old.get("channels") or []) + new["channels"]))
        old["channel"] = old.get("channel") or new["channel"]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("inputs", nargs="*", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--config", type=Path, help="JSON file with title, brand, groupLabel, itemNoun, groups, taxonomy, ...")
    ap.add_argument("--title")
    ap.add_argument("--group-label")
    ap.add_argument("--item-noun")
    ap.add_argument("--default-group", default="", help="group for items that name none")
    ap.add_argument("--replace", action="store_true", help="start from an empty store (likes/notes in browsers stay keyed by id)")
    ap.add_argument("--emit-only", action="store_true")
    a = ap.parse_args()
    out = a.out.resolve()
    st = load_store(out)
    if a.replace:
        st["items"], st["imports"] = {}, []

    cfg = st["config"]
    if a.config:
        c = json.loads(a.config.read_text(encoding="utf-8-sig"))
        unknown = set(c) - CONFIG_KEYS
        if unknown:
            print("note: unknown config keys ignored by the page:", ", ".join(sorted(unknown)))
        cfg.update(c)
    if a.title:
        cfg["title"] = a.title
    if a.group_label:
        cfg["groupLabel"] = a.group_label
    if a.item_noun:
        cfg["itemNoun"] = a.item_noun
    cfg.setdefault("title", "Link Feed")
    cfg.setdefault("storageKey", "feed-" + slugify(cfg["title"]))

    if not a.emit_only:
        if not a.inputs:
            sys.exit("Give at least one input file, or --emit-only.")
        items = st["items"]
        by_canon = {canon_url(p["urls"][0]): pid for pid, p in items.items() if p.get("urls")}
        batch_id, added, merged, dupes = now_ms(), 0, 0, 0
        base = now_ms()
        for path in a.inputs:
            raws = read_items(path)
            for i, raw in enumerate(raws):
                if isinstance(raw, str):
                    raw = {"url": raw}
                n = normalize(raw, i, base, path.resolve().parent, out, a.default_group)
                explicit = n.pop("_explicit_id")
                old = items.get(n["id"])
                # same URL-derived id but a different sharing (other date or group) = a re-share, not an edit
                reshare = old is not None and not explicit and (old["date"] != n["date"] or old["channel"] != n["channel"])
                if old is not None and not reshare:
                    merge_into(old, n)
                    merged += 1
                    continue
                c = canon_url(n["urls"][0]) if n["urls"] else None
                if c and c in by_canon and (by_canon[c] != n["id"] or reshare):
                    first = items[by_canon[c]]
                    share = {"channel": n["channel"], "author": n["author"], "date": n["date"], "text": n["text"]}
                    if not any(s["date"] == share["date"] and s["channel"] == share["channel"] for s in first["shares"]) \
                            and not (first["date"] == n["date"] and first["channel"] == n["channel"]):
                        first["shares"].append(share)
                        for g in n["channels"]:
                            if g not in first["channels"]:
                                first["channels"].append(g)
                    dupes += 1
                    continue
                n["imported"] = batch_id
                items[n["id"]] = n
                if c:
                    by_canon[c] = n["id"]
                added += 1
        if added:
            st["imports"].append({"id": batch_id, "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                                  "source": ", ".join(p.name for p in a.inputs), "count": added})
        print(f"Added {added} new, refreshed {merged}, merged {dupes} duplicate links into earlier items.")

    save_store(out, st)
    rep = emit(out, st)
    print(f"Page: {out / 'index.html'}  ({rep['posts']} {cfg.get('itemNoun', 'posts')}, {rep['channels']} groups, "
          f"{rep['topics']} topics, {rep['summaries']} with summaries, {rep['untagged']} without topics)")
    need_meta = sum(1 for p in st["items"].values() if p.get("urls") and not (p.get("previews") and p["previews"][0].get("title")))
    if need_meta:
        print(f"{need_meta} items have no title/preview yet: run scripts/fetch_meta.py --out {out}")


if __name__ == "__main__":
    main()
