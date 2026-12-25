(function () {
  'use strict';
  const S = window.WFMU_SHARED;
  const T = window.WFMU_THEME;
  let theme, watchlist = [], itemIndex = [], itemOrdersCache = new Map();
  let bundleSettings = { columns: 2, maxPerSeller: 50 };
  let crossplayOn = true; // Settings > General > Misc > Cross-platform: Bundle Finder
  let elementToggles = {};

  const el = (id) => document.getElementById(id);
  const WARN_NODE = T.FLAT_NODES.find((n) => n.id === 'bf_warn_dialog');
  // The character count line of the copy button's hover card: green under the chat limit, plain AT the limit, red over it
  // (the two colours are on the Copy whisper button card in Settings).
  function countLine(len) {
    const st = (theme && theme.bf_copy_btn) || {};
    const hex = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : d);
    const lim = S.WHISPER_LIMIT;
    if (len > lim) return `\u00a7>${hex(st.countOverColor, '#ff6b6b')} ${len} characters (over the ${lim} limit)`;
    if (len === lim) return `\u00a7>${len} characters (the limit)`;
    return `\u00a7>${hex(st.countOkColor, '#4ade80')} ${len} characters`;
  }
  // The warning shown before a whisper that is too long for the chat is copied: how to split it into parts that fit (never in the
  // middle of a word), and OK = copy the whole whisper anyway. Resolves true on OK, false on Cancel / Esc / a click outside.
  function showWhisperWarning(text) {
    return new Promise((resolve) => {
      const parts = S.splitWhisper(text);
      const lim = S.WHISPER_LIMIT;
      const overlay = document.createElement('div');
      overlay.className = 'bf-warn-overlay';
      overlay.innerHTML = `
        <div class="bf-warn-card" role="dialog" aria-modal="true" aria-labelledby="bf-warn-title" data-wfmu-theme="bf_warn_dialog">
          <h3 id="bf-warn-title">\u26a0 This whisper is too long for the Warframe chat</h3>
          <p>It has <b>${text.length}</b> characters (spaces included), but the chat only takes <b>${lim}</b>. You may have to split it into <b>${parts.length}</b> parts.</p>
          <p>You may split it like this \u2014 copy and send the parts one after the other:</p>
          <div class="bf-warn-parts">${parts.map((p, i) => `<div class="bf-warn-part"><div class="bf-warn-part-head"><span>Part ${i + 1} of ${parts.length} \u00b7 ${p.length} characters</span><button type="button" class="wfmu-btn bf-warn-copy" data-i="${i}">\u29c9 Copy part ${i + 1}</button></div><div class="bf-warn-part-text">${S.esc(p)}</div></div>`).join('')}</div>
          <p class="bf-warn-note">Nothing is cut in the middle of a word. Every part after the first starts with the /w and the player's name again, so each one is sent to that player as a whisper.</p>
          <p class="bf-warn-ask">Press OK to copy the full whisper anyway.</p>
          <div class="bf-warn-actions"><button type="button" class="wfmu-btn bf-warn-ok">OK</button><button type="button" class="wfmu-btn bf-warn-cancel">Cancel</button></div>
        </div>`;
      document.body.appendChild(overlay);
      T.applyThemeToRoot(overlay, theme, elementToggles);
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(false); } };
      const close = (v) => { document.removeEventListener('keydown', onKey, true); overlay.remove(); resolve(v); };
      document.addEventListener('keydown', onKey, true);
      overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(false); });
      overlay.querySelector('.bf-warn-ok').addEventListener('click', () => close(true));
      overlay.querySelector('.bf-warn-cancel').addEventListener('click', () => close(false));
      overlay.querySelectorAll('.bf-warn-copy').forEach((b) => b.addEventListener('click', async () => {
        const i = Number(b.dataset.i);
        let ok = false;
        try { ok = await S.copyToClipboard(parts[i]); } catch (err) { console.error('[WFM Utility] copy failed:', err); }
        const orig = `\u29c9 Copy part ${i + 1}`;
        b.textContent = ok ? '\u2713 Copied!' : '\u2717 Copy failed';
        setTimeout(() => { b.textContent = orig; }, 1500);
      }));
      overlay.querySelector('.bf-warn-ok').focus();
    });
  }
  // deal cards fill a grid left to right, then top to bottom; the column count is Settings > General > Bundle Finder
  function applyColumns() {
    const res = el('bf-results');
    const cols = Math.min(4, Math.max(1, Number(bundleSettings.columns) || 2));
    res.style.setProperty('--bf-cols', String(cols));
    res.dataset.cols = String(cols);
  }
  function selectedItems() { return watchlist.filter((w) => w.selected !== false); }

  // ---- rank boxes ------------------------------------------------------------------
  // maxRank per item comes from the cached item list; if that has not loaded (yet) the highest rank seen in the item's
  // own orders is used instead.
  const maxRankBySlug = new Map();
  const CHIP_NODE = T.FLAT_NODES.find((n) => n.id === 'bf_rank_chip');
  function indexMaxRanks() { maxRankBySlug.clear(); itemIndex.forEach((it) => { if (typeof it.maxRank === 'number') maxRankBySlug.set(it.slug, it.maxRank); }); }
  function maxRankFor(slug) {
    const known = maxRankBySlug.get(slug);
    if (typeof known === 'number') return known;
    let m = null;
    (itemOrdersCache.get(slug) || []).forEach((o) => { if (typeof o.rank === 'number' && (m === null || o.rank > m)) m = o.rank; });
    return m;
  }
  // card layout that depends on settings: the rank box space (kept / dropped on cards without any rank), the box's
  // font size (the space follows it) and the colour of the thin lines between rows. Cheap, so it also runs on every
  // theme or toggle change without re-rendering the cards.
  function applyRowLayout() {
    const st = (theme && theme.bf_rank_chip) || {};
    const enabled = T.isNodeEffectivelyEnabled(CHIP_NODE, elementToggles);
    const keep = (st.keepIndent ?? true) !== false;
    const fs = Number(st.fontScale);
    const ws = Number(st.widthScale);
    const results = el('bf-results');
    results.style.setProperty('--bf-chip-fs', String(isFinite(fs) && fs >= 0 ? fs : 1));
    results.style.setProperty('--bf-chip-ws', String(isFinite(ws) && ws >= 0 ? Math.min(3, ws) : 1)); // the rank box's Width setting: the space it sits in follows it
    results.style.setProperty('--bf-row-line', T.hexToRgbaStr((theme && theme.bf_deal_row && theme.bf_deal_row.borderColor) || 'rgba(255,255,255,0.28)', 1));
    results.style.setProperty('--bf-xplat-logo', `url("${S.XPLAT_LOGO_URI}")`); // the cross-platform logo (a mask, coloured by Settings)
    results.querySelectorAll('.bf-deal-card').forEach((c) => c.classList.toggle('bf-no-slot', !enabled || (!keep && !c.dataset.hasRank)));
  }

  // Item 10 (this round): reads the tree's own group toggles (bf_group /
  // bf_buttons_group / bf_dealcards_group) instead of the old flat
  // category-string toggles, which no longer correspond to anything in the
  // rebuilt Settings UI.
  function applyCategoryToggles() {
    const sidebarOn = T.isNodeEffectivelyEnabled({ id: 'bf_group', parents: [] }, elementToggles);
    const buttonsOn = T.isNodeEffectivelyEnabled({ id: 'bf_buttons_group', parents: ['bf_group'] }, elementToggles);
    const cardsOn = T.isNodeEffectivelyEnabled({ id: 'bf_dealcards_group', parents: ['bf_group'] }, elementToggles);
    // the navigation at the top of the sidebar always stays, so you can never lock yourself out of the other pages
    document.querySelectorAll('.bf-sidebar > :not(#bf-side-nav-pages)').forEach((n) => { n.style.display = sidebarOn ? '' : 'none'; });
    document.querySelectorAll('.bf-btn-row').forEach((row) => { row.style.display = buttonsOn ? '' : 'none'; });
    el('bf-results').style.display = cardsOn ? '' : 'none';
  }

  async function refreshFromStorage() { watchlist = await S.getWatchlist(); }

  function renderWLList() {
    const listEl = el('bf-watchlist');
    el('bf-count').textContent = watchlist.length;
    listEl.innerHTML = '';
    for (const w of watchlist) {
      const li = document.createElement('li');
      li.dataset.slug = w.slug;
      li.setAttribute('data-wfmu-theme', 'bf_sidebar_row');
      li.innerHTML = `
        <label class="bf-wl-row">
          <input type="checkbox" class="bf-wl-select" ${w.selected !== false ? 'checked' : ''}>
          <span><a class="bf-wl-name" href="${S.itemUrl(w.slug)}" target="_blank" rel="noopener">${S.esc(w.name)}</a><br><span class="bf-wl-price">${w.lastPrice != null ? w.lastPrice + 'p' : '—'}</span></span>
        </label>
        <button class="bf-wl-remove">✕</button>`;
      li.querySelector('.bf-wl-name').addEventListener('click', (e) => e.stopPropagation());
      li.querySelector('.bf-wl-select').addEventListener('change', async (e) => {
        w.selected = e.target.checked;
        await S.setWatchlist(watchlist);
        updateThresholdOptions();
      });
      li.querySelector('.bf-wl-remove').addEventListener('click', async () => {
        watchlist = watchlist.filter((x) => x.slug !== w.slug);
        await S.setWatchlist(watchlist);
        renderWLList(); updateThresholdOptions();
      });
      listEl.appendChild(li);
    }
    T.applyThemeToRoot(document.body, theme, elementToggles);
  }

  // Threshold dropdown. Normal: "N+" = sellers holding at least N of the selected items (the top entry "all N" = every one).
  // With the Exact tick the list is plain numbers and only deals with exactly that many items are shown.
  function updateThresholdOptions() {
    const sel = el('bf-threshold');
    const prevN = Number(sel.dataset.n) || 0, prevVal = Number(sel.value) || 0;
    const exact = el('bf-exact').checked;
    sel.innerHTML = '';
    const n = selectedItems().length;
    sel.dataset.n = String(n);
    if (n < 2) return;
    const lo = exact ? 1 : 2;
    for (let k = n; k >= lo; k--) {
      const opt = document.createElement('option');
      opt.value = k; opt.textContent = exact ? String(k) : (k === n ? `all ${k}` : `${k}+`);
      sel.appendChild(opt);
    }
    // the number you picked stays picked (4+ becomes 4 when Exact is ticked); a pick of "all" follows the new item count
    if (prevVal && prevVal < prevN && prevVal >= lo && prevVal <= n) sel.value = String(prevVal);
  }

  // ---- search box: fuzzy matching, first match pre-selected (Enter or a click elsewhere adds it) ----
  async function addItem(item) {
    watchlist = await S.addToWatchlist(item.slug, item.name, null);
    renderWLList(); updateThresholdOptions();
    // a new item is added at the end: scroll the list down to it, so you see what you just added
    const listEl = el('bf-watchlist');
    const li = listEl.querySelector(`li[data-slug="${CSS.escape(item.slug)}"]`);
    if (li === listEl.lastElementChild) listEl.scrollTop = listEl.scrollHeight;
    else if (li) li.scrollIntoView({ block: 'nearest' });
  }

  function wireSearchBox() {
    S.attachAutocomplete({ input: el('bf-item-search'), box: el('bf-suggest-box'), getItems: () => itemIndex, onPick: addItem });
  }

  // ---- search / refresh / reset ----
  async function runFetch({ forceRefetch }) {
    const items = selectedItems();
    const summary = el('bf-summary');
    if (items.length < 2) { summary.textContent = 'Select 2+ items in your watchlist.'; return; }
    el('bf-search-btn').disabled = true; el('bf-refresh-btn').disabled = true;
    const status = el('bf-status');
    crossplayOn = (await S.getCrossplay()).bundle; // Settings > General > Misc
    try {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!forceRefetch && itemOrdersCache.has(item.slug)) continue;
        status.textContent = `Fetching ${item.name} (${i + 1}/${items.length})…`;
        const orders = await S.fetchOrders(item.slug, { platform: el('bf-platform').value, crossplay: crossplayOn });
        itemOrdersCache.set(item.slug, orders);
        await S.sleep(S.REQUEST_DELAY_MS);
      }
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
      el('bf-search-btn').disabled = false; el('bf-refresh-btn').disabled = false;
      return;
    }
    status.textContent = '';
    el('bf-search-btn').disabled = false; el('bf-refresh-btn').disabled = false;
    computeAndRenderDeals();
  }

  function computeAndRenderDeals() {
    const items = selectedItems();
    const summary = el('bf-summary');
    const resultsEl = el('bf-results');
    if (items.length < 2) { summary.textContent = 'Select 2+ items in your watchlist.'; return; }
    const missing = items.filter((w) => !itemOrdersCache.has(w.slug));
    if (missing.length) { summary.textContent = 'Click Search or Refresh to load bundle deals.'; return; }

    const orderType = el('bf-order-type').value;
    const wantedStatuses = Array.from(document.querySelectorAll('.bf-status-chk')).filter((c) => c.checked).map((c) => c.value);
    if (!wantedStatuses.length) { summary.textContent = 'Select at least one status.'; return; }

    const sellers = new Map();
    // every DIFFERENT listing a seller has of an item is kept (another rank, size, star count or bundle size is a different
    // thing to buy); only listings that are identical in all of those keep just the cheapest
    const variantKey = (o) => [o.rank, o.subtype, o.cyanStars, o.amberStars, o.perTrade].map((v) => (v === undefined || v === null ? '' : v)).join(':');
    items.forEach((item, itemPos) => {
      const orders = itemOrdersCache.get(item.slug) || [];
      let lowest = null;
      for (const o of orders) {
        if (o.type !== orderType || o.visible === false || typeof o.platinum !== 'number') continue;
        if (orderType === 'sell' && (lowest === null || o.platinum < lowest)) lowest = o.platinum;
        if (orderType === 'buy' && (lowest === null || o.platinum > lowest)) lowest = o.platinum;
        if (!wantedStatuses.includes(o.status)) continue;
        if (!sellers.has(o.userId)) sellers.set(o.userId, { userName: o.userName, status: o.status, reputation: o.reputation, lastSeen: o.lastSeen, platform: o.platform, items: new Map() });
        const s = sellers.get(o.userId);
        s.status = o.status; s.reputation = o.reputation ?? s.reputation; s.lastSeen = o.lastSeen ?? s.lastSeen;
        const key = `${item.slug}|${variantKey(o)}`;
        const ex = s.items.get(key);
        if (ex === undefined || (orderType === 'sell' && o.platinum < ex.price) || (orderType === 'buy' && o.platinum > ex.price)) {
          s.items.set(key, { name: item.name, slug: item.slug, price: o.platinum, order: o, itemPos });
        }
      }
      item.lastPrice = lowest;
    });
    S.setWatchlist(watchlist);
    renderWLList();

    const threshold = Number(el('bf-threshold').value) || items.length;
    const exact = el('bf-exact').checked; // Exact: only deals with exactly `threshold` different items
    // Every seller can make several DIFFERENT bundles out of the same items when they list an item in more than one version
    // (another rank, size, star count …): one deal per combination, with exactly one version of each item, so a deal never
    // holds more rows than the items you searched for. A seller with R0 for 10p and R10 for 100p of the same item gets a cheap
    // deal with the R0 and a dearer one with the R10. Combinations are built cheapest first (dearest first when selling) and
    // each seller is limited to Settings > General > Bundle Finder > deals per seller.
    const maxPer = Math.max(1, Number(bundleSettings.maxPerSeller) || 50);
    const cmp = orderType === 'sell' ? (a, b) => a - b : (a, b) => b - a;
    let list = [], sellerCount = 0, possible = 0;
    for (const [userId, s] of sellers.entries()) {
      const byItem = new Map();
      for (const row of s.items.values()) { if (!byItem.has(row.slug)) byItem.set(row.slug, []); byItem.get(row.slug).push(row); }
      if (exact ? byItem.size !== threshold : byItem.size < threshold) continue; // the threshold counts different ITEMS (Exact: exactly that many)
      const groups = Array.from(byItem.values()).map((g) => g.sort((a, b) => cmp(a.price, b.price))).sort((a, b) => a[0].itemPos - b[0].itemPos);
      let combos = [{ total: 0, rows: [] }];
      for (const g of groups) {
        const next = [];
        for (const c of combos) for (const row of g) next.push({ total: c.total + row.price, rows: c.rows.concat(row) });
        next.sort((a, b) => cmp(a.total, b.total));
        combos = next.slice(0, maxPer); // keeping only the best partial sums keeps the final best ones exact (totals just add up)
      }
      const all = groups.reduce((p, g) => p * g.length, 1);
      possible += all;
      sellerCount++;
      combos.forEach((c, i) => list.push({ userId, userName: s.userName, status: s.status, reputation: s.reputation, lastSeen: s.lastSeen, platform: s.platform, items: c.rows, distinct: byItem.size, total: c.total, option: i + 1, options: all }));
    }
    list.sort((a, b) => cmp(a.total, b.total));
    const CAP = 1000; // computing a thousand deals is cheap; only the cards on screen are built (see renderDealResults), so the page stays light
    const truncated = list.length > CAP || list.length < possible;
    if (list.length > CAP) list = list.slice(0, CAP);
    summary.textContent = `${list.length} deal${list.length === 1 ? '' : 's'} from ${sellerCount} seller${sellerCount === 1 ? '' : 's'} holding ${exact ? 'exactly ' : ''}${threshold}${exact ? '' : '+'} of your ${items.length} selected items${truncated ? ` (cheapest first; ${possible} combinations possible, at most ${maxPer} shown per seller)` : ''}`;
    renderDealResults(resultsEl, list, orderType);
  }

  let moreObserver = null;
  function renderDealResults(container, list, orderType) {
    if (moreObserver) { moreObserver.disconnect(); moreObserver = null; }
    container.innerHTML = '';
    if (!list.length) { container.innerHTML = '<div class="wfmu-empty">No sellers currently match.</div>'; return; }
    const selectedPlatform = el('bf-platform').value;
    const buildCard = (s) => {
      const card = document.createElement('div');
      card.className = 'bf-deal-card';
      card.setAttribute('data-wfmu-theme', 'bf_deal_card');
      const statusLabel = s.status === 'ingame' ? 'IN-GAME' : s.status === 'online' ? 'ONLINE' : 'OFFLINE';
      const badgeThemeId = s.status === 'ingame' ? 'bf_deal_badge_ingame' : s.status === 'online' ? 'bf_deal_badge_online' : 'bf_deal_badge_offline';
      const repStr = s.reputation != null ? `<span style="color:#f4c542">★${s.reputation}</span>` : '';
      const seen = s.status === 'offline' ? S.relativeTime(s.lastSeen) : null;
      const anyRank = s.items.some((it) => S.orderDetailParts(it.order).rank != null);
      if (anyRank) card.dataset.hasRank = '1';
      const rowsHTML = s.items.map((it) => {
        const o = it.order || {};
        const d = S.orderDetailParts(o);
        const max = maxRankFor(it.slug);
        const tier = d.rank != null ? S.rankTier(d.rank, max) : null;
        // the coloured box carries the rank (R0, R3 …); an item without a rank keeps only the empty space, so the names line up
        const chip = tier ? `<span class="bf-rank-chip" data-wfmu-theme="bf_rank_chip" data-tier="${tier}"${S.tipAttr(`Rank ${d.rank}${max != null ? ` of ${max}` : ''}`, 'This seller\'s order is for this rank of the item.')}>R${d.rank}</span>` : '';
        // size / quantity per trade / cyan + amber stars / relic refinement / blueprint-crafted … go right after the name
        const extras = S.orderExtrasText(o, false);
        return `<div class="bf-deal-item-row" data-wfmu-theme="bf_deal_row"><span class="bf-rank-slot">${chip}</span><div class="bf-item-body"><span class="bf-item-name"><a data-wfmu-theme="bf_item_name" href="${S.itemUrl(it.slug)}" target="_blank" rel="noopener">${S.esc(it.name)}</a>${extras ? `<span class="bf-item-extras" data-wfmu-theme="bf_item_extras">${S.esc(extras)}</span>` : ''}</span><span class="bf-item-price" data-wfmu-theme="bf_item_price">${it.price}p</span></div></div>`;
      }).join('');
      const crossPlayer = !!(s.platform && s.platform !== selectedPlatform); // a player on another platform (crossplay)
      const platName = S.PLATFORM_NAMES[s.platform] || s.platform;
      card.innerHTML = `
        <div class="bf-deal-header" data-wfmu-theme="bf_deal_header">
          ${crossPlayer ? `<span class="bf-xplat-logo" data-wfmu-theme="bf_platform_logo"${S.tipAttr('Cross-platform player', `${s.userName} plays on ${platName}.`)}></span>` : ''}<a href="${S.profileUrl(s.userName)}" target="_blank" rel="noopener">${S.esc(s.userName)}</a>
          <span class="bf-badge" data-wfmu-theme="${badgeThemeId}">${statusLabel}</span>
          <span class="bf-deal-rep">${repStr}</span>
          ${crossPlayer ? `<span class="bf-platform" data-wfmu-theme="bf_platform_badge" data-platform="${S.esc(s.platform)}">${S.esc(platName)}</span>` : ''}
          ${seen ? `<span class="wfmu-dim">Last seen ${seen}</span>` : ''}
          <span class="bf-deal-meta" data-wfmu-theme="bf_deal_meta">${s.options > 1 ? `#${s.option}/${s.options} · ` : ''}${s.items.length} items · ${s.total}p</span>
          <button class="wfmu-btn bf-copy-btn" data-wfmu-theme="bf_copy_btn">⧉ Copy whisper</button>
        </div>
        <div class="bf-deal-sep" data-wfmu-theme="bf_deal_sep"></div>
        <div class="bf-deal-items">${rowsHTML}</div>`;
      const copyBtn = card.querySelector('.bf-copy-btn');
      const whisperText = () => {
        const st = (theme && theme.bf_copy_btn) || {};
        return S.buildWhisper(s, orderType, (st.whisperDetails ?? true) !== false, (st.shortWhisper ?? true) !== false); // Settings > Copy whisper button
      };
      // hover card: exactly the text a click copies, its length at the bottom right (green under the limit, plain AT it, red over it)
      const refreshCopyTip = () => {
        const text = whisperText();
        copyBtn.setAttribute('data-wfmu-tip-title', 'Click to copy this whisper');
        copyBtn.setAttribute('data-wfmu-tip', `${text}\n${countLine(text.length)}`);
      };
      refreshCopyTip();
      copyBtn.addEventListener('pointerover', refreshCopyTip); // fires before the hover card reads it, so a changed setting is always reflected
      copyBtn.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const text = whisperText();
        // too long for the chat: say so, show how to split it, and copy the whole whisper only when OK is pressed
        if (text.length > S.WHISPER_LIMIT && T.isNodeEffectivelyEnabled(WARN_NODE, elementToggles)) {
          if (!(await showWhisperWarning(text))) return;
        }
        let ok = false;
        try { ok = await S.copyToClipboard(text); } catch (err) { console.error('[WFM Utility] copy failed:', err); }
        const orig = btn.innerHTML;
        btn.innerHTML = ok ? '✓ Copied!' : '✗ Copy failed';
        btn.style.background = ok ? 'rgba(74,222,128,0.25)' : 'rgba(255,138,138,0.25)';
        btn.style.borderColor = ok ? '#4ade80' : '#ff8a8a';
        btn.style.color = ok ? '#4ade80' : '#ff8a8a';
        setTimeout(() => {
          btn.innerHTML = orig;
          btn.style.background = '';
          btn.style.borderColor = '';
          btn.style.color = '';
        }, 1500);
      });
      return card;
    };

    // Cards are built a hundred at a time: the next hundred appear when you scroll near the end (or on the button), so a
    // thousand deals cost no more page weight than a hundred.
    const BATCH = 100;
    let shown = 0, moreBtn = null;
    const showMore = () => {
      const batch = document.createElement('div');
      batch.style.display = 'contents';
      const end = Math.min(list.length, shown + BATCH);
      for (let i = shown; i < end; i++) batch.appendChild(buildCard(list[i]));
      shown = end;
      if (moreBtn) moreBtn.remove();
      container.appendChild(batch);
      if (shown < list.length) {
        moreBtn = document.createElement('button');
        moreBtn.className = 'wfmu-btn bf-more';
        moreBtn.textContent = `Show ${Math.min(BATCH, list.length - shown)} more (${list.length - shown} left)`;
        moreBtn.addEventListener('click', showMore);
        container.appendChild(moreBtn);
        if (moreObserver) { moreObserver.disconnect(); moreObserver.observe(moreBtn); }
      } else if (moreObserver) { moreObserver.disconnect(); moreObserver = null; }
      T.applyThemeToRoot(batch, theme, elementToggles);
      applyRowLayout();
    };
    moreObserver = new IntersectionObserver((entries) => { if (entries.some((x) => x.isIntersecting)) showMore(); }, { root: document.querySelector('.bf-main'), rootMargin: '700px' });
    showMore();
  }

  function wire() {
    el('bf-select-all').addEventListener('click', async () => { watchlist.forEach((w) => { w.selected = true; }); await S.setWatchlist(watchlist); renderWLList(); updateThresholdOptions(); });
    el('bf-select-none').addEventListener('click', async () => { watchlist.forEach((w) => { w.selected = false; }); await S.setWatchlist(watchlist); renderWLList(); updateThresholdOptions(); });
    // Invert: every ticked item becomes unticked and every unticked item becomes ticked (an item with no choice stored counts as ticked)
    el('bf-select-invert').addEventListener('click', async () => { watchlist.forEach((w) => { w.selected = w.selected === false; }); await S.setWatchlist(watchlist); renderWLList(); updateThresholdOptions(); });
    el('bf-search-btn').addEventListener('click', () => runFetch({ forceRefetch: false }));
    el('bf-refresh-btn').addEventListener('click', () => runFetch({ forceRefetch: true }));
    el('bf-reset-deals-btn').addEventListener('click', () => { el('bf-results').innerHTML = ''; el('bf-summary').textContent = 'Select 2+ items and click Search or Refresh.'; });
    el('bf-reset-list-btn').addEventListener('click', async () => {
      if (!confirm('Clear your entire watchlist and results?')) return;
      watchlist = []; itemOrdersCache.clear();
      await S.setWatchlist(watchlist);
      renderWLList(); updateThresholdOptions();
      el('bf-results').innerHTML = ''; el('bf-summary').textContent = 'Add 2+ items to see bundle deals.';
    });
    el('bf-threshold').addEventListener('change', computeAndRenderDeals);
    // Exact: the dropdown becomes plain numbers (the pick stays) and the deals are filtered again at once; unticked on every load
    el('bf-exact').addEventListener('change', () => { updateThresholdOptions(); computeAndRenderDeals(); });
    // the platform decides which players' orders are asked for, so a new choice needs fresh orders
    el('bf-platform').addEventListener('change', () => { itemOrdersCache.clear(); if (selectedItems().length >= 2) runFetch({ forceRefetch: true }); });
    el('bf-order-type').addEventListener('change', computeAndRenderDeals);
    document.querySelectorAll('.bf-status-chk').forEach((c) => c.addEventListener('change', computeAndRenderDeals));
    wireSearchBox();
  }

  async function init() {
    document.getElementById('bf-side-nav-pages').innerHTML = S.renderNavBar('bundle', 'sidebar');
    S.initSidebarCollapse({ sidebar: document.querySelector('.bf-sidebar'), page: 'bundle', breakpoint: 1188 }); // keep 1188 in step with bundle.css
    S.initTips();
    theme = await S.getTheme();
    elementToggles = await S.getElementToggles();
    bundleSettings = await S.getBundleSettings();
    applyColumns();
    await refreshFromStorage();
    renderWLList(); updateThresholdOptions();
    S.fetchAllItems().then((list) => {
      itemIndex = list;
      indexMaxRanks();
      if (itemOrdersCache.size && !el('bf-search-btn').disabled) computeAndRenderDeals(); // deals drawn before the list arrived get their exact max ranks (rank box colours)
    }).catch((err) => {
      el('bf-status').textContent = `Couldn't load the item catalog: ${err.message}`;
    });
    wire();
    T.applyThemeToRoot(document.body, theme, elementToggles);
    applyCategoryToggles();

    if (selectedItems().length >= 2) {
      runFetch({ forceRefetch: true });
    }

    S.onStorageChanged(async (changes, area) => {
      if (area !== 'local') return;
      if (changes.wfmuWatchlist) { watchlist = changes.wfmuWatchlist.newValue || []; renderWLList(); updateThresholdOptions(); }
      if (changes.wfmuBundleSettings) { bundleSettings = { ...bundleSettings, ...changes.wfmuBundleSettings.newValue }; applyColumns(); if (itemOrdersCache.size && !el('bf-search-btn').disabled) computeAndRenderDeals(); }
      if (changes.wfmuCrossplay) { itemOrdersCache.clear(); if (selectedItems().length >= 2) runFetch({ forceRefetch: true }); }
      if (changes.wfmuTheme) { theme = { ...theme, ...changes.wfmuTheme.newValue }; T.applyThemeToRoot(document.body, theme, elementToggles); applyRowLayout(); }
      if (changes.wfmuElementToggles) { elementToggles = changes.wfmuElementToggles.newValue || {}; applyCategoryToggles(); applyRowLayout(); }
    });
  }
  init();
})();
