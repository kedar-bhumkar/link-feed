# link-feed input and config reference

## Items file

`build_feed.py` reads **JSON** (a list, or `{"items": [...]}`), **JSONL** (one object per line) or **CSV** (one row per item; list fields separated by `;` or `|`). A bare string in a JSON list is treated as a URL.

Only a URL is needed. Every other field is optional, and each page feature hides itself when no item has the data it needs.

| Field | Type | Meaning | Feature it drives |
|---|---|---|---|
| `url` or `urls` | string / list | The link(s). The first one is the item's main link. If missing, URLs are pulled out of `text`. | card, "Open link", duplicate merging |
| `id` | string | A stable id from the source system. Without it, the id is a hash of the normalised URL. | likes/notes survive rebuilds |
| `title` | string | Card title. If missing, `fetch_meta.py` fills it from the page. | |
| `description` | string | Preview text under the title | post view, search |
| `image` | URL or local path | Thumbnail. Local paths are relative to the items file and converted to WebP in `media/`. | card image |
| `date` | ISO date, `YYYY-MM-DD`, or epoch s/ms | When it was shared, published or saved. If missing: file order, newest first. | sort, "2 days ago" |
| `group` or `groups` | string / list | Channel, playlist, board, folder or source. An item can sit in several. | sidebar group list, group shelves, group filter (only when 2+ groups) |
| `topics` (or `tags`) | list | Topic labels. Prefer the config `taxonomy` wording. | topic bar, topic nav, topic shelves |
| `author` | string | Who shared or saved it. | byline |
| `text` (or `note`, `comment`) | string | The sharer's own message. | post view, search |
| `summary` | object or string | `{tldr, summary, key_points[], why_it_matters, content_type, basis}`. A plain string becomes `summary`. `summarize.py` writes these. | ⓘ button, summary box |
| `kind` | `link` / `media` / `discussion` | Auto: `link` if there is a URL, `media` if there are only files, otherwise `discussion`. | Type filter, tile style |
| `comments` | list of `{author, date, text}` | Replies or thread. | "Thread" in the post view, "Most discussed" shelf |
| `reactions` | list of `{emoji, by}` | Emoji counts. | post view |
| `files` | list of paths or `{path, name, type}` | Attached files, relative to the items file. Images become WebP. | gallery, file links |

Duplicates: an item whose normalised URL matches an earlier one is merged into it as an extra share. The card shows "×2 shared / also in …". Normalising drops `utm_*` and other tracking parameters, treats x.com and twitter.com as one, treats youtu.be and youtube.com as one, and ignores trailing slashes.

## Config (`--config feed.config.json`, stored in `data/store.json` after the first build)

| Key | Default | Meaning |
|---|---|---|
| `title` | `Link Feed` | Tab title and brand |
| `brand` | `[title]` | `[before, accent, after]`, e.g. `["Signal", "AI", " Feed"]`. The middle part takes the accent colour. |
| `accent` | `#e11d48` | Accent colour, e.g. `#7c3aed` |
| `groupLabel` / `groupLabelSingular` | `Channels` / `Channel` | What groups are called: Playlists, Boards, Sources |
| `itemNoun` / `itemNounSingular` | `posts` / `post` | What items are called: videos, links, papers |
| `groups` | by size | Order of groups in the sidebar and on Home |
| `groupColors` | palette | `{"AI": "#60a5fa"}` |
| `taxonomy` | from items | Topic list, in display order. `summarize.py` tags untagged items from it. |
| `topicShelves` | `8` | How many topic rows Home shows when there are no groups |
| `storageKey` | `feed-<title-slug>` | localStorage key for likes, notes and so on. Must be unique per feed on one website. Do not change it once people use the page, or their marks disappear. |
| `about` | (none) | First line of the ⋮ menu's info text |
| `audience` | `the reader` | Used in the summary prompt's "why it matters", e.g. `an AI engineer` |

## What the page gets (`data/feed.js`)

`window.FEED_DATA = {generated, config, channels, taxonomy, imports, latestImport, posts}`. `feedlib.full_post()` guarantees each post has every field with the right type. Arrays are always arrays, and `date` and `imported` are always numbers. Never hand-edit `feed.js`. Edit `data/store.json` or the items file, then re-run `build_feed.py --emit-only`.
