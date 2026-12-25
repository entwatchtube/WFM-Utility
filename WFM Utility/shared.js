/* ============================================================
   WFM Utility — shared utilities
   Loaded before every page-specific script (content.js, bundle.js,
   tradeflip.js, settings.js) and also imported by background.js.
   No page-specific DOM code lives here (except the tooltip + chart
   helpers, which only touch the DOM when called).
   ============================================================ */
(function (global) {
  'use strict';

  const V1_BASE = 'https://api.warframe.market/v1';
  const V2_BASE = 'https://api.warframe.market/v2';
  const REQUEST_DELAY_MS = 350;
  const DAY_MS = 24 * 60 * 60 * 1000;

  // ---- basic utils -------------------------------------------------------
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmt = (n) => (n != null ? `${Math.round(n)}p` : '—');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function firstDefined(...vals) { for (const v of vals) if (v !== undefined && v !== null) return v; return undefined; }
  function profileUrl(username) { return `https://warframe.market/profile/${encodeURIComponent(username)}`; }
  function itemUrl(slug) { return `https://warframe.market/items/${slug}`; }
  function slugToName(slug) { return slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()); }

  // ---- storage (chrome.storage.local, promise-wrapped) -------------------
  // After an extension reload an old content-script instance's `chrome.*`
  // bindings die; these wrappers resolve harmlessly instead of throwing.
  function isExtensionContextValid() {
    try { return !!(chrome && chrome.runtime && chrome.runtime.id); } catch { return false; }
  }
  function storageGet(keys) {
    return new Promise((resolve) => {
      if (!isExtensionContextValid()) { resolve({}); return; }
      try {
        chrome.storage.local.get(keys, (result) => {
          if (chrome.runtime.lastError) { resolve({}); return; }
          resolve(result || {});
        });
      } catch { resolve({}); }
    });
  }
  function storageSet(obj) {
    return new Promise((resolve) => {
      if (!isExtensionContextValid()) { resolve(null); return; }
      try { chrome.storage.local.set(obj, () => { resolve(null); }); } catch { resolve(null); }
    });
  }
  function onStorageChanged(cb) {
    if (!isExtensionContextValid()) return;
    try { chrome.storage.onChanged.addListener(cb); } catch { /* context gone */ }
  }

  // ---- watchlist ----------------------------------------------------------
  async function getWatchlist() {
    const { wfmuWatchlist } = await storageGet(['wfmuWatchlist']);
    return wfmuWatchlist || [];
  }
  async function setWatchlist(list) { await storageSet({ wfmuWatchlist: list }); }
  async function addToWatchlist(slug, name, price) {
    const list = await getWatchlist();
    if (list.some((w) => w.slug === slug)) return list;
    list.push({ slug, name, lastPrice: price ?? null, selected: true, alert: { below: null, above: null } });
    await setWatchlist(list);
    return list;
  }
  async function removeFromWatchlist(slug) {
    const list = (await getWatchlist()).filter((w) => w.slug !== slug);
    await setWatchlist(list);
    return list;
  }

  // ---- theme + settings ----------------------------------------------------
  async function getTheme() {
    const { wfmuTheme } = await storageGet(['wfmuTheme']);
    const def = global.WFMU_THEME.buildDefaultTheme();
    const stored = wfmuTheme ? { ...wfmuTheme } : null;
    // one-time migration: the chart box used to have size controls only, so its stored
    // background/border were meaningless defaults that would now show up as a visible box.
    if (stored && !stored.__migrated2) { stored.ph_chart_area = def.ph_chart_area; stored.__migrated2 = true; await storageSet({ wfmuTheme: stored }); }
    // one-time migration to the black / #0f0f0f default look: only values still equal to the OLD defaults
    // are replaced, anything you customised is left alone.
    if (stored && !stored.__migrated3) {
      Object.keys(stored).forEach((k) => {
        const s = stored[k];
        if (!s || typeof s !== 'object' || !def[k]) return;
        if (s.bgColor === '#12151c' || s.bgColor === '#1a1e27') s.bgColor = def[k].bgColor;
        if (s.bgOpacity === 0.94 && def[k].bgOpacity === 1) s.bgOpacity = 1;
      });
      stored.__migrated3 = true;
      await storageSet({ wfmuTheme: stored });
    }
    // the Updater progress bar id now means the TRACK (the fill has its own id): drop the old fill style
    if (stored && !stored.__migrated4) { stored.upd_progress = def.upd_progress; stored.__migrated4 = true; await storageSet({ wfmuTheme: stored }); }
    // nav bar + nav icon backgrounds now default to #12151c (the sidebars' colour); only a value still equal to the OLD default
    // (#0f0f0f) is replaced, a colour you picked yourself is kept. The thin lines between Bundle Finder item rows get their
    // brighter default the same way.
    if (stored && !stored.__migrated5) {
      ['nav_bar', 'nav_icon'].forEach((k) => { if (stored[k] && stored[k].bgColor === '#0f0f0f') stored[k].bgColor = '#12151c'; });
      if (stored.bf_deal_row && stored.bf_deal_row.borderColor === 'rgba(255,255,255,0.1)') stored.bf_deal_row.borderColor = 'rgba(255,255,255,0.28)';
      stored.__migrated5 = true;
      await storageSet({ wfmuTheme: stored });
    }
    // "Only visible" changed from a tick-box row into a toggle tab next to the order dropdown (a new kind of element): the old row style is dropped once
  if (stored && !stored.__migrated7) { stored.upd_only_visible = def.upd_only_visible; stored.__migrated7 = true; await storageSet({ wfmuTheme: stored }); }
  // the Mobile platform tag colour default is now #a277eb (it was grey #8a8f98); only a value still equal to the old default moves
    if (stored && !stored.__migrated6) {
      if (stored.bf_platform_badge && stored.bf_platform_badge.platformMobileColor === '#8a8f98') stored.bf_platform_badge.platformMobileColor = '#a277eb';
      stored.__migrated6 = true;
      await storageSet({ wfmuTheme: stored });
    }
    // elements whose stylesheet weight is not regular: a stored 'regular' used to mean "untouched" (see fixLegacyFontWeights in theme-schema.js)
    if (stored && global.WFMU_THEME.fixLegacyFontWeights(stored)) await storageSet({ wfmuTheme: stored });
    return { ...def, ...(stored || {}) };
  }
  async function setTheme(theme) { await storageSet({ wfmuTheme: theme }); }

  // ---- hover glow intensity (Settings > General > Misc, 0..100) ----------------------
  // One number drives the glow of every clickable text everywhere: radius and strength are derived
  // from it and written as CSS variables (--wfmu-glow-r / --wfmu-glow-a) that content.css / ui.css read.
  // 0 = no glow. Stored under wfmuGlowV2 (the older 1..20 value is ignored on purpose: different scale).
  const GLOW_DEFAULT = 40;
  async function getGlowIntensity() {
    const { wfmuGlowV2 } = await storageGet(['wfmuGlowV2']);
    const g = Number(wfmuGlowV2);
    return wfmuGlowV2 !== undefined && isFinite(g) && g >= 0 && g <= 100 ? g : GLOW_DEFAULT;
  }
  async function setGlowIntensity(g) { await storageSet({ wfmuGlowV2: g }); }
  function glowVars(g) {
    const n = Math.min(100, Math.max(0, isFinite(Number(g)) ? Number(g) : GLOW_DEFAULT));
    if (n === 0) return { r: '0px', a: '0%' };
    const k = n / 5; // 40 here equals the old default of 8 on the 1..20 scale
    return { r: `${(1.5 + k * 0.4).toFixed(1)}px`, a: `${Math.min(95, Math.round(28 + k * 3.5))}%` };
  }
  function applyGlow(el, g) {
    if (!el) return;
    const v = glowVars(g);
    el.style.setProperty('--wfmu-glow-r', v.r);
    el.style.setProperty('--wfmu-glow-a', v.a);
  }
  // ---- dim: clickable text/icons rest at a lower opacity and brighten to full on hover (like the Updater's
  // last-run line). 0 = no dim, 100 = strongest (40% opacity at rest). Stored under wfmuDim, default 40 (= 76%).
  const DIM_DEFAULT = 40;
  async function getDim() {
    const { wfmuDim } = await storageGet(['wfmuDim']);
    const d = Number(wfmuDim);
    return wfmuDim !== undefined && isFinite(d) && d >= 0 && d <= 100 ? d : DIM_DEFAULT;
  }
  async function setDim(d) { await storageSet({ wfmuDim: d }); }
  function applyDim(el, d) {
    if (!el) return;
    const n = Math.min(100, Math.max(0, isFinite(Number(d)) ? Number(d) : DIM_DEFAULT));
    el.style.setProperty('--wfmu-dim-o', String((1 - (n / 100) * 0.6).toFixed(3)));
  }

  // ---- scrollbar box: the strip BEHIND the thin scrollbar -----------------------------------------
  // A transparent track shows the browser's canvas (white on pages that don't paint the canvas themselves, which
  // made the bar invisible). Modes: black (default) | match (the page's background colour, sampled next to the bar:
  // ONE flat colour, a native scrollbar cannot show the page's gradient/image) | transparent | custom colour.
  const SCROLL_TRACK_DEFAULT = { mode: 'match', color: '#000000' };
  async function getScrollTrack() {
    const { wfmuScrollTrack } = await storageGet(['wfmuScrollTrack']);
    return { ...SCROLL_TRACK_DEFAULT, ...(wfmuScrollTrack || {}) };
  }
  async function setScrollTrack(v) { await storageSet({ wfmuScrollTrack: v }); }
  function samplePageBackground() {
    const parse = (c) => {
      const m = String(c || '').match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(',').map((s) => parseFloat(s));
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const x = Math.max(0, window.innerWidth - 14);
    for (const f of [0.5, 0.3, 0.7, 0.15]) {
      let node = document.elementFromPoint(x, Math.round(window.innerHeight * f));
      while (node) {
        const c = parse(getComputedStyle(node).backgroundColor);
        if (c && c.a >= 0.95) return `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;
        node = node.parentElement;
      }
    }
    return '#000000';
  }
  let scrollTrackCfg = { ...SCROLL_TRACK_DEFAULT };
  let scrollTrackTimer = null;
  function applyScrollTrack() {
    if (typeof document === 'undefined') return;
    let c = '#000000';
    if (scrollTrackCfg.mode === 'transparent') c = 'transparent';
    else if (scrollTrackCfg.mode === 'custom') c = scrollTrackCfg.color || '#000000';
    else if (scrollTrackCfg.mode === 'match') c = samplePageBackground();
    document.documentElement.style.setProperty('--wfmu-sb-track', c);
  }
  function initScrollTrack() {
    getScrollTrack().then((cfg) => { scrollTrackCfg = cfg; applyScrollTrack(); setTimeout(applyScrollTrack, 1500); });
    onStorageChanged((ch, area) => {
      if (area !== 'local' || !ch.wfmuScrollTrack) return;
      scrollTrackCfg = { ...SCROLL_TRACK_DEFAULT, ...(ch.wfmuScrollTrack.newValue || {}) };
      applyScrollTrack();
    });
    const again = () => { if (scrollTrackCfg.mode !== 'match') return; clearTimeout(scrollTrackTimer); scrollTrackTimer = setTimeout(applyScrollTrack, 200); };
    window.addEventListener('resize', again, { passive: true });
    window.addEventListener('scroll', again, { passive: true });
  }
  if (typeof document !== 'undefined' && typeof window !== 'undefined') initScrollTrack(); // page + extension pages (not the service worker)
  // extension pages (bundle / trade flip / settings / logs) pick up the glow and the dim here
  if (typeof document !== 'undefined' && typeof location !== 'undefined' && location.protocol === 'chrome-extension:') {
    getGlowIntensity().then((g) => applyGlow(document.documentElement, g));
    getDim().then((d) => applyDim(document.documentElement, d));
    onStorageChanged((ch, area) => {
      if (area !== 'local') return;
      if (ch.wfmuGlowV2) applyGlow(document.documentElement, ch.wfmuGlowV2.newValue);
      if (ch.wfmuDim) applyDim(document.documentElement, ch.wfmuDim.newValue);
    });
  }

  // ---- fuzzy search, like warframe.market's search box ----------------------------
  // Every typed letter must appear in the name IN ORDER (not necessarily next to each other), so "chrma"
  // finds "Chroma Prime Set" and "Chromatic Blade". With 4+ letters ONE wrong or extra letter is tolerated
  // too. Results are ranked: exact > starts-with > contains > letters close together / at word starts, and
  // shorter names first. Text that matches nothing (gibberish) finds nothing.
  const WORD_SEP = /[\s\-_'()\/:.,]/;
  function fuzzyOne(q, t) {
    const m = q.length, n = t.length;
    if (!m) return { score: 0, pos: [] };
    let qi = 0;
    for (let j = 0; j < n && qi < m; j++) if (t[j] === q[qi]) qi++;
    if (qi < m) return null; // not even a subsequence — cheap exit before the real scoring
    const NEG = -1e9;
    const best = [], from = [];
    for (let i = 0; i < m; i++) { best.push(new Array(n).fill(NEG)); from.push(new Array(n).fill(-1)); }
    const wsb = (j) => (j === 0 || WORD_SEP.test(t[j - 1]) ? 4 : 0);
    for (let j = 0; j < n; j++) if (t[j] === q[0]) best[0][j] = 1 + wsb(j) - Math.min(3, 0.15 * j);
    for (let i = 1; i < m; i++) {
      for (let j = i; j < n; j++) {
        if (t[j] !== q[i]) continue;
        for (let k = i - 1; k < j; k++) {
          const prev = best[i - 1][k];
          if (prev === NEG) continue;
          const gap = j - k - 1;
          const s = prev + 1 + wsb(j) + (gap === 0 ? 3 : -Math.min(2, 0.25 * gap));
          if (s > best[i][j]) { best[i][j] = s; from[i][j] = k; }
        }
      }
    }
    let bj = -1, bs = NEG;
    for (let j = 0; j < n; j++) if (best[m - 1][j] > bs) { bs = best[m - 1][j]; bj = j; }
    if (bj < 0) return null;
    const pos = new Array(m);
    for (let i = m - 1, j = bj; i >= 0; i--) { pos[i] = j; j = from[i][j]; }
    return { score: bs, pos };
  }
  function fuzzyMatch(query, text) {
    const t = String(text || '').toLowerCase();
    const full = String(query || '').toLowerCase().trim();
    const q = full.replace(/\s+/g, '');
    if (!q) return { score: 0, pos: [] };
    let r = fuzzyOne(q, t);
    if (!r && q.length >= 4) {
      for (let i = 0; i < q.length; i++) {
        const v = fuzzyOne(q.slice(0, i) + q.slice(i + 1), t);
        if (v && (!r || v.score - 8 > r.score)) r = { score: v.score - 8, pos: v.pos };
      }
    }
    if (!r) return null;
    let score = r.score;
    if (t === full) score += 1000; else if (t.startsWith(full)) score += 300; else if (t.includes(full)) score += 120;
    score -= t.length * 0.05;
    return { score, pos: r.pos };
  }
  function fuzzySearch(query, items, getText, limit = 8) {
    const out = [];
    for (const item of items) { const r = fuzzyMatch(query, getText(item)); if (r) out.push({ item, score: r.score, pos: r.pos }); }
    out.sort((a, b) => b.score - a.score || String(getText(a.item)).length - String(getText(b.item)).length);
    return out.slice(0, limit);
  }
  function fuzzyHighlight(text, pos) {
    const set = new Set(pos || []);
    let html = '', open = false;
    String(text).split('').forEach((ch, i) => {
      const hit = set.has(i);
      if (hit && !open) { html += '<b>'; open = true; } else if (!hit && open) { html += '</b>'; open = false; }
      html += esc(ch);
    });
    return open ? `${html}</b>` : html;
  }
  // A suggestion dropdown for a text box: fuzzy matches with the typed letters highlighted, the first match
  // pre-selected. Enter picks the highlighted match, and so does clicking anywhere else (blur) — but not when
  // the whole window just lost focus. Mouse-clicking a suggestion picks it. Used by every item search box.
  function attachAutocomplete({ input, box, getItems, onPick, limit = 8, text = (it) => it.name }) {
    box.classList.add('wfmu-ac');
    let sugg = [], hi = -1;
    const paint = () => Array.from(box.children).forEach((c, i) => c.classList.toggle('active', i === hi));
    const clear = () => { box.innerHTML = ''; sugg = []; hi = -1; };
    function pick(item) { clear(); input.value = ''; onPick(item); }
    function render() {
      const q = input.value.trim();
      if (!q) { clear(); return; }
      sugg = fuzzySearch(q, getItems() || [], text, limit);
      hi = sugg.length ? 0 : -1;
      box.innerHTML = '';
      sugg.forEach((r, idx) => {
        const d = document.createElement('div');
        d.innerHTML = fuzzyHighlight(text(r.item), r.pos);
        d.addEventListener('mousedown', (e) => { e.preventDefault(); pick(r.item); });
        d.addEventListener('mouseenter', () => { hi = idx; paint(); });
        box.appendChild(d);
      });
      paint();
    }
    input.addEventListener('input', render);
    input.addEventListener('focus', () => { if (input.value.trim()) render(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && sugg.length) { e.preventDefault(); hi = Math.min(hi + 1, sugg.length - 1); paint(); box.children[hi]?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'ArrowUp' && sugg.length) { e.preventDefault(); hi = Math.max(hi - 1, 0); paint(); box.children[hi]?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter') { e.preventDefault(); const r = sugg[hi >= 0 ? hi : 0]; if (r) pick(r.item); }
      else if (e.key === 'Escape') clear();
    });
    input.addEventListener('blur', () => setTimeout(() => {
      if (!document.hasFocus()) return;
      const r = sugg[hi >= 0 ? hi : 0];
      if (r && input.value.trim()) pick(r.item); else clear();
    }, 120));
  }

  async function getWidgetCollapsed() {
    const { wfmuWidgetCollapsed } = await storageGet(['wfmuWidgetCollapsed']);
    return wfmuWidgetCollapsed !== false; // default collapsed on first-ever run
  }
  async function setWidgetCollapsed(v) { await storageSet({ wfmuWidgetCollapsed: v }); }

  async function getWidgetPosition() {
    const { wfmuWidgetPos } = await storageGet(['wfmuWidgetPos']);
    return wfmuWidgetPos || { corner: 'bottom-left', offsetX: 20, offsetY: 20, unit: 'px' };
  }
  async function setWidgetPosition(pos) { await storageSet({ wfmuWidgetPos: pos }); }

  async function getTradeFlipSettings() {
    const { wfmuTradeFlipSettings } = await storageGet(['wfmuTradeFlipSettings']);
    const s = { threshold: 10, gridColumns: 4, fetchUsers: false, ...(wfmuTradeFlipSettings || {}) };
    // the default grid went from 5 to 4 columns: a stored 5 that was never chosen by hand is moved once
    if (wfmuTradeFlipSettings && !wfmuTradeFlipSettings.gridColumnsV4) {
      if (wfmuTradeFlipSettings.gridColumns === 5) s.gridColumns = 4;
      s.gridColumnsV4 = true;
      await storageSet({ wfmuTradeFlipSettings: s });
    }
    return s;
  }
  async function setTradeFlipSettings(s) { await storageSet({ wfmuTradeFlipSettings: s }); }
  // Bundle Finder page settings (Settings > General > Bundle Finder): number of deal-card columns, deals per seller (default 50)
  async function getBundleSettings() {
    const { wfmuBundleSettings } = await storageGet(['wfmuBundleSettings']);
    const stored = wfmuBundleSettings || {};
    const s = { columns: 2, maxPerSeller: 50, ...stored };
    s.columns = Math.min(4, Math.max(1, Math.round(Number(s.columns)) || 2));
    s.maxPerSeller = Math.min(200, Math.max(1, Math.round(Number(s.maxPerSeller)) || 50));
    // one-time: the old default was 30, and the Settings page stores the whole object as soon as any value in it is touched, so a stored 30 is
    // the old default rather than a choice; it moves to the new default of 50 (any other number you chose is kept)
    if (!stored.mpsMigrated) {
      if (Number(stored.maxPerSeller) === 30) s.maxPerSeller = 50;
      s.mpsMigrated = true;
      if (wfmuBundleSettings) await storageSet({ wfmuBundleSettings: s });
    }
    return s;
  }
  async function setBundleSettings(s) { await storageSet({ wfmuBundleSettings: s }); }

  async function getTradeFlipLists() {
    const { wfmuTradeFlipLists, wfmuTradeFlipList } = await storageGet(['wfmuTradeFlipLists', 'wfmuTradeFlipList']);
    if (wfmuTradeFlipLists) return wfmuTradeFlipLists;
    const defaultItems = wfmuTradeFlipList || global.WFMU_PRIME_LIST.DEFAULT_PRIME_WARFRAME_SETS.slice();
    const lists = [{ id: 'default', name: 'Default (Prime Warframes)', items: defaultItems, removable: false, selected: true }];
    await storageSet({ wfmuTradeFlipLists: lists });
    return lists;
  }
  async function setTradeFlipLists(lists) { await storageSet({ wfmuTradeFlipLists: lists }); }

  // ---- context-aware API fetch ----------------------------------------------
  const IS_PAGE_CONTEXT = typeof location !== 'undefined' && location.hostname === 'warframe.market';

  async function directFetch(url, options) {
    const res = await fetch(url, options);
    let json = null;
    try { json = await res.json(); } catch { /* non-JSON or empty body */ }
    return { ok: res.ok, status: res.status, json };
  }
  function proxyFetch(url, options) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: 'PROXY_FETCH', url, fetchOptions: options }, (result) => {
        if (chrome.runtime.lastError) { reject(new Error(chrome.runtime.lastError.message)); return; }
        if (!result) { reject(new Error('no_response')); return; }
        if (result.ok === false && result.error) { reject(new Error(result.error)); return; }
        resolve(result);
      });
    });
  }
  let directFetchKnownBroken = false;
  async function apiFetch(url, options) {
    if (IS_PAGE_CONTEXT) return directFetch(url, options);
    if (directFetchKnownBroken) {
      return proxyFetch(url, options).catch((proxyErr) => ({ ok: false, error: `proxy: ${proxyErr.message}` }));
    }
    try {
      return await directFetch(url, options);
    } catch (directErr) {
      directFetchKnownBroken = true;
      try { return await proxyFetch(url, options); }
      catch (proxyErr) { return { ok: false, error: `direct: ${directErr.message} · proxy: ${proxyErr.message}` }; }
    }
  }
  function apiFetchErrorMessage(result) {
    if (result?.error === 'no_warframe_tab') return 'Open a warframe.market tab first — this page needs one to talk to the API.';
    return result?.error || `HTTP ${result?.status ?? '?'}`;
  }
  async function fetchStats(slug) {
    const result = await apiFetch(`${V1_BASE}/items/${slug}/statistics`, { headers: { Language: 'en', Platform: 'pc' } });
    if (!result.ok) throw new Error(apiFetchErrorMessage(result));
    return result.json?.payload?.statistics_closed || {};
  }
  async function fetchItemV2(slug) {
    try {
      const result = await apiFetch(`${V2_BASE}/item/${slug}`, { headers: { Language: 'en', Platform: 'pc' } });
      if (!result.ok) return null;
      return result.json?.data || null;
    } catch { return null; }
  }
  async function fetchPartInfo(id) {
    try {
      const result = await apiFetch(`${V2_BASE}/itemId/${id}`, { headers: { Language: 'en', Platform: 'pc' } });
      if (!result.ok) return null;
      return result.json?.data || null;
    } catch { return null; }
  }
  async function fetchItemParts(slug) {
    const setData = await fetchItemV2(slug);
    const allIds = (setData?.setParts || []).filter((id) => id !== setData.id);
    if (!allIds.length) return [];
    const counts = {};
    allIds.forEach((id) => { counts[id] = (counts[id] || 0) + 1; });
    const parts = await Promise.all(Object.keys(counts).map(async (id) => {
      const p = await fetchPartInfo(id);
      return p ? { ...p, qty: counts[id] } : null;
    }));
    return parts.filter((p) => p && !p.setRoot);
  }
  async function fetchLatestAvgPrice(slug) {
    try {
      const closed = await fetchStats(slug);
      const days = closed['90days'] || [];
      const last = days[days.length - 1];
      return last ? Math.round(last.avg_price ?? last.wa_price ?? 0) : null;
    } catch { return null; }
  }

  // ---- warframe.market item list (id + slug + name), cached ----------------------
  // One cached copy of GET /v2/items serves: the item search boxes (slug+name),
  // the Auto Updater's id -> name lookup, and the Prime catalog/vault sync.
  async function fetchWfmItemList(force) {
    // wfmuItemIndexVer 2 = the list also carries maxRank (the Bundle Finder's rank boxes need it); an older cached copy is refetched once
    const { wfmuItemIndex, wfmuItemIndexTs, wfmuItemIndexVer } = await storageGet(['wfmuItemIndex', 'wfmuItemIndexTs', 'wfmuItemIndexVer']);
    if (!force && wfmuItemIndexVer === 2 && Array.isArray(wfmuItemIndex) && wfmuItemIndex[0]?.id && wfmuItemIndexTs && Date.now() - wfmuItemIndexTs < DAY_MS) return wfmuItemIndex;
    const result = await apiFetch(`${V2_BASE}/items`, { headers: { Language: 'en' } });
    if (!result.ok) throw new Error(apiFetchErrorMessage(result));
    const rawList = firstDefined(result.json?.data, result.json?.payload?.items, result.json?.items, []);
    const list = rawList.map((it) => {
      const slug = firstDefined(it.slug, it.url_name, it.urlName);
      const name = firstDefined(it.i18n?.en?.name, it.en?.item_name, it.item_name, it.itemName, it.name, slug);
      if (!slug || !name) return null;
      const out = { id: it.id ? String(it.id) : null, slug: String(slug), name: String(name) };
      if (Array.isArray(it.tags)) out.tags = it.tags;
      if (typeof it.ducats === 'number') out.ducats = it.ducats;
      if (typeof it.vaulted === 'boolean') out.vaulted = it.vaulted;
      const mr = firstDefined(it.reqMasteryRank, it.req_mastery_rank);
      if (typeof mr === 'number') out.reqMasteryRank = mr;
      if (typeof it.maxRank === 'number') out.maxRank = it.maxRank;
      return out;
    }).filter(Boolean);
    await storageSet({ wfmuItemIndex: list, wfmuItemIndexTs: Date.now(), wfmuItemIndexVer: 2 });
    return list;
  }
  async function fetchAllItems() { return fetchWfmItemList(false); }

  // ---- Data Sync (Prime catalog + vault status) --------------------------------
  // FIXED: the previous version only built catalog entries from items named
  // "... Prime Set" in warframestat.us's data, but that dataset describes
  // in-game items ("Nova Prime"), it has NO market "Set" entries — so the
  // catalog and the vault map both came out empty, and the sync "finished"
  // in ~2 seconds having stored nothing. Now the list of sets comes from
  // warframe.market itself (always non-empty, and the slugs are guaranteed
  // valid for Trade Flip), and warframestat.us only ENRICHES each set with
  // mastery requirement, ducat total, vault flag and vault date (matched by
  // the set's base name, e.g. "Nova Prime").
  const WFSTAT_BASE = 'https://api.warframestat.us';
  const WFSTAT_ITEMS_FIELDS = 'name,category,type,vaulted,estimatedVaultDate,masteryReq,components';

  async function getDataSyncSettings() {
    const { wfmuDataSyncSettings } = await storageGet(['wfmuDataSyncSettings']);
    return { schedule: 'daily', lastSyncAt: null, lastSyncOk: null, lastError: null, lastNote: null, ...(wfmuDataSyncSettings || {}) };
  }
  async function setDataSyncSettings(s) { await storageSet({ wfmuDataSyncSettings: s }); }

  async function fetchWithProgress(url, onProgress) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    const total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !total) { onProgress?.(0.5); return res.json(); }
    const reader = res.body.getReader();
    let received = 0;
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      onProgress?.(Math.min(0.95, received / total));
    }
    return JSON.parse(await new Blob(chunks).text());
  }

  function slugifyItemName(name) { return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }

  // GET a warframestat.us worldstate endpoint (e.g. 'vaultTrader'). The API now and then answers 404 {"message":"Data key 'vaultTrader' not found"}
  // for a while when ITS OWN copy of the game's worldstate has no entry for it (the same URL answers 200 again later, and another platform's copy
  // usually still has it). So a failure is retried once after a short pause, and the other platforms are tried as well (Varzia and Baro are the
  // same on every platform). The error keeps the API's own message, so the Data Sync note says what really happened.
  async function wfstatGet(key) {
    let lastErr = null;
    for (let round = 0; round < 2; round++) {
      for (const platform of ['pc', 'ps4', 'xb1', 'swi']) {
        try {
          const res = await fetch(`${WFSTAT_BASE}/${platform}/${key}?language=en${round ? `&_=${Date.now()}` : ''}`);
          if (res.ok) return await res.json();
          let detail = '';
          try { const body = await res.json(); detail = body && body.message ? ` - ${body.message}` : ''; } catch { /* no JSON body */ }
          lastErr = new Error(`HTTP ${res.status} from warframestat.us${detail}`);
        } catch (e) { lastErr = e; }
      }
      if (!round) await sleep(1500);
    }
    throw lastErr;
  }
  // ---- Prime Resurgence (Varzia's rotating Prime vault) ------------------------------------------
  // NOW: warframestat.us serves it under /pc/vaultTrader (Varzia is the "vault trader"): activation / expiry of the
  // current rotation plus its inventory by in-game name. Items under /Skins/ and /Packages/ (cosmetics, bundles) are
  // ignored; the rest is matched to warframe.market sets by NAME ("Protea Prime" -> protea_prime_set, and "Prime Velox
  // Pistol" -> velox_prime_set by dropping the trailing weapon-type word).
  // PAST: the Warframe wiki's Prime Resurgence page, read through the wiki's own API as WIKITEXT (stable, unlike the
  // rendered page whose table is built by scripts). Each table row is one pack with the list of every start and end
  // date it was offered; the pack's item rows give the sets. Per set only the latest start/end is kept.
  // Both are fetched together with the rest of the Data Sync and cached in wfmuResurgence.
  const RSG_WIKI_URL = 'https://wiki.warframe.com/api.php?action=parse&page=Prime_Resurgence&prop=wikitext&format=json&origin=*';
  const rsgTokens = (name) => String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && w !== 'prime' && w !== 'set');
  function buildSetNameIndex(sets) {
    const index = new Map();
    sets.forEach((s) => { const k = rsgTokens(String(s.name).replace(/\s+Set$/i, '')).join(''); if (k && !index.has(k)) index.set(k, s.slug); });
    return index;
  }
  function parseVaultTrader(json, index) {
    if (!json || !Array.isArray(json.inventory)) throw new Error('unexpected vaultTrader response');
    const act = Date.parse(json.activation), exp = Date.parse(json.expiry);
    const active = {};
    for (const it of json.inventory) {
      if (!it || typeof it.item !== 'string') continue;
      if (/\/Skins\/|\/Packages\//i.test(String(it.uniqueName || ''))) continue;
      const toks = rsgTokens(it.item);
      const slug = index.get(toks.join('')) || (toks.length > 1 ? index.get(toks.slice(0, -1).join('')) : null);
      if (slug) active[slug] = 1;
    }
    return { activation: isFinite(act) ? act : null, expiry: isFinite(exp) ? exp : null, active };
  }
  function parseResurgenceWiki(wt, index) {
    const a = wt.indexOf('primeresurgenceoffer');
    if (a < 0) throw new Error('the wiki page no longer has the rotation table (section marker missing)');
    const b = wt.indexOf('{{CustomCollapsible/End', a);
    const sec = wt.slice(a, b > 0 ? b : undefined);
    const marks = [...sec.matchAll(/data-sort-value="[^"]*"/g)].map((m) => m.index);
    if (!marks.length) throw new Error('the wiki rotation table has no pack rows');
    const statusAt = (s) => Math.max(s.lastIndexOf('\u2612'), s.lastIndexOf('\u2611')); // the Current Status cell closes a row
    const rows = [];
    for (let k = 0; k < marks.length; k++) {
      const before = sec.slice(k ? marks[k - 1] : 0, marks[k]);
      const cut = statusAt(before);
      const dateText = k === 0 ? before : (cut >= 0 ? before.slice(cut) : before);
      const after = sec.slice(marks[k], k + 1 < marks.length ? marks[k + 1] : sec.length);
      const cut2 = statusAt(after);
      rows.push({ dates: dateText.match(/\d{4}-\d{2}-\d{2}/g) || [], packText: cut2 >= 0 ? after.slice(0, cut2) : after });
    }
    const last = {};
    const re = /data-rowid="([^"]+)"\s*\n\|\s*(\{\{[^}]*\}\}|\[\[[^\]]*\]\])\s*\n\|\s*([^\n]*)/g;
    rows.forEach((r) => {
      if (!r.dates.length || r.dates.length % 2) return; // start and end lists must pair up, otherwise skip the row rather than guess
      const half = r.dates.length / 2;
      const maxOf = (arr) => arr.reduce((x, y) => (y > x ? y : x));
      const maxStart = maxOf(r.dates.slice(0, half)), maxEnd = maxOf(r.dates.slice(half));
      let m; re.lastIndex = 0;
      while ((m = re.exec(r.packText))) {
        const type = m[3].trim();
        if (!/^(warframe|weapon|sentinel|companion|archwing|archgun|equipment)/i.test(type)) continue; // skips accessories + relics
        const name = m[2].replace(/^\{\{\w+\||\}\}$|^\[\[|\]\]$/g, '').split('|').pop();
        if (!/ Prime$/i.test(name)) continue;
        const slug = index.get(rsgTokens(name).join(''));
        if (!slug) continue;
        const cur = last[slug];
        if (!cur) last[slug] = { s: maxStart, e: maxEnd };
        else { if (maxEnd > cur.e) cur.e = maxEnd; if (maxStart > cur.s) cur.s = maxStart; }
      }
    });
    if (!Object.keys(last).length) throw new Error('no sets could be read from the wiki rotation table');
    return last;
  }
  // ---- Baro Ki'Teer (the Void Trader) ---------------------------------------------------------------------
  // warframestat.us GET /pc/voidTrader -> { activation, expiry, location, character, inventory:[{item,ducats,credits}] }.
  // There is NO `active` flag in the response (checked live): active = now between activation and expiry. While he is
  // away the inventory is empty and `location` is where he arrives next. The inventory field names are read
  // defensively because the response could only be inspected while he was away (item / name, ducats, credits).
  // Cached 30 min in wfmuBaro; a cached copy is also dropped as soon as his arrival or departure time has passed.
  function parseBaro(json) {
    const j = Array.isArray(json) ? json[0] : json;
    if (!j || !j.activation || !j.expiry) throw new Error('unexpected voidTrader response');
    const activation = Date.parse(j.activation), expiry = Date.parse(j.expiry);
    if (!isFinite(activation) || !isFinite(expiry)) throw new Error('voidTrader dates unreadable');
    const inventory = (Array.isArray(j.inventory) ? j.inventory : [])
      .map((it) => ({ name: String((it && (it.item || it.name)) || ''), ducats: Number(it && it.ducats), credits: Number(it && it.credits) }))
      .filter((it) => it.name);
    return { activation, expiry, location: String(j.location || ''), inventory };
  }
  async function fetchBaro() {
    const now = Date.now();
    const fresh = (c) => c && c.data && now - c.at < 30 * 60 * 1000 && !(c.data.activation > c.at && now >= c.data.activation) && !(c.data.expiry > c.at && now >= c.data.expiry);
    if (fresh(_baroCache)) return _baroCache.data;
    const { wfmuBaro } = await storageGet(['wfmuBaro']);
    if (fresh(wfmuBaro)) { _baroCache = wfmuBaro; return wfmuBaro.data; }
    try {
      _baroCache = { at: now, data: parseBaro(await wfstatGet('voidTrader')) };
      await storageSet({ wfmuBaro: _baroCache });
      return _baroCache.data;
    } catch (e) {
      console.warn('[WFMU] Baro Ki\'Teer data unavailable:', e.message);
      return (wfmuBaro && wfmuBaro.data) || null; // an out-of-date copy is shown rather than nothing
    }
  }
  let _baroCache = null;
  const baroKey = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '').replace(/blueprint$/, '');
  const inText = (ms) => {
    const days = Math.floor(ms / DAY_MS), hours = Math.floor(ms / 3600000);
    return days >= 60 ? `${Math.round(days / 30.44)} months` : days >= 2 ? `${days} days` : hours >= 1 ? `${hours} hour${hours === 1 ? '' : 's'}` : `${Math.max(1, Math.floor(ms / 60000))} minutes`;
  };
  const localStamp = (t) => { const d = new Date(t); return `${ddmmyyyy(t)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  // State + hover lines for the header icon. state: idle (away) | active (here) | stock (here AND sells this item).
  // Each line is { kind: 'plain' | 'active' | 'expiry' | 'arrival', text } so the panel can colour them from the theme.
  function baroInfo(data, itemName) {
    if (!data) return null;
    const now = Date.now();
    const where = data.location || 'an unknown relay';
    if (now >= data.activation && now < data.expiry) {
      const lines = [
        { kind: 'active', text: `Baro Ki'Teer is here right now at ${where}.` },
        { kind: 'expiry', text: `He leaves in ${inText(data.expiry - now)} (${localStamp(data.expiry)}).` },
      ];
      const key = baroKey(itemName);
      const hit = key ? data.inventory.find((it) => baroKey(it.name) === key) : null;
      if (hit) {
        const cr = isFinite(hit.credits) ? `${hit.credits.toLocaleString('en-US')} credits` : 'an unknown number of credits';
        const du = isFinite(hit.ducats) ? `${hit.ducats} ducats` : 'an unknown number of ducats';
        lines.push({ kind: 'active', text: `This item is currently available in Baro Ki'Teer's inventory for ${du} and ${cr}.` });
      }
      return { state: hit ? 'stock' : 'active', lines };
    }
    if (now < data.activation) {
      return { state: 'idle', lines: [
        { kind: 'plain', text: 'Baro Ki\'Teer is away.' },
        { kind: 'arrival', text: `He arrives in ${inText(data.activation - now)} (${localStamp(data.activation)}) at ${where}.` },
      ] };
    }
    return { state: 'idle', lines: [{ kind: 'plain', text: 'Baro Ki\'Teer is away (next arrival not known yet).' }] };
  }
  const baroIconUrl = () => { try { return chrome.runtime.getURL('icons/baro-v2.png'); } catch { return 'icons/baro-v2.png'; } };

  let _rsgCache = null;
  async function refreshResurgence({ sets, api = true, wiki = true } = {}) {
    const prev = (await storageGet(['wfmuResurgence'])).wfmuResurgence || {};
    const out = { ...prev, tryAt: Date.now(), errors: {} };
    if (!sets) sets = (await fetchWfmItemList(false)).filter((it) => it.slug.endsWith('_set') && /prime/.test(it.slug));
    const index = buildSetNameIndex(sets);
    if (api) {
      try {
        Object.assign(out, parseVaultTrader(await wfstatGet('vaultTrader'), index), { apiAt: Date.now(), fromWiki: false });
      } catch (e) { out.errors.api = e.message; }
    }
    if (wiki) {
      try {
        const res = await fetch(RSG_WIKI_URL);
        if (!res.ok) throw new Error(`HTTP ${res.status} from wiki.warframe.com`);
        const wt = (await res.json())?.parse?.wikitext?.['*'];
        if (!wt) throw new Error('unexpected wiki API response');
        out.last = parseResurgenceWiki(wt, index);
        out.wikiAt = Date.now();
      } catch (e) { out.errors.wiki = e.message; }
    }
    // warframestat.us gave nothing (see wfstatGet): the wiki table already lists the current rotation (a start and an end date), so the sets
    // whose latest window covers right now are the active ones. Rotations change at 18:00 UTC.
    if (out.errors.api && out.last) {
      const t = Date.now();
      const active = {};
      let act = 0, exp = 0;
      Object.keys(out.last).forEach((slug) => {
        const l = out.last[slug];
        const s = Date.parse(`${l.s}T18:00:00Z`), e = Date.parse(`${l.e}T18:00:00Z`);
        if (isFinite(s) && isFinite(e) && s <= t && t < e) { active[slug] = 1; act = Math.max(act, s); exp = exp ? Math.min(exp, e) : e; }
      });
      if (Object.keys(active).length) { out.active = active; out.activation = act; out.expiry = exp; out.fromWiki = true; }
    }
    await storageSet({ wfmuResurgence: out });
    _rsgCache = out;
    return out;
  }
  async function fetchResurgence() {
    if (_rsgCache) return _rsgCache;
    const { wfmuResurgence } = await storageGet(['wfmuResurgence']);
    let data = wfmuResurgence || null;
    const now = Date.now();
    const missing = !data || !data.apiAt || !data.last;
    const expired = !!data && !!data.expiry && now > data.expiry;
    const lastTry = (data && data.tryAt) || 0;
    // normally the daily Data Sync keeps this fresh; this only catches a never-synced install or a rotation that has
    // just ended (retried at most every 6 h / 1 h so a failing network is not hammered on every page load)
    if ((missing && now - lastTry > 6 * 3600 * 1000) || (expired && now - lastTry > 3600 * 1000)) {
      try { data = await refreshResurgence({ api: true, wiki: missing }); } catch { /* keep whatever is cached */ }
    }
    _rsgCache = data || {};
    return _rsgCache;
  }
  const ago = (ms) => {
    const days = Math.max(0, Math.round(ms / DAY_MS));
    const months = Math.round(days / 30.44);
    return days < 30 ? `${days} day${days === 1 ? '' : 's'} ago` : months < 24 ? `${months} month${months === 1 ? '' : 's'} ago` : `${Math.round(months / 12)} years ago`;
  };
  const ddmmyyyy = (t) => { const d = new Date(t); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };
  // Info for the vault badge's hover card: active now (+ when it ends) or when it was last in the Resurgence.
  function rsgInfo(setSlug, r) {
    if (!r || !setSlug) return null;
    const now = Date.now();
    if (r.expiry && now < r.expiry && r.active && r.active[setSlug]) {
      const left = r.expiry - now, days = Math.floor(left / DAY_MS), hours = Math.floor(left / 3600000);
      const rest = days >= 60 ? `${Math.round(days / 30.44)} months` : days >= 2 ? `${days} days` : hours >= 1 ? `${hours} hour${hours === 1 ? '' : 's'}` : `${Math.max(1, Math.floor(left / 60000))} minutes`;
      return { active: true, lines: ['Currently available in Prime Resurgence (Varzia, Maroo\'s Bazaar).', `Current Prime Resurgence ends in ${rest} (${ddmmyyyy(r.expiry)}).`] };
    }
    const l = r.last && r.last[setSlug];
    const t = l && l.e ? Date.parse(`${l.e}T18:00:00Z`) : NaN; // rotations change at 18:00 UTC
    if (isFinite(t)) return { active: false, lines: [`Last seen in Prime Resurgence \u2014 ${ago(now - t)}`] };
    return null;
  }

  async function runDataSync(onProgress) {
    const report = (f, label) => { try { onProgress?.(f, label); } catch { /* UI gone */ } };
    const fail = async (err) => {
      const s = await getDataSyncSettings();
      await setDataSyncSettings({ ...s, lastSyncAt: Date.now(), lastSyncOk: false, lastError: err.message });
    };

    report(0.03, 'Fetching the warframe.market item list…');
    let wfm;
    try { wfm = await fetchWfmItemList(true); } catch (err) { await fail(err); throw err; }
    const sets = wfm.filter((it) => it.slug.endsWith('_set') && /prime/.test(it.slug));
    if (!sets.length) {
      const err = new Error('warframe.market returned no Prime sets — nothing to build a catalog from.');
      await fail(err); throw err;
    }

    report(0.12, 'Downloading Prime item data (warframestat.us)…');
    let enrichByName = null, enrichError = null;
    try {
      const all = await fetchWithProgress(`${WFSTAT_BASE}/items?only=${WFSTAT_ITEMS_FIELDS}`, (frac) => report(0.12 + frac * 0.68, 'Downloading Prime item data (warframestat.us)…'));
      if (!Array.isArray(all)) throw new Error('unexpected response shape');
      report(0.82, 'Matching items…');
      enrichByName = new Map();
      for (const it of all) {
        if (!it || typeof it.name !== 'string' || !/ Prime$/i.test(it.name)) continue;
        const key = it.name.toLowerCase();
        const prev = enrichByName.get(key);
        if (!prev || (!prev.components && it.components)) enrichByName.set(key, it);
      }
    } catch (err) { enrichError = err.message; }

    report(0.9, 'Building catalog…');
    const catalog = [];
    const vaultData = {};
    let enriched = 0;
    for (const s of sets) {
      const base = s.name.replace(/\s+Set$/i, '');
      const e = enrichByName?.get(base.toLowerCase());
      let mr = firstDefined(e?.masteryReq, s.reqMasteryRank, null);
      let ducats = null;
      if (e?.components) {
        const sum = e.components.reduce((t, c) => t + ((c.ducats || 0) * (c.itemCount || 1)), 0);
        if (sum > 0) ducats = sum;
      }
      if (ducats == null) {
        const prefix = s.slug.replace(/_set$/, '_');
        const partSum = wfm.filter((p) => p.slug !== s.slug && p.slug.startsWith(prefix) && typeof p.ducats === 'number').reduce((t, p) => t + p.ducats, 0);
        if (partSum > 0) ducats = partSum;
      }
      const vaulted = typeof e?.vaulted === 'boolean' ? e.vaulted : (typeof s.vaulted === 'boolean' ? s.vaulted : undefined);
      if (e) enriched++;
      catalog.push({ slug: s.slug, name: s.name, reqMasteryRank: mr, ducats });
      if (vaulted !== undefined) vaultData[s.slug] = { vaulted, estimatedVaultDate: e?.estimatedVaultDate || null };
    }

    report(0.94, 'Fetching Prime Resurgence data (warframestat.us + wiki)…');
    let rsgNote = '';
    try {
      const rsg = await refreshResurgence({ sets });
      const errs = Object.entries(rsg.errors || {}).map(([k, v]) => `${k}: ${v}`);
      const wikiCovered = !!(rsg.fromWiki && rsg.errors && rsg.errors.api && !rsg.errors.wiki);
      rsgNote = wikiCovered
        ? ` · Prime Resurgence: ${Object.keys(rsg.active || {}).length} set(s) active now (taken from the wiki table, because warframestat.us answered: ${rsg.errors.api}), history for ${Object.keys(rsg.last || {}).length} sets`
        : errs.length
        ? ` · Prime Resurgence partly unavailable (${errs.join('; ')})`
        : ` · Prime Resurgence: ${Object.keys(rsg.active || {}).length} set(s) active now, history for ${Object.keys(rsg.last || {}).length} sets`;
    } catch (err) { rsgNote = ` · Prime Resurgence unavailable (${err.message})`; }

    report(0.97, 'Saving locally…');
    const now = Date.now();
    await storageSet({ wfmuPrimeCatalog: catalog, wfmuPrimeCatalogTs: now, wfmuVaultData: vaultData, wfmuVaultDataTs: now });
    const note = enrichError
      ? `${catalog.length} Prime sets saved, but extra data (mastery/ducats/vault) was unavailable: ${enrichError}${rsgNote}`
      : `${catalog.length} Prime sets saved · ${enriched} matched with mastery/ducat/vault data · ${Object.keys(vaultData).length} with vault status${rsgNote}`;
    await setDataSyncSettings({ ...(await getDataSyncSettings()), lastSyncAt: now, lastSyncOk: true, lastError: null, lastNote: note });
    _vaultCache = vaultData;
    report(1, 'Done.');
    return { catalog, vaultData, note };
  }

  async function getPrimeCatalog(onProgress) {
    const { wfmuPrimeCatalog, wfmuPrimeCatalogTs } = await storageGet(['wfmuPrimeCatalog', 'wfmuPrimeCatalogTs']);
    if (Array.isArray(wfmuPrimeCatalog) && wfmuPrimeCatalog.length && wfmuPrimeCatalogTs) return wfmuPrimeCatalog;
    const { catalog } = await runDataSync(onProgress);
    return catalog;
  }
  function filterPrimeCatalog(catalog, mrComparator, mrValue, ducatComparator, ducatValue) {
    const cmp = (actual, comparator, target) => {
      if (target == null || target === '') return true; // no filter on this axis
      if (actual == null) return false;                  // filter set, but this item has no value to compare
      switch (comparator) {
        case '<': return actual < target;
        case '<=': return actual <= target;
        case '=': return actual === target;
        case '>=': return actual >= target;
        case '>': return actual > target;
        default: return true;
      }
    };
    return catalog.filter((it) =>
      cmp(it.reqMasteryRank, mrComparator, mrValue === '' ? null : Number(mrValue)) &&
      cmp(it.ducats, ducatComparator, ducatValue === '' ? null : Number(ducatValue))
    );
  }

  let ordersDebugLogged = false;
  async function fetchOrders(slug, opts = {}) {
    // opts.platform: pc (default) | ps4 | xbox | switch.  opts.crossplay: also ask for the orders of players on OTHER platforms
    // who have crossplay on (verified live: Platform pc + Crossplay true adds ps4 / xbox / mobile players; Switch has no
    // crossplay, so a Switch player is never included, and Switch itself is never asked with crossplay).
    const platform = opts.platform || 'pc';
    const crossplay = !!opts.crossplay && platform !== 'switch';
    const headers = { Language: 'en', Platform: platform };
    if (crossplay) headers.Crossplay = 'true';
    const result = await apiFetch(`${V2_BASE}/orders/item/${slug}`, { headers });
    if (!result.ok) throw new Error(apiFetchErrorMessage(result));
    const raw = firstDefined(result.json?.data, result.json?.payload?.orders, result.json?.orders, []);
    if (!ordersDebugLogged && raw.length) {
      console.log('[WFM Utility] Sample raw v2 order (for field-name verification):', raw[0]);
      ordersDebugLogged = true;
    }
    const mapped = raw.map((o) => {
      const u = o.user || {};
      return {
        type: firstDefined(o.type, o.order_type, o.orderType),
        platinum: firstDefined(o.platinum, o.price),
        visible: firstDefined(o.visible, true),
        rank: firstDefined(o.rank, null),
        // which VARIANT of the item the order is for (confirmed live: perTrade = items per trade, subtype = size / relic
        // refinement / blueprint-crafted / ..., cyanStars + amberStars on Ayatan sculptures). platinum is the price of ONE trade.
        perTrade: firstDefined(o.perTrade, o.per_trade, 1),
        quantity: firstDefined(o.quantity, null),
        subtype: firstDefined(o.subtype, null),
        cyanStars: firstDefined(o.cyanStars, null),
        amberStars: firstDefined(o.amberStars, null),
        userName: firstDefined(u.ingameName, u.ingame_name, u.username, u.name, 'unknown'),
        userId: firstDefined(u.id, u.slug, u.ingameName, u.ingame_name, 'unknown'),
        platform: firstDefined(u.platform, platform),
        status: firstDefined(u.status, 'offline'),
        reputation: firstDefined(u.reputation, null),
        lastSeen: firstDefined(u.lastSeen, u.last_seen, u.lastSeenAt, u.last_seen_at, null),
      };
    });
    // a Nintendo Switch player can never be reached from another platform
    return crossplay ? mapped.filter((o) => o.platform !== 'switch') : mapped;
  }
  // Settings > General > Misc: where cross-platform orders are included (each place has its own tick box, all on by default)
  const CROSSPLAY_DEFAULT = { bundle: true, tradeflip: true, toporder: true, panel: true };
  async function getCrossplay() {
    const { wfmuCrossplay } = await storageGet(['wfmuCrossplay']);
    return { ...CROSSPLAY_DEFAULT, ...(wfmuCrossplay || {}) };
  }
  async function setCrossplay(v) { await storageSet({ wfmuCrossplay: v }); }

  // ---- Auto Updater: confirmed v2 endpoints ------------------------------------
  let myOrdersDebugLogged = false;
  async function fetchMyOrders() {
    const res = await fetch(`${V2_BASE}/orders/my`, {
      headers: { accept: 'application/json', language: 'en', platform: 'pc', crossplay: 'true' },
      credentials: 'include',
    });
    if (!res.ok) throw new Error(`Couldn't list your orders (HTTP ${res.status}) — make sure you're logged in on this tab.`);
    const json = await res.json().catch(() => null);
    const raw = firstDefined(json?.data, json?.payload?.orders, []);
    if (!myOrdersDebugLogged && raw.length) { console.log('[WFM Utility] Sample raw /orders/my record (for item-name field verification):', raw[0]); myOrdersDebugLogged = true; }
    return raw.map((o) => ({
      id: firstDefined(o.id, o.orderId, o.order_id),
      type: firstDefined(o.type, o.order_type),
      visible: firstDefined(o.visible, true),
      platinum: firstDefined(o.platinum, o.price),
      quantity: firstDefined(o.quantity, 1),
      subtype: firstDefined(o.subtype, undefined),
      rank: firstDefined(o.rank, o.mod_rank, undefined),
      itemId: (() => { const v = firstDefined(o.itemId, o.item_id, o.item?.id, null); return v ? String(v) : null; })(),
      itemName: firstDefined(o.item?.i18n?.en?.name, o.item?.en?.item_name, o.item?.name, null),
      slug: firstDefined(o.item?.slug, o.item?.url_name, null),
      raw: o,
    })).filter((o) => o.id);
  }
  // Fills in real item names (the order record itself only carries an item
  // id). Uses the cached warframe.market item list; falls back to a forced
  // refresh, then to /v2/itemId/{id} for any id still unknown.
  async function resolveOrderNames(orders) {
    const needs = () => orders.filter((o) => !o.itemName);
    if (!needs().length) return orders;
    const apply = (list) => {
      const byId = new Map(list.filter((it) => it.id).map((it) => [it.id, it]));
      orders.forEach((o) => { const hit = o.itemId && byId.get(o.itemId); if (hit) { o.itemName = hit.name; o.slug = o.slug || hit.slug; } });
    };
    try { apply(await fetchWfmItemList(false)); } catch { /* try the fallbacks below */ }
    if (needs().length) { try { apply(await fetchWfmItemList(true)); } catch { /* ignore */ } }
    if (needs().length) {
      const ids = [...new Set(needs().map((o) => o.itemId).filter(Boolean))].slice(0, 25);
      for (const id of ids) {
        const info = await fetchPartInfo(id);
        const name = info?.i18n?.en?.name;
        if (name) orders.forEach((o) => { if (o.itemId === id) { o.itemName = name; o.slug = o.slug || info.slug; } });
        await sleep(REQUEST_DELAY_MS);
      }
    }
    return orders;
  }
  async function relistOrder(order) {
    const body = { visible: order.visible, platinum: order.platinum, quantity: order.quantity };
    if (order.subtype !== undefined) body.subtype = order.subtype;
    if (order.rank !== undefined) body.rank = order.rank;
    const res = await fetch(`${V2_BASE}/order/${order.id}`, {
      method: 'PATCH',
      headers: { accept: 'application/json', language: 'en', platform: 'pc', crossplay: 'true', 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json())?.error?.[0]?.message || ''; } catch { /* non-JSON error body */ }
      throw new Error(`HTTP ${res.status}${detail ? ` — ${detail}` : ''}`);
    }
    return true;
  }
  // ---- who is logged in (for the profile page refresh after an update) --------------------
  // GET /v2/me answers for the logged-in account (same cookie session as /orders/my). The field names are read defensively
  // (ingameName / slug) and the last good answer is cached, so a failed request can still find the profile page.
  let myUsernameDebugLogged = false;
  async function fetchMyUsername() {
    try {
      const res = await fetch(`${V2_BASE}/me`, {
        headers: { accept: 'application/json', language: 'en', platform: 'pc', crossplay: 'true' },
        credentials: 'include',
      });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        const d = firstDefined(json?.data, json?.payload?.user, json?.payload?.profile, json?.profile, json?.user, json, null);
        const name = firstDefined(d?.ingameName, d?.ingame_name, d?.username, null);
        const slug = firstDefined(d?.slug, null);
        if (name || slug) {
          const me = { name: name ? String(name) : null, slug: slug ? String(slug) : null, at: Date.now() };
          await storageSet({ wfmuMyUsername: me });
          return me;
        }
        if (!myUsernameDebugLogged) { console.log('[WFM Utility] /v2/me answered without a recognisable user name:', json); myUsernameDebugLogged = true; }
      }
    } catch { /* offline or blocked: fall back to the cached name below */ }
    const { wfmuMyUsername } = await storageGet(['wfmuMyUsername']);
    return wfmuMyUsername && (wfmuMyUsername.name || wfmuMyUsername.slug) ? wfmuMyUsername : null;
  }
  // The user name in a PROFILE page address (https://warframe.market/profile/NAME, optionally behind a language prefix) or null
  // for any other address; sub-pages of the profile are not matched. Lower-cased: the comparison is case-insensitive.
  function profileNameFromUrl(url) {
    try {
      const u = new URL(url);
      if (u.hostname !== 'warframe.market') return null;
      const m = u.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2,5})?\/)?profile\/([^/]+)\/?$/i);
      return m ? decodeURIComponent(m[1]).toLowerCase() : null;
    } catch { return null; }
  }
  function orderMatchesScope(order, scope) {
    if (scope === 'both' || !scope) return true;
    return order.type === scope;
  }

  // Behaviour options of the Auto Updater (Settings > Updater Widget > Body). onlyVisible is the same tick as the one under the Update button.
  const UPDATER_BEHAVIOR_DEFAULTS = { onlyVisible: true, refreshProfile: true, refreshBeforeScheduled: true, refreshCountdown: 3, warnSeconds: 10 };
  // state colours of the Updater: idle / running / done / failed / "nothing to update" warning
  const UPDATER_STATUS_COLOR_DEFAULTS = { idle: '#9aa4b2', running: '#5b8cff', ok: '#4ade80', err: '#ff6b6b', warn: '#fb923c', interrupted: '#f4c542' };
  async function getUpdaterSettings() {
    const { wfmuUpdaterSettings } = await storageGet(['wfmuUpdaterSettings']);
    return { rateLimitMs: 340, orderScope: 'both', openHiddenTabForAutoRun: true, ...UPDATER_BEHAVIOR_DEFAULTS, ...(wfmuUpdaterSettings || {}) };
  }
  async function setUpdaterSettings(s) { await storageSet({ wfmuUpdaterSettings: s }); }

  // Schedule: value + unit (sec/min/hour) -> intervalSeconds is the source
  // of truth. Old saves that only had intervalMinutes migrate on read.
  const UNIT_SECONDS = { sec: 1, min: 60, hour: 3600 };
  async function getUpdaterSchedule() {
    const { wfmuUpdaterSchedule } = await storageGet(['wfmuUpdaterSchedule']);
    const s = { enabled: false, intervalValue: 30, intervalUnit: 'min', intervalSeconds: 1800, nextRunAt: null, ...(wfmuUpdaterSchedule || {}) };
    if (wfmuUpdaterSchedule && !wfmuUpdaterSchedule.intervalSeconds && wfmuUpdaterSchedule.intervalMinutes) {
      s.intervalSeconds = Math.round(wfmuUpdaterSchedule.intervalMinutes * 60);
      s.intervalValue = wfmuUpdaterSchedule.intervalMinutes; s.intervalUnit = 'min';
    }
    return s;
  }
  async function setUpdaterSchedule(s) { await storageSet({ wfmuUpdaterSchedule: s }); }
  // A full pass takes (orders × delay between requests); the interval must be
  // at least that plus a 6s margin, and never under the 1-minute alarm floor.
  function minScheduleSeconds(totalOrders, rateLimitMs) {
    const needed = Math.ceil(((totalOrders || 0) * (rateLimitMs || 340)) / 1000) + 6;
    return Math.max(60, needed);
  }
  function formatInterval(seconds) {
    if (seconds % 3600 === 0) return `${seconds / 3600}h`;
    if (seconds % 60 === 0) return `${seconds / 60} min`;
    return `${seconds}s`;
  }
  async function getUpdaterMode() {
    const { wfmuUpdaterMode } = await storageGet(['wfmuUpdaterMode']);
    return wfmuUpdaterMode === 'updater' ? 'updater' : 'watchlist';
  }
  async function setUpdaterMode(m) { await storageSet({ wfmuUpdaterMode: m === 'updater' ? 'updater' : 'watchlist' }); }
  async function getUpdaterStats() {
    const { wfmuUpdaterStats } = await storageGet(['wfmuUpdaterStats']);
    return wfmuUpdaterStats || { lastRunAt: null, lastResult: null };
  }
  async function setUpdaterStats(s) { await storageSet({ wfmuUpdaterStats: s }); }
  async function getUpdaterStatusColors() {
    const { wfmuUpdaterStatusColors } = await storageGet(['wfmuUpdaterStatusColors']);
    return { ...UPDATER_STATUS_COLOR_DEFAULTS, ...(wfmuUpdaterStatusColors || {}) };
  }
  async function setUpdaterStatusColors(c) { await storageSet({ wfmuUpdaterStatusColors: c }); }

  // Session log (chrome.storage.session — resets on browser restart).
  async function appendUpdaterLogs(entries) {
    if (!entries.length || !isExtensionContextValid()) return;
    try {
      const { logs } = await chrome.storage.session.get(['logs']);
      await chrome.storage.session.set({ logs: [...(logs || []), ...entries].slice(-2000) });
    } catch { /* storage.session unavailable here */ }
  }
  async function getUpdaterLogs() {
    if (!isExtensionContextValid()) return [];
    try { return (await chrome.storage.session.get(['logs'])).logs || []; } catch { return []; }
  }
  async function clearUpdaterLogs() {
    if (!isExtensionContextValid()) return;
    try { await chrome.storage.session.set({ logs: [] }); } catch { /* nothing to clear */ }
  }

  // One info line about a scheduling decision on the Updater Log page, so a schedule that misbehaves can be diagnosed without DevTools
  // (who re-armed it, what the background script answered, ...). Written only for abnormal paths, never for a routine run.
  async function noteSchedule(text) {
    const ts = Date.now();
    try {
      await appendUpdaterLogs([
        { ts, run: ts, message: '\u2139 ' + text },
        { ts, run: ts, meta: { onlyVisible: null, trigger: 'schedule' } },
      ]);
    } catch { /* nowhere to report to */ }
  }

  // ---- an Auto Updater run whose page is gone ----------------------------------------------------------------------------
  // The tab that runs an update publishes its state under UPDATER_RUN_KEY (chrome.storage.session, see content.js). When that tab is
  // reloaded, closed or frozen, ANY page or the background script closes the run with finishInterruptedRun().
  const UPDATER_RUN_KEY = 'wfmuUpdaterRun';
  // how a run can end without its page: the second status line shown in every tab, and the last line of the run in the log
  const INTERRUPT_WHY = {
    refresh: { l2: 'Likely due to page refresh', log: 'Update interrupted likely due to page refresh' },
    closed: { l2: 'The page running it was closed', log: 'Update interrupted \u2014 the page that was running it was closed' },
    stalled: { l2: 'The page running it stopped responding', log: 'Update interrupted \u2014 the page that was running it stopped responding' },
  };
  // Closes the run: the shared state becomes a finished "interrupted" run (every tab shows the yellow notice), the last-run statistics
  // are updated (so the "Last run" line and the minimum interval follow the partial run too) and everything that was already updated
  // goes into the log, ending with the interruption. Returns null when the run was already closed by somebody else (or is still
  // beating, for why === 'stalled'); otherwise { ok, fail, skipped, total, scheduled } — `scheduled` tells the caller to re-arm the schedule.
  async function finishInterruptedRun(runId, why, staleMs) {
    if (!isExtensionContextValid()) return null;
    let cur = null;
    try { cur = (await chrome.storage.session.get([UPDATER_RUN_KEY]))[UPDATER_RUN_KEY] || null; } catch { return null; }
    if (!cur || !cur.running || cur.runId !== runId) return null; // already closed by somebody else
    if (why === 'stalled' && staleMs && Date.now() - (cur.beat || 0) < staleMs) return null; // still beating: not dead
    const w = INTERRUPT_WHY[why] || INTERRUPT_WHY.stalled;
    const ts = Date.now();
    const entries = (cur.entries || []).filter((e) => e && e.message);
    const fromLog = (re) => entries.filter((e) => re.test(String(e.message))).length;
    const c = cur.counts || {};
    const ok = c.ok ?? fromLog(/^\u2713/), fail = c.fail ?? fromLog(/^\u2717/), skipped = c.skipped ?? fromLog(/^skipped /);
    // claim it first (the final state), so a second page or the background script that notices the same death stops at the check above
    try {
      await chrome.storage.session.set({ [UPDATER_RUN_KEY]: { ...cur, entries: [], running: false, interrupted: true, dotState: 'interrupted', l1: 'Update interrupted', l2: w.l2, stateMs: 10000, endedAt: ts, beat: ts } });
    } catch { return null; }
    // the last-run line and the minimum interval: an interrupted run counts like any other run (its totals are only known once the orders were discovered)
    try {
      const prev = ((await getUpdaterStats()) || {}).lastResult || {};
      const known = Number(cur.total) > 0;
      await setUpdaterStats({
        lastRunAt: ts,
        lastResult: {
          ok, fail, skipped,
          total: known ? cur.total : prev.total,
          scopeTotal: known ? (cur.scopeTotal || (cur.onlyVisible ? cur.total + (cur.hidden || 0) : cur.total)) : prev.scopeTotal,
          visibleTotal: known ? (cur.visibleTotal || (cur.onlyVisible ? cur.total : prev.visibleTotal)) : prev.visibleTotal,
          hidden: cur.hidden || 0, onlyVisible: !!cur.onlyVisible, errors: [], stopped: false, interrupted: true,
        },
      });
    } catch { /* the log below is still written */ }
    try {
      await appendUpdaterLogs([
        ...entries,
        { ts, run: cur.runId, message: `\u26a0 ${w.log} \u2014 ${ok}${cur.total ? ` of ${cur.total}` : ''} orders had been updated` },
        { ts: cur.runId, run: cur.runId, meta: { onlyVisible: !!cur.onlyVisible, hidden: cur.hidden || 0, trigger: cur.trigger || 'manual' } },
      ]);
    } catch { /* nothing more to do */ }
    return { ok, fail, skipped, total: cur.total || 0, scheduled: cur.trigger === 'scheduled' };
  }

  function relativeTime(iso) {
    if (!iso) return null;
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) return null;
    const mins = Math.round((Date.now() - t) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.round(hours / 24)}d ago`;
  }

  function pickBestOfflineSell(orders, avgPrice) {
    const offlineSells = orders.filter((o) => o.type === 'sell' && o.status === 'offline' && o.visible !== false && typeof o.platinum === 'number');
    const plausible = offlineSells.filter((o) => !(avgPrice > 8 && o.platinum >= 1 && o.platinum <= 3));
    return plausible.reduce((min, o) => (min === null || o.platinum < min.platinum ? o : min), null);
  }
  // The best order of one side: the highest buy order or the lowest sell order. Players are ranked by presence first
  // (in game, then online, then offline), so the box shows the best order of the most reachable tier. Sell orders at
  // 1-3p are ignored when the item averages above 8p (same typo guard as the offline-seller picks).
  function pickTopLiveOrder(orders, type, avgPrice) {
    const all = (orders || []).filter((o) => o.type === type && o.visible !== false && typeof o.platinum === 'number' &&
      !(type === 'sell' && avgPrice > 8 && o.platinum >= 1 && o.platinum <= 3));
    for (const tier of ['ingame', 'online', 'offline']) {
      const inTier = all.filter((o) => (o.status === 'ingame' || o.status === 'online' ? o.status : 'offline') === tier);
      if (inTier.length) {
        // ranked by the price of ONE item (a 6-per-trade order at 30p is 5p each), like the site's own price column
        const unit = (o) => o.platinum / (Number(o.perTrade) > 1 ? Number(o.perTrade) : 1);
        inTier.sort((a, b) => (type === 'buy' ? (unit(b) - unit(a)) || (b.platinum - a.platinum) : (unit(a) - unit(b)) || (a.platinum - b.platinum)));
        return inTier[0];
      }
    }
    return null;
  }
  // ---- what a whisper / a deal row says about WHICH variant of an item an order is for ----------------------------------
  // Verified against warframe.market's own "Buy"/"Sell" whisper button (live, every variant kind):
  //   rank           -> "Primed Flow (rank 0)"              (shown for every ranked order, rank 0 too)
  //   perTrade > 1   -> x6 "Ayatan Anasa Sculpture (0 cyan, 0 amber)"
  //   stars          -> (2 cyan, 2 amber)                    (shown whenever the order has the fields, also 0 and 0)
  //   subtype        -> "Large Murkray", "Intact Lith A1 Relic", "Regular Streamline (rank 0)", "Crafted Ambassador Set"
  //   user name with a space -> /w "xXx STR1FE xXx" Hi! ...
  const wvHas = (v) => v !== undefined && v !== null;
  const wvCap = (s) => { const t = String(s); return t.charAt(0).toUpperCase() + t.slice(1); };
  function orderDetailParts(o) {
    o = o || {};
    const rank = wvHas(o.rank) && isFinite(Number(o.rank)) ? Number(o.rank) : null;
    const stars = (wvHas(o.cyanStars) || wvHas(o.amberStars)) ? `${o.cyanStars ?? 0} cyan, ${o.amberStars ?? 0} amber` : null;
    return { qty: Number(o.perTrade) > 1 ? Number(o.perTrade) : 1, subtype: o.subtype ? wvCap(o.subtype) : null, rank, stars };
  }
  function whisperItemText(itemName, o, detailed = true) {
    if (!detailed) return `"${itemName}"`;
    const d = orderDetailParts(o);
    const inner = [d.rank != null ? `rank ${d.rank}` : null, d.stars].filter(Boolean).join(', ');
    return `${d.qty > 1 ? `x${d.qty} ` : ''}"${d.subtype ? `${d.subtype} ` : ''}${itemName}${inner ? ` (${inner})` : ''}"`;
  }
  // the same details as plain words for the Bundle Finder / the top-order box, e.g. "x6 · Large · 2 cyan, 2 amber" (rank only on request)
  function orderExtrasText(o, includeRank) {
    const d = orderDetailParts(o);
    return [d.qty > 1 ? `x${d.qty}` : null, d.subtype, includeRank && d.rank != null ? `rank ${d.rank}` : null, d.stars].filter(Boolean).join(' \u00b7 ');
  }
  const wvUser = (name) => (/\s/.test(String(name)) ? `"${name}"` : String(name));
  // The SHORT whisper (Bundle Finder, Settings > Copy whisper button > Short whisper): same details, fewer characters.
  //   "Necramech Flow (R0)" - 12p      rank 0 -> (R0)          "Murkray(M)"  "Axi S5 Relic(I)"   subtype -> one letter right after the name
  //   x6 "Charamote(A)" - 11p          stars  -> (C2 A2) = 2 cyan, 2 amber          WTB / WTS instead of "I want to buy / sell"
  const WV_SUBTYPE_SHORT = { intact: 'I', exceptional: 'E', flawless: 'F', radiant: 'R', small: 'S', medium: 'M', large: 'L', basic: 'B', adorned: 'A', magnificent: 'M', blueprint: 'BP', crafted: 'C', revealed: 'Rev', unrevealed: 'Unrev', regular: 'Reg' };
  function whisperItemTextShort(itemName, o, detailed = true) {
    if (!detailed) return `"${itemName}"`;
    o = o || {};
    const d = orderDetailParts(o);
    const sub = o.subtype ? (WV_SUBTYPE_SHORT[String(o.subtype).toLowerCase()] || String(o.subtype).charAt(0).toUpperCase()) : '';
    const stars = (wvHas(o.cyanStars) || wvHas(o.amberStars)) ? `C${o.cyanStars ?? 0} A${o.amberStars ?? 0}` : null;
    const inner = [d.rank != null ? `R${d.rank}` : null, stars].filter(Boolean).join(' ');
    return `${d.qty > 1 ? `x${d.qty} ` : ''}"${itemName}${sub ? `(${sub})` : ''}${inner ? ` (${inner})` : ''}"`;
  }
  // The cross-platform logo (the supplied artwork, cut out of its background: only the shape is kept, so it is drawn as a CSS
  // mask and takes its colour from Settings) and the platform names shown next to cross-platform players.
  const XPLAT_LOGO_URI = 'data:image/png;base64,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';
  const PLATFORM_NAMES = { pc: 'PC', ps4: 'PlayStation', xbox: 'Xbox', switch: 'Switch', mobile: 'Mobile' };
  // Rank box colours (Bundle Finder), from the reference chart: R0 grey, the max rank green, the ranks in between
  // shaded red -> orange -> yellow -> blue. The chart is a table for max ranks 2-10 (how many intermediate ranks fall
  // in each colour); above that the intermediate ranks are split into four near-equal parts (the last takes the rest).
  const WV_RANK_TIER_COUNTS = { 2: [1, 0, 0, 0], 3: [1, 0, 0, 1], 4: [1, 1, 0, 1], 5: [1, 1, 1, 1], 6: [2, 1, 1, 1], 7: [2, 2, 1, 1], 8: [2, 2, 1, 2], 9: [2, 2, 2, 2], 10: [2, 2, 2, 3] };
  function rankTier(rank, maxRank) {
    if (!wvHas(rank)) return null;
    const r = Number(rank);
    if (r <= 0) return 'r0';
    const max = Number(maxRank);
    if (!isFinite(max) || max <= 0 || r >= max) return 'max';
    const n = max - 1;
    let counts = WV_RANK_TIER_COUNTS[max];
    if (!counts) { const base = Math.floor(n / 4), rem = n % 4; counts = [base, base, base, base + rem]; }
    const names = ['red', 'orange', 'yellow', 'blue'];
    let upTo = 0;
    for (let i = 0; i < 4; i++) { upTo += counts[i]; if (r <= upTo) return names[i]; }
    return 'blue';
  }
  // One-order whisper. `orderType` is the type of THEIR order: a buy order means I would be selling to them.
  function buildQuickWhisper(userName, orderType, itemName, price, order, detailed = true) {
    const verb = orderType === 'buy' ? 'sell' : 'buy';
    return `/w ${wvUser(userName)} Hi! I want to ${verb}: ${whisperItemText(itemName, order, detailed)} for ${price}p. (warframe.market)`;
  }
  function pickTopOfflineSells(orders, avgPrice, n = 5) {
    const offlineSells = orders.filter((o) => o.type === 'sell' && o.status === 'offline' && o.visible !== false && typeof o.platinum === 'number');
    const plausible = offlineSells.filter((o) => !(avgPrice > 8 && o.platinum >= 1 && o.platinum <= 3));
    return plausible.sort((a, b) => a.platinum - b.platinum).slice(0, n);
  }
  // Price change over the last 7 days (today's average vs. the average 7
  // daily points back). Returns null when there isn't enough history.
  function calcTrend(days) {
    if (!days || days.length < 8) return null;
    const last = days[days.length - 1];
    const prior = days[days.length - 8];
    const lastPrice = Math.round(last.avg_price ?? last.wa_price ?? 0);
    const priorPrice = Math.round(prior.avg_price ?? prior.wa_price ?? 0);
    return lastPrice - priorPrice;
  }

  async function getMiniFlipThreshold() {
    const { wfmuMiniFlipThreshold } = await storageGet(['wfmuMiniFlipThreshold']);
    return wfmuMiniFlipThreshold ?? 2;
  }
  async function setMiniFlipThreshold(v) { await storageSet({ wfmuMiniFlipThreshold: v }); }

  // ---- statistics math -----------------------------------------------------------
  function calcForecast(points, forecastSteps = 7) {
    const sample = points.slice(-45);
    const n = sample.length;
    if (n < 7) return null;
    const prices = sample.map((p) => p.avg_price ?? p.wa_price ?? 0);
    let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
    for (let i = 0; i < n; i++) { sumX += i; sumY += prices[i]; sumXY += i * prices[i]; sumX2 += i * i; }
    const denom = n * sumX2 - sumX * sumX;
    if (!denom) return null;
    const slope = (n * sumXY - sumX * sumY) / denom;
    const intercept = (sumY - slope * sumX) / n;
    let sumRes2 = 0;
    for (let i = 0; i < n; i++) { const r = prices[i] - (intercept + slope * i); sumRes2 += r * r; }
    const stdDev = Math.sqrt(sumRes2 / n);
    const forecast = [];
    for (let i = 1; i <= forecastSteps; i++) {
      const x = n - 1 + i;
      const avg = Math.max(1, Math.round(intercept + slope * x));
      forecast.push({ avg, upper: Math.max(1, Math.round(avg + stdDev)), lower: Math.max(1, Math.round(avg - stdDev)) });
    }
    return { forecast, stdDev: Math.round(stdDev) };
  }
  function calcSignal(days) {
    const prices = days.map((p) => p.avg_price ?? p.wa_price).filter(Boolean);
    if (prices.length < 7) return null;
    const mean = prices.reduce((a, b) => a + b, 0) / prices.length;
    const current = prices[prices.length - 1];
    const pct = Math.round(Math.abs(current / mean - 1) * 100);
    if (current < mean * 0.9) return { type: 'buy', text: `${pct}% below avg — good time to buy`, pct, mean: Math.round(mean), current };
    if (current > mean * 1.1) return { type: 'sell', text: `${pct}% above avg — consider selling`, pct, mean: Math.round(mean), current };
    return { type: 'neutral', text: 'Trading at fair value', pct, mean: Math.round(mean), current };
  }
  function calcVolatility(days) {
    const prices = days.map((p) => p.avg_price ?? p.wa_price).filter(Boolean);
    if (prices.length < 7) return null;
    const mean = prices.reduce((a, b) => a + b, 0) / prices.length;
    const variance = prices.reduce((s, p) => s + (p - mean) ** 2, 0) / prices.length;
    const cv = (Math.sqrt(variance) / mean) * 100;
    if (cv < 10) return { label: 'Stable', cv: Math.round(cv) };
    if (cv < 25) return { label: 'Moderate', cv: Math.round(cv) };
    return { label: 'Volatile', cv: Math.round(cv) };
  }
  function calcLiquidity(days) {
    const recent = days.slice(-30);
    if (recent.length < 7) return null;
    const totalDays = recent.length;
    const activeDays = recent.filter((p) => (p.volume ?? 0) > 0).length;
    const avgVol = recent.reduce((s, p) => s + (p.volume ?? 0), 0) / totalDays;
    const consistency = activeDays / totalDays;
    const volScore = Math.min(10, Math.max(1, Math.log2(avgVol + 1) * 2.5));
    const score = Math.max(1, Math.round(volScore * consistency));
    const label = score <= 3 ? 'Low' : score <= 6 ? 'Medium' : 'High';
    return { score, label, avgVol: Math.round(avgVol * 10) / 10, activeDays, totalDays };
  }
  function calcRollingStats(days, windowSize = 7) {
    if (!days || !days.length) return null;
    const window = days.slice(-windowSize);
    let totalWeight = 0, sumAvgW = 0, sumMedianW = 0;
    let min = Infinity, max = -Infinity;
    window.forEach((d) => {
      const weight = Math.max(1, d.volume ?? 1);
      const avg = d.avg_price ?? d.wa_price ?? null;
      const median = d.median ?? avg;
      if (avg != null) { sumAvgW += avg * weight; totalWeight += weight; }
      if (median != null) sumMedianW += median * weight;
      if (d.min_price != null) min = Math.min(min, d.min_price);
      if (d.max_price != null) max = Math.max(max, d.max_price);
    });
    if (!totalWeight) return null;
    return {
      avg: Math.round(sumAvgW / totalWeight),
      median: Math.round(sumMedianW / totalWeight),
      min: isFinite(min) ? Math.round(min) : null,
      max: isFinite(max) ? Math.round(max) : null,
      volume: days[days.length - 1]?.volume ?? 0,
      sampleDays: window.length,
    };
  }

  function splitByRank(points) {
    if (!points || !points.some((e) => e.mod_rank != null)) return null;
    const ranks = [...new Set(points.filter((e) => e.mod_rank != null).map((e) => e.mod_rank))].sort((a, b) => a - b);
    const split = { ranks };
    for (const r of ranks) split[`r${r}`] = points.filter((e) => e.mod_rank === r);
    return split;
  }
  function resolveDefaultRank(ranks) {
    if (!ranks || !ranks.length) return 0;
    return ranks.includes(0) ? 0 : ranks[0];
  }
  function rankLabel(rank, ranks) {
    if (rank === 0) return 'Unranked';
    const max = ranks[ranks.length - 1];
    return rank === max ? `Maxed (R${rank})` : `R${rank}`;
  }

  function calcBestHour(hours, tz) {
    if (hours.length < 12) return null;
    const getHour = (dt) => {
      if (!tz) return new Date(dt).getHours();
      const parts = new Intl.DateTimeFormat('en', { hour: 'numeric', hour12: false, timeZone: tz }).formatToParts(new Date(dt));
      return +parts.find((p) => p.type === 'hour').value % 24;
    };
    const byHour = {};
    hours.forEach((p) => { const h = getHour(p.datetime); (byHour[h] ||= []).push(p.avg_price ?? p.wa_price ?? 0); });
    const avgs = Object.entries(byHour).map(([h, arr]) => ({ hour: +h, avg: arr.reduce((a, b) => a + b, 0) / arr.length }));
    if (!avgs.length) return null;
    const best = avgs.reduce((a, b) => (a.avg < b.avg ? a : b));
    const worst = avgs.reduce((a, b) => (a.avg > b.avg ? a : b));
    return { hour: best.hour, sellHour: worst.hour, diff: Math.round(worst.avg - best.avg) };
  }

  // =============================================================================
  // Hover tooltips (rich card, replaces native title="" everywhere)
  // Any element with data-wfmu-tip="text" (and optional data-wfmu-tip-title)
  // gets the card on hover. Lines are separated by \n. Chart hover calls
  // showTip()/hideTip() directly.
  // =============================================================================
  let tipEl = null, tipTarget = null, tipsInitialised = false, tipTheme = null, tipToggles = null;
  // The hover card's look comes from Settings > Hover cards (tip_card / tip_title): the saved theme is read once and re-read when it changes.
  function loadTipTheme() {
    if (typeof globalThis.WFMU_THEME === 'undefined') return; // a page without theme-schema.js keeps the stylesheet's look
    Promise.all([getTheme(), getElementToggles()]).then(([th, tg]) => { tipTheme = th; tipToggles = tg; }).catch(() => { /* keep the stylesheet look */ });
  }
  function tipAttr(title, text) {
    return ` data-wfmu-tip="${esc(text || '')}"${title ? ` data-wfmu-tip-title="${esc(title)}"` : ''}`;
  }
  function ensureTip() {
    if (tipEl && document.body.contains(tipEl)) return tipEl;
    tipEl = document.createElement('div');
    tipEl.className = 'wfmu-tip';
    tipEl.setAttribute('data-wfmu-theme', 'tip_card');
    tipEl.hidden = true;
    document.body.appendChild(tipEl);
    return tipEl;
  }
  function positionTip(x, y) {
    const t = tipEl; if (!t) return;
    const w = t.offsetWidth, h = t.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    let left = x + 16, top = y + 18;
    if (left + w > vw - 8) left = Math.max(8, x - w - 14);
    if (top + h > vh - 8) top = Math.max(8, y - h - 14);
    t.style.left = `${left}px`;
    t.style.top = `${top}px`;
  }
  function showTip(title, text, x, y) {
    const t = ensureTip();
    fillTip(t, title, text);
    positionTip(x, y);
  }
  // renders a card's title + lines (used by the hover card and by the pinned card)
  function fillTip(t, title, text) {
    const lines = String(text || '').split('\n').filter((l) => l.trim() !== '');
    t.innerHTML = `${title ? `<div class="wfmu-tip-title" data-wfmu-theme="tip_title">${esc(title)}</div>` : ''}${lines.map((l) => {
      const m = /^\u00a7(#[0-9a-fA-F]{6}) (.*)$/.exec(l); // "§#rrggbb text" = a coloured line
      const foot = /^\u00a7>(?:(#[0-9a-fA-F]{6}) )?(.*)$/.exec(l); // "§>#rrggbb text" / "§>text" = a small line at the bottom right (e.g. a character count)
      if (foot) return `<div class="wfmu-tip-line wfmu-tip-foot"${foot[1] ? ` style="color:${foot[1]}"` : ''}>${esc(foot[2])}</div>`;
      return m ? `<div class="wfmu-tip-line" style="color:${m[1]}">${esc(m[2])}</div>` : `<div class="wfmu-tip-line">${esc(l)}</div>`;
    }).join('')}`;
    t.hidden = false;
    if (tipTheme && globalThis.WFMU_THEME) globalThis.WFMU_THEME.applyThemeToRoot(t, tipTheme, tipToggles);
  }
  function hideTip() { if (tipEl) tipEl.hidden = true; tipTarget = null; }

  // ---- pinned card -------------------------------------------------------------------------------------------------------
  // An element with data-wfmu-tip-pin keeps its card open after a click. It closes when the same element is clicked again, when
  // the user clicks anywhere outside the card, on Esc, or when the page is refreshed. Scrolling does not close it. The card is a
  // second element, so ordinary hover cards on other elements keep working while it is open.
  let pinEl = null, pinTarget = null;
  function placePin() {
    if (!pinEl || !pinTarget) return;
    const r = pinTarget.getBoundingClientRect();
    const w = pinEl.offsetWidth, h = pinEl.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    let left = r.right - w; // right edges line up (the icon sits at the right end of the title line)
    if (left + w > vw - 8) left = vw - w - 8;
    if (left < 8) left = 8;
    let top = r.bottom + 8;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 8);
    pinEl.style.left = `${left}px`;
    pinEl.style.top = `${top}px`;
  }
  function unpinTip() {
    if (pinEl) { pinEl.remove(); pinEl = null; }
    if (pinTarget) { pinTarget.classList.remove('wfmu-tip-pinned-src'); pinTarget.setAttribute('aria-expanded', 'false'); pinTarget = null; }
  }
  function pinTip(target) {
    unpinTip();
    hideTip();
    pinTarget = target;
    target.classList.add('wfmu-tip-pinned-src');
    target.setAttribute('aria-expanded', 'true');
    pinEl = document.createElement('div');
    pinEl.className = 'wfmu-tip wfmu-tip-pinned';
    pinEl.setAttribute('data-wfmu-theme', 'tip_card');
    document.body.appendChild(pinEl);
    fillTip(pinEl, target.getAttribute('data-wfmu-tip-title'), `${target.getAttribute('data-wfmu-tip') || ''}\n\u00a7>Click the icon again, or anywhere outside this card, to close it`);
    placePin();
  }
  function initTips() {
    if (tipsInitialised || typeof document === 'undefined') return;
    tipsInitialised = true;
    loadTipTheme();
    onStorageChanged((ch, area) => { if (area === 'local' && (ch.wfmuTheme || ch.wfmuElementToggles)) loadTipTheme(); });
    document.addEventListener('mouseover', (e) => {
      const t = e.target.closest ? e.target.closest('[data-wfmu-tip]') : null;
      if (!t) { if (tipTarget) hideTip(); return; }
      if (t === pinTarget) { if (tipTarget) hideTip(); return; } // its card is pinned open: no second hover card on top of it
      if (t === tipTarget) return;
      tipTarget = t;
      showTip(t.getAttribute('data-wfmu-tip-title'), t.getAttribute('data-wfmu-tip'), e.clientX, e.clientY);
    }, true);
    document.addEventListener('mousemove', (e) => { if (tipTarget && tipEl && !tipEl.hidden) positionTip(e.clientX, e.clientY); }, true);
    document.addEventListener('mouseout', (e) => {
      if (!tipTarget) return;
      if (e.relatedTarget && tipTarget.contains(e.relatedTarget)) return;
      hideTip();
    }, true);
    document.addEventListener('pointerdown', () => { if (tipTarget) hideTip(); }, true);
    window.addEventListener('scroll', () => { if (tipTarget) hideTip(); }, { passive: true });
    // pinned card (data-wfmu-tip-pin): click toggles it, a click outside the card or Esc closes it
    document.addEventListener('click', (e) => {
      const p = e.target && e.target.closest ? e.target.closest('[data-wfmu-tip-pin]') : null;
      if (p) { e.preventDefault(); if (p === pinTarget) unpinTip(); else pinTip(p); return; }
      if (pinEl && !pinEl.contains(e.target)) unpinTip();
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && pinEl) { unpinTip(); return; }
      const p = (e.key === 'Enter' || e.key === ' ') && e.target && e.target.closest ? e.target.closest('[data-wfmu-tip-pin]') : null;
      if (p) { e.preventDefault(); p.click(); }
    }, true);
    window.addEventListener('resize', () => { if (pinEl && pinTarget && pinTarget.isConnected) placePin(); else if (pinEl) unpinTip(); });
  }

  // =============================================================================
  // Chart
  // =============================================================================
  const CHART_RANGES = {
    '90d': { label: '90 days', xStep: 15, hourly: false, forecast: 7 },
    '45d': { label: '45 days', xStep: 7, hourly: false, forecast: 6 }, // a label every 7 days: 45 daily points = 6+ weeks, the last label lands at week 6
    '30d': { label: '30 days', xStep: 6, hourly: false, forecast: 5 },
    '1w':  { label: '1 week',  xStep: 1, hourly: false, forecast: 3 },
    '48h': { label: '48 hours', xStep: 8, hourly: true, forecast: 6 },
  };
  const CHART_RANGE_ORDER = ['90d', '45d', '30d', '1w', '48h'];

  function niceStep(raw) {
    if (!isFinite(raw) || raw <= 1) return 1;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  }

  // Returns { html, meta }. `opts.topReserve` is the pixel height at the top
  // of the plot kept free for the insight overlay (data is mapped into the
  // area below it, while gridlines/ticks still run the full plot height).
  // Hover is ONE transparent rect (nearest-point lookup on mousemove).
  // Styles: classic | premium (glow + fill) | aurora (smooth neon curve with faded area) | candles
  // (candlesticks: wick = low..high, body = previous average -> average, green up / red down) |
  // comet (smooth line whose trail fades in from the left, glowing head that pulses on the latest price) |
  // pillars (rounded gradient columns, one per period, bright cap, glowing latest column) |
  // steps (glowing stair-step line with dots where the price changed) | ribbon (gradient min-max band with a
  // thin glowing average line) | lollipop (glowing stems from the baseline with a dot on every average) |
  // trend (line coloured per segment: green rising / red falling, glowing, with a last-price tag).
  // Everything that draws data is clipped to the plot rectangle so nothing can spill past the axes.
  const CHART_STYLES = ['classic', 'premium', 'aurora', 'candles', 'comet', 'pillars', 'steps', 'ribbon', 'lollipop', 'trend', 'trend_smooth'];
  // Individual options per chart style (Settings > Chart Appearance shows only the active style's). `def` is
  // what the chart used before options existed; a colour option with def '' means "the Chart: average line colour".
  const PCT = (key, label, def, min = 0, max = 100) => ({ key, label, type: 'range', min, max, step: 1, def, unit: '%' });
  const NUM = (key, label, def, min, max, step = 0.1) => ({ key, label, type: 'range', min, max, step, def });
  const COL = (key, label, def) => ({ key, label, type: 'color', def });
  const CHK = (key, label, def) => ({ key, label, type: 'check', def });
  const CHART_STYLE_OPTS = {
    classic: [NUM('width', 'Line width', 1.8, 0.5, 6)],
    premium: [NUM('width', 'Line width', 2.4, 0.5, 6), PCT('glow', 'Glow strength', 100), PCT('fill', 'Fill strength', 100)],
    aurora: [NUM('width', 'Line width', 2.8, 0.5, 6), PCT('glow', 'Glow strength', 100), PCT('fill', 'Fill strength', 100)],
    candles: [COL('up', 'Rising colour', '#4ade80'), COL('down', 'Falling colour', '#ff6b6b'), PCT('bodyWidth', 'Candle width', 55, 20, 100)],
    comet: [PCT('fade', 'Trail fade speed', 50), COL('color', 'Trail colour', ''), PCT('head', 'Head size', 100, 50, 250), CHK('pulse', 'Pulsing ring', true)],
    pillars: [PCT('width', 'Column width', 62, 20, 100), COL('color', 'Column colour', ''), CHK('cap', 'Bright cap on each column', true)],
    steps: [NUM('width', 'Line width', 2.2, 0.5, 6), PCT('glow', 'Glow strength', 100), COL('color', 'Line colour', ''), CHK('dots', 'Dots where the price changed', true)],
    ribbon: [PCT('fill', 'Ribbon strength', 100), NUM('width', 'Line width', 1.8, 0.5, 6), COL('color', 'Ribbon colour', '')],
    lollipop: [NUM('stem', 'Stem width', 1.3, 0.5, 4), PCT('dot', 'Dot size', 100, 50, 250), COL('color', 'Stem and dot colour', '')],
    trend: [COL('up', 'Rising colour', '#4ade80'), COL('down', 'Falling colour', '#ff4d4d'), COL('flat', 'Flat colour', '#fb923c'), PCT('fill', 'Fill strength', 100), PCT('glow', 'Glow strength', 100), CHK('tag', 'Last-price tag', true)],
  };
  CHART_STYLE_OPTS.trend_smooth = CHART_STYLE_OPTS.trend.map((o) => (o.key === 'flat' ? { ...o, def: '#3cdbfb' } : o)); // Ticker Smooth: flat segments are cyan by default
  async function getChartOpts() {
    const { wfmuChartOpts } = await storageGet(['wfmuChartOpts']);
    return wfmuChartOpts && typeof wfmuChartOpts === 'object' ? wfmuChartOpts : {};
  }
  async function setChartOpts(o) { await storageSet({ wfmuChartOpts: o }); }
  function smoothPath(pts) {
    if (pts.length < 3) return pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2, t = 0.18;
      d += ` C${(p1[0] + (p2[0] - p0[0]) * t).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) * t).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) * t).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) * t).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d;
  }
  function buildChart(points, W, H, forecastData, chartStyle, opts) {
    opts = opts || {};
    const cfg = CHART_RANGES[opts.range] || CHART_RANGES['90d'];
    if (!points || points.length < 2) return { html: '<div class="wfmu-empty">Not enough data to chart.</div>', meta: null };
    const style = CHART_STYLES.includes(chartStyle) ? chartStyle : 'premium';
    const SO = opts.styleOpts || {};
    const so = (k) => {
      const v = SO[k];
      if (v !== undefined && v !== null && v !== '') return v;
      const d = (CHART_STYLE_OPTS[style] || []).find((o) => o.key === k);
      return d ? d.def : undefined;
    };
    const fs = Math.max(0.6, opts.fontScale || 1);
    const forecast = forecastData?.forecast || [];
    const n = points.length, f = forecast.length, total = n + f;
    // padL is sized to the widest y-axis label (set below, once the ticks are known) and padR is 0, so the
    // chart touches the same outer gap as everything else in the panel.
    let padL = Math.round(36 * Math.max(1, fs));
    const padR = 0, padT = 8, padB = Math.round(22 * Math.max(1, fs));
    let cW = Math.max(20, W - padL - padR);
    const cH = Math.max(40, H - padT - padB);
    const reserve = Math.min(cH * 0.55, Math.max(0, opts.topReserve || 0));
    const dataH = cH - reserve;

    const avgs = points.map((p) => p.avg_price ?? p.wa_price ?? 0);
    const mins = points.map((p) => p.min_price ?? p.avg_price ?? 0);
    const maxs = points.map((p) => p.max_price ?? p.avg_price ?? 0);
    const vols = points.map((p) => p.volume ?? 0);
    const priceVals = [...avgs, ...mins, ...maxs, ...forecast.map((x) => x.upper), ...forecast.map((x) => x.lower)].filter((v) => v > 0);
    let lo = Math.min(...priceVals), hi = Math.max(...priceVals);
    if (hi === lo) hi = lo + 1;
    const pad = (hi - lo) * 0.08;
    lo = Math.max(0, lo - pad); hi += pad;
    const step = niceStep((hi - lo) / 3);
    const yLo = Math.max(0, Math.floor(lo / step) * step);
    const yHi = Math.max(yLo + step, Math.ceil(hi / step) * step);
    const sy = (v) => padT + cH - ((v - yLo) / (yHi - yLo)) * dataH;
    const sx = (i) => padL + (i / (total - 1)) * cW;
    const maxVol = Math.max(...vols) || 1;
    const volH = dataH * 0.2;

    let tickStep = step;
    let ticks = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      ticks = [];
      for (let v = yLo, guard = 0; sy(v) >= padT - 0.5 && guard < 40; v += tickStep, guard++) ticks.push(v);
      if (ticks.length <= 7) break;
      tickStep *= 2;
    }
    const maxLabelChars = Math.max(...ticks.map((t) => String(Math.round(t)).length));
    padL = Math.round((maxLabelChars * 6 + 7) * Math.max(1, fs));
    cW = Math.max(20, W - padL - padR);
    const fsz = (10 * fs).toFixed(1);
    let grid = '', yLabels = '';
    ticks.forEach((v) => {
      const y = sy(v).toFixed(1);
      grid += `<line class="wfmu-grid-line" x1="${padL}" y1="${y}" x2="${padL + cW}" y2="${y}"/>`;
      yLabels += `<text class="wfmu-axis-text" x="${padL - 5}" y="${(+y + 3.5).toFixed(1)}" font-size="${fsz}" text-anchor="end">${Math.round(v)}</text>`;
    });

    let xLabels = '', vGrid = '';
    for (let i = 0; i < n; i += cfg.xStep) {
      const d = new Date(points[i].datetime);
      const label = cfg.hourly ? `${String(d.getHours()).padStart(2, '0')}:00` : `${d.getDate()}/${d.getMonth() + 1}`;
      const x = sx(i);
      const anchor = x < padL + 14 ? 'start' : x > W - padR - 14 ? 'end' : 'middle';
      vGrid += `<line class="wfmu-vgrid-line" x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + cH}"/>`;
      xLabels += `<text class="wfmu-axis-text" x="${x.toFixed(1)}" y="${(padT + cH + 3 + 11 * fs).toFixed(1)}" font-size="${fsz}" text-anchor="${anchor}">${label}</text>`;
    }

    const linePts = points.map((p, i) => [sx(i), sy(avgs[i])]);
    const smooth = style === 'aurora' || style === 'comet';
    const bandPts = points.map((p, i) => `${sx(i).toFixed(1)},${sy(maxs[i]).toFixed(1)}`).join(' ') + ' ' +
      points.map((p, i) => `${sx(n - 1 - i).toFixed(1)},${sy(mins[n - 1 - i]).toFixed(1)}`).join(' ');
    const linePath = smooth ? smoothPath(linePts) : linePts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const baseY = (padT + cH).toFixed(1);
    const areaPath = `${linePath} L${sx(n - 1).toFixed(1)},${baseY} L${sx(0).toFixed(1)},${baseY} Z`;
    const barW = Math.max(1, (cW / total) * (style === 'candles' ? 0.5 : 0.74));
    const clampX = (x) => Math.min(padL + cW - barW, Math.max(padL, x - barW / 2));
    const volBars = vols.map((v, i) => {
      const bh = (v / maxVol) * volH;
      return `<rect x="${clampX(sx(i)).toFixed(1)}" y="${(padT + cH - bh).toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}"${style === 'aurora' ? ' rx="2"' : ''} data-wfmu-theme="ph_chart_volume" class="wfmu-vol-bar"/>`;
    }).join('');

    let forecastSVG = '', forecastBandSVG = '';
    if (f) {
      const fPts = [[sx(n - 1), sy(avgs[n - 1])], ...forecast.map((x, i) => [sx(n + i), sy(x.avg)])];
      const fBand = forecast.map((x, i) => `${sx(n + i).toFixed(1)},${sy(x.upper).toFixed(1)}`).join(' ') + ' ' +
        forecast.map((x, i) => `${sx(n + (f - 1 - i)).toFixed(1)},${sy(forecast[f - 1 - i].lower).toFixed(1)}`).join(' ');
      const fLine = fPts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
      forecastBandSVG = `<polygon points="${fBand}" fill="rgba(94,200,208,0.14)"/>`;
      forecastSVG = `<path d="${fLine}" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="0.1 5.5" data-wfmu-theme="ph_chart_forecast" class="wfmu-forecast-line"/>
        <line class="wfmu-now-line" x1="${sx(n - 1).toFixed(1)}" y1="${padT}" x2="${sx(n - 1).toFixed(1)}" y2="${padT + cH}"/>`;
    }

    // Premium and Aurora both get: the soft gradient fill under the line (a vertical fade fixed in
    // plot coordinates, so it does not depend on the line's bounding box) and a glow. The glow is a
    // blurred copy of the line drawn behind the crisp one (CSS blur) — not an SVG <filter>, which
    // depended on the line's bounding box and could vanish on a flat line.
    const glow = style === 'premium' || style === 'aurora';
    const gid = `wfmu-g${Math.random().toString(36).slice(2, 8)}`;
    const fillTop = Math.min(...linePts.map((p) => p[1]));
    const defs = `<defs>
      <clipPath id="${gid}-clip"><rect x="${padL - 1}" y="${padT - 2}" width="${cW + 2}" height="${cH + 4}"/></clipPath>
      ${glow ? `<linearGradient id="${gid}-fill" class="wfmu-fill-grad" gradientUnits="userSpaceOnUse" x1="0" y1="${fillTop.toFixed(1)}" x2="0" y2="${baseY}"><stop offset="0%" stop-color="currentColor" stop-opacity="${(((style === 'aurora' ? 0.3 : 0.24)) * so('fill') / 100).toFixed(3)}"/><stop offset="100%" stop-color="currentColor" stop-opacity="0"/></linearGradient>` : ''}
    </defs>`;
    const lineAttrs = glow
      ? `stroke-width="${so('width')}" stroke-linecap="round" stroke-linejoin="round"`
      : `stroke-width="${style === 'candles' ? 1.2 : so('width')}"${style === 'candles' ? ' stroke-opacity="0.55" stroke-dasharray="4 3"' : ''}`;
    const glowSVG = glow
      ? `<path d="${linePath}" fill="none" class="wfmu-glow" data-wfmu-theme="ph_chart_line" stroke-opacity="${(so('glow') / 100).toFixed(2)}" stroke-width="${style === 'aurora' ? 8 : 6}" stroke-linecap="round" stroke-linejoin="round" style="filter:blur(${style === 'aurora' ? 5 : 3.5}px)"/>`
      : '';

    let areaSVG = '';
    if (style === 'premium') areaSVG = `<path d="${areaPath}" fill="url(#${gid}-fill)"/>`;
    if (style === 'aurora') areaSVG = `<path d="${areaPath}" class="wfmu-aurora-area" data-wfmu-theme="ph_chart_line" style="opacity:${(so('fill') / 100).toFixed(2)}"/><path d="${areaPath}" fill="url(#${gid}-fill)"/>`;

    let candlesSVG = '';
    if (style === 'candles') {
      candlesSVG = points.map((p, i) => {
        const x = sx(i);
        const prev = i > 0 ? avgs[i - 1] : avgs[i];
        const up = avgs[i] >= prev;
        const top = sy(Math.max(prev, avgs[i])), bot = sy(Math.min(prev, avgs[i]));
        const bodyH = Math.max(1.6, bot - top);
        const col = up ? so('up') : so('down');
        const bw = Math.max(2, (cW / total) * (so('bodyWidth') / 100));
        return `<line x1="${x.toFixed(1)}" y1="${sy(maxs[i]).toFixed(1)}" x2="${x.toFixed(1)}" y2="${sy(mins[i]).toFixed(1)}" stroke="${col}" stroke-width="1.2" stroke-opacity="0.85"/><rect x="${(x - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${bodyH.toFixed(1)}" rx="1" fill="${col}" fill-opacity="0.9"/>`;
      }).join('');
    }

    // Comet / Pillars: their gradients live INSIDE a <g data-wfmu-theme="ph_chart_line"> so `currentColor`
    // resolves to the line colour chosen in Settings (and Dark Reader leaves currentColor alone).
    let cometSVG = '', pillarsSVG = '';
    if (style === 'comet') {
      const x0 = sx(0).toFixed(1), x1 = sx(n - 1).toFixed(1);
      const hx = sx(n - 1).toFixed(1), hy = sy(avgs[n - 1]).toFixed(1);
      cometSVG = `<g data-wfmu-theme="ph_chart_line">
        <defs>
          <linearGradient id="${gid}-trail" gradientUnits="userSpaceOnUse" x1="${x0}" y1="0" x2="${x1}" y2="0"><stop offset="0%" stop-color="currentColor" stop-opacity="${(0.02 + (100 - so('fade')) * 0.0008).toFixed(3)}"/><stop offset="${(40 + so('fade') * 0.6).toFixed(0)}%" stop-color="currentColor" stop-opacity="0.7"/><stop offset="100%" stop-color="currentColor" stop-opacity="1"/></linearGradient>
          <linearGradient id="${gid}-cfill" gradientUnits="userSpaceOnUse" x1="0" y1="${fillTop.toFixed(1)}" x2="0" y2="${baseY}"><stop offset="0%" stop-color="currentColor" stop-opacity="0.2"/><stop offset="100%" stop-color="currentColor" stop-opacity="0"/></linearGradient>
        </defs>
        <path d="${areaPath}" fill="url(#${gid}-cfill)" style="pointer-events:none"/>
        <path d="${linePath}" fill="none" stroke="url(#${gid}-trail)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" style="filter:blur(5px);opacity:0.55;pointer-events:none"/>
        <path d="${linePath}" fill="none" stroke="url(#${gid}-trail)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <circle class="${so('pulse') ? 'wfmu-comet-ring' : ''}" cx="${hx}" cy="${hy}" r="${(5 * so('head') / 100).toFixed(1)}" fill="none" stroke="currentColor" stroke-width="1.4"${so('pulse') ? '' : ' stroke-opacity="0.45"'}/>
        <circle cx="${hx}" cy="${hy}" r="${(6.5 * so('head') / 100).toFixed(1)}" fill="currentColor" fill-opacity="0.25"/>
        <circle cx="${hx}" cy="${hy}" r="${(3.2 * so('head') / 100).toFixed(1)}" fill="currentColor"/>
      </g>`;
    }
    if (style === 'pillars') {
      const pw = Math.max(3, (cW / total) * (so('width') / 100));
      const rr = Math.min(4, pw / 2).toFixed(1);
      const bottom = padT + cH;
      const col = (i) => {
        const x = Math.min(padL + cW - pw, Math.max(padL, sx(i) - pw / 2));
        const y = sy(avgs[i]);
        return { x: x.toFixed(1), y: y.toFixed(1), h: Math.max(1.5, bottom - y).toFixed(1) };
      };
      const bars = points.map((p, i) => {
        const c = col(i), last = i === n - 1;
        return `<rect x="${c.x}" y="${c.y}" width="${pw.toFixed(1)}" height="${c.h}" rx="${rr}" fill="url(#${gid}-pil)" fill-opacity="${last ? 1 : 0.85}"/>${so('cap') ? `<rect x="${c.x}" y="${c.y}" width="${pw.toFixed(1)}" height="2.6" rx="1.3" fill="currentColor" fill-opacity="${last ? 1 : 0.9}"/>` : ''}`;
      }).join('');
      const lc = col(n - 1);
      const lastGlow = `<rect x="${lc.x}" y="${lc.y}" width="${pw.toFixed(1)}" height="${lc.h}" rx="${rr}" fill="currentColor" fill-opacity="0.55" style="filter:blur(5px);pointer-events:none"/>`;
      pillarsSVG = `<g data-wfmu-theme="ph_chart_line">
        <defs><linearGradient id="${gid}-pil" gradientUnits="userSpaceOnUse" x1="0" y1="${fillTop.toFixed(1)}" x2="0" y2="${baseY}"><stop offset="0%" stop-color="currentColor" stop-opacity="0.75"/><stop offset="100%" stop-color="currentColor" stop-opacity="0.06"/></linearGradient></defs>
        ${lastGlow}${bars}
      </g>`;
    }

    // Steps / Ribbon / Lollipop: same trick as above (gradients inside the themed <g>).
    let stepsSVG = '', ribbonSVG = '', lollipopSVG = '';
    if (style === 'steps') {
      const sp = linePts.map((p, i) => (i === 0 ? `M${p[0].toFixed(1)},${p[1].toFixed(1)}` : `H${p[0].toFixed(1)} V${p[1].toFixed(1)}`)).join(' ');
      const sArea = `${sp} L${sx(n - 1).toFixed(1)},${baseY} L${sx(0).toFixed(1)},${baseY} Z`;
      const dots = points.map((p, i) => {
        if (i > 0 && i < n - 1 && avgs[i] === avgs[i - 1]) return '';
        const last = i === n - 1;
        return `<circle cx="${sx(i).toFixed(1)}" cy="${sy(avgs[i]).toFixed(1)}" r="${last ? 4 : 2.3}" fill="currentColor" fill-opacity="${last ? 1 : 0.85}"/>`;
      }).join('');
      stepsSVG = `<g data-wfmu-theme="ph_chart_line">
        <defs><linearGradient id="${gid}-stf" gradientUnits="userSpaceOnUse" x1="0" y1="${fillTop.toFixed(1)}" x2="0" y2="${baseY}"><stop offset="0%" stop-color="currentColor" stop-opacity="0.22"/><stop offset="100%" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
        <path d="${sArea}" fill="url(#${gid}-stf)" style="pointer-events:none"/>
        <path d="${sp}" fill="none" stroke="currentColor" stroke-width="6" stroke-linejoin="round" style="filter:blur(4px);opacity:${(0.5 * so('glow') / 100).toFixed(2)};pointer-events:none"/>
        <path d="${sp}" fill="none" stroke="currentColor" stroke-width="${so('width')}" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${sx(n - 1).toFixed(1)}" cy="${sy(avgs[n - 1]).toFixed(1)}" r="8" fill="currentColor" fill-opacity="0.25" style="pointer-events:none"/>
        ${so('dots') ? dots : ''}
      </g>`;
    }
    if (style === 'ribbon') {
      const topY = Math.min(...maxs.map((v) => sy(v)));
      ribbonSVG = `<g data-wfmu-theme="ph_chart_line">
        <defs><linearGradient id="${gid}-rib" gradientUnits="userSpaceOnUse" x1="0" y1="${topY.toFixed(1)}" x2="0" y2="${baseY}"><stop offset="0%" stop-color="currentColor" stop-opacity="${(0.5 * so('fill') / 100).toFixed(3)}"/><stop offset="100%" stop-color="currentColor" stop-opacity="${(0.06 * so('fill') / 100).toFixed(3)}"/></linearGradient></defs>
        <polygon points="${bandPts}" fill="url(#${gid}-rib)" stroke="currentColor" stroke-opacity="0.35" stroke-width="1" stroke-linejoin="round" style="pointer-events:none"/>
        <path d="${linePath}" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" style="filter:blur(3.5px);opacity:0.5;pointer-events:none"/>
        <path d="${linePath}" fill="none" stroke="currentColor" stroke-width="${so('width')}" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="${sx(n - 1).toFixed(1)}" cy="${sy(avgs[n - 1]).toFixed(1)}" r="3.2" fill="currentColor"/>
      </g>`;
    }
    if (style === 'lollipop') {
      const stems = points.map((p, i) => {
        const x = linePts[i][0].toFixed(1), y = linePts[i][1].toFixed(1), last = i === n - 1;
        return `<line x1="${x}" y1="${baseY}" x2="${x}" y2="${y}" stroke="url(#${gid}-lol)" stroke-width="${last ? (so('stem') * 1.5).toFixed(1) : so('stem')}" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="${((last ? 4.4 : 2.6) * so('dot') / 100).toFixed(1)}" fill="currentColor" fill-opacity="${last ? 1 : 0.9}"/>`;
      }).join('');
      lollipopSVG = `<g data-wfmu-theme="ph_chart_line">
        <defs><linearGradient id="${gid}-lol" gradientUnits="userSpaceOnUse" x1="0" y1="${fillTop.toFixed(1)}" x2="0" y2="${baseY}"><stop offset="0%" stop-color="currentColor" stop-opacity="0.8"/><stop offset="100%" stop-color="currentColor" stop-opacity="0.05"/></linearGradient></defs>
        <circle cx="${linePts[n - 1][0].toFixed(1)}" cy="${linePts[n - 1][1].toFixed(1)}" r="10" fill="currentColor" fill-opacity="0.4" style="filter:blur(5px);pointer-events:none"/>
        ${stems}
      </g>`;
    }

    // Ticker (straight) and Ticker Smooth (curved): the line is split into segments coloured by direction — green
    // rising, red falling, orange flat — and each segment has its OWN gradient fill beneath it in the same colour.
    // Plus a glow, a dotted last-price line, a glowing head and a price tag above it.
    let trendSVG = '';
    if (style === 'trend' || style === 'trend_smooth') {
      const smoothT = style === 'trend_smooth';
      const TCOL = { u: so('up'), d: so('down'), f: so('flat') };
      const segKey = (i) => (avgs[i] > avgs[i - 1] ? 'u' : avgs[i] < avgs[i - 1] ? 'd' : 'f');
      const f1 = (v) => v.toFixed(1);
      const segs = [];
      for (let i = 1; i < n; i++) {
        const p1 = linePts[i - 1], p2 = linePts[i];
        let d;
        if (smoothT) {
          // Catmull-Rom -> cubic Bezier per segment, control heights clamped between the two ends (no overshoot)
          const p0 = linePts[i - 2] || p1, p3 = linePts[i + 1] || p2;
          const lo = Math.min(p1[1], p2[1]), hi = Math.max(p1[1], p2[1]);
          const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = Math.min(hi, Math.max(lo, p1[1] + (p2[1] - p0[1]) / 6));
          const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = Math.min(hi, Math.max(lo, p2[1] - (p3[1] - p1[1]) / 6));
          d = `M${f1(p1[0])},${f1(p1[1])} C${f1(c1x)},${f1(c1y)} ${f1(c2x)},${f1(c2y)} ${f1(p2[0])},${f1(p2[1])}`;
        } else d = `M${f1(p1[0])},${f1(p1[1])} L${f1(p2[0])},${f1(p2[1])}`;
        segs.push({ d, k: segKey(i), area: `${d} L${f1(p2[0] + 0.6)},${baseY} L${f1(p1[0])},${baseY} Z` });
      }
      const grad = (k) => `<g style="color:${TCOL[k]}"><linearGradient id="${gid}-g${k}" gradientUnits="userSpaceOnUse" x1="0" y1="${fillTop.toFixed(1)}" x2="0" y2="${baseY}"><stop offset="0%" stop-color="currentColor" stop-opacity="${(0.34 * so('fill') / 100).toFixed(3)}"/><stop offset="100%" stop-color="currentColor" stop-opacity="0"/></linearGradient></g>`;
      const fills = segs.map((s) => `<path d="${s.area}" fill="url(#${gid}-g${s.k})" style="pointer-events:none"/>`).join('');
      const glowSegs = segs.map((s) => `<path d="${s.d}" stroke="${TCOL[s.k]}"/>`).join('');
      const crispSegs = segs.map((s) => `<path d="${s.d}" stroke="${TCOL[s.k]}"/>`).join('');
      const lastC = TCOL[segKey(n - 1)];
      const hx = sx(n - 1), hy = sy(avgs[n - 1]);
      const tagW = 40, tagH = 16;
      const tagX = Math.min(padL + cW - tagW, Math.max(padL, hx - tagW / 2));
      const tagY = hy - tagH - 9 >= padT ? hy - tagH - 9 : hy + 9;
      trendSVG = `<g data-wfmu-theme="ph_chart_line">
        ${grad('u')}${grad('d')}${grad('f')}
        ${fills}
        <g fill="none" stroke-width="6" stroke-linecap="round" style="filter:blur(4px);opacity:${(0.45 * so('glow') / 100).toFixed(2)};pointer-events:none">${glowSegs}</g>
        <g fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${crispSegs}</g>
        <line x1="${padL}" y1="${hy.toFixed(1)}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="${lastC}" stroke-opacity="0.5" stroke-dasharray="2 3" style="pointer-events:none"/>
        <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="8" fill="${lastC}" fill-opacity="0.25" style="pointer-events:none"/>
        <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="3.4" fill="${lastC}"/>
        ${so('tag') ? `<rect x="${tagX.toFixed(1)}" y="${tagY.toFixed(1)}" width="${tagW}" height="${tagH}" rx="4" fill="${lastC}" style="pointer-events:none"/>
        <text x="${(tagX + tagW / 2).toFixed(1)}" y="${(tagY + 11.4).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#0b1520" style="pointer-events:none">${Math.round(avgs[n - 1])}p</text>` : ''}
      </g>`;
    }

    // a custom colour for the styles that take one: an inner <g> overrides `currentColor` for everything inside
    const wrapColor = (svg) => {
      const c = so('color');
      if (!c || !svg) return svg;
      return svg.replace('<g data-wfmu-theme="ph_chart_line">', `<g data-wfmu-theme="ph_chart_line"><g style="color:${c}">`).replace(/<\/g>\s*$/, '</g></g>');
    };
    cometSVG = wrapColor(cometSVG); pillarsSVG = wrapColor(pillarsSVG); stepsSVG = wrapColor(stepsSVG);
    ribbonSVG = wrapColor(ribbonSVG); lollipopSVG = wrapColor(lollipopSVG);

    const stepMs = cfg.hourly ? 3600000 : 86400000;
    const lastT = new Date(points[n - 1].datetime).getTime();
    const fmtLabel = (d) => cfg.hourly ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    const metaPts = points.map((p, i) => ({
      x: sx(i), y: sy(avgs[i]), label: fmtLabel(new Date(p.datetime)),
      avg: Math.round(avgs[i]), min: Math.round(mins[i]), max: Math.round(maxs[i]), vol: vols[i],
      prev: i > 0 ? Math.round(avgs[i - 1]) : null, forecast: false,
    }));
    forecast.forEach((x, i) => {
      metaPts.push({ x: sx(n + i), y: sy(x.avg), label: fmtLabel(new Date(lastT + (i + 1) * stepMs)), avg: x.avg, min: x.lower, max: x.upper, vol: null, prev: null, forecast: true });
    });

    // what sits under the data (band + volume) and which block draws the line, per style
    const baseLayers = (style === 'pillars' || style === 'lollipop') ? ''
      : style === 'ribbon' || style === 'trend' || style === 'trend_smooth' ? volBars
      : `<polygon points="${bandPts}" data-wfmu-theme="ph_chart_band" class="wfmu-band"/>
        ${volBars}`;
    const defaultLine = `${glowSVG}
      <path d="${linePath}" fill="none" ${lineAttrs} data-wfmu-theme="ph_chart_line" class="wfmu-line"/>`;
    const lineBlock = style === 'comet' ? cometSVG : style === 'steps' ? stepsSVG : style === 'ribbon' ? ribbonSVG
      : (style === 'trend' || style === 'trend_smooth') ? trendSVG : style === 'lollipop' ? lollipopSVG : style === 'pillars' ? '' : defaultLine;
    const html = `<svg viewBox="0 0 ${W} ${H}" class="wfmu-svg" preserveAspectRatio="none">
      ${defs}
      ${grid}${vGrid}
      <g clip-path="url(#${gid}-clip)">
        ${baseLayers}
        ${areaSVG}
        ${candlesSVG}
        ${pillarsSVG}
        ${forecastBandSVG}
      </g>
      ${lineBlock}
      ${forecastSVG}
      <line class="wfmu-axis-line" x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + cH}"/>
      <line class="wfmu-axis-line" x1="${padL}" y1="${padT + cH}" x2="${padL + cW}" y2="${padT + cH}"/>
      ${yLabels}${xLabels}
      <g class="wfmu-hover" style="display:none;pointer-events:none"><line class="wfmu-hover-line" x1="0" y1="${padT}" x2="0" y2="${padT + cH}"/><circle class="wfmu-hover-dot" r="3.6"/></g>
      <rect class="wfmu-hit-area" x="${padL}" y="${padT}" width="${cW}" height="${cH}" fill="transparent"/>
    </svg>`;
    return { html, meta: { W, padL, cW, total, pts: metaPts, rangeLabel: cfg.label } };
  }

  function attachChartTooltip(container, meta) {
    const svg = container.querySelector('svg');
    if (!svg || !meta) return;
    const hit = svg.querySelector('.wfmu-hit-area');
    const g = svg.querySelector('.wfmu-hover');
    if (!hit || !g) return;
    const vline = g.querySelector('line'), dot = g.querySelector('circle');
    hit.addEventListener('mousemove', (e) => {
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      const x = ((e.clientX - r.left) / r.width) * meta.W;
      let i = Math.round(((x - meta.padL) / meta.cW) * (meta.total - 1));
      i = Math.max(0, Math.min(meta.pts.length - 1, i));
      const p = meta.pts[i];
      vline.setAttribute('x1', p.x); vline.setAttribute('x2', p.x);
      dot.setAttribute('cx', p.x); dot.setAttribute('cy', p.y);
      g.style.display = '';
      const lines = [];
      if (p.forecast) {
        lines.push(`Predicted average: ${p.avg}p`);
        lines.push(`Likely range: ${p.min}p – ${p.max}p`);
        lines.push('Linear-trend estimate, not a guarantee.');
      } else {
        lines.push(`Average price: ${p.avg}p`);
        lines.push(`Low – high: ${p.min}p – ${p.max}p`);
        if (p.vol != null) lines.push(`Trades closed: ${p.vol}`);
        if (p.prev != null) { const d = p.avg - p.prev; lines.push(`Change vs previous: ${d > 0 ? '+' : ''}${d}p`); }
      }
      showTip(`${p.forecast ? 'Forecast · ' : ''}${p.label}`, lines.join('\n'), e.clientX, e.clientY);
    });
    hit.addEventListener('mouseleave', () => { g.style.display = 'none'; hideTip(); });
  }

  // Ducat icon (the gold ducat image supplied for this project, inlined so
  // it works in content scripts and extension pages without extra permissions).
  const DUCAT_IMG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAABoAAAAaCAYAAACpSkzOAAAGO0lEQVR4AaSUaWwTRxTH367XR7CDQ+ocFEggobRQ2kKhUFVFlKut+NBScUiID0UUUbUSlagq1NIPhQrohyKOiEuUopIQoOEM5CBAAwlOQi6HAAmxHceJY8fX2l5fG++ud6djFAVCCKHq6P/8dnbevJ9n3uyQ8B+b0XhVZ7pfkoOnEdheWqOCioqKZHr9n8nmsjJlQ9WJSbYHxl09ZtOpwiNb30PIpa6o+F1dVpanHI04KohiWnIDFvPpdo/+DB8J3wgx7vUB2vY+xPsvOTuaLggu/4UeQ+Oa/wVqrzmYnTkh7ReXw7qcAvaL/IJClbXzESPxDHe1tCLUqK9Y0ml6+EmIcW+11B1eigBG3M5nV0Rt37JsrudhUebUVBjbXKff43O0rr1Z3dRW19hq+XD2eC6JZBiBdccWzBlP91iNwXOlNXXqJPK12ppbR5bPTZuFENKc/WPz+1tWT0yCp9qzIOlCSfNnhYV/XT57bNO3F8pbHDsOlBT8fc2y/uT5+u+t3d2aEENPs5jNKVw0OP9SRfOxmnv+dYfyq/ccPaW/u+HLZUtKj288d7Lg+k/7ztmppzgwDPTA7C88curWOJOD23V0/8+LLhZX2mPB5lCvmy2fPn1mrTuihlaTD9Kz3nblTBBOIKSnb+pbus/n/zYxN3fq9gMnbiwqrzaex5AwtkE9C4K8zanOGRMEZ97xK+Ttm1fe1vCGbe72yr3jAMYkj9UIFEXhQkig1qhFnTLE3yu5tCGZe3DI3tn40c69hWolcrI/rEwyDRIGHoaBsiZMyd64etbrSiIi7thXjM6eKQA/bcsQAJRxrp8kIQ4ykgCKBDIYBtIdQGmNNWWKH3cXQofZJn69Zq528YfT5g3kH3TDQJ6Iakp6xvixnEjdZUJC8HptD6h1b6CcXAASRQCJHEiSBAhJoMJpMrJnQvMjH5isTFwU43qVSskjUvM6HhqiYaA+OqJDBEXqUtS1ggR+pZwAGYgEzk2IfARAigFBEICkOCQaSSAiWU1BYqkqGXFHJiPCngCnw2MKbIMaBrJYnQIX65fNyNGm4ORxlVKBt0kiIIoZIg8EiEAQGIQEiOE0UpwlkpJUCZCUopUrZTKZwu7wJP4F/qxwwICGgUydHrvTG+TT09MXYFByInGci4KEgBAlGU4oA4KUAQIFxDAJ9XsIUupPpKMUSs1SmunXtJr8PfgFLiv+HRA54AddvQWMhoeOrsxXVG+ox5CZKB4FNuQgWBwhIhkAQQGADKTHHkBg+/CWhkGIg2J6jnZ2p9XL17dF6nHQEA0D4dG+2wa6pM9FQ2oyRfA8DwEfTSAEBC+IwOHCxSWAxCoTKwqHWSLK4qXhiSq5BFXNXkMvDXW4O0TPA0F9O5t/t9XeNgbfyXj7IBrDFScAMWEe0QEO2JgEDmcfkmtAYnkRRXEff15g7Gai982ho5jgxTZEzwXhiI5ARNydolVFBEkOwSg3edpkzca8/Ib0+0Y3RFgBDpyoUpjs1DpLl3OZgJeYkqwCSk6etvvEi3j+MI0EAq2crJ2SleVRJamBF5Du44Wzf33nzYkLFfi4y+UKyEhVZq5duWSnWj3mXQkfjFkzc4XsSZOqMSFRTuyGakRQxV1GDEfC3PzZuWDuDToNj+gWXCZu/rz3YMXnn8IrqVrJamdsTQ+dxjTdOJQ9Xis2tHRzQ9M/6Y0IwgfWY3cFmyqq2noaW21nDBZuvccXO5U1MY1XUhIal5rRXHD53iaaEXZdvtbUXl1vbHN5g21PUg99GhGEw3iZPMk4Y+qrxFer5q/4bs30rD67J6+6qrqj+HKJz+22H/tm1RzThjXzNn4wJ0cnArLhe8MLI7QXgVBlg/NwUbnh9JXScm1N7R3fnBkpsUkZmkatVnX2rdwU9nxxrf9W5T+q4msNxmqDf5vLBfQIHHgRKDEnQMT5G71OxmPuCvndTJBg2YgH3wRmjy+AjDT0m6zOcKw/VouDO7AhbM/VaCDo8UG7mwEHvn2ybhs4741Gb9+t1lCsspnuWvwOZNg8osobgqrnZn/q5aggHOvqccPBLhdMBoBwnw+KnTRcc/mg9ZENcrpdUIZBt/HYC/UyIGB5KPWH4dJApl7sbdg4ZwDuB1nYD/D4IsduZP0LAAD//5h1UgcAAAAGSURBVAMArW8flHDQf2gAAAAASUVORK5CYII=';
  const DUCAT_IMG_FIXED = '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';
  const DUCAT_SVG = `<img class="wfmu-ducat-img" src="data:image/png;base64,${DUCAT_IMG_FIXED}" width="14" height="14" alt="ducat" style="vertical-align:-2px;display:inline-block">`;

  // ---- Vault status ---------------------------------------------------------------
  // "Vaulted ~N years/months/days ago" is measured from the item's estimated
  // vault date (warframestat.us `estimatedVaultDate`). No live API exists for
  // the current Prime Resurgence rotation, so the badge links to the wiki.
  let _vaultCache = null;
  // A Prime set is vaulted as a WHOLE, so every part (blueprint, neuroptics, chassis, barrel, ...) shows its SET's
  // status. The set is found by name, with no extra request (the vault map already holds one entry per set):
  //  1. the longest "<base>_set" entry whose base starts the part's slug
  //     ("ash_prime_chassis_blueprint" -> ash_prime_set; the old suffix list turned this into the non-existent
  //     "ash_prime_chassis_set", which is why only the set and the main blueprint showed a vault badge),
  //  2. else the "<name>_prime" stem, for sets with an extra word in their slug
  //     ("kavasa_prime_buckle" -> kavasa_prime_kubrow_collar_set).
  function findSetSlug(slug, data) {
    if (slug.endsWith('_set') && data[slug]) return slug;
    const keys = Object.keys(data).filter((k) => k.endsWith('_set'));
    let best = null, bestLen = -1;
    for (const key of keys) {
      const base = key.slice(0, -4);
      if ((slug === key || slug.startsWith(`${base}_`)) && base.length > bestLen) { best = key; bestLen = base.length; }
    }
    if (best) return best;
    const m = slug.match(/^(.*?_prime)(?:_|$)/);
    if (m) {
      const stem = `${m[1]}_`;
      const cands = keys.filter((k) => k.startsWith(stem)).sort((a, b) => a.length - b.length);
      if (cands.length) return cands[0];
    }
    return null;
  }
  function calcVaultStatusBase(slug, data) {
    if (!slug.includes('prime') || !data) return null;
    const setSlug = findSetSlug(slug, data);
    const entry = setSlug ? data[setSlug] : null;
    if (!entry) return null;

    if (!entry.vaulted) {
      return {
        vaulted: false, icon: '🔓', label: 'Unvaulted', suffix: '',
        title: 'Unvaulted',
        tooltip: 'Currently obtainable from relics / the Prime Resurgence-independent drop tables — not in the Prime Vault.\nClick to open the Prime Resurgence page on the wiki.',
      };
    }
    if (entry.estimatedVaultDate) {
      const d = new Date(entry.estimatedVaultDate);
      const days = Math.max(0, Math.round((Date.now() - d.getTime()) / DAY_MS));
      const months = Math.round(days / 30.44);
      const timeLabel = days < 30 ? `${days} day${days === 1 ? '' : 's'} ago`
        : months < 24 ? `${months} month${months === 1 ? '' : 's'} ago`
        : `${Math.round(months / 12)} years ago`;
      const long = months >= 6;
      return {
        vaulted: true, icon: '🔒', label: `Vaulted ~${timeLabel}`,
        suffix: '',
        title: 'Vaulted',
        tooltip: `Vaulted since about ${d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} (estimate, source: warframestat.us).\n${long ? 'Items absent 6+ months tend to stay vaulted for a while — price pressure may increase over time.' : 'Recently vaulted — prices often rise gradually after an item leaves the vault.'}\nClick to check the current Prime Resurgence rotation on the wiki.`,
      };
    }
    return {
      vaulted: true, icon: '🔒', label: 'Vaulted', suffix: '', title: 'Vaulted',
      tooltip: 'Currently in the Prime Vault (source: warframestat.us). No vault date is available for this item.\nClick to check the current Prime Resurgence rotation on the wiki.',
    };
  }
  // Vault status + (when the data is there) the Prime Resurgence info for the same set: result.rsg = { active, lines }.
  function calcVaultStatus(slug, data, resurgence) {
    const base = calcVaultStatusBase(slug, data);
    if (!base) return null;
    base.rsg = rsgInfo(findSetSlug(slug, data), resurgence);
    return base;
  }
  async function fetchVaultData() {
    if (_vaultCache) return _vaultCache;
    const { wfmuVaultData, wfmuVaultDataTs } = await storageGet(['wfmuVaultData', 'wfmuVaultDataTs']);
    if (wfmuVaultData && wfmuVaultDataTs) { _vaultCache = wfmuVaultData; return _vaultCache; }
    // Never download again on every page load: if a sync was attempted in the last 6 hours (even a failed one), wait.
    const syncState = await getDataSyncSettings();
    if (syncState.lastSyncAt && Date.now() - syncState.lastSyncAt < 6 * 60 * 60 * 1000) { _vaultCache = {}; return _vaultCache; }
    try { const { vaultData } = await runDataSync(); _vaultCache = vaultData; } catch { _vaultCache = {}; }
    return _vaultCache;
  }

  async function getElementToggles() {
    const { wfmuElementToggles } = await storageGet(['wfmuElementToggles']);
    return wfmuElementToggles || {};
  }
  async function setElementToggles(t) { await storageSet({ wfmuElementToggles: t }); }
  function isElementEnabled(toggles, id) { return toggles?.[id] !== false; }

  async function getCategoryToggles() {
    const { wfmuCategoryToggles } = await storageGet(['wfmuCategoryToggles']);
    return wfmuCategoryToggles || {};
  }
  async function setCategoryToggles(t) { await storageSet({ wfmuCategoryToggles: t }); }
  function isCategoryEnabled(toggles, category) { return toggles?.[category] !== false; }

  async function getVaultEnabled() {
    const { wfmuVaultEnabled } = await storageGet(['wfmuVaultEnabled']);
    return wfmuVaultEnabled !== false;
  }
  async function setVaultEnabled(v) { await storageSet({ wfmuVaultEnabled: v }); }

  async function getChartStyle() {
    const { wfmuChartStyle } = await storageGet(['wfmuChartStyle']);
    return wfmuChartStyle || 'trend_smooth';
  }
  async function setChartStyle(v) { await storageSet({ wfmuChartStyle: v }); }

  // ---- whisper builder --------------------------------------------------------
  function buildWhisper(seller, orderType, detailed = true, compact = false) {
    if (compact) {
      // short format: "/w NAME Hi! I WTB: "Item (R0)" - 12p, "Other(M)" - 10p \u2014 total 22p. (warframe.market)"
      const wt = orderType === 'sell' ? 'WTB' : 'WTS';
      const parts = seller.items.map((it) => `${whisperItemTextShort(it.name, it.order, detailed)} - ${it.price}p`).join(', ');
      if (seller.items.length === 1) return `/w ${wvUser(seller.userName)} Hi! I ${wt}: ${parts}. (warframe.market)`;
      return `/w ${wvUser(seller.userName)} Hi! I ${wt}: ${parts} \u2014 total ${seller.total}p. (warframe.market)`;
    }
    const verb = orderType === 'sell' ? 'buy' : 'sell';
    const parts = seller.items.map((it) => `${whisperItemText(it.name, it.order, detailed)} for ${it.price}p`).join(', ');
    // one item: exactly the site's own whisper; several items: every item with its own price, then the total
    if (seller.items.length === 1) return `/w ${wvUser(seller.userName)} Hi! I want to ${verb}: ${parts}. (warframe.market)`;
    return `/w ${wvUser(seller.userName)} Hi! I want to ${verb}: ${parts} \u2014 total ${seller.total}p. (warframe.market)`;
  }
  // ---- whisper length: the longest whisper that still counts as fine is 298 characters (spaces included): 297 and below show green, 298 plain, 299 and up red ----
  const WHISPER_LIMIT = 298;
  // Splits a whisper that is too long into parts that each fit. Rules: a part is never longer than the limit; nothing is cut in the
  // middle of a word (only at a space); the cut is preferably between two items (right after a comma) so an item name stays in one
  // piece. Every part after the first starts with "/w NAME " again, so each one is a whisper to the same player (without it the
  // text would go to whatever chat channel is open); that prefix counts towards the limit of its part.
  function splitWhisper(text, limit = WHISPER_LIMIT) {
    text = String(text);
    if (text.length <= limit) return [text];
    const m = /^\/w (?:"[^"]*"|\S+) /.exec(text);
    const prefix = m ? m[0] : '';
    const room = Math.max(20, limit - prefix.length); // characters of text that fit in one part next to the prefix
    let body = text.slice(prefix.length);
    const parts = [];
    while (body.length > room) {
      const win = body.slice(0, room + 1); // the part may end right before the space that follows its last word
      const comma = win.lastIndexOf(', ');
      let cut = comma >= room * 0.5 ? comma + 1 : win.lastIndexOf(' '); // after an item's comma if that leaves a reasonably full part, else at the last space
      if (cut <= 0) cut = room; // one single word longer than the room (item names never are): the only case where a word has to be cut
      parts.push(prefix + body.slice(0, cut).trimEnd());
      body = body.slice(cut).trimStart();
    }
    if (body) parts.push(prefix + body);
    return parts;
  }
  async function copyToClipboard(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
        return true;
      } catch { return false; }
    }
  }

  // ---- shared nav bar (bundle / trade flip / settings) ------------------------
  // ---- narrow-window sidebar -------------------------------------------------------------------------------------
  // When the window gets so narrow that the page could only fit ONE column next to its 300px sidebar, the sidebar slides
  // out of the way and is replaced by a thin bar (30px) stuck to the left edge: the three page icons at its top (the page
  // you are on highlighted) and the triple-arrow image in the middle. Pointing at the bar slides the sidebar out over the
  // page; leaving the sidebar (or the bar) closes it again. While it is open the bar sits on the sidebar's right edge and
  // its arrows point the other way, so a click on it closes the sidebar by hand. The layout itself (where the sidebar sits,
  // the page's margin) is plain CSS in each page's stylesheet, using the SAME breakpoint that is passed in here.
  const SB_ARROWS_URI = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAM9UlEQVR42u2ZXWxcx3XH/2dm7n7vkpKiuEZtwVVMwnACybHVJqitSBQshVXtuGghVmhlSrQc2W3coi+NlcrAcoHWldG39klurA86YotljUp2YMgmW5JVLKiB7ERSLDhyZFuVXTeiSO7uvft178ycPtxdckmRMpUGBQJoXnZf5t7f/8z/nDlzB7g1bo1bAwDAzPQrC87MsvFfMLNY6txtnG/Oo2358P+S5uXzMstZwczUfMYvQ4hq+S9+kWdklzJvgZXOclb8wuAee7eXuHq0zPWLFa4f+5A/vashYtHIZLPhC5/+5Ojeb10b+vG3JofGnr4yuCmEGVWLC2zMuzKw6ZnJoTefuTZ0as9/H93Tspo3b+Nr7I4xMxe5yszMLlcvfsyTdy4mYsNoVgHAk58MfvMvzAl+eiLPz5SO8dPX/qX+xAeHtywmogFPu3+ev3vP//xz7c+84/ynU6/wn1df491Xju79LPGLDUGgDdfgah8BT6AUOIh2ZJAY+Zgn7yQiM1/E5zd+kQHAGPtYvVwL/Frglwue1oF2ZCpxfNflgc056tLXw2wUABi1YLNMxiLelFuveVXjTZZ0pC35t09cOfrswvM+Q4CFvZRAQjHYCginiJKJINqZWkTEVaykcHVwgR3HMcaCIZRf16y1jclY7NUdl0IRe84ccJrzLmCCASCAvWQsyDKkBUljWFaLFa0yyf29l0MRG25ChBDg3gBBIYao1DBWQMoiXB1BpDOF+HUixrHRgJmMTLxQniielZlURBurmYTw69oGgY2JZCjixXVPBU2YIeoxWc6KgVU7hquT7mFneZvSFoFhIq2trBYr2skk9+/44Oiz4zchQqygtlM1+FsBKsUQE6EIoUrwdASxzuR8EUSM/n56+Y7fn6zVqptrXu2sSCeU1kYzSPj1wJrAxDgee3X7xYHNrTA55DiLfnp59eN9lUl3QLWnHMMcGIC0trJSLGvZntj/hx8MLFkEMbMiIv0JTz6YRPJ1BjJV1KyCFAZWZ5BWddQvTqLycAetuMLMkojMtnxeDvX0mG0XX1opo/FhGY+t9UtlTYIUW7bSUQJS1Eyl/o2hzt7hDTyqxqlLg5my6Kcc5WzPpaMD0eWpx+tTbgDAATOTFMZJJ1S94O4durv3hZl5iwlo7gFEpD/iyQfbrhNhZkRMYerhDrpjVgTn5RCFIjiSGFbx6NqgWNaQQrGxVkSUIClqulr/xr929g4/cOaA8/a6p4JQBChHZP/g0uCRSHuy15+eFQEhTCSdUH7B3ftK541FCAAgIs3M6i5a8VYRxa0ASjFEhYa2AkIVUdIRRDuXYfnI+y12GqKecCU6d094U5XNfiW0k9FGWyIR1LU1gY1RLPrqoxcGNr/dzAkizgGcZRavfOGPdlYL7oBsTzmmkRNGW1ktlbVoS+1/7GLDTqML22lmB5wVcdtbFZR/B6BSdCYnZIuI+Mj7/PGsiJ5QxIn7d09Upqub6+X6WUonldFW20ZO6MDERCLyavf5w1tmvD0jIiuOfWHHzuqUF4po5ITRVtaKFS3Tqf2Pvjfw7HjXwjlBC7UURKR/xj9/cBnaXrfgTA01KyGFhdVppJWP+sUCqgvmRPc7L60U6Xhop1JZkxCKrbXCadipWHvsxJd3vTk3J0I7bX3ve0ec9lRvUHADcMNOMznh7T1xb+8LG0ZH1XjXrJ2u60GaK3E33fbWNIpbW1eCIFQJrnYQ7cwgPtdOLStRcqub/Ur9rEgllDZ2xk5a2xilY8c3/2jhlXj9nh07awVvQGTSjmEEBjSzEiqT2r/lwvUrsWAT1SqimRPRRk4QSJVQ0hFEOtOILWinH9y/e6I4UdhSr9TPUiqutG6KCKzWJkap6PGuH313yzh16QfOHHBCEf2cZRZv3LNjZ63oDoi2FjsZI2ulspbp5P5NPzncmhNEn9WhNu2URuZ1nmMno9PIqDrqFz1MN6uTICLbtNND77y0MhKLDYt4dK12G3ZqVichar5bfuzkuiff3DCaVeNduTkldtO7Lx9RmVSvX3ADAhxmZhLCqHRC+UXvO+Nrdu7fMJpVtJQ2uyki1RBRR82KeSJqqG9ZTcsvZ5lFbp4IEY0Ny3h0beCWtaAwJ6ixT7BX/b2T6554I8tZkaOcbc2J9ecGBpz29OO6EJZYbpRYJ51UQdH99sm1O/+OlnpWaIpIInMCQKqGKgtIsjC6De2qhNJFg7bfWg2UGjbkpoj73nlpZTISHZHx6BpdLFsSQjRFkCRfl4P1p39z1w+b4ltX4sGzAwOqPf14MFW0RCSYwRCwKpWQplj+yyUdJFpzwoX7NQZPSyhYWCYIVUBBt6GtU8J9mIh4DGMSAJo58eP7d094QbDB92pnOBohbdkaIqEDHSAai7DEUwAwNtYvGi/kHPp5G+flW2t7e+vTpRcRjwlt2RgGGc3CL9etBv7qpvtvBbWKAYfBzAhPVwwGA9AIKgCwERv5ug2nbBI65USEBaxtFHAGiAjGUv1G79RGGGkJpnmYY4CYYBl2SStwhs84oYWubo8jeczApAJoAgRZcLAcy9UUpkZq+PTfssyCSJjmKWuop8c8cPLAKiSj/4FYZI1frbMBhDbWWsdxfLdSMAH+AQwaH4NtHju3DQ2JIeoxX3778CHRnvwT36tYw5DGMhsiwxFHaMN/TUuBX0frgp/y5PYkEoMaPgfQJCHJwOhlWK48uGMeqo9+CZ8v8zz/33vywCqVSowIx+kwXsWQlJKtNSLqSAaKXAu6z3+17zQ4K9BIYqCfQDm75oeHD6n29K6gUNIEUs0+SWaSyhTc75z7St9+sTT4q9sTSAz6CDiAgYAkDaPbG/AFlB/5Et3mZQEiIm5G/t6TB1aJRHKEldPhe1VtSUqtrWXHkcai6LuV7vNf7Tu9YTSrZuCHegQoZ7/4n0cOUia1qzblBpZJhZEXBsmE8gvuc+e+0nfjMjoXPjUYIOAAAclG5WnHCuXBHSuh/Mh9dHu5uQcgn5fo6TGrhw+siixrRL5cbbTZ1ohIRIJQ5ErQ/d76vtMzrUH4tYJAZO85dfiQXJbapae9gKjZoZKRqaTSpfK+n/72rucb84y6EfwFvro9jtSgP882s/AfPHIf3TcLz3kJCuFlW3yElerwvYomIsXaWhF1pLFctPVq98/W71kQvuP0oYNIJ3fVp9wQ3oa2EcmE8gul595/aPfz4cYX9kPqRvBJpBq2uR7eRXkufH4WnjLx0DZutbn7GhEJbaMr1e7LXQvD/8apIweRTPTVp72A0AKfSCi/6O378KHdz89v5mgx+KZtNAJqblizCfvhgpG/ffjAqkgyPkIRp8NWqpoau66IOoKBIqohPEZHFWbgw4Rd9YNDB2Um1WcKc20jUkllS96+y1974nmMZhW6ciYspPOauSb8+Tm28YkgGpFfrlyUxq+Dz8/Cy0R8xDqqI/Aq2oKUNsawo4S2XNSlBeCHhgQoZ3/95KGDSCX7/Gk3sMyOMZYNYDiRUP4M/KhCV063ws9YqNEqBOf56vYkkoM+6qytJiFkC7w7VkH1evieEJ7jIbx1K4aEVGysoYgjLaNoyrXuq1v2nA4j2BL5npz5tfEmfGvkhaFEQplSed+nG5uRX/hIOXOoP89XtyeQHAwQsIEGQQieKZXeWBWVBavNsuEDq5xYfIQc1WG9qoYUCsZaijoCQBHVJnyrbULPf27s0EGZTvbZojd7HpZhwrJb3nd1UzPyix/qBRHpczzZk0Dqn0LbBAQIETZpi8Bns6IJT5HoiJGyI3Ar2hApY4yxESUMc1G78yMPQn8/gcgu+/eDB5FK9gXTbmCYHWOZDcjYeFwFrrskeACgczzxxzHEBgwM5tb55cqDO17HR787xzbZrEB/Py8befFOltFRRJzVXK4YSCmbkWegaCv1bndrS+QBoPFxNzN85yHZnu6dE3khDKUSynrevtLDTy4JvpHE9PcWLAIEEBBkoHVbw/N1VOfCh52aABH7Rj1r08nVulz1DUlpjDU24gjNi8Dn8xKUs4k37tiCTLo3mC4HhuEYCzYQxiYSSpduDr4hgNsD+JoBNrB+E/4KPpprm+aYaHzcBe7QfqANg42xgVGO1IyiqS4ADwAr3218g6K7tLEw1lpjrTEMY5NxZQruc96WJ5sJa5b8bZSB763ACpVASq7E5yIuvLEA1Ue+Pj/y84YxdlCTVCYajZp0yjGMQuCWu6sLwQNA2GmSVfSm9ipVk05GTTQmTTqpdKG8r7L1m3+zWKm84fgJc+Q8T377EleOvcvF3Cn+r/hn3tI0blnEay/2ipGBE3L4yKBz/B/XAAAa9weL3IwIAFCvvbheDB/5vhg+PCa+/91dMxb7f73w4wVuU5ZyVbTQs7P/hysmZqZRHlV5ZjnKrG7qtjKfl2AW4e9NQDALMAtks+KXGvlb49a4NX71xv8Cda+k5YA6c+QAAAAASUVORK5CYII=';
  const SB_PAGES = [
    { id: 'settings', label: 'Settings', icon: '⚙️', file: 'settings.html' },
    { id: 'bundle', label: 'Bundle Finder', icon: '🎒', file: 'bundle.html' },
    { id: 'tradeflip', label: 'Trade Flip', icon: '💱', file: 'tradeflip.html' },
  ];
  function initSidebarCollapse(opts) {
    const sb = opts && opts.sidebar;
    if (!sb || typeof document === 'undefined' || sb.dataset.wfmuSbInit) return;
    sb.dataset.wfmuSbInit = '1';
    const root = document.documentElement;
    const mq = window.matchMedia(`(max-width: ${opts.breakpoint}px)`);
    sb.classList.add('wfmu-sb');
    const handle = document.createElement('div');
    handle.className = 'wfmu-sb-handle';
    handle.innerHTML = `<div class="wfmu-sb-h-nav">${SB_PAGES.map((p) => `<a class="wfmu-sb-h-link${p.id === opts.page ? ' wfmu-sb-h-active' : ''}" href="${p.file}"${tipAttr(p.label, p.id === opts.page ? 'You are on this page.' : `Open ${p.label}`)}>${p.icon}</a>`).join('')}</div>`
      + `<button type="button" class="wfmu-sb-h-toggle" aria-label="Open or close the sidebar"><img src="${SB_ARROWS_URI}" alt="" draggable="false"></button>`;
    document.body.appendChild(handle);
    let open = false, lock = false, timer = null;
    // the bar's page icons sit exactly where the sidebar's own page links are (same row top, same height, same icon size), whatever the page
    // puts above them; measured from the real links, so it also follows themed sizes
    const alignIcons = () => {
      try {
        const navBox = handle.querySelector('.wfmu-sb-h-nav');
        const sbTop = sb.getBoundingClientRect().top - sb.scrollTop;
        let bottom = 0;
        handle.querySelectorAll('.wfmu-sb-h-link').forEach((mine) => {
          const real = Array.from(sb.querySelectorAll('a.wfmu-nav-icon-side')).find((a) => (a.getAttribute('href') || '') === mine.getAttribute('href'));
          if (!real) return;
          const r = real.getBoundingClientRect();
          if (!r.height) return;
          const ic = real.querySelector('.wfmu-nav-ic');
          mine.style.top = `${Math.round(r.top - sbTop)}px`;
          mine.style.height = `${Math.round(r.height)}px`;
          if (ic) mine.style.fontSize = getComputedStyle(ic).fontSize;
          bottom = Math.max(bottom, Math.round(r.top - sbTop + r.height));
        });
        if (bottom) navBox.style.height = `${bottom + 10}px`;
      } catch { /* the default stacked layout stays */ }
    };
    const setOpen = (v) => {
      open = v;
      root.classList.toggle('wfmu-sb-open', v);
      if (v) root.style.setProperty('--wfmu-sb-w', `${sb.offsetWidth || 300}px`);
    };
    const sync = () => { root.classList.toggle('wfmu-sb-narrow', mq.matches); if (!mq.matches) { setOpen(false); lock = false; } };
    const pointerIn = () => sb.matches(':hover') || handle.matches(':hover');
    const enter = () => { clearTimeout(timer); if (mq.matches && !lock) setOpen(true); };
    const leave = () => { clearTimeout(timer); timer = setTimeout(() => { if (!pointerIn()) setOpen(false); }, 160); };
    sb.addEventListener('mouseenter', enter); sb.addEventListener('mouseleave', leave);
    // The icon strip (the icons AND the small gaps around them) never opens the sidebar. Opening also needs a short hover intent (140 ms on a
    // part that is not the strip): the cursor on its way to an icon usually brushes the bar's edge first, and that touch alone must not open anything.
    let overNav = false, intentTimer = null;
    const stopIntent = () => { clearTimeout(intentTimer); intentTimer = null; };
    handle.addEventListener('mouseover', (e) => {
      overNav = !!e.target.closest('.wfmu-sb-h-nav');
      if (overNav) { stopIntent(); return; }
      if (open || intentTimer) return;
      intentTimer = setTimeout(() => { intentTimer = null; if (!overNav && handle.matches(':hover')) enter(); }, 140);
    });
    handle.addEventListener('mouseenter', alignIcons);
    handle.addEventListener('mouseleave', () => { stopIntent(); lock = false; leave(); });
    handle.querySelector('.wfmu-sb-h-toggle').addEventListener('click', () => {
      if (open) { setOpen(false); lock = true; } else { lock = false; setOpen(true); }
    });
    // a tap / click anywhere else closes it too (touch screens have no hover)
    document.addEventListener('pointerdown', (e) => { if (open && !sb.contains(e.target) && !handle.contains(e.target)) setOpen(false); }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) setOpen(false); });
    mq.addEventListener('change', sync);
    sync();
    window.addEventListener('resize', alignIcons); window.addEventListener('load', alignIcons);
    [0, 400, 1500].forEach((ms) => setTimeout(alignIcons, ms));
    return { handle, setOpen, isOpen: () => open };
  }

  // ---- shared nav bar (bundle / trade flip / settings) ------------------------
  function renderNavBar(activePage, mode) {
    const pages = [
      { id: 'settings', label: 'Settings', icon: '⚙️', file: 'settings.html' },
      { id: 'bundle', label: 'Bundle Finder', icon: '🎒', file: 'bundle.html' },
      { id: 'tradeflip', label: 'Trade Flip', icon: '💱', file: 'tradeflip.html' },
    ];
    if (mode === 'sidebar') {
      const links = pages.map((p) =>
        `<a class="wfmu-nav-icon-side${p.id === activePage ? ' wfmu-nav-side-active' : ''}" data-wfmu-theme="nav_icon" href="${p.file}" title="${p.label}"><span class="wfmu-nav-ic">${p.icon}</span><span class="wfmu-nav-lbl">${p.label}</span></a>`
      ).join('');
      return `<div class="wfmu-nav-side-group" data-wfmu-theme="nav_bar">${links}</div>`;
    }
    const btns = pages.filter((p) => p.id !== activePage).map((p) =>
      `<a class="wfmu-nav-icon" data-wfmu-theme="nav_icon" href="${p.file}"${tipAttr(p.label, `Open ${p.label}`)}>${p.icon}</a>`
    ).join('');
    return `<nav class="wfmu-nav-bar" data-wfmu-theme="nav_bar">${btns}</nav>`;
  }

  global.WFMU_SHARED = {
    esc, fmt, sleep, firstDefined, profileUrl, itemUrl, slugToName,
    storageGet, storageSet, onStorageChanged, isExtensionContextValid,
    getWatchlist, setWatchlist, addToWatchlist, removeFromWatchlist,
    getTheme, setTheme,
    getWidgetPosition, setWidgetPosition, getWidgetCollapsed, setWidgetCollapsed,
    getTradeFlipSettings, setTradeFlipSettings, getTradeFlipLists, setTradeFlipLists,
    fetchStats, fetchItemV2, fetchPartInfo, fetchItemParts, fetchLatestAvgPrice, fetchAllItems, fetchWfmItemList, fetchOrders,
    fetchMyOrders, fetchMyUsername, profileNameFromUrl, UPDATER_BEHAVIOR_DEFAULTS, UPDATER_STATUS_COLOR_DEFAULTS, resolveOrderNames, relistOrder, orderMatchesScope,
    getUpdaterSettings, setUpdaterSettings, getUpdaterSchedule, setUpdaterSchedule,
    UNIT_SECONDS, minScheduleSeconds, formatInterval,
    getUpdaterMode, setUpdaterMode, getUpdaterStats, setUpdaterStats,
    getUpdaterStatusColors, setUpdaterStatusColors,
    appendUpdaterLogs, getUpdaterLogs, clearUpdaterLogs, finishInterruptedRun, INTERRUPT_WHY, noteSchedule,
    getPrimeCatalog, filterPrimeCatalog, runDataSync, getDataSyncSettings, setDataSyncSettings,
    calcForecast, calcSignal, calcVolatility, calcLiquidity, calcBestHour, calcRollingStats,
    splitByRank, resolveDefaultRank, rankLabel,
    CHART_RANGES, CHART_RANGE_ORDER, buildChart, attachChartTooltip,
    tipAttr, showTip, hideTip, initTips,
    buildWhisper, splitWhisper, WHISPER_LIMIT, copyToClipboard, renderNavBar, initSidebarCollapse, DUCAT_SVG, whisperItemText, orderExtrasText, orderDetailParts, rankTier, getBundleSettings, setBundleSettings, getCrossplay, setCrossplay, CROSSPLAY_DEFAULT, XPLAT_LOGO_URI, PLATFORM_NAMES,
    relativeTime, pickBestOfflineSell, pickTopOfflineSells, pickTopLiveOrder, buildQuickWhisper, calcTrend, getMiniFlipThreshold, setMiniFlipThreshold,
    getChartStyle, setChartStyle, getChartOpts, setChartOpts, CHART_STYLE_OPTS, getDim, setDim, applyDim, getScrollTrack, setScrollTrack, getGlowIntensity, setGlowIntensity, glowVars, applyGlow, fuzzyMatch, fuzzySearch, fuzzyHighlight, attachAutocomplete,
    fetchVaultData, fetchResurgence, fetchBaro, baroInfo, baroIconUrl, calcVaultStatus, getVaultEnabled, setVaultEnabled,
    getCategoryToggles, setCategoryToggles, isCategoryEnabled,
    getElementToggles, setElementToggles, isElementEnabled,
    REQUEST_DELAY_MS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
