"""Fill in link previews (title, description, image) for items that lack them. Free: no API keys.

    python fetch_meta.py --out ./my-feed            # items missing a title or image
    python fetch_meta.py --out ./my-feed --all      # re-check every item
    python fetch_meta.py --out ./my-feed --no-images

Sources: Open Graph / <title> from the page itself; YouTube oEmbed + thumbnail; X's public embed endpoint;
GitHub's social card. Remote preview images are downloaded once and stored as WebP in <out>/media,
so the page does not hot-link other sites. Results are cached in <out>/data/meta_cache.json.
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from feedlib import UA, domain_of, emit, load_json, load_store, save_image, save_json, save_store, sha  # noqa: E402


class _Meta(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.title = ""
        self._t = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "meta":
            k = (a.get("property") or a.get("name") or "").lower()
            if k in ("og:title", "og:description", "og:image", "og:image:url", "twitter:title", "twitter:description",
                     "twitter:image", "twitter:image:src", "description", "article:published_time") and k not in self.meta:
                self.meta[k] = a.get("content") or ""
        elif tag == "title":
            self._t = True

    def handle_endtag(self, tag):
        if tag == "title":
            self._t = False
        if tag == "head":
            raise StopIteration

    def handle_data(self, d):
        if self._t:
            self.title += d


def get(url: str, limit: int = 1_500_000, accept: str = "text/html,*/*;q=0.8") -> tuple[bytes, str, str]:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept, "Accept-Language": "en-US,en;q=0.8"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read(limit), r.headers.get("Content-Type", ""), r.geturl()


def yt_id(u: str):
    m = re.search(r"(?:v=|youtu\.be/|/shorts/|/embed/)([\w-]{11})", u or "")
    return m.group(1) if m else None


def tweet_id(u: str):
    m = re.search(r"/status(?:es)?/(\d+)", u or "")
    return m.group(1) if m else None


def meta_for(url: str) -> dict:
    host = domain_of(url)
    if host in ("youtube.com", "youtu.be", "m.youtube.com") and yt_id(url):
        vid = yt_id(url)
        d = json.loads(get(f"https://www.youtube.com/oembed?format=json&url={urllib.parse.quote('https://www.youtube.com/watch?v=' + vid)}")[0])
        return {"title": d.get("title", ""), "description": f"Video by {d.get('author_name', '')}".strip(),
                "image": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg", "author": d.get("author_name", "")}
    if host in ("x.com", "twitter.com") and tweet_id(url):
        d = json.loads(get(f"https://cdn.syndication.twimg.com/tweet-result?id={tweet_id(url)}&lang=en&token=4")[0] or b"{}")
        if d.get("text"):
            user = (d.get("user") or {}).get("name", "")
            photos = [p.get("url") for p in d.get("photos") or [] if p.get("url")] or \
                     [m.get("media_url_https") for m in d.get("mediaDetails") or [] if m.get("media_url_https")]
            text = html.unescape(re.sub(r"https://t\.co/\w+", "", d["text"])).strip()
            return {"title": text.split("\n")[0][:160], "description": text[:400], "image": photos[0] if photos else "",
                    "author": user}
    raw, ctype, final = get(url)
    if "html" not in ctype:
        return {"title": "", "description": "", "image": ""}
    charset = re.search(r"charset=([\w-]+)", ctype)
    p = _Meta()
    try:
        p.feed(raw.decode(charset.group(1) if charset else "utf-8", "replace"))
    except StopIteration:
        pass
    except Exception:  # noqa: BLE001
        pass
    m = p.meta
    img = m.get("og:image") or m.get("og:image:url") or m.get("twitter:image") or m.get("twitter:image:src") or ""
    return {"title": html.unescape(m.get("og:title") or m.get("twitter:title") or p.title or "").strip(),
            "description": html.unescape(m.get("og:description") or m.get("twitter:description") or m.get("description") or "").strip(),
            "image": urllib.parse.urljoin(final, img) if img else "", "final_url": final}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--no-images", action="store_true", help="keep remote image URLs instead of downloading them")
    a = ap.parse_args()
    out = a.out.resolve()
    st = load_store(out)
    cache_p = out / "data" / "meta_cache.json"
    cache = load_json(cache_p, {})

    def needs(p):
        if not p.get("urls"):
            return False
        pv = (p.get("previews") or [{}])[0]
        return a.all or not pv.get("title") or not pv.get("image") or (not a.no_images and re.match(r"^https?:", pv.get("image") or ""))

    todo = [p for p in st["items"].values() if needs(p)]
    print(f"{len(todo)} items need preview data")

    def one(p):
        u = p["urls"][0]
        pv = (p.get("previews") or [{}])[0]
        m = cache.get(u)
        if (m is None or a.all or m.get("error")) and not (pv.get("title") and pv.get("image")):
            try:
                m = meta_for(u)
            except Exception as e:  # noqa: BLE001
                m = {"error": str(e)[:160]}
            cache[u] = m
        m = m or {}
        img = pv.get("image") or m.get("image") or ""
        if img and re.match(r"^https?:", img) and not a.no_images:
            try:
                data, ctype, _ = get(img, limit=8_000_000, accept="image/*")
                stored = save_image(data, out, sha(img, 16)) if ctype.startswith("image/") or data[:4] in (b"\x89PNG", b"RIFF") or data[:2] == b"\xff\xd8" else None
                img = stored or img
            except Exception:  # noqa: BLE001
                pass
        return p["id"], m, img

    ok = 0
    with ThreadPoolExecutor(8) as ex:
        for pid, m, img in ex.map(one, todo):
            p = st["items"][pid]
            pv = (p.get("previews") or [{}])[0]
            pv.setdefault("url", p["urls"][0])
            for k in ("title", "description"):
                if not pv.get(k) and m.get(k) and not re.fullmatch(r"(X|YouTube|Reddit|LinkedIn|Just a moment\.\.\.)", m[k]):
                    pv[k] = m[k]
            pv["image"] = img or pv.get("image") or ""
            p["previews"] = [pv] + (p.get("previews") or [])[1:]
            ok += bool(pv.get("title"))
    save_json(cache_p, cache)
    save_store(out, st)
    rep = emit(out, st)
    print(f"{ok}/{len(todo)} now have a title. Page re-written: {rep['posts']} items.")
    failed = [u for u, m in cache.items() if m.get("error")]
    if failed:
        print(f"{len(failed)} links could not be fetched (blocked or offline); they show as coloured tiles. e.g. {failed[:3]}")


if __name__ == "__main__":
    main()
