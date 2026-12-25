(function () {
  'use strict';
  const S = window.WFMU_SHARED;
  const T = window.WFMU_THEME;
  const el = (id) => document.getElementById(id);
  let theme, widgetPos, tfSettings, miniFlipThreshold, chartStyle, elementToggles = {};
  let updaterSettings, updaterStatusColors, dataSyncSettings, bundleSettings;
  const RESET_ICON_SVG = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>';
  const sectionId = (id) => `st-node-${id}`;
  const SIZE_TIP = 'Resizes the box only. Content is never scaled or cut off: smaller sizes first shrink the box\'s own padding and gaps and then stop at the content\'s size; bigger sizes add room around the content (see Docked).';

  // ============================================================
  // Structure: the page mirrors SETTINGS_TREE as NESTED BOXES. A node with
  // children is a box (toggle + name + reset next to each other, tinted by
  // depth); a node without children is a small card of properties. A box that
  // also has its own style (panel, header bar, columns, chart) shows a
  // dashed "box style" card first, then its children. Every property row has
  // its own reset icon. Nothing in the content area collapses.
  // ============================================================

  // slider-paired number boxes take up to two decimals (12.5, 33.33); shown without trailing zeros
  const fmtPct = (fraction) => String(Math.round(Number(fraction) * 10000) / 100);
  function pctNumInput(cls, fraction, minPct, maxPct) {
    return `<input type="number" class="${cls}" min="${minPct}" max="${maxPct}" step="0.01" data-wheel-step="1" value="${fmtPct(fraction)}">%`;
  }
  function wirePctPair(card, rangeSel, numSel, onChange, persist) {
    const range = card.querySelector(rangeSel);
    const num = card.querySelector(numSel);
    if (!range || !num) return;
    range.addEventListener('input', (e) => {
      const fraction = Number(e.target.value);
      num.value = fmtPct(fraction);
      onChange(fraction);
      persist();
    });
    num.addEventListener('change', (e) => {
      let pct = Number(e.target.value);
      if (!isFinite(pct) || e.target.value === '') pct = Math.round(Number(range.value) * 10000) / 100;
      pct = Math.round(Math.min(Number(num.max), Math.max(Number(num.min), pct)) * 100) / 100;
      num.value = String(pct);
      const fraction = pct / 100;
      range.value = fraction; // the slider snaps to its own step, the stored value keeps the exact typed one
      onChange(fraction);
      persist();
    });
  }
  function normalizeHex(c) { return (typeof c === 'string' && c.startsWith('#')) ? c : '#12151c'; }
  function selectRow(label, key, current, options, tipText) {
    return `<div class="st-row"${tipText ? ` title="${S.esc(tipText)}"` : ''}><label>${label}</label><select class="st-sel" data-key="${key}">${options.map(([v, t]) => `<option value="${v}"${v === current ? ' selected' : ''}>${t}</option>`).join('')}</select>${resetIconBtn([key])}</div>`;
  }
  function resetIconBtn(resetKeys) {
    return `<button class="st-prop-reset" data-reset-keys="${resetKeys.join(',')}" title="Reset just this to default">${RESET_ICON_SVG}</button>`;
  }

  const SLOT_OPTS = [['Edge — left', 'Corner — top-left'], ['Edge — top', 'Corner — top-right'], ['Edge — right', 'Corner — bottom-right'], ['Edge — bottom', 'Corner — bottom-left']];
  function extraColorRows(entry, style) {
    return entry.extraColors.map((c) => `<div class="st-row"><label>${S.esc(c.label)}</label><input type="color" class="st-extra-color" data-key="${c.key}" value="${normalizeHex(style[c.key] ?? c.def)}">${resetIconBtn([c.key])}</div>`).join('');
  }
  // ---- Properties form ------------------------------------------------------
  function buildPropertiesForm(entry, style) {
    let html = '';
    if (entry.hasBg && entry.bgFromExtra) {
      // the background is painted from the element's own colours (below); only how strong it is can be set here
      html += `
        <div class="st-row">
          <label>Background strength (lower = more see-through)</label>
          <input type="range" class="st-opacity" min="0" max="1" step="0.05" value="${style.bgOpacity}">
          ${pctNumInput('st-opacity-val', style.bgOpacity, 0, 100)}
          ${resetIconBtn(['bgOpacity'])}
        </div>`;
    } else if (entry.hasBg) {
      html += `
        <div class="st-mode-toggle">
          <button data-mode="solid" class="${style.bgMode !== 'gradient' ? 'active' : ''}">Solid</button>
          ${entry.hasGradient ? `<button data-mode="gradient" class="${style.bgMode === 'gradient' ? 'active' : ''}">Gradient</button>` : ''}
          ${resetIconBtn(['bgMode'])}
        </div>
        <div class="st-row st-solid-row" style="${style.bgMode === 'gradient' ? 'display:none' : ''}">
          <label>Background color</label>
          <input type="color" class="st-bg-color" value="${normalizeHex(style.bgColor)}">
          ${resetIconBtn(['bgColor'])}
        </div>`;
      if (entry.hasGradient) {
        T.normalizeBgGrad(style);
        html += `
        <div class="st-row st-grad-row st-bg-grad-row ${style.bgMode === 'gradient' ? 'show' : ''}">
          <label>Gradient (4 colors)</label>
          ${[0, 1, 2, 3].map((i) => `<input type="color" class="st-grad-color" data-idx="${i}" value="${normalizeHex(style.gradColors[i])}">`).join('')}
          ${resetIconBtn(['gradColors'])}
        </div>
        ${[0, 1, 2, 3].map((i) => `<div class="st-row st-grad-row st-bg-grad-row ${style.bgMode === 'gradient' ? 'show' : ''}" title="Each color glows in from where it is anchored and fades out across the box. As an edge: left, top, right, bottom. As a corner: top-left, top-right, bottom-right, bottom-left.">
          <label>Color ${i + 1} sits on a</label>
          <select class="st-sel st-ggm-sel" data-slot="${i}">${['edge', 'corner'].map((m, k) => `<option value="${m}"${style.gradModes[i] === m ? ' selected' : ''}>${SLOT_OPTS[i][k]}</option>`).join('')}</select>
          ${resetIconBtn(['gradModes'])}
        </div>`).join('')}
        <div class="st-row st-grad-row st-bg-grad-row ${style.bgMode === 'gradient' ? 'show' : ''}" title="When an edge color and a corner color overlap, this one is painted on top.">
          <label>Priority on overlap</label>
          <select class="st-sel st-ggp-sel"><option value="edge"${style.gradPriority === 'edge' ? ' selected' : ''}>Edge wins</option><option value="corner"${style.gradPriority === 'corner' ? ' selected' : ''}>Corner wins</option></select>
          ${resetIconBtn(['gradPriority'])}
        </div>`;
      }
      html += `
        <div class="st-row">
          <label>Transparency</label>
          <input type="range" class="st-opacity" min="0" max="1" step="0.05" value="${style.bgOpacity}">
          ${pctNumInput('st-opacity-val', style.bgOpacity, 0, 100)}
          ${resetIconBtn(['bgOpacity'])}
        </div>`;
    }
    if (entry.hasText) {
      html += `
        ${entry.textFromExtra ? '' : `<div class="st-row"><label${entry.textInherit ? ' title="Blank by default: this part keeps the colour the page gives it. Pick a colour to override it; the reset icon makes it blank again."' : ''}>Text color</label><input type="color" class="st-text-color" value="${entry.textInherit && !style.textColor ? '#e6e8eb' : normalizeHex(style.textColor)}">${entry.textInherit && !style.textColor ? '<span class="st-auto">default</span>' : ''}${resetIconBtn(['textColor'])}</div>`}
        <div class="st-row"><label>Text/icon transparency</label><input type="range" class="st-text-opacity" min="0" max="1" step="0.05" value="${style.textOpacity ?? 1}">${pctNumInput('st-text-opacity-val', style.textOpacity ?? 1, 0, 100)}${resetIconBtn(['textOpacity'])}</div>
        ${entry.colorOnly ? '' : `<div class="st-row"><label>Font size</label><input type="range" class="st-font-scale" min="0" max="3" step="0.05" value="${style.fontScale}">${pctNumInput('st-font-val', style.fontScale, 0, 300)}${resetIconBtn(['fontScale'])}</div>`}
        ${entry.colorOnly ? '' : selectRow('Text align', 'textAlign', style.textAlign || 'default', [['default', 'Default'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']], 'Aligns the text inside this element')}
        ${entry.colorOnly || entry.isIcon || entry.noFontWeight ? '' : selectRow('Font weight', 'fontWeight', style.fontWeight || entry.fw || 'regular', [['regular', 'Regular'], ['semibold', 'Semi bold'], ['bold', 'Bold']], 'How heavy the text is. The weight this element has by default is preselected; pick another one to change it')}
        ${entry.hasIconAlign ? selectRow('Icon align', 'iconAlign', style.iconAlign || 'default', [['default', 'Default'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']], 'Moves the icon to the left, middle or right of this element') : ''}`;
    }
    // extra colours sit with the other colour rows; a node whose border colour comes from them (borderFromExtra)
    // shows them below its Solid/Gradient border toggle instead, where the plain border colour would be
    if (entry.extraColors && !entry.borderFromExtra) html += extraColorRows(entry, style);
    // tick boxes that belong to this element (e.g. "whisper includes rank, size, quantity and stars")
    if (entry.extraChecks) html += entry.extraChecks.map((c) => `<div class="st-row"><label>${S.esc(c.label)}</label><input type="checkbox" class="st-extra-check" data-key="${c.key}"${(style[c.key] ?? c.def) ? ' checked' : ''}>${resetIconBtn([c.key])}</div>`).join('');
    if (entry.hasBorder) {
      if (!entry.noBorderGradient) T.normalizeBorderGrad(style);
      // icons: the border is hidden by default and removed altogether (no padding either) until "Border shown" is chosen
      if (entry.isIcon) html += `<div class="st-mode-toggle st-border-show-toggle"><button data-show="off" class="st-border-show-btn ${style.showBorder ? '' : 'active'}">Border hidden</button><button data-show="on" class="st-border-show-btn ${style.showBorder ? 'active' : ''}">Border shown</button>${resetIconBtn(['showBorder'])}</div><div class="st-icon-border-body" style="${style.showBorder ? '' : 'display:none'}">`;
      html += `
        ${entry.noBorderGradient ? '' : `<div class="st-mode-toggle st-border-toggle">
          <button data-mode="solid" class="st-border-mode-btn ${style.borderMode !== 'gradient' ? 'active' : ''}">Solid</button>
          <button data-mode="gradient" class="st-border-mode-btn ${style.borderMode === 'gradient' ? 'active' : ''}">Gradient</button>
          ${resetIconBtn(['borderMode'])}
        </div>`}
        ${entry.borderFromExtra ? `<div class="st-border-solid-row" style="${(!entry.noBorderGradient && style.borderMode === 'gradient') ? 'display:none' : ''}">${extraColorRows(entry, style)}</div>` : `<div class="st-row st-border-solid-row" style="${(!entry.noBorderGradient && style.borderMode === 'gradient') ? 'display:none' : ''}">
          <label>Border color</label>
          <input type="color" class="st-border-color" value="${normalizeHex(style.borderColor)}">
          ${resetIconBtn(['borderColor'])}
        </div>`}
        ${entry.noBorderGradient ? '' : `<div class="st-row st-grad-row st-border-grad-row ${style.borderMode === 'gradient' ? 'show' : ''}">
          <label>Border gradient (4 colors)</label>
          ${[0, 1, 2, 3].map((i) => `<input type="color" class="st-border-grad-color" data-idx="${i}" value="${normalizeHex(style.borderGradColors[i])}">`).join('')}
          ${resetIconBtn(['borderGradColors'])}
        </div>
        ${[0, 1, 2, 3].map((i) => `<div class="st-row st-grad-row st-border-grad-row ${style.borderMode === 'gradient' ? 'show' : ''}" title="Colors are applied in this order. As an edge: left, top, right, bottom. As a corner: top-left, top-right, bottom-right, bottom-left (a corner colors half of each of its two edges).">
          <label>Color ${i + 1} colors a</label>
          <select class="st-sel st-bgm-sel" data-slot="${i}">${['edge', 'corner'].map((m, k) => `<option value="${m}"${style.borderGradModes[i] === m ? ' selected' : ''}>${SLOT_OPTS[i][k]}</option>`).join('')}</select>
          ${resetIconBtn(['borderGradModes'])}
        </div>`).join('')}
        <div class="st-row st-grad-row st-border-grad-row ${style.borderMode === 'gradient' ? 'show' : ''}" title="When an edge color and a corner color want the same stretch of border, this one wins.">
          <label>Priority on overlap</label>
          <select class="st-sel st-bgp-sel"><option value="edge"${style.borderGradPriority === 'edge' ? ' selected' : ''}>Edge wins</option><option value="corner"${style.borderGradPriority === 'corner' ? ' selected' : ''}>Corner wins</option></select>
          ${resetIconBtn(['borderGradPriority'])}
        </div>`}`;
      if (entry.isIcon) html += '</div>';
    }
    if (entry.hasSize) {
      html += `
        <div class="st-row"><label title="${S.esc(SIZE_TIP)}">Width</label><input type="range" class="st-width-scale" min="0" max="3" step="0.05" value="${style.widthScale}">${pctNumInput('st-width-val', style.widthScale, 0, 300)}${resetIconBtn(['widthScale'])}</div>
        <div class="st-row"><label title="${S.esc(SIZE_TIP)}">Height</label><input type="range" class="st-height-scale" min="0" max="3" step="0.05" value="${style.heightScale}">${pctNumInput('st-height-val', style.heightScale, 0, 300)}${resetIconBtn(['heightScale'])}</div>
        ${entry.noDock ? '' : selectRow('Docked (horizontal)', 'dockH', style.dockH || 'left', [['left', 'Left-docked'], ['center', 'Undocked (center)'], ['right', 'Right-docked']], 'Where a narrower box sits: Left-docked keeps its left edge and neighbours close up; Right-docked keeps its right edge; Undocked centres it in its original space')}
        ${entry.noDock ? '' : selectRow('Docked (vertical)', 'dockV', style.dockV || 'top', [['top', 'Top-docked'], ['center', 'Undocked (center)'], ['bottom', 'Bottom-docked']], 'Where a shorter box sits: Top-docked keeps its top edge; Bottom-docked keeps its bottom edge; Undocked centres it in its original space')}`;
    }
    return html;
  }

  function wirePropertiesForm(card, entry, style, persist, rerenderCard) {
    card.querySelectorAll('.st-mode-toggle:not(.st-border-toggle) button[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        style.bgMode = btn.dataset.mode;
        card.querySelectorAll('.st-mode-toggle:not(.st-border-toggle) button[data-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        const solid = card.querySelector('.st-solid-row');
        if (solid) solid.style.display = style.bgMode === 'gradient' ? 'none' : '';
        card.querySelectorAll('.st-bg-grad-row').forEach((r) => r.classList.toggle('show', style.bgMode === 'gradient'));
        persist();
      });
    });
    card.querySelectorAll('.st-ggm-sel').forEach((sel) => {
      sel.addEventListener('change', (e) => { style.gradModes[+e.target.dataset.slot] = e.target.value; persist(); });
    });
    card.querySelector('.st-ggp-sel')?.addEventListener('change', (e) => { style.gradPriority = e.target.value; persist(); });
    card.querySelector('.st-bg-color')?.addEventListener('input', (e) => { style.bgColor = e.target.value; persist(); });
    card.querySelectorAll('.st-grad-color').forEach((inp) => {
      inp.addEventListener('input', (e) => { style.gradColors[+e.target.dataset.idx] = e.target.value; persist(); });
    });
    wirePctPair(card, '.st-opacity', '.st-opacity-val', (v) => { style.bgOpacity = v; }, persist);
    wirePctPair(card, '.st-text-opacity', '.st-text-opacity-val', (v) => { style.textOpacity = v; }, persist);
    wirePctPair(card, '.st-font-scale', '.st-font-val', (v) => { style.fontScale = v; }, persist);
    wirePctPair(card, '.st-width-scale', '.st-width-val', (v) => { style.widthScale = v; }, persist);
    wirePctPair(card, '.st-height-scale', '.st-height-val', (v) => { style.heightScale = v; }, persist);
    card.querySelectorAll('.st-border-show-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        style.showBorder = btn.dataset.show === 'on';
        card.querySelectorAll('.st-border-show-btn').forEach((b) => b.classList.toggle('active', b === btn));
        const body = card.querySelector('.st-icon-border-body');
        if (body) body.style.display = style.showBorder ? '' : 'none';
        persist();
      });
    });
    card.querySelectorAll('.st-border-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        style.borderMode = btn.dataset.mode;
        card.querySelectorAll('.st-border-mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
        const solidRow = card.querySelector('.st-border-solid-row');
        if (solidRow) solidRow.style.display = style.borderMode === 'gradient' ? 'none' : '';
        card.querySelectorAll('.st-border-grad-row').forEach((r) => r.classList.toggle('show', style.borderMode === 'gradient'));
        persist();
      });
    });
    card.querySelectorAll('.st-border-grad-color').forEach((inp) => {
      inp.addEventListener('input', (e) => { style.borderGradColors[+e.target.dataset.idx] = e.target.value; persist(); });
    });
    card.querySelectorAll('.st-bgm-sel').forEach((sel) => {
      sel.addEventListener('change', (e) => { style.borderGradModes[+e.target.dataset.slot] = e.target.value; persist(); });
    });
    card.querySelector('.st-bgp-sel')?.addEventListener('change', (e) => { style.borderGradPriority = e.target.value; persist(); });
    card.querySelector('.st-text-color')?.addEventListener('input', (e) => { style.textColor = e.target.value; const a = e.target.parentNode.querySelector('.st-auto'); if (a) a.remove(); persist(); });
    card.querySelector('.st-border-color')?.addEventListener('input', (e) => { style.borderColor = e.target.value; persist(); });
    card.querySelectorAll('.st-extra-color').forEach((inp) => {
      inp.addEventListener('input', (e) => { style[e.target.dataset.key] = e.target.value; persist(); });
    });
    card.querySelectorAll('.st-extra-check').forEach((inp) => {
      inp.addEventListener('change', (e) => { style[e.target.dataset.key] = e.target.checked; persist(); });
    });

    card.querySelectorAll('.st-sel[data-key]').forEach((sel) => {
      sel.addEventListener('change', (e) => { style[e.target.dataset.key] = e.target.value; if (e.target.dataset.key === 'fontWeight') style.fwv = 1; persist(); });
    });

    // Per-property reset — each button knows only its own key(s).
    card.querySelectorAll('.st-prop-reset').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const keys = btn.dataset.resetKeys.split(',');
        // the REAL shipped default of this element (e.g. panel width 98%, status background 0%), not a generic 100%
        const factory = T.buildDefaultTheme()[entry.id] || T.defaultElementStyle(entry);
        keys.forEach((k) => { style[k] = Array.isArray(factory[k]) ? factory[k].slice() : factory[k]; });
        await persist();
        rerenderCard();
      });
    });
  }

  // ---- extra inline controls for the two Updater nodes that carry them ------
  function buildUpdaterStatusColorsExtra() {
    return `
      <div class="st-extra-block">
        <div class="st-extra-title">Status colors</div>
        <div class="st-row"><label>Idle</label><input type="color" class="st-upd-color" data-state="idle" value="${updaterStatusColors.idle}"></div>
        <div class="st-row"><label>Running</label><input type="color" class="st-upd-color" data-state="running" value="${updaterStatusColors.running}"></div>
        <div class="st-row"><label>Success</label><input type="color" class="st-upd-color" data-state="ok" value="${updaterStatusColors.ok}"></div>
        <div class="st-row"><label>Error</label><input type="color" class="st-upd-color" data-state="err" value="${updaterStatusColors.err}"></div>
        <div class="st-row"><label>Warning (nothing to update)</label><input type="color" class="st-upd-color" data-state="warn" value="${updaterStatusColors.warn}"></div>
        <div class="st-row"><label>Interrupted (page refreshed or closed)</label><input type="color" class="st-upd-color" data-state="interrupted" value="${updaterStatusColors.interrupted}"></div>
        <div class="st-row"><button class="wfmu-btn st-upd-colors-reset">↺ Default colors</button></div>
      </div>`;
  }
  function buildUpdaterBehaviorExtra() {
    return `
      <div class="st-extra-block">
        <div class="st-extra-title">Behavior</div>
        <div class="st-row"><label>Delay per order</label><input type="number" class="st-upd-delay" min="50" step="10" value="${updaterSettings.rateLimitMs}"><span>ms</span></div>
        <div class="st-row"><label>Only update visible orders</label><input type="checkbox" class="st-upd-bool" data-upd-key="onlyVisible" ${updaterSettings.onlyVisible !== false ? 'checked' : ''}><span>same toggle as next to the order dropdown</span></div>
        <div class="st-row"><label>Refresh the profile page after an update</label><input type="checkbox" class="st-upd-bool" data-upd-key="refreshProfile" ${updaterSettings.refreshProfile !== false ? 'checked' : ''}><span>only your own profile page</span></div>
        <div class="st-row"><label>Refresh the profile page before a scheduled update</label><input type="checkbox" class="st-upd-bool" data-upd-key="refreshBeforeScheduled" ${updaterSettings.refreshBeforeScheduled !== false ? 'checked' : ''}><span>only your own profile page</span></div>
        <div class="st-row"><label>Refresh countdown</label><input type="number" class="st-upd-num" data-upd-key="refreshCountdown" min="0" max="30" step="1" value="${updaterSettings.refreshCountdown ?? 3}"><span>s</span></div>
        <div class="st-row"><label>Nothing-to-update warning stays</label><input type="number" class="st-upd-num" data-upd-key="warnSeconds" min="1" max="60" step="1" value="${updaterSettings.warnSeconds ?? 10}"><span>s</span></div>
      </div>`;
  }
  // the Updater tick boxes / numbers stay in step when the same option is changed in the widget
  S.onStorageChanged((changes, area) => {
    if (area !== 'local' || !changes.wfmuUpdaterSettings || !changes.wfmuUpdaterSettings.newValue) return;
    updaterSettings = { ...updaterSettings, ...changes.wfmuUpdaterSettings.newValue };
    document.querySelectorAll('.st-upd-bool').forEach((i) => { i.checked = updaterSettings[i.dataset.updKey] !== false; });
    document.querySelectorAll('.st-upd-num').forEach((i) => { if (document.activeElement !== i && updaterSettings[i.dataset.updKey] != null) i.value = updaterSettings[i.dataset.updKey]; });
  });
  function wireUpdaterExtras(card) {
    card.querySelectorAll('.st-upd-color').forEach((inp) => {
      inp.addEventListener('input', async (e) => {
        updaterStatusColors[e.target.dataset.state] = e.target.value;
        await S.setUpdaterStatusColors(updaterStatusColors);
      });
    });
    card.querySelector('.st-upd-colors-reset')?.addEventListener('click', async () => {
      updaterStatusColors = { ...S.UPDATER_STATUS_COLOR_DEFAULTS };
      await S.setUpdaterStatusColors(updaterStatusColors);
      card.querySelectorAll('.st-upd-color').forEach((inp) => { inp.value = updaterStatusColors[inp.dataset.state]; });
    });
    // each option is saved on top of what is stored NOW (the widget may have changed the order scope or the tick meanwhile)
    card.querySelectorAll('.st-upd-bool').forEach((inp) => inp.addEventListener('change', async (e) => {
      updaterSettings = { ...(await S.getUpdaterSettings()), [e.target.dataset.updKey]: e.target.checked };
      await S.setUpdaterSettings(updaterSettings);
    }));
    card.querySelectorAll('.st-upd-num').forEach((inp) => inp.addEventListener('change', async (e) => {
      const lo = Number(e.target.min), hi = Number(e.target.max);
      let v = Math.round(Number(e.target.value));
      if (!Number.isFinite(v)) v = S.UPDATER_BEHAVIOR_DEFAULTS[e.target.dataset.updKey];
      v = Math.min(hi, Math.max(lo, v));
      e.target.value = v;
      updaterSettings = { ...(await S.getUpdaterSettings()), [e.target.dataset.updKey]: v };
      await S.setUpdaterSettings(updaterSettings);
    }));
    card.querySelector('.st-upd-delay')?.addEventListener('change', async (e) => {
      updaterSettings = { ...(await S.getUpdaterSettings()), rateLimitMs: Math.max(50, Number(e.target.value) || 340) };
      e.target.value = updaterSettings.rateLimitMs;
      await S.setUpdaterSettings(updaterSettings);
    });
  }

  // ---- one small card (a single element's properties) -----------------------
  function buildLeafCard(node, path, own) {
    const card = document.createElement('div');
    card.className = `st-leaf-card${own ? ' st-own-card' : ''}`;
    card.id = own ? `${sectionId(node.id)}-style` : sectionId(node.id);
    card.dataset.nav = node.id;
    card.dataset.depth = String(path.length + 1);
    // card shade = one step darker than the box it sits in (box depth = path.length for children,
    // path.length - 1 for the box's own style card)
    card.style.background = `var(--st-c${Math.min(7, own ? path.length + 1 : path.length)}, #090e12)`;
    const label = own ? `${node.label} · box style` : node.label;
    card.dataset.searchText = `${label} ${path.join(' ')}`.toLowerCase();
    const style = theme[node.id] || T.defaultElementStyle(node);

    function render() {
      card.innerHTML = `
        <div class="st-node-row">
          <label class="st-node-toggle" title="Turn this on/off on the actual page"><input type="checkbox" class="st-node-toggle-input" ${S.isElementEnabled(elementToggles, node.id) ? 'checked' : ''}></label>
          <span class="st-node-label">${S.esc(label)}</span>
          <button class="st-reset-icon st-node-reset" title="Reset this whole card to default">${RESET_ICON_SVG}</button>
        </div>
        ${path.length ? `<div class="st-crumb">${S.esc(path.join(' › '))}</div>` : ''}
        <div class="st-node-properties">${buildPropertiesForm(node, style)}${node.hasUpdaterStatusColors ? buildUpdaterStatusColorsExtra() : ''}${node.hasUpdaterBehavior ? buildUpdaterBehaviorExtra() : ''}</div>
      `;
      card.querySelector('.st-node-toggle-input').addEventListener('change', async (e) => {
        elementToggles[node.id] = e.target.checked;
        await S.setElementToggles(elementToggles);
      });
      card.querySelector('.st-node-reset').addEventListener('click', async () => {
        const factory = T.buildDefaultTheme();
        if (factory[node.id]) { theme[node.id] = factory[node.id]; Object.keys(style).forEach((k) => delete style[k]); Object.assign(style, factory[node.id]); }
        await S.setTheme(theme);
        render();
      });
      const persist = async () => { theme[node.id] = style; await S.setTheme(theme); };
      wirePropertiesForm(card.querySelector('.st-node-properties'), node, style, persist, render);
      if (node.hasUpdaterStatusColors || node.hasUpdaterBehavior) wireUpdaterExtras(card.querySelector('.st-node-properties'));
      queueDirty(); // the card was rebuilt: put its red * marks back
    }
    render();
    return card;
  }

  // ---- a box (a node with children) -----------------------------------------
  function buildGroup(node, depth, path) {
    const box = document.createElement('section');
    box.className = 'st-group';
    box.id = sectionId(node.id);
    box.dataset.nav = node.id;
    box.dataset.depth = String(depth);
    const head = document.createElement('header');
    head.className = 'st-group-head';
    head.innerHTML = `
      <label class="st-node-toggle" title="Turn this whole section on/off"><input type="checkbox" class="st-node-toggle-input" ${S.isElementEnabled(elementToggles, node.id) ? 'checked' : ''}></label>
      <span class="st-group-label">${S.esc(node.label)}</span>
      <button class="st-reset-icon st-node-reset" title="Reset every element in this box to default">${RESET_ICON_SVG}</button>
      ${path.length ? `<span class="st-crumb">${S.esc(path.join(' › '))}</span>` : ''}
    `;
    head.querySelector('.st-node-toggle-input').addEventListener('change', async (e) => {
      elementToggles[node.id] = e.target.checked;
      await S.setElementToggles(elementToggles);
    });
    head.querySelector('.st-node-reset').addEventListener('click', async () => {
      if (!confirm(`Reset every element inside "${node.label}" to default? Nothing outside this box is affected.`)) return;
      const factory = T.buildDefaultTheme();
      T.FLAT_NODES.filter((n) => n.id === node.id || n.parents.includes(node.id)).forEach((n) => { if (factory[n.id]) theme[n.id] = factory[n.id]; });
      await S.setTheme(theme);
      renderTree();
    });
    box.appendChild(head);

    const body = document.createElement('div');
    body.className = 'st-group-body';
    box.appendChild(body);
    let grid = null;
    const ensureGrid = () => {
      if (!grid) { grid = document.createElement('div'); grid.className = 'st-leaf-grid'; body.appendChild(grid); }
      return grid;
    };
    const childPath = [...path, node.label];
    if (node.hasBg || node.hasText || node.hasBorder || node.hasSize) ensureGrid().appendChild(buildLeafCard(node, path, true));
    (node.children || []).forEach((child) => {
      if (child.children && child.children.length) { grid = null; body.appendChild(buildGroup(child, depth + 1, childPath)); }
      else ensureGrid().appendChild(buildLeafCard(child, childPath, false));
    });
    return box;
  }

  // ---- the small "?" info icon in the top-right corner of every section, sub-section and element card: hover for a short description
  // (the texts live in settings-info.js; an element without a text simply gets no icon) ----
  const INFO_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5"></path><circle cx="12" cy="17.8" r="0.7" fill="currentColor"></circle></svg>';
  function addInfo(host, title, text) {
    if (!host || !text || host.querySelector(':scope > .st-info')) return; // already has one
    const icon = document.createElement('span');
    icon.className = 'st-info';
    icon.setAttribute('data-wfmu-tip-title', title);
    icon.setAttribute('data-wfmu-tip', text);
    icon.innerHTML = INFO_SVG;
    host.appendChild(icon);
  }
  // Two lines are added to the written text by the page itself, so they always match the card: what the card lets you change (worked out from
  // the node's own flags in the schema) and the reset / switch / red-star tips. A box gets a list of what it contains instead.
  const CARD_TIPS = 'Tips: the \u21ba beside a row resets just that row; the \u21ba by the title resets the whole card; the switch hides this part on the real page; a red * means it differs from the active preset.';
  function findTreeNode(id, nodes = T.SETTINGS_TREE) {
    for (const n of nodes) {
      if (n.id === id) return n;
      const f = n.children && findTreeNode(id, n.children);
      if (f) return f;
    }
    return null;
  }
  function controlsLine(n) {
    const p = [];
    if (n.hasBg) p.push(n.bgFromExtra ? 'background strength' : n.hasGradient ? 'background (solid colour or a 4-colour gradient) and transparency' : 'background colour and transparency');
    if (n.hasText) {
      const rest = n.colorOnly ? '' : `, font size${n.isIcon || n.noFontWeight ? '' : ', weight'}, alignment${n.hasIconAlign ? ', icon alignment' : ''}`;
      p.push(n.textFromExtra ? `text / icon transparency${rest} (the colours are in the extra rows)` : n.textInherit ? `text colour (blank = the page's own), transparency${rest}` : `text colour, transparency${rest}`);
    }
    if (n.extraColors) p.push(`${n.extraColors.length} extra colour${n.extraColors.length > 1 ? 's' : ''}`);
    if (n.extraChecks) p.push(`${n.extraChecks.length > 1 ? 'tick boxes' : 'a tick box'}`);
    if (n.hasBorder) p.push(n.isIcon ? 'border (hidden by default)' : n.noBorderGradient ? 'border colour' : 'border (solid colour or gradient)');
    if (n.hasSize) p.push(`width and height (0\u2013300 %)${n.noDock ? '' : ', docking'}`);
    return p.length ? `You can change: ${p.join(' \u00b7 ')}.` : '';
  }
  function decorateInfo() {
    const I = window.WFMU_SETTINGS_INFO;
    const content = document.querySelector('.st-content');
    if (!I || !content) return;
    // the boxes and the small element cards of the tree (a box's own "box style" card describes the box itself)
    content.querySelectorAll('.st-group[id^="st-node-"], .st-leaf-card[id^="st-node-"]').forEach((host) => {
      let key = host.id.slice('st-node-'.length);
      const own = host.classList.contains('st-own-card');
      if (own && key.endsWith('-style')) key = key.slice(0, -6);
      const labelEl = host.classList.contains('st-group') ? host.querySelector(':scope > .st-group-head .st-group-label') : host.querySelector('.st-node-label');
      const written = own ? I.OWN_CARD : I.NODES[key];
      let text = written;
      if (written) {
        const tn = findTreeNode(key);
        const more = [];
        if (tn && host.classList.contains('st-group')) {
          const kids = (tn.children || []).map((c) => c.label);
          if (kids.length) more.push(`Contains: ${kids.slice(0, 9).join(', ')}${kids.length > 9 ? ` and ${kids.length - 9} more` : ''}.`);
        } else if (tn) {
          const cl = controlsLine(tn);
          if (cl) more.push(cl);
          more.push(CARD_TIPS);
        }
        text = [written, ...more].join('\n');
      }
      addInfo(host, (labelEl ? labelEl.textContent : key).trim().replace(/\s*\*$/, ''), text);
    });
    // General (its own icon; the Dark Reader F.A.Q. icon now sits on the main Settings title line), its sections, the parts of Misc and the chart style options
    addInfo(document.getElementById('st-general'), 'General', I.GENERAL['st-general']);
    content.querySelectorAll('.st-section').forEach((sec) => { const h = sec.querySelector(':scope > h2'); addInfo(sec, h ? h.textContent.trim().replace(/\s*\*$/, '') : '', I.GENERAL[sec.id]); });
    content.querySelectorAll('.st-misc-part').forEach((part) => { const t = part.querySelector('.st-sub-title'); const name = t ? t.textContent.trim() : ''; addInfo(part, name, I.MISC[name]); });
    content.querySelectorAll('.st-chart-opts').forEach((box) => addInfo(box, 'Chart style options', I.CHART_OPTS));
  }

  function renderTree() {
    const container = el('st-categories');
    container.innerHTML = '';
    T.SETTINGS_TREE.forEach((node) => container.appendChild(buildGroup(node, 0, [])));
    buildSideNav();
    applyChartRelevance();
    applySearch();
    refreshSpy();
    renderChartPreview(); // theme may have just been replaced (preset applied / reset)
    decorateInfo();
    queueDirty();
  }

  // Chart settings follow the chart style: an element the active style never draws is hidden here (card and
  // sidebar entry) because only one style is active at a time. The average line and the forecast line are used
  // by every style; band and volume bars only by the styles that draw them.
  const ALL_STYLES = ['classic', 'premium', 'aurora', 'candles', 'comet', 'pillars', 'steps', 'ribbon', 'lollipop', 'trend', 'trend_smooth'];
  const CHART_NODE_USE = {
    ph_chart_line: ALL_STYLES,
    ph_chart_forecast: ALL_STYLES,
    ph_chart_band: ['classic', 'premium', 'aurora', 'candles', 'comet', 'steps'],
    ph_chart_volume: ['classic', 'premium', 'aurora', 'candles', 'comet', 'steps', 'ribbon', 'trend', 'trend_smooth'],
  };
  function applyChartRelevance() {
    Object.keys(CHART_NODE_USE).forEach((id) => {
      const hidden = !CHART_NODE_USE[id].includes(chartStyle);
      const card = document.getElementById(sectionId(id));
      if (card) card.toggleAttribute('data-style-hidden', hidden);
      const link = navEl && navEl.querySelector(`[data-nav-target="${id}"]`);
      if (link && link.parentElement) link.parentElement.toggleAttribute('data-style-hidden', hidden);
    });
  }

  // ---- Data Sync section -----------------------------------------------------
  function buildDataSyncSection() {
    const sec = document.createElement('section');
    sec.className = 'st-section';
    sec.id = 'st-datasync';
    sec.dataset.nav = 'st-datasync';
    sec.dataset.depth = '1';
    sec.innerHTML = `
      <h2>Data Sync</h2>
      <p style="font-size:11.5px;opacity:0.7;margin:0 0 10px;">Builds the Prime catalog (Trade Flip's mastery-rank / ducat list builder) and the vault status. Set names come from warframe.market; mastery rank, ducats and vault dates are added from <a href="https://docs.warframestat.us/" target="_blank" rel="noopener" style="color:inherit">warframestat.us</a>. Saved locally.</p>
      <div class="st-field">
        <span class="st-field-label">Auto-refresh</span>
        <div class="st-field-controls">
          <select id="st-sync-schedule">
            <option value="startup">On browser startup</option>
            <option value="6h">Every 6 hours</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="manual">Manual only</option>
          </select>
          <button type="button" class="st-prop-reset" id="st-sync-schedule-reset" title="Reset to default">${RESET_ICON_SVG}</button>
        </div>
      </div>
      <div class="st-field"><div class="st-field-controls"><button class="wfmu-btn" id="st-sync-now">Update now</button></div><span id="st-sync-last" class="wfmu-dim st-hint"></span></div>
      <div class="st-progress-wrap" id="st-sync-progress-wrap" style="display:none"><div class="st-progress-fill" id="st-sync-progress" style="width:0%;background:#5ec8d0"></div></div>
      <div id="st-sync-status" class="wfmu-dim" style="font-size:11.5px;margin-top:4px;"></div>
    `;
    function renderLast() {
      const label = sec.querySelector('#st-sync-last');
      const status = sec.querySelector('#st-sync-status');
      if (!dataSyncSettings.lastSyncAt) { label.textContent = 'Never synced yet.'; return; }
      const when = new Date(dataSyncSettings.lastSyncAt).toLocaleString();
      label.textContent = dataSyncSettings.lastSyncOk === false
        ? `Last attempt failed (${when}): ${dataSyncSettings.lastError || 'unknown error'}`
        : `Last synced ${when}`;
      if (dataSyncSettings.lastSyncOk !== false && dataSyncSettings.lastNote && !status.textContent) status.textContent = dataSyncSettings.lastNote;
    }
    sec.querySelector('#st-sync-schedule').value = dataSyncSettings.schedule;
    renderLast();
    sec.querySelector('#st-sync-schedule').addEventListener('change', async (e) => {
      dataSyncSettings.schedule = e.target.value;
      await S.setDataSyncSettings(dataSyncSettings);
      chrome.runtime.sendMessage({ type: 'DATA_SYNC_SCHEDULE_CHANGED' });
    });
    sec.querySelector('#st-sync-schedule-reset').addEventListener('click', async () => {
      dataSyncSettings.schedule = 'daily';
      sec.querySelector('#st-sync-schedule').value = 'daily';
      await S.setDataSyncSettings(dataSyncSettings);
      chrome.runtime.sendMessage({ type: 'DATA_SYNC_SCHEDULE_CHANGED' });
    });
    sec.querySelector('#st-sync-now').addEventListener('click', async () => {
      const btn = sec.querySelector('#st-sync-now');
      const wrap = sec.querySelector('#st-sync-progress-wrap');
      const fill = sec.querySelector('#st-sync-progress');
      const status = sec.querySelector('#st-sync-status');
      btn.disabled = true;
      wrap.style.display = '';
      try {
        const result = await S.runDataSync((frac, label) => { fill.style.width = `${Math.round(frac * 100)}%`; status.textContent = label || ''; });
        dataSyncSettings = await S.getDataSyncSettings();
        renderLast();
        status.textContent = result.note;
      } catch (err) {
        status.textContent = `Failed: ${err.message}`;
        dataSyncSettings = await S.getDataSyncSettings();
        renderLast();
      }
      btn.disabled = false;
      setTimeout(() => { wrap.style.display = 'none'; fill.style.width = '0%'; }, 2000);
    });
    return sec;
  }

  // ---- sidebar: nested + collapsible -----------------------------------------
  let navEl = null;
  function buildSideNav() {
    navEl = el('st-side-nav');
    navEl.innerHTML = S.renderNavBar('settings', 'sidebar');
    const toNav = (node) => ({ id: node.id, label: node.label, targetId: sectionId(node.id), children: (node.children || []).map(toNav) });
    const general = {
      id: 'general', label: 'General', targetId: 'st-general',
      children: [
        { id: 'st-presets', label: 'Presets', targetId: 'st-presets', children: [] },
        { id: 'st-widget-pos', label: 'Widget Position', targetId: 'st-widget-pos', children: [] },
        { id: 'st-tradeflip', label: 'Trade Flip', targetId: 'st-tradeflip', children: [] },
        { id: 'st-bundlefinder', label: 'Bundle Finder', targetId: 'st-bundlefinder', children: [] },
        { id: 'st-shades', label: 'Section Shades', targetId: 'st-shades', children: [] },
        { id: 'st-datasync', label: 'Data Sync', targetId: 'st-datasync', children: [] },
        { id: 'st-chart-style', label: 'Chart Appearance', targetId: 'st-chart-style', children: [] },
        { id: 'st-misc', label: 'Misc', targetId: 'st-misc', children: [] },
      ],
    };
    [general, ...T.SETTINGS_TREE.map(toNav)].forEach((n) => navEl.appendChild(navNode(n, 0)));
    fixSidebarWidth();
  }
  // The sidebar's width is measured ONCE with every group expanded (capped), then frozen as
  // a CSS variable that the content's left margin also uses. The gap between sidebar and
  // content therefore always matches the real sidebar, but expanding/collapsing groups
  // never changes the width — so the (large) content never has to re-flow.
  function fixSidebarWidth() {
    navEl.style.width = 'max-content';
    const groups = Array.from(navEl.querySelectorAll('.st-nav-group'));
    const wasOpen = groups.map((g) => g.classList.contains('st-nav-group-open'));
    groups.forEach((g) => g.classList.add('st-nav-group-open'));
    // Bundle Finder, Trade Flip and Settings all use the same sidebar width (300 px) so the pages line up when you switch
    const w = 316;
    groups.forEach((g, i) => g.classList.toggle('st-nav-group-open', wasOpen[i]));
    navEl.style.width = '';
    document.documentElement.style.setProperty('--st-sidebar-w', `${w}px`);
  }
  // Clicking a sidebar entry scrolls to its section, stops it a fixed distance below the sticky header (so the
  // box titles of the boxes it sits in stay visible above it, as in the reference screenshot) and then makes that
  // section's border flash in the highlight colour (Misc > Highlight colour) for 2 seconds. The flash starts once
  // the smooth scroll has arrived (or at once if the section is already in place).
  const FLASH_DEFAULT = '#39ff14';
  const FLASH_MS = 2400;
  const NAV_STOP_GAP = 31; // px between the bottom of the sticky header and the top of the section it scrolled to
  let flashEl = null, flashTimer = null;
  function flashSection(node) {
    if (!node) return;
    clearTimeout(flashTimer);
    if (flashEl) flashEl.classList.remove('st-flash');
    void node.offsetWidth; // restart the animation even if the same box is clicked twice
    node.classList.add('st-flash');
    flashEl = node;
    flashTimer = setTimeout(() => { node.classList.remove('st-flash'); if (flashEl === node) flashEl = null; }, FLASH_MS);
  }
  function scrollToTarget(id) {
    const target = document.getElementById(id);
    if (!target) return;
    let done = false;
    const go = () => { if (done) return; done = true; window.removeEventListener('scrollend', go); clearTimeout(fallback); flashSection(target); };
    const fallback = setTimeout(go, 1300);
    window.addEventListener('scrollend', go, { once: true });
    const before = window.scrollY;
    const sticky = document.querySelector('.st-sticky-top');
    const stopY = (sticky ? sticky.getBoundingClientRect().bottom : 0) + NAV_STOP_GAP;
    window.scrollTo({ top: Math.max(0, before + target.getBoundingClientRect().top - stopY), behavior: 'smooth' });
    setTimeout(() => { if (Math.abs(window.scrollY - before) < 1) go(); }, 140); // nothing moved: already in place
  }
  function navNode(n, depth) {
    if (!n.children.length) {
      const wrap = document.createElement('div');
      wrap.className = 'st-nav-leaf';
      wrap.style.setProperty('--st-nav-depth', depth);
      const a = document.createElement('a');
      a.href = `#${n.targetId}`;
      a.dataset.navTarget = n.id;
      a.textContent = n.label;
      a.addEventListener('click', (e) => { e.preventDefault(); scrollToTarget(n.targetId); });
      wrap.appendChild(a);
      return wrap;
    }
    const wrap = document.createElement('div');
    wrap.className = 'st-nav-group';
    wrap.style.setProperty('--st-nav-depth', depth);
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'st-nav-group-head';
    head.dataset.navTarget = n.id;
    head.innerHTML = `<span class="st-nav-group-arrow">▸</span><span>${S.esc(n.label)}</span>`;
    const body = document.createElement('div');
    body.className = 'st-nav-group-body';
    n.children.forEach((c) => body.appendChild(navNode(c, depth + 1)));
    head.addEventListener('click', () => {
      wrap.classList.toggle('st-nav-group-open');
      scrollToTarget(n.targetId);
    });
    wrap.appendChild(head);
    wrap.appendChild(body);
    return wrap;
  }

  // ---- scroll-spy: follows the cursor, switches instantly on EVERY level ------
  // The point that decides the active section is the mouse pointer while it
  // is over the content, otherwise the middle of the viewport. The deepest
  // element under that point that carries data-nav wins (small cards beat the
  // boxes around them; gaps inside a box fall back to that box). Runs on
  // every mouse move and every scroll (a wheel scroll moves content under a
  // stationary pointer without any mouse event), throttled to one check per
  // frame. The sidebar auto-opens the path to the active item and collapses
  // the others.
  let activeNavId = null;
  let pointer = { x: 0, y: 0, inside: false };
  let spyQueued = false;

  function navIdAtPoint(x, y) {
    const hit = document.elementFromPoint(x, y);
    const found = hit && hit.closest ? hit.closest('[data-nav]') : null;
    if (found) return found.dataset.nav;
    // in a margin between boxes: use the nearest top-level box vertically
    const content = el('st-content');
    let best = null, bestDist = Infinity;
    content.querySelectorAll('[data-nav][data-depth="0"]').forEach((box) => {
      const r = box.getBoundingClientRect();
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < bestDist) { bestDist = d; best = box; }
    });
    return best ? best.dataset.nav : null;
  }
  function setActiveNav(navId) {
    if (!navId || navId === activeNavId || !navEl) return;
    activeNavId = navId;
    navEl.querySelectorAll('.st-nav-active, .st-nav-parent-active').forEach((e) => e.classList.remove('st-nav-active', 'st-nav-parent-active'));
    const target = navEl.querySelector(`[data-nav-target="${navId}"]`);
    if (!target) return;
    target.classList.add('st-nav-active');
    const chain = new Set();
    for (let p = target.parentElement; p && p !== navEl; p = p.parentElement) if (p.classList.contains('st-nav-group')) chain.add(p);
    navEl.querySelectorAll('.st-nav-group').forEach((g) => {
      const open = chain.has(g);
      g.classList.toggle('st-nav-group-open', open);
      const head = g.querySelector(':scope > .st-nav-group-head');
      if (open && head && head !== target) head.classList.add('st-nav-parent-active');
    });
    const nr = navEl.getBoundingClientRect(), tr = target.getBoundingClientRect();
    if (tr.top < nr.top + 40) navEl.scrollTop -= (nr.top + 40 - tr.top);
    else if (tr.bottom > nr.bottom - 20) navEl.scrollTop += (tr.bottom - nr.bottom + 20);
  }
  function runSpy() {
    spyQueued = false;
    const content = el('st-content');
    if (!content) return;
    let x, y;
    if (pointer.inside) { x = pointer.x; y = pointer.y; }
    else { const r = content.getBoundingClientRect(); x = r.left + Math.min(r.width, window.innerWidth - r.left) / 2; y = window.innerHeight * 0.5; }
    setActiveNav(navIdAtPoint(x, y));
  }
  function queueSpy() { if (!spyQueued) { spyQueued = true; requestAnimationFrame(runSpy); } }
  function refreshSpy() { activeNavId = null; queueSpy(); }
  function setupSpy() {
    const content = el('st-content');
    document.addEventListener('mousemove', (e) => {
      const r = content.getBoundingClientRect();
      pointer = { x: e.clientX, y: e.clientY, inside: e.clientX >= r.left && e.clientX <= r.right };
      queueSpy();
    }, { passive: true });
    document.documentElement.addEventListener('mouseleave', () => { pointer.inside = false; queueSpy(); });
    window.addEventListener('scroll', queueSpy, { passive: true });
    window.addEventListener('resize', queueSpy, { passive: true });
    refreshSpy();
  }

  // ---- search ---------------------------------------------------------------
  // Fuzzy like warframe.market: every typed letter has to appear in order (3+ letters also tolerate one typo), so
  // "bakgrnd" finds "Background color". Short queries (1-2 letters) stay plain substring matches.
  function applySearch() {
    const raw = (el('st-search')?.value || '').trim();
    const q = raw.toLowerCase();
    const ok = (text) => !q || text.includes(q) || (q.length > 2 && !!S.fuzzyMatch(raw, text));
    const content = el('st-content');
    content.querySelectorAll('.st-leaf-card').forEach((c) => { c.style.display = ok(c.dataset.searchText) ? '' : 'none'; });
    content.querySelectorAll('.st-section').forEach((s) => {
      const title = (s.querySelector('h2')?.textContent || '').toLowerCase();
      s.style.display = (!q || ok(title) || s.textContent.toLowerCase().includes(q)) ? '' : 'none';
    });
    const groups = Array.from(content.querySelectorAll('.st-group')).reverse(); // innermost first
    groups.forEach((g) => {
      if (!q) { g.style.display = ''; return; }
      const anyVisible = Array.from(g.querySelectorAll('.st-leaf-card, .st-section, .st-group')).some((c) => c.style.display !== 'none');
      g.style.display = anyVisible ? '' : 'none';
    });
  }
  function wireSearch() { el('st-search').addEventListener('input', applySearch); }

  const POS_DEFAULT = { corner: 'bottom-left', offsetX: 20, offsetY: 20, unit: 'px' };
  function wireWidgetPos() {
    const sync = () => {
      el('st-wl-corner').value = widgetPos.corner;
      el('st-wl-offx').value = widgetPos.offsetX;
      el('st-wl-offy').value = widgetPos.offsetY;
      el('st-wl-unit').value = widgetPos.unit;
      // the labels say which edge each distance is measured from, so they can't be mixed up
      el('st-wl-offx-label').textContent = `Distance from the ${widgetPos.corner.includes('right') ? 'right' : 'left'} edge`;
      el('st-wl-offy-label').textContent = `Distance from the ${widgetPos.corner.includes('bottom') ? 'bottom' : 'top'} edge`;
      el('st-wl-offx-unit').textContent = widgetPos.unit;
      el('st-wl-offy-unit').textContent = widgetPos.unit;
    };
    sync();
    async function persist() { await S.setWidgetPosition(widgetPos); }
    el('st-wl-corner').addEventListener('change', (e) => { widgetPos.corner = e.target.value; sync(); persist(); });
    el('st-wl-offx').addEventListener('input', (e) => { widgetPos.offsetX = Number(e.target.value) || 0; persist(); });
    el('st-wl-offy').addEventListener('input', (e) => { widgetPos.offsetY = Number(e.target.value) || 0; persist(); });
    el('st-wl-unit').addEventListener('change', (e) => { widgetPos.unit = e.target.value; sync(); persist(); });
    document.querySelectorAll('[data-pos-reset]').forEach((btn) => btn.addEventListener('click', () => {
      const k = btn.dataset.posReset;
      widgetPos[k] = POS_DEFAULT[k];
      sync(); persist();
    }));
  }
  const TF_DEFAULTS = { threshold: 10, mini: 2, cols: 4 };
  function wireTradeFlip() {
    const sync = () => {
      el('st-tf-threshold').value = tfSettings.threshold;
      el('st-mini-flip-threshold').value = miniFlipThreshold;
      el('st-tf-grid-columns').value = tfSettings.gridColumns ?? 4;
    };
    sync();
    el('st-tf-threshold').addEventListener('input', async (e) => {
      tfSettings.threshold = Number(e.target.value) || 10;
      await S.setTradeFlipSettings(tfSettings);
    });
    el('st-mini-flip-threshold').addEventListener('input', async (e) => {
      miniFlipThreshold = Number(e.target.value) || 2;
      await S.setMiniFlipThreshold(miniFlipThreshold);
    });
    el('st-tf-grid-columns').addEventListener('input', async (e) => {
      tfSettings.gridColumns = Math.min(8, Math.max(1, Number(e.target.value) || 4));
      await S.setTradeFlipSettings(tfSettings);
    });
    document.querySelectorAll('[data-tf-reset]').forEach((btn) => btn.addEventListener('click', async () => {
      const k = btn.dataset.tfReset;
      if (k === 'threshold') { tfSettings.threshold = TF_DEFAULTS.threshold; await S.setTradeFlipSettings(tfSettings); }
      if (k === 'cols') { tfSettings.gridColumns = TF_DEFAULTS.cols; await S.setTradeFlipSettings(tfSettings); }
      if (k === 'mini') { miniFlipThreshold = TF_DEFAULTS.mini; await S.setMiniFlipThreshold(miniFlipThreshold); }
      sync();
    }));
  }
  // ---- Misc takes over the free slots of its grid row ----
  // The general sections sit in a grid whose column count follows the page width. Whatever slots are left empty on Misc's row
  // (it is the last section) become Misc's: it spans them (at most 3) and its parts flow into that many columns, so it gets
  // wider and shorter instead of leaving a hole. Narrower page -> fewer columns -> Misc shrinks back automatically.
  function layoutMisc() {
    const grid = document.querySelector('#st-general .st-general-grid');
    const misc = el('st-misc');
    if (!grid || !misc) return;
    misc.style.gridColumn = '';
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
    const before = grid.children.length - 1;
    const rem = before % cols;
    const free = rem === 0 ? cols : cols - rem; // free slots on Misc's row, itself included
    const span = Math.max(1, Math.min(free, 3));
    misc.style.gridColumn = span > 1 ? `span ${span}` : '';
    misc.querySelector('.st-misc-body').style.setProperty('--misc-cols', String(span));
  }
  // ---- Bundle Finder: number of deal-card columns ----
  const BF_DEFAULT_COLS = 2, BF_DEFAULT_MAXPER = 50;
  function wireBundleFinder() {
    const input = el('st-bf-columns'), maxper = el('st-bf-maxper');
    const sync = () => { input.value = bundleSettings.columns; maxper.value = bundleSettings.maxPerSeller ?? BF_DEFAULT_MAXPER; };
    sync();
    input.addEventListener('input', async (e) => {
      bundleSettings.columns = Math.min(4, Math.max(1, Math.round(Number(e.target.value)) || BF_DEFAULT_COLS));
      await S.setBundleSettings(bundleSettings);
    });
    maxper.addEventListener('input', async (e) => {
      bundleSettings.maxPerSeller = Math.min(200, Math.max(1, Math.round(Number(e.target.value)) || BF_DEFAULT_MAXPER));
      await S.setBundleSettings(bundleSettings);
    });
    document.querySelectorAll('[data-bf-reset]').forEach((btn) => btn.addEventListener('click', async () => {
      if (btn.dataset.bfReset === 'max') bundleSettings.maxPerSeller = BF_DEFAULT_MAXPER; else bundleSettings.columns = BF_DEFAULT_COLS;
      await S.setBundleSettings(bundleSettings);
      sync();
    }));
  }
  // ---- Chart style picker (custom dropdown so the list can be limited to its section's height) + preview ----
  const CHART_STYLE_OPTIONS = [
    ['classic', 'Classic'],
    ['premium', 'Premium (glow + gradient fill)'],
    ['aurora', 'Aurora (smooth neon curve + faded area)'],
    ['candles', 'Candlesticks (green up / red down)'],
    ['comet', 'Comet (fading trail + pulsing head)'],
    ['pillars', 'Pillars (gradient columns)'],
    ['steps', 'Neon Steps (glowing stair-step line)'],
    ['ribbon', 'Ribbon (gradient min–max band)'],
    ['lollipop', 'Lollipop (glowing stems + dots)'],
    ['trend', 'Ticker (green / red / orange trend + price tag)'],
    ['trend_smooth', 'Ticker Smooth (curved version)'],
  ];
  let previewPoints = null;
  let chartOptsAll = {}; // saved per-style chart options (wfmuChartOpts)
  const fmtNum = (v) => String(Math.round(Number(v) * 100) / 100);
  // The options of the ACTIVE chart style only (a different style has different options): sliders with a
  // typeable box, colour pickers, tick boxes, each with its own reset icon (back to that style's default).
  function renderChartOpts() {
    const box = el('st-chart-opts');
    if (!box) return;
    const defs = S.CHART_STYLE_OPTS[chartStyle] || [];
    const saved = chartOptsAll[chartStyle] || {};
    const themeLine = (theme && theme.ph_chart_line && theme.ph_chart_line.textColor) || '#e8538a';
    const val = (d) => (saved[d.key] !== undefined && saved[d.key] !== '' ? saved[d.key] : d.def);
    const styleName = (CHART_STYLE_OPTIONS.find((o) => o[0] === chartStyle) || ['', chartStyle])[1].replace(/ \(.*\)$/, '');
    box.innerHTML = defs.length ? `<div class="st-opts-title">${S.esc(styleName)} — options</div>` + defs.map((d) => {
      const reset = `<button type="button" class="st-prop-reset" data-opt-reset="${d.key}" title="Reset to default">${RESET_ICON_SVG}</button>`;
      if (d.type === 'range') {
        return `<div class="st-field"><span class="st-field-label">${S.esc(d.label)}</span><div class="st-field-controls"><input type="range" data-opt="${d.key}" min="${d.min}" max="${d.max}" step="${d.step}" data-wheel-step="${d.unit ? 5 : 0.5}" value="${val(d)}" style="flex:1;min-width:60px;max-width:150px"><input type="number" data-opt-num="${d.key}" min="${d.min}" max="${d.max}" step="0.01" data-wheel-step="${d.unit ? 1 : 0.1}" value="${fmtNum(val(d))}"><span class="st-unit">${d.unit || ''}</span>${reset}</div></div>`;
      }
      if (d.type === 'color') {
        return `<div class="st-field"><span class="st-field-label">${S.esc(d.label)}${d.def === '' ? ' <span class="st-hint">(default: the average-line colour)</span>' : ''}</span><div class="st-field-controls"><input type="color" data-opt="${d.key}" value="${val(d) || themeLine}">${reset}</div></div>`;
      }
      return `<div class="st-field"><div class="st-field-controls"><label class="st-chk"><input type="checkbox" data-opt="${d.key}" ${val(d) ? 'checked' : ''}> ${S.esc(d.label)}</label>${reset}</div></div>`;
    }).join('') : '';
    const persist = () => { chartOptsAll[chartStyle] = saved; S.setChartOpts(chartOptsAll); renderChartPreview(); };
    box.querySelectorAll('[data-opt]').forEach((inp) => {
      const d = defs.find((x) => x.key === inp.dataset.opt);
      if (inp.type === 'range') {
        const num = box.querySelector(`[data-opt-num="${d.key}"]`);
        inp.addEventListener('input', () => { saved[d.key] = Number(inp.value); num.value = fmtNum(inp.value); persist(); });
        num.addEventListener('change', () => {
          let v = Number(num.value);
          if (!isFinite(v) || num.value === '') v = d.def;
          v = Math.round(Math.min(d.max, Math.max(d.min, v)) * 100) / 100;
          saved[d.key] = v; num.value = fmtNum(v); inp.value = v; persist();
        });
      } else if (inp.type === 'color') {
        inp.addEventListener('input', () => { saved[d.key] = inp.value; persist(); });
      } else {
        inp.addEventListener('change', () => { saved[d.key] = inp.checked; persist(); });
      }
    });
    box.querySelectorAll('[data-opt-reset]').forEach((btn) => btn.addEventListener('click', () => {
      delete saved[btn.dataset.optReset];
      persist();
      renderChartOpts();
    }));
    queueDirty(); // the options box was rebuilt for this style: put its red * marks back
  }
  function sampleChartPoints() {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const out = [];
    let price = 88;
    const now = Date.now();
    for (let i = 0; i < 60; i++) {
      price = Math.max(60, Math.min(118, price + (rnd() - 0.48) * 6));
      const spread = 2 + rnd() * 4;
      out.push({ datetime: new Date(now - (59 - i) * 86400000).toISOString(), avg_price: Math.round(price), min_price: Math.round(price - spread), max_price: Math.round(price + spread), volume: Math.round(20 + rnd() * 90) });
    }
    return out;
  }
  function renderChartPreview(styleOverride) {
    const wrap = el('st-chart-preview');
    if (!wrap || !theme) return;
    previewPoints = previewPoints || sampleChartPoints();
    const W = Math.max(220, wrap.clientWidth || 300), H = 118;
    const { html } = S.buildChart(previewPoints, W, H, S.calcForecast(previewPoints, 7), styleOverride || chartStyle, { range: '90d', topReserve: 0, fontScale: 0.85, styleOpts: chartOptsAll[styleOverride || chartStyle] });
    wrap.innerHTML = `<div class="wfmu-chart-canvas">${html}</div>`;
    T.applyThemeToRoot(wrap, theme, elementToggles);
    // the preview must keep its own size, whatever Width/Height the chart box has in the real panel
    ['width', 'minHeight', 'maxWidth', 'flex', 'marginLeft', 'marginRight', 'marginTop', 'marginBottom', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom'].forEach((p) => { wrap.style[p] = ''; });
    wrap.style.height = `${H}px`;
  }
  function wireChartStyle() {
    const btn = el('st-chart-dd-btn'), list = el('st-chart-dd-list'), label = el('st-chart-dd-label'), section = el('st-chart-style');
    let activeIdx = -1;
    const labelOf = (v) => (CHART_STYLE_OPTIONS.find((o) => o[0] === v) || CHART_STYLE_OPTIONS[1])[1];
    const items = () => Array.from(list.querySelectorAll('.st-dd-item'));
    function updateMore() { list.classList.toggle('st-dd-more', list.scrollHeight - list.clientHeight - list.scrollTop > 6); }
    function markActive(idx, scroll) {
      activeIdx = idx;
      items().forEach((li, i) => li.classList.toggle('st-dd-active', i === idx));
      if (idx >= 0) {
        renderChartPreview(CHART_STYLE_OPTIONS[idx][0]);
        if (scroll) items()[idx]?.scrollIntoView({ block: 'nearest' });
      }
    }
    function open() {
      list.innerHTML = CHART_STYLE_OPTIONS.map(([v, t], i) => `<li role="option" class="st-dd-item${v === chartStyle ? ' st-dd-selected' : ''}" data-idx="${i}" aria-selected="${v === chartStyle}">${S.esc(t)}</li>`).join('');
      list.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      const sr = section.getBoundingClientRect(), br = btn.getBoundingClientRect();
      list.style.left = `${br.left - sr.left}px`;
      list.style.top = `${br.bottom - sr.top + 4}px`;
      list.style.width = `${br.width}px`;
      list.style.maxHeight = `${Math.max(90, sr.bottom - br.bottom - 12)}px`; // never taller than the rest of the section
      activeIdx = CHART_STYLE_OPTIONS.findIndex((o) => o[0] === chartStyle);
      items()[activeIdx]?.classList.add('st-dd-active');
      items()[activeIdx]?.scrollIntoView({ block: 'nearest' });
      updateMore();
    }
    function close() {
      if (list.hidden) return;
      list.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      renderChartPreview();
    }
    async function choose(idx) {
      chartStyle = CHART_STYLE_OPTIONS[idx][0];
      label.textContent = labelOf(chartStyle);
      await S.setChartStyle(chartStyle);
      close();
      renderChartPreview();
      applyChartRelevance();
      renderChartOpts();
    }
    label.textContent = labelOf(chartStyle);
    btn.addEventListener('click', () => { if (list.hidden) open(); else close(); });
    list.addEventListener('mouseover', (e) => { const li = e.target.closest('.st-dd-item'); if (li) markActive(Number(li.dataset.idx), false); });
    list.addEventListener('mouseleave', () => { items().forEach((li) => li.classList.remove('st-dd-active')); renderChartPreview(); });
    list.addEventListener('click', (e) => { const li = e.target.closest('.st-dd-item'); if (li) choose(Number(li.dataset.idx)); });
    list.addEventListener('scroll', updateMore, { passive: true });
    document.addEventListener('mousedown', (e) => { if (!list.hidden && !list.contains(e.target) && !btn.contains(e.target)) close(); });
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.hidden) { open(); return; }
        markActive(Math.min(CHART_STYLE_OPTIONS.length - 1, Math.max(0, activeIdx + (e.key === 'ArrowDown' ? 1 : -1))), true);
      } else if ((e.key === 'Enter' || e.key === ' ') && !list.hidden && activeIdx >= 0) { e.preventDefault(); choose(activeIdx); }
    });
    el('st-chart-style-reset').addEventListener('click', async () => {
      chartStyle = 'trend_smooth';
      label.textContent = labelOf(chartStyle);
      await S.setChartStyle(chartStyle);
      close();
      renderChartPreview();
      applyChartRelevance();
      renderChartOpts();
    });
    renderChartOpts();
    renderChartPreview();
  }

  // ---- Presets ----
  // A preset is the WHOLE setup: { name, theme, general }. `theme` is every element's look; `general` holds every other setting
  // (Settings > General: widget position, Trade Flip and Bundle Finder numbers, chart style + its options, Data Sync schedule,
  // section shades, glow, dim, highlight colour, scrollbar box, cross-platform ticks, Updater colours and delay, the on/off switches).
  // Presets saved before this (and files without `general`) still work: they only change the appearance theme.
  const GENERAL_KEYS = ['wfmuWidgetPos', 'wfmuTradeFlipSettings', 'wfmuMiniFlipThreshold', 'wfmuBundleSettings', 'wfmuChartStyle', 'wfmuChartOpts', 'wfmuDataSyncSettings', 'wfmuSettingsShade', 'wfmuGlowV2', 'wfmuDim', 'wfmuFlashColor', 'wfmuScrollTrack', 'wfmuCrossplay', 'wfmuUpdaterSettings', 'wfmuUpdaterStatusColors', 'wfmuElementToggles', 'wfmuCategoryToggles', 'wfmuVaultEnabled'];
  const SYNC_SCHEDULES = ['startup', '6h', 'daily', 'weekly', 'monthly', 'manual'];
  const clone = (v) => JSON.parse(JSON.stringify(v));
  // internal migration markers (__migratedN) are not part of a look: they are never exported or saved in a preset
  const stripFlags = (t) => { const o = {}; Object.keys(t || {}).forEach((k) => { if (!k.startsWith('__')) o[k] = clone(t[k]); }); return o; };
  async function collectGeneral() {
    const got = await S.storageGet(GENERAL_KEYS);
    const out = {};
    GENERAL_KEYS.forEach((k) => {
      if (got[k] === undefined || got[k] === null) return;
      if (k === 'wfmuDataSyncSettings') { if (SYNC_SCHEDULES.includes(got[k].schedule)) out[k] = { schedule: got[k].schedule }; return; } // the rest of it (last sync time ...) is state, not a setting
      out[k] = clone(got[k]);
    });
    return out;
  }
  // only known keys with plain values are accepted from a file
  function cleanGeneral(g) {
    if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
    const out = {};
    GENERAL_KEYS.forEach((k) => {
      const v = g[k];
      if (v === undefined || v === null) return;
      if (k === 'wfmuDataSyncSettings') { if (typeof v === 'object' && SYNC_SCHEDULES.includes(v.schedule)) out[k] = { schedule: v.schedule }; return; }
      if (['string', 'number', 'boolean', 'object'].includes(typeof v)) out[k] = clone(v);
    });
    return out;
  }
  // Every general setting is first cleared back to its default, then the preset's values are written, so a setting the preset does not
  // mention ends up at its default (an export only contains settings that differ from the defaults).
  async function applyGeneral(gen) {
    const clean = cleanGeneral(gen) || {};
    await new Promise((resolve) => { try { chrome.storage.local.remove(GENERAL_KEYS.filter((k) => k !== 'wfmuDataSyncSettings'), () => resolve()); } catch { resolve(); } });
    const ds = await S.getDataSyncSettings();
    ds.schedule = (clean.wfmuDataSyncSettings && clean.wfmuDataSyncSettings.schedule) || 'daily';
    await S.storageSet({ ...clean, wfmuDataSyncSettings: ds });
    try { chrome.runtime.sendMessage({ type: 'DATA_SYNC_SCHEDULE_CHANGED' }); } catch { /* ignore */ }
  }
  // the theme stored when a preset is applied: every element from the preset (missing elements / fields from the defaults) + the migration markers the current theme already carries
  function buildAppliedTheme(incoming) {
    const def = T.buildDefaultTheme();
    const out = {};
    Object.keys(def).forEach((k) => { out[k] = (incoming && incoming[k] && typeof incoming[k] === 'object') ? { ...def[k], ...incoming[k] } : def[k]; });
    T.fixLegacyFontWeights(out); // a look saved before the font-weight fix keeps the natural weight of the elements concerned
    Object.keys(theme || {}).forEach((k) => { if (k.startsWith('__')) out[k] = theme[k]; });
    return out;
  }
  async function getPresets() {
    const { wfmuThemePresets } = await S.storageGet(['wfmuThemePresets']);
    return wfmuThemePresets || [];
  }
  async function setPresets(presets) { await S.storageSet({ wfmuThemePresets: presets }); }
  const DEFAULT_PRESET = '__default__'; // the built-in, undeletable preset shown as "Default"
  async function renderPresetSelect(selectName) {
    const presets = await getPresets();
    const { wfmuActivePreset } = await S.storageGet(['wfmuActivePreset']);
    const want = selectName || wfmuActivePreset;
    const sel = el('st-preset-select');
    sel.innerHTML = `<option value="${DEFAULT_PRESET}">Default</option>` + presets.map((p) => `<option value="${S.esc(p.name)}">${S.esc(p.name)}</option>`).join('');
    sel.value = presets.some((p) => p.name === want) ? want : DEFAULT_PRESET;
    syncPresetButtons();
  }
  const presetLabel = (v) => (v === DEFAULT_PRESET ? 'Default' : v);
  const presetStatus = (msg) => { const s = el('st-preset-status'); if (s) s.textContent = msg; };
  function syncPresetButtons() {
    const isDefault = el('st-preset-select').value === DEFAULT_PRESET;
    el('st-preset-delete').disabled = isDefault; // the built-in Default can never be deleted or renamed
    el('st-preset-edit').disabled = isDefault;
  }
  // Preset names are unique (case-insensitive) and Default / Custom are reserved: the exact words, any case, are refused;
  // names that merely contain them (Defaulta, Custom1, Default Default ...) are fine.
  const RESERVED_PRESET_NAMES = ['default', 'custom'];
  const sameName = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  const isReservedName = (n) => RESERVED_PRESET_NAMES.includes(String(n).trim().toLowerCase());
  const RESERVED_MSG = 'Default and Custom are reserved names - choose another name (a name that only contains them, such as Custom1, is fine).';
  async function renamePreset(oldName, newName) {
    if (isReservedName(newName)) { presetStatus(RESERVED_MSG); return; }
    const presets = await getPresets();
    if (presets.some((p) => p.name !== oldName && sameName(p.name, newName))) { presetStatus(`A preset named ${newName} already exists - preset names must be unique.`); return; }
    const p = presets.find((x) => x.name === oldName);
    if (!p) return;
    p.name = newName.slice(0, 60);
    await setPresets(presets);
    const { wfmuActivePreset } = await S.storageGet(['wfmuActivePreset']);
    if (wfmuActivePreset === oldName) await S.storageSet({ wfmuActivePreset: p.name });
    await renderPresetSelect(p.name);
    presetStatus(`Renamed ${oldName} to ${p.name}.`);
  }
  // ---- "Custom": the preset-name box shows Custom while the setup differs from the preset it started from (see the dirty-tracking block
  // below; the red * beside a setting's title marks which settings differ). ----
  let customAutoFilled = false;
  function clearAutoCustom() {
    const box = el('st-preset-name');
    if (box && customAutoFilled) box.value = '';
    customAutoFilled = false;
  }
  // the box follows the comparison: anything differs -> "Custom" (only into an EMPTY box, never over a name you typed); everything back
  // to normal -> the box is emptied again (only if it was filled in here)
  function syncCustomBox(any) {
    const box = el('st-preset-name');
    if (!box) return;
    if (any) { if (box.value.trim() === '') { box.value = 'Custom'; customAutoFilled = true; } }
    else if (customAutoFilled) { box.value = ''; customAutoFilled = false; }
  }
  function wireCustomMarker() {
    const box = el('st-preset-name');
    box.addEventListener('input', () => { customAutoFilled = false; }); // the user is typing a name: leave it alone
    box.addEventListener('focus', () => { if (customAutoFilled) box.select(); }); // typing replaces the suggestion
    const watched = new Set(['wfmuTheme', ...GENERAL_KEYS]);
    try {
      chrome.storage.onChanged.addListener(async (changes, area) => {
        if (area !== 'local') return;
        const keys = Object.keys(changes);
        const presetChange = keys.includes('wfmuActivePreset') || keys.includes('wfmuThemePresets');
        if (presetChange) await loadBaseline(); // another preset became the one this setup is compared with
        if (presetChange || keys.some((k) => watched.has(k))) queueDirty();
      });
    } catch { /* not running as an extension page */ }
    loadBaseline().then(() => queueDirty());
  }
  // ============================================================
  // Dirty tracking: the red * beside a setting's title and the "Custom" in the preset-name box.
  // The page always knows which setup it started from: the ACTIVE preset (the built-in Default, or a saved one). Whatever differs from it
  // (an element's look, an on/off switch, any General setting; the presets themselves are not settings) gets a red * beside its title:
  // the setting's own label, the card / box it sits in and its General section. While anything differs the preset-name box shows Custom.
  // Put everything back (or apply / save a preset) and the stars go and the box empties. Everything is recomputed from what is STORED,
  // so it survives a refresh. Only settings this page shows are compared (not the widget's order scope or Trade Flip's Fetch users tick,
  // which are changed on other pages).
  // ============================================================
  let DEF_THEME = null;
  const defTheme = () => DEF_THEME || (DEF_THEME = T.buildDefaultTheme());
  // canonical text of a value, so equal settings compare equal whatever their key order, letter case or float noise
  const canon = (v) => {
    if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
    if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${k}:${canon(v[k])}`).join(',')}}`;
    if (typeof v === 'number') return String(Math.round(v * 10000) / 10000);
    if (v === undefined) return 'undefined';
    return JSON.stringify(String(v).toLowerCase());
  };
  // an element's style with every default filled in, restricted to the fields an element style really has (old leftovers never count)
  function normStyle(id, s) {
    const d = defTheme()[id] || {};
    const o = clone({ ...d, ...(s || {}) });
    try { T.normalizeBgGrad(o); T.normalizeBorderGrad(o); } catch { /* ignore */ }
    const out = {};
    Object.keys(d).forEach((k) => { if (!k.startsWith('__')) out[k] = o[k]; });
    return out;
  }
  const GEN_DEFAULTS = {
    wfmuWidgetPos: { corner: 'bottom-left', offsetX: 20, offsetY: 20, unit: 'px' },
    wfmuTradeFlipSettings: { threshold: 10, gridColumns: 4 },
    wfmuBundleSettings: { columns: 2, maxPerSeller: 50 },
    wfmuSettingsShade: { color: '#143658', step: 15 },
    wfmuScrollTrack: { mode: 'match', color: '#000000' },
    wfmuCrossplay: { bundle: true, tradeflip: true, toporder: true, panel: true },
    wfmuUpdaterSettings: { rateLimitMs: 340, ...S.UPDATER_BEHAVIOR_DEFAULTS },
    wfmuUpdaterStatusColors: { ...S.UPDATER_STATUS_COLOR_DEFAULTS },
  };
  // chart options: only the ones that differ from their style's own default (an empty colour = "follow the line colour" = default)
  function normChartOpts(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach((style) => {
      const defs = S.CHART_STYLE_OPTS[style] || [];
      const saved = raw[style] || {};
      const keep = {};
      defs.forEach((d) => {
        const v = saved[d.key];
        if (v === undefined || v === '' || canon(v) === canon(d.def)) return;
        keep[d.key] = v;
      });
      if (Object.keys(keep).length) out[style] = keep;
    });
    return out;
  }
  // the EFFECTIVE value of every general setting (defaults filled in) from raw stored values or a preset's `general` block
  function effectiveGeneral(raw) {
    raw = raw || {};
    const g = {};
    Object.keys(GEN_DEFAULTS).forEach((k) => {
      const d = GEN_DEFAULTS[k], r = raw[k] && typeof raw[k] === 'object' ? raw[k] : {};
      g[k] = {};
      Object.keys(d).forEach((f) => { g[k][f] = r[f] !== undefined && r[f] !== null ? r[f] : d[f]; });
    });
    if (g.wfmuScrollTrack.mode !== 'custom') g.wfmuScrollTrack.color = ''; // the colour only matters in Custom mode
    const num = (k, d) => (raw[k] !== undefined && raw[k] !== null && raw[k] !== '' && isFinite(Number(raw[k])) ? Number(raw[k]) : d);
    g.wfmuMiniFlipThreshold = num('wfmuMiniFlipThreshold', 2);
    g.wfmuGlowV2 = num('wfmuGlowV2', 40);
    g.wfmuDim = num('wfmuDim', 40);
    g.wfmuFlashColor = /^#[0-9a-f]{6}$/i.test(raw.wfmuFlashColor || '') ? raw.wfmuFlashColor : '#39ff14';
    g.wfmuChartStyle = typeof raw.wfmuChartStyle === 'string' && raw.wfmuChartStyle ? raw.wfmuChartStyle : 'trend_smooth';
    g.wfmuDataSyncSchedule = raw.wfmuDataSyncSettings && SYNC_SCHEDULES.includes(raw.wfmuDataSyncSettings.schedule) ? raw.wfmuDataSyncSettings.schedule : 'daily';
    g.wfmuChartOpts = normChartOpts(raw.wfmuChartOpts);
    g.toggles = {};
    const tg = raw.wfmuElementToggles && typeof raw.wfmuElementToggles === 'object' ? raw.wfmuElementToggles : {};
    Object.keys(tg).forEach((id) => { if (tg[id] === false) g.toggles[id] = false; }); // only "off" differs from the default
    return g;
  }
  let baseline = null, dirtyHold = 0, dirtyTimer = 0;
  async function loadBaseline() {
    const { wfmuActivePreset } = await S.storageGet(['wfmuActivePreset']);
    const p = wfmuActivePreset && wfmuActivePreset !== DEFAULT_PRESET ? (await getPresets()).find((x) => x.name === wfmuActivePreset) : null;
    if (!p) baseline = { theme: T.buildDefaultTheme(), general: effectiveGeneral({}) };
    // a preset saved before general settings were included only covers the appearance: its general part is not compared
    else baseline = { theme: buildAppliedTheme(clone(p.theme)), general: p.general ? effectiveGeneral(cleanGeneral(p.general)) : null };
  }
  function queueDirty() {
    clearTimeout(dirtyTimer);
    dirtyTimer = setTimeout(() => { refreshDirty().catch((e) => console.warn('[WFM Utility] settings comparison failed:', e)); }, 60);
  }
  // a preset operation (apply / save / reset everything) holds the comparison until it is done, then re-reads the baseline once
  async function releaseHold() { dirtyHold = Math.max(0, dirtyHold - 1); await loadBaseline(); queueDirty(); }
  const mark = (elm, on) => { if (elm) elm.classList.toggle('st-dirty', !!on); };
  // the sidebar mirrors the marks: a red * beside every entry that is, or contains, a changed setting
  const markNav = (id, on) => { document.querySelectorAll(`#st-side-nav [data-nav-target="${id}"]`).forEach((e) => e.classList.toggle('st-dirty', !!on)); };
  // a row with no text label (Solid / Gradient, Border hidden / shown ...) gets a small red * right before its reset icon
  function star(btn, on) {
    let s = btn.previousElementSibling;
    if (!s || !s.classList.contains('st-star')) { s = document.createElement('span'); s.className = 'st-star'; s.textContent = '*'; btn.before(s); }
    s.hidden = !on;
  }
  function markRows(card, keys) {
    card.querySelectorAll('.st-prop-reset[data-reset-keys]').forEach((btn) => {
      const on = btn.dataset.resetKeys.split(',').some((k) => keys.has(k));
      const row = btn.closest('.st-row, .st-mode-toggle');
      const label = row && row.querySelector(':scope > label');
      if (label) mark(label, on); else star(btn, on);
    });
  }
  // [reset button, General section, value of that setting in an effective-general object]
  const GEN_FIELDS = [
    ['[data-pos-reset="corner"]', 'st-widget-pos', (g) => g.wfmuWidgetPos.corner],
    ['[data-pos-reset="offsetX"]', 'st-widget-pos', (g) => g.wfmuWidgetPos.offsetX],
    ['[data-pos-reset="offsetY"]', 'st-widget-pos', (g) => g.wfmuWidgetPos.offsetY],
    ['[data-pos-reset="unit"]', 'st-widget-pos', (g) => g.wfmuWidgetPos.unit],
    ['[data-tf-reset="threshold"]', 'st-tradeflip', (g) => g.wfmuTradeFlipSettings.threshold],
    ['[data-tf-reset="mini"]', 'st-tradeflip', (g) => g.wfmuMiniFlipThreshold],
    ['[data-tf-reset="cols"]', 'st-tradeflip', (g) => g.wfmuTradeFlipSettings.gridColumns],
    ['[data-bf-reset="cols"]', 'st-bundlefinder', (g) => g.wfmuBundleSettings.columns],
    ['[data-bf-reset="max"]', 'st-bundlefinder', (g) => g.wfmuBundleSettings.maxPerSeller],
    ['#st-chart-style-reset', 'st-chart-style', (g) => g.wfmuChartStyle],
    ['#st-sync-schedule-reset', 'st-datasync', (g) => g.wfmuDataSyncSchedule],
    ['#st-shade-reset', 'st-shades', (g) => g.wfmuSettingsShade.color],
    ['#st-shade-step-reset', 'st-shades', (g) => g.wfmuSettingsShade.step],
    ['#st-glow-reset', 'st-misc', (g) => g.wfmuGlowV2],
    ['#st-dim-reset', 'st-misc', (g) => g.wfmuDim],
    ['#st-flash-reset', 'st-misc', (g) => g.wfmuFlashColor],
    ['#st-sbtrack-reset', 'st-misc', (g) => g.wfmuScrollTrack],
    ['[data-xp-reset="bundle"]', 'st-misc', (g) => g.wfmuCrossplay.bundle],
    ['[data-xp-reset="tradeflip"]', 'st-misc', (g) => g.wfmuCrossplay.tradeflip],
    ['[data-xp-reset="toporder"]', 'st-misc', (g) => g.wfmuCrossplay.toporder],
    ['[data-xp-reset="panel"]', 'st-misc', (g) => g.wfmuCrossplay.panel],
  ];
  async function refreshDirty() {
    if (dirtyHold || !baseline || !theme || !el('st-content')) return;
    const cur = effectiveGeneral(await collectGeneral());
    if (dirtyHold) return; // a preset operation started while the stored values were being read
    const base = baseline.general; // null: the active preset only covers the appearance
    // ---- appearance: which style fields of which element differ ----
    const nodeKeys = {};
    T.STYLEABLE_NODES.forEach((n) => {
      const a = normStyle(n.id, theme[n.id]), b = normStyle(n.id, baseline.theme[n.id]);
      const ks = Object.keys(a).filter((k) => canon(a[k]) !== canon(b[k]));
      if (ks.length) nodeKeys[n.id] = new Set(ks);
    });
    const colorsDirty = !!base && canon(cur.wfmuUpdaterStatusColors) !== canon(base.wfmuUpdaterStatusColors);
    const updKeyDirty = (k) => !!base && cur.wfmuUpdaterSettings[k] !== base.wfmuUpdaterSettings[k];
    const delayDirty = ['rateLimitMs', ...Object.keys(S.UPDATER_BEHAVIOR_DEFAULTS)].some(updKeyDirty); // any Updater behaviour option differs
    const ownDirty = new Set(); // elements whose own look, on/off switch or extra controls differ
    T.FLAT_NODES.forEach((n) => {
      const toggleDiff = !!base && (elementToggles[n.id] === false) !== (base.toggles[n.id] === false);
      if (nodeKeys[n.id] || toggleDiff || (n.hasUpdaterStatusColors && colorsDirty) || (n.hasUpdaterBehavior && delayDirty)) ownDirty.add(n.id);
    });
    const subtreeDirty = (id) => T.FLAT_NODES.some((n) => ownDirty.has(n.id) && (n.id === id || n.parents.includes(id)));
    T.FLAT_NODES.forEach((n) => {
      const host = document.getElementById(sectionId(n.id));
      if (!host) return;
      const cardOf = (card, label) => {
        mark(card.querySelector('.st-node-label'), ownDirty.has(n.id));
        markRows(card, nodeKeys[n.id] || new Set());
        if (n.hasUpdaterStatusColors || n.hasUpdaterBehavior) {
          card.querySelectorAll('.st-extra-block').forEach((blk) => {
            const isColors = !!blk.querySelector('.st-upd-color');
            mark(blk.querySelector('.st-extra-title'), isColors ? colorsDirty : delayDirty);
            blk.querySelectorAll('.st-upd-color').forEach((inp) => {
              const st = inp.dataset.state;
              mark(inp.closest('.st-row') && inp.closest('.st-row').querySelector('label'), !!base && canon(cur.wfmuUpdaterStatusColors[st]) !== canon(base.wfmuUpdaterStatusColors[st]));
            });
            const dl = blk.querySelector('.st-upd-delay');
            if (dl) mark(dl.closest('.st-row') && dl.closest('.st-row').querySelector('label'), updKeyDirty('rateLimitMs'));
            blk.querySelectorAll('[data-upd-key]').forEach((inp) => mark(inp.closest('.st-row') && inp.closest('.st-row').querySelector('label'), updKeyDirty(inp.dataset.updKey)));
          });
        }
      };
      if (host.classList.contains('st-group')) {
        mark(host.querySelector(':scope > .st-group-head .st-group-label'), subtreeDirty(n.id)); // a box is marked when anything inside it differs
        const own = document.getElementById(`${sectionId(n.id)}-style`);
        if (own) cardOf(own);
      } else cardOf(host);
    });
    // ---- General sections ----
    const marks = new Map();
    const add = (elm, on) => { if (elm) marks.set(elm, !!marks.get(elm) || !!on); };
    const secTitle = (id) => document.querySelector(`#${id} > h2`);
    let anyGeneral = false;
    GEN_FIELDS.forEach(([sel, secId, get]) => {
      const btn = document.querySelector(sel);
      if (!btn) return;
      const on = !!base && canon(get(cur)) !== canon(get(base));
      if (on) anyGeneral = true;
      add(secTitle(secId), on);
      const part = btn.closest('.st-misc-part');
      if (part) {
        add(part.querySelector('.st-sub-title'), on); // a Misc part is marked by its own small title ...
        const ctl = btn.closest('.st-field-controls');
        const chk = ctl && ctl.querySelector('.st-chk');
        if (chk) add(chk, on); // ... and the cross-platform ticks by their own text
      } else {
        const field = btn.closest('.st-field');
        add(field && field.querySelector('.st-field-label'), on);
      }
    });
    // chart style + the options of the chart styles
    const chartOn = !!base && (canon(cur.wfmuChartStyle) !== canon(base.wfmuChartStyle) || canon(cur.wfmuChartOpts) !== canon(base.wfmuChartOpts));
    if (chartOn) anyGeneral = true;
    add(secTitle('st-chart-style'), chartOn);
    document.querySelectorAll('#st-chart-opts [data-opt-reset]').forEach((btn) => {
      const k = btn.dataset.optReset;
      const on = !!base && canon((cur.wfmuChartOpts[chartStyle] || {})[k]) !== canon((base.wfmuChartOpts[chartStyle] || {})[k]);
      const field = btn.closest('.st-field');
      add(field && (field.querySelector('.st-field-label') || field.querySelector('.st-chk')), on);
    });
    marks.forEach((on, elm) => mark(elm, on));
    T.FLAT_NODES.forEach((n) => markNav(n.id, subtreeDirty(n.id)));
    ['st-presets', 'st-widget-pos', 'st-tradeflip', 'st-bundlefinder', 'st-shades', 'st-datasync', 'st-chart-style', 'st-misc'].forEach((id) => markNav(id, !!marks.get(secTitle(id))));
    markNav('general', anyGeneral);
    mark(document.querySelector('#st-general > .st-group-head .st-group-label'), anyGeneral);
    syncCustomBox(ownDirty.size > 0 || anyGeneral);
  }

  function wirePresets() {
    renderPresetSelect();
    el('st-preset-select').addEventListener('change', syncPresetButtons);
    el('st-preset-save').addEventListener('click', async () => {
      const name = el('st-preset-name').value.trim();
      if (!name) return;
      if (isReservedName(name)) { presetStatus(RESERVED_MSG); return; }
      const presets = await getPresets();
      if (presets.some((p) => sameName(p.name, name))) { presetStatus(`A preset named ${name} already exists - preset names must be unique. Choose another name.`); return; }
      const snapshot = { name, theme: stripFlags(theme), general: await collectGeneral() };
      dirtyHold++; // saving makes this setup the preset it is compared with: hold the comparison until that is done
      presets.push(snapshot);
      await setPresets(presets);
      await S.storageSet({ wfmuActivePreset: name });
      el('st-preset-name').value = '';
      customAutoFilled = false;
      await renderPresetSelect(name);
      presetStatus(`Saved ${name} (appearance and all general settings).`);
      await releaseHold();
    });
    // grey pencil: rename the selected preset in place (Enter or clicking away saves, Esc cancels)
    let renaming = false, wasRenaming = false;
    const editBtn = el('st-preset-edit');
    editBtn.addEventListener('mousedown', () => { wasRenaming = renaming; }); // the click that ends a rename must not start another one
    editBtn.addEventListener('click', () => {
      if (wasRenaming) { wasRenaming = false; return; }
      const sel = el('st-preset-select');
      const oldName = sel.value;
      if (oldName === DEFAULT_PRESET || renaming) return;
      renaming = true;
      const input = document.createElement('input');
      input.type = 'text'; input.className = 'st-preset-rename'; input.value = oldName; input.maxLength = 60; input.setAttribute('aria-label', 'Preset name');
      sel.replaceWith(input);
      input.focus(); input.select();
      let done = false;
      const finish = async (commit) => {
        if (done) return;
        done = true; renaming = false;
        input.replaceWith(sel);
        const next = input.value.trim();
        if (commit && next && next !== oldName) await renamePreset(oldName, next);
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
      input.addEventListener('blur', () => finish(true));
    });
    el('st-preset-apply').addEventListener('click', async () => {
      const name = el('st-preset-select').value;
      if (!name) return;
      clearAutoCustom(); dirtyHold++; // applying a preset is not a "custom" change; the comparison is held until the new baseline is loaded
      let incoming = null, general = null;
      if (name === DEFAULT_PRESET) general = {}; // the built-in Default: the shipped look and every general setting at its default
      else {
        const preset = (await getPresets()).find((p) => p.name === name);
        if (!preset) { await releaseHold(); return; }
        incoming = clone(preset.theme);
        general = cleanGeneral(preset.general);
      }
      theme = buildAppliedTheme(incoming);
      await S.setTheme(theme);
      await S.storageSet({ wfmuActivePreset: name });
      if (general) {
        // appearance AND general settings: the page reloads once so every control shows the new values
        await applyGeneral(general);
        try { sessionStorage.setItem('wfmuStPresetMsg', `Applied ${presetLabel(name)} (appearance and general settings).`); } catch { /* ignore */ }
        location.reload();
        return;
      }
      renderTree();
      presetStatus(`Applied ${name} (appearance only - this preset was saved before general settings were included).`);
      await releaseHold();
    });
    el('st-preset-delete').addEventListener('click', async () => {
      const name = el('st-preset-select').value;
      if (!name || name === DEFAULT_PRESET) return; // Default can never be deleted
      if (!confirm(`Delete preset "${name}"?`)) return;
      const presets = (await getPresets()).filter((p) => p.name !== name);
      await setPresets(presets);
      const { wfmuActivePreset } = await S.storageGet(['wfmuActivePreset']);
      if (wfmuActivePreset === name) await S.storageSet({ wfmuActivePreset: DEFAULT_PRESET });
      await renderPresetSelect();
    });
  }
  // ---- Presets: export / import as a JSON file ----
  function downloadJson(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  function wirePresetShare() {
    const status = (msg) => { el('st-preset-status').textContent = msg; };
    status('Export saves your current setup (appearance + every general setting) as a .json file named after the active preset. Import adds the presets from a file.');
    el('st-preset-export').addEventListener('click', async () => {
      // the exported preset is named after the box above if you typed a name there, otherwise after the preset that is active now
      const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const p2 = (n) => String(n).padStart(2, '0');
      const now = new Date();
      const { wfmuActivePreset } = await S.storageGet(['wfmuActivePreset']);
      const saved = await getPresets();
      const activeName = saved.some((p) => p.name === wfmuActivePreset) ? wfmuActivePreset : 'Default';
      const name = (el('st-preset-name').value || '').trim().slice(0, 60) || activeName;
      const presets = [{ name, theme: stripFlags(theme), general: await collectGeneral() }];
      // file name: [preset name] [dd-Mon-yyyy] [HH-mm].json (a colon is not allowed in file names, so the time uses a dash)
      const safeName = name.replace(/[\\/:*?<>|\u0000-\u001f]|"/g, '_').replace(/\s+/g, ' ').trim() || 'Preset';
      const fileName = `${safeName} ${p2(now.getDate())}-${MONTHS[now.getMonth()]}-${now.getFullYear()} ${p2(now.getHours())}-${p2(now.getMinutes())}.json`;
      downloadJson(fileName, { app: 'WFM Utility', type: 'presets', version: 2, exportedAt: now.toISOString(), presets });
      status(`Exported ${name} as ${fileName}`);
    });
    el('st-preset-import').addEventListener('click', () => el('st-preset-import-file').click());
    el('st-preset-import-file').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      let data;
      try { data = JSON.parse(await file.text()); } catch { status('That file is not valid JSON.'); return; }
      const list = Array.isArray(data) ? data : Array.isArray(data?.presets) ? data.presets : (data && data.theme ? [data] : null);
      const valid = (list || [])
        .filter((p) => p && typeof p.name === 'string' && p.name.trim() && p.theme && typeof p.theme === 'object' && !Array.isArray(p.theme))
        .map((p) => ({ name: (isReservedName(p.name) ? `${p.name.trim()} (imported)` : p.name.trim()).slice(0, 60), theme: stripFlags(p.theme), general: cleanGeneral(p.general) || undefined }));
      if (!valid.length) { status('No presets found in that file (each needs a "name" and a "theme").'); return; }
      const existing = await getPresets();
      const clashes = valid.filter((v) => existing.some((x) => sameName(x.name, v.name)));
      let overwrite = true;
      if (clashes.length) overwrite = confirm(`${clashes.length} imported preset(s) have the same name as one you already have (${clashes.map((c) => c.name).join(', ')}).\n\nOK = overwrite them.\nCancel = keep both (the imported ones get " (imported)" added to the name).`);
      const merged = existing.slice();
      for (const v of valid) {
        let name = v.name;
        const idx = merged.findIndex((x) => sameName(x.name, name));
        if (idx >= 0) {
          if (overwrite) { merged[idx] = { name, theme: v.theme, general: v.general }; continue; }
          let candidate = `${name} (imported)`, k = 2;
          while (merged.some((x) => sameName(x.name, candidate))) candidate = `${name} (imported ${k++})`;
          name = candidate;
        }
        merged.push({ name, theme: v.theme, general: v.general });
      }
      await setPresets(merged);
      renderPresetSelect();
      status(`Imported ${valid.length} preset${valid.length === 1 ? '' : 's'}.`);
    });
  }
  // Everything in the General box goes back to its default by pressing that item's own reset button (each one saves
  // itself and updates its own controls), so this stays in step with whatever those buttons do.
  function resetGeneralSettings() {
    ['st-chart-style-reset', 'st-shade-reset', 'st-shade-step-reset', 'st-glow-reset', 'st-dim-reset', 'st-flash-reset', 'st-sbtrack-reset', 'st-sync-schedule-reset']
      .forEach((id) => el(id)?.click());
    document.querySelectorAll('[data-pos-reset], [data-tf-reset], [data-bf-reset], [data-xp-reset]').forEach((b) => b.click());
  }
  function wireResetAll() {
    el('st-reset-all').addEventListener('click', async () => {
      if (!confirm('Reset EVERYTHING to default?\n\nThis covers every appearance setting AND every General setting (widget position, Trade Flip numbers, chart style and its options, Data Sync schedule, section shades, glow, dim, scrollbar box, highlight colour).\n\nYour saved and imported presets are kept; the current preset goes back to "Default". This cannot be undone.')) return;
      clearAutoCustom(); dirtyHold++; // back to Default is not a "custom" change; the comparison is held until it is done
      theme = T.buildDefaultTheme();
      await S.setTheme(theme);
      elementToggles = {};
      await S.setElementToggles(elementToggles);
      updaterStatusColors = { ...S.UPDATER_STATUS_COLOR_DEFAULTS };
      await S.setUpdaterStatusColors(updaterStatusColors);
      updaterSettings = { ...(await S.getUpdaterSettings()), rateLimitMs: 340, ...S.UPDATER_BEHAVIOR_DEFAULTS }; // the order scope picked in the widget is kept
      await S.setUpdaterSettings(updaterSettings);
      chartOptsAll = {};
      await S.setChartOpts(chartOptsAll);
      resetGeneralSettings();
      await S.storageSet({ wfmuActivePreset: DEFAULT_PRESET });
      await renderPresetSelect();
      renderTree();
      renderChartOpts();
      await releaseHold(); // writes still in flight from the reset buttons fire storage events of their own, which re-check once they land
    });
  }

  // Scroll over a SLIDER to change it by 5% per wheel notch (sliders valued in percent: 5 units; a slider can
  // set data-wheel-step to override). Scroll over a NUMBER BOX to change it by exactly 1 step (1 value).
  // Either way the page does not scroll while the pointer is over the control.
  function setupSliderWheel() {
    el('st-content').addEventListener('wheel', (e) => {
      const input = e.target;
      if (!(input instanceof HTMLInputElement)) return;
      const isRange = input.type === 'range', isNum = input.type === 'number';
      if (!isRange && !isNum) return;
      e.preventDefault();
      const min = input.min !== '' ? Number(input.min) : -Infinity;
      const max = input.max !== '' ? Number(input.max) : Infinity;
      const inc = isRange ? (Number(input.dataset.wheelStep) || (max <= 3 ? 0.05 : 5)) : (Number(input.dataset.wheelStep) || Number(input.step) || 1);
      const decimals = Math.max((String(inc).split('.')[1] || '').length, (String(Number(input.step) || 0).split('.')[1] || '').length);
      const dir = e.deltaY < 0 ? 1 : -1;
      let v = (Number(input.value) || 0) + dir * inc;
      v = Math.min(max, Math.max(min, v));
      input.value = v.toFixed(decimals);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (isNum) input.dispatchEvent(new Event('change', { bubbles: true }));
    }, { passive: false });
  }

  // ---- Section Shades: one start colour, every nested level darker by the same amount ----
  // (default is the palette #4d7fb2 > #3f6891 > #315171 > #233a51 > #152330 > #070c10: each
  // level subtracts about 18.18% of the start colour, so the steps are uniform)
  const SHADE_DEFAULT = { color: '#143658', step: 15 };
  let shade = { ...SHADE_DEFAULT };
  function shadeColors(hex, stepPct) {
    const [r, g, b] = T.hexToRgb(hex);
    const out = [];
    for (let k = 0; k < 8; k++) {
      const f = Math.max(0, 1 - (stepPct / 100) * k);
      out.push(`rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`);
    }
    return out;
  }
  function applyShades() {
    const cols = shadeColors(shade.color, shade.step);
    cols.forEach((c, i) => document.documentElement.style.setProperty(`--st-c${i}`, c));
    const prev = el('st-shade-preview');
    if (prev) prev.innerHTML = cols.slice(0, 6).map((c) => `<span style="width:34px;height:20px;border-radius:5px;background:${c};border:1px solid rgba(255,255,255,0.15)"></span>`).join('');
  }
  const fmtShade = (v) => String(Math.round(Number(v) * 100) / 100);
  function wireShades() {
    const colorIn = el('st-shade-color'), range = el('st-shade-step'), num = el('st-shade-step-val');
    colorIn.value = shade.color;
    range.value = shade.step;
    num.value = fmtShade(shade.step);
    const persist = () => S.storageSet({ wfmuSettingsShade: shade });
    colorIn.addEventListener('input', (e) => { shade.color = e.target.value; applyShades(); persist(); });
    range.addEventListener('input', (e) => { shade.step = Number(e.target.value); num.value = fmtShade(shade.step); applyShades(); persist(); });
    num.addEventListener('change', (e) => {
      const v = Number(e.target.value);
      shade.step = isFinite(v) && e.target.value !== '' ? Math.round(Math.min(100, Math.max(0, v)) * 100) / 100 : SHADE_DEFAULT.step;
      num.value = fmtShade(shade.step); range.value = shade.step; applyShades(); persist();
    });
    el('st-shade-reset').addEventListener('click', () => {
      shade.color = SHADE_DEFAULT.color;
      colorIn.value = shade.color;
      applyShades(); persist();
    });
    el('st-shade-step-reset').addEventListener('click', () => {
      shade.step = SHADE_DEFAULT.step;
      range.value = shade.step; num.value = fmtShade(shade.step);
      applyShades(); persist();
    });
    applyShades();
  }

  // ---- Misc: glow intensity (0..100) and dim (0..100), used by every clickable text/icon ----
  async function wireMisc() {
    const GLOW_DEFAULT = 40, DIM_DEFAULT = 40;
    const clampInt = (v, d) => { const n = Number(v); return Math.min(100, Math.max(0, Math.round(isFinite(n) && String(v) !== '' ? n : d))); };
    const range = el('st-glow'), num = el('st-glow-val');
    const set = (v, save) => {
      const g = clampInt(v, GLOW_DEFAULT);
      range.value = g; num.value = g;
      S.applyGlow(document.documentElement, g);
      if (save) S.setGlowIntensity(g);
    };
    set(await S.getGlowIntensity(), false);
    range.addEventListener('input', (e) => set(e.target.value, true));
    num.addEventListener('change', (e) => set(e.target.value, true));
    el('st-glow-reset').addEventListener('click', () => set(GLOW_DEFAULT, true));
    const dRange = el('st-dim'), dNum = el('st-dim-val');
    const setDim = (v, save) => {
      const d = clampInt(v, DIM_DEFAULT);
      dRange.value = d; dNum.value = d;
      S.applyDim(document.documentElement, d);
      if (save) S.setDim(d);
    };
    setDim(await S.getDim(), false);
    dRange.addEventListener('input', (e) => setDim(e.target.value, true));
    dNum.addEventListener('change', (e) => setDim(e.target.value, true));
    el('st-dim-reset').addEventListener('click', () => setDim(DIM_DEFAULT, true));

    // scrollbar box: black | match the page | transparent | custom colour
    let sb = await S.getScrollTrack();
    const modeSel = el('st-sbtrack-mode'), colorIn = el('st-sbtrack-color');
    const syncSb = () => { modeSel.value = sb.mode; colorIn.value = sb.color || '#000000'; colorIn.style.display = sb.mode === 'custom' ? '' : 'none'; };
    syncSb();
    modeSel.addEventListener('change', () => { sb = { ...sb, mode: modeSel.value }; syncSb(); S.setScrollTrack(sb); });
    colorIn.addEventListener('input', () => { sb = { ...sb, color: colorIn.value }; S.setScrollTrack(sb); });
    el('st-sbtrack-reset').addEventListener('click', () => { sb = { mode: 'match', color: '#000000' }; syncSb(); S.setScrollTrack(sb); });

    // cross-platform orders: one tick box per place (Bundle Finder, Trade Flip, top buyer / seller, Price History panel)
    let xp = await S.getCrossplay();
    const xpKeys = ['bundle', 'tradeflip', 'toporder', 'panel'];
    const syncXp = () => xpKeys.forEach((k) => { el(`st-xp-${k}`).checked = !!xp[k]; });
    syncXp();
    xpKeys.forEach((k) => el(`st-xp-${k}`).addEventListener('change', (e) => { xp = { ...xp, [k]: e.target.checked }; S.setCrossplay(xp); }));
    document.querySelectorAll('[data-xp-reset]').forEach((b) => b.addEventListener('click', () => { xp = { ...xp, [b.dataset.xpReset]: S.CROSSPLAY_DEFAULT[b.dataset.xpReset] }; syncXp(); S.setCrossplay(xp); }));

    // highlight colour: the border that flashes around a section after a sidebar click
    const flashIn = el('st-flash-color');
    const applyFlash = (c) => document.documentElement.style.setProperty('--st-flash', c);
    const { wfmuFlashColor } = await S.storageGet(['wfmuFlashColor']);
    flashIn.value = /^#[0-9a-f]{6}$/i.test(wfmuFlashColor || '') ? wfmuFlashColor : FLASH_DEFAULT;
    applyFlash(flashIn.value);
    flashIn.addEventListener('input', () => { applyFlash(flashIn.value); S.storageSet({ wfmuFlashColor: flashIn.value }); });
    el('st-flash-reset').addEventListener('click', () => { flashIn.value = FLASH_DEFAULT; applyFlash(FLASH_DEFAULT); S.storageSet({ wfmuFlashColor: FLASH_DEFAULT }); });
    el('st-flash-test').addEventListener('click', () => flashSection(el('st-misc')));
  }

  async function init() {
    S.initTips();
    theme = await S.getTheme();
    widgetPos = await S.getWidgetPosition();
    tfSettings = await S.getTradeFlipSettings();
    miniFlipThreshold = await S.getMiniFlipThreshold();
    chartStyle = await S.getChartStyle();
    chartOptsAll = await S.getChartOpts();
    elementToggles = await S.getElementToggles();
    updaterSettings = await S.getUpdaterSettings();
    updaterStatusColors = await S.getUpdaterStatusColors();
    dataSyncSettings = await S.getDataSyncSettings();
    bundleSettings = await S.getBundleSettings();
    const { wfmuSettingsShade } = await S.storageGet(['wfmuSettingsShade']);
    shade = { ...SHADE_DEFAULT, ...(wfmuSettingsShade || {}) };
    applyShades();
    document.querySelectorAll('[data-reset-icon]').forEach((b) => { b.innerHTML = RESET_ICON_SVG; });
    document.querySelector('#st-general .st-general-grid').appendChild(buildDataSyncSection());
    document.querySelector('#st-general .st-general-grid').appendChild(el('st-chart-style')); // Chart Appearance sits after Data Sync, just before Misc
    document.querySelector('#st-general .st-general-grid').appendChild(el('st-misc')); // Misc is always the LAST general section
    S.initSidebarCollapse({ sidebar: el('st-side-nav'), page: 'settings', breakpoint: 1016 }); // keep 1016 in step with settings.css
    decorateInfo();
    // the chart style options box is rebuilt whenever the style changes: give the new one its icon too (idempotent, so no loop)
    let infoFrame = 0;
    if (el('st-chart-style')) new MutationObserver(() => { cancelAnimationFrame(infoFrame); infoFrame = requestAnimationFrame(decorateInfo); }).observe(el('st-chart-style'), { childList: true, subtree: true });
    layoutMisc();
    let miscW = -1;
    // Misc re-flows its parts into more / fewer columns when the grid's width changes. That changes the grid's height, and doing it inside
    // the observer callback is what raised "ResizeObserver loop completed with undelivered notifications", so the layout runs on the next frame.
    let miscFrame = 0;
    new ResizeObserver((entries) => { const w = Math.round(entries[0].contentRect.width); if (w !== miscW) { miscW = w; cancelAnimationFrame(miscFrame); miscFrame = requestAnimationFrame(() => layoutMisc()); } }).observe(document.querySelector('#st-general .st-general-grid'));
    renderTree();
    wireSearch();
    wireWidgetPos();
    wireTradeFlip();
    wireBundleFinder();
    wireChartStyle();
    wirePresets();
    wirePresetShare();
    wireCustomMarker();
    try { const m = sessionStorage.getItem('wfmuStPresetMsg'); if (m) { sessionStorage.removeItem('wfmuStPresetMsg'); presetStatus(m); } } catch { /* ignore */ }
    wireResetAll();
    wireShades();
    wireMisc();
    setupSliderWheel();
    setupSpy();
    // keep the chart preview in step with theme edits made in the cards below
    let previewTimer = null;
    S.onStorageChanged((changes, area) => {
      if (area !== 'local' || !(changes.wfmuTheme || changes.wfmuElementToggles)) return;
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => renderChartPreview(), 150);
    });
  }
  init();
})();
