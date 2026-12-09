/* Link Feed — YouTube-style feed page. Vanilla JS, works from file:// (data comes from data/feed.js).
   Generic template of the link-feed skill: everything feed-specific lives in FEED_DATA.config. */
(() => {
  'use strict';

  const FEED = window.FEED_DATA;
  if (!FEED) {
    document.getElementById('view').textContent = 'data/feed.js is missing. Build it with the link-feed skill: python scripts/build_feed.py <items> --out <this folder>';
    return;
  }
  const CFG = FEED.config || {};
  const KEY = CFG.storageKey || 'linkFeed';
  const NOUN = CFG.itemNoun || 'posts';          // plural, e.g. "posts", "videos", "links"
  const NOUN1 = CFG.itemNounSingular || NOUN.replace(/s$/, '');
  const GROUPS = CFG.groupLabel || 'Channels';   // e.g. "Channels", "Playlists", "Sources"
  const GROUP1 = CFG.groupLabelSingular || GROUPS.replace(/s$/, '');
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);

  // ------------------------------------------------------------ state (localStorage, one key per feed)
  const LS_KEY = KEY + '.v1';
  const store = (() => {
    try { return JSON.parse(localStorage.getItem(LS_KEY)) || { posts: {} }; }
    catch { return { posts: {} }; }
  })();
  store.posts ||= {};
  const st = (id) => store.posts[id] || {};
  const save = () => localStorage.setItem(LS_KEY, JSON.stringify(store));
  function patch(id, changes) {
    const cur = { ...st(id), ...changes };
    for (const k of Object.keys(cur)) if (cur[k] === undefined || cur[k] === null || cur[k] === false || cur[k] === 0) delete cur[k];
    if (Object.keys(cur).length) store.posts[id] = cur; else delete store.posts[id];
    save();
  }

  // ------------------------------------------------------------ data prep
  const TOPIC_COLORS = ['#60a5fa', '#a78bfa', '#34d399', '#f59e0b', '#f472b6', '#22d3ee', '#fb7185', '#a3e635', '#c084fc', '#38bdf8', '#facc15', '#4ade80', '#f97316', '#e879f9', '#2dd4bf', '#94a3b8'];
  const GROUP_COLORS = ['#60a5fa', '#f472b6', '#fbbf24', '#34d399', '#a78bfa', '#22d3ee', '#fb7185', '#a3e635', '#f97316', '#c084fc'];
  const topicColor = (t) => TOPIC_COLORS[FEED.taxonomy.indexOf(t) % TOPIC_COLORS.length] || '#94a3b8';
  const chColor = (c) => (CFG.groupColors || {})[c]
    || (FEED.channels.includes(c) ? GROUP_COLORS[FEED.channels.indexOf(c) % GROUP_COLORS.length] : `hsl(${hashHue(c || '?')} 65% 68%)`);
  const initials = (s) => (s || '?').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  const latestImport = FEED.latestImport;
  const firstImport = Math.min(...FEED.imports.map((i) => i.id));
  const isNew = (p) => FEED.imports.length > 1 && p.imported === latestImport && latestImport !== firstImport;

  const GENERIC_TITLE = [/^.+ \(@[\w]+\) on X$/, /^.+ on X$/, /^From the .+ community on Reddit$/, /^Reddit - /, /^X$/, /^YouTube$/, /^LinkedIn Login/];
  function deriveTitle(p) {
    const pv = (p.previews && p.previews[0]) || {};
    let t = (pv.title || '').trim();
    let desc = (pv.description || '').trim();
    if (t.startsWith('GitHub - ')) {
      const m = t.slice(9).match(/^([^:]+):\s*(.*)$/);
      if (m) { t = m[1]; desc = desc || m[2]; }
    }
    const redditMatch = t.match(/^From the .+ community on Reddit: (.+)$/);
    if (redditMatch) t = redditMatch[1];
    const generic = !t || GENERIC_TITLE.some((r) => r.test(t));
    const textNoUrl = (p.text || '').replace(/https?:\/\/\S+/g, '').trim();
    if (/^Explore this post and more from/.test(desc)) desc = '';
    if (generic) {
      const sub = (p.urls[0] || '').match(/reddit\.com\/r\/([^/]+)/);
      const src = desc || textNoUrl || (sub ? `r/${sub[1]} post` : '');
      if (src) t = src.split(/\n/)[0];
      else if (p.urls && p.urls[0]) t = prettyUrl(p.urls[0]);
      else t = p.kind === 'media' ? (p.attachments[0] && p.attachments[0].name) || 'Shared image' : 'Untitled';
      if (desc && t === desc.split(/\n/)[0]) desc = '';
    }
    if (t.length > 160) t = t.slice(0, 157).trimEnd() + '…';
    return { title: t, desc, comment: textNoUrl };
  }
  function prettyUrl(u) {
    try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname).replace(/\/$/, ''); } catch { return u; }
  }
  function hashHue(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }

  const posts = FEED.posts.map((p) => {
    const d = deriveTitle(p);
    const img = (p.previews.find((v) => v.image) || {}).image || (p.attachments.find((a) => a.file && /^image\//.test(a.type)) || {}).file || '';
    const hay = [d.title, d.desc, p.text, p.author, p.channel, p.domain, ...(p.topics || []),
      ...p.comments.map((c) => c.text), ...p.previews.map((v) => v.title + ' ' + v.description),
      ...(p.summary ? [p.summary.tldr, p.summary.summary, ...(p.summary.key_points || []), p.summary.why_it_matters] : [])].join(' ').toLowerCase();
    return { ...p, ...d, img, hay, buzz: p.comments.length + p.reactions.length + p.shares.length * 2 };
  });
  const byId = new Map(posts.map((p) => [p.id, p]));

  // ------------------------------------------------------------ feature detection: anything without data hides itself
  const HAS = {
    summary: posts.some((p) => p.summary && p.summary.summary),
    groups: FEED.channels.length > 1,
    topics: posts.some((p) => (p.topics || []).length),
    batches: FEED.imports.length > 1,
    threads: posts.some((p) => p.comments.length),
    shares: posts.some((p) => p.shares.length),
  };
  // who a card "belongs to": its group when there are several, else its source site
  const owner = (p) => (HAS.groups ? p.channel : (p.domain || p.channel || 'link'));

  // ------------------------------------------------------------ helpers
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.append(k.nodeType ? k : String(k));
    return el;
  }
  const svgNS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    like: 'M7 11v9H4v-9zM7 11l4-8c1.5 0 2.5 1 2.5 2.5V9h5a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.3 20H7',
    dislike: 'M17 13V4h3v9zM17 13l-4 8c-1.5 0-2.5-1-2.5-2.5V15h-5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.7 4H17',
    note: 'M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h5',
    seen: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    unseen: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.2 6.2C3.6 8 2 12 2 12s3.5 7 10 7c1.7 0 3.2-.5 4.5-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2',
    bookmark: 'M6 3h12v18l-6-4-6 4z',
    research: 'M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M8.5 3h7M7 15h10',
    home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
    close: 'M6 6l12 12M18 6L6 18',
    download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    chat: 'M4 5h16v11H8l-4 4z',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 11v5.5M12 7.6v.01',
    open: 'M4 12h16M14 6l6 6-6 6',
  };
  function icon(name) {
    const s = document.createElementNS(svgNS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(svgNS, 'path'); p.setAttribute('d', ICONS[name]); s.append(p);
    return s;
  }
  const safeHref = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  function ago(ms) {
    const s = (ms - Date.now()) / 1000;
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [u, sec] of units) if (Math.abs(s) >= sec) return rtf.format(Math.round(s / sec), u);
    return 'just now';
  }
  const fmtDate = (ms) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  function toast(msg) {
    const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 1800);
  }
  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ------------------------------------------------------------ thumbnails
  function thumbVisual(p, big = false) {
    if (p.img) return h('img', { src: p.img, alt: '', loading: big ? 'eager' : 'lazy', decoding: 'async', onerror: (e) => { e.target.replaceWith(tile(p)); } });
    return tile(p);
  }
  function tile(p) {
    const hue = hashHue(p.domain || p.channel || p.id);
    const g = p.kind === 'discussion'
      ? `linear-gradient(135deg, hsl(${hue} 30% 22%), hsl(${(hue + 40) % 360} 35% 14%))`
      : `linear-gradient(135deg, hsl(${hue} 70% 45%), hsl(${(hue + 55) % 360} 75% 32%))`;
    return h('span', { class: 'tile' + (p.kind === 'discussion' ? ' disc' : ''), style: `--g:${g}` },
      h('span', { class: 't-domain' }, p.kind === 'discussion' ? [icon('chat'), 'Discussion'] : (p.domain || 'Shared file')),
      h('span', { class: 't-text' }, p.kind === 'discussion' ? `“${p.title}”` : p.title));
  }

  // ------------------------------------------------------------ actions
  const ACTIONS = [
    { key: 'like', label: 'Like', icon: 'like', on: (s) => s.vote === 1, toggle: (id, s) => patch(id, { vote: s.vote === 1 ? 0 : 1 }) },
    { key: 'dislike', label: 'Dislike', icon: 'dislike', on: (s) => s.vote === -1, toggle: (id, s) => patch(id, { vote: s.vote === -1 ? 0 : -1 }) },
    { key: 'note', label: 'Note', icon: 'note', on: (s) => !!(s.note && s.note.text), toggle: (id) => openNote(id) },
    { key: 'seen', label: 'Seen', icon: 'seen', on: (s) => !!s.seen, toggle: (id, s) => patch(id, { seen: s.seen ? 0 : Date.now() }) },
    { key: 'bookmark', label: 'Bookmark', icon: 'bookmark', on: (s) => !!s.bm, toggle: (id, s) => patch(id, { bm: s.bm ? 0 : Date.now() }) },
    { key: 'research', label: 'Research', icon: 'research', on: (s) => !!s.rs, toggle: (id, s) => patch(id, { rs: s.rs ? 0 : Date.now() }) },
  ];
  const ACTION_TOAST = { like: ['Liked', 'Like removed'], dislike: ['Disliked', 'Dislike removed'], seen: ['Marked as seen', 'Marked as unseen'], bookmark: ['Bookmarked', 'Bookmark removed'], research: ['Added to research', 'Removed from research'] };

  function actionBar(p, big = false) {
    const s = st(p.id);
    return h('div', { class: 'actions' + (big ? ' pd-actions' : '') }, !big && HAS.summary && infoButton(p), ACTIONS.map((a) => {
      const on = a.on(s);
      const label = a.key === 'seen' ? (on ? 'Seen' : 'Unseen') : a.label;
      return h('button', {
        type: 'button', class: 'act' + (big ? '' : ' lbl'), 'aria-pressed': String(on), title: label, 'aria-label': `${label}: ${p.title}`,
        dataset: { act: a.key, id: p.id },
      }, icon(a.key === 'seen' && !on ? 'unseen' : a.icon), h('span', null, label));
    }));
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act][data-id]');
    if (!b) return;
    const id = b.dataset.id, a = ACTIONS.find((x) => x.key === b.dataset.act);
    if (!a) return;
    const before = a.on(st(id));
    a.toggle(id, st(id));
    if (ACTION_TOAST[a.key]) toast(ACTION_TOAST[a.key][before ? 1 : 0]);
    refreshPost(id);
  });

  function refreshPost(id) {
    const p = byId.get(id);
    document.querySelectorAll(`.card[data-id="${id}"]`).forEach((c) => c.replaceWith(card(p)));
    if (postDialog.open && postDialog.dataset.id === id) renderPostDialog(p, true);
    renderNav();
  }

  // ------------------------------------------------------------ summary ("i") popover
  const BASIS = {
    full: ['Summarized from the full source', 'full'],
    partial: ['Summarized from part of the source', ''],
    'preview-only': ['Only the link preview was available', 'thin'],
    image: ['Summarized from the shared image', ''],
  };
  function summaryBlock(p) {
    const sm = p.summary;
    if (!sm || !sm.summary) {
      const fallback = [p.desc, p.comment].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
      return h('div', { class: 'sum' },
        fallback.length ? fallback.map((t) => h('p', { class: 'sum-body' }, t)) : h('p', { class: 'sum-body' }, p.title),
        h('p', { class: 'sum-empty' }, p.kind === 'discussion'
          ? 'A discussion with no linked source, so there is nothing to summarize.'
          : `No AI summary for this ${NOUN1} yet. Showing the link preview.`));
    }
    const [basisText, basisCls] = BASIS[sm.basis] || ['', ''];
    return h('div', { class: 'sum' },
      sm.tldr && h('p', { class: 'sum-tldr' }, sm.tldr),
      h('p', { class: 'sum-body' }, sm.summary),
      (sm.key_points || []).length > 0 && h('ul', { class: 'sum-points' }, sm.key_points.map((k) => h('li', null, k))),
      sm.why_it_matters && h('p', { class: 'sum-why' }, h('b', null, 'Why it matters'), sm.why_it_matters),
      h('p', { class: 'sum-meta' },
        basisText && h('span', { class: 'basis ' + basisCls }, basisText),
        sm.content_type && h('span', null, sm.content_type),
        sm.source_via && h('span', null, `via ${sm.source_via}`)));
  }

  const sumPop = document.getElementById('sumPop');
  const pop = { btn: null, pinned: false, openT: 0, closeT: 0 };
  const narrowMq = matchMedia('(max-width: 640px)');

  function infoButton(p) {
    return h('button', {
      type: 'button', class: 'act lbl act-info', 'aria-label': `Summary: ${p.title}`,
      'aria-expanded': 'false', 'aria-controls': 'sumPop', dataset: { info: p.id },
      onpointerenter: (e) => { if (e.pointerType === 'mouse') hoverIn(e.currentTarget); },
      onpointerleave: (e) => { if (e.pointerType === 'mouse') hoverOut(); },
      onfocus: (e) => { if (e.currentTarget.matches(':focus-visible') && !pop.pinned) showSummary(e.currentTarget, false); },
      onblur: (e) => { if (!pop.pinned && !sumPop.contains(e.relatedTarget)) scheduleHide(120); },
      onclick: (e) => {
        const b = e.currentTarget;
        if (pop.btn === b && pop.pinned && sumPop.matches(':popover-open')) { hideSummary(true); return; }
        showSummary(b, true);
        if (e.detail === 0 || narrowMq.matches) sumPop.focus({ preventScroll: true }); // keyboard / sheet: move into it
      },
    }, icon('info'), h('span', null, 'Summary'));
  }

  function hoverIn(btn) {
    clearTimeout(pop.closeT); clearTimeout(pop.openT);
    if (pop.pinned && pop.btn !== btn) return; // a clicked-open summary stays until dismissed
    const already = sumPop.matches(':popover-open');
    pop.openT = setTimeout(() => showSummary(btn, pop.pinned), already ? 60 : 300);
  }
  function hoverOut() { clearTimeout(pop.openT); if (!pop.pinned) scheduleHide(180); }
  function scheduleHide(ms) { clearTimeout(pop.closeT); pop.closeT = setTimeout(() => hideSummary(false), ms); }

  function showSummary(btn, pinned) {
    clearTimeout(pop.closeT); clearTimeout(pop.openT);
    const p = byId.get(btn.dataset.info); if (!p) return;
    if (pop.btn && pop.btn !== btn) pop.btn.setAttribute('aria-expanded', 'false');
    pop.btn = btn; pop.pinned = pinned;
    const href = safeHref(p.urls[0]);
    sumPop.replaceChildren(
      h('div', { class: 'sp-head' },
        h('h2', null, p.title),
        h('p', { class: 'sp-src' }, [p.domain || p.channel, p.channel, ago(p.date)].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ')),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close summary', onclick: () => hideSummary(true) }, icon('close'))),
      h('div', { class: 'sp-body' }, summaryBlock(p)),
      h('div', { class: 'sp-foot' },
        h('button', { type: 'button', class: 'go', onclick: () => { hideSummary(false); openPost(p.id); } }, 'Open post', icon('open')),
        href && h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, 'Open link', icon('external'))));
    if (!sumPop.matches(':popover-open')) sumPop.showPopover();
    btn.setAttribute('aria-expanded', 'true');
    placeSummary();
    sumPop.scrollTop = 0;
  }
  function hideSummary(restoreFocus) {
    clearTimeout(pop.closeT); clearTimeout(pop.openT);
    const btn = pop.btn;
    if (sumPop.matches(':popover-open')) sumPop.hidePopover();
    if (btn) btn.setAttribute('aria-expanded', 'false');
    if (restoreFocus && btn && btn.isConnected && sumPop.contains(document.activeElement)) btn.focus({ preventScroll: true });
    pop.btn = null; pop.pinned = false;
  }
  function placeSummary() {
    const s = sumPop.style;
    if (narrowMq.matches) { sumPop.classList.add('sheet'); s.cssText = ''; return; }
    if (!pop.btn || !pop.btn.isConnected) return;
    sumPop.classList.remove('sheet');
    const r = pop.btn.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
    const topLimit = document.querySelector('.topbar').getBoundingClientRect().bottom + 8;
    const w = Math.min(420, vw - 16);
    const below = vh - r.bottom - 16, above = r.top - topLimit - 8;
    s.width = w + 'px';
    s.left = Math.min(Math.max(8, r.left - 16), vw - w - 8) + 'px';
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
    if (below >= 360 || below >= above) {
      const top = clamp(r.bottom + 8, topLimit, vh - 168);
      s.top = top + 'px'; s.bottom = 'auto'; s.maxHeight = vh - top - 8 + 'px';
    } else {
      const bottom = clamp(vh - r.top + 8, 8, vh - topLimit - 160);
      s.top = 'auto'; s.bottom = bottom + 'px'; s.maxHeight = vh - bottom - topLimit + 'px';
    }
  }
  sumPop.addEventListener('pointerenter', () => clearTimeout(pop.closeT));
  sumPop.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !pop.pinned) scheduleHide(220); });
  sumPop.addEventListener('focusout', (e) => {
    if (!pop.pinned && !sumPop.contains(e.relatedTarget) && e.relatedTarget !== pop.btn) scheduleHide(120);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sumPop.matches(':popover-open')) { e.preventDefault(); e.stopPropagation(); hideSummary(true); }
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (!sumPop.matches(':popover-open')) return;
    const r = sumPop.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (inside || (pop.btn && pop.btn.contains(e.target))) return;
    hideSummary(false);
  }, true);
  // the card follows its button while scrolling (layout shifts from loading images scroll too); it closes once the button leaves the screen
  window.addEventListener('scroll', () => {
    if (!sumPop.matches(':popover-open') || sumPop.classList.contains('sheet') || !pop.btn) return;
    const r = pop.btn.getBoundingClientRect();
    if (!pop.btn.isConnected || r.bottom < 0 || r.top > innerHeight) hideSummary(false); else placeSummary();
  }, { passive: true });
  window.addEventListener('resize', () => { if (sumPop.matches(':popover-open')) placeSummary(); });

  // ------------------------------------------------------------ card
  function card(p) {
    const s = st(p.id);
    const shareChannels = [...new Set(p.shares.map((x) => x.channel))];
    const by = [HAS.groups ? p.channel : p.domain, p.author, ago(p.date)].filter(Boolean).join(' · ');
    return h('article', { class: 'card' + (s.seen ? ' is-seen' : ''), dataset: { id: p.id } },
      h('button', { type: 'button', class: 'thumb', 'aria-label': `Open ${p.title}`, onclick: () => openPost(p.id) },
        thumbVisual(p),
        isNew(p) && h('span', { class: 'badge badge-new' }, 'NEW'),
        p.shares.length > 0 && h('span', { class: 'badge badge-dupe', title: 'Added more than once' }, `×${p.shares.length + 1} shared`),
        (p.kind !== 'discussion' || p.comments.length > 0) && h('span', { class: 'badge' }, p.kind === 'discussion' ? `${p.comments.length} ${p.comments.length === 1 ? 'reply' : 'replies'}` : (p.domain || 'file')),
        s.seen && h('span', { class: 'watched', 'aria-hidden': 'true' })),
      h('div', { class: 'meta' },
        h('span', { class: 'avatar', style: `background:${chColor(owner(p))}`, title: owner(p), 'aria-hidden': 'true' }, initials(owner(p))),
        h('div', { class: 'info' },
          h('h3', { class: 'title' }, h('button', { type: 'button', onclick: () => openPost(p.id) }, p.title)),
          h('p', { class: 'byline', title: fmtDate(p.date) }, by, shareChannels.length ? ` · also in ${shareChannels.filter((c) => c !== p.channel).join(', ') || p.channel}` : ''),
          (p.topics || []).length > 0 && h('div', { class: 'tags' }, p.topics.slice(0, 3).map((t) =>
            h('button', { type: 'button', class: 'tag', onclick: () => setTopic(t) }, t))),
          s.note && s.note.text && h('p', { class: 'has-note-line' }, s.note.text),
          actionBar(p))));
  }

  // ------------------------------------------------------------ filters & routing
  const ui = {
    search: document.getElementById('search'),
    fChannel: document.getElementById('fChannel'), fType: document.getElementById('fType'),
    fDomain: document.getElementById('fDomain'), fStatus: document.getElementById('fStatus'), fSort: document.getElementById('fSort'),
    view: document.getElementById('view'), title: document.getElementById('viewTitle'), sub: document.getElementById('viewSub'),
    chips: document.getElementById('chips'),
  };
  let activeTopic = '';

  for (const c of FEED.channels) ui.fChannel.append(h('option', { value: c }, c));
  ui.fChannel.options[0].textContent = `All ${GROUPS.toLowerCase()}`;
  document.getElementById('fChannelLabel').firstChild.textContent = GROUP1 + ' ';
  document.getElementById('fChannelLabel').hidden = !HAS.groups;
  { // Type and Status options with nothing behind them are removed
    const kinds = new Set(posts.map((p) => p.kind));
    for (const o of [...ui.fType.options]) if (o.value && !kinds.has(o.value)) o.remove();
    document.getElementById('fTypeLabel').hidden = ui.fType.options.length <= 2;
    if (!HAS.batches) ui.fStatus.querySelector('option[value="new"]')?.remove();
  }
  const domainCounts = {};
  for (const p of posts) if (p.domain) domainCounts[p.domain] = (domainCounts[p.domain] || 0) + 1;
  Object.entries(domainCounts).sort((a, b) => b[1] - a[1]).slice(0, 30)
    .forEach(([d, n]) => ui.fDomain.append(h('option', { value: d }, `${d} (${n})`)));

  function route() {
    const parts = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/');
    return { name: parts[0] || 'home', arg: parts.slice(1).join('/') };
  }

  function statusOk(p, status) {
    const s = st(p.id);
    switch (status) {
      case 'unseen': return !s.seen;
      case 'seen': return !!s.seen;
      case 'liked': return s.vote === 1;
      case 'disliked': return s.vote === -1;
      case 'noted': return !!(s.note && s.note.text);
      case 'bookmarked': return !!s.bm;
      case 'research': return !!s.rs;
      case 'new': return isNew(p);
      default: return true;
    }
  }

  function filtered(base) {
    const q = ui.search.value.trim().toLowerCase();
    const terms = q ? q.split(/\s+/) : [];
    let list = base.filter((p) => {
      if (ui.fChannel.value && !p.channels.includes(ui.fChannel.value)) return false;
      if (ui.fType.value && p.kind !== ui.fType.value) return false;
      if (ui.fDomain.value && p.domain !== ui.fDomain.value) return false;
      if (activeTopic && !(activeTopic === '__untagged' ? !(p.topics || []).length && p.kind !== 'discussion' : (p.topics || []).includes(activeTopic))) return false;
      if (!statusOk(p, ui.fStatus.value)) return false;
      if (terms.length) {
        const note = ((st(p.id).note || {}).text || '').toLowerCase();
        if (!terms.every((t) => p.hay.includes(t) || note.includes(t))) return false;
      }
      return true;
    });
    const sort = ui.fSort.value;
    if (sort === 'old') list.sort((a, b) => a.date - b.date);
    else if (sort === 'hot') list.sort((a, b) => b.buzz - a.buzz || b.date - a.date);
    else list.sort((a, b) => b.date - a.date);
    return list;
  }
  const filtersActive = () => !!(ui.search.value.trim() || ui.fChannel.value || ui.fType.value || ui.fDomain.value || ui.fStatus.value || activeTopic || ui.fSort.value !== 'new');

  function setTopic(t) {
    activeTopic = activeTopic === t ? '' : t;
    if (route().name === 'topic') location.hash = activeTopic ? '#/topic/' + encodeURIComponent(activeTopic) : '#/';
    else render();
  }

  // ------------------------------------------------------------ views
  let pager = null;
  function gridView(list, emptyMsg) {
    if (!list.length) return h('div', { class: 'empty' }, icon('grid'), h('p', null, emptyMsg || 'Nothing matches these filters.'));
    const grid = h('div', { class: 'grid' });
    const wrap = h('div', null, grid);
    let shown = 0;
    const PAGE = 36;
    const sentinel = h('div', { class: 'sentinel' });
    function more() {
      const next = list.slice(shown, shown + PAGE);
      grid.append(...next.map(card)); shown += next.length;
      if (shown >= list.length) { io.disconnect(); sentinel.remove(); }
    }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) more(); }, { rootMargin: '900px' });
    more();
    if (shown < list.length) { wrap.append(sentinel); io.observe(sentinel); }
    pager?.disconnect(); pager = io;
    wrap._list = list;
    return wrap;
  }

  function shelf(title, list, href, sub, color) {
    if (!list.length) return null;
    return h('section', { class: 'shelf' },
      h('div', { class: 'shelf-head' },
        h('h2', null, color && h('span', { class: 'avatar', style: `background:${color};width:28px;height:28px;font-size:11px`, 'aria-hidden': 'true' }, initials(title)), title),
        sub && h('span', { class: 'sub' }, sub),
        href && h('a', { href }, 'View all')),
      h('div', { class: 'shelf-row' }, list.slice(0, 14).map(card)));
  }

  let currentList = [];
  function render() {
    const r = route();
    let title = 'Home', sub = '', body;
    let base = posts;

    if (r.name === 'channel') { base = posts.filter((p) => p.channels.includes(r.arg)); title = r.arg; sub = `${base.length} ${NOUN}`; }
    else if (r.name === 'topic') { activeTopic = r.arg; title = r.arg === '__untagged' ? 'Untagged' : r.arg; }
    else if (r.name === 'bookmarks') { base = posts.filter((p) => st(p.id).bm).sort((a, b) => st(b.id).bm - st(a.id).bm); title = 'Bookmarks'; sub = `Every ${NOUN1} you bookmarked`; }
    else if (r.name === 'research') { base = posts.filter((p) => st(p.id).rs); title = 'Research queue'; sub = `${cap(NOUN)} you picked for deeper research. Export them with your notes.`; }
    else if (r.name === 'notes') { base = posts.filter((p) => st(p.id).note && st(p.id).note.text); title = 'Notes'; sub = `${cap(NOUN)} you wrote notes on`; }
    else if (r.name === 'new') { base = posts.filter(isNew); title = 'Newly added'; }
    else if (r.name === 'all') { title = `All ${NOUN}`; }
    else if (r.name === 'liked') { base = posts.filter((p) => st(p.id).vote === 1); title = 'Liked'; }
    else if (r.name === 'unseen') { base = posts.filter((p) => !st(p.id).seen); title = 'Unseen'; }
    else if (r.name === 'post') { title = 'Home'; }

    if (r.name === 'home' || r.name === 'post') {
      if (filtersActive() || (!HAS.groups && !HAS.topics)) { // nothing to shelve by: home is the grid
        currentList = filtered(base);
        sub = filtersActive() ? `${currentList.length} matching ${NOUN}`
          : `${posts.length} ${NOUN} · ${posts.filter((p) => !st(p.id).seen).length} unseen`;
        body = gridView(currentList);
      } else {
        const unseen = posts.filter((p) => !st(p.id).seen).length;
        sub = `${posts.length} ${NOUN}` + (HAS.groups ? ` from ${FEED.channels.length} ${GROUPS.toLowerCase()}` : '') + ` · ${unseen} unseen`;
        const newOnes = posts.filter(isNew);
        const noted = posts.filter((p) => st(p.id).note && st(p.id).note.text).sort((a, b) => (st(b.id).note.updated || 0) - (st(a.id).note.updated || 0));
        const hot = [...posts].filter((p) => p.kind !== 'discussion').sort((a, b) => b.buzz - a.buzz).slice(0, 14);
        body = h('div', null,
          HAS.batches && shelf('Newly added', newOnes, '#/new', `${newOnes.length} ${NOUN}`),
          shelf('Continue: your notes', noted, '#/notes'),
          HAS.groups
            ? FEED.channels.map((c) => {
              const l = posts.filter((p) => p.channels.includes(c));
              return shelf(c, l, '#/channel/' + encodeURIComponent(c), `${l.length} ${NOUN}`, chColor(c));
            })
            : HAS.topics
              ? topicCounts().filter(([t]) => t !== '__untagged').slice(0, CFG.topicShelves || 8).map(([t, n]) =>
                shelf(t, posts.filter((p) => (p.topics || []).includes(t)), '#/topic/' + encodeURIComponent(t), `${n} ${NOUN}`, topicColor(t)))
              : shelf('Latest', [...posts].sort((a, b) => b.date - a.date), '#/all', `${posts.length} ${NOUN}`),
          (HAS.threads || HAS.shares) && shelf(HAS.threads ? 'Most discussed' : 'Most shared', hot.filter((p) => p.buzz > 0), null,
            HAS.threads ? 'replies, reactions & re-shares' : 'added more than once'),
          h('section', { class: 'shelf' }, h('div', { class: 'shelf-head' }, h('h2', null, 'Everything'), h('a', { href: '#/all' }, 'Open grid'))),
        );
        currentList = null; // shelves: bulk actions need a grid view
      }
    } else {
      currentList = filtered(base);
      if (r.name === 'bookmarks') currentList.sort((a, b) => st(b.id).bm - st(a.id).bm);
      if (r.name === 'notes') currentList.sort((a, b) => (st(b.id).note.updated || 0) - (st(a.id).note.updated || 0));
      if (!sub || filtersActive()) sub = `${currentList.length} posts` + (filtersActive() ? ' (filtered)' : '');
      const empty = {
        bookmarks: `No bookmarks yet. Use the bookmark button on any ${NOUN1}.`,
        research: `Your research queue is empty. Use “Research” on any ${NOUN1}.`,
        notes: `No notes yet. Click “Note” on any ${NOUN1}.`,
        new: `No new ${NOUN} in the latest update.`,
      }[r.name];
      body = h('div', null,
        r.name === 'research' && currentList.length > 0 && h('div', { class: 'research-bar' },
          h('button', { type: 'button', class: 'ghost', onclick: () => exportResearch('md') }, 'Export as Markdown'),
          h('button', { type: 'button', class: 'ghost', onclick: () => exportResearch('json') }, 'Export as JSON'),
          h('button', { type: 'button', class: 'ghost', onclick: copyResearch }, 'Copy Markdown')),
        gridView(currentList, empty));
    }
    ui.title.textContent = title; ui.sub.textContent = sub;
    syncChips();
    updateFilterCount();
    if (sumPop.matches(':popover-open')) hideSummary(false);
    ui.view.dataset.view = r.name;
    ui.view.replaceChildren(body);
    renderNav();
    if (r.name === 'post' && r.arg && byId.has(r.arg) && !postDialog.open) openPost(r.arg, true);
  }

  // ------------------------------------------------------------ nav
  function navItem(href, label, iconName, count, opts = {}) {
    const cur = '#' + (location.hash.replace(/^#/, '') || '/');
    const a = h('a', { href, 'aria-current': cur === href ? 'page' : null },
      opts.dot ? h('span', { class: 'dot', style: `background:${opts.dot}`, 'aria-hidden': 'true' }, initials(label))
        : opts.tdot ? h('span', { class: 'tdot', style: `background:${opts.tdot}`, 'aria-hidden': 'true' }) : icon(iconName),
      h('span', { class: 'nl' }, label),
      count !== undefined && h('span', { class: 'count' + (opts.hot && count ? ' hot' : '') }, count));
    return h('li', null, a);
  }
  function renderNav() {
    const all = Object.values(store.posts);
    const bm = all.filter((s) => s.bm).length, rs = all.filter((s) => s.rs).length;
    const notes = all.filter((s) => s.note && s.note.text).length, liked = all.filter((s) => s.vote === 1).length;
    const seenN = posts.filter((p) => st(p.id).seen).length;
    const newN = posts.filter(isNew).length;
    document.getElementById('bmCount').textContent = bm;
    document.getElementById('noteCount').textContent = notes;
    for (const a of document.querySelectorAll('.top-actions .pill')) {
      if (a.getAttribute('href') === '#/' + route().name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    document.getElementById('navMain').replaceChildren(...[
      navItem('#/', 'Home', 'home'),
      HAS.batches && navItem('#/new', 'Newly added', 'sparkle', newN, { hot: true }),
      navItem('#/all', `All ${NOUN}`, 'grid', posts.length),
    ].filter(Boolean));
    document.getElementById('navLibrary').replaceChildren(
      navItem('#/bookmarks', 'Bookmarks', 'bookmark', bm),
      navItem('#/research', 'Research queue', 'research', rs),
      navItem('#/notes', 'Notes', 'note', notes),
      navItem('#/liked', 'Liked', 'like', liked),
      navItem('#/unseen', 'Unseen', 'unseen', posts.length - seenN),
    );
    document.getElementById('navChannels').replaceChildren(...FEED.channels.map((c) =>
      navItem('#/channel/' + encodeURIComponent(c), c, null, posts.filter((p) => p.channels.includes(c)).length, { dot: chColor(c) })));
    document.getElementById('navTopics').replaceChildren(...topicCounts().map(([t, n]) =>
      navItem('#/topic/' + encodeURIComponent(t), t === '__untagged' ? 'Untagged' : t, null, n, { tdot: topicColor(t) })));
  }
  let _tc;
  function topicCounts() {
    if (_tc) return _tc;
    const m = new Map(FEED.taxonomy.map((t) => [t, 0]));
    let untagged = 0;
    for (const p of posts) { if (!(p.topics || []).length && p.kind !== 'discussion') untagged++; for (const t of p.topics || []) m.set(t, (m.get(t) || 0) + 1); }
    _tc = [...m.entries()].filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
    if (untagged) _tc.push(['__untagged', untagged]);
    return _tc;
  }
  function renderChips() {
    ui.chips.replaceChildren(
      h('button', { type: 'button', class: 'chip', dataset: { topic: '' }, 'aria-pressed': 'true', onclick: () => { activeTopic = ''; if (route().name === 'topic') location.hash = '#/'; else render(); } }, 'All'),
      ...topicCounts().filter(([t]) => t !== '__untagged').map(([t, n]) =>
        h('button', { type: 'button', class: 'chip', dataset: { topic: t }, 'aria-pressed': 'false', onclick: () => setTopic(t) }, t, h('span', { class: 'n' }, n))));
  }

  // chip bar: one tab stop, Left/Right/Home/End move between chips, arrows + fades show hidden chips
  const chipsWrap = document.getElementById('chipsWrap');
  const chipList = () => [...ui.chips.querySelectorAll('.chip')];
  function setChipStop(el) { for (const c of chipList()) c.tabIndex = c === el ? 0 : -1; }
  function revealChip(c, smooth) {
    const s = ui.chips, cr = c.getBoundingClientRect(), sr = s.getBoundingClientRect(), pad = 48;
    let dx = 0;
    if (cr.left < sr.left + pad) dx = cr.left - (sr.left + pad);
    else if (cr.right > sr.right - pad) dx = cr.right - (sr.right - pad);
    if (dx) s.scrollBy({ left: dx, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' }); requestAnimationFrame(chipEdges);
  }
  function moveChip(step, absolute) {
    const list = chipList(); if (!list.length) return;
    let i = list.indexOf(document.activeElement);
    if (i < 0) i = Math.max(0, list.findIndex((c) => c.tabIndex === 0));
    const j = absolute === 'first' ? 0 : absolute === 'last' ? list.length - 1 : (i + step + list.length) % list.length;
    setChipStop(list[j]); list[j].focus({ preventScroll: true }); revealChip(list[j], true);
  }
  ui.chips.addEventListener('keydown', (e) => {
    const k = { ArrowRight: [1], ArrowLeft: [-1], Home: [0, 'first'], End: [0, 'last'] }[e.key];
    if (!k || !e.target.classList.contains('chip')) return;
    e.preventDefault(); moveChip(k[0], k[1]);
  });
  ui.chips.addEventListener('focusin', (e) => { if (e.target.classList.contains('chip')) setChipStop(e.target); });
  function chipEdges() {
    const s = ui.chips, max = s.scrollWidth - s.clientWidth;
    chipsWrap.classList.toggle('more-start', s.scrollLeft > 2);
    chipsWrap.classList.toggle('more-end', s.scrollLeft < max - 2);
  }
  ui.chips.addEventListener('scroll', chipEdges, { passive: true });
  new ResizeObserver(chipEdges).observe(ui.chips);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const pageChips = (dir) => ui.chips.scrollBy({ left: dir * ui.chips.clientWidth * 0.75, behavior: reduceMotion.matches ? 'instant' : 'smooth' });
  document.getElementById('chipPrev').addEventListener('click', () => pageChips(-1));
  document.getElementById('chipNext').addEventListener('click', () => pageChips(1));
  // a normal (vertical) mouse wheel scrolls the chip row sideways while the pointer is over it
  ui.chips.addEventListener('wheel', (e) => {
    const s = ui.chips;
    if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || s.scrollWidth <= s.clientWidth) return;
    e.preventDefault(); s.scrollLeft += e.deltaY;
  }, { passive: false });
  function syncChips() {
    let active = null;
    for (const c of chipList()) { const on = c.dataset.topic === activeTopic; c.setAttribute('aria-pressed', String(on)); if (on) active = c; }
    if (!active) return;
    if (!ui.chips.contains(document.activeElement)) setChipStop(active);
    revealChip(active, false);
  }

  // ------------------------------------------------------------ post dialog
  const postDialog = document.getElementById('postDialog');
  const pdBody = document.getElementById('pdBody');
  function openPost(id, fromRoute) {
    const p = byId.get(id); if (!p) return;
    if (!st(id).seen) patch(id, { seen: Date.now() });
    renderPostDialog(p);
    postDialog.dataset.id = id;
    if (!postDialog.open) postDialog.showModal();
    pdBody.scrollTop = 0;
    if (!fromRoute) history.replaceState(null, '', location.hash.startsWith('#/post/') ? location.hash : location.hash);
    refreshCards(id);
  }
  function refreshCards(id) { const p = byId.get(id); document.querySelectorAll(`.card[data-id="${id}"]`).forEach((c) => c.replaceWith(card(p))); renderNav(); }
  postDialog.addEventListener('close', () => { if (route().name === 'post') location.hash = '#/'; });

  function renderPostDialog(p, keepScroll) {
    const top = pdBody.scrollTop;
    const s = st(p.id);
    const href = safeHref(p.urls[0]);
    const images = [...p.previews.filter((v) => v.image).map((v) => v.image), ...p.attachments.filter((a) => a.file && /^image\//.test(a.type)).map((a) => a.file)];
    const files = p.attachments.filter((a) => a.file && !/^image\//.test(a.type));
    const pv = p.previews[0];
    pdBody.replaceChildren(
      h('div', { class: 'pd-media' },
        p.img ? h('img', { src: p.img, alt: '', id: 'pdHero' }) : tile(p),
        h('button', { type: 'button', class: 'icon-btn pd-close', 'aria-label': 'Close', onclick: () => postDialog.close() }, icon('close'))),
      images.length > 1 ? h('div', { class: 'pd-gallery' }, images.map((src) => h('img', { src, alt: '', loading: 'lazy', onclick: () => { const hero = document.getElementById('pdHero'); if (hero) hero.src = src; } }))) : '',
      h('div', { class: 'pd-main' },
        h('div', null,
          h('h1', { id: 'pdTitle' }, p.title),
          h('div', { class: 'pd-row' },
            h('span', { class: 'avatar', style: `background:${chColor(owner(p))}`, 'aria-hidden': 'true' }, initials(owner(p))),
            h('div', { class: 'who' }, h('b', null, owner(p)), h('span', null, [p.author, fmtDate(p.date)].filter(Boolean).join(' · '))),
            href && h('a', { class: 'open-link', href, target: '_blank', rel: 'noopener noreferrer' }, 'Open link', icon('external'))),
          actionBar(p, true),
          HAS.summary && h('section', { class: 'sum-box', 'aria-label': 'Summary' }, h('h2', null, icon('info'), 'Summary'), summaryBlock(p)),
          h('div', { class: 'desc-box' },
            p.comment && h('p', null, p.comment),
            pv && pv.description && pv.description !== p.title && h('p', { class: 'pv-desc' }, pv.description),
            !p.comment && !(pv && pv.description) && p.desc && h('p', { class: 'pv-desc' }, p.desc),
            (p.topics || []).length > 0 && h('div', { class: 'tags' }, p.topics.map((t) => h('button', { type: 'button', class: 'tag', onclick: () => { postDialog.close(); setTopic(t); } }, t))),
            p.urls.length > 0 && h('ul', { class: 'links' }, p.urls.map((u) => { const sh = safeHref(u); return h('li', null, sh ? h('a', { href: sh, target: '_blank', rel: 'noopener noreferrer' }, u) : u); })),
            files.length > 0 && h('ul', { class: 'links' }, files.map((f) => h('li', null, h('a', { href: f.file, target: '_blank' }, f.name || f.file)))),
            p.reactions.length > 0 && h('div', { class: 'reactions' }, Object.entries(p.reactions.reduce((m, r) => { (m[r.emoji] ||= []).push(r.by); return m; }, {}))
              .map(([e, who]) => h('span', { title: who.join(', ') }, `${e} ${who.length}`))))),
        h('aside', { class: 'side' },
          h('section', null,
            h('h3', null, 'Your note'),
            h('div', { class: 'note-box' },
              s.note && s.note.text ? h('p', null, s.note.text) : h('p', { class: 'muted' }, 'No note yet.'),
              h('button', { type: 'button', class: 'ghost', onclick: () => openNote(p.id) }, s.note && s.note.text ? 'Edit note' : 'Add note'))),
          p.shares.length > 0 && h('section', null,
            h('h3', null, `Also shared ${p.shares.length}×`),
            p.shares.map((x) => h('div', { class: 'comment' },
              h('span', { class: 'avatar', style: `background:${chColor(x.channel)}`, 'aria-hidden': 'true' }, initials(x.channel)),
              h('div', null, h('b', null, x.channel), h('time', null, ago(x.date)), (x.author || x.text) && h('p', { class: 'muted' }, `${x.author || ''}${x.text && !/^https?:\/\/\S+$/.test(x.text.trim()) ? ': ' + x.text.replace(/https?:\/\/\S+/g, '').trim() : ''}`))))),
          HAS.threads && h('section', null,
            h('h3', null, `Thread · ${p.comments.length} ${p.comments.length === 1 ? 'reply' : 'replies'}`),
            p.comments.length ? p.comments.map((c) => h('div', { class: 'comment' },
              h('span', { class: 'avatar', style: `background:hsl(${hashHue(c.author)} 65% 70%)`, 'aria-hidden': 'true' }, initials(c.author)),
              h('div', null, h('b', null, c.author), h('time', { title: fmtDate(c.date) }, ago(c.date)), h('p', null, c.text))))
              : h('p', { class: 'muted' }, 'No replies.')))));
    if (keepScroll) pdBody.scrollTop = top;
  }

  // ------------------------------------------------------------ note dialog
  const noteDialog = document.getElementById('noteDialog');
  const ndText = document.getElementById('ndText');
  const ndStatus = document.getElementById('ndStatus');
  let noteId = null;
  function openNote(id) {
    const p = byId.get(id); noteId = id;
    document.getElementById('ndPost').textContent = p.title;
    const n = st(id).note;
    ndText.value = (n && n.text) || '';
    ndStatus.textContent = n && n.updated ? `Saved ${ago(n.updated)}` : 'Saved automatically to this browser';
    noteDialog.showModal();
    ndText.focus();
    ndText.setSelectionRange(ndText.value.length, ndText.value.length);
  }
  let noteTimer;
  function saveNote() {
    if (!noteId) return;
    const text = ndText.value.trim();
    const old = (st(noteId).note || {}).text || '';
    if (text ? ndText.value === old : !old) { ndStatus.textContent = text ? 'Saved' : ''; return; } // only looked at: keep its date and place
    patch(noteId, { note: text ? { text: ndText.value, updated: Date.now() } : 0 });
    ndStatus.textContent = text ? 'Saved' : 'Empty note removed';
    refreshPost(noteId);
  }
  ndText.addEventListener('input', () => { ndStatus.textContent = 'Saving…'; clearTimeout(noteTimer); noteTimer = setTimeout(saveNote, 350); });
  document.getElementById('ndDelete').addEventListener('click', () => { ndText.value = ''; saveNote(); noteDialog.close(); toast('Note deleted'); });
  noteDialog.addEventListener('close', () => { clearTimeout(noteTimer); saveNote(); noteId = null; noteDialog.returnValue = ''; if (route().name === 'notes') render(); });

  // light-dismiss fallback for browsers without <dialog closedby>
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, d) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    for (const d of document.querySelectorAll('dialog[closedby="any"]')) {
      let down = false;
      d.addEventListener('pointerdown', (e) => { down = outside(e, d); });
      d.addEventListener('pointerup', (e) => { if (down && outside(e, d)) d.close(); });
    }
  }

  // ------------------------------------------------------------ research export
  function researchItems() {
    return posts.filter((p) => st(p.id).rs).sort((a, b) => st(a.id).rs - st(b.id).rs).map((p) => {
      const s = st(p.id);
      return { id: p.id, title: p.title, url: p.urls[0] || '', urls: p.urls, channel: p.channel, author: p.author,
        date: new Date(p.date).toISOString(), topics: p.topics || [],
        tldr: (p.summary && p.summary.tldr) || '',
        summary: (p.summary && p.summary.summary) || (p.previews[0] || {}).description || '',
        key_points: (p.summary && p.summary.key_points) || [],
        why_it_matters: (p.summary && p.summary.why_it_matters) || '',
        message: p.comment, note: (s.note && s.note.text) || '', liked: s.vote === 1 ? true : s.vote === -1 ? false : null,
        thread: p.comments.map((c) => `${c.author}: ${c.text}`) };
    });
  }
  function researchMd() {
    const items = researchItems();
    const lines = [`# Research queue (${items.length} ${NOUN})`, '', `Exported ${new Date().toLocaleString()} from ${CFG.title || 'Link Feed'}.`, ''];
    items.forEach((it, i) => {
      lines.push(`## ${i + 1}. ${it.title}`, '');
      if (it.url) lines.push(`- Link: ${it.url}`);
      lines.push(`- From: ${it.channel} · ${it.author} · ${it.date.slice(0, 10)}`);
      if (it.topics.length) lines.push(`- Topics: ${it.topics.join(', ')}`);
      if (it.urls.length > 1) lines.push(`- Other links: ${it.urls.slice(1).join(' ')}`);
      if (it.tldr) lines.push('', `**TL;DR:** ${it.tldr}`);
      if (it.summary) lines.push('', `> ${it.summary.replace(/\n/g, '\n> ')}`);
      if (it.key_points.length) lines.push('', ...it.key_points.map((k) => `- ${k}`));
      if (it.why_it_matters) lines.push('', `*Why it matters:* ${it.why_it_matters}`);
      if (it.message) lines.push('', `Shared with: ${it.message}`);
      if (it.note) lines.push('', '**My note:**', '', it.note);
      if (it.thread.length) lines.push('', '**Thread:**', ...it.thread.map((t) => `- ${t}`));
      lines.push('');
    });
    return lines.join('\n');
  }
  function exportResearch(kind) {
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === 'json') download(`research-${stamp}.json`, JSON.stringify(researchItems(), null, 2), 'application/json');
    else download(`research-${stamp}.md`, researchMd(), 'text/markdown');
  }
  async function copyResearch() {
    try { await navigator.clipboard.writeText(researchMd()); toast('Markdown copied'); } catch { toast('Copy failed, use Export instead'); }
  }

  // ------------------------------------------------------------ menu: backup / restore
  const menu = document.getElementById('menu');
  menu.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act; if (!act) return;
    menu.hidePopover();
    if (act === 'backup') {
      download(`${KEY}-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'link-feed', feed: KEY, version: 1, exported: new Date().toISOString(), ...store }, null, 2), 'application/json');
    } else if (act === 'restore') {
      document.getElementById('restoreFile').click();
    } else if (act === 'markVisibleSeen') {
      if (!currentList) { toast('Open a list (a channel, topic, search or All posts) first'); return; }
      const now = Date.now(); let n = 0;
      for (const p of currentList) if (!st(p.id).seen) { patch(p.id, { seen: now }); n++; }
      toast(`${n} posts marked as seen`); render();
    }
  });
  document.getElementById('restoreFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || typeof data.posts !== 'object' || (data.feed && data.feed !== KEY)) throw new Error('bad file');
      let n = 0;
      for (const [id, s] of Object.entries(data.posts)) {
        const cur = st(id);
        const note = (cur.note && s.note) ? ((s.note.updated || 0) > (cur.note.updated || 0) ? s.note : cur.note) : (cur.note || s.note);
        store.posts[id] = { ...s, ...cur, ...(note ? { note } : {}) }; n++;
      }
      save(); toast(`Restored marks for ${n} ${NOUN}`); render();
    } catch { toast(`That file is not a backup of ${CFG.title || 'this feed'}`); }
    e.target.value = '';
  });
  const lastImp = FEED.imports[FEED.imports.length - 1];
  document.getElementById('importMeta').textContent = (CFG.about ? CFG.about + '\n' : '')
    + `${FEED.imports.length} update(s). Latest: ${lastImp ? new Date(lastImp.id).toLocaleString() : '?'}\n`
    + 'Your likes, notes and bookmarks live in this browser only. Back them up now and then.';
  document.getElementById('sideFoot').textContent = `Data built ${new Date(FEED.generated).toLocaleString()}`;

  // ------------------------------------------------------------ wiring
  for (const el of [ui.fChannel, ui.fType, ui.fDomain, ui.fStatus, ui.fSort]) el.addEventListener('change', render);
  let searchTimer;
  ui.search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(render, 160); });
  document.getElementById('searchForm').addEventListener('submit', (e) => e.preventDefault());
  document.getElementById('clearFilters').addEventListener('click', () => {
    ui.search.value = ''; ui.fChannel.value = ui.fType.value = ui.fDomain.value = ui.fStatus.value = ''; ui.fSort.value = 'new'; activeTopic = '';
    if (route().name === 'topic') location.hash = '#/'; else render();
  });
  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
    if (typing || document.querySelector('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === '/') { e.preventDefault(); ui.search.focus(); return; }
    // Left/Right from anywhere on the page (not inside a scroll row or a control that uses arrows) jumps into the topic bar
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !ui.chips.contains(document.activeElement)) {
      const a = document.activeElement;
      if (a && a !== document.body && a.id !== 'main' && (a.closest('.shelf-row, .chips, [role="separator"], #sumPop') || a.scrollWidth > a.clientWidth)) return;
      e.preventDefault(); moveChip(e.key === 'ArrowRight' ? 1 : -1);
    }
  });

  // filters collapse behind a button on phones
  const toolbarEl = document.querySelector('.toolbar');
  const filterToggle = document.getElementById('filterToggle');
  filterToggle.addEventListener('click', () => {
    const open = toolbarEl.classList.toggle('filters-open');
    filterToggle.setAttribute('aria-expanded', String(open));
  });
  function updateFilterCount() {
    const n = [ui.fChannel, ui.fType, ui.fDomain, ui.fStatus].filter((el) => el.value).length + (ui.fSort.value !== 'new' ? 1 : 0);
    const b = document.getElementById('filterCount');
    b.hidden = !n; b.textContent = n;
  }

  // resizable sidebar (drag the edge, arrow keys on the handle, double-click resets)
  const resizer = document.getElementById('sideResizer');
  const SIDE_KEY = KEY + '.sideWidth', SIDE_MIN = 180, SIDE_MAX = 440, SIDE_DEF = 248;
  let sideW = SIDE_DEF;
  function setSideW(w, persist) {
    sideW = Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w)));
    document.documentElement.style.setProperty('--side-w', sideW + 'px');
    resizer.setAttribute('aria-valuenow', sideW);
    resizer.setAttribute('aria-valuetext', `${sideW} pixels`);
    if (persist) localStorage.setItem(SIDE_KEY, sideW);
  }
  setSideW(Number(localStorage.getItem(SIDE_KEY)) || SIDE_DEF);
  resizer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); resizer.setPointerCapture(e.pointerId); document.body.classList.add('resizing');
  });
  resizer.addEventListener('pointermove', (e) => { if (resizer.hasPointerCapture(e.pointerId)) setSideW(e.clientX); });
  const endResize = () => { if (!document.body.classList.contains('resizing')) return; document.body.classList.remove('resizing'); setSideW(sideW, true); };
  resizer.addEventListener('pointerup', endResize);
  resizer.addEventListener('lostpointercapture', endResize);
  resizer.addEventListener('dblclick', () => { setSideW(SIDE_DEF, true); toast('Sidebar width reset'); });
  resizer.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 48 : 16;
    const next = { ArrowLeft: sideW - step, ArrowRight: sideW + step, Home: SIDE_MIN, End: SIDE_MAX }[e.key];
    if (next === undefined) return;
    e.preventDefault(); setSideW(next, true);
  });
  document.getElementById('scrim').addEventListener('click', () => {
    document.body.classList.remove('side-open'); menuBtn.setAttribute('aria-expanded', 'false');
  });
  const menuBtn = document.getElementById('menuBtn');
  menuBtn.addEventListener('click', () => {
    const narrow = matchMedia('(max-width: 1100px)').matches;
    const cls = narrow ? 'side-open' : 'side-closed';
    document.body.classList.toggle(cls);
    const open = narrow ? document.body.classList.contains('side-open') : !document.body.classList.contains('side-closed');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  document.getElementById('sidebar').addEventListener('click', (e) => { if (e.target.closest('a')) document.body.classList.remove('side-open'); });
  window.addEventListener('hashchange', () => {
    const r = route();
    if (r.name !== 'topic' && r.name !== 'post') activeTopic = activeTopic && r.name === 'home' ? activeTopic : '';
    if (r.name !== 'post' && postDialog.open) postDialog.close();
    render(); window.scrollTo({ top: 0 });
  });
  // keep other tabs in sync
  window.addEventListener('storage', (e) => { if (e.key === LS_KEY) { Object.assign(store, JSON.parse(e.newValue || '{"posts":{}}')); render(); } });

  // ------------------------------------------------------------ branding, and hide sections that have no data
  document.title = CFG.title || 'Link Feed';
  ui.search.placeholder = `Search ${NOUN} and your notes…`;
  {
    const b = CFG.brand || [CFG.title || 'Link Feed'];
    document.querySelector('.brand-name').replaceChildren(b[0] || '', b[1] ? h('b', null, b[1]) : '', b[2] || '');
  }
  if (CFG.accent) for (const v of ['--accent-l', '--accent-d']) document.documentElement.style.setProperty(v, CFG.accent);
  document.getElementById('navChannelsHead').textContent = GROUPS;
  document.getElementById('navChannelsHead').hidden = document.getElementById('navChannels').hidden = !HAS.groups;
  document.getElementById('navTopicsHead').hidden = document.getElementById('navTopics').hidden = !HAS.topics;
  document.getElementById('chipsWrap').hidden = !HAS.topics;

  renderChips();
  render();
})();
