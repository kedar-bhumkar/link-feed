# link-feed

A [Claude Code](https://claude.com/claude-code) skill that turns any list of links into a YouTube-style feed page. The input can be bookmarks, a chat export, a playlist, RSS/OPML, a CSV or a JSON dump. The output is one folder: double-click `index.html` and it opens, with no server, build step or account.

![Desktop view of a demo feed](docs/desktop.png)

<img src="docs/phone.png" alt="Phone view of the same feed" width="260" align="right">

## What you get

- **Shelves of thumbnail cards**: one shelf per group (channel, playlist, folder or source), plus "Newly added", "Continue" and "Most discussed" shelves.
- **A topic bar** with chips, scroll buttons and ←/→ keys, and filters by group, type, source site, status and sort.
- **ⓘ AI summaries on every card**: a TL;DR, key points and "why it matters". They open on hover, focus or tap, and as a bottom sheet on phones.
- **A personal library kept in the browser**: likes, dislikes, notes, seen, bookmarks, and a research queue you can export as Markdown or JSON. Links at the top open all bookmarks, or all notes in full. Marks can be backed up and restored.
- **Post view** with the sharer's message, a reply thread and "Also shared".
- **Layout**: a resizable sidebar that becomes a drawer on narrow screens, 44 px touch targets, a phone layout, and light and dark mode that follow the system setting.
- **Features hide themselves when there is no data for them.** A bare list of URLs gives a clean grid. Rich data with groups, topics, summaries and threads lights up everything.

<br clear="right">

## How it works

The page is a fixed template (`assets/template/`: plain HTML, CSS and JS). Everything that changes between feeds is data: the items plus a small config (title, labels, accent colour, topics). Python scripts build and enrich that data.

```mermaid
flowchart LR
  A[Your export<br/>CSV / JSON / chat / bookmarks] --> B[build_feed.py]
  B --> C[fetch_meta.py<br/>free previews]
  C --> D[summarize.py<br/>paid summaries + topics]
  D --> E[selftest.py<br/>headless browser checks]
  E --> F[index.html feed]
  F --> G[export_public.py<br/>anonymised copy to publish]
```

| Script | What it does | Cost |
|---|---|---|
| `build_feed.py` | Reads JSON, JSONL or CSV and writes the feed folder. Re-runs only add new items, which show under "Newly added". Duplicate links merge into one card. | free |
| `fetch_meta.py` | Fills missing titles, descriptions and thumbnails from Open Graph tags, YouTube oEmbed, X embeds and GitHub cards. Images are saved as WebP. | free |
| `summarize.py` | Writes a structured summary for each item and tags it with 1–3 topics from your taxonomy. Results are cached, so nothing is paid for twice. `--dry-run` prints the cost estimate first. | about $0.001 per item with Claude Haiku |
| `selftest.py` | Opens the page in headless Chrome or Edge at desktop, touch-tablet and phone sizes, checks every feature against the data, and can save screenshots. | free |
| `export_public.py` | Makes a copy that is safe to publish. It keeps links, previews, summaries and topics, and drops author names, messages, replies, reactions, uploads and caches. | free |

## Install

```bash
git clone https://github.com/kedar-bhumkar/link-feed ~/.claude/skills/link-feed
```

Restart any open Claude Code sessions so they pick up the skill.

Requirements:
- Python 3.10 or later
- Optional: `pip install pillow` to convert images to WebP
- For summaries: `pip install anthropic pydantic`
- For the self-test: Chrome or Edge

## Use it

### Through Claude Code

Just ask, for example:

> Make a YouTube-style page out of my bookmarks export.

> Turn this WhatsApp chat export into a browsable feed with summaries.

Claude converts your source into the input format and proposes topics. It asks before any paid summary run, then checks the page in a browser before handing it over.

### By hand

```bash
python scripts/build_feed.py items.json --out my-feed --config feed.config.json
python scripts/fetch_meta.py --out my-feed
python scripts/summarize.py  --out my-feed --dry-run   # see the cost
python scripts/summarize.py  --out my-feed             # needs ANTHROPIC_API_KEY
python scripts/selftest.py   --out my-feed --screenshots
```

The smallest valid input is a CSV with a `url` column:

```csv
url,title
https://github.com/python/cpython,CPython source code
https://en.wikipedia.org/wiki/Hypertext,Hypertext
```

A minimal `feed.config.json`:

```json
{
  "title": "Reading Feed",
  "brand": ["", "Reading", " Feed"],
  "groupLabel": "Lists",
  "itemNoun": "links",
  "accent": "#7c3aed",
  "taxonomy": ["Web Platform", "Developer Tools", "History of Computing"],
  "audience": "a web developer",
  "storageKey": "reading-feed"
}
```

`references/schema.md` lists every item field and config key, and which page feature each one drives. `fixtures/` has a minimal and a full example.

## API keys and privacy

- **No keys are stored in this repo.** `summarize.py` reads `ANTHROPIC_API_KEY` from the environment. `APIFY_TOKEN` is optional; it fetches Reddit threads and YouTube captions for better summaries.
- Only link content is sent for summaries. Author names, notes and comments never leave your machine.
- A built feed's `data/feed.js` contains everything in your input, including names and messages from chat exports. **Never publish a feed folder as is.** Run `export_public.py` and publish the copy it makes.
- Likes, notes and bookmarks are kept in the visitor's own browser (localStorage) and are never sent anywhere.

## Repo layout

```
SKILL.md              instructions Claude follows when the skill triggers
assets/template/      the page: index.html, app.js, styles.css
assets/test/          self-test harness page
scripts/              build, preview, summary, self-test and public-export scripts
references/schema.md  input fields and config keys
fixtures/             demo inputs (made-up data) used by the self-test
docs/                 README screenshots
```

## Changing the template

Keep every feature behind data detection (the `HAS` object in `app.js`) and keep wording generic (`NOUN`, `GROUPS`). Then rebuild both fixtures and run the self-test. The exact commands are at the end of `SKILL.md`. Existing feeds pick up template changes with `build_feed.py --out <folder> --emit-only`.

## License

MIT. See [LICENSE](LICENSE).
