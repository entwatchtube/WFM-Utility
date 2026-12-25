/* ============================================================
   WFM Utility — content script
   Price History is injected INLINE into the item page's own DOM
   (anchored at .container.item__information, before .row.item__tabs).
   The docked widget in the corner is the Watchlist AND the merged-in
   Auto Updater.
   ============================================================ */
(function () {
  'use strict';
  const S = window.WFMU_SHARED;
  const T = window.WFMU_THEME;

  const ANCHOR_SELECTORS = [
    '.container.item__information',
    '[class*="item__information"]',
    '.row.item__tabs',
    '[class*="item_tabs"]',
    'main',
  ];
  const TABS_SELECTORS = ['.row.item__tabs', '[class*="item_tabs"]'];

  function getItemSlug() {
    const m = location.pathname.match(/^\/items\/([^/?#]+)/);
    return m ? m[1] : null;
  }

  function waitForAnchor(timeout = 12000) {
    return new Promise((resolve) => {
      function check() {
        for (const sel of ANCHOR_SELECTORS) { const el = document.querySelector(sel); if (el) return el; }
        return null;
      }
      const found = check();
      if (found) { resolve(found); return; }
      const observer = new MutationObserver(() => { const el = check(); if (el) { observer.disconnect(); resolve(el); } });
      observer.observe(document.documentElement, { childList: true, subtree: true });
      setTimeout(() => { observer.disconnect(); resolve(null); }, timeout);
    });
  }

  function openPage(page) { chrome.runtime.sendMessage({ type: 'OPEN_PAGE', page }); }

  // Sizes of scaled elements are measured against the current layout, so they must be re-measured
  // when the window changes (otherwise a width set at a wide layout would stay on a narrow one).
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const p = document.getElementById('wfmu-ph-panel');
      if (p && theme) { applyPanelWidth(p); T.applyThemeToRoot(p, theme, elementToggles); }
    }, 150);
  }, { passive: true });

  // Extension pages can't fetch the API directly if the server rejects their
  // Origin — this relays their requests through this content script.
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'DO_FETCH') {
      (async () => {
        try {
          const res = await fetch(msg.url, msg.fetchOptions);
          let json = null;
          try { json = await res.json(); } catch { /* non-JSON or empty */ }
          sendResponse({ ok: res.ok, status: res.status, json });
        } catch (err) {
          sendResponse({ ok: false, error: String(err?.message || err) });
        }
      })();
      return true;
    }
    if (msg?.type === 'TRIGGER_AUTO_RUN') {
      // The reply says whether THIS tab really started the run (the pass itself can take minutes): { ok: true } = started,
      // { busy: true } = an update is already going on here or in another tab, so none was started. background.js relies on it.
      if (upd.running) { sendResponse({ ok: false, busy: true }); return; }
      let answered = false;
      const answer = (r) => { if (answered) return; answered = true; try { sendResponse(r); } catch { /* the sender is gone */ } };
      runUpdaterPass('scheduled', (started) => answer(started ? { ok: true } : { ok: false, busy: true }))
        .catch(() => { /* the pass reports its own errors in the widget and the log */ })
        .finally(() => answer({ ok: false, busy: true }));
      return true; // the answer is sent as soon as the run was claimed
    }
    // the background script asks whether the update it believes this tab is running is still alive (a hidden tab's heartbeat timer can be
    // throttled to once a minute, which must not be mistaken for a dead page); answering also refreshes the heartbeat
    if (msg?.type === 'PING_RUN') {
      const alive = !!(upd.running && !upd.mirror && upd.currentRunId && upd.currentRunId === msg.runId);
      if (alive) publishRun();
      sendResponse({ alive });
      return;
    }
  });

  // ---- full-bleed panel width ---------------------------------------------------
  function fixFullBleed(panel) {
    panel.style.marginLeft = '';
    panel.style.marginRight = '';
    panel.style.width = '';
    const rect = panel.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    panel.style.width = `${vw}px`;
    panel.style.marginLeft = `${-rect.left}px`;
    panel.style.marginRight = `${-(vw - rect.right)}px`;
  }
  // Anchored by the panel's Docked setting: left (default) cuts a narrower panel from the right,
  // right cuts it from the left, center (undocked) leaves equal space on both sides.
  function applyPanelWidth(panel) {
    fixFullBleed(panel);
    const scale = T.clampScale(theme?.ph_panel?.widthScale);
    if (scale === 1) return;
    const baseWidth = parseFloat(panel.style.width) || panel.getBoundingClientRect().width;
    const baseLeft = parseFloat(panel.style.marginLeft) || 0;
    const baseRight = parseFloat(panel.style.marginRight) || 0;
    const newWidth = baseWidth * scale;
    const dx = baseWidth - newWidth;
    const dock = theme?.ph_panel?.dockH || 'left';
    panel.style.width = `${newWidth}px`;
    if (dock === 'center') { panel.style.marginLeft = `${baseLeft + dx / 2}px`; panel.style.marginRight = `${baseRight + dx / 2}px`; }
    else if (dock === 'right') panel.style.marginLeft = `${baseLeft + dx}px`;
    else panel.style.marginRight = `${baseRight + dx}px`;
  }

  // ---- state --------------------------------------------------------------------
  let phCurrentSlug = null;
  let panelRO = null;
  let theme = null;
  let chartStyle = 'trend_smooth';
  let chartOpts = {}; // per-style options (Settings > Chart Appearance), keyed by style
  let vaultData = {};
  let vaultEnabled = true;
  let elementToggles = {};
  let phCollapsed = false;
  let phRange = '90d'; // persisted in chrome.storage (wfmuPHRange) so it survives refresh / restart
  let phRankPref = null; // persisted (wfmuPHRankPref): 'max', or a specific rank number; null = Unranked/lowest
  function rankFromPref(ranks) {
    if (phRankPref === 'max') return ranks[ranks.length - 1];
    if (typeof phRankPref === 'number' && ranks.includes(phRankPref)) return phRankPref;
    return S.resolveDefaultRank(ranks);
  }

  // ---- the site's own Sellers / Buyers tab (a radio group: input[name="orderType"], value sell | buy) ----
  let siteOrderType = 'sell';
  let topOrderRefresh = null; // set by the current panel: re-renders the top buyer / seller box
  function readSiteOrderType() {
    const r = document.querySelector('input[name="orderType"]:checked');
    return r && (r.value === 'buy' || r.value === 'sell') ? r.value : null;
  }
  function syncSiteOrderType() {
    const v = readSiteOrderType();
    if (!v || v === siteOrderType) return;
    siteOrderType = v;
    if (topOrderRefresh) topOrderRefresh(true);
  }

  async function togglePHCollapse(panel) {
    phCollapsed = !phCollapsed;
    applyPHCollapsedState(panel);
    await S.storageSet({ wfmuPHCollapsed: phCollapsed });
  }
  function applyPHCollapsedState(panel) {
    panel.classList.toggle('wfmu-ph-collapsed', phCollapsed);
    const caret = panel.querySelector('#wfmu-ph-collapse-caret');
    if (caret) caret.textContent = phCollapsed ? '▸' : '▾';
    T.applyThemeToRoot(panel, theme, elementToggles);
  }

  const tip = S.tipAttr;

  function buildPHPanelSkeleton() {
    const wrap = document.createElement('div');
    wrap.id = 'wfmu-ph-panel';
    wrap.className = 'wfmu-inline-panel';
    wrap.setAttribute('data-wfmu-theme', 'ph_panel');
    wrap.innerHTML = `
      <div class="wfmu-ph-header" data-wfmu-theme="ph_header" id="wfmu-ph-header"${tip('Price History', 'Click the header to collapse or expand this panel.')}>
        <span class="wfmu-ph-icon" data-wfmu-theme="ph_header_icon">📈</span>
        <span class="wfmu-ph-title" data-wfmu-theme="ph_header_title">Price History</span>
        <span class="wfmu-ph-trend" id="wfmu-ph-trend" data-wfmu-theme="ph_header_pricechange"><span class="wfmu-dim">—</span></span>
        <div class="wfmu-tabs wfmu-tabs-header" id="wfmu-ph-tabs">
          <button class="wfmu-tab" id="wfmu-range-toggle" data-wfmu-theme="ph_daytabs">90 days</button>
        </div>
        <a class="wfmu-baro" id="wfmu-ph-baro" data-wfmu-theme="ph_header_baro" data-state="idle" href="https://wiki.warframe.com/w/Baro_Ki%27Teer" target="_blank" rel="noopener" style="--wfmu-baro-url:url('${S.baroIconUrl()}')"${tip('Baro Ki\'Teer', 'Loading Baro Ki\'Teer data…')}><span class="wfmu-baro-ico"></span></a>
        <button class="wfmu-star-inline" id="wfmu-ph-star" data-wfmu-theme="ph_icon_star"${tip('Watchlist', 'Add this item to your watchlist.')}>★</button>
        <button class="wfmu-icon-sm" id="wfmu-ph-open-bundle" data-wfmu-theme="ph_icon_bundle"${tip('Bundle Finder', 'Find sellers who hold several of your watchlist items at once.')}>🎒</button>
        <button class="wfmu-icon-sm" id="wfmu-ph-open-tradeflip" data-wfmu-theme="ph_icon_tradeflip"${tip('Trade Flip', 'Scan lists of items for offline sellers listing below average.')}>💱</button>
        <button class="wfmu-icon-sm" id="wfmu-ph-open-settings" data-wfmu-theme="ph_icon_settings"${tip('Settings', 'Open WFM Utility settings.')}>⚙️</button>
        <button class="wfmu-icon-sm" id="wfmu-ph-collapse-caret" data-wfmu-theme="ph_icon_collapse"${tip('Collapse / expand', 'Show or hide the panel body.')}>${phCollapsed ? '▸' : '▾'}</button>
      </div>
      <div id="wfmu-ph-body"></div>
    `;
    wrap.classList.toggle('wfmu-ph-collapsed', phCollapsed);
    wrap.querySelector('#wfmu-ph-header').addEventListener('click', (e) => {
      const hit = e.target.closest('button, .wfmu-tabs-header, a');
      if (hit && hit.id !== 'wfmu-ph-collapse-caret') return;
      togglePHCollapse(wrap);
    });
    return wrap;
  }

  async function renderPriceHistoryPanel(slug) {
    const anchor = await waitForAnchor();
    if (!anchor || getItemSlug() !== slug) return;

    clearMarquees();
    siteOrderType = readSiteOrderType() || siteOrderType;
    topOrderRefresh = null;
    document.getElementById('wfmu-ph-panel')?.remove();
    const panel = buildPHPanelSkeleton();

    const tabsEl = TABS_SELECTORS.map((s) => document.querySelector(s)).find(Boolean);
    if (tabsEl && anchor.contains(tabsEl)) anchor.insertBefore(panel, tabsEl);
    else anchor.insertBefore(panel, anchor.firstChild);
    setTimeout(() => {
      if (tabsEl && document.body.contains(panel) && panel.nextElementSibling !== tabsEl) {
        try { anchor.insertBefore(panel, tabsEl); } catch { /* detached */ }
      }
    }, 800);

    applyPanelWidth(panel);
    window.addEventListener('resize', () => applyPanelWidth(panel), { passive: true });
    // Re-measure whenever the page layout shifts under the panel (a scrollbar appearing, the site's own columns
    // moving, fonts loading): a width measured only once could leave uneven gaps on the left and right.
    if (panelRO) panelRO.disconnect();
    const layoutSig = () => {
      const pr = panel.parentElement ? panel.parentElement.getBoundingClientRect() : null;
      return `${document.documentElement.clientWidth}|${pr ? `${Math.round(pr.left)},${Math.round(pr.width)}` : ''}`;
    };
    let lastSig = layoutSig(), roTimer = null;
    panelRO = new ResizeObserver(() => {
      clearTimeout(roTimer);
      roTimer = setTimeout(() => {
        const s = layoutSig();
        if (s === lastSig || !document.body.contains(panel)) return;
        lastSig = s;
        applyPanelWidth(panel);
        T.applyThemeToRoot(panel, theme, elementToggles);
      }, 80);
    });
    panelRO.observe(document.documentElement);
    if (panel.parentElement) panelRO.observe(panel.parentElement);

    panel.querySelector('#wfmu-ph-open-bundle').addEventListener('click', () => openPage('bundle'));
    panel.querySelector('#wfmu-ph-open-tradeflip').addEventListener('click', () => openPage('tradeflip'));
    panel.querySelector('#wfmu-ph-open-settings').addEventListener('click', () => openPage('settings'));

    const body = panel.querySelector('#wfmu-ph-body');
    body.innerHTML = '<div class="wfmu-empty">Loading…</div>';

    // Settings > General > Misc: cross-platform orders (other platforms' players with crossplay on) are fetched when either the
    // panel numbers or the top buyer / seller want them, then each consumer filters its own copy (see ordersForCurrentRank)
    const xp = await S.getCrossplay();
    const fetchXp = !!(xp.panel || xp.toporder);
    let closed, v2Data, orders;
    try {
      [closed, v2Data, orders] = await Promise.all([S.fetchStats(slug), S.fetchItemV2(slug), S.fetchOrders(slug, { crossplay: fetchXp }).catch(() => [])]);
    } catch (err) {
      body.innerHTML = `<div class="wfmu-empty">Failed to load: ${S.esc(err.message)}</div>`;
      return;
    }
    if (getItemSlug() !== slug) return;

    const allDays90 = (closed['90days'] || []).slice(-90);
    const allHours48 = (closed['48hours'] || []).slice(-48);

    const rankSplit90 = S.splitByRank(allDays90);
    const rankSplit48 = S.splitByRank(allHours48);
    const hasRanks = !!rankSplit90;
    let curRank = hasRanks ? rankFromPref(rankSplit90.ranks) : null;

    function currentSets() {
      if (!hasRanks) return { days90: allDays90, hours48: allHours48 };
      return {
        days90: (rankSplit90[`r${curRank}`] || []).slice(-90),
        hours48: (rankSplit48?.[`r${curRank}`] || []).slice(-48),
      };
    }

    let { days90, hours48 } = currentSets();
    let active = days90.length ? days90 : hours48;
    if (!active.length) { body.innerHTML = '<div class="wfmu-empty">No trade history for this item yet.</div>'; return; }

    const isPrime = v2Data?.tags?.includes('prime') ?? slug.includes('prime');
    const ducats = v2Data?.ducats ?? 0;

    let forecast, last, signal, volatility, bestHour, liquidity, platPrice, rolling, weekTrend;

    function recomputeDerived() {
      active = days90.length ? days90 : hours48;
      forecast = S.calcForecast(days90.length >= 7 ? days90 : hours48, 7);
      last = active[active.length - 1];
      signal = S.calcSignal(days90);
      volatility = S.calcVolatility(days90);
      bestHour = S.calcBestHour(hours48, '');
      liquidity = S.calcLiquidity(days90);
      platPrice = Math.round(last.avg_price ?? last.wa_price ?? 0);
      rolling = S.calcRollingStats(active, 7) || { min: last.min_price, max: last.max_price, avg: platPrice, median: Math.round(last.median ?? 0), volume: last.volume ?? 0, sampleDays: 1 };
      weekTrend = S.calcTrend(days90);
    }
    recomputeDerived();

    // ---- header: 7-day price change (always occupies its space; a dash when flat/unknown)
    function renderTrend() {
      const el = panel.querySelector('#wfmu-ph-trend');
      let html, tt;
      if (weekTrend == null) { html = '<span class="wfmu-dim">—</span>'; tt = 'Not enough history yet to compare with 7 days ago.'; }
      else if (weekTrend > 0) { html = `<span style="color:#4ade80">▲ ${S.fmt(weekTrend)}</span>`; tt = `Up ${weekTrend}p versus 7 days ago (now ${platPrice}p).`; }
      else if (weekTrend < 0) { html = `<span style="color:#ff8a8a">▼ ${S.fmt(Math.abs(weekTrend))}</span>`; tt = `Down ${Math.abs(weekTrend)}p versus 7 days ago (now ${platPrice}p).`; }
      else { html = '<span class="wfmu-dim">—</span>'; tt = `No change versus 7 days ago (now ${platPrice}p).`; }
      el.innerHTML = html;
      el.setAttribute('data-wfmu-tip-title', 'Price change · last 7 days');
      el.setAttribute('data-wfmu-tip', tt);
    }
    renderTrend();

    // ---- vault badge: "🔒 Vaulted ~1 year ago — selling sooner may be worth considering"
    // The badge also reflects Prime Resurgence (Varzia): while the set is in the CURRENT rotation its border and text
    // use the Resurgence colour and the hover card says so (+ when the rotation ends); otherwise the hover card says
    // when it was last in the Resurgence. The Resurgence data is read from the Data Sync cache, so it never delays the
    // panel: the badge is drawn at once and redrawn when that data has been read.
    let resurgenceData = null;
    function renderVaultBadge() {
      panel.querySelector('.wfmu-ph-vault')?.remove();
      const vaultStatus = vaultEnabled ? S.calcVaultStatus(slug, vaultData, resurgenceData) : null;
      if (!vaultStatus) return;
      const rsg = vaultStatus.rsg;
      const rsgCol = (theme && theme.ph_insight_vault && theme.ph_insight_vault.resurgenceColor) || '#75cae3';
      const extra = rsg ? rsg.lines.map((l) => (rsg.active ? `§${rsgCol} ${l}` : l)).join('\n') : '';
      panel.querySelector('#wfmu-ph-trend').insertAdjacentHTML('afterend',
        `<a class="wfmu-ph-vault" data-wfmu-theme="ph_insight_vault"${rsg && rsg.active ? ' data-wfmu-rsg="1"' : ''} href="https://wiki.warframe.com/w/Prime_Resurgence" target="_blank" rel="noopener"${tip(vaultStatus.title, extra ? `${vaultStatus.tooltip}\n${extra}` : vaultStatus.tooltip)}>${vaultStatus.icon} <b>${S.esc(vaultStatus.label)}</b>${vaultStatus.suffix ? ` <span class="wfmu-vault-suffix">${S.esc(vaultStatus.suffix)}</span>` : ''}</a>`);
    }
    renderVaultBadge();
    if (vaultEnabled) {
      S.fetchResurgence().then((r) => {
        resurgenceData = r;
        if (!document.body.contains(panel)) return;
        renderVaultBadge();
        T.applyThemeToRoot(panel, theme, elementToggles);
      }).catch(() => { /* the plain vault badge stays */ });
    }

    // ---- Baro Ki'Teer icon (header, between the range toggle and the watchlist star). Colour by state: away = cream,
    // here = pink, here AND selling this item = blue. Hover: arrival / leaving times in local time + his location and,
    // if he sells this item, its price. Click opens the wiki page. Data: warframestat.us /pc/voidTrader (cached 30 min).
    let baroData = null;
    function renderBaro() {
      const btn = panel.querySelector('#wfmu-ph-baro');
      if (!btn) return;
      const itemName = v2Data?.i18n?.en?.name || itemNameFromDOM() || S.slugToName(slug);
      const info = S.baroInfo(baroData, itemName);
      const bt = (theme && theme.ph_header_baro) || {};
      const lineCol = { active: bt.baroActiveLineColor || '#75cae3', expiry: bt.baroExpiryLineColor || '#ea6d6f', arrival: bt.baroArrivalLineColor || '#49d37d' };
      const lines = info ? info.lines.map((l) => (l.kind === 'plain' ? l.text : `§${lineCol[l.kind]} ${l.text}`)) : ['Baro Ki\'Teer data is not available right now.'];
      lines.push('Click to open the Baro Ki\'Teer wiki page.');
      btn.dataset.state = info ? info.state : 'idle';
      btn.setAttribute('data-wfmu-tip-title', 'Baro Ki\'Teer');
      btn.setAttribute('data-wfmu-tip', lines.join('\n'));
      T.applyThemeToRoot(btn, theme, elementToggles);
    }
    renderBaro();
    const loadBaro = () => S.fetchBaro().then((d) => { baroData = d; if (document.body.contains(panel)) renderBaro(); }).catch(() => {});
    loadBaro();
    const baroTimer = setInterval(() => { if (!document.body.contains(panel) || !S.isExtensionContextValid()) { clearInterval(baroTimer); return; } loadBaro(); }, 5 * 60 * 1000);

    const sampleNote = () => (rolling.sampleDays > 1 ? `last ${rolling.sampleDays} periods (volume-weighted)` : 'most recent period');

    function buildStatsHTML(ordersSet) {
      const predicted7d = forecast?.forecast?.[6] ?? null;
      const forecastStr = predicted7d
        ? (predicted7d.avg > platPrice ? `<span style="color:#4ade80">↑ ${S.fmt(predicted7d.avg)}</span>` : `<span style="color:#ff8a8a">↓ ${S.fmt(predicted7d.avg)}</span>`)
        : '<span class="wfmu-dim">—</span>';
      const forecastConf = predicted7d ? `<span class="wfmu-stat-conf">±${forecast.stdDev}p</span>` : '';
      const supply = ordersSet.filter((o) => o.type === 'sell' && o.visible !== false).length;
      const demand = ordersSet.filter((o) => o.type === 'buy' && o.visible !== false).length;
      const tot = supply + demand;
      const sPct = tot ? Math.round((supply / tot) * 100) : 50;
      const dPct = 100 - sPct;
      const spread = rolling.max != null && rolling.min != null ? rolling.max - rolling.min : null;
      return `
      <div class="wfmu-stats-row">
        <div class="wfmu-stat" data-wfmu-theme="ph_stat_min"${tip('Min', `Lowest price any trade closed at over the ${sampleNote()}.\nCurrent average: ${platPrice}p${spread != null ? `\nSpread min → max: ${spread}p` : ''}`)}><span class="wfmu-stat-label">Min</span><span class="wfmu-stat-val">${S.fmt(rolling.min)}</span></div>
        <div class="wfmu-stat" data-wfmu-theme="ph_stat_avg"${tip('Average', `Volume-weighted average closing price over the ${sampleNote()} — busier days count for more, so one odd quiet day can't skew it.\nLatest period: ${platPrice}p`)}><span class="wfmu-stat-label">Average</span><span class="wfmu-stat-val">${S.fmt(rolling.avg)}</span></div>
        <div class="wfmu-stat" data-wfmu-theme="ph_stat_median"${tip('Median', `Half of trades closed below this price and half above it (volume-weighted, ${sampleNote()}).\nA median far from the average means a few unusual trades are pulling the average.`)}><span class="wfmu-stat-label">Median</span><span class="wfmu-stat-val">${S.fmt(rolling.median)}</span></div>
        <div class="wfmu-stat" data-wfmu-theme="ph_stat_max"${tip('Max', `Highest price any trade closed at over the ${sampleNote()}.\nCurrent average: ${platPrice}p`)}><span class="wfmu-stat-label">Max</span><span class="wfmu-stat-val">${S.fmt(rolling.max)}</span></div>
      </div>
      <div class="wfmu-stats-row">
        <div class="wfmu-stat" data-wfmu-theme="ph_stat_volume"${tip('Volume', `Trades that closed in the most recent period. This is a count, not an average, so it is deliberately not smoothed.${liquidity ? `\nAverage per day over the last ${liquidity.totalDays} days: ${liquidity.avgVol}` : ''}`)}><span class="wfmu-stat-label">Volume</span><span class="wfmu-stat-val">${rolling.volume ?? '—'}</span></div>
        <div class="wfmu-stat wfmu-sd" data-wfmu-theme="ph_supply_demand"${tip('Supply vs demand', `Live orders right now${hasRanks ? ' for the selected rank' : ''}: ${supply} sell · ${demand} buy.\nMore sellers than buyers (${sPct}% supply) usually means competition is pushing prices down; more buyers means prices tend to firm up.`)}>
          <span class="wfmu-sd-ico-l">📦</span>
          <div class="wfmu-sd-top"><span class="wfmu-sd-l"><b>Supply:</b> <span class="wfmu-sd-sv">${supply}</span></span><span class="wfmu-sd-r"><span class="wfmu-sd-dv">${demand}</span> <b>:Demand</b></span></div>
          <span class="wfmu-sd-ico-r">🙋</span>
          <span class="wfmu-sd-pl">${sPct}%</span>
          <div class="wfmu-sd-bar"><div class="wfmu-sd-fill-s" style="width:${sPct}%"></div><div class="wfmu-sd-fill-d"></div></div>
          <span class="wfmu-sd-pr">${dPct}%</span>
        </div>
        <div class="wfmu-stat" data-wfmu-theme="ph_stat_forecast"${tip('Forecast 7D', predicted7d ? `Straight-line trend fitted to the last 45 periods, projected 7 days ahead: ${predicted7d.avg}p (±${forecast.stdDev}p) versus ${platPrice}p now.\nThis is an estimate of direction, not a guarantee.${hasRanks ? '\nPer-rank history is used when you pick a rank.' : ''}` : 'Not enough history to project a trend yet.')}><span class="wfmu-stat-label">Forecast 7D</span><span class="wfmu-stat-val-row"><span class="wfmu-stat-val">${forecastStr}</span><span>${forecastConf}</span></span></div>
      </div>`;
    }

    function buildInsightsHTML() {
      const volTip = volatility ? `Coefficient of Variation: measures price stability relative to the average. Under 10% = stable, 10–25% = moderate, above 25% = volatile.\nThis item: ${volatility.cv}%` : '';
      return `<div class="wfmu-insights" id="wfmu-ph-insights">
        ${signal ? `<div class="wfmu-insight" data-wfmu-theme="ph_insight_signal"${tip('Buy / sell signal', `Compares the current price (${signal.current}p) with the 90-day average (${signal.mean}p): ${signal.pct}% ${signal.current < signal.mean ? 'below' : 'above'}.\nMore than 10% below suggests a good time to buy; more than 10% above suggests selling.`)}><span class="wfmu-ico">${signal.type === 'buy' ? '🟢' : signal.type === 'sell' ? '🔴' : '🔵'}</span><span>${signal.text}</span></div>` : ''}
        ${volatility ? `<div class="wfmu-insight" data-wfmu-theme="ph_insight_volatility"${tip('Volatility', volTip)}><span class="wfmu-ico">📊</span><span>${volatility.label} <span class="wfmu-dim">(CV ${volatility.cv}%)</span></span></div>` : ''}
        ${bestHour ? `<div class="wfmu-insight" data-wfmu-theme="ph_insight_besthour"${tip('Cheapest hour', `Hour of day (your local time) with the lowest average price over the last 48 hours.\nBuying then would have saved about ${bestHour.diff}p versus the priciest hour.`)}><span class="wfmu-ico">🕐</span><span>Cheapest ~<b>${String(bestHour.hour).padStart(2, '0')}:00</b> <span class="wfmu-dim">(saves ~${bestHour.diff}p)</span></span></div>` : ''}
        ${bestHour ? `<div class="wfmu-insight" data-wfmu-theme="ph_insight_sellhour"${tip('Best selling hour', `Hour of day (your local time) with the highest average price over the last 48 hours — about ${bestHour.diff}p above the cheapest hour.`)}><span class="wfmu-ico">💰</span><span>Best sell ~<b>${String(bestHour.sellHour).padStart(2, '0')}:00</b> <span class="wfmu-dim">(~${bestHour.diff}p above low)</span></span></div>` : ''}
        ${isPrime && ducats > 0 && platPrice > 0 ? `<div class="wfmu-insight" data-wfmu-theme="ph_insight_ducat"${tip('Plat per ducat', `This item is worth ${ducats} ducats; at ${platPrice}p that is ${(platPrice / ducats).toFixed(1)}p per ducat.\nA high number means selling for platinum beats trading it in for ducats.`)}><span class="wfmu-ico">🔶</span><span><b>${ducats}d</b> · ${(platPrice / ducats).toFixed(1)}p/d</span></div>` : ''}
        ${liquidity ? `<div class="wfmu-insight" data-wfmu-theme="ph_insight_liquidity"${tip('Liquidity', `How easily this item trades: ${liquidity.avgVol} trades/day on average, with trades on ${liquidity.activeDays} of the last ${liquidity.totalDays} days.\nScore ${liquidity.score}/10 — higher means you can buy or sell quickly near the listed price.`)}><span class="wfmu-ico">💧</span><span><b>${liquidity.label} liquidity</b> <span class="wfmu-dim">${liquidity.score}/10</span></span></div>` : ''}
      </div>`;
    }

    function ordersForCurrentRank(forTop) {
      const base = hasRanks ? orders.filter((o) => o.rank === curRank) : orders;
      const withOthers = forTop ? xp.toporder : xp.panel; // false = only the PC players' orders
      return withOthers ? base : base.filter((o) => !o.platform || o.platform === 'pc');
    }

    // ---- top LIVE buyer / seller, following the site's Sellers / Buyers tab ----
    // Sellers tab -> the best in-game/online BUYER (highest buy order): clicking copies a whisper to SELL to them.
    // Buyers tab  -> the best in-game/online SELLER (lowest sell order): clicking copies a whisper to BUY from them.
    // For rankable items it uses the rank picked in the rank toggle. Shown in the header (full width) and, when the
    // layout stacks, beside the mini flip.
    let ordersFetchedAt = Date.now();
    const toporderNode = T.FLAT_NODES.find((n) => n.id === 'ph_insight_toporder');
    function topOrderHTML(pick, side) {
      const itemName = v2Data?.i18n?.en?.name || itemNameFromDOM() || S.slugToName(slug);
      const detailed = (theme?.ph_insight_toporder?.whisperDetails ?? true) !== false; // Settings > Top buyer / seller
      const whisper = S.buildQuickWhisper(pick.userName, side, itemName, pick.platinum, pick, detailed);
      // x6 · Large · 2 cyan, 2 amber (the rank toggle already says which rank) — plus the platform when it is not PC (cross-platform orders)
      const platName = pick.platform && pick.platform !== 'pc' ? ({ ps4: 'PlayStation', xbox: 'Xbox', mobile: 'Mobile', switch: 'Switch' }[pick.platform] || pick.platform) : '';
      const extras = [S.orderExtrasText(pick, !hasRanks), platName].filter(Boolean).join(' · ');
      const buying = side === 'buy';
      const presence = pick.status === 'ingame' ? 'in game' : pick.status === 'online' ? 'online' : 'offline';
      const tt = `${pick.userName} is ${presence} and ${buying ? 'buying' : 'selling'} at ${pick.platinum}p${extras ? ` (${extras})` : ''} — the ${buying ? 'highest buy' : 'lowest sell'} order. Players who are in game come first, then online ones, then offline ones${hasRanks ? ' (selected rank)' : ''}.\nClick to copy this whisper:\n${whisper}\nFollows the site's Sellers / Buyers tab: the Sellers tab shows the top buyer, the Buyers tab shows the top seller.`;
      return `<button type="button" class="wfmu-ph-toporder" data-wfmu-theme="ph_insight_toporder" data-tab="${siteOrderType === 'buy' ? 'buy' : 'sell'}" data-whisper="${S.esc(whisper)}"${tip(`${buying ? 'Top buyer' : 'Top seller'} · ${presence}`, tt)}><span class="wfmu-ico">${buying ? '🙋' : '📦'}</span><span class="wfmu-mf-viewport"><span class="wfmu-mf-text"><b>${S.esc(pick.userName)}</b> is ${buying ? 'buying' : 'selling'} at <b>${pick.platinum}p</b>${extras ? ` <span class="wfmu-dim">(${S.esc(extras)})</span>` : ''}</span></span></button>`;
    }
    // same click feel as Bundle Finder's "Copy whisper": the text flips to "✓ Copied!" in green for 1.5 s
    async function copyTopOrderWhisper(btn) {
      if (btn.dataset.busy) return;
      btn.dataset.busy = '1';
      let ok = false;
      try { ok = await S.copyToClipboard(btn.dataset.whisper); } catch { ok = false; }
      const view = btn.querySelector('.wfmu-mf-viewport');
      const origHTML = view.innerHTML;
      const prev = { bg: btn.style.background, bc: btn.style.borderColor, c: btn.style.color, mw: btn.style.minWidth };
      btn.style.minWidth = `${btn.offsetWidth}px`; // the box keeps its width while the text is swapped
      view.innerHTML = `<span class="wfmu-mf-text">${ok ? '✓ Copied!' : '✗ Copy failed'}</span>`;
      btn.style.background = ok ? 'rgba(74,222,128,0.25)' : 'rgba(255,138,138,0.25)';
      btn.style.borderColor = ok ? '#4ade80' : '#ff8a8a';
      btn.style.color = ok ? '#4ade80' : '#ff8a8a';
      setTimeout(() => {
        delete btn.dataset.busy;
        if (!btn.isConnected) return;
        view.innerHTML = origHTML;
        btn.style.background = prev.bg; btn.style.borderColor = prev.bc; btn.style.color = prev.c; btn.style.minWidth = prev.mw;
        setupMarquee(btn);
      }, 1500);
    }
    function renderTopOrder(applyTheme = true) {
      panel.querySelectorAll('.wfmu-ph-toporder').forEach((n) => n.remove());
      const slot = panel.querySelector('#wfmu-ph-toporder-b');
      if (slot) slot.innerHTML = '';
      const enabled = !toporderNode || T.isNodeEffectivelyEnabled(toporderNode, elementToggles);
      const side = siteOrderType === 'buy' ? 'sell' : 'buy'; // the OPPOSITE side of the tab being viewed
      const pick = enabled ? S.pickTopLiveOrder(ordersForCurrentRank(true), side, rolling?.avg) : null;
      if (pick) {
        const html = topOrderHTML(pick, side);
        (panel.querySelector('.wfmu-ph-vault') || panel.querySelector('#wfmu-ph-trend')).insertAdjacentHTML('afterend', html);
        if (slot) slot.innerHTML = html;
        panel.querySelectorAll('.wfmu-ph-toporder').forEach((b) => {
          b.addEventListener('click', (e) => { e.stopPropagation(); copyTopOrderWhisper(b); });
          setupMarquee(b);
        });
      }
      if (applyTheme) T.applyThemeToRoot(panel, theme, elementToggles);
    }
    topOrderRefresh = async (maybeRefetch) => {
      if (getItemSlug() !== slug || !document.body.contains(panel)) return;
      // "live" players change quickly: when the tab is switched and the orders are older than 45 s, refresh them first
      if (maybeRefetch && Date.now() - ordersFetchedAt > 45000) {
        try {
          const fresh = await S.fetchOrders(slug, { crossplay: fetchXp });
          if (getItemSlug() !== slug) return;
          orders = fresh; ordersFetchedAt = Date.now();
        } catch { /* keep the orders we have */ }
      }
      renderTopOrder();
    };

    const isSetPage = slug.endsWith('_set');
    const bodyEnabled = T.isNodeEffectivelyEnabled({ id: 'ph_body_group', parents: [] }, elementToggles);
    const footerEnabled = T.isNodeEffectivelyEnabled({ id: 'ph_footer_group', parents: [] }, elementToggles);
    const headerEnabled = T.isNodeEffectivelyEnabled({ id: 'ph_header_group', parents: [] }, elementToggles);
    panel.querySelector('#wfmu-ph-header').classList.toggle('wfmu-ph-header-minimal', !headerEnabled);

    if (hasRanks) {
      panel.querySelector('#wfmu-ph-tabs').insertAdjacentHTML('afterbegin',
        `<button class="wfmu-tab active" id="wfmu-rank-toggle" data-wfmu-theme="ph_rank_toggle"></button>`);
    }

    // ---- chart range data ----
    function rangePoints(range) {
      if (range === '48h') return hours48;
      if (range === '45d') return days90.slice(-45);
      if (range === '30d') return days90.slice(-30);
      if (range === '1w') return days90.slice(-8);
      return days90;
    }
    function rangeForecast(range) {
      const cfg = S.CHART_RANGES[range];
      const src = range === '48h' ? hours48 : days90;
      return src.length >= 7 ? S.calcForecast(src, cfg.forecast) : null;
    }
    function refreshToggleLabels() {
      const rt = panel.querySelector('#wfmu-range-toggle');
      const idx = S.CHART_RANGE_ORDER.indexOf(phRange);
      const next = S.CHART_RANGE_ORDER[(idx + 1) % S.CHART_RANGE_ORDER.length];
      rt.textContent = S.CHART_RANGES[phRange].label;
      rt.setAttribute('data-wfmu-tip-title', `Chart range: ${S.CHART_RANGES[phRange].label}`);
      rt.setAttribute('data-wfmu-tip', `Click to switch to ${S.CHART_RANGES[next].label}.\nCycle: 90 days → 45 days → 30 days → 1 week → 48 hours.`);
      const rk = panel.querySelector('#wfmu-rank-toggle');
      if (rk && hasRanks) {
        const ranks = rankSplit90.ranks;
        const nextRank = ranks[(ranks.indexOf(curRank) + 1) % ranks.length];
        rk.textContent = S.rankLabel(curRank, ranks);
        rk.setAttribute('data-wfmu-tip-title', 'Mod rank');
        rk.setAttribute('data-wfmu-tip', `Showing prices for ${S.rankLabel(curRank, ranks)}.\nClick to switch to ${S.rankLabel(nextRank, ranks)}. Every stat, insight and the chart recompute for the chosen rank.`);
      }
    }

    function renderBody() {
      const ordersSet = ordersForCurrentRank();
      body.innerHTML = `
        <div class="wfmu-ph-columns" ${bodyEnabled ? '' : 'style="display:none"'}>
          <div class="wfmu-ph-col-left" data-wfmu-theme="ph_col_left">
            <div class="wfmu-stats-col">${buildStatsHTML(ordersSet)}</div>
            <div class="wfmu-ph-flip-row"><div id="wfmu-ph-mini-flip"></div><div id="wfmu-ph-toporder-b"></div></div>
          </div>
          <div class="wfmu-ph-col-right" data-wfmu-theme="ph_col_right">
            <div class="wfmu-chart-wrap" id="wfmu-ph-chart-wrap" data-wfmu-theme="ph_chart_area">
              ${buildInsightsHTML()}
              <div class="wfmu-chart-canvas" id="wfmu-ph-chart"></div>
            </div>
          </div>
        </div>
        <div id="wfmu-ph-arb" ${footerEnabled ? '' : 'style="display:none"'}></div>
      `;

      const wrap = body.querySelector('#wfmu-ph-chart-wrap');
      const canvas = body.querySelector('#wfmu-ph-chart');
      function draw() {
        const pts = rangePoints(phRange);
        const hs = T.clampScale(theme?.ph_chart_area?.heightScale);
        const ws = T.clampScale(theme?.ph_chart_area?.widthScale);
        const H = Math.max(120, Math.round(210 * hs));
        wrap.style.height = `${H}px`;
        wrap.style.width = '';
        const naturalW = wrap.parentElement?.clientWidth || 360;
        const W = Math.max(180, Math.round(naturalW * Math.min(1, ws)));
        wrap.style.width = ws < 1 ? `${W}px` : '';
        if (!pts || pts.length < 2) { canvas.innerHTML = '<div class="wfmu-empty">Not enough data to chart for this view.</div>'; return; }
        const overlay = wrap.querySelector('#wfmu-ph-insights');
        const reserve = overlay && overlay.children.length ? overlay.offsetHeight + 12 : 0;
        const { html, meta } = S.buildChart(pts, W, H, rangeForecast(phRange), chartStyle, { range: phRange, topReserve: reserve, fontScale: theme?.ph_chart_area?.fontScale || 1, styleOpts: chartOpts[chartStyle] });
        canvas.innerHTML = html;
      if (overlay && meta) overlay.style.left = `${meta.padL + 2}px`;
        T.applyThemeToRoot(panel, theme, elementToggles);
        S.attachChartTooltip(canvas, meta);
      }
      draw();

      let lastObservedSize = '';
      const ro = new ResizeObserver(() => {
        const sizeKey = `${wrap.clientWidth}x${wrap.clientHeight}`;
        if (sizeKey === lastObservedSize) return;
        lastObservedSize = sizeKey;
        applyPanelWidth(panel);
        draw();
      });
      ro.observe(wrap);

      renderMiniTradeFlip(body.querySelector('#wfmu-ph-mini-flip'), ordersSet, rolling.avg, panel);
      renderTopOrder(false);

      if (isSetPage) loadArbitrage(slug, days90, body.querySelector('#wfmu-ph-arb'), panel);
      else body.querySelector('#wfmu-ph-arb').innerHTML = '<div class="wfmu-arb-empty">No set arbitrage — this item isn\'t a set.</div>';
      refreshToggleLabels();
      T.applyThemeToRoot(panel, theme, elementToggles);

      // the range toggle only needs a redraw, not a full body rebuild
      body._redraw = draw;
    }
    renderBody();

    panel.querySelector('#wfmu-range-toggle').addEventListener('click', () => {
      const idx = S.CHART_RANGE_ORDER.indexOf(phRange);
      phRange = S.CHART_RANGE_ORDER[(idx + 1) % S.CHART_RANGE_ORDER.length];
      S.storageSet({ wfmuPHRange: phRange });
      refreshToggleLabels();
      body._redraw?.();
    });

    if (hasRanks) {
      const toggleBtn = panel.querySelector('#wfmu-rank-toggle');
      toggleBtn.addEventListener('click', () => {
        const ranks = rankSplit90.ranks;
        curRank = ranks[(ranks.indexOf(curRank) + 1) % ranks.length];
        phRankPref = (ranks.length > 1 && curRank === ranks[ranks.length - 1]) ? 'max' : curRank;
        S.storageSet({ wfmuPHRankPref: phRankPref });
        ({ days90, hours48 } = currentSets());
        recomputeDerived();
        renderTrend();
        renderBody();
      });
    }

    const starBtn = panel.querySelector('#wfmu-ph-star');
    const watchlist = await S.getWatchlist();
    if (watchlist.some((w) => w.slug === slug)) starBtn.classList.add('active');
    starBtn.addEventListener('click', async () => {
      const list = await S.getWatchlist();
      if (list.some((w) => w.slug === slug)) {
        await S.removeFromWatchlist(slug);
        starBtn.classList.remove('active');
      } else {
        await S.addToWatchlist(slug, itemNameFromDOM() || slug, platPrice);
        starBtn.classList.add('active');
      }
      renderMergedWidget();
    });

    T.applyThemeToRoot(panel, theme, elementToggles);
  }

  function itemNameFromDOM() {
    const h1 = document.querySelector('h1');
    return h1 ? h1.textContent.trim() : null;
  }

  // ---- Mini trade flip --------------------------------------------------------------
  // The 💱 icon is a fixed sibling; only the text inside .wfmu-mf-viewport
  // moves. Scrolling runs on the compositor via the Web Animations API (a
  // transform animation), not by nudging scrollLeft in a requestAnimationFrame
  // loop — fractional scrollLeft steps were being rounded away (the "moves a
  // few pixels then stops" bug). It starts as soon as the pointer is on or
  // within 16px of the box, and rewinds to the start when the pointer leaves.
  const marquees = new Map(); // box element -> its cleanup function
  function clearMarquees() { Array.from(marquees.values()).forEach((fn) => fn()); marquees.clear(); }
  function setupMarquee(flipEl) {
    if (marquees.has(flipEl)) marquees.get(flipEl)();
    const text = flipEl.querySelector('.wfmu-mf-text');
    const viewport = flipEl.querySelector('.wfmu-mf-viewport');
    if (!text || !viewport) return;
    const PX_PER_SEC = 35, PAUSE_MS = 2000, MARGIN = 16;
    let anim = null, ticking = false, lastX = -9999, lastY = -9999;
    function start() {
      if (anim) return;
      const dist = text.offsetWidth - viewport.clientWidth;
      if (dist <= 2) return;
      const scrollMs = (dist / PX_PER_SEC) * 1000;
      anim = text.animate(
        [{ transform: 'translateX(0)' }, { transform: `translateX(${-dist}px)`, offset: scrollMs / (scrollMs + PAUSE_MS) }, { transform: `translateX(${-dist}px)` }],
        { duration: scrollMs + PAUSE_MS, iterations: Infinity, easing: 'linear' }
      );
    }
    function stop() { if (anim) { anim.cancel(); anim = null; } }
    function check() {
      ticking = false;
      if (!flipEl.isConnected) { cleanup(); return; }
      const r = flipEl.getBoundingClientRect();
      if (!r.width && !r.height) { stop(); return; } // hidden right now (e.g. the narrow-layout copy while the layout is wide)
      const inside = lastX >= r.left - MARGIN && lastX <= r.right + MARGIN && lastY >= r.top - MARGIN && lastY <= r.bottom + MARGIN;
      if (inside) start(); else stop();
    }
    const onMove = (e) => { lastX = e.clientX; lastY = e.clientY; if (!ticking) { ticking = true; requestAnimationFrame(check); } };
    const onLeave = () => { lastX = lastY = -9999; stop(); };
    function cleanup() {
      stop();
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
      marquees.delete(flipEl);
    }
    document.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onLeave);
    marquees.set(flipEl, cleanup);
  }

  async function renderMiniTradeFlip(container, orders, avgPrice, panel) {
    if (!avgPrice) { container.innerHTML = ''; return; }
    const best = S.pickBestOfflineSell(orders, avgPrice);
    const threshold = await S.getMiniFlipThreshold();
    if (!best || avgPrice - best.platinum < threshold) { container.innerHTML = ''; return; }
    const save = avgPrice - best.platinum;
    const seen = S.relativeTime(best.lastSeen);
    container.innerHTML = `<div class="wfmu-mini-flip" data-wfmu-theme="ph_mini_flip"${tip('Trade flip opportunity', `${best.userName} is offline with a sell order at ${best.platinum}p, while the average price is ${avgPrice}p — about ${save}p cheaper than average${seen ? ` (last seen ${seen})` : ''}.\nWhisper them for a quick flip once they are back online. Shown when the gap is at least ${threshold}p (change it in Settings).`)}><span class="wfmu-mf-icon wfmu-ico">💱</span><div class="wfmu-mf-viewport"><span class="wfmu-mf-text"><b>${S.esc(best.userName)}</b> offline at <b>${best.platinum}p</b> vs avg <b>${avgPrice}p</b> — <span class="wfmu-mf-save">save ${save}p</span>${seen ? ` <span class="wfmu-dim">(${seen})</span>` : ''}</span></div></div>`;
    T.applyThemeToRoot(panel, theme, elementToggles);
    setupMarquee(container.querySelector('.wfmu-mini-flip'));
  }

  async function loadArbitrage(slug, setDays90, container, panel) {
    container.innerHTML = `<div class="wfmu-arb-footer" data-wfmu-theme="ph_arb_section"><span class="wfmu-arb-title" data-wfmu-theme="ph_arb_row">ARBITRAGE · SET vs PARTS</span><span class="wfmu-empty">Loading…</span></div>`;
    const parts = await S.fetchItemParts(slug);
    if (getItemSlug() !== slug) return;
    if (!parts.length) { container.innerHTML = ''; return; }

    const setLast = setDays90[setDays90.length - 1];
    const setPrice = setLast ? Math.round(setLast.avg_price ?? setLast.wa_price ?? 0) : 0;
    if (!setPrice) { container.innerHTML = ''; return; }

    const results = await Promise.all(parts.map(async (p) => ({
      name: p.i18n?.en?.name ?? p.slug, slug: p.slug, qty: p.qty ?? 1,
      price: await S.fetchLatestAvgPrice(p.slug), ducats: p.ducats ?? 0,
    })));
    if (getItemSlug() !== slug) return;
    // highest ducat value first (ties: higher price first)
    results.sort((a, b) => (b.ducats - a.ducats) || ((b.price || 0) - (a.price || 0)));

    const partsTotal = results.filter((p) => p.price).reduce((s, p) => s + p.price * p.qty, 0);
    const diff = partsTotal - setPrice;
    const diffPct = setPrice ? Math.round((Math.abs(diff) / setPrice) * 100) : 0;
    let rec;
    if (diffPct < 5) rec = `<span class="wfmu-dim">≈ Fair — no significant arbitrage</span>`;
    else if (diff < 0) rec = `<span data-wfmu-theme="ph_arb_rec">Buy parts → save <b>${Math.abs(diff)}p</b> (${diffPct}%)</span>`;
    else rec = `<span data-wfmu-theme="ph_arb_rec">Buy set, sell parts → +<b>${diff}p</b> (${diffPct}%)</span>`;

    const chips = results.map((p) => `
      <a class="wfmu-arb-chip" data-wfmu-theme="ph_arb_row" href="/items/${p.slug}"${tip(p.name, `${p.price ? `Average price: ${p.price}p each${p.qty > 1 ? ` (×${p.qty} needed = ${p.price * p.qty}p)` : ''}` : 'No recent price data.'}${p.ducats ? `\nDucat value: ${p.ducats} each` : ''}\nClick to open this part.`)}>${S.esc(p.name.replace(/^.*Prime\s*/, ''))}${p.qty > 1 ? ` ×${p.qty}` : ''}: ${p.ducats ? `<span class="wfmu-arb-ducat">${S.DUCAT_SVG} ${p.ducats * (p.qty || 1)}</span> · ` : ''}<b>${p.price ? `${p.price * p.qty}p` : '—'}</b></a>`).join('');

    container.innerHTML = `
      <div class="wfmu-arb-footer" data-wfmu-theme="ph_arb_section">
        <span class="wfmu-arb-title" data-wfmu-theme="ph_arb_row">ARBITRAGE</span>
        <div class="wfmu-arb-chips">${chips}</div>
        <span class="wfmu-arb-vs" data-wfmu-theme="ph_arb_row"${tip('Set vs parts', `Buying every part separately costs ${partsTotal}p; the complete set sells for ${setPrice}p.\nA gap of 5% or more is flagged as an arbitrage opportunity.`)}>Parts <b>${partsTotal}p</b> vs Set <b>${setPrice}p</b></span>
        <span class="wfmu-arb-rec">${rec}</span>
      </div>`;
    T.applyThemeToRoot(panel, theme, elementToggles);
  }

  // =============================================================================
  // Merged Watchlist + Auto Updater docked widget
  // =============================================================================
  let widgetMode = 'watchlist';
  let widgetCollapsed = true;
  let updaterSettings = { rateLimitMs: 340, orderScope: 'both', openHiddenTabForAutoRun: true, onlyVisible: true, refreshProfile: true, refreshCountdown: 3, warnSeconds: 10 };
  let updaterSchedule = { enabled: false, intervalValue: 30, intervalUnit: 'min', intervalSeconds: 1800, nextRunAt: null };
  let updaterStats = { lastRunAt: null, lastResult: null };
  let updaterStatusColors = { idle: '#9aa4b2', running: '#5b8cff', ok: '#4ade80', err: '#ff6b6b', warn: '#fb923c', interrupted: '#f4c542' };
  let updaterDotState = 'idle';
  // Status shown in the Updater body lives here (not just in the DOM) so it
  // survives collapse/expand, mode switches and any re-render of the widget.
  const upd = { l1: 'Idle', l2: 'No scheduled updates', progress: 0, running: false, stopRequested: false, holdUntil: 0, mirror: false, remoteRunId: null, currentRunId: null, ownerTabId: null, trigger: null, onlyVisible: true, hidden: 0, beatTimer: null };
  // ---- the Updater's run state is SHARED between all warframe.market tabs -------------------------------------------
  // The tab that runs an update (the "owner") publishes its status / progress into chrome.storage.session whenever it changes
  // (plus a heartbeat every 4 s). Every other tab that is VISIBLE mirrors it live: the same status, progress bar and Stop button
  // show everywhere, and a tab opened mid-run picks the run up at once. Hidden tabs do no work at all: they catch up the moment
  // they become visible, so any number of open tabs costs nothing. If the owner vanishes (tab closed / reloaded / crashed),
  // background.js notices, marks the run interrupted and re-arms the schedule.
  const RUN_KEY = 'wfmuUpdaterRun', STOP_KEY = 'wfmuUpdaterStop', RUN_STALE_MS = 60000; // 60 s: a hidden tab's timers can be throttled to one per minute, and the background script pings the page before it ever calls a run dead
  let pendingRemoteRun; // newest run state that arrived while this tab was hidden (undefined = nothing)
  async function sessGet(k) { try { if (!S.isExtensionContextValid()) return null; const o = await chrome.storage.session.get([k]); return o[k] || null; } catch { return null; } }
  async function sessSet(o) { try { if (S.isExtensionContextValid()) await chrome.storage.session.set(o); } catch { /* ignore */ } }
  function isFreshRun(st) { return !!(st && st.running && Date.now() - (st.beat || 0) < RUN_STALE_MS); }
  function publishRun() {
    if (upd.mirror || !upd.currentRunId) return;
    sessSet({ [RUN_KEY]: { runId: upd.currentRunId, owner: upd.ownerTabId, ownerToken: upd.ownerToken, running: true, l1: upd.l1, l2: upd.l2, progress: upd.progress, dotState: 'running', trigger: upd.trigger, onlyVisible: upd.onlyVisible, hidden: upd.hidden || 0, total: upd.total || 0, scopeTotal: upd.scopeTotal || 0, visibleTotal: upd.visibleTotal || 0, counts: upd.counts || null, entries: upd.logRef ? upd.logRef.slice(-300) : [], beat: Date.now() } });
  }
  // This tab's id (asked once from the background script). A page that was refreshed in the middle of an update uses it to recognise
  // that it WAS the page running that update: the run died with the old page, so it is interrupted at once instead of staying "running".
  let myTabId = null;
  const myTabIdPromise = (async () => { try { const r = await chrome.runtime.sendMessage({ type: 'GET_TAB_ID' }); myTabId = r && r.tabId != null ? r.tabId : null; } catch { /* ignore */ } return myTabId; })();
  const holdLeft = (st) => Math.max(1500, (st.stateMs || 10000) - (Date.now() - (st.endedAt || Date.now())));
  function isFreshFinal(st) { return !!(st && st.running === false && st.interrupted && Date.now() - (st.endedAt || 0) < (st.stateMs || 10000)); }
  // the yellow "Update interrupted" notice in this tab
  function showInterrupted(progress, ms, l2) {
    upd.mirror = false; upd.running = false; upd.stopRequested = false; upd.remoteRunId = null;
    refreshRunButton();
    setUpd('Update interrupted', l2 || 'Likely due to page refresh', progress, ms);
    setUpdaterDotState('interrupted');
    setTimeout(() => { if (!upd.running && updaterDotState === 'interrupted') setUpdaterDotState('idle'); }, ms);
  }
  // How a run can end without its page (shown in every tab, and the last line of the run in the log): defined in shared.js, because the background script uses the same texts
  const INTERRUPT_WHY = S.INTERRUPT_WHY;
  // A per-tab token kept in sessionStorage (it survives a refresh of the tab): lets a refreshed page recognise "I was the one running
  // that update" even when the background script cannot tell it its tab id (e.g. an older background script still running).
  function tabToken() { try { let t = sessionStorage.getItem('wfmuTabToken'); if (!t) { t = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('wfmuTabToken', t); } return t; } catch { return null; } }
  const isMine = (st) => { if (!st) return false; if (myTabId != null && st.owner != null) return st.owner === myTabId; const t = tabToken(); return !!t && st.ownerToken === t; };
  // Closes a run whose page is gone (any page can do it, not only the background script): S.finishInterruptedRun writes the final
  // interrupted state for every tab, updates the last-run statistics ("Last run" line + minimum interval) and writes the log.
  // The schedule is re-armed afterwards by the background script; an interrupted SCHEDULED run must never leave it un-armed.
  async function finalizeInterrupted(run, why) {
    let res = null;
    try { res = await S.finishInterruptedRun(run.runId, why, RUN_STALE_MS); } catch (e) { console.warn('[WFM Utility] closing the interrupted run failed:', e); }
    if (res) {
      console.log('[WFM Utility] update interrupted (' + why + '): run ' + run.runId + ', ' + res.ok + ' of ' + (res.total || '?') + ' orders had been updated');
      try { chrome.runtime.sendMessage({ type: 'UPDATER_RUN_INTERRUPTED', runId: run.runId, scheduled: res.scheduled }); } catch { /* ignore */ }
    }
    // Whoever closed the run (this page, the background script, another tab), the schedule has to be armed again. The background script
    // normally does it; a moment later the page checks and, when the stored schedule is still overdue, re-arms it itself.
    ensureScheduleArmed('an interrupted update (' + why + ')');
  }
  const scheduleSecondsOf = (s) => Math.max(60, Number(s.intervalSeconds) || (Number(s.intervalMinutes) || 30) * 60);
  // Writes a fresh next-run time and asks the background script to apply the schedule: exactly what ticking / unticking "Auto-update every"
  // does (that path is known to work). Used when an interrupted or lost run left the schedule overdue.
  async function forceRearm(why) {
    const s = await S.getUpdaterSchedule();
    if (!s || !s.enabled) return false;
    if (Number(s.nextRunAt) > Date.now() + 3000) return false; // another tab or the background script armed it in the meantime
    const next = Date.now() + scheduleSecondsOf(s) * 1000;
    updaterSchedule = { ...updaterSchedule, ...s, nextRunAt: next };
    await S.setUpdaterSchedule(updaterSchedule);
    let reply;
    try { reply = await chrome.runtime.sendMessage({ type: 'UPDATER_SCHEDULE_CHANGED', schedule: updaterSchedule }); } catch (e) { reply = 'no answer (' + String((e && e.message) || e).slice(0, 80) + ')'; }
    S.noteSchedule('Schedule re-armed by the page (' + why + '); the background script answered ' + JSON.stringify(reply) + ' \u2014 next update at ' + new Date(next).toLocaleTimeString());
    return true;
  }
  async function ensureScheduleArmed(why) {
    await S.sleep(2500);
    if (!S.isExtensionContextValid()) return;
    const { wfmuUpdaterSchedule: s } = await S.storageGet(['wfmuUpdaterSchedule']);
    if (!s || !s.enabled || !Number(s.nextRunAt)) return;
    if (Number(s.nextRunAt) > Date.now() + 3000) return; // armed
    await forceRearm(why);
  }
  async function checkOwnInterruptedRun() {
    const run = await sessGet(RUN_KEY);
    await Promise.race([myTabIdPromise, new Promise((r) => setTimeout(r, 1500))]);
    console.log('[WFM Utility] update state at page load:', run ? { runId: run.runId, running: run.running, ageMs: Date.now() - (run.beat || 0), owner: run.owner, ownerToken: run.ownerToken } : null, { myTabId, myToken: tabToken() });
    if (!isFreshRun(run) || upd.currentRunId || !isMine(run)) return;
    showInterrupted(run.progress, 10000, INTERRUPT_WHY.refresh.l2); // at once, in this tab
    await finalizeInterrupted(run, 'refresh'); // state + log, for every tab
  }
  checkOwnInterruptedRun();
  // show another tab's run here: status, progress bar, state colour, Stop button
  function applyRemoteRun(st) {
    if (!st || (upd.currentRunId && st.runId === upd.currentRunId)) return; // nothing, or my own run
    if (isFreshRun(st) && !(isMine(st) && !upd.currentRunId)) { // (a fresh run owned by THIS tab while it runs nothing is its own dead run from before a refresh)
      upd.mirror = true; upd.running = true; upd.remoteRunId = st.runId; upd.mirrorBeat = st.beat; upd.lastRemote = st;
      setUpd(st.l1, st.l2, st.progress, 60000);
      setUpdaterDotState('running');
      refreshRunButton();
    } else if (upd.mirror || isFreshFinal(st)) { // it ended (or was interrupted): take over its final status the way a local run shows it
      upd.mirror = false; upd.running = false; upd.stopRequested = false; upd.remoteRunId = null;
      refreshRunButton();
      if (st.running === false && st.l1) {
        setUpd(st.l1, st.l2, st.progress, st.interrupted ? holdLeft(st) : 12000);
        setUpdaterDotState(st.dotState || 'ok');
        setTimeout(() => { if (!upd.running) setUpdaterDotState('idle'); }, st.interrupted ? holdLeft(st) : (st.stateMs || 8000));
      } else { upd.holdUntil = 0; setUpdaterDotState('idle'); refreshIdleStatus(updaterSchedule); }
    }
  }
  function onSessionChanged(changes) {
    const stop = changes[STOP_KEY] && changes[STOP_KEY].newValue;
    if (stop && upd.currentRunId && !upd.mirror && stop.runId === upd.currentRunId) { upd.stopRequested = true; setUpd(upd.l1, 'Stopping after this order\u2026'); } // another tab pressed Stop
    if (changes[RUN_KEY]) { if (document.visibilityState === 'visible') applyRemoteRun(changes[RUN_KEY].newValue); else pendingRemoteRun = changes[RUN_KEY].newValue || null; }
  }
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    const st = pendingRemoteRun !== undefined ? pendingRemoteRun : await sessGet(RUN_KEY);
    pendingRemoteRun = undefined;
    applyRemoteRun(st);
  });
  // a reload / close of the page that runs the update ends the run: tell the background script at once (it also notices by itself)
  window.addEventListener('pagehide', () => {
    if (upd.running && !upd.mirror && upd.currentRunId) { try { chrome.runtime.sendMessage({ type: 'UPDATER_OWNER_GONE', runId: upd.currentRunId, reason: 'refresh' }); } catch { /* ignore */ } }
  });
  let idleTickerInterval = null;
  const OVERDUE_MS = 45000; let lastOverdueNudge = 0;
  const SYNC_ICON_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0 0 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 0 0 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>';

  function applyWidgetPosition(el, pos) {
    el.style.top = el.style.bottom = el.style.left = el.style.right = 'auto';
    const val = `${pos.offsetX}${pos.unit}`;
    const val2 = `${pos.offsetY}${pos.unit}`;
    if (pos.corner.includes('bottom')) el.style.bottom = val2; else el.style.top = val2;
    if (pos.corner.includes('right')) el.style.right = val; else el.style.left = val;
  }

  async function toggleWidgetCollapsed() {
    widgetCollapsed = !widgetCollapsed;
    await S.setWidgetCollapsed(widgetCollapsed);
    renderMergedWidget();
  }
  async function toggleWidgetMode() {
    widgetMode = widgetMode === 'watchlist' ? 'updater' : 'watchlist';
    await S.setUpdaterMode(widgetMode);
    renderMergedWidget();
  }

  function collapsedCircleHTML() {
    if (widgetMode === 'watchlist') {
      return `<button class="wfmu-wl-star-btn" id="wfmu-wl-toggle" data-wfmu-theme="wl_collapsed_star"${tip('Watchlist', 'Click to expand your watchlist. While the order updater runs in the background the star spins and shows its state colour (blue running, green done, red failed, orange nothing to update, yellow interrupted).')}><span class="wfmu-star-glyph">★</span></button>`;
    }
    const color = updaterStatusColors[updaterDotState] || updaterStatusColors.idle;
    return `<button class="wfmu-wl-star-btn wfmu-updater-pea${updaterDotState === 'running' ? ' spinning' : ''}" id="wfmu-wl-toggle" data-wfmu-theme="upd_collapsed" style="color:${color}"${tip('WFM Updater', 'Click to expand the order updater. The colour shows the state: grey idle, blue running, green done, red failed, orange nothing to update, yellow interrupted.')}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0 0 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 0 0 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
    </button>`;
  }

  async function renderMergedWidget() {
    let widget = document.getElementById('wfmu-wl-widget');
    if (!widget) {
      widget = document.createElement('div');
      widget.id = 'wfmu-wl-widget';
      widget.className = 'wfmu-wl-widget';
      document.body.appendChild(widget);
    }
    // The OUTER widget element carries no theme id and starts every render
    // with a clean inline style. Previously it was themed as the header (or
    // collapsed circle), so the expanded header's width/background stayed on
    // it after collapsing — that was the long translucent bar flashing
    // behind the circle. Only the inner header/body/circle are themed now.
    widget.removeAttribute('style');
    widget.removeAttribute('data-wfmu-theme');
    const pos = await S.getWidgetPosition();
    applyWidgetPosition(widget, pos);
    widget.classList.toggle('collapsed', widgetCollapsed);
    const headerThemeId = widgetMode === 'watchlist' ? 'wl_header' : 'upd_header';
    const bodyThemeId = widgetMode === 'watchlist' ? 'wl_body' : 'upd_body';

    if (widgetCollapsed) {
      widget.innerHTML = collapsedCircleHTML();
      widget.querySelector('#wfmu-wl-toggle').addEventListener('click', () => toggleWidgetCollapsed());
    } else {
      const headerTitleHTML = widgetMode === 'watchlist'
        ? `<span><span class="wfmu-wl-title-star" style="color:${theme?.wl_collapsed_star?.textColor || '#f4c542'}">★</span> Watchlist</span><span class="wfmu-upd-indicator" id="wfmu-upd-indicator" style="display:none">${SYNC_ICON_SVG}</span>`
        : `<span><span class="wfmu-updater-dot" style="background:${updaterStatusColors[updaterDotState] || updaterStatusColors.idle}"></span> WFM Updater</span>`;
      widget.innerHTML = `
        <div class="wfmu-wl-header" data-wfmu-theme="${headerThemeId}">
          <button class="wfmu-wl-mode-title" id="wfmu-wl-mode-toggle"${tip('Switch mode', `Click to switch between the Watchlist and the WFM order updater. Currently: ${widgetMode === 'watchlist' ? 'Watchlist' : 'WFM Updater'}.`)}>${headerTitleHTML}</button>
          <button class="wfmu-icon-sm" id="wfmu-wl-open-bundle"${tip('Bundle Finder', 'Find sellers who hold several of your watchlist items.')}>🎒</button>
          <button class="wfmu-icon-sm" id="wfmu-wl-open-tradeflip"${tip('Trade Flip', 'Scan lists for offline sellers below average.')}>💱</button>
          <button class="wfmu-icon-sm" id="wfmu-wl-open-settings"${tip('Settings', 'Open WFM Utility settings.')}>⚙️</button>
          <button class="wfmu-icon-sm" id="wfmu-wl-toggle"${tip('Collapse', 'Shrink the widget to a small circle.')}>▾</button>
        </div>
        <div class="wfmu-wl-body" id="wfmu-wl-body" data-wfmu-theme="${bodyThemeId}"></div>
      `;
      widget.querySelector('#wfmu-wl-open-bundle').addEventListener('click', () => openPage('bundle'));
      widget.querySelector('#wfmu-wl-open-tradeflip').addEventListener('click', () => openPage('tradeflip'));
      widget.querySelector('#wfmu-wl-open-settings').addEventListener('click', () => openPage('settings'));
      widget.querySelector('#wfmu-wl-toggle').addEventListener('click', () => toggleWidgetCollapsed());
      widget.querySelector('#wfmu-wl-mode-toggle').addEventListener('click', () => toggleWidgetMode());
      // clicking empty space in the header collapses the widget; only the title switches mode
      widget.querySelector('.wfmu-wl-header').addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        toggleWidgetCollapsed();
      });

      if (widgetMode === 'watchlist') await renderWatchlistBody(widget.querySelector('#wfmu-wl-body'));
      else await renderUpdaterBody(widget.querySelector('#wfmu-wl-body'));
    }
    T.applyThemeToRoot(widget, theme, elementToggles);
    applyStateVisuals();
    observeWidgetContent(widget);
  }

  // Content inside the widget changes size on its own (status text wraps, the schedule note gets longer,
  // rows are added). A scaled element has an explicit pixel height measured earlier, so such growth was
  // clipped (the cut-off "Last run" line). Whenever the content's size changes, sizes are re-measured.
  let widgetRO = null;
  function observeWidgetContent(widget) {
    if (widgetRO) { widgetRO.disconnect(); widgetRO = null; }
    const inner = widget.querySelector('.wfmu-upd-body, .wfmu-wl-list');
    if (!inner) return;
    const sizeKey = () => `${inner.offsetWidth}x${inner.offsetHeight}`;
    let lastKey = sizeKey(), timer = null;
    widgetRO = new ResizeObserver(() => {
      if (sizeKey() === lastKey) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        T.applyThemeToRoot(widget, theme, elementToggles);
        applyStateVisuals();
        lastKey = sizeKey();
      }, 60);
    });
    widgetRO.observe(inner);
  }

  async function renderWatchlistBody(body) {
    const list = await S.getWatchlist();
    const rows = list.length === 0
      ? '<div class="wfmu-empty">No items yet. Click ★ on any item page.</div>'
      : list.map((w) => `
        <div class="wfmu-wl-item-row" data-wfmu-theme="wl_item_row">
          <a href="/items/${w.slug}">${S.esc(w.name)}</a>
          <span>${w.lastPrice != null ? `${w.lastPrice}p` : '—'}</span>
          <div class="wfmu-wl-alerts">
            Below <input type="number" class="wfmu-wl-alert" data-slug="${w.slug}" data-dir="below" value="${w.alert?.below ?? ''}">
            Above <input type="number" class="wfmu-wl-alert" data-slug="${w.slug}" data-dir="above" value="${w.alert?.above ?? ''}">
            <button class="wfmu-wl-remove" data-slug="${w.slug}">✕</button>
          </div>
        </div>`).join('');
    body.innerHTML = `<div class="wfmu-wl-list">${rows}</div>`;
    body.querySelectorAll('.wfmu-wl-remove').forEach((btn) => btn.addEventListener('click', async () => {
      await S.removeFromWatchlist(btn.dataset.slug);
      renderMergedWidget();
    }));
    body.querySelectorAll('.wfmu-wl-alert').forEach((input) => input.addEventListener('change', async () => {
      const wl = await S.getWatchlist();
      const item = wl.find((w) => w.slug === input.dataset.slug);
      if (!item) return;
      item.alert = item.alert || {};
      item.alert[input.dataset.dir] = input.value ? Number(input.value) : null;
      await S.setWatchlist(wl);
    }));
  }

  // ---- WFM Updater body ---------------------------------------------------------
  function scopeLabel(scope) { return scope === 'sell' ? 'Update Sell Orders' : scope === 'buy' ? 'Update Buy Orders' : 'Update All Orders'; }

  function writeUpdStatus() {
    const l1 = document.getElementById('wfmu-upd-l1');
    const l2 = document.getElementById('wfmu-upd-l2');
    const bar = document.getElementById('wfmu-upd-progress');
    if (l1) l1.textContent = upd.l1;
    if (l2) l2.textContent = upd.l2 || '';
    if (l2) l2.style.display = upd.l2 ? '' : 'none';
    if (bar) bar.style.width = `${upd.progress}%`;
  }
  function setUpd(l1, l2, progress, holdMs) {
    upd.l1 = l1; upd.l2 = l2 || '';
    if (progress != null) upd.progress = progress;
    if (holdMs) upd.holdUntil = Date.now() + holdMs;
    writeUpdStatus();
  if (upd.running && !upd.mirror) publishRun(); // the other tabs follow every change of the run's status
}
  function refreshRunButton() {
    const btn = document.getElementById('wfmu-upd-run');
    if (!btn) return;
    btn.textContent = upd.running ? 'Stop' : scopeLabel(updaterSettings.orderScope);
    btn.classList.toggle('wfmu-upd-stop', upd.running);
  }
  function writeLastRun() {
    const el = document.getElementById('wfmu-upd-last');
    if (!el) return;
    if (!updaterStats.lastRunAt) { el.innerHTML = 'No runs yet.'; return; }
    const r = updaterStats.lastResult || {};
    const time = new Date(updaterStats.lastRunAt).toLocaleTimeString();
    el.textContent = `Last run: ${time} — ${r.ok ?? 0} ok / ${r.fail ?? 0} failed / ${r.skipped ?? 0} skipped${r.interrupted ? ' (interrupted)' : ''}`;
  }
  // orders one run will touch: the visible ones while "Only visible items" is on (known after one run with this version), else everything in scope
  function runOrderCount() {
    const r = updaterStats.lastResult || {};
    return updaterSettings.onlyVisible !== false ? (r.visibleTotal ?? r.total) : (r.scopeTotal ?? r.total);
  }
  function minScheduleSecs() { return S.minScheduleSeconds(runOrderCount(), updaterSettings.rateLimitMs); }

  // the "Only visible" toggle next to the order dropdown: lit (class on) while the option is on
  function syncOnlyVisibleTab() {
    const b = document.getElementById('wfmu-upd-only-visible');
    if (!b) return;
    const on = updaterSettings.onlyVisible !== false;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }

  async function renderUpdaterBody(body) {
    body.innerHTML = `
      <div class="wfmu-upd-body">
        <div class="wfmu-upd-status" data-wfmu-theme="upd_status">
          <div class="wfmu-upd-status-l1" id="wfmu-upd-l1"></div>
          <div class="wfmu-upd-status-l2" id="wfmu-upd-l2"></div>
        </div>
        <div class="wfmu-upd-progress-wrap" data-wfmu-theme="upd_progress"><div class="wfmu-upd-progress-fill" id="wfmu-upd-progress" data-wfmu-theme="upd_progress_fill" style="width:0%"></div></div>
        <div class="wfmu-upd-scope-row">
        <select id="wfmu-upd-scope" class="wfmu-upd-select" data-wfmu-theme="upd_scope_select"${tip('Which orders', 'Choose whether to refresh your sell orders, your buy orders, or both.')}>
          <option value="both">Sell + Buy</option>
          <option value="sell">Sell only</option>
          <option value="buy">Buy only</option>
        </select>
        <button type="button" class="wfmu-upd-ov-tab ${updaterSettings.onlyVisible !== false ? 'on' : ''}" id="wfmu-upd-only-visible" aria-pressed="${updaterSettings.onlyVisible !== false}" data-wfmu-theme="upd_only_visible"${tip('Only visible items', 'Click to switch it on or off. On: orders you have hidden (not shown to other players) are left out, because relisting them changes nothing for anyone and only makes the update take longer. Off: every order is updated.')}>Only visible</button>
        </div>
        <button class="wfmu-btn wfmu-upd-run-btn" id="wfmu-upd-run" data-wfmu-theme="upd_run_btn"${tip('Relist orders', 'Re-saves each of your orders unchanged, which moves them back to the top of warframe.market\'s listings. Prices, quantities and visibility are never altered.')}></button>
        <div class="wfmu-upd-row wfmu-upd-schedule-row" data-wfmu-theme="upd_schedule_row"${tip('Auto-update', 'Relists all your orders automatically, over and over, at the interval you pick here. It needs a warframe.market tab to be open, and the shortest interval allowed is shown below (one full pass has to finish first). The wait for the next run starts when the previous run has finished.')}>
          <label><input type="checkbox" id="wfmu-upd-sched-enabled" ${updaterSchedule.enabled ? 'checked' : ''}> Auto-update every</label>
          <input type="number" id="wfmu-upd-sched-value" min="1" value="${updaterSchedule.intervalValue}">
          <select id="wfmu-upd-sched-unit" class="wfmu-upd-select-sm">
            <option value="sec">secs</option><option value="min">mins</option><option value="hour">hours</option>
          </select>
        </div>
        <div class="wfmu-upd-sched-note" id="wfmu-upd-sched-note" data-wfmu-theme="upd_sched_note"></div>
        <div class="wfmu-upd-last" id="wfmu-upd-last" data-wfmu-theme="upd_last"${tip('Open the log', 'Click to open the session log with every order from the last runs.')}></div>
      </div>
    `;
    const scopeSel = body.querySelector('#wfmu-upd-scope');
    scopeSel.value = updaterSettings.orderScope;
    body.querySelector('#wfmu-upd-sched-unit').value = updaterSchedule.intervalUnit;
    scopeSel.addEventListener('change', async (e) => {
      updaterSettings.orderScope = e.target.value;
      await S.setUpdaterSettings(updaterSettings);
      refreshRunButton();
    });
    body.querySelector('#wfmu-upd-run').addEventListener('click', () => {
      if (upd.running) { upd.stopRequested = true; if (upd.mirror) sessSet({ [STOP_KEY]: { runId: upd.remoteRunId, at: Date.now() } }); /* the tab that runs it stops after this order */ setUpd(upd.l1, 'Stopping after this order…'); return; }
      runUpdaterPass('manual');
    });
    body.querySelector('#wfmu-upd-only-visible').addEventListener('click', async () => {
      updaterSettings.onlyVisible = updaterSettings.onlyVisible === false; // flip: on -> off, off -> on
      syncOnlyVisibleTab();
      await S.setUpdaterSettings(updaterSettings);
      updateSchedNote(); // the minimum interval depends on how many orders a run will touch
    });
    body.querySelector('#wfmu-upd-sched-enabled').addEventListener('change', async (e) => {
      updaterSchedule.enabled = e.target.checked;
      await commitSchedule();
    });
    body.querySelector('#wfmu-upd-sched-value').addEventListener('change', commitSchedule);
    body.querySelector('#wfmu-upd-sched-unit').addEventListener('change', commitSchedule);
    body.querySelector('#wfmu-upd-last').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_LOGS_PAGE' }));
    refreshIdleStatus(updaterSchedule); // right now, from the schedule already in memory — no blank line while the ticker warms up
    writeUpdStatus();
    refreshRunButton();
    writeLastRun();
    updateSchedNote();
    startIdleTicker();
    { const liveRun = await sessGet(RUN_KEY); if (isFreshRun(liveRun) || isFreshFinal(liveRun)) applyRemoteRun(liveRun); } // an update is running in another tab: show it here too
  }

  function updateSchedNote(msg) {
    const el = document.getElementById('wfmu-upd-sched-note');
    if (!el) return;
    el.textContent = msg || `Minimum: ${S.formatInterval(minScheduleSecs())}${runOrderCount() ? ` (${runOrderCount()} ${updaterSettings.onlyVisible !== false ? 'visible ' : ''}orders × ${updaterSettings.rateLimitMs} ms + 6 s, never under 1 min)` : ' (1 min until your first run tells us how many orders you have)'}`;
  }

  // Validates against the minimum interval (a full pass must finish before
  // the next one starts), stores value+unit and the canonical seconds, and
  // tells background.js to rebuild its alarm.
  async function commitSchedule() {
    const valEl = document.getElementById('wfmu-upd-sched-value');
    const unitEl = document.getElementById('wfmu-upd-sched-unit');
    if (!valEl || !unitEl) return;
    const unit = unitEl.value;
    let value = Math.max(1, Number(valEl.value) || 1);
    let seconds = Math.round(value * S.UNIT_SECONDS[unit]);
    const min = minScheduleSecs();
    let note = null;
    if (seconds < min) {
      seconds = min;
      value = Math.ceil(min / S.UNIT_SECONDS[unit]);
      seconds = value * S.UNIT_SECONDS[unit];
      note = `Raised to the minimum: ${S.formatInterval(min)}.`;
    }
    valEl.value = value;
    updaterSchedule = { ...updaterSchedule, enabled: document.getElementById('wfmu-upd-sched-enabled')?.checked ?? updaterSchedule.enabled, intervalValue: value, intervalUnit: unit, intervalSeconds: seconds };
    updaterSchedule.nextRunAt = updaterSchedule.enabled ? Date.now() + seconds * 1000 : null;
    await S.setUpdaterSchedule(updaterSchedule);
    chrome.runtime.sendMessage({ type: 'UPDATER_SCHEDULE_CHANGED', schedule: updaterSchedule });
    updateSchedNote(note);
  }

  // Colours the updater state onto whatever is visible: the collapsed circle (spinning
  // arrows in Updater mode, the star in Watchlist mode), the header dot, and the small
  // arrows beside the Watchlist title. Called after every render AND after every theme
  // application, because the theme writes its own inline text colour and would otherwise
  // win (that is why the collapsed icon stayed grey while running). `!important` keeps
  // the state colour above the theme's inline colour.
  function applyStateVisuals() {
    const widget = document.getElementById('wfmu-wl-widget');
    if (!widget) return;
    const active = updaterDotState !== 'idle';
    // the "nothing to update" warning tints the status text through a class, so the theme's own inline text colour is left alone and comes back when it ends
    widget.style.setProperty('--wfmu-upd-warn', (updaterDotState === 'interrupted' ? updaterStatusColors.interrupted : updaterStatusColors.warn) || '#fb923c');
    widget.querySelector('.wfmu-upd-status')?.classList.toggle('wfmu-upd-warn', updaterDotState === 'warn' || updaterDotState === 'interrupted');
    const running = updaterDotState === 'running';
    const color = updaterStatusColors[updaterDotState] || updaterStatusColors.idle;
    if (widgetCollapsed) {
      const btn = widget.querySelector('#wfmu-wl-toggle');
      if (btn) {
        if (widgetMode === 'updater') {
          btn.style.setProperty('color', color, 'important');
          btn.classList.toggle('spinning', running);
        } else {
          const st = theme?.wl_collapsed_star || {};
          const base = T.hexToRgbaStr(st.textColor || '#f4c542', st.textOpacity ?? 1);
          btn.style.setProperty('color', active ? color : base, 'important');
          btn.classList.toggle('star-spinning', running);
        }
      }
    }
    const dot = widget.querySelector('.wfmu-updater-dot');
    if (dot) dot.style.background = color;
    const ind = widget.querySelector('#wfmu-upd-indicator');
    if (ind) {
      ind.style.display = (widgetMode === 'watchlist' && active) ? '' : 'none';
      ind.style.color = color;
      ind.classList.toggle('spinning', running);
    }
  }
  async function setUpdaterDotState(state) {
    updaterDotState = state;
    applyStateVisuals();
  }

  // Idle line + schedule line: "Idle / No scheduled updates", "Idle / Next update at …", "Update starts in Ns".
  function refreshIdleStatus(sched) {
    if (upd.running || widgetMode !== 'updater' || Date.now() < upd.holdUntil) return;
    if (!sched || !sched.enabled || !sched.nextRunAt) { setUpd('Idle', 'No scheduled updates', 0); return; }
    const msLeft = sched.nextRunAt - Date.now();
    if (msLeft <= 0) {
      // Normally the run starts within seconds of the alarm. When the schedule has been overdue for a long time the run it was meant
      // for died (or never started): the page re-arms the schedule itself (see forceRearm) instead of showing "Update starting…" for ever.
      if (msLeft < -OVERDUE_MS) {
        setUpd('Idle', 'Rescheduling the next update…', 0);
        if (Date.now() - lastOverdueNudge > 60000) { lastOverdueNudge = Date.now(); forceRearm('the schedule was overdue for more than ' + Math.round(OVERDUE_MS / 1000) + ' s').catch(() => {}); }
        return;
      }
      setUpd('Idle', 'Update starting…', 0);
      return;
    }
    if (msLeft <= 10000) { setUpd(`Update starts in ${Math.ceil(msLeft / 1000)}s`, '', 0); return; }
    setUpd('Idle', `Next update at ${new Date(sched.nextRunAt).toLocaleTimeString()}`, 0);
  }
  function startIdleTicker() {
    if (idleTickerInterval) clearInterval(idleTickerInterval);
    idleTickerInterval = setInterval(async () => {
      if (!S.isExtensionContextValid()) { clearInterval(idleTickerInterval); return; }
    if (upd.mirror && Date.now() - (upd.mirrorBeat || 0) > RUN_STALE_MS + 5000) { // the tab that was running it vanished and nobody reported it (yet)
      const gone = upd.lastRemote; upd.mirror = false; upd.running = false; upd.holdUntil = 0; refreshRunButton(); setUpdaterDotState('idle');
      if (gone) finalizeInterrupted(gone, 'stalled'); // the first visible tab that notices closes the run properly (state + log) instead of leaving it open
    }
      if (upd.running || widgetMode !== 'updater' || Date.now() < upd.holdUntil) return;
      if (!document.getElementById('wfmu-upd-l1')) return;
      const { wfmuUpdaterSchedule } = await S.storageGet(['wfmuUpdaterSchedule']);
      refreshIdleStatus(wfmuUpdaterSchedule || updaterSchedule);
    }, 1000);
  }

  function startRefreshCountdown(seconds) {
    let n = seconds;
    const tick = () => {
      upd.holdUntil = Date.now() + 1500;
      setUpd(upd.l1, `Refreshing in ${n}s`, 100);
      if (n <= 0) { location.reload(); return; }
      n--;
      setTimeout(tick, 1000);
    };
    tick();
  }

  // After a run ONLY the profile page of the logged-in user is refreshed (it lists the orders that were just relisted):
  //  - the tab the run happened in counts down and reloads only if it IS that profile page;
  //  - every other tab at https://warframe.market/profile/<me>, foreground or background, is reloaded by background.js;
  //  - nothing else is touched, and nothing happens when no profile page is open.
  async function refreshProfilePages(mePromise, runId) {
    if (updaterSettings.refreshProfile === false) return;
    const me = await Promise.race([mePromise, new Promise((r) => setTimeout(() => r(null), 4000))]);
    const names = me ? [...new Set([me.name, me.slug].filter(Boolean).map((n) => String(n).toLowerCase()))] : [];
    if (!names.length) {
      console.warn('[WFM Utility] profile page not refreshed: could not read the logged-in user name (GET /v2/me).');
      await S.appendUpdaterLogs([{ ts: Date.now(), run: runId, message: 'ℹ Profile page not refreshed — your user name could not be read (GET /v2/me)' }]);
      return;
    }
    let reloaded = null; // how many OTHER tabs showing your profile page the background script reloaded (null = it could not be asked)
    try { const reply = await chrome.runtime.sendMessage({ type: 'REFRESH_PROFILE_TABS', names }); if (reply && reply.ok) reloaded = reply.reloaded; } catch { /* extension reloaded mid-run */ }
    const here = S.profileNameFromUrl(location.href);
    const onProfile = !!(here && names.includes(here));
    const secs = Number(updaterSettings.refreshCountdown);
    const wait = Number.isFinite(secs) ? Math.max(0, Math.round(secs)) : 3;
    const tabsText = (n) => `${n} profile tab${n === 1 ? '' : 's'}`;
    // what was decided goes into the log, so it is visible on the log page which page was (not) refreshed and why
    const note = onProfile
      ? `ℹ Profile page refreshed: this tab is your profile page (${names[0]}) and reloads in ${wait} s${reloaded ? `; ${tabsText(reloaded)} in other tabs reloaded too` : ''}`
      : reloaded
        ? `ℹ Profile page refreshed in ${tabsText(reloaded)} — the page this update was started on was left alone`
        : reloaded === 0
          ? `ℹ No open tab shows your profile page (warframe.market/profile/${names[0]}) — nothing was refreshed, the page this update was started on was left alone`
          : 'ℹ Could not ask the browser to refresh your profile page — nothing was refreshed';
    await S.appendUpdaterLogs([{ ts: Date.now(), run: runId, message: note }]);
    if (onProfile) startRefreshCountdown(wait);
  }

  async function runUpdaterPass(trigger, onClaim) {
    // onClaim(true) = this tab started the run, onClaim(false) = it did not because an update is already going on (background.js is told which)
    const claim = (started) => { const f = onClaim; onClaim = null; if (f) { try { f(started); } catch { /* the sender is gone */ } } };
    if (upd.running) { claim(false); return; }
    upd.running = true; upd.mirror = false; upd.stopRequested = false; // claim it at once, so a second click cannot start another run
  // another tab may already be running the update: then this tab just shows that run instead of starting a second one
  const live = await sessGet(RUN_KEY);
  if (isFreshRun(live)) { upd.running = false; claim(false); applyRemoteRun(live); return; }
  upd.currentRunId = Date.now(); upd.ownerToken = tabToken(); upd.trigger = trigger; upd.onlyVisible = updaterSettings.onlyVisible !== false; upd.hidden = 0;
  upd.counts = { ok: 0, fail: 0, skipped: 0 }; upd.total = 0; upd.scopeTotal = 0; upd.visibleTotal = 0; // published with the run, so an interrupted run can still update the "Last run" line and the minimum interval
  try { const r = await chrome.runtime.sendMessage({ type: 'UPDATER_RUN_STARTED', runId: upd.currentRunId }); upd.ownerTabId = r && r.tabId != null ? r.tabId : null; } catch { upd.ownerTabId = null; }
  publishRun();
  claim(true);
  clearInterval(upd.beatTimer); upd.beatTimer = setInterval(() => publishRun(), 4000); // heartbeat: proves to the other tabs and the background that this tab is still running it
    refreshRunButton();
    await setUpdaterDotState('running');
    const logEntries = [];
    const runId = upd.currentRunId; // every entry of this run carries it, so the log page can start a fresh row per run
    let ok = 0, fail = 0, skipped = 0, total = 0, stopped = false;
    const onlyVisible = updaterSettings.onlyVisible !== false;
    const warnMs = Math.max(1, Number(updaterSettings.warnSeconds) || 10) * 1000;
    let scopeTotal = 0, visibleTotal = 0, hiddenLeftOut = 0, noneVisible = false;
    // the user name is asked for NOW (in parallel with the orders) and read after the run, so it adds no waiting time
    const meUserPromise = updaterSettings.refreshProfile !== false ? S.fetchMyUsername().catch(() => null) : Promise.resolve(null);
    const errors = [];
    try {
      setUpd('Discovering your orders…', '', 0, 60000);
      const allOrders = await S.fetchMyOrders();
      const inScope = allOrders.filter((o) => S.orderMatchesScope(o, updaterSettings.orderScope));
      scopeTotal = inScope.length;
      visibleTotal = inScope.filter((o) => o.visible !== false).length;
      // "Only visible items": a hidden order is shown to nobody, so relisting it changes nothing on the market and only costs a
      // request plus the pause after it. Nothing extra is fetched: the visible flag came with the orders.
      const targets = onlyVisible ? inScope.filter((o) => o.visible !== false) : inScope;
      hiddenLeftOut = onlyVisible ? scopeTotal - visibleTotal : 0;
      upd.hidden = hiddenLeftOut;
      total = targets.length;
      upd.total = total; upd.logRef = logEntries; // published with the run state, so an interrupted run can still be logged
      upd.scopeTotal = scopeTotal; upd.visibleTotal = visibleTotal;
      if (!targets.length) {
        if (!inScope.length) setUpd('Nothing to update', 'No orders match the selected scope.', 0, 8000);
        else {
          noneVisible = true; // every order in scope is hidden and "Only visible items" is on
          setUpd('Nothing to update', 'Since only visible is active and none of the orders are visible, no items were updated.', 0, warnMs);
          logEntries.push({ ts: Date.now(), run: runId, message: `ℹ Only visible is active and all ${scopeTotal} order${scopeTotal === 1 ? ' is' : 's are'} hidden — no items were updated` });
        }
      } else {
        setUpd('Looking up item names…', '', 0, 60000);
        await S.resolveOrderNames(targets);
        for (let i = 0; i < targets.length; i++) {
          if (upd.stopRequested) { stopped = true; break; }
          const o = targets[i];
          const label = o.itemName || o.slug || `Order ${o.id.slice(-6)}`;
          upd.counts = { ok, fail, skipped }; // what the previous orders came to (published with the next status)
          setUpd(`Updating ${i + 1}/${targets.length}`, label, Math.round((i / targets.length) * 100), 60000);
          if (o.platinum == null) {
            skipped++;
            logEntries.push({ ts: Date.now(), run: runId, message: `skipped ${label} — order has no price` });
            continue;
          }
          try {
            await S.relistOrder(o);
            ok++;
            logEntries.push({ ts: Date.now(), run: runId, message: `✓ ${label} updated` });
          } catch (err) {
            fail++;
            errors.push(`${label}: ${err.message}`);
            logEntries.push({ ts: Date.now(), run: runId, message: `✗ ${label} failed: ${err.message}` });
          }
          if (i < targets.length - 1) await S.sleep(updaterSettings.rateLimitMs || 340);
        }
        const word = stopped ? 'Stopped' : 'Done';
        upd.counts = { ok, fail, skipped };
        setUpd(`${word} — ${ok} ok, ${fail} failed, ${skipped} skipped`, fail ? errors[0] : (hiddenLeftOut ? `${hiddenLeftOut} hidden order${hiddenLeftOut === 1 ? '' : 's'} left out` : ''), stopped ? upd.progress : 100, 12000);
      }
    } catch (err) {
      fail++;
      errors.push(err.message);
      setUpd('Run failed', err.message, 0, 12000);
      logEntries.push({ ts: Date.now(), run: runId, message: `✗ Run failed: ${err.message}` });
    }
    logEntries.push({ ts: runId, run: runId, meta: { onlyVisible, hidden: hiddenLeftOut, trigger } }); // one per run: the log page shows "Only visible: active / inactive" in the run's header
    await S.appendUpdaterLogs(logEntries);
    updaterStats = { lastRunAt: Date.now(), lastResult: { ok, fail, skipped, total, scopeTotal, visibleTotal, hidden: hiddenLeftOut, onlyVisible, errors: errors.slice(0, 5), stopped } };
    await S.setUpdaterStats(updaterStats);
    // a scheduled run tells the background it is done, so the NEXT one is counted from this moment (one full interval after the end)
    if (trigger === 'scheduled') { try { chrome.runtime.sendMessage({ type: 'UPDATER_RUN_FINISHED' }); } catch { /* extension reloaded mid-run — the background's fallback alarm takes over */ } }
    writeLastRun();
    updateSchedNote();
    upd.running = false; upd.stopRequested = false;
    refreshRunButton();
    const finalState = noneVisible ? 'warn' : (fail > 0 && ok === 0 ? 'err' : 'ok');
    await setUpdaterDotState(finalState);
    const stateMs = noneVisible ? warnMs : 8000; // how long the final colour stays
    // survives the page reload below, so green/red stays visible for ~8 s afterwards
    if (!noneVisible) await S.storageSet({ wfmuUpdaterVisual: { state: finalState, until: Date.now() + 8000 } }); // the warning is not carried to other pages
    setTimeout(() => { if (!upd.running) setUpdaterDotState('idle'); }, stateMs);
    // tell every other tab and the background script how the run ended; they show the same final status and colour
    clearInterval(upd.beatTimer); upd.beatTimer = null;
    await sessSet({ [RUN_KEY]: { runId, owner: upd.ownerTabId, running: false, l1: upd.l1, l2: upd.l2, progress: upd.progress, dotState: finalState, stateMs, trigger, endedAt: Date.now(), beat: Date.now() } });
    try { chrome.runtime.sendMessage({ type: 'UPDATER_RUN_ENDED', runId }); } catch { /* extension reloaded mid-run */ }
    upd.currentRunId = null; upd.logRef = null;
    // only the profile page is refreshed, and only when something was actually updated (nothing changed on the market otherwise)
    if (!stopped && ok > 0) refreshProfilePages(meUserPromise, runId);
  }

  // ---- SPA navigation + init --------------------------------------------------
  function onNavigate() {
    const slug = getItemSlug();
    if (!slug) { document.getElementById('wfmu-ph-panel')?.remove(); phCurrentSlug = null; clearMarquees(); topOrderRefresh = null; return; }
    if (slug === phCurrentSlug) return;
    phCurrentSlug = slug;
    renderPriceHistoryPanel(slug);
  }
  let lastHref = location.href;
  const navPoll = setInterval(() => {
    if (!S.isExtensionContextValid()) { clearInterval(navPoll); return; }
    if (location.href !== lastHref) { lastHref = location.href; onNavigate(); }
  }, 300);
  // follow the site's Sellers / Buyers tab (the radio is re-created by the site's own renderer, so it is read, not hooked)
  const orderTypePoll = setInterval(() => {
    if (!S.isExtensionContextValid()) { clearInterval(orderTypePoll); return; }
    syncSiteOrderType();
  }, 250);
  document.addEventListener('click', () => setTimeout(syncSiteOrderType, 60), true);

  S.onStorageChanged((changes, area) => {
    if (area === 'session') { onSessionChanged(changes); return; }
    if (area !== 'local') return;
    if (changes.wfmuWatchlist && widgetMode === 'watchlist' && !widgetCollapsed) renderMergedWidget();
    if (changes.wfmuTheme) {
      theme = { ...theme, ...changes.wfmuTheme.newValue };
      const panel = document.getElementById('wfmu-ph-panel');
      const widget = document.getElementById('wfmu-wl-widget');
      if (panel) { T.applyThemeToRoot(panel, theme, elementToggles); applyPanelWidth(panel); }
      if (widget) T.applyThemeToRoot(widget, theme, elementToggles);
      applyStateVisuals();
    }
    if (changes.wfmuWidgetPos) renderMergedWidget();
    if (changes.wfmuGlowV2) S.applyGlow(document.documentElement, changes.wfmuGlowV2.newValue);
    if (changes.wfmuDim) S.applyDim(document.documentElement, changes.wfmuDim.newValue);
    if (changes.wfmuChartOpts) {
      chartOpts = changes.wfmuChartOpts.newValue || {};
      if (phCurrentSlug) renderPriceHistoryPanel(phCurrentSlug);
    }
    if (changes.wfmuChartStyle) {
      chartStyle = changes.wfmuChartStyle.newValue || 'trend_smooth';
      if (phCurrentSlug) renderPriceHistoryPanel(phCurrentSlug);
    }
    if (changes.wfmuPHCollapsed) {
      phCollapsed = changes.wfmuPHCollapsed.newValue === true;
      const panel = document.getElementById('wfmu-ph-panel');
      if (panel) applyPHCollapsedState(panel);
    }
    if (changes.wfmuVaultEnabled) {
      vaultEnabled = changes.wfmuVaultEnabled.newValue !== false;
      if (phCurrentSlug) renderPriceHistoryPanel(phCurrentSlug);
    }
    if (changes.wfmuVaultData) { vaultData = changes.wfmuVaultData.newValue || vaultData; if (phCurrentSlug) renderPriceHistoryPanel(phCurrentSlug); }
    if (changes.wfmuElementToggles) {
      elementToggles = changes.wfmuElementToggles.newValue || {};
      if (phCurrentSlug) renderPriceHistoryPanel(phCurrentSlug);
      const widget = document.getElementById('wfmu-wl-widget');
      if (widget) T.applyThemeToRoot(widget, theme, elementToggles);
    }
    if (changes.wfmuUpdaterStatusColors) {
      updaterStatusColors = { ...updaterStatusColors, ...changes.wfmuUpdaterStatusColors.newValue };
      setUpdaterDotState(updaterDotState);
    }
    if (changes.wfmuUpdaterSettings) { updaterSettings = { ...updaterSettings, ...changes.wfmuUpdaterSettings.newValue }; const ovBox = document.getElementById('wfmu-upd-only-visible'); if (ovBox) syncOnlyVisibleTab(); updateSchedNote(); }
    if (changes.wfmuUpdaterSchedule && !String(document.activeElement?.id || '').startsWith('wfmu-upd-sched')) { updaterSchedule = { ...updaterSchedule, ...changes.wfmuUpdaterSchedule.newValue }; }
    if (changes.wfmuUpdaterStats && changes.wfmuUpdaterStats.newValue) { updaterStats = changes.wfmuUpdaterStats.newValue; writeLastRun(); updateSchedNote(); }
  });

  async function init() {
    S.initTips();
    S.applyGlow(document.documentElement, await S.getGlowIntensity());
    S.applyDim(document.documentElement, await S.getDim());
    chartOpts = await S.getChartOpts();
    theme = await S.getTheme();
    chartStyle = await S.getChartStyle();
    vaultEnabled = await S.getVaultEnabled();
    elementToggles = await S.getElementToggles();
    phCollapsed = (await S.storageGet(['wfmuPHCollapsed'])).wfmuPHCollapsed === true;
    const savedToggles = await S.storageGet(['wfmuPHRange', 'wfmuPHRankPref']);
    if (S.CHART_RANGE_ORDER.includes(savedToggles.wfmuPHRange)) phRange = savedToggles.wfmuPHRange;
    if (savedToggles.wfmuPHRankPref !== undefined) phRankPref = savedToggles.wfmuPHRankPref;
    if (vaultEnabled) S.fetchVaultData().then((data) => { vaultData = data; if (phCurrentSlug) renderPriceHistoryPanel(phCurrentSlug); });

    widgetMode = await S.getUpdaterMode();
    widgetCollapsed = await S.getWidgetCollapsed();
    updaterSettings = await S.getUpdaterSettings();
    updaterSchedule = await S.getUpdaterSchedule();
    updaterStats = await S.getUpdaterStats();
    updaterStatusColors = await S.getUpdaterStatusColors();
    const { wfmuUpdaterVisual } = await S.storageGet(['wfmuUpdaterVisual']);
    if (wfmuUpdaterVisual && wfmuUpdaterVisual.until > Date.now()) {
      updaterDotState = wfmuUpdaterVisual.state;
      setTimeout(() => { if (!upd.running) setUpdaterDotState('idle'); }, wfmuUpdaterVisual.until - Date.now());
    }
    document.getElementById('wfmu-wl-widget')?.remove();
    renderMergedWidget();
    startIdleTicker();
    onNavigate();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
