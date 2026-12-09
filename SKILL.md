---
name: link-feed
description: Build a YouTube-style feed page (one self-contained HTML folder) from any collection of links, videos, repos, articles, bookmarks or chat-shared posts. It has thumbnail cards, channel/group shelves, a topic chip bar, search and filters, hover/tap AI summaries behind an ⓘ button, likes/dislikes, notes, bookmarks, a research queue with Markdown export, a resizable sidebar, keyboard navigation, and a phone layout. Use whenever the user wants a page, catalog, library, feed, dashboard or "YouTube-like" view of a list of URLs or saved items, wants it "like the Signal AI feed", or wants an export (Signal, WhatsApp, Telegram, Slack, Discord, browser bookmarks, Pocket, Raindrop, YouTube playlist, RSS/OPML, Notion, CSV, JSON) turned into a browsable page with summaries, even if they don't name this skill.
---

# Link Feed

Turns a list of items into a folder that opens with a double-click (`index.html`, no server) and looks and works like the Signal AI Feed: shelves of thumbnail cards, a topic bar, an ⓘ summary on every card, personal marks kept in the browser, and a phone layout.

The page is a fixed template (`assets/template/`). Everything that varies lives in the data: the items plus a small config (title, what groups and items are called, topics, colours). **Never fork the template for one feed.** If a feed needs something new, add it to the template behind a config key or feature detection, then re-run the self-test on both fixtures.

## Workflow

Run scripts from this skill's folder, e.g. `python "<skill>/scripts/build_feed.py" ...`. Python 3.10+. Pillow is optional (it converts images to WebP). `summarize.py` needs `anthropic` and `pydantic`.

### 1. Get the items into the input format

Read `references/schema.md`. Only `url` is required. Look at the source first, then pick the cheapest route:
- **Already JSON/JSONL/CSV:** map the field names in a short script, or pass it straight in if the names match.
- **Anything else** (chat export, bookmarks HTML, OPML, a playlist, a Notion export, pasted links): write a small converter to `items.json` in the user's project, not in this skill.
  - Keep stable source ids in `id` so re-imports line up.
  - Put channels, folders or playlists in `group`, and the sharer in `author`.
  - Put the sharer's message in `text`, and replies in `comments`.

**Privacy check, before anything leaves the machine or goes on a website:** if items carry other people's names, messages, replies or uploaded files (group chats especially), ask the user what the published copy may contain. The usual answer is links, previews, summaries and topics only, with no names, threads or chat uploads. That is what `scripts/export_public.py` produces (see step 7). The local page can keep everything.

### 2. Config

Write `feed.config.json` (keys in `references/schema.md`):
- **Labels:** `title`, `brand`, `groupLabel` (Channels, Playlists, Boards, Sources), `itemNoun` (posts, videos, links).
- **Look and grouping:** `accent`, and `groups` order.
- **Storage:** a unique `storageKey`.
- **Summaries:** `audience`, which shapes "why it matters".

For topics:
- If the user has categories, use them as `taxonomy`.
- If not, read a sample of titles and descriptions and propose 8–16 topics by meaning, not keyword rules. Confirm them with the user, then put them in `taxonomy`.
- Add an `Off-topic` topic only if the data has noise.

### 3. Build

```
python scripts/build_feed.py items.json --out <feed-folder> --config feed.config.json
```

Re-running is safe. A later file adds only new items, and those appear under **Newly added**. Duplicate links merge into the first item as extra shares. Likes and notes stay keyed by item id.

### 4. Previews (free)

```
python scripts/fetch_meta.py --out <feed-folder>
```

This fills missing titles, descriptions and images from Open Graph tags, YouTube oEmbed, X's public embed and GitHub cards. Images are stored as WebP. Sites that block scripts become coloured tiles, which is fine.

### 5. Summaries and topic tags (paid: ask first)

```
python scripts/summarize.py --out <feed-folder> --dry-run
```

1. Tell the user the item count and the cost estimate, and **get approval before the paid run**.
2. For more than about 50 items, pilot with `--limit 10`, read a few summaries, then run the rest.
3. Untagged items get 1–3 topics from `taxonomy` in the same call.
4. Report the spend afterwards. Each run's spend is logged to `data/spend.json`.

Details:
- It needs `ANTHROPIC_API_KEY`.
- `APIFY_TOKEN` is optional and enables Reddit post and comment text plus YouTube captions (a few cents). Without it, those links use the plain page.
- Summaries are cached per item, so nothing is paid twice. Use `--ids a,b --force` to redo specific items.
- No author names, notes or comments are sent.

If the user doesn't want summaries, skip this step: the ⓘ button and summary box then hide themselves. To tag without summaries, put `topics` in the items yourself, choosing by meaning, then rebuild.

### 6. Verify

```
python scripts/selftest.py --out <feed-folder> --screenshots
```

- It runs headless Chrome or Edge at 1400 px desktop, 1024 px touch, and 390 px phone (with and without touch). It checks each feature against whether its data is present, then writes `desktop.png` and `phone.png`.
- **Look at both screenshots** before reporting. Fix any FAIL.
- Delete the PNGs afterwards if they shouldn't ship.

### 7. Deliver

Give the full path to `index.html`, and say:
- the counts: items, groups, topics, and how many have summaries;
- the spend;
- which features hid themselves for lack of data.

**Publishing:** `data/feed.js` holds everything in the items, including author names, messages, replies, reactions and uploaded files. Never copy a feed folder to a website as is. Make a public copy:

```
python scripts/export_public.py --out <feed-folder> --to <public-folder> [--no-groups]
```

The copy contains:
- link items only, each with its URL, preview, summary, topics and dates;
- `index.html`, `app.js`, `styles.css`, `data/feed.js` and the images still in use.

It drops:
- authors, message text, replies, reactions and uploads;
- discussion and media-only items;
- who re-shared a link;
- `store.json`, the caches and the spend log.

It refuses to overwrite an existing folder without `--replace`.

Before publishing, grep the copy's `feed.js` for a few names from the source. If the user names an exact destination path, use that path.

## What the page does

All of this is driven by the data:
- **Home shelves:**
  - 2+ groups: Newly added, Continue (your notes), one shelf per group, and Most discussed or Most shared.
  - Topics but no groups: one shelf per topic.
  - Neither: a plain grid.
- **Top links:** Bookmarks and Notes, each with a live count. The Notes page lists every item with a note, shows each note in full, and puts the latest edited first.
- **Topic bar:** a topic chip bar with ‹ › buttons, edge fades, mouse-wheel scrolling, and ←/→ from anywhere on the page.
- **Filters:** group, type, source site, status (seen, liked, noted, bookmarked, research, new) and sort. On phones they fold behind a button.
- **Cards:** the ⓘ summary opens on hover after 300 ms, with keyboard focus, or with a click or tap. It is pinned until dismissed, and on phones it opens as a bottom sheet. The other actions are like, dislike, note, seen, bookmark and research.
- **Post view:** the summary, the sharer's message, links, a thread, "Also shared", and a note box.
- **Your library:** Bookmarks, Research queue (export as Markdown or JSON, or copy), Notes, Liked and Unseen. The ⋮ menu backs marks up to JSON and restores them.
- **Layout:** the sidebar resizes by drag, arrow keys or double-click, and becomes a drawer below 1100 px. Touch targets are 44 px. Light and dark mode follow the system setting.

## Changing the template

The template is plain HTML, CSS and JS in `assets/template/`. Before editing it, invoke the `modern-web-guidance` skill. Then:
1. Keep every feature behind data detection: the `HAS` object in `app.js`, plus `[hidden]` in the HTML.
2. Keep wording generic: use `NOUN` and `GROUPS` rather than "posts" or "channels".
3. Rebuild both fixtures and run the self-test:

```
python scripts/build_feed.py fixtures/minimal.csv --out <tmp>/min --title Bookmarks
python scripts/build_feed.py fixtures/rich.json --out <tmp>/rich --config fixtures/rich.config.json
python scripts/build_feed.py fixtures/rich-update.json --out <tmp>/rich      # second batch -> "Newly added"
python scripts/selftest.py --out <tmp>/min ; python scripts/selftest.py --out <tmp>/rich
python scripts/export_public.py --out <tmp>/rich --to <tmp>/public ; python scripts/selftest.py --out <tmp>/public
```

Existing feeds pick up template changes on their next `build_feed.py --out <folder> --emit-only`.
