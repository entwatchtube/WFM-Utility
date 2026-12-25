const UPDATER_ALARM_NAME = 'wfmu-updater-alarm';
const SYNC_ALARM_NAME = 'wfmu-datasync-alarm';
const RUN_KEY = 'wfmuUpdaterRun'; // the running update's shared state (chrome.storage.session), published by the tab that runs it (content.js)
const RUN_WATCH_ALARM = 'wfmu-updater-run-watch';
const RUN_DEAD_MS = 45000; // no heartbeat for this long = the page that was running the update is asked whether it is still alive (and called dead if it does not answer)
const START_WATCH_ALARM = 'wfmu-updater-start-watch'; // one-shot, set when a scheduled run is triggered: checks that the run really started
const START_WATCH_MS = 75000;

// shared.js is loaded here so Data Sync can run in the service worker itself:
// it no longer needs an open warframe.market tab, and both the daily alarm
// and the "on browser startup" option work with the browser merely running.
let SHARED = null;
try {
  importScripts('shared.js');
  SHARED = self.WFMU_SHARED || null;
} catch { /* fall back to asking an open tab (see runSyncInWorker) */ }

// chrome.storage.session defaults to TRUSTED_CONTEXTS only, which does NOT
// include content scripts — without widening this, content.js's log writes
// would fail silently (empty log forever).
try {
  chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
} catch { /* older Chrome without storage.session — logs just won't persist */ }

// The schedule is stored as intervalSeconds (value + unit chosen in the
// widget). chrome.alarms' MV3 floor is 1 minute, so anything shorter is
// raised to 60s; the widget already enforces (orders x delay + 6s) as a
// minimum on top of that.
// `force` is true only when the user changed the schedule. A plain service-
// worker wake keeps an existing alarm with the same period untouched —
// recreating it on every wake would keep pushing its first firing further
// away and the countdown would never reach zero.
async function applyScheduleFromStorage(force) {
  const { wfmuUpdaterSchedule } = await chrome.storage.local.get(['wfmuUpdaterSchedule']);
  const schedule = wfmuUpdaterSchedule || { enabled: false };
  const existing = await chrome.alarms.get(UPDATER_ALARM_NAME);
  if (!schedule.enabled) { if (existing) await chrome.alarms.clear(UPDATER_ALARM_NAME); return; }
  const seconds = scheduleSeconds(schedule);
  // The updater alarm is ONE-SHOT: the next one is armed when a run FINISHES (see armNextRun), so the interval is
  // counted from the end of an update, not from its start (a 40 s update with a 60 s schedule used to leave only 20 s
  // before the next one). An alarm left over from the old periodic version is converted once.
  if (!force && existing && !existing.periodInMinutes) {
    // An alarm is pending, but the schedule says the run is long overdue and nothing is running: the run it was meant for died without
    // re-arming (the widget would show "Update starting…" for ever). Count a fresh interval from now.
    if (Number(schedule.nextRunAt) && Date.now() - Number(schedule.nextRunAt) > START_WATCH_MS && existing.scheduledTime > Date.now() + 1000 && !isRunFresh(await getRun())) await armNextRun('overdue schedule found at startup');
    return;
  }
  if (!force && existing && existing.periodInMinutes) {
    const at = existing.scheduledTime;
    await chrome.alarms.clear(UPDATER_ALARM_NAME);
    chrome.alarms.create(UPDATER_ALARM_NAME, { when: at });
    return;
  }
  await chrome.alarms.clear(UPDATER_ALARM_NAME);
  // changed by the user -> a full interval from now; browser restart with the alarm gone -> keep the stored time if it is still ahead
  const when = (!force && Number(schedule.nextRunAt) > Date.now()) ? Number(schedule.nextRunAt) : Date.now() + seconds * 1000;
  chrome.alarms.create(UPDATER_ALARM_NAME, { when });
  await chrome.storage.local.set({ wfmuUpdaterSchedule: { ...schedule, intervalSeconds: seconds, nextRunAt: when } });
}
// chrome.alarms' MV3 floor is 1 minute for a schedule we create, so anything shorter is raised to 60 s
function scheduleSeconds(schedule) { return Math.max(60, Number(schedule.intervalSeconds) || (Number(schedule.intervalMinutes) || 30) * 60); }

// Called when a scheduled run has finished (or could not start): the next one is one full interval AFTER this moment.
async function armNextRun(reason) {
  const { wfmuUpdaterSchedule } = await chrome.storage.local.get(['wfmuUpdaterSchedule']);
  const schedule = wfmuUpdaterSchedule || { enabled: false };
  if (!schedule.enabled) return;
  const seconds = scheduleSeconds(schedule);
  const when = Date.now() + seconds * 1000;
  await chrome.alarms.clear(UPDATER_ALARM_NAME);
  chrome.alarms.clear(START_WATCH_ALARM); // the scheduled run this was guarding has ended
  chrome.alarms.create(UPDATER_ALARM_NAME, { when });
  await chrome.storage.local.set({ wfmuUpdaterSchedule: { ...schedule, intervalSeconds: seconds, nextRunAt: when } });
  // an abnormal path (an interrupted run, an overdue schedule ...) leaves a line on the Updater Log page, so the real cause can be read there
  if (reason && SHARED && SHARED.noteSchedule) SHARED.noteSchedule(`Schedule re-armed by the background script (${reason}) \u2014 next update at ${new Date(when).toLocaleTimeString()}`);
}

// The Data Sync schedule (Settings → General) is a SEPARATE alarm from the order-updater one: different cadence options, different job.
// WHY IT IS BUILT ON lastSyncAt: the old version armed one periodic alarm (e.g. every 24 h, first firing 24 h from creation). chrome.alarms
// is not guaranteed to survive a browser restart, so each time the browser was started the alarm was re-created with a fresh 24 h wait and
// never fired unless the browser stayed open for a whole day. Now the stored lastSyncAt decides: every service-worker start (browser start,
// extension reload, any alarm) and a cheap check alarm every 30 minutes ask "is the last sync older than the chosen interval?" and, if so,
// sync at once (a missed sync is made up the moment the browser is running again).
const SYNC_PERIOD_MS = { '6h': 6 * 3600e3, daily: 24 * 3600e3, weekly: 7 * 24 * 3600e3, monthly: 30 * 24 * 3600e3 };
const SYNC_CHECK_MINUTES = 30;
const SYNC_RETRY_MS = 30 * 60e3; // a failed attempt (which also stamps lastSyncAt) is retried after 30 minutes, not after a whole interval
let syncRunning = false;
async function applySyncScheduleFromStorage() {
  const { wfmuDataSyncSettings } = await chrome.storage.local.get(['wfmuDataSyncSettings']);
  const schedule = wfmuDataSyncSettings?.schedule || 'daily';
  const existing = await chrome.alarms.get(SYNC_ALARM_NAME);
  if (!SYNC_PERIOD_MS[schedule]) { if (existing) await chrome.alarms.clear(SYNC_ALARM_NAME); return; } // on browser startup / manual only: no timer
  if (existing && existing.periodInMinutes === SYNC_CHECK_MINUTES) return;
  await chrome.alarms.clear(SYNC_ALARM_NAME);
  chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: SYNC_CHECK_MINUTES, delayInMinutes: 1 });
}
async function syncIsDue() {
  const { wfmuDataSyncSettings } = await chrome.storage.local.get(['wfmuDataSyncSettings']);
  const s = wfmuDataSyncSettings || {};
  const period = SYNC_PERIOD_MS[s.schedule || 'daily'];
  if (!period) return false;
  const last = Number(s.lastSyncAt) || 0;
  if (!last) return true; // never synced
  const age = Date.now() - last;
  return s.lastSyncOk === false ? age >= SYNC_RETRY_MS : age >= period;
}
async function runSyncIfDue() {
  if (syncRunning) return;
  try { if (await syncIsDue()) await runSyncInWorker(); } catch { /* try again at the next check */ }
}

async function runSyncInWorker() {
  if (SHARED) {
    syncRunning = true;
    // a long download must not let the browser put the service worker to sleep half-way: any extension API call resets its idle timer
    const keepAlive = setInterval(() => { try { chrome.runtime.getPlatformInfo(() => {}); } catch { /* ignore */ } }, 20000);
    try { await SHARED.runDataSync(); } catch { /* the failure is already recorded in wfmuDataSyncSettings by runDataSync */ }
    finally { clearInterval(keepAlive); syncRunning = false; }
    return;
  }
  const tabs = await chrome.tabs.query({ url: 'https://warframe.market/*' });
  tabs.forEach((t) => chrome.tabs.sendMessage(t.id, { type: 'TRIGGER_DATA_SYNC' }).catch(() => {}));
}

// chrome.alarms is NOT guaranteed to survive a full browser restart, so the
// schedule state in chrome.storage.local is the source of truth and the
// alarms are rebuilt from it whenever the service worker starts.
async function onWorkerWake() {
  await applyScheduleFromStorage();
  await applySyncScheduleFromStorage();
  runSyncIfDue(); // catches up a sync that was missed while the browser was closed
}
chrome.runtime.onStartup.addListener(async () => {
  await onWorkerWake();
  const { wfmuDataSyncSettings } = await chrome.storage.local.get(['wfmuDataSyncSettings']);
  if (wfmuDataSyncSettings?.schedule === 'startup') runSyncInWorker();
});
chrome.runtime.onInstalled.addListener(onWorkerWake);
onWorkerWake();

// ---- an update whose tab disappears ----------------------------------------------------------------------------------
// The tab that runs an update publishes its progress into chrome.storage.session. If that tab is closed, reloaded, discarded or
// crashes, every other tab would show "Updating…" / "Update starting…" for ever and a scheduled run would never re-arm. Here the
// run is marked interrupted (every tab shows it), written to the log, and a scheduled run arms the next one.
async function getRun() { try { const o = await chrome.storage.session.get([RUN_KEY]); return o[RUN_KEY] || null; } catch { return null; } }
// a run that is still beating (a run whose page vanished stops beating)
function isRunFresh(run) { return !!(run && run.running && Date.now() - (run.beat || 0) < RUN_DEAD_MS); }
// Asks the page that runs an update whether it is still alive. A hidden tab's timers can be throttled to once a minute, which makes its
// heartbeat late without the page being dead; a page that was refreshed, closed or discarded does not answer for that run.
async function ownerAnswers(run) {
  if (run.owner == null) return false;
  try { const r = await chrome.tabs.sendMessage(run.owner, { type: 'PING_RUN', runId: run.runId }); return !!(r && r.alive); } catch { return false; }
}
const abandoning = new Set(); // run ids being finished right now (the reloaded page and the heartbeat check can both notice the same death)
async function abandonRun(run, why) {
  if (!run || !run.running || abandoning.has(run.runId)) return;
  abandoning.add(run.runId);
  let scheduled = run.trigger === 'scheduled';
  let closed = false;
  try {
    if (SHARED && SHARED.finishInterruptedRun) {
      // final state for every tab + the "Last run" statistics + the log (see shared.js); null = somebody else already closed it
      const res = await SHARED.finishInterruptedRun(run.runId, why, 0);
      if (res) { closed = true; scheduled = res.scheduled; }
    } else {
      const ts = Date.now();
      await chrome.storage.session.set({ [RUN_KEY]: { ...run, entries: undefined, running: false, interrupted: true, dotState: 'interrupted', l1: 'Update interrupted', l2: 'The page running it was closed', stateMs: 10000, endedAt: ts, beat: ts } });
      closed = true;
    }
  } catch { /* the schedule is still re-armed below */ }
  try { await chrome.alarms.clear(RUN_WATCH_ALARM); } catch { /* ignore */ }
  // an interrupted SCHEDULED run must always arm the next one, whatever happened above — otherwise the schedule stalls
  if (closed && scheduled) { try { await armNextRun('the page running the update went away: ' + why); } catch { /* the fallback alarm still exists */ } }
  setTimeout(() => abandoning.delete(run.runId), 60000);
}
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const run = await getRun();
  if (run && run.running && run.owner === tabId) await abandonRun(run, 'closed');
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === SYNC_ALARM_NAME) { runSyncIfDue(); return; }
  if (alarm.name === RUN_WATCH_ALARM) { // heartbeat check of a running update
    const run = await getRun();
    if (!run || !run.running) { await chrome.alarms.clear(RUN_WATCH_ALARM); return; }
    // a late heartbeat is not a dead page: a hidden tab's timers can be throttled to once a minute, so the page is asked first
    if (Date.now() - (run.beat || 0) > RUN_DEAD_MS && !(await ownerAnswers(run))) await abandonRun(run, 'stalled');
    return;
  }
  if (alarm.name === START_WATCH_ALARM) { await checkScheduledRunStarted(); return; }
  if (alarm.name !== UPDATER_ALARM_NAME) return;
  const { wfmuUpdaterSchedule } = await chrome.storage.local.get(['wfmuUpdaterSchedule']);
  const schedule = wfmuUpdaterSchedule || {};
  if (!schedule.enabled) return;
  // An update is already running (a manual one, or a scheduled one that is slow): this occurrence is skipped and the next one is a full
  // interval from now. Triggering a second run would only be refused, and nothing would arm the schedule again.
  if (isRunFresh(await getRun())) { await armNextRun('an update was already running when the alarm fired'); return; }
  // The run's own "finished" message arms the next alarm. This fallback only guarantees the schedule can never stall
  // for good if a run dies half-way (tab closed, page crashed): it is replaced as soon as the run finishes.
  await chrome.alarms.create(UPDATER_ALARM_NAME, { when: Date.now() + (scheduleSeconds(schedule) + 300) * 1000 });
  await chrome.storage.local.set({ wfmuUpdaterSchedule: { ...schedule, nextRunAt: Date.now() } }); // the widget shows "Update starting…" meanwhile
  chrome.alarms.create(START_WATCH_ALARM, { when: Date.now() + START_WATCH_MS }); // checks that the run really started (see checkScheduledRunStarted)
  try {
    const tabs = await chrome.tabs.query({ url: 'https://warframe.market/*' });
    if (!tabs.length) { armNextRun(); return; } // no open warframe.market tab to run the update in — count a full interval again
    // ONE tab runs the update, exactly like a manual click in the widget. No page is reloaded to START it: the run reads your orders
    // through the API, so it never needed a fresh page. Only your PROFILE page is refreshed, after the run (REFRESH_PROFILE_TABS).
    // Tabs are tried best-first and the first one whose page script answers runs it; the others are left alone.
    await refreshProfileTabsBeforeRun(tabs); // the profile page (only that page) is refreshed before a scheduled run too
    for (const t of orderRunTabs(tabs)) {
      if (t.discarded) continue; // a discarded tab has no running page script
      const r = await sendAutoRun(t);
      if (r === 'started') return;
      if (r === 'busy' && isRunFresh(await getRun())) return; // an update really is going on (its end arms the next one)
      // 'busy' without a live run behind it = a tab still showing a run that is gone: try the next tab
    }
    // Nobody answered: the open tabs were loaded before the extension was (re)loaded, so their page script is gone. Only a
    // PROFILE tab of yours may be reloaded to bring a script in (it is refreshed after a run anyway); NO other page is ever
    // reloaded. Without a profile tab the run is skipped (noted in the log) and the interval is counted again.
    const mine = await myProfileNames();
    const tab = orderRunTabs(tabs).find((t) => isProfileOf(t, mine));
    if (!tab) { await logSkippedScheduledRun(tabs.length); armNextRun(); return; }
    chrome.tabs.reload(tab.id);
    const onUpdated = (tabId, info) => {
      if (tabId !== tab.id || info.status !== 'complete') return;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      startRunWithRetries(tab);
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
  } catch { armNextRun(); }
});

// the freshly loaded page's script may need a moment before it answers
async function startRunWithRetries(tab) {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 2000));
    if (await sendAutoRun(tab)) return;
  }
  armNextRun(); // the page never answered: try again one interval from now
}

// The tabs in the order a scheduled update tries them: ready ones (not discarded) first, preferring the one you are looking at, then the
// one used most recently.
function orderRunTabs(tabs) {
  return tabs.slice().sort((a, b) =>
    (Number(!!a.discarded) - Number(!!b.discarded)) ||
    (Number(!!b.active) - Number(!!a.active)) ||
    ((b.lastAccessed || 0) - (a.lastAccessed || 0)));
}
// Before a SCHEDULED update the user's profile page is refreshed too (only that page), so it shows the orders as they are now; it is
// refreshed again after the run. Needs the user name read by the widget (cached) and the refresh settings to be on.
async function refreshProfileTabsBeforeRun(tabs) {
  try {
    const { wfmuUpdaterSettings: us } = await chrome.storage.local.get(['wfmuUpdaterSettings']);
    if (us && (us.refreshProfile === false || us.refreshBeforeScheduled === false)) return;
    const names = await myProfileNames();
    if (!names.length) return;
    const mine = tabs.filter((t) => !t.discarded && isProfileOf(t, names));
    if (!mine.length) return;
    await Promise.all(mine.map((t) => reloadAndWait(t.id)));
    await new Promise((r) => setTimeout(r, 800)); // let the reloaded page's script start
  } catch { /* the update still runs */ }
}
function reloadAndWait(tabId, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const finish = () => { chrome.tabs.onUpdated.removeListener(on); clearTimeout(timer); resolve(); };
    const on = (id, info) => { if (id === tabId && info.status === 'complete') finish(); };
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(on);
    chrome.tabs.reload(tabId);
  });
}
// The logged-in user's name(s) as last read by the widget (GET /v2/me, cached in storage), lower-cased.
async function myProfileNames() {
  const { wfmuMyUsername } = await chrome.storage.local.get(['wfmuMyUsername']);
  return [wfmuMyUsername?.name, wfmuMyUsername?.slug].filter(Boolean).map((n) => String(n).toLowerCase());
}
// true when the tab is the profile page https://warframe.market/profile/<one of names> (case-insensitive, no sub-pages)
function isProfileOf(tab, names) {
  const who = SHARED && SHARED.profileNameFromUrl ? SHARED.profileNameFromUrl(tab.url) : null;
  return !!who && names.includes(who);
}
// A scheduled run that could not start (no open tab has the extension loaded and none shows your profile page) is written to
// the session log, so the log page explains why nothing was updated.
async function logSkippedScheduledRun(openTabs) {
  try {
    const ts = Date.now();
    await SHARED.appendUpdaterLogs([
      { ts, run: ts, message: `ℹ Scheduled update skipped — none of the ${openTabs} open warframe.market tab${openTabs === 1 ? '' : 's'} has the extension loaded (opened before it was reloaded) and none shows your profile page. Refresh one warframe.market tab.` },
      { ts, run: ts, meta: { onlyVisible: null, trigger: 'scheduled' } },
    ]);
  } catch { /* nowhere to report to */ }
}
// 'started' = the tab began the update, 'busy' = an update is already going on there (or it shows another tab's run), false = no answer
async function sendAutoRun(tab) {
  try {
    const reply = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_AUTO_RUN' });
    if (reply && reply.ok) return 'started';
    if (reply && reply.busy) return 'busy';
    return false;
  } catch { return false; }
}
// START_WATCH_MS after a scheduled run was triggered: when the schedule still says "starting" (nothing re-armed it) and no update is
// running, the run never started (its page died first, nobody answered ...). It is noted in the log and a fresh interval is counted,
// instead of the schedule stalling with "Update starting…" shown for ever.
async function checkScheduledRunStarted() {
  const { wfmuUpdaterSchedule } = await chrome.storage.local.get(['wfmuUpdaterSchedule']);
  const s = wfmuUpdaterSchedule || {};
  if (!s.enabled || !Number(s.nextRunAt) || Number(s.nextRunAt) > Date.now()) return; // re-armed already: the run finished or was skipped
  if (isRunFresh(await getRun())) return; // it is running; its end arms the next one
  try {
    if (SHARED) {
      const ts = Date.now();
      await SHARED.appendUpdaterLogs([
        { ts, run: ts, message: 'ℹ Scheduled update did not start — the next one was scheduled a full interval from now' },
        { ts, run: ts, meta: { onlyVisible: null, trigger: 'scheduled' } },
      ]);
    }
  } catch { /* nowhere to report to */ }
  await armNextRun();
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'OPEN_PAGE' && msg.page) {
    const url = chrome.runtime.getURL(`${msg.page}.html`);
    chrome.tabs.query({ url }).then((tabs) => {
      if (tabs.length > 0) {
        chrome.tabs.update(tabs[0].id, { active: true });
        chrome.windows.update(tabs[0].windowId, { focused: true });
      } else {
        chrome.tabs.create({ url });
      }
      sendResponse({ ok: true });
    });
    return true;
  }

  // Only background.js can call chrome.tabs.create; this relays the
  // "view log" click from the widget into a real new tab.
  if (msg?.type === 'OPEN_LOGS_PAGE') {
    chrome.tabs.create({ url: chrome.runtime.getURL('logs.html') });
    return;
  }

  if (msg?.type === 'PROXY_FETCH') {
    (async () => {
      try {
        const tabs = await chrome.tabs.query({ url: 'https://warframe.market/*' });
        if (!tabs.length) { sendResponse({ ok: false, error: 'no_warframe_tab' }); return; }
        const result = await chrome.tabs.sendMessage(tabs[0].id, { type: 'DO_FETCH', url: msg.url, fetchOptions: msg.fetchOptions });
        sendResponse(result);
      } catch (err) {
        sendResponse({ ok: false, error: String(err?.message || err) });
      }
    })();
    return true;
  }

  // After a run the page asks for the PROFILE page of the logged-in user to be refreshed (that page lists the orders that were just
  // relisted). Only tabs whose address is exactly https://warframe.market/profile/<name> are reloaded, foreground or background.
  // The tab that sent the message is left alone (it runs its own countdown) and discarded tabs are skipped, because the browser
  // reloads them anyway when you open them.
  if (msg?.type === 'REFRESH_PROFILE_TABS') {
    (async () => {
      try {
        const names = (msg.names || []).map((n) => String(n).toLowerCase()).filter(Boolean);
        const tabs = await chrome.tabs.query({ url: 'https://warframe.market/*' });
        let reloaded = 0;
        for (const t of tabs) {
          if (t.id === sender.tab?.id || t.discarded) continue;
          if (isProfileOf(t, names)) { chrome.tabs.reload(t.id); reloaded++; }
        }
        sendResponse({ ok: true, reloaded });
      } catch (err) { sendResponse({ ok: false, error: String(err?.message || err) }); }
    })();
    return true;
  }
  // a page that finished an interrupted run itself (the state and the log are already written) tells us only to stop the watch and re-arm the schedule
  if (msg?.type === 'UPDATER_RUN_INTERRUPTED') { chrome.alarms.clear(RUN_WATCH_ALARM); if (msg.scheduled) armNextRun('the page reported its update interrupted'); sendResponse({ ok: true }); return; }
  // a page asks for its own tab id (a refreshed page uses it to recognise that it was the one running an update)
  if (msg?.type === 'GET_TAB_ID') { sendResponse({ ok: true, tabId: sender.tab ? sender.tab.id : null }); return; }
  // the tab that runs an update reports start / end; the start reply tells it its own tab id (so a closed tab can be recognised)
  if (msg?.type === 'UPDATER_RUN_STARTED') {
    chrome.alarms.create(RUN_WATCH_ALARM, { periodInMinutes: 0.5 });
    sendResponse({ ok: true, tabId: sender.tab ? sender.tab.id : null });
    return;
  }
  if (msg?.type === 'UPDATER_RUN_ENDED') { chrome.alarms.clear(RUN_WATCH_ALARM); sendResponse({ ok: true }); return; }
  // a widget has shown "Update starting…" for a long time: when the schedule really is overdue and nothing is running, count a fresh interval
  if (msg?.type === 'UPDATER_SCHEDULE_OVERDUE') {
    (async () => {
      try {
        const { wfmuUpdaterSchedule } = await chrome.storage.local.get(['wfmuUpdaterSchedule']);
        const s = wfmuUpdaterSchedule || {};
        if (s.enabled && Number(s.nextRunAt) && Date.now() - Number(s.nextRunAt) > 60000 && !isRunFresh(await getRun())) await armNextRun('a widget reported the schedule overdue');
      } catch { /* try again on the next nudge */ }
      sendResponse({ ok: true });
    })();
    return true;
  }
  if (msg?.type === 'UPDATER_OWNER_GONE') {
    getRun().then((run) => (run && run.running && run.runId === msg.runId ? abandonRun(run, msg.reason === 'refresh' ? 'refresh' : 'closed') : null)).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'UPDATER_SCHEDULE_CHANGED') {
    applyScheduleFromStorage(true).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'UPDATER_RUN_FINISHED') {
    armNextRun().then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
  if (msg?.type === 'DATA_SYNC_SCHEDULE_CHANGED') {
    applySyncScheduleFromStorage().then(() => { runSyncIfDue(); sendResponse({ ok: true }); });
    return true;
  }
});

// Clicking the toolbar icon opens Settings.
chrome.action.onClicked.addListener(() => {
  const url = chrome.runtime.getURL('settings.html');
  chrome.tabs.query({ url }).then((tabs) => {
    if (tabs.length > 0) {
      chrome.tabs.update(tabs[0].id, { active: true });
      chrome.windows.update(tabs[0].windowId, { focused: true });
    } else {
      chrome.tabs.create({ url });
    }
  });
});
