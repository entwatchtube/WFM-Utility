(function () {
  'use strict';
  const S = window.WFMU_SHARED;
  const T = window.WFMU_THEME;
  // Settings > Updater Log page: the page's parts take their look from the saved theme
  let theme = null, toggles = {};
  async function loadTheme() {
    if (!T) return;
    try { theme = await S.getTheme(); toggles = await S.getElementToggles(); } catch { /* keep the stylesheet look */ }
  }
  function applyTheme() { if (T && theme) T.applyThemeToRoot(document.body, theme, toggles); }

  function classify(message) {
    if (message.startsWith('⚠')) return 'warn'; // an interruption note (yellow, not counted in the totals)
    if (message.startsWith('ℹ')) return 'info';
    if (message.startsWith('✓')) return 'ok';
    if (message.startsWith('✗')) return 'fail';
    if (/skip/i.test(message)) return 'skip';
    return '';
  }

  async function renderLastRun() {
    const stats = await S.getUpdaterStats();
    const el = document.getElementById('logs-last-run');
    if (!stats.lastRunAt) { el.textContent = 'No update has been run yet.'; return; }
    const r = stats.lastResult || {};
    el.textContent = `Last run: ${new Date(stats.lastRunAt).toLocaleString()} — ${r.ok ?? 0} ok / ${r.fail ?? 0} failed / ${r.skipped ?? 0} skipped${r.stopped ? ' (stopped early)' : ''}`;
  }

  async function render() {
    if (!theme) await loadTheme();
    renderLastRun();
    const logs = await S.getUpdaterLogs();
    const list = document.getElementById('logs-list');
    if (!logs.length) { list.innerHTML = '<div class="logs-empty">No per-item entries this session (the item log resets when the browser restarts) — the last-run summary above is kept.</div>'; applyTheme(); return; }

    // Group by run id (NOT by neighbours: if two runs ever overlap in time their entries interleave, and grouping by
    // neighbours turned every single entry into its own one-line run). Entries without a run id (older logs) are grouped
    // by a 30 s gap. Then show the NEWEST RUN FIRST; inside a run the entries stay in the order the orders were updated.
    const asc = logs.slice().sort((a, b) => a.ts - b.ts);
    const runs = [];
    const byKey = new Map();
    let legacy = null, lastLegacyTs = null;
    for (const entry of asc) {
      if (entry.run != null) {
        const key = `r${entry.run}`;
        let run = byKey.get(key);
        if (!run) { run = { key, entries: [], start: Number(entry.run) || entry.ts }; byKey.set(key, run); runs.push(run); }
        if (entry.meta) run.meta = entry.meta; else run.entries.push(entry);
      } else {
        if (!legacy || entry.ts - lastLegacyTs > 30000) { legacy = { key: null, entries: [], start: entry.ts }; runs.push(legacy); }
        legacy.entries.push(entry);
        lastLegacyTs = entry.ts;
      }
    }
    runs.sort((a, b) => b.start - a.start);

    const parts = [];
    let lastDateKey = null;
    for (const run of runs) {
      const startDate = new Date(run.start);
      const dateKey = startDate.toDateString();
      if (dateKey !== lastDateKey) { parts.push(`<div class="logs-date-sep">${S.esc(dateKey)}</div>`); lastDateKey = dateKey; }
      let ok = 0, fail = 0, skip = 0;
      run.entries.forEach((e) => { const c = classify(e.message); if (c === 'ok') ok++; else if (c === 'fail') fail++; else if (c === 'skip') skip++; });
      // "Only visible" flag of the run (older runs, from before the option existed, updated every order = inactive)
      const ovOn = !!(run.meta && run.meta.onlyVisible);
      const hid = ovOn ? Number(run.meta.hidden) || 0 : 0;
      const flag = run.meta && run.meta.onlyVisible === null ? '' : `<span class="logs-run-flag ${ovOn ? 'on' : 'off'}">Only visible: ${ovOn ? 'active' : 'inactive'}${hid ? ` · ${hid} hidden left out` : ''}</span>`;
      parts.push(`<div class="logs-run-sep"><span class="logs-run-title">Run · ${S.esc(startDate.toLocaleTimeString())}</span><span class="logs-run-stats"><span class="ok">✓ ${ok}</span> · <span class="fail">✗ ${fail}</span> · <span class="skip">skipped ${skip}</span></span>${flag}</div>`);
      parts.push('<div class="logs-run">');
      for (const entry of run.entries) {
        const cls = classify(entry.message);
        parts.push(`<div class="logs-entry"><div class="logs-time">${new Date(entry.ts).toLocaleTimeString()}</div><div class="logs-msg ${cls}">${S.esc(entry.message)}</div></div>`);
      }
      parts.push('</div>');
    }
    list.innerHTML = parts.join('');
    applyTheme();
  }

  document.getElementById('logs-clear').addEventListener('click', async () => {
    await S.clearUpdaterLogs();
    render();
  });

  S.onStorageChanged((ch, area) => {
    if (area === 'local' && (ch.wfmuTheme || ch.wfmuElementToggles)) loadTheme().then(applyTheme);
  });

  render();
})();
