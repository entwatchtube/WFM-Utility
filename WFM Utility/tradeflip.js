(function () {
  'use strict';
  const S = window.WFMU_SHARED;
  const T = window.WFMU_THEME;
  const el = (id) => document.getElementById(id);
  let theme, lists = [], itemIndex = [], tfSettings = { threshold: 10, gridColumns: 4 };
  let lastScannedCards = [];
  let elementToggles = {};

  // Item 10 (this round): reads the tree's own group toggles (tf_group /
  // tf_grid_group) instead of the old flat category-string toggles, which
  // no longer correspond to anything in the rebuilt Settings UI.
  function applyCategoryToggles() {
    const scanOn = T.isNodeEffectivelyEnabled({ id: 'tf_group', parents: [] }, elementToggles);
    const gridOn = T.isNodeEffectivelyEnabled({ id: 'tf_grid_group', parents: ['tf_group'] }, elementToggles);
    const scanBox = document.querySelector('.tf-side-scan');
    if (scanBox) scanBox.style.display = scanOn ? '' : 'none';
    const resultsEl = el('tf-results');
    if (resultsEl) resultsEl.style.display = gridOn ? '' : 'none';
  }

  function selectedItemSlugs() {
    const set = new Set();
    lists.filter((l) => l.selected !== false).forEach((l) => l.items.forEach((s) => set.add(s)));
    return Array.from(set);
  }

  function updateEstimate() {
    const n = selectedItemSlugs().length;
    const perItem = el('tf-fetch-users') && !el('tf-fetch-users').checked ? S.REQUEST_DELAY_MS / 2 : S.REQUEST_DELAY_MS; // one request per item needs only half the pause
    const seconds = Math.round(n * (perItem / 1000));
    el('tf-estimate').textContent = n
      ? `${n} unique items selected · ~${seconds < 60 ? seconds + 's' : Math.round(seconds / 60) + 'm'} to scan${el('tf-fetch-users') && !el('tf-fetch-users').checked ? ' (statistics only)' : ''}`
      : 'No items selected — pick at least one list.';
  }

  // ---- list lock ----
  // A locked list cannot be changed: no renaming, no adding or removing items, no deleting it. Trying anything of that shows a notice that says to
  // unlock it first (and makes the padlock pulse). Ticking the list for a scan and moving it up / down are not changes to the list, so they still work.
  const LOCK_MSG = '🔒 This list is locked. Unlock it with the padlock button before changing anything (renaming it, adding or removing items, deleting it).';
  const LOCK_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  const UNLOCK_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
  function lockedGuard(card, list) {
    if (list.locked !== true) return false;
    const msg = card.querySelector('.tf-lock-msg');
    if (msg) {
      msg.textContent = LOCK_MSG;
      msg.hidden = false;
      clearTimeout(msg._t);
      msg._t = setTimeout(() => { msg.hidden = true; }, 4500);
    }
    const btn = card.querySelector('.tf-list-lock');
    if (btn) { btn.classList.remove('tf-lock-pulse'); void btn.offsetWidth; btn.classList.add('tf-lock-pulse'); }
    return true;
  }

  // ---- list rendering -------------------------------------------------------
  const openLists = new Set(); // ids of the lists whose item drawer is open (kept across re-renders)
  function renderLists() {
    const box = el('tf-lists');
    box.innerHTML = '';
    lists.forEach((list, index) => {
      const card = document.createElement('div');
      card.className = `tf-list-card${list.locked === true ? ' locked' : ''}`;
      card.setAttribute('data-wfmu-theme', 'tf_list_card');
      card.innerHTML = `
        <div class="tf-list-head">
          <span class="tf-list-order">
            <button type="button" class="tf-list-up" title="Move this list up" aria-label="Move this list up" ${index === 0 ? 'disabled' : ''}><svg viewBox="0 0 10 6" width="10" height="6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 5l4-4 4 4"/></svg></button>
            <button type="button" class="tf-list-down" title="Move this list down" aria-label="Move this list down" ${index === lists.length - 1 ? 'disabled' : ''}><svg viewBox="0 0 10 6" width="10" height="6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1l4 4 4-4"/></svg></button>
          </span>
          <input type="checkbox" class="tf-list-select" ${list.selected !== false ? 'checked' : ''}>
          <span class="tf-list-name" title="Click: tick / untick · Double-click: rename">${S.esc(list.name)}</span>
          <span class="tf-list-count">(${list.items.length} items)</span>
          <span class="tf-spacer"></span>
          <button type="button" class="tf-list-lock${list.locked === true ? ' locked' : ''}" aria-pressed="${list.locked === true}" title="${list.locked === true ? 'Locked: click to unlock this list' : 'Unlocked: click to lock this list (stops renaming, adding / removing items and deleting)'}" aria-label="${list.locked === true ? 'Unlock this list' : 'Lock this list'}">${list.locked === true ? LOCK_SVG : UNLOCK_SVG}</button>
          <button class="tf-list-toggle">▾</button>
          ${list.removable ? '<button class="tf-list-delete">✕</button>' : ''}
        </div>
        <div class="tf-lock-msg" role="alert" hidden></div>
        <div class="tf-list-body${openLists.has(list.id) ? ' open' : ''}">
          <div class="tf-list-chips"></div>
          <div class="tf-list-search-wrap">
            <input type="text" class="wfmu-search-box tf-list-search" data-wfmu-theme="tf_list_input" placeholder="Add item… (type a partial name, then Enter or click)" autocomplete="off">
            <div class="tf-list-suggest"></div>
          </div>
        </div>
      `;
      box.appendChild(card);

      const cb = card.querySelector('.tf-list-select');
      // up / down arrows left of the checkbox: move this list one place; the new order is saved (and is the order the lists are scanned in)
      const moveList = async (delta) => {
        const to = index + delta;
        if (to < 0 || to >= lists.length) return;
        const [moved] = lists.splice(index, 1);
        lists.splice(to, 0, moved);
        await S.setTradeFlipLists(lists);
        renderLists();
      };
      card.querySelector('.tf-list-up').addEventListener('click', () => moveList(-1));
      card.querySelector('.tf-list-down').addEventListener('click', () => moveList(1));
      // padlock: lock / unlock this list (saved with the list; every list starts unlocked)
      card.querySelector('.tf-list-lock').addEventListener('click', async (e) => {
        e.stopPropagation();
        list.locked = list.locked !== true;
        await S.setTradeFlipLists(lists);
        renderLists();
      });
      const body = card.querySelector('.tf-list-body');
      cb.addEventListener('change', async (e) => {
        list.selected = e.target.checked;
        await S.setTradeFlipLists(lists);
        updateEstimate();
      });
      const toggleOpen = () => {
        const open = body.classList.toggle('open');
        if (open) openLists.add(list.id); else openLists.delete(list.id);
      };
      card.querySelector('.tf-list-toggle').addEventListener('click', toggleOpen);
      // click the name: tick / untick; double-click the name: rename; click empty space in the header: expand / collapse
      const nameEl = card.querySelector('.tf-list-name');
      nameEl.addEventListener('click', () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); });
      nameEl.addEventListener('dblclick', (e) => {
        e.preventDefault();
        if (lockedGuard(card, list)) return;
        const input = document.createElement('input');
        input.type = 'text'; input.className = 'tf-list-rename'; input.value = list.name; input.maxLength = 60;
        nameEl.replaceWith(input);
        input.focus(); input.select();
        let done = false;
        const finish = async (save) => {
          if (done) return;
          done = true;
          const v = input.value.trim();
          if (save && v && v !== list.name) { list.name = v; await S.setTradeFlipLists(lists); }
          renderLists();
        };
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false); });
        input.addEventListener('blur', () => finish(true));
        input.addEventListener('click', (ev) => ev.stopPropagation());
      });
      card.querySelector('.tf-list-head').addEventListener('click', (e) => {
        if (e.target.closest('input, button, .tf-list-name, .tf-list-order')) return;
        toggleOpen();
      });
      card.querySelector('.tf-list-delete')?.addEventListener('click', async () => {
        if (lockedGuard(card, list)) return;
        if (!confirm(`Delete list "${list.name}"? This can't be undone.`)) return;
        lists = lists.filter((l) => l.id !== list.id);
        openLists.delete(list.id);
        await S.setTradeFlipLists(lists);
        renderLists();
        updateEstimate();
      });

      renderChips(card, list);
      wireListSearch(card, list);
      if (theme) T.applyThemeToRoot(card, theme, elementToggles); // lists are rebuilt after the catalog loads etc.: keep their look
    });
  }

  function renderChips(card, list) {
    const box = card.querySelector('.tf-list-chips');
    box.innerHTML = '';
    if (!list.items.length) { box.innerHTML = '<span class="wfmu-dim">No items yet — add some below.</span>'; return; }
    list.items.forEach((slug) => {
      const chip = document.createElement('div');
      chip.className = 'tf-list-chip';
      chip.setAttribute('data-wfmu-theme', 'tf_list_chip');
      const name = itemIndex.find((it) => it.slug === slug)?.name || slug;
      chip.innerHTML = `<span>${S.esc(name)}</span><button>✕</button>`;
      chip.querySelector('button').addEventListener('click', async () => {
        if (lockedGuard(card, list)) return;
        list.items = list.items.filter((s) => s !== slug);
        await S.setTradeFlipLists(lists);
        renderChips(card, list);
        card.querySelector('.tf-list-count').textContent = `(${list.items.length} items)`;
        updateEstimate();
      });
      box.appendChild(chip);
    });
    if (theme) T.applyThemeToRoot(box, theme, elementToggles);
  }

  function wireListSearch(card, list) {
    const searchInput = card.querySelector('.tf-list-search');
    if (list.locked === true) {
      // locked: nothing can be typed; trying to use the box says to unlock the list first
      searchInput.readOnly = true;
      searchInput.placeholder = 'Locked — unlock the list to add items';
      searchInput.addEventListener('focus', () => { lockedGuard(card, list); searchInput.blur(); });
    }
    // fuzzy matching ("chrma" finds Chroma Prime ...), first match pre-selected: Enter or a click elsewhere adds it
    S.attachAutocomplete({
      input: searchInput,
      box: card.querySelector('.tf-list-suggest'),
      getItems: () => itemIndex,
      onPick: async (item) => {
        if (lockedGuard(card, list)) return;
        if (list.items.includes(item.slug)) return;
        list.items.push(item.slug);
        await S.setTradeFlipLists(lists);
        renderChips(card, list);
        card.querySelector('.tf-list-count').textContent = `(${list.items.length} items)`;
        updateEstimate();
      },
    });
  }

  // ---- item 12: custom list builder drawer -------------------------------
  let builderResults = [];
  function wireBuilder() {
    el('tf-builder-toggle').addEventListener('click', () => {
      el('tf-builder').classList.toggle('open');
    });
    el('tf-builder-generate').addEventListener('click', async () => {
      const btn = el('tf-builder-generate');
      const status = el('tf-builder-status');
      const preview = el('tf-builder-preview');
      const saveRow = el('tf-builder-save-row');
      btn.disabled = true;
      saveRow.style.display = 'none';
      preview.innerHTML = '';
      status.textContent = 'Loading Prime catalog (first run downloads it — this can take a bit)…';
      let catalog;
      try {
        catalog = await S.getPrimeCatalog((frac, label) => { status.textContent = `${label || 'Loading…'} ${Math.round((frac || 0) * 100)}%`; });
      } catch (err) {
        status.textContent = `Couldn't load the catalog: ${err.message}`;
        btn.disabled = false;
        return;
      }
      const mrCmp = el('tf-mr-cmp').value, mrVal = el('tf-mr-value').value;
      const ducatCmp = el('tf-ducat-cmp').value, ducatVal = el('tf-ducat-value').value;
      builderResults = S.filterPrimeCatalog(catalog, mrCmp, mrVal, ducatCmp, ducatVal);
      status.textContent = `${builderResults.length} of ${catalog.length} Prime sets match.`;
      // Some Warframe items genuinely have no mastery/ducat value on record —
      // rather than showing a "?" that reads as a data error, this leaves
      // that value blank (an empty box), same treatment for both "actually
      // 0" and "unknown" since there's no reliable way to tell those apart
      // from this API, and guessing which one it is would be fabricating.
      preview.innerHTML = builderResults.slice(0, 40).map((it) => `<div class="tf-builder-preview-item">${S.esc(it.name)} <span class="wfmu-dim">(MR ${it.reqMasteryRank ?? ''} · ${it.ducats ?? ''}${it.ducats != null ? ' ducats total' : ''})</span></div>`).join('') +
        (builderResults.length > 40 ? `<div class="wfmu-dim">…and ${builderResults.length - 40} more</div>` : '');
      saveRow.style.display = builderResults.length ? 'flex' : 'none';
      btn.disabled = false;
    });
    el('tf-builder-save').addEventListener('click', async () => {
      if (!builderResults.length) return;
      const name = prompt('Name for this generated list:', `MR${el('tf-mr-cmp').value}${el('tf-mr-value').value || ''} · ${el('tf-ducat-cmp').value}${el('tf-ducat-value').value || ''}d`);
      if (!name || !name.trim()) return;
      lists.push({ id: `custom-${Date.now()}`, name: name.trim(), items: builderResults.map((it) => it.slug), removable: true, selected: true });
      await S.setTradeFlipLists(lists);
      renderLists();
      updateEstimate();
      el('tf-builder').classList.remove('open');
    });
  }

  function wireAddList() {
    el('tf-add-list-btn').addEventListener('click', async () => {
      const name = prompt('Name for the new list:');
      if (!name || !name.trim()) return;
      lists.push({ id: `custom-${Date.now()}`, name: name.trim(), items: [], removable: true, selected: true });
      await S.setTradeFlipLists(lists);
      renderLists();
      updateEstimate();
    });
  }

  // ---- scanning (item 8: grid of per-item cards) -----------------------------
  // Item 10: fully sequential, one request at a time, each spaced by
  // REQUEST_DELAY_MS (350ms ≈ 2.86 req/s) — the previous 6-concurrent-batch
  // approach could fire up to 12 near-simultaneous requests (2 per item ×
  // 6 items) despite only pausing between batches, which is the confirmed
  // cause of the HTTP 429s seen in testing. warframe.market's documented
  // limit is ~3 requests/second, so single-flight is the safe pattern here —
  // the same one Bundle Finder already used successfully.
  // Mods / arcanes trade at several ranks and the statistics carry one data point per rank per day. The old code took the
  // LAST point of the array whatever its rank, so a cheap rank-0 seller could be compared with a max-rank average (an
  // "absurd" saving). Now the average, median, volume and trend come from ONE rank (unranked, else the lowest, the same
  // default as the Price History panel) and only sellers of that same rank are considered. Bundle listings (several
  // items per trade at one price) are left out too: the price shown is for the whole bundle, not for one item.
  function pickSeries(days90) {
    const split = S.splitByRank(days90);
    if (!split) return { series: days90, rank: null };
    const rank = S.resolveDefaultRank(split.ranks);
    return { series: split[`r${rank}`] || days90, rank };
  }
  async function scanOneItem(slug, threshold, opts) {
    // "Fetch users" off: statistics only (one request per item) — no sellers, no supply/demand
    if (!opts.fetchUsers) {
      const closedOnly = await S.fetchStats(slug);
      const { series } = pickSeries((closedOnly['90days'] || []).slice(-90));
      const lastPt = series[series.length - 1];
      if (!lastPt) return null;
      return { slug, avgPrice: Math.round(lastPt.avg_price ?? lastPt.wa_price ?? 0), median: Math.round(lastPt.median ?? 0), volume: lastPt.volume ?? 0, trend: S.calcTrend(series), topSells: [], supply: null, demand: null };
    }
    const [closed, orders] = await Promise.all([S.fetchStats(slug), S.fetchOrders(slug, { crossplay: opts.crossplay })]);
    const { series, rank } = pickSeries((closed['90days'] || []).slice(-90));
    const last = series[series.length - 1];
    if (!last) return null;
    const avgPrice = Math.round(last.avg_price ?? last.wa_price ?? 0);
    const median = Math.round(last.median ?? 0);
    const volume = last.volume ?? 0;
    const trend = S.calcTrend(series);
    const comparable = orders.filter((o) => (rank === null || o.rank === rank) && !(Number(o.perTrade) > 1));
    const topSells = S.pickTopOfflineSells(comparable, avgPrice, opts.userCount);
    if (!topSells.length || (avgPrice - topSells[0].platinum) < threshold) return null; // no seller here clears the threshold — skip the card entirely
    const supply = orders.filter((o) => o.type === 'sell' && o.visible !== false).length;
    const demand = orders.filter((o) => o.type === 'buy' && o.visible !== false).length;
    return { slug, avgPrice, median, volume, trend, topSells, supply, demand };
  }

  function scanOptions() {
    return { fetchUsers: el('tf-fetch-users').checked, userCount: Math.min(5, Math.max(1, Number(el('tf-fetch-count').value) || 5)) };
  }

  let scanning = false, stopRequested = false;
  const SCAN_LABEL = '🔍 Scan selected lists';
  async function scan() {
    const threshold = Number(el('tf-threshold').value) || 10;
    tfSettings.threshold = threshold;
    await S.setTradeFlipSettings(tfSettings);
    const status = el('tf-status');
    const resultsEl = el('tf-results');
    const btn = el('tf-scan-btn');
    const targetSlugs = selectedItemSlugs();
    if (!targetSlugs.length) { status.textContent = 'Select at least one list first.'; return; }
    const opts = scanOptions();
    opts.crossplay = (await S.getCrossplay()).tradeflip; // Settings > General > Misc: include other platforms' crossplay orders

    // the same button becomes a Stop button while the scan runs (like the order updater's); pressing it ends the scan
    // after the item in flight and shows everything found so far
    scanning = true; stopRequested = false;
    btn.textContent = '■ Stop';
    btn.classList.add('tf-stop');
    resultsEl.innerHTML = '';
    const cards = [];
    let failCount = 0;
    let lastError = null;
    let processed = 0;

    for (let i = 0; i < targetSlugs.length; i++) {
      if (stopRequested) break;
      const slug = targetSlugs[i];
      status.textContent = `Scanning ${i + 1}/${targetSlugs.length}…`;
      try {
        const card = await scanOneItem(slug, threshold, opts);
        if (card) cards.push(card);
      } catch (err) {
        failCount++;
        lastError = err.message;
        console.warn(`[WFM Utility] Trade Flip scan failed for ${slug}:`, err.message);
      }
      processed++;
      if (i < targetSlugs.length - 1 && !stopRequested) await S.sleep(opts.fetchUsers ? S.REQUEST_DELAY_MS : Math.round(S.REQUEST_DELAY_MS / 2));
    }

    cards.sort((a, b) => cheapestOf(a) - cheapestOf(b));
    const wasStopped = stopRequested;
    scanning = false; stopRequested = false;
    btn.textContent = SCAN_LABEL;
    btn.classList.remove('tf-stop');
    if (wasStopped) {
      status.textContent = `Stopped after ${processed} of ${targetSlugs.length} items — ${opts.fetchUsers ? `${cards.length} opportunit${cards.length === 1 ? 'y' : 'ies'} found so far` : `statistics loaded for ${cards.length} items`}${failCount ? ` (${failCount} failed, last error: ${lastError})` : ''}.`;
    } else if (failCount === targetSlugs.length) {
      status.textContent = `All ${targetSlugs.length} scans failed — nothing could be checked. Last error: ${lastError}`;
    } else if (!opts.fetchUsers) {
      status.textContent = `Loaded statistics for ${cards.length} of ${targetSlugs.length} items (Fetch users is off, so no sellers were looked up)${failCount ? ` — ${failCount} failed (last error: ${lastError})` : ''}.`;
    } else if (failCount > 0) {
      status.textContent = `Found ${cards.length} opportunit${cards.length === 1 ? 'y' : 'ies'} — ${targetSlugs.length - failCount} scanned OK, ${failCount} failed (last error: ${lastError}).`;
    } else {
      status.textContent = `Found ${cards.length} opportunit${cards.length === 1 ? 'y' : 'ies'} out of ${targetSlugs.length} scanned.`;
    }
    lastScannedCards = cards;
    renderResults(sortCards(cards));
  }

  // cards without sellers (Fetch users off) sort last on seller-based orders
  const cheapestOf = (c) => (c.topSells[0] ? c.topSells[0].platinum : Infinity);
  const savingsOf = (c) => (c.topSells[0] ? c.avgPrice - c.topSells[0].platinum : -Infinity);

  // ---- sorting -------------------------------------------------------------
  function sortCards(cards) {
    const mode = el('tf-sort')?.value || 'cheapest';
    const arr = cards.slice();
    switch (mode) {
      case 'name': return arr.sort((a, b) => S.slugToName(a.slug).localeCompare(S.slugToName(b.slug)));
      case 'name_desc': return arr.sort((a, b) => S.slugToName(b.slug).localeCompare(S.slugToName(a.slug)));
      case 'avg_asc': return arr.sort((a, b) => a.avgPrice - b.avgPrice);
      case 'avg_desc': return arr.sort((a, b) => b.avgPrice - a.avgPrice);
      case 'volume_desc': return arr.sort((a, b) => b.volume - a.volume);
      case 'volume_asc': return arr.sort((a, b) => a.volume - b.volume);
      case 'trend_asc': return arr.sort((a, b) => (a.trend ?? 0) - (b.trend ?? 0));
      case 'trend_desc': return arr.sort((a, b) => (b.trend ?? 0) - (a.trend ?? 0));
      case 'savings_desc': return arr.sort((a, b) => savingsOf(b) - savingsOf(a));
      case 'cheapest':
      default: return arr.sort((a, b) => cheapestOf(a) - cheapestOf(b));
    }
  }
  function wireSort() {
    el('tf-sort').addEventListener('change', () => {
      if (lastScannedCards.length) renderResults(sortCards(lastScannedCards));
    });
  }

  function renderResults(cards) {
    const resultsEl = el('tf-results');
    resultsEl.innerHTML = '';
    if (!cards.length) { resultsEl.innerHTML = '<div class="wfmu-empty">No opportunities at your current threshold. Try lowering it or scanning again later.</div>'; return; }

    const grid = document.createElement('div');
    grid.className = 'tf-grid';
    grid.style.setProperty('--tf-grid-cols', String(tfSettings.gridColumns || 4));

    for (const c of cards) {
      const name = S.slugToName(c.slug.replace(/_set$/, ''));
      const trendHTML = c.trend > 0 ? `<span style="color:#4ade80">▲ ${c.trend}p</span>` : c.trend < 0 ? `<span style="color:#ff8a8a">▼ ${Math.abs(c.trend)}p</span>` : '<span class="wfmu-dim">—</span>';
      const card = document.createElement('div');
      card.className = 'tf-grid-card';
      card.setAttribute('data-wfmu-theme', 'tf_grid_card');
      card.innerHTML = `
        <div class="tf-grid-card-header" data-wfmu-theme="tf_grid_header">
          <a class="tf-grid-name" href="${S.itemUrl(c.slug)}" target="_blank" rel="noopener">${S.esc(name)}</a>
          <span class="tf-grid-trend">${trendHTML}</span>
          <span class="tf-grid-figures">
            <span><span class="lbl">Avg</span>${c.avgPrice}p</span>
            <span><span class="lbl">Med</span>${c.median}p</span>
            <span><span class="lbl">Vol</span>${c.volume}</span>
          </span>
        </div>
        <div class="tf-grid-body"${c.topSells.length ? '' : ' hidden'}>
          ${c.topSells.length ? c.topSells.map((s) => {
            const seen = S.relativeTime(s.lastSeen);
            const save = c.avgPrice - s.platinum;
            return `
            <div class="tf-grid-seller-row" data-wfmu-theme="tf_grid_seller_row">
              <span class="tf-grid-seller-name"${S.tipAttr(s.userName, `Offline seller. Listed at ${s.platinum}p vs ${c.avgPrice}p average${seen ? `; last seen ${seen}` : ''}.`)}>${S.esc(s.userName)}</span>
              ${seen ? `<span class="wfmu-dim tf-grid-seen">${seen}</span>` : '<span></span>'}
              <span class="tf-grid-seller-price">${s.platinum}p</span>
              <span data-wfmu-theme="tf_save_highlight" class="tf-grid-save">${save > 0 ? `save ${save}p` : ''}</span>
              <button class="tf-grid-whisper-btn"${S.tipAttr('Copy whisper', 'Copies a ready-to-paste in-game whisper to buy this listing.')}>⧉</button>
            </div>`;
          }).join('') : ''}
        </div>
        ${c.supply != null ? `<div class="tf-grid-footer" data-wfmu-theme="tf_grid_footer">📦 Supply: <b>${c.supply}</b> &nbsp; 🙋 Demand: <b>${c.demand}</b></div>` : ''}
      `;
      card.querySelectorAll('.tf-grid-whisper-btn').forEach((btn, idx) => {
        btn.addEventListener('click', async () => {
          const s = c.topSells[idx];
          const itemName = itemIndex.find((it) => it.slug === c.slug)?.name || S.slugToName(c.slug); // the real item name (the card title drops "Set")
          const text = S.buildWhisper({ userName: s.userName, items: [{ name: itemName, price: s.platinum, order: s }], total: s.platinum }, 'sell');
          let ok = false;
          try { ok = await S.copyToClipboard(text); } catch (err) { console.error('[WFM Utility] copy failed:', err); }
          const orig = btn.textContent;
          btn.textContent = ok ? '✓' : '✗';
          setTimeout(() => { btn.textContent = orig; }, 1500);
        });
      });
      grid.appendChild(card);
    }
    resultsEl.appendChild(grid);
    T.applyThemeToRoot(document.body, theme, elementToggles);
  }

  async function init() {
    document.getElementById('tf-side-nav-pages').innerHTML = S.renderNavBar('tradeflip', 'sidebar');
    S.initSidebarCollapse({ sidebar: document.getElementById('tf-side-nav'), page: 'tradeflip', breakpoint: 940 }); // keep 940 in step with tradeflip.css
    S.initTips();
    theme = await S.getTheme();
    lists = await S.getTradeFlipLists();
    tfSettings = await S.getTradeFlipSettings();
    elementToggles = await S.getElementToggles();
    el('tf-threshold').value = tfSettings.threshold;
    el('tf-fetch-users').checked = tfSettings.fetchUsers === true;
    el('tf-fetch-count').value = String(tfSettings.fetchUserCount || 5);
    el('tf-fetch-count').disabled = !el('tf-fetch-users').checked;
    el('tf-fetch-users').addEventListener('change', async () => {
      tfSettings.fetchUsers = el('tf-fetch-users').checked;
      el('tf-fetch-count').disabled = !tfSettings.fetchUsers;
      await S.setTradeFlipSettings(tfSettings);
      updateEstimate();
    });
    el('tf-fetch-count').addEventListener('change', async () => {
      tfSettings.fetchUserCount = Math.min(5, Math.max(1, Number(el('tf-fetch-count').value) || 5));
      await S.setTradeFlipSettings(tfSettings);
    });

    S.fetchAllItems().then((list) => { itemIndex = list; renderLists(); }).catch((err) => {
      el('tf-status').textContent = `Couldn't load the item catalog: ${err.message}`;
      renderLists();
    });

    renderLists();
    updateEstimate();
    wireAddList();
    wireBuilder();
    wireSort();
    el('tf-scan-btn').addEventListener('click', () => {
      if (scanning) { stopRequested = true; el('tf-scan-btn').textContent = 'Stopping…'; return; }
      scan();
    });
    T.applyThemeToRoot(document.body, theme, elementToggles);
    applyCategoryToggles();

    S.onStorageChanged((changes, area) => {
      if (area !== 'local') return;
      if (changes.wfmuTheme) { theme = { ...theme, ...changes.wfmuTheme.newValue }; T.applyThemeToRoot(document.body, theme, elementToggles); }
      if (changes.wfmuTradeFlipSettings) {
        tfSettings = changes.wfmuTradeFlipSettings.newValue || tfSettings;
        const grid = document.querySelector('.tf-grid');
        if (grid) grid.style.setProperty('--tf-grid-cols', String(tfSettings.gridColumns || 4));
      }
      if (changes.wfmuElementToggles) { elementToggles = changes.wfmuElementToggles.newValue || {}; applyCategoryToggles(); }
    });
  }
  init();
})();
