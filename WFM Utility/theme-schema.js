/* ============================================================
   WFM Utility — theme schema
   NESTED TREE (SETTINGS_TREE): every branch (group AND leaf) carries its
   own on/off toggle and its own independent reset. Every individual element
   (each stat box, each insight, each chart shape, each header icon) is its
   own fully independent leaf node with its own Properties bundle, nested
   under the group that organizes it.

   SIZING MODEL (v2, content is NEVER scaled and NEVER clipped): at 100% an
   element is left completely alone. Below 100% its own padding/gaps shrink
   in proportion and its width is floored at its content width (measured,
   never above its natural width) while its height stays `auto`; above 100%
   the width becomes natural × scale and the height becomes a `min-height`
   (a floor, not a fixed height, so late-loading content can still grow the
   box). Docking then places a smaller box inside the slot it used to
   occupy. No CSS zoom, no transform, no overflow:hidden — see flushJobs().
   ============================================================ */
(function (global) {
  'use strict';

  const FULL = { hasBg: true, hasGradient: true, hasText: true, hasBorder: true, hasSize: true };
  // Text-only parts (a label, a link, a number): the text colour is BLANK by default = the stylesheet's own colour is left alone,
  // so adding settings for them changes nothing until a colour is picked. `baseSize` = the element's own CSS font size, so the
  // Font size slider scales from it (100 % = untouched).
  const TXT = { hasText: true, textInherit: true };

  const SETTINGS_TREE = [
    {
      id: 'ph_panel', label: 'Price History panel',
      hasBg: true, hasGradient: true, hasBorder: true, hasSize: true, isContainer: true,
      children: [
        {
          id: 'ph_header_group', label: 'Price History · Header',
          children: [
            {
              id: 'ph_header', label: 'Header bar', ...FULL,
              children: [
                { id: 'ph_header_icon', label: 'Icon before title', ...FULL },
                { id: 'ph_header_title', label: 'Title text', ...FULL, fw: 'bold' },
                { id: 'ph_header_pricechange', label: 'Price change (7 days)', ...FULL },
                { id: 'ph_insight_vault', label: 'Vault insight', ...FULL,
                  extraColors: [{ key: 'resurgenceColor', label: 'Border + text colour while the item is in Prime Resurgence', def: '#75cae3', cssVar: '--wfmu-rsg' }] },
                { id: 'ph_insight_toporder', label: 'Top buyer / seller (click copies whisper)', ...FULL, hasIconAlign: true, borderFromExtra: true,
                  extraChecks: [{ key: 'whisperDetails', label: 'Whisper includes rank, size, quantity and stars (like the site\'s own whisper)', def: true }],
                  extraColors: [
                    { key: 'sellersTabColor', label: 'Border colour on the site\'s Sellers tab', def: '#72ffd0', cssVar: '--wfmu-to-sell' },
                    { key: 'buyersTabColor', label: 'Border colour on the site\'s Buyers tab', def: '#f25dbe', cssVar: '--wfmu-to-buy' },
                  ] },
                { id: 'ph_rank_toggle', label: 'Rank toggle', ...FULL },
                { id: 'ph_daytabs', label: 'Chart range toggle', ...FULL },
                { id: 'ph_header_baro', label: 'Baro Ki\'Teer icon (click opens the wiki)', ...FULL, textFromExtra: true,
                  extraColors: [
                    { key: 'baroIdleColor', label: 'Icon colour — Baro Ki\'Teer is away', def: '#f5efd6', cssVar: '--wfmu-baro-idle' },
                    { key: 'baroActiveColor', label: 'Icon colour — Baro Ki\'Teer is here', def: '#f0558f', cssVar: '--wfmu-baro-active' },
                    { key: 'baroStockColor', label: 'Icon colour — he is here AND sells this item', def: '#75cae3', cssVar: '--wfmu-baro-stock' },
                    { key: 'baroActiveLineColor', label: 'Hover line colour — currently active / item in stock', def: '#75cae3', cssVar: '--wfmu-baro-line-active' },
                    { key: 'baroExpiryLineColor', label: 'Hover line colour — leaves', def: '#ea6d6f', cssVar: '--wfmu-baro-line-expiry' },
                    { key: 'baroArrivalLineColor', label: 'Hover line colour — next arrival', def: '#49d37d', cssVar: '--wfmu-baro-line-arrival' },
                  ] },
                { id: 'ph_icon_star', label: 'Watchlist star icon', ...FULL },
                { id: 'ph_icon_bundle', label: 'Bundle Finder icon', ...FULL },
                { id: 'ph_icon_tradeflip', label: 'Trade Flip icon', ...FULL },
                { id: 'ph_icon_settings', label: 'Settings icon', ...FULL },
                { id: 'ph_icon_collapse', label: 'Collapse/expand icon', ...FULL },
              ],
            },
          ],
        },
        {
          id: 'ph_body_group', label: 'Price History · Body',
          children: [
            {
              id: 'ph_col_left', label: 'Left column', hasSize: true, isContainer: true,
              children: [
                { id: 'ph_stat_min', label: 'Stat box: Min', ...FULL },
                { id: 'ph_stat_avg', label: 'Stat box: Average', ...FULL },
                { id: 'ph_stat_median', label: 'Stat box: Median', ...FULL },
                { id: 'ph_stat_max', label: 'Stat box: Max', ...FULL },
                { id: 'ph_stat_volume', label: 'Stat box: Volume', ...FULL },
                {
                  id: 'ph_supply_demand', label: 'Stat box: Supply / Demand', ...FULL,
                  extraColors: [
                    { key: 'supplyColor', label: 'Supply color', def: '#f97316', cssVar: '--wfmu-supply' },
                    { key: 'demandColor', label: 'Demand color', def: '#3b6df0', cssVar: '--wfmu-demand' },
                  ],
                },
                { id: 'ph_stat_forecast', label: 'Stat box: Forecast 7D', ...FULL },
                { id: 'ph_stat_label', label: 'Stat labels (MIN, AVERAGE, MEDIAN … in every stat box)', ...TXT, baseSize: '9.5px' },
                { id: 'ph_stat_value', label: 'Stat numbers (the big value in every stat box)', ...TXT, baseSize: '1.05em', fw: 'bold' },
                { id: 'ph_mini_flip', label: 'Mini trade flip', ...FULL, hasIconAlign: true },
              ],
            },
            {
              id: 'ph_col_right', label: 'Right column', hasSize: true, isContainer: true,
              children: [
                { id: 'ph_insight_signal', label: 'Insight: buy/sell signal', ...FULL, hasIconAlign: true },
                { id: 'ph_insight_volatility', label: 'Insight: volatility', ...FULL, hasIconAlign: true },
                { id: 'ph_insight_besthour', label: 'Insight: best buy hour', ...FULL, hasIconAlign: true },
                { id: 'ph_insight_sellhour', label: 'Insight: best sell hour', ...FULL, hasIconAlign: true },
                { id: 'ph_insight_ducat', label: 'Insight: ducat ratio', ...FULL, hasIconAlign: true },
                { id: 'ph_insight_liquidity', label: 'Insight: liquidity', ...FULL, hasIconAlign: true },
                {
                  id: 'ph_chart_area', label: 'Chart', hasBg: true, hasGradient: true, hasText: true, hasBorder: true, hasSize: true, isContainer: true,
                  extraColors: [
                    { key: 'gridColor', label: 'Grid lines color', def: '#ffffff', cssVar: '--wfmu-grid' },
                    { key: 'axisColor', label: 'Axis lines color', def: '#ffffff', cssVar: '--wfmu-axis' },
                    { key: 'crosshairColor', label: 'Hover crosshair color', def: '#ffffff', cssVar: '--wfmu-crosshair' },
                  ],
                  children: [
                    { id: 'ph_chart_line', label: 'Chart: average line', hasText: true, colorOnly: true },
                    { id: 'ph_chart_band', label: 'Chart: min/max band', hasBg: true },
                    { id: 'ph_chart_volume', label: 'Chart: volume bars', hasBg: true },
                    { id: 'ph_chart_forecast', label: 'Chart: forecast line', hasText: true, colorOnly: true },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 'ph_footer_group', label: 'Price History · Footer',
          children: [
            { id: 'ph_arb_section', label: 'Arbitrage: section', ...FULL },
            { id: 'ph_arb_row', label: 'Arbitrage: item row', ...FULL, fw: 'bold' },
            { id: 'ph_arb_rec', label: 'Arbitrage: recommendation', ...FULL, fw: 'semibold' },
          ],
        },
      ],
    },
    {
      id: 'wl_widget_group', label: 'Watchlist Widget',
      children: [
        { id: 'wl_collapsed_star', label: 'Collapsed', hasBg: true, hasText: true, noFontWeight: true, hasBorder: true, noBorderGradient: true, hasSize: true, isContainer: true },
        {
          id: 'wl_expanded_group', label: 'Expanded',
          children: [
            { id: 'wl_header', label: 'Header', ...FULL, fw: 'bold' },
            { id: 'wl_title', label: 'Header title (Watchlist / WFM Updater, click switches mode)', ...TXT, fw: 'bold' },
            { id: 'wl_header_icons', label: 'Header icons (Bundle Finder, Trade Flip, Settings, collapse; both modes)', ...TXT, noFontWeight: true, baseSize: '13.5px' },
            { id: 'wl_body', label: 'Body', ...FULL },
            { id: 'wl_item_row', label: 'Watchlist item row', ...FULL },
            { id: 'wl_item_name', label: 'Item name link', ...TXT, fw: 'semibold' },
            { id: 'wl_item_alert', label: 'Price-alert boxes (Below / Above)', hasBg: true, hasText: true, textInherit: true, hasBorder: true, noBorderGradient: true },
            { id: 'wl_item_remove', label: 'Remove (✕) button', ...TXT, baseSize: '0.88em' },
          ],
        },
      ],
    },
    {
      id: 'upd_widget_group', label: 'Updater Widget',
      children: [
        { id: 'upd_collapsed', label: 'Collapsed', hasBg: true, hasText: true, noFontWeight: true, hasBorder: true, noBorderGradient: true, hasSize: true, isContainer: true, hasUpdaterStatusColors: true },
        {
          id: 'upd_expanded_group', label: 'Expanded',
          children: [
            { id: 'upd_header', label: 'Header', ...FULL, fw: 'bold' },
            {
              id: 'upd_body', label: 'Body', ...FULL, hasUpdaterBehavior: true,
              children: [
                { id: 'upd_status', label: 'Status text (Idle / progress / schedule)', ...FULL },
                { id: 'upd_status_l1', label: 'Status text: first line', ...TXT, baseSize: '1.12em', fw: 'semibold' },
                { id: 'upd_status_l2', label: 'Status text: second line', ...TXT, baseSize: '0.96em' },
                { id: 'upd_progress', label: 'Progress bar (track)', hasBg: true, hasGradient: true, hasBorder: true, hasSize: true },
                { id: 'upd_progress_fill', label: 'Progress bar (fill)', hasBg: true, hasGradient: true },
                { id: 'upd_scope_select', label: 'Order dropdown (Sell + Buy)', ...FULL },
                { id: 'upd_run_btn', label: 'Update button', ...FULL, fw: 'bold' },
                { id: 'upd_only_visible', label: 'Only visible toggle (next to the order dropdown)', ...FULL, noBorderGradient: true,
                  extraColors: [
                    { key: 'ovOffTextColor', label: 'Colour \u2014 text while the toggle is OFF', def: '#9aa4b2', cssVar: '--wfmu-ov-off-text' },
                    { key: 'ovOffBorderColor', label: 'Colour \u2014 border while the toggle is OFF', def: '#353535', cssVar: '--wfmu-ov-off-border' },
                  ] },
                { id: 'upd_schedule_row', label: 'Auto-update row', ...FULL },
                { id: 'upd_schedule_input', label: 'Auto-update number box', hasBg: true, hasText: true, textInherit: true, hasBorder: true, noBorderGradient: true },
                { id: 'upd_schedule_unit', label: 'Auto-update unit dropdown (secs / mins / hours)', hasBg: true, hasText: true, textInherit: true, hasBorder: true, noBorderGradient: true },
                { id: 'upd_sched_note', label: 'Minimum-time note', ...FULL },
                { id: 'upd_last', label: 'Last run line', hasBg: true, hasGradient: true, hasText: true, hasBorder: true, noBorderGradient: true, hasSize: true },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'bf_group', label: 'Bundle Finder',
      children: [
        {
          id: 'bf_sidebar_group', label: 'Sidebar',
          children: [
            { id: 'bf_sidebar', label: 'Sidebar panel', hasBg: true, hasGradient: true, hasBorder: true, hasSize: true, isContainer: true },
            { id: 'bf_sidebar_head', label: 'Watchlist title + count', ...FULL, fw: 'bold' },
            { id: 'bf_sidebar_row', label: 'Watchlist item row', ...FULL },
            { id: 'bf_select_links', label: 'Select all / Select none links', ...TXT },
            { id: 'bf_wl_name', label: 'Watchlist item name link', ...TXT, fw: 'semibold' },
            { id: 'bf_wl_price', label: 'Watchlist item last price', ...TXT },
            { id: 'bf_search_input', label: 'Add-item search box', ...FULL },
            { id: 'bf_filters', label: 'Dropdowns + status ticks (order type, platform, threshold)', ...FULL },
            { id: 'bf_filter_label', label: 'Filter labels ("Exact", "Threshold")', ...TXT },
          ],
        },
        {
          id: 'bf_buttons_group', label: 'Buttons',
          children: [
            { id: 'bf_search_btn', label: 'Search button', ...FULL },
            { id: 'bf_reset_deals_btn', label: 'Reset deals', ...FULL },
            { id: 'bf_refresh_btn', label: 'Refresh button', ...FULL },
            { id: 'bf_reset_list_btn', label: 'Reset list button', ...FULL },
          ],
        },
        {
          id: 'bf_page_group', label: 'Results area',
          children: [
            { id: 'bf_title', label: 'Page title', ...FULL, fw: 'bold' },
            { id: 'bf_summary', label: 'Summary line', ...FULL },
            { id: 'bf_status', label: 'Status line (fetching…)', ...FULL },
          ],
        },
        {
          id: 'bf_dealcards_group', label: 'Deal Cards',
          children: [
            { id: 'bf_deal_card', label: 'Deal card (the whole card)', hasBg: true, hasGradient: true, hasBorder: true, hasSize: true, isContainer: true },
            { id: 'bf_deal_header', label: 'Deal card: header', ...FULL },
            { id: 'bf_deal_badge_ingame', label: 'Badge: in-game', ...FULL, fw: 'bold' },
            { id: 'bf_deal_badge_online', label: 'Badge: online', ...FULL, fw: 'bold' },
            { id: 'bf_deal_badge_offline', label: 'Badge: offline', ...FULL, fw: 'bold' },
            { id: 'bf_deal_meta', label: 'Deal card: item count + total', ...FULL },
            { id: 'bf_deal_user', label: 'Deal card: seller name (opens the profile)', ...TXT, fw: 'bold' },
            { id: 'bf_deal_rep', label: 'Deal card: seller reputation', ...TXT },
            { id: 'bf_deal_seen', label: 'Deal card: last seen', ...TXT },
            { id: 'bf_platform_logo', label: 'Cross-platform logo (before the player\'s name)', hasText: true, noFontWeight: true },
            {
              id: 'bf_platform_badge', label: 'Platform tag of a cross-platform player (PlayStation, Xbox …)',
              hasBg: true, bgFromExtra: true, hasText: true, hasBorder: true, hasSize: true, fw: 'semibold',
              extraColors: [
                { key: 'platformPs4Color', label: 'Platform colour — PlayStation', def: '#006FCD', cssVar: '--wfmu-pf-ps4' },
                { key: 'platformPcColor', label: 'Platform colour — PC', def: '#0078D4', cssVar: '--wfmu-pf-pc' },
                { key: 'platformXboxColor', label: 'Platform colour — Xbox', def: '#107C10', cssVar: '--wfmu-pf-xbox' },
                { key: 'platformSwitchColor', label: 'Platform colour — Switch', def: '#E4000F', cssVar: '--wfmu-pf-switch' },
                { key: 'platformMobileColor', label: 'Platform colour — Mobile', def: '#a277eb', cssVar: '--wfmu-pf-mobile' },
              ],
            },
            { id: 'bf_copy_btn', label: 'Copy whisper button', ...FULL, extraChecks: [{ key: 'whisperDetails', label: 'Whisper includes rank, size, quantity and stars for every item (like the site\'s own whisper)', def: true }, { key: 'shortWhisper', label: 'Short whisper: WTB / WTS, R0, one-letter sizes (fewer characters)', def: true }],
              extraColors: [
                { key: 'countOkColor', label: 'Hover character count — under the limit', def: '#4ade80', cssVar: '--wfmu-wcount-ok' },
                { key: 'countOverColor', label: 'Hover character count — over the limit', def: '#ff6b6b', cssVar: '--wfmu-wcount-over' },
              ] },
            { id: 'bf_warn_dialog', label: 'Too-long whisper warning (the window that offers the split)', hasBg: true, hasGradient: true, hasText: true, hasBorder: true, baseSize: '13px' },
            { id: 'bf_deal_sep', label: 'Deal card: line under the header', hasBg: true, hasBorder: true, hasSize: true },
            { id: 'bf_deal_row', label: 'Deal card: item row', ...FULL },
            {
              id: 'bf_rank_chip', label: 'Rank box before the item (R0, R1 … max)', hasText: true, hasBorder: true, hasSize: true, noDock: true,
              extraChecks: [{ key: 'keepIndent', label: 'Keep the empty rank space on cards where no item has a rank', def: true }],
              extraColors: [
                { key: 'rankR0Color', label: 'Box colour — rank 0', def: '#8f949d', cssVar: '--wfmu-rk-r0' },
                { key: 'rankRedColor', label: 'Box colour — low ranks (red)', def: '#ef4444', cssVar: '--wfmu-rk-red' },
                { key: 'rankOrangeColor', label: 'Box colour — lower-middle ranks (orange)', def: '#f59e0b', cssVar: '--wfmu-rk-orange' },
                { key: 'rankYellowColor', label: 'Box colour — upper-middle ranks (yellow)', def: '#f4d90f', cssVar: '--wfmu-rk-yellow' },
                { key: 'rankBlueColor', label: 'Box colour — high ranks (blue)', def: '#3b8eea', cssVar: '--wfmu-rk-blue' },
                { key: 'rankMaxColor', label: 'Box colour — max rank (green)', def: '#2fd64a', cssVar: '--wfmu-rk-max' },
              ],
            },
            { id: 'bf_item_name', label: 'Item name', ...FULL },
            { id: 'bf_item_extras', label: 'Details after the item name (size, quantity, stars …)', ...FULL },
            { id: 'bf_item_price', label: 'Item price', ...FULL, fw: 'semibold' },
          ],
        },
      ],
    },
    {
      id: 'tf_group', label: 'Trade Flip',
      children: [
        {
          id: 'tf_sidebar_group', label: 'Sidebar',
          children: [
            { id: 'tf_sidebar', label: 'Sidebar panel', hasBg: true, hasGradient: true, hasBorder: true, hasSize: true, isContainer: true },
            { id: 'tf_side_input', label: 'Number box + dropdowns', ...FULL },
            {
              id: 'tf_scan_btn', label: 'Scan / Stop button', ...FULL,
              extraColors: [{ key: 'stopColor', label: 'Colour while the button shows Stop (text + border)', def: '#ff8a8a', cssVar: '--wfmu-stop' }],
            },
            { id: 'tf_side_links', label: 'New list / list builder buttons', ...FULL },
            { id: 'tf_side_label', label: 'Sidebar labels (Min. gap, Sort, Fetch users)', ...TXT, baseSize: '11.5px' },
            { id: 'tf_estimate', label: 'Scan time estimate', ...TXT },
          ],
        },
        {
          id: 'tf_lists_group', label: 'Item lists',
          children: [
            { id: 'tf_title', label: 'Page title', ...FULL, fw: 'bold' },
            { id: 'tf_desc', label: 'Page description', ...TXT, baseSize: '13px' },
            { id: 'tf_lists_title', label: '"Item Lists" heading', ...TXT, fw: 'bold' },
            { id: 'tf_list_card', label: 'List card', ...FULL },
            { id: 'tf_list_name', label: 'List name (click ticks, double-click renames)', ...TXT, baseSize: '13.5px', fw: 'semibold' },
            { id: 'tf_list_count', label: 'List item count', ...TXT, baseSize: '11.5px' },
            { id: 'tf_list_buttons', label: 'List header buttons (move up / down, expand arrow)', ...TXT },
            { id: 'tf_list_chip', label: 'Item chip in a list', ...FULL },
            { id: 'tf_list_input', label: 'Add-item box', ...FULL },
            { id: 'tf_builder', label: 'List builder (mastery rank / ducats) drawer', ...FULL },
          ],
        },
        {
          id: 'tf_grid_group', label: 'Grid',
          children: [
            { id: 'tf_grid_card', label: 'Grid: item card', hasBg: true, hasGradient: true, hasBorder: true, hasSize: true, isContainer: true },
            { id: 'tf_grid_header', label: 'Grid: card header', ...FULL },
            { id: 'tf_grid_name', label: 'Grid: item name link', ...TXT, baseSize: '13px', fw: 'bold' },
            { id: 'tf_grid_figures', label: 'Grid: Avg / Med / Vol figures', ...TXT, baseSize: '11px' },
            { id: 'tf_grid_seller_row', label: 'Grid: seller row', ...FULL },
            { id: 'tf_grid_whisper_btn', label: 'Grid: copy-whisper button', ...TXT, hasBorder: true, noBorderGradient: true, baseSize: '11px' },
            { id: 'tf_grid_footer', label: 'Grid: supply/demand footer', ...FULL },
          ],
        },
        { id: 'tf_save_highlight', label: 'Savings highlight', ...FULL, fw: 'semibold' },
        { id: 'tf_status', label: 'Status line (scanning…)', ...FULL },
      ],
    },
    {
      id: 'nav_group', label: 'Navigation',
      children: [
        { id: 'nav_bar', label: 'Nav bar background', ...FULL },
        { id: 'nav_icon', label: 'Nav icon buttons', ...FULL },
      ],
    },
    {
      id: 'tip_group', label: 'Hover cards',
      children: [
        { id: 'tip_card', label: 'Hover card (every tooltip, incl. the chart hover)', hasBg: true, hasGradient: true, hasText: true, hasBorder: true, baseSize: '12.5px' },
        { id: 'tip_title', label: 'Hover card title line', hasText: true, baseSize: '13px', fw: 'bold' },
      ],
    },
    {
      id: 'log_group', label: 'Updater Log page', // nested into the Updater Widget box by nestLogGroup() below the tree
      children: [
        { id: 'log_title', label: 'Page title', ...TXT, baseSize: '18px', fw: 'bold' },
        { id: 'log_run_header', label: 'Run header (line + title above each run)', hasText: true, textInherit: true, hasBorder: true, noBorderGradient: true },
        { id: 'log_run_flag', label: 'Run header note: "Only visible: active / inactive"', ...TXT, baseSize: '11.5px',
          extraColors: [
            { key: 'logFlagOnColor', label: 'Colour \u2014 Only visible was active in that run', def: '#7ec8e3', cssVar: '--wfmu-log-flag-on' },
            { key: 'logFlagOffColor', label: 'Colour \u2014 Only visible was inactive in that run', def: '#9aa4b2', cssVar: '--wfmu-log-flag-off' },
          ] },
        {
          id: 'log_entry', label: 'Log entry (time + message)', hasBg: true, hasText: true, textInherit: true, hasBorder: true, noBorderGradient: true,
          extraColors: [
            { key: 'logOkColor', label: 'Message colour — order updated', def: '#4ade80', cssVar: '--wfmu-log-ok' },
            { key: 'logFailColor', label: 'Message colour — order failed', def: '#ff6b6b', cssVar: '--wfmu-log-fail' },
            { key: 'logSkipColor', label: 'Message colour — order skipped', def: '#f4c542', cssVar: '--wfmu-log-skip' },
            { key: 'logInfoColor', label: 'Message colour \u2014 note (lines that start with \u2139)', def: '#9aa4b2', cssVar: '--wfmu-log-info' },
          ],
        },
      ],
    },
  ];

  // The Updater Log page belongs next to the widget's Collapsed and Expanded settings: it is moved into the Updater Widget box here.
  (function nestLogGroup(tree) {
    const i = tree.findIndex((n) => n.id === 'log_group');
    const widget = tree.find((n) => n.id === 'upd_widget_group');
    if (i >= 0 && widget && widget.children) widget.children.push(tree.splice(i, 1)[0]);
  })(SETTINGS_TREE);

  // Icons: instead of always carrying a border box they get a "Show border" switch (default OFF). With the border off
  // it is removed altogether (border:none and no padding), so the icon itself fills its box with no leftover space.
  const ICON_IDS = ['ph_header_icon', 'ph_icon_star', 'ph_icon_bundle', 'ph_icon_tradeflip', 'ph_icon_settings', 'ph_icon_collapse', 'ph_header_baro', 'nav_icon'];
  (function markIcons(tree) { tree.forEach((n) => { if (ICON_IDS.includes(n.id)) n.isIcon = true; if (n.children) markIcons(n.children); }); })(SETTINGS_TREE);

  function flattenTree(tree, parents = []) {
    let out = [];
    for (const node of tree) {
      const { children, ...rest } = node;
      out.push({ ...rest, parents });
      if (children) out = out.concat(flattenTree(children, [...parents, node.id]));
    }
    return out;
  }
  const FLAT_NODES = flattenTree(SETTINGS_TREE);
  const STYLEABLE_NODES = FLAT_NODES.filter((n) => n.hasBg || n.hasText || n.hasBorder || n.hasSize);

  function defaultElementStyle(schemaEntry) {
    const s = { bgMode: 'solid', bgColor: '#0f0f0f', bgOpacity: 1, gradColors: ['#0f0f0f', '#1a1a1a', '#000000', '#1a1a1a'], gradModes: ['edge', 'edge', 'edge', 'edge'], gradPriority: 'edge', textColor: '#e6e8eb', textOpacity: 1, borderColor: 'rgba(255,255,255,0.1)', borderMode: 'solid', showBorder: false, borderGradColors: ['#5ec8d0', '#e8538a', '#5ec8d0', '#e8538a'], borderGradModes: ['edge', 'edge', 'edge', 'edge'], borderGradPriority: 'edge', widthScale: 1, heightScale: 1, fontScale: 1, dockH: 'left', dockV: 'top', textAlign: 'default', iconAlign: 'default' };
    if (schemaEntry && schemaEntry.extraColors) schemaEntry.extraColors.forEach((c) => { s[c.key] = c.def; });
    if (schemaEntry && schemaEntry.extraChecks) schemaEntry.extraChecks.forEach((c) => { s[c.key] = c.def; }); // tick boxes shown in the element's card (key -> default)
    s.fontWeight = (schemaEntry && schemaEntry.fw) || 'regular';
    if (schemaEntry && schemaEntry.textInherit) s.textColor = ''; // blank = the stylesheet's own text colour is left alone
    return s;
  }

  // FACTORY LOOK = the shipped "Default" preset. It is Yash's own tuned setup (exported 2026-10-18), stored as only the fields that
  // differ from the generic element style; buildDefaultTheme() lays it over the code defaults below. Every "reset to default"
  // (per property, per card, per section, reset everything) and the built-in Default preset therefore all return to this look.
  const FACTORY_THEME = {
    ph_panel: { bgColor: '#000000', borderColor: '#153f4c', dockH: 'center', dockV: 'center', heightScale: 0.75, widthScale: 0.98 },
    ph_header: { fontScale: 0.9, heightScale: 0.45, textColor: '#5ec8d0' },
    ph_header_icon: { dockV: 'center', fontScale: 0.9 },
    ph_header_title: { dockV: 'center', fontScale: 0.9, textColor: '#5ec8d0' },
    ph_header_pricechange: { dockV: 'center', fontScale: 0.9, textAlign: 'center' },
    ph_insight_vault: { borderColor: '#f0558f', dockV: 'center', fontScale: 0.85, heightScale: 0.9, textColor: '#f0558f' },
    ph_insight_toporder: { borderColor: '#5b9bff', borderGradColors: ['#197d5a', '#e8538a', '#197d5a', '#e8538a'], borderGradModes: ['corner', 'corner', 'corner', 'corner'] },
    ph_rank_toggle: { borderColor: '#5ec8d0', dockV: 'center', fontScale: 0.85, heightScale: 0.9, textColor: '#5ec8d0' },
    ph_daytabs: { dockV: 'center', fontScale: 0.85, heightScale: 0.9 },
    ph_header_baro: { baroActiveColor: '#f0558f', baroActiveLineColor: '#75cae3', baroArrivalLineColor: '#49d37d', baroExpiryLineColor: '#ea6d6f', baroIdleColor: '#ffffff', baroStockColor: '#75cae3', fontScale: 0.9 },
    ph_icon_star: { dockV: 'center', fontScale: 0.9 },
    ph_icon_bundle: { dockV: 'center', fontScale: 0.9 },
    ph_icon_tradeflip: { dockV: 'center', fontScale: 0.9 },
    ph_icon_settings: { dockV: 'center', fontScale: 0.9 },
    ph_icon_collapse: { dockV: 'center' },
    ph_col_left: { heightScale: 0.8, widthScale: 1.1 },
    ph_stat_min: { fontScale: 0.85, heightScale: 0.9 },
    ph_stat_avg: { fontScale: 0.85, heightScale: 0.9, textColor: '#e8538a' },
    ph_stat_median: { fontScale: 0.85, heightScale: 0.9 },
    ph_stat_max: { fontScale: 0.85, heightScale: 0.9 },
    ph_stat_volume: { fontScale: 0.85, heightScale: 0.9 },
    ph_supply_demand: { demandColor: '#3b6df0', supplyColor: '#f97316' },
    ph_stat_forecast: { fontScale: 0.85, heightScale: 0.9 },
    ph_mini_flip: { borderColor: '#735d89', fontScale: 0.85, heightScale: 0.75 },
    ph_col_right: { heightScale: 0.8 },
    ph_insight_signal: { bgOpacity: 0.7, borderColor: '#4ade80', fontScale: 0.75, heightScale: 0.65 },
    ph_insight_volatility: { bgOpacity: 0.7, borderColor: '#9aa4b2', fontScale: 0.75, heightScale: 0.65 },
    ph_insight_besthour: { bgOpacity: 0.7, borderColor: '#f4c542', fontScale: 0.75, heightScale: 0.65 },
    ph_insight_sellhour: { bgOpacity: 0.7, borderColor: '#ff6b9d', fontScale: 0.75, heightScale: 0.65, textColor: '#ff6b9d' },
    ph_insight_ducat: { bgOpacity: 0.7, borderColor: '#ff6b6b', fontScale: 0.75, heightScale: 0.65 },
    ph_insight_liquidity: { bgOpacity: 0.7, borderColor: '#5b9bff', fontScale: 0.75, heightScale: 0.65 },
    ph_chart_area: { axisColor: '#ffffff', bgOpacity: 0, borderColor: 'rgba(255,255,255,0)', crosshairColor: '#ffffff', gridColor: '#ffffff', heightScale: 0.65, textColor: '#aab3c2' },
    ph_chart_line: { textColor: '#e8538a' },
    ph_chart_band: { bgColor: '#5ec8d0', bgOpacity: 0.15 },
    ph_chart_volume: { bgColor: '#5ec8d0', bgOpacity: 0.35 },
    ph_chart_forecast: { textColor: '#5ec8d0' },
    ph_arb_section: { fontScale: 0.7, heightScale: 0.4 },
    ph_arb_row: { fontScale: 0.9, heightScale: 0.55 },
    ph_arb_rec: { fontScale: 0.9, heightScale: 0.55, textColor: '#4ade80' },
    wl_collapsed_star: { borderColor: 'rgba(255,255,255,0.15)', textColor: '#f4c542' },
    wl_header: { widthScale: 0.95 },
    wl_body: { widthScale: 0.95 },
    wl_item_row: { bgColor: '#ffffff', bgOpacity: 0, borderColor: 'rgba(255,255,255,0.06)' },
    upd_collapsed: { borderColor: 'rgba(255,255,255,0.15)' },
    upd_header: { bgOpacity: 0.75, fontScale: 0.85, heightScale: 0.8, widthScale: 0.9 },
    upd_body: { bgOpacity: 0.75, heightScale: 0.8, widthScale: 0.9 },
    upd_status: { bgColor: '#ffffff', bgOpacity: 0, fontScale: 0.8, heightScale: 0.8 },
    upd_progress: { bgColor: '#ffffff', bgOpacity: 0.08, borderColor: 'rgba(255,255,255,0)', heightScale: 0.4 },
    upd_progress_fill: { bgColor: '#7ec8e3' },
    upd_scope_select: { borderColor: 'rgba(255,255,255,0.16)', fontScale: 0.9, heightScale: 0.85 },
    upd_run_btn: { bgColor: '#7ec8e3', borderColor: '#7ec8e3', fontScale: 0.9, heightScale: 0.85, textColor: '#0b1520' },
    upd_schedule_row: { bgColor: '#ffffff', bgOpacity: 0, fontScale: 1, textAlign: 'center' },
    upd_only_visible: { borderColor: '#5ec8d0', fontScale: 0.9, heightScale: 0.55, textColor: '#5ec8d0' },
    upd_sched_note: { bgColor: '#ffffff', bgOpacity: 0, fontScale: 0.62, textAlign: 'center' },
    upd_last: { bgColor: '#ffffff', bgOpacity: 0, borderColor: 'rgba(255,255,255,0.28)', fontScale: 0.83, textAlign: 'center' },
    bf_sidebar: { bgColor: '#12151c', borderColor: 'rgba(255,255,255,0.08)' },
    bf_sidebar_head: { bgColor: '#ffffff', bgOpacity: 0 },
    bf_sidebar_row: { bgColor: '#ffffff', bgOpacity: 0, borderColor: 'rgba(255,255,255,0.06)' },
    bf_search_input: { bgColor: '#171b23', borderColor: '#2a303c' },
    bf_filters: { bgColor: '#171b23', borderColor: '#2a303c' },
    bf_search_btn: { bgColor: 'rgba(94,200,208,0.15)', borderColor: '#5ec8d0', textColor: '#5ec8d0' },
    bf_refresh_btn: { bgColor: 'rgba(94,200,208,0.15)', borderColor: '#5ec8d0', textColor: '#5ec8d0' },
    bf_reset_list_btn: { borderColor: '#ff8a8a', textColor: '#ff8a8a' },
    bf_title: { bgColor: '#ffffff', bgOpacity: 0 },
    bf_summary: { bgColor: '#ffffff', bgOpacity: 0, textOpacity: 0.75 },
    bf_status: { bgColor: '#ffffff', bgOpacity: 0, textOpacity: 0.7 },
    bf_deal_card: { bgColor: '#ffffff', bgOpacity: 0, borderColor: 'rgba(255,255,255,0.08)' },
    bf_deal_badge_ingame: { bgColor: '#7dd3fc', bgOpacity: 0.18, textColor: '#7dd3fc' },
    bf_deal_badge_online: { bgColor: '#4ade80', bgOpacity: 0.18, textColor: '#4ade80' },
    bf_deal_badge_offline: { bgColor: '#9aa4b2', bgOpacity: 0.18, textColor: '#9aa4b2' },
    bf_deal_meta: { bgColor: '#ffffff', bgOpacity: 0, textOpacity: 0.7 },
    bf_platform_logo: { textColor: '#6bffff', fontScale: 0.8 },
    bf_platform_badge: { bgOpacity: 0.45, borderColor: 'rgba(255,255,255,0.12)', widthScale: 0.8, heightScale: 0.4, fontScale: 0.85, platformPs4Color: '#006FCD', platformPcColor: '#0078D4', platformXboxColor: '#107C10', platformSwitchColor: '#E4000F', platformMobileColor: '#a277eb' },
    bf_copy_btn: { bgColor: 'rgba(94,200,208,0.15)', borderColor: '#5ec8d0', textColor: '#5ec8d0' },
    bf_deal_sep: { bgColor: '#a3a3a3' },
    bf_deal_row: { borderColor: 'rgba(255,255,255,0.28)' },
    bf_rank_chip: { borderColor: 'rgba(255,255,255,0.35)', keepIndent: true, rankBlueColor: '#3b8eea', rankMaxColor: '#2fd64a', rankOrangeColor: '#f59e0b', rankR0Color: '#8f949d', rankRedColor: '#ef4444', rankYellowColor: '#f4d90f', textColor: '#ffffff', widthScale: 0.95 },
    bf_item_name: { bgColor: '#ffffff', bgOpacity: 0 },
    bf_item_extras: { textColor: '#9aa4b2' },
    bf_item_price: { bgColor: '#ffffff', bgOpacity: 0 },
    tf_sidebar: { bgColor: '#12151c', borderColor: 'rgba(255,255,255,0.08)' },
    tf_side_input: { bgColor: '#171b23', borderColor: '#2a303c' },
    tf_scan_btn: { bgColor: 'rgba(94,200,208,0.15)', borderColor: '#5ec8d0', textColor: '#5ec8d0' },
    tf_side_links: { bgColor: '#ffffff', bgOpacity: 0 },
    tf_title: { bgColor: '#ffffff', bgOpacity: 0 },
    tf_list_card: { bgColor: '#12151c', borderColor: 'rgba(255,255,255,0.08)' },
    tf_list_chip: { bgColor: '#ffffff', bgOpacity: 0.06, borderColor: 'rgba(255,255,255,0)' },
    tf_list_input: { bgColor: '#171b23', borderColor: '#2a303c' },
    tf_builder: { bgColor: '#12151c', borderColor: 'rgba(255,255,255,0.08)' },
    tf_save_highlight: { textColor: '#4ade80' },
    tf_status: { bgColor: '#ffffff', bgOpacity: 0, textOpacity: 0.7 },
    nav_bar: { bgColor: '#12151c' },
    nav_icon: { bgColor: '#12151c', textColor: '#9aa4b2' },
  };

  function buildDefaultTheme() {
    const theme = {};
    STYLEABLE_NODES.forEach((el) => { theme[el.id] = defaultElementStyle(el); });
    theme.ph_header.textColor = '#5ec8d0';
    theme.ph_header_title.textColor = '#5ec8d0';
    theme.ph_stat_avg.textColor = '#e8538a';
    theme.ph_chart_line.textColor = '#e8538a';
    theme.ph_chart_forecast.textColor = '#5ec8d0';
    theme.ph_chart_band.bgColor = '#5ec8d0'; theme.ph_chart_band.bgOpacity = 0.15;
    theme.ph_chart_volume.bgColor = '#5ec8d0'; theme.ph_chart_volume.bgOpacity = 0.35;
    theme.ph_insight_signal.borderColor = '#4ade80';
    theme.ph_insight_volatility.borderColor = '#9aa4b2';
    theme.ph_insight_besthour.borderColor = '#f4c542';
    theme.ph_insight_sellhour.borderColor = '#ff6b9d'; theme.ph_insight_sellhour.textColor = '#ff6b9d';
    theme.ph_insight_ducat.borderColor = '#ff6b6b';
    theme.ph_insight_liquidity.borderColor = '#5b9bff';
    theme.ph_insight_vault.borderColor = '#f0558f'; theme.ph_insight_vault.textColor = '#f0558f';
    theme.ph_insight_toporder.borderColor = '#5b9bff';
    theme.ph_rank_toggle.borderColor = '#5ec8d0'; theme.ph_rank_toggle.textColor = '#5ec8d0';
    theme.ph_arb_rec.textColor = '#4ade80';
    theme.bf_search_btn.bgColor = 'rgba(94,200,208,0.15)'; theme.bf_search_btn.borderColor = '#5ec8d0'; theme.bf_search_btn.textColor = '#5ec8d0';
    theme.bf_deal_badge_ingame.bgColor = '#7dd3fc'; theme.bf_deal_badge_ingame.bgOpacity = 0.18; theme.bf_deal_badge_ingame.textColor = '#7dd3fc';
    theme.bf_deal_badge_online.bgColor = '#4ade80'; theme.bf_deal_badge_online.bgOpacity = 0.18; theme.bf_deal_badge_online.textColor = '#4ade80';
    theme.bf_deal_badge_offline.bgColor = '#9aa4b2'; theme.bf_deal_badge_offline.bgOpacity = 0.18; theme.bf_deal_badge_offline.textColor = '#9aa4b2';
    theme.bf_refresh_btn.bgColor = 'rgba(94,200,208,0.15)'; theme.bf_refresh_btn.borderColor = '#5ec8d0'; theme.bf_refresh_btn.textColor = '#5ec8d0';
    theme.bf_deal_row.borderColor = 'rgba(255,255,255,0.28)'; // the thin line between item rows
    theme.bf_deal_sep.bgColor = '#a3a3a3'; theme.bf_deal_sep.bgOpacity = 1; // the bar under the card header
    theme.bf_rank_chip.textColor = '#ffffff';
    theme.bf_platform_logo.textColor = '#6bffff'; // the logo's own cyan
    theme.bf_platform_badge.bgOpacity = 0.45; theme.bf_platform_badge.textColor = '#e6e8eb'; theme.bf_platform_badge.borderColor = 'rgba(255,255,255,0.12)';
    theme.bf_item_extras.textColor = '#9aa4b2';
    theme.bf_reset_list_btn.borderColor = '#ff8a8a'; theme.bf_reset_list_btn.textColor = '#ff8a8a';
    theme.bf_copy_btn.bgColor = 'rgba(94,200,208,0.15)'; theme.bf_copy_btn.borderColor = '#5ec8d0'; theme.bf_copy_btn.textColor = '#5ec8d0';
    theme.tf_scan_btn.bgColor = 'rgba(94,200,208,0.15)'; theme.tf_scan_btn.borderColor = '#5ec8d0'; theme.tf_scan_btn.textColor = '#5ec8d0';
    theme.tf_save_highlight.textColor = '#4ade80';
    theme.nav_icon.textColor = '#9aa4b2';
    // the sidebars' colour; also what the nav bar / nav icon background defaults to
    theme.nav_bar.bgColor = '#12151c'; theme.nav_icon.bgColor = '#12151c';
    // Elements that did not have settings before keep exactly the look they already had:
    const clear = (k, border) => { const s = theme[k]; s.bgOpacity = 0; s.bgColor = '#ffffff'; if (border) s.borderColor = border; };
    const field = (k) => { theme[k].bgColor = '#171b23'; theme[k].borderColor = '#2a303c'; }; // inputs / dropdowns
    theme.bf_sidebar.bgColor = '#12151c'; theme.bf_sidebar.borderColor = 'rgba(255,255,255,0.08)';
    clear('bf_sidebar_head'); clear('bf_sidebar_row', 'rgba(255,255,255,0.06)');
    field('bf_search_input'); field('bf_filters');
    clear('bf_title'); clear('bf_summary'); clear('bf_status');
    theme.bf_summary.textOpacity = 0.75; theme.bf_status.textOpacity = 0.7;
    clear('bf_deal_card', 'rgba(255,255,255,0.08)');
    clear('bf_deal_meta'); theme.bf_deal_meta.textOpacity = 0.7;
    clear('bf_item_name'); clear('bf_item_extras'); clear('bf_item_price');
    theme.bf_rank_chip.borderColor = 'rgba(255,255,255,0.35)';
    theme.bf_deal_sep.borderColor = 'rgba(255,255,255,0.1)';
    theme.tf_sidebar.bgColor = '#12151c'; theme.tf_sidebar.borderColor = 'rgba(255,255,255,0.08)';
    field('tf_side_input'); field('tf_list_input');
    clear('tf_side_links'); clear('tf_title'); clear('tf_status'); theme.tf_status.textOpacity = 0.7;
    theme.tf_list_card.bgColor = '#12151c'; theme.tf_list_card.borderColor = 'rgba(255,255,255,0.08)';
    theme.tf_builder.bgColor = '#12151c'; theme.tf_builder.borderColor = 'rgba(255,255,255,0.08)';
    clear('tf_list_chip', 'rgba(255,255,255,0)'); theme.tf_list_chip.bgOpacity = 0.06;
    clear('wl_item_row', 'rgba(255,255,255,0.06)');
    // parts that only recently got their own settings: the defaults reproduce the look they always had
    // (text-only parts have a blank text colour = the stylesheet's own, so they need no entry here)
    theme.tip_card.bgColor = '#161722'; theme.tip_card.bgOpacity = 0.97; theme.tip_card.borderColor = 'rgba(255,255,255,0.14)'; theme.tip_card.textColor = '#b6bac9';
    theme.tip_title.textColor = '#ffffff';
    theme.bf_warn_dialog.bgColor = '#12151c'; theme.bf_warn_dialog.bgOpacity = 1; theme.bf_warn_dialog.borderColor = 'rgba(255,255,255,0.16)'; theme.bf_warn_dialog.textColor = '#e6e8eb';
    clear('wl_item_alert', 'rgba(255,255,255,0.15)'); theme.wl_item_alert.bgOpacity = 0.06;
    clear('upd_schedule_input', 'rgba(255,255,255,0.15)'); theme.upd_schedule_input.bgOpacity = 0.06;
    theme.upd_schedule_unit.bgColor = '#0f0f0f'; theme.upd_schedule_unit.borderColor = 'rgba(255,255,255,0.15)';
    theme.tf_grid_whisper_btn.borderColor = 'rgba(255,255,255,0.15)';
    clear('log_entry', 'rgba(255,255,255,0.05)'); theme.log_run_header.borderColor = 'rgba(255,255,255,0.28)';
    theme.wl_collapsed_star.textColor = '#f4c542';
    theme.wl_collapsed_star.bgColor = '#0f0f0f';
    theme.upd_collapsed.bgColor = '#0f0f0f';
    // Updater body parts: the transparent ones must not paint a box on top of the body. Their colour is white (not the
    // body's own black) so that raising Transparency visibly lightens the part instead of changing nothing.
    ['upd_status', 'upd_schedule_row', 'upd_sched_note', 'upd_last'].forEach((k) => { theme[k].bgOpacity = 0; theme[k].bgColor = '#ffffff'; });
    theme.upd_last.borderColor = 'rgba(255,255,255,0.28)'; // the dotted line under the last-run text
    theme.upd_progress.bgColor = '#ffffff'; theme.upd_progress.bgOpacity = 0.08; theme.upd_progress.borderColor = 'rgba(255,255,255,0)'; // the track
    theme.upd_progress_fill.bgColor = '#7ec8e3';
    theme.upd_scope_select.borderColor = 'rgba(255,255,255,0.16)';
    theme.upd_run_btn.bgColor = '#7ec8e3'; theme.upd_run_btn.textColor = '#0b1520'; theme.upd_run_btn.borderColor = '#7ec8e3';
    theme.ph_panel.bgColor = '#000000';
    theme.ph_panel.bgOpacity = 1;
    theme.ph_panel.borderColor = '#153f4c';
    theme.ph_panel.widthScale = 0.98;
    theme.ph_panel.dockH = 'center';
    theme.ph_panel.dockV = 'center';
    // insights sit on top of the chart: 80% opacity so a line that climbs behind one is only partly hidden
    ['signal', 'volatility', 'besthour', 'sellhour', 'ducat', 'liquidity'].forEach((k) => { theme[`ph_insight_${k}`].bgOpacity = 0.8; });
    theme.wl_collapsed_star.borderColor = 'rgba(255,255,255,0.15)';
    theme.upd_collapsed.borderColor = 'rgba(255,255,255,0.15)';
    theme.ph_chart_area.bgOpacity = 0;
    theme.ph_chart_area.borderColor = 'rgba(255,255,255,0)';
    theme.ph_chart_area.textColor = '#aab3c2';
    // the factory look (see FACTORY_THEME above) goes on top of everything set here
    Object.keys(FACTORY_THEME).forEach((id) => {
      if (!theme[id]) return;
      const f = FACTORY_THEME[id];
      Object.keys(f).forEach((k) => { theme[id][k] = Array.isArray(f[k]) ? f[k].slice() : f[k]; });
    });
    return theme;
  }

  function hexToRgb(hex) {
    const m = (hex || '#12151c').replace('#', '').match(/.{1,2}/g);
    return m ? m.map((h) => parseInt(h, 16)) : [18, 21, 28];
  }
  function hexToRgbaStr(hex, opacity) {
    if (typeof hex === 'string' && hex.startsWith('rgba(')) return hex;
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${opacity ?? 1})`;
  }
  // ---- Background gradient (4 colours, each one anchored on an EDGE or a CORNER) --------------------------------
  // Same slot meaning as the border gradient (colour 1..4 as an edge = left, top, right, bottom; as a corner =
  // top-left, top-right, bottom-right, bottom-left). Each colour glows in from its anchor and fades to transparent
  // across the box; a base layer (the average of the four) keeps the middle solid. The "priority" type is painted on top.
  const BG_DEFAULT_COLORS = ['#0f0f0f', '#1a1a1a', '#000000', '#1a1a1a'];
  function normalizeBgGrad(style) {
    const c = Array.isArray(style.gradColors) ? style.gradColors.slice(0, 4) : [];
    for (let i = 0; i < 4; i++) if (!c[i]) c[i] = BG_DEFAULT_COLORS[i];
    style.gradColors = c;
    const m = Array.isArray(style.gradModes) ? style.gradModes.slice(0, 4) : [];
    for (let i = 0; i < 4; i++) m[i] = m[i] === 'corner' ? 'corner' : 'edge';
    style.gradModes = m;
    style.gradPriority = style.gradPriority === 'corner' ? 'corner' : 'edge';
    return style;
  }
  function cssBackground(style) {
    if (style.bgMode === 'gradient') {
      normalizeBgGrad(style);
      const op = style.bgOpacity ?? 1;
      const cols = style.gradColors.map((c) => hexToRgbaStr(c, op));
      const EDGE_DIR = ['to right', 'to bottom', 'to left', 'to top'];
      const CORNER_AT = ['0 0', '100% 0', '100% 100%', '0 100%'];
      const edges = [], corners = [];
      for (let i = 0; i < 4; i++) {
        if (style.gradModes[i] === 'corner') corners.push(`radial-gradient(ellipse farthest-corner at ${CORNER_AT[i]}, ${cols[i]}, transparent)`);
        else edges.push(`linear-gradient(${EDGE_DIR[i]}, ${cols[i]}, transparent)`);
      }
      const rgbs = style.gradColors.map((c) => hexToRgb(c));
      const avg = [0, 1, 2].map((k) => Math.round(rgbs.reduce((s, v) => s + (v[k] || 0), 0) / 4));
      const base = `linear-gradient(rgba(${avg[0]},${avg[1]},${avg[2]},${op}), rgba(${avg[0]},${avg[1]},${avg[2]},${op}))`;
      const top = style.gradPriority === 'corner' ? corners : edges, below = style.gradPriority === 'corner' ? edges : corners;
      return [...top, ...below, base].join(', ');
    }
    return hexToRgbaStr(style.bgColor, style.bgOpacity ?? 1);
  }
  function _removed() {}

  // 0% is allowed (it collapses the element); only missing/negative/NaN fall back to 1.
  function clampScale(v) {
    if (v === null || v === undefined || v === '') return 1;
    const n = Number(v);
    if (!isFinite(n) || n < 0) return 1;
    return Math.min(3, n);
  }

  const SIZE_PROPS = ['width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight', 'flex', 'alignSelf', 'overflow', 'boxSizing', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'marginLeft', 'marginRight', 'marginTop', 'marginBottom', 'columnGap', 'rowGap', 'zoom'];
  const CIRCLE_BASE = 42; // collapsed widget circle's natural diameter in px

  // A shrink-wrapped block (display:block + width:fit-content, e.g. the Updater's "Last run" line) inside a flex column ignores
// text-align, because it is exactly as wide as its text: it is the BLOCK that has to move. A CSS variable (read as align-self by
// the stylesheet) does that without fighting the sizing code, which clears inline align-self on every apply.
function shrinkWrapAlign(node, selfAlign) {
  const par = node.parentElement;
  if (!par) return;
  const pcs = getComputedStyle(par);
  if (!pcs.display.includes('flex') || !pcs.flexDirection.startsWith('column')) return;
  const inner = par.clientWidth - parseFloat(pcs.paddingLeft) - parseFloat(pcs.paddingRight);
  if (node.getBoundingClientRect().width < inner - 1) node.style.setProperty('--wfmu-align-self', selfAlign);
}
// Text align / icon align. 'default' leaves the element's own look alone.
  // For flex hosts the text alignment is applied on the main/cross axis so it
  // actually moves the content, not just the (inert) text-align property.
  function applyAlign(node, style) {
    node.style.textAlign = ''; node.style.justifyContent = ''; node.style.alignItems = ''; node.style.textAlignLast = ''; node.style.removeProperty('--wfmu-align-self');
    const ico = node.querySelector(':scope > .wfmu-ico');
    if (ico) { ico.style.order = ''; ico.style.marginLeft = ''; }
    const ta = style.textAlign, ia = style.iconAlign;
    const hasTa = ta && ta !== 'default', hasIa = ia && ia !== 'default';
    if (!hasTa && !hasIa) return;
    const map = { left: 'flex-start', center: 'center', right: 'flex-end' };
    const cs = getComputedStyle(node);
    const isFlex = cs.display.includes('flex');
    const isRow = cs.flexDirection.startsWith('row');
    if (hasTa) {
      node.style.textAlign = ta;
      if (isFlex) node.style[isRow ? 'justifyContent' : 'alignItems'] = map[ta];
    else if (node.tagName === 'SELECT') node.style.textAlignLast = ta; // a dropdown's shown value is aligned by text-align-last, not text-align
    else shrinkWrapAlign(node, map[ta]);
    } else if (hasIa && isFlex && isRow && ia !== 'right') {
      node.style.justifyContent = map[ia];
    }
    if (hasIa && ico && ia === 'right') { ico.style.order = '2'; ico.style.marginLeft = 'auto'; }
  }

  // ---- Gradient border (rounded, 4 colours, each one an EDGE or a CORNER) ----------------------------------------
  // The border ring is split into 8 half-edges, clockwise from the top-left corner: top-left half, top-right half,
  // right-top, right-bottom, bottom-right, bottom-left, left-bottom, left-top.
  //  colour 1..4 as an EDGE colours a whole edge:   left, top, right, bottom   (both halves of it)
  //  colour 1..4 as a CORNER colours two half-edges: top-left, top-right, bottom-right, bottom-left
  //     (top-left = the upper half of the left edge + the left half of the top edge, and so on)
  // Where an edge colour and a corner colour claim the same half-edge, the "priority" setting decides. A half-edge
  // nobody claims takes the colour of the half-edge before it (clockwise), so there are no holes.
  // RENDERING: a ::before ring (ui.css, class .wfmu-gb) painted with these layers and masked down to the border
  // thickness, so it follows the element's border-radius exactly. At every corner a square (as big as the radius)
  // splits the two colours along the diagonal, like a mitred picture frame, so the curve never has a gap or a seam.
  const GB_HALVES = ['Tl', 'Tr', 'Rt', 'Rb', 'Br', 'Bl', 'Lb', 'Lt'];
  const GB_EDGE_HALVES = [['Lt', 'Lb'], ['Tl', 'Tr'], ['Rt', 'Rb'], ['Br', 'Bl']];
  const GB_CORNER_HALVES = [['Lt', 'Tl'], ['Tr', 'Rt'], ['Rb', 'Br'], ['Bl', 'Lb']];
  const GB_DEFAULT_COLORS = ['#5ec8d0', '#e8538a', '#5ec8d0', '#e8538a'];
  function normalizeBorderGrad(style) {
    const c = Array.isArray(style.borderGradColors) ? style.borderGradColors.slice(0, 4) : [];
    for (let i = 0; i < 4; i++) if (!c[i]) c[i] = GB_DEFAULT_COLORS[i];
    style.borderGradColors = c;
    const m = Array.isArray(style.borderGradModes) ? style.borderGradModes.slice(0, 4) : [];
    for (let i = 0; i < 4; i++) m[i] = m[i] === 'corner' ? 'corner' : 'edge';
    style.borderGradModes = m;
    style.borderGradPriority = style.borderGradPriority === 'corner' ? 'corner' : 'edge';
    return style;
  }
  function borderGradientLayers(style, S) {
    normalizeBorderGrad(style);
    const cols = style.borderGradColors, modes = style.borderGradModes;
    const edgeOf = {}, cornerOf = {};
    for (let i = 0; i < 4; i++) {
      const isCorner = modes[i] === 'corner';
      (isCorner ? GB_CORNER_HALVES : GB_EDGE_HALVES)[i].forEach((h) => { (isCorner ? cornerOf : edgeOf)[h] = cols[i]; });
    }
    const assigned = GB_HALVES.map((h) => {
      const e = edgeOf[h], c = cornerOf[h];
      if (e && c) return style.borderGradPriority === 'corner' ? c : e;
      return e || c || null;
    });
    const first = assigned.findIndex(Boolean);
    if (first < 0) return null;
    for (let k = 1; k < 8; k++) { const i = (first + k) % 8; if (!assigned[i]) assigned[i] = assigned[(i + 7) % 8]; }
    const c = {};
    GB_HALVES.forEach((h, i) => { c[h] = assigned[i]; });
    const sq = `min(${S}px, 50%)`;
    const images = [], positions = [], sizes = [];
    const push = (img, pos, size) => { images.push(img); positions.push(pos); sizes.push(size); };
    const solid = (col) => `linear-gradient(${col}, ${col})`;
    // corner squares first (painted on top): a diagonal hard stop between the two half-edge colours
    push(`linear-gradient(to top right, ${c.Lt} 50%, ${c.Tl} 50%)`, '0 0', `${sq} ${sq}`);
    push(`linear-gradient(to bottom right, ${c.Tr} 50%, ${c.Rt} 50%)`, '100% 0', `${sq} ${sq}`);
    push(`linear-gradient(to top right, ${c.Br} 50%, ${c.Rb} 50%)`, '100% 100%', `${sq} ${sq}`);
    push(`linear-gradient(to bottom right, ${c.Lb} 50%, ${c.Bl} 50%)`, '0 100%', `${sq} ${sq}`);
    // then the eight half-edges
    push(solid(c.Tl), '0 0', `50% ${sq}`);
    push(solid(c.Tr), '100% 0', `50% ${sq}`);
    push(solid(c.Rt), '100% 0', `${sq} 50%`);
    push(solid(c.Rb), '100% 100%', `${sq} 50%`);
    push(solid(c.Br), '100% 100%', `50% ${sq}`);
    push(solid(c.Bl), '0 100%', `50% ${sq}`);
    push(solid(c.Lb), '0 100%', `${sq} 50%`);
    push(solid(c.Lt), '0 0', `${sq} 50%`);
    return { images, positions, sizes };
  }
  function clearGradientBorder(node) {
    if (!node.classList.contains('wfmu-gb')) return;
    node.classList.remove('wfmu-gb');
    ['--wfmu-gb-img', '--wfmu-gb-pos', '--wfmu-gb-size', '--wfmu-gb-bw', '--wfmu-gb-inset'].forEach((p) => node.style.removeProperty(p));
    if (node.dataset.wfmuGbPos) { node.style.position = ''; delete node.dataset.wfmuGbPos; }
  }

  // Colors/fonts/borders are written immediately; sizing is only RECORDED
  // as a job here and executed in flushJobs() so that every element is
  // measured against the same cleared layout (see header comment).
  function applyElementStyle(node, style, schemaEntry, jobs) {
    if (!node || !style) return;
    const id = schemaEntry.id;
    const isSvg = (typeof SVGElement !== 'undefined') && node instanceof SVGElement;

    if (schemaEntry.hasBg) {
      if (isSvg) node.style.fill = style.bgMode === 'gradient' ? hexToRgbaStr(style.bgColor, style.bgOpacity ?? 1) : cssBackground(style); // an SVG fill cannot be a CSS gradient: it falls back to the solid colour
      else node.style.background = cssBackground(style);
    }
    if (schemaEntry.hasBg && node.tagName === 'SELECT') node.style.setProperty('--wfmu-opt-bg', hexToRgbaStr(style.bgColor, 1)); // opened dropdown list must stay opaque
    if (schemaEntry.hasText) {
      const tcol = id === 'ph_header_baro'
        ? (style[{ idle: 'baroIdleColor', active: 'baroActiveColor', stock: 'baroStockColor' }[node.dataset.state] || 'baroIdleColor'] || '#f5efd6')
        : style.textColor;
      if (tcol === '' || tcol == null) {
        // blank (text-only parts): keep the stylesheet's colour; the text transparency then fades that inherited colour
        const to = style.textOpacity ?? 1;
        node.style.color = to < 1 ? `color-mix(in srgb, currentColor ${Math.round(to * 100)}%, transparent)` : '';
      } else node.style.color = hexToRgbaStr(tcol, style.textOpacity ?? 1);
      node.style.fontSize = (style.fontScale != null && style.fontScale !== 1) ? `calc(${schemaEntry.baseSize || '1em'} * ${style.fontScale})` : '';
      // Font weight: Regular / Semi bold / Bold (Settings > any text element). The value that equals the element's own natural
      // weight (schema `fw`, default regular) leaves the stylesheet alone, so nothing changes until you pick a different one.
      const FW = { regular: '400', semibold: '600', bold: '700' };
      const naturalFw = schemaEntry.fw || 'regular';
      node.style.fontWeight = (style.fontWeight && style.fontWeight !== naturalFw && FW[style.fontWeight]) ? FW[style.fontWeight] : '';
      if (node.tagName === 'SELECT') node.style.setProperty('--wfmu-opt-fg', hexToRgbaStr(style.textColor || '#e8edf5', 1));
    }
    if (schemaEntry.hasBorder) {
      const replaced = node.tagName === 'SELECT' || node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'IMG'; // no ::before on these
      const noBorder = !!schemaEntry.isIcon && !style.showBorder;
      if (noBorder) {
        clearGradientBorder(node);
        node.style.borderImage = '';
        node.style.border = 'none';
        node.style.padding = '0';
        node.dataset.wfmuNoBorder = '1';
      } else if (!schemaEntry.noBorderGradient && style.borderMode === 'gradient' && !isSvg && !replaced) {
        if (node.dataset.wfmuNoBorder) { node.style.border = ''; node.style.padding = ''; delete node.dataset.wfmuNoBorder; }
        node.style.borderImage = '';
        node.style.borderStyle = 'solid';
        node.style.borderColor = 'transparent';
        const cs = getComputedStyle(node);
        let bw = parseFloat(cs.borderTopWidth);
        if (!(bw >= 1)) { node.style.borderWidth = '1px'; bw = 1; }
        const rect = node.getBoundingClientRect();
        const radRaw = cs.borderTopLeftRadius || '0';
        const rad = radRaw.includes('%') ? (parseFloat(radRaw) / 100) * Math.min(rect.width, rect.height) : (parseFloat(radRaw) || 0);
        const gb = borderGradientLayers(style, Math.max(bw, Math.ceil(rad)));
        node.style.setProperty('--wfmu-gb-img', gb.images.join(', '));
        node.style.setProperty('--wfmu-gb-pos', gb.positions.join(', '));
        node.style.setProperty('--wfmu-gb-size', gb.sizes.join(', '));
        node.style.setProperty('--wfmu-gb-bw', `${bw}px`);
        // an element that clips its content (overflow other than visible) would cut off a ring drawn outside its padding box
        node.style.setProperty('--wfmu-gb-inset', (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') ? '0px' : `-${bw}px`);
        node.classList.add('wfmu-gb');
        if (cs.position === 'static') { node.style.position = 'relative'; node.dataset.wfmuGbPos = '1'; }
      } else {
        if (node.dataset.wfmuNoBorder) { node.style.border = ''; node.style.padding = ''; delete node.dataset.wfmuNoBorder; }
        clearGradientBorder(node);
        node.style.borderImage = '';
        // the top buyer/seller box takes its border colour from the site's tab it is shown on (Sellers / Buyers)
        node.style.borderColor = id === 'ph_insight_toporder'
          ? (style[node.dataset.tab === 'buy' ? 'buyersTabColor' : 'sellersTabColor'] || (node.dataset.tab === 'buy' ? '#f25dbe' : '#72ffd0'))
          : (replaced && style.borderMode === 'gradient' ? normalizeBorderGrad(style).borderGradColors[0] : style.borderColor);
      }
    }
    if (schemaEntry.extraColors) {
      schemaEntry.extraColors.forEach((c) => node.style.setProperty(c.cssVar, style[c.key] || c.def));
    }
    if (schemaEntry.hasText) applyAlign(node, style);
    if (!schemaEntry.hasSize || id === 'ph_chart_area') return; // chart size is owned by content.js draw()

    const ws = clampScale(style.widthScale);
    const hs = clampScale(style.heightScale);

    if (id === 'wl_collapsed_star' || id === 'upd_collapsed') {
      node.style.width = `${Math.round(CIRCLE_BASE * ws)}px`;
      node.style.height = `${Math.round(CIRCLE_BASE * hs)}px`;
      node.style.minWidth = node.style.minHeight = '';
      return;
    }
    if (id === 'ph_panel') {
      // Width/margins are owned by content.js applyPanelWidth(). Height never uses a fixed value:
      //  < 100%  -> the panel's vertical spacing shrinks (CSS variable --wfmu-vs read by content.css),
      //  > 100%  -> min-height = natural × scale, the body content is placed by the Docked (vertical) setting.
      // Nothing is applied while collapsed, so a collapsed panel can never leave a blank box behind.
      node.style.height = ''; node.style.minHeight = ''; node.style.overflow = '';
      node.style.marginTop = ''; node.style.marginBottom = '';
      node.style.removeProperty('--wfmu-vs');
      const dv = style.dockV || 'top';
      node.style.setProperty('--wfmu-body-just', dv === 'bottom' ? 'flex-end' : dv === 'center' ? 'center' : 'flex-start');
      const collapsed = node.classList && node.classList.contains('wfmu-ph-collapsed');
      if (!collapsed) {
        if (hs < 1) node.style.setProperty('--wfmu-vs', String(hs));
        else if (hs > 1) jobs.push({ node, panel: true, ws: 1, hs });
      }
      return;
    }
    // a background that comes from the element's own colours (the platform tag): the stylesheet paints it, this card only sets how strong
    if (schemaEntry.bgFromExtra) { node.style.background = ''; node.style.setProperty('--wfmu-bg-a', String(style.bgOpacity ?? 0.45)); }
    if (id === 'bf_rank_chip') {
      // the box's width is owned by its slot (bundle.js turns this card's Width into --bf-chip-ws); its height is a plain size
      SIZE_PROPS.forEach((p) => { node.style[p] = ''; });
      node.style.height = hs !== 1 ? `calc(1.3em * ${hs})` : '';
      return;
    }
    SIZE_PROPS.forEach((p) => { node.style[p] = ''; });
    if (schemaEntry.isIcon && !style.showBorder) node.style.padding = '0'; // clearing the padding longhands above would bring the stylesheet padding back
    const PLAIN_H = { upd_progress: 7, bf_deal_sep: 3 }; // thin decorative bars: height is a plain size (px at 100%)
    if (PLAIN_H[id]) {
      // a thin bar's height is a plain size, so it can also go BELOW the natural size, which the
      // content-protecting rules used for other boxes would not allow
      node.style.boxSizing = 'border-box';
      if (hs !== 1) node.style.height = `${Math.round(PLAIN_H[id] * hs * 10) / 10}px`;
      if (ws !== 1) jobs.push({ node, ws, hs: 1, dockH: style.dockH || 'left', dockV: 'top' });
      return;
    }
    if (ws !== 1 || hs !== 1) jobs.push({ node, ws, hs, dockH: style.dockH || 'left', dockV: style.dockV || 'top' });
  }

  // SIZING MECHANICS (v2). Three CSS mechanisms combined; none of them scales or clips content:
  //  1. SHRINK (< 100%): the box's own padding and gaps shrink in proportion, and the width is floored at
  //     the box's content width (`width:min-content`, measured, never above the natural width). Height is
  //     never set explicitly — it stays `auto`, so whatever loads or wraps later can never be cut off.
  //  2. GROW (> 100%): width = natural × scale; height = `min-height` natural × scale (a floor, not a
  //     fixed height, so the box can still grow with its content). Content keeps its own size.
  //  3. DOCK: left/top (default) = the box keeps its left/top edge and neighbours close up. Right/bottom
  //     or center ('undocked') keep the box's ORIGINAL slot and park the box against that edge or in
  //     the middle with margins, measured from the REAL rendered size (after the floor is applied).
  // All reads and writes are batched (read natural -> write shrink -> read floors -> write sizes ->
  // read actual -> write margins) so the browser lays out a handful of times per apply, not per element.
  function flushJobs(jobs) {
    if (!jobs.length) return;
    const px = (v) => parseFloat(v) || 0;
    // 0. inline elements ignore width/height — make them inline-block first
    jobs.forEach((j) => { if (getComputedStyle(j.node).display === 'inline') j.node.style.display = 'inline-block'; });
    // 1. read natural sizes (every node was cleared by applyElementStyle)
    const items = [];
    jobs.forEach((j) => {
      const r = j.node.getBoundingClientRect();
      if (!r.width && !r.height) return; // not rendered right now (e.g. collapsed body) — re-applied when shown
      const cs = getComputedStyle(j.node);
      items.push({
        j, node: j.node, w: r.width, h: r.height, floorW: 0,
        m: { l: px(cs.marginLeft), r: px(cs.marginRight), t: px(cs.marginTop), b: px(cs.marginBottom) },
        p: { l: px(cs.paddingLeft), r: px(cs.paddingRight), t: px(cs.paddingTop), b: px(cs.paddingBottom) },
        g: { c: px(cs.columnGap), r: px(cs.rowGap) },
      });
    });
    // 2. shrink: compress the box's own padding/gaps, then ask for its content width
    items.forEach(({ j, node, p, g }) => {
      if (j.panel) return;
      node.style.boxSizing = 'border-box';
      if (j.ws < 1) {
        node.style.paddingLeft = `${p.l * j.ws}px`; node.style.paddingRight = `${p.r * j.ws}px`;
        if (g.c) node.style.columnGap = `${g.c * j.ws}px`;
        node.style.width = 'min-content'; node.style.flex = '0 0 auto'; node.style.maxWidth = 'none';
      }
      if (j.hs < 1) {
        node.style.paddingTop = `${p.t * j.hs}px`; node.style.paddingBottom = `${p.b * j.hs}px`;
        if (g.r) node.style.rowGap = `${g.r * j.hs}px`;
      }
    });
    // 3. read the content-width floors (never above the natural width)
    items.forEach((it) => { if (!it.j.panel && it.j.ws < 1) it.floorW = Math.min(it.w, it.node.getBoundingClientRect().width); });
    // 4. write the final sizes
    items.forEach((it) => {
      const { j, node, w, h } = it;
      if (j.panel) { if (j.hs > 1) node.style.minHeight = `${Math.round(h * j.hs)}px`; return; }
      if (j.ws !== 1) {
        const target = Math.round(w * j.ws);
        node.style.width = `${j.ws < 1 ? Math.max(it.floorW, target) : target}px`;
        node.style.flex = '0 0 auto';
        node.style.maxWidth = '100%'; // never wider than its container (e.g. a 120% column in the stacked layout)
      }
      if (j.hs > 1) node.style.minHeight = `${Math.round(h * j.hs)}px`;
    });
    // 5. read what was really rendered, 6. dock with margins
    const actual = items.map((it) => { const r = it.node.getBoundingClientRect(); return { it, aw: r.width, ah: r.height }; });
    actual.forEach(({ it, aw, ah }) => {
      const { j, node, w, h, m } = it;
      if (j.panel) return;
      const dx = w - aw, dy = h - ah;
      if (Math.abs(dx) > 0.5 && j.dockH && j.dockH !== 'left') {
        node.style.marginLeft = `${m.l + (j.dockH === 'center' ? dx / 2 : dx)}px`;
        if (j.dockH === 'center') node.style.marginRight = `${m.r + dx / 2}px`;
      }
      if (Math.abs(dy) > 0.5 && j.dockV && j.dockV !== 'top') {
        node.style.marginTop = `${m.t + (j.dockV === 'center' ? dy / 2 : dy)}px`;
        if (j.dockV === 'center') node.style.marginBottom = `${m.b + dy / 2}px`;
      }
    });
  }

  function isNodeEffectivelyEnabled(node, elementToggles) {
    if (!elementToggles) return true;
    if (elementToggles[node.id] === false) return false;
    // The Updater Log page's settings sit INSIDE the Updater Widget box in Settings, but the log is a separate page: switching the
    // widget off must not hide the log, so for its elements only the switches from the log group downwards count.
    let parents = node.parents || [];
    if (node.id === 'log_group') parents = [];
    else if (parents.indexOf('log_group') >= 0) parents = parents.slice(parents.indexOf('log_group'));
    return parents.every((pid) => elementToggles[pid] !== false);
  }

  // Parts of the extension that are built by scripts / templates are tagged with their theme id HERE, by selector, so a part
  // gets its own Settings entry without every template having to carry a data-wfmu-theme attribute (an element that already
  // has one is left alone). Runs at the start of every applyThemeToRoot().
  const AUTO_TAGS = [
    ['.wfmu-stat-label', 'ph_stat_label'], ['.wfmu-stat-val', 'ph_stat_value'],
    ['.wfmu-wl-mode-title', 'wl_title'], ['.wfmu-wl-header .wfmu-icon-sm', 'wl_header_icons'],
    ['.wfmu-wl-item-row a', 'wl_item_name'], ['.wfmu-wl-alert', 'wl_item_alert'], ['.wfmu-wl-remove', 'wl_item_remove'],
    ['.wfmu-upd-status-l1', 'upd_status_l1'], ['.wfmu-upd-status-l2', 'upd_status_l2'],
    ['#wfmu-upd-sched-value', 'upd_schedule_input'], ['#wfmu-upd-sched-unit', 'upd_schedule_unit'],
    ['.bf-select-row .wfmu-link-btn', 'bf_select_links'], ['.bf-threshold-label, .bf-exact-label', 'bf_filter_label'], ['.bf-wl-name', 'bf_wl_name'], ['.bf-wl-price', 'bf_wl_price'],
    ['.bf-deal-header > a', 'bf_deal_user'], ['.bf-deal-rep', 'bf_deal_rep'], ['.bf-deal-header > .wfmu-dim', 'bf_deal_seen'],
    ['.tf-side-label', 'tf_side_label'], ['#tf-estimate', 'tf_estimate'], ['.tf-desc', 'tf_desc'], ['.tf-lists-header h2', 'tf_lists_title'],
    ['.tf-list-name', 'tf_list_name'], ['.tf-list-count', 'tf_list_count'], ['.tf-list-order button, .tf-list-toggle', 'tf_list_buttons'],
    ['.tf-grid-name', 'tf_grid_name'], ['.tf-grid-figures', 'tf_grid_figures'], ['.tf-grid-whisper-btn', 'tf_grid_whisper_btn'],
    ['.logs-title', 'log_title'], ['.logs-run-sep', 'log_run_header'], ['.logs-run-flag', 'log_run_flag'], ['.logs-entry', 'log_entry'],
  ];
  function autoTag(root) {
    if (!root || !root.querySelectorAll) return;
    AUTO_TAGS.forEach(([sel, id]) => {
      root.querySelectorAll(sel).forEach((n) => { if (!n.hasAttribute('data-wfmu-theme')) n.setAttribute('data-wfmu-theme', id); });
    });
  }

  function applyThemeToRoot(root, theme, elementToggles) {
    if (!root) return;
    autoTag(root);
    const jobs = [];
    STYLEABLE_NODES.forEach((entry) => {
      const nodes = Array.from(root.querySelectorAll(`[data-wfmu-theme="${entry.id}"]`));
      if (root.getAttribute && root.getAttribute('data-wfmu-theme') === entry.id) nodes.push(root);
      if (!nodes.length) return;
      const enabled = isNodeEffectivelyEnabled(entry, elementToggles);
      nodes.forEach((node) => {
        node.style.display = enabled ? '' : 'none';
        if (enabled) applyElementStyle(node, theme[entry.id] || defaultElementStyle(entry), entry, jobs);
      });
    });
    flushJobs(jobs);
    FLAT_NODES.filter((n) => !n.hasBg && !n.hasText && !n.hasBorder && !n.hasSize).forEach((entry) => {
      const nodes = Array.from(root.querySelectorAll(`[data-wfmu-theme="${entry.id}"]`));
      const enabled = isNodeEffectivelyEnabled(entry, elementToggles);
      nodes.forEach((node) => { node.style.display = enabled ? '' : 'none'; });
    });
  }

  // The stylesheet weight of these elements is not regular, so the schema now says so (fw). Before that, a stored fontWeight 'regular'
  // meant "untouched" for them (and the select could not offer a real Regular). A look saved before that (no `fwv` marker on the element)
  // gets the natural weight back, instead of every one of these elements turning regular. Returns true when something changed.
  const FW_FIXED_IDS = ['ph_header_title', 'ph_arb_row', 'ph_arb_rec', 'wl_header', 'upd_header', 'upd_status_l1', 'upd_run_btn', 'bf_wl_name',
    'bf_deal_badge_ingame', 'bf_deal_badge_online', 'bf_deal_badge_offline', 'bf_deal_user', 'bf_platform_badge', 'tf_lists_title', 'tf_save_highlight'];
  function fixLegacyFontWeights(theme) {
    let changed = false;
    FW_FIXED_IDS.forEach((id) => {
      const s = theme && theme[id];
      if (!s || typeof s !== 'object' || s.fwv) return;
      const e = STYLEABLE_NODES.find((x) => x.id === id);
      if (e && e.fw && (!s.fontWeight || s.fontWeight === 'regular')) s.fontWeight = e.fw;
      s.fwv = 1;
      changed = true;
    });
    return changed;
  }

  global.WFMU_THEME = {
    SETTINGS_TREE, FLAT_NODES, STYLEABLE_NODES, flattenTree, isNodeEffectivelyEnabled, fixLegacyFontWeights,
    buildDefaultTheme, defaultElementStyle, applyThemeToRoot, cssBackground, hexToRgb, hexToRgbaStr, clampScale, normalizeBorderGrad, normalizeBgGrad,
  };
})(typeof window !== 'undefined' ? window : globalThis);
