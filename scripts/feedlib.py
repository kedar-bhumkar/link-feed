"""Shared helpers for the link-feed skill: paths, JSON I/O, URL normalisation, images, and emit()."""
from __future__ import annotations

import hashlib
import html
import json
import re
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

SKILL = Path(__file__).resolve().parent.parent
TEMPLATE = SKILL / "assets" / "template"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36"
SHORTENERS = {"share.google", "t.co", "bit.ly", "lnkd.in", "buff.ly", "tinyurl.com", "goo.gl", "ow.ly", "dlvr.it"}
TRACKING_PARAMS = {"t", "s", "si", "share_id", "ref", "ref_src", "ref_url", "fbclid", "gclid", "igshid", "mc_cid", "mc_eid", "rdt"}
URL_RE = re.compile(r"https?://[^\s<>\"']+")
IMG_MAX_W = 960


# ---------------------------------------------------------------- basics

def sha(s: str, n: int = 12) -> str:
    return hashlib.sha1(s.encode("utf-8")).hexdigest()[:n]


def load_json(p: Path, default):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def save_json(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(p)


def now_ms() -> int:
    return int(time.time() * 1000)


def store_path(out: Path) -> Path:
    return out / "data" / "store.json"


def load_store(out: Path) -> dict:
    st = load_json(store_path(out), None) or {}
    st.setdefault("version", 1)
    st.setdefault("config", {})
    st.setdefault("imports", [])
    st.setdefault("items", {})
    return st


def save_store(out: Path, st: dict) -> None:
    save_json(store_path(out), st)


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (s or "feed").lower()).strip("-") or "feed"


# ---------------------------------------------------------------- URLs

def clean_url(u: str) -> str:
    u = u.strip()
    while u and u[-1] in ".,;:!?)]}>'\"*":
        if u[-1] == ")" and u.count("(") >= u.count(")"):
            break
        u = u[:-1]
    return u


def canon_url(u: str) -> str:
    """Normalise a URL for duplicate detection (tracking params dropped, x/twitter and youtu.be unified)."""
    try:
        p = urlsplit(clean_url(u))
    except ValueError:
        return u.lower()
    host = (p.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    if host.startswith("m.") and host != "m.youtube.com":
        host = host[2:]
    if host in ("twitter.com", "mobile.twitter.com", "fxtwitter.com", "vxtwitter.com", "fixupx.com"):
        host = "x.com"
    path = p.path or "/"
    q = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True)
         if k.lower() not in TRACKING_PARAMS and not k.lower().startswith("utm_")]
    if host == "youtu.be":
        host, path, q = "youtube.com", "/watch", [("v", path.strip("/"))]
    elif host in ("youtube.com", "m.youtube.com"):
        host = "youtube.com"
        if path.startswith("/shorts/"):
            path, q = "/watch", [("v", path.split("/")[2])]
        q = [(k, v) for k, v in q if k == "v"]
    if host == "x.com":
        m = re.match(r"^/([^/]+)/status/(\d+)", path)
        if m:
            path, q = f"/i/status/{m.group(2)}", []
    if host == "github.com":
        q, path = [], path.lower()
    if host in ("reddit.com", "linkedin.com"):
        q = []
    path = path.rstrip("/") or "/"
    return urlunsplit(("https", host, path, urlencode(sorted(q)), ""))


def domain_of(u: str) -> str:
    try:
        h = (urlsplit(u).hostname or "").lower()
    except ValueError:
        return ""
    return h[4:] if h.startswith("www.") else h


# ---------------------------------------------------------------- images

def save_image(data_or_path, out: Path, key: str) -> str | None:
    """Store an image under <out>/media as WebP (max 960 px wide). Returns the page-relative path.
    Falls back to a plain copy when Pillow is missing or the image can't be decoded."""
    media = out / "media"
    media.mkdir(parents=True, exist_ok=True)
    try:
        from PIL import Image
        import io
        src = io.BytesIO(data_or_path) if isinstance(data_or_path, (bytes, bytearray)) else data_or_path
        with Image.open(src) as im:
            im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
            if im.width > IMG_MAX_W:
                im = im.resize((IMG_MAX_W, round(im.height * IMG_MAX_W / im.width)), Image.LANCZOS)
            name = f"{key}.webp"
            im.save(media / name, "WEBP", quality=78, method=6)
            return f"media/{name}"
    except Exception:  # noqa: BLE001
        if isinstance(data_or_path, (bytes, bytearray)):
            return None
        p = Path(data_or_path)
        name = f"{key}{p.suffix.lower() or '.img'}"
        shutil.copy2(p, media / name)
        return f"media/{name}"


# ---------------------------------------------------------------- emit

def _arr(v):
    return v if isinstance(v, list) else []


def full_post(p: dict) -> dict:
    """Every field the page reads, always present with the right type."""
    urls = _arr(p.get("urls"))
    return {
        "id": p["id"], "kind": p.get("kind") or ("link" if urls else "discussion"),
        "channel": p.get("channel") or "", "channels": _arr(p.get("channels")) or ([p["channel"]] if p.get("channel") else []),
        "author": p.get("author") or "", "date": int(p.get("date") or 0), "text": p.get("text") or "",
        "urls": urls, "domain": p.get("domain") or (domain_of(urls[0]) if urls else ""),
        "previews": [{"url": v.get("url") or "", "title": v.get("title") or "", "description": v.get("description") or "",
                      "image": v.get("image") or ""} for v in _arr(p.get("previews"))],
        "attachments": _arr(p.get("attachments")), "reactions": _arr(p.get("reactions")),
        "comments": _arr(p.get("comments")), "shares": _arr(p.get("shares")),
        "imported": int(p.get("imported") or 0), "topics": _arr(p.get("topics")), "summary": p.get("summary") or None,
    }


def emit(out: Path, st: dict | None = None) -> dict:
    """Write <out>/data/feed.js and refresh the template files. Returns a short report."""
    st = st or load_store(out)
    cfg = dict(st["config"])
    cfg.setdefault("title", "Link Feed")
    cfg.setdefault("storageKey", "feed-" + slugify(cfg["title"]))
    posts = [full_post(p) for p in st["items"].values()]
    posts.sort(key=lambda p: -p["date"])

    counts: dict[str, int] = {}
    for p in posts:
        for c in p["channels"]:
            counts[c] = counts.get(c, 0) + 1
    channels = [g for g in cfg.get("groups", []) if g in counts] + sorted((c for c in counts if c not in cfg.get("groups", [])), key=lambda c: -counts[c])

    tcounts: dict[str, int] = {}
    for p in posts:
        for t in p["topics"]:
            tcounts[t] = tcounts.get(t, 0) + 1
    taxonomy = [t for t in cfg.get("taxonomy", []) if t] + sorted((t for t in tcounts if t not in cfg.get("taxonomy", [])), key=lambda t: -tcounts[t])

    imports = st["imports"] or [{"id": now_ms(), "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}]
    first = imports[0]["id"]
    for p in posts:
        p["imported"] = p["imported"] or first
    feed = {
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "config": cfg, "channels": channels, "taxonomy": taxonomy,
        "imports": [{"id": i["id"]} for i in imports], "latestImport": imports[-1]["id"], "posts": posts,
    }
    (out / "data").mkdir(parents=True, exist_ok=True)
    (out / "data" / "feed.js").write_text(
        "window.FEED_DATA = " + json.dumps(feed, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    page = (TEMPLATE / "index.html").read_text(encoding="utf-8").replace("{{TITLE}}", html.escape(cfg["title"]))
    (out / "index.html").write_text(page, encoding="utf-8", newline="\n")
    for f in ("app.js", "styles.css"):
        shutil.copy2(TEMPLATE / f, out / f)
    return {"posts": len(posts), "channels": len(channels), "topics": len(taxonomy),
            "summaries": sum(1 for p in posts if p["summary"] and p["summary"].get("summary")),
            "untagged": sum(1 for p in posts if not p["topics"] and p["kind"] != "discussion")}
