// GaLib frontend

const $ = (sel) => document.querySelector(sel);

// True only when the optional finder acquisition plugin (GaLib-Finder) is
// installed. When false, all download affordances are hidden and the
// library/reader stay fully usable. Confirmed via /api/features on boot.
let HAS_FINDER = true;

const els = {
  openDownload: $("#open-download"),
  downloadModal: $("#download-modal"),
  url: $("#series-url"),
  chapters: $("#chapters"),
  download: $("#download"),
  cancel: $("#cancel"),
  log: $("#log"),
  library: $("#library"),
  inprogress: $("#inprogress"),
  inprogressSection: $("#inprogress-section"),
  finished: $("#finished"),
  finishedSection: $("#finished-section"),
  modal: $("#chapters-modal"),
  chaptersTitle: $("#chapters-title"),
  chaptersList: $("#chapters-list"),
  chaptersReset: $("#chapters-reset"),
  seriesDetail: $("#series-detail"),
  navToggle: $("#nav-toggle"),
  navBackdrop: $("#nav-backdrop"),
  topbarActions: $(".topbar-actions"),
  refreshLibrary: $("#refresh-library"),
  reader: $("#reader"),
  leaves: $("#reader-leaves"),
  companion: $("#reader-companion"),
  readerImg: $("#reader-img"),
  readerChapterBtn: $("#reader-chapter-btn"),
  readerChapterLabel: $("#reader-chapter-label"),
  readerChapterPicker: $("#reader-chapter-picker"),
  readerChapterPickerBackdrop: $("#reader-chapter-picker-backdrop"),
  readerChapterList: $("#reader-chapter-list"),
  readerCounter: $("#reader-counter"),
  readerBar: $(".reader-bar"),
  readerClose: $("#reader-close"),
  readerCrop: $("#reader-crop"),
  readerSpread: $("#reader-spread"),
  readerRefresh: $("#reader-refresh"),
  readerRefreshPanel: $("#reader-refresh-panel"),
  readerRefreshSlider: $("#reader-refresh-slider"),
  readerRefreshValue: $("#reader-refresh-value"),
  readerFlash: $("#reader-flash"),
  readerStage: $(".reader-stage"),
  hitLeft: $("#reader-hit-left"),
  hitCenter: $("#reader-hit-center"),
  hitRight: $("#reader-hit-right"),
  hitSideLeft: $("#reader-hit-side-left"),
  hitSideRight: $("#reader-hit-side-right"),
  hitBack: $("#reader-hit-back"),
  hitMenu: $("#reader-hit-menu"),
  transition: $("#reader-transition"),
  transitionLabel: document.querySelector("#reader-transition .rt-label"),
  transitionTitle: document.querySelector("#reader-transition .rt-title"),
};

let currentJob = null;
let pollTimer = null;

// ---------- helpers ----------

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (res.status === 401) {
    // Session expired / not signed in — bounce to the login page.
    window.location.href = "/login";
    return new Promise(() => {}); // halt this call; navigation is underway
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function initials(title) {
  return title.split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase();
}

// ---------- download modal ----------

function openDownloadModal() {
  els.downloadModal.classList.remove("hidden");
  els.url.focus();
}

function closeDownloadModal() {
  els.downloadModal.classList.add("hidden");
}

// ---------- nav drawer (mobile) ----------

function closeNavDrawer() {
  els.topbarActions.classList.remove("open");
  els.navBackdrop.classList.remove("open");
  els.navToggle.setAttribute("aria-expanded", "false");
}

els.navToggle.addEventListener("click", (e) => {
  e.stopPropagation();
  const open = els.topbarActions.classList.toggle("open");
  els.navBackdrop.classList.toggle("open", open);
  els.navToggle.setAttribute("aria-expanded", String(open));
});

els.navBackdrop.addEventListener("click", closeNavDrawer);

els.openDownload.addEventListener("click", closeNavDrawer);
document.querySelector(".topbar-actions .ext").addEventListener("click", closeNavDrawer);

// ---------- refresh ----------

let refreshing = false;
async function refreshLibrary() {
  if (refreshing) return;
  refreshing = true;
  closeNavDrawer();
  els.refreshLibrary.classList.remove("spinning");
  // reflow so the animation restarts on rapid taps
  void els.refreshLibrary.offsetWidth;
  els.refreshLibrary.classList.add("spinning");
  els.refreshLibrary.disabled = true;
  try {
    await loadProgress();
    await loadLibrary();
  } finally {
    refreshing = false;
    els.refreshLibrary.disabled = false;
  }
}
els.refreshLibrary.addEventListener("click", refreshLibrary);
els.refreshLibrary.addEventListener("animationend", () => {
  els.refreshLibrary.classList.remove("spinning");
});

// ---------- download modal ----------

els.openDownload.addEventListener("click", openDownloadModal);
els.downloadModal.addEventListener("click", (e) => {
  if (e.target === els.downloadModal || e.target.hasAttribute("data-close-modal")) {
    closeDownloadModal();
  }
});

els.download.addEventListener("click", async () => {
  const url = els.url.value.trim();
  const chapters = els.chapters.value.trim();
  if (!url) {
    alert("Paste a Weeb Central series link first.");
    return;
  }
  els.log.textContent = "";
  els.log.classList.remove("hidden");
  els.download.disabled = true;
  els.cancel.classList.remove("hidden");
  try {
    const res = await api("/api/download", {
      method: "POST",
      body: JSON.stringify({ url, chapters }),
    });
    if (!res.ok) {
      throw new Error(res.error || "Failed to start");
    }
    currentJob = { id: res.job_id, next: 0 };
    pollJob();
  } catch (e) {
    appendLog("ERROR: " + e.message);
    finishJob();
  }
});

els.cancel.addEventListener("click", async () => {
  if (!currentJob) return;
  await fetch(`/api/jobs/${currentJob.id}/cancel`, { method: "POST" });
  appendLog("Cancelling…");
});

function appendLog(line) {
  els.log.textContent += (els.log.textContent ? "\n" : "") + line;
  els.log.scrollTop = els.log.scrollHeight;
}

async function pollJob() {
  if (!currentJob) return;
  try {
    const res = await api(`/api/jobs/${currentJob.id}?since=${currentJob.next}`);
    currentJob.next = res.next;
    for (const line of res.lines) appendLog(line);
    if (res.done) {
      finishJob();
      loadLibrary();
      return;
    }
  } catch (e) {
    appendLog("Polling error: " + e.message);
  }
  pollTimer = setTimeout(pollJob, 1000);
}

function finishJob() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
  currentJob = null;
  els.download.disabled = false;
  els.cancel.classList.add("hidden");
}

// ---------- reading progress (server-synced, offline-durable) ----------

// In-memory mirror of the reading progress. It is written through to
// localStorage on every change (so a reload or an offline session never loses a
// position) and reconciled with the server — newest-wins per chapter — whenever
// we can reach it. Chapters carry an `updated` epoch-seconds stamp; the server
// sets its own on write, and offline edits stamp a local clock so the merge can
// pick a winner.
let progress = { series: {} };

const PROGRESS_KEY = "manga-dl.progress";

function nowTs() {
  return Date.now() / 1000;
}

function loadLocalProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "null");
    if (raw && raw.series && typeof raw.series === "object") return raw;
  } catch {}
  return { series: {} };
}

function saveLocalProgress(p) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {}
}

// A chapter entry is worth pushing to the server only if it actually records
// something (a page read into, or an explicit read mark) — never a bare stub.
function chapterHasData(ch) {
  return !!(ch && ((ch.page || 0) > 0 || ch.read || (ch.pages || 0) > 0));
}

function pushFields(ch) {
  const fields = { page: ch.page || 0, pages: ch.pages || 0, read: !!ch.read };
  if (Number.isInteger(ch.panel)) fields.panel = ch.panel;
  return fields;
}

// Merge two progress maps chapter-by-chapter, newest `updated` wins. Returns the
// merged map plus the list of chapters where the local copy is the winner and so
// must be pushed to catch the server up.
function mergeProgress(local, server) {
  const merged = { series: {} };
  const localNewer = [];
  const names = new Set([
    ...Object.keys(local.series || {}),
    ...Object.keys(server.series || {}),
  ]);
  for (const name of names) {
    const ls = local.series[name];
    const ss = server.series[name];
    if (!ss) {
      merged.series[name] = ls;
      for (const [file, ch] of Object.entries(ls.chapters || {})) {
        if (chapterHasData(ch)) localNewer.push({ series: name, chapter: file, fields: pushFields(ch) });
      }
      continue;
    }
    if (!ls) {
      merged.series[name] = ss;
      continue;
    }
    const ms = { current: null, chapters: {}, updated: Math.max(ls.updated || 0, ss.updated || 0) };
    const files = new Set([
      ...Object.keys(ls.chapters || {}),
      ...Object.keys(ss.chapters || {}),
    ]);
    for (const file of files) {
      const lc = ls.chapters?.[file];
      const sc = ss.chapters?.[file];
      if (lc && (!sc || (lc.updated || 0) > (sc.updated || 0))) {
        ms.chapters[file] = lc;
        if (chapterHasData(lc)) localNewer.push({ series: name, chapter: file, fields: pushFields(lc) });
      } else {
        ms.chapters[file] = sc;
      }
    }
    ms.current = (ls.updated || 0) > (ss.updated || 0)
      ? (ls.current ?? ss.current ?? null)
      : (ss.current ?? ls.current ?? null);
    merged.series[name] = ms;
  }
  return { merged, localNewer };
}

async function pushLocalNewer(list) {
  for (const { series, chapter, fields } of list) {
    try {
      const res = await api("/api/progress", {
        method: "POST",
        body: JSON.stringify({ series, chapter, ...fields }),
      });
      if (res && res.entry) progress.series[series] = res.entry;
    } catch {
      break; // still offline — leave the rest queued for next sync
    }
  }
  saveLocalProgress(progress);
}

// Reconcile local + server. Always seeds `progress` from local first, so even a
// failed fetch leaves us with the durable copy rather than a wiped map.
async function loadProgress() {
  const local = loadLocalProgress();
  progress = local;
  let server;
  try {
    server = await api("/api/progress");
  } catch {
    await migrateLocalReads();
    return; // offline: keep the local copy intact
  }
  if (!server || !server.series) server = { series: {} };
  const { merged, localNewer } = mergeProgress(local, server);
  progress = merged;
  saveLocalProgress(progress);
  await migrateLocalReads();
  await pushLocalNewer(localNewer);
}

// When connectivity returns, replay any progress the server hasn't heard about.
let progressFlushTimer = null;
window.addEventListener("online", () => {
  clearTimeout(progressFlushTimer);
  progressFlushTimer = setTimeout(() => { loadProgress(); }, 500);
});

// One-time: lift any read-marks left in this browser's localStorage up to the server.
async function migrateLocalReads() {
  const KEY = "manga-dl.read";
  let raw;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    raw = [];
  }
  if (!Array.isArray(raw) || !raw.length) return;
  for (const k of raw) {
    const idx = k.indexOf("::");
    if (idx < 0) continue;
    const name = k.slice(0, idx);
    const file = k.slice(idx + 2);
    if (isRead(name, file)) continue;
    try {
      await api("/api/progress", {
        method: "POST",
        body: JSON.stringify({ series: name, chapter: file, read: true }),
      });
    } catch {}
  }
  try {
    const data = await api("/api/progress");
    if (data && data.series) progress = data;
  } catch {}
  localStorage.removeItem(KEY);
}

function seriesProgress(name) {
  return progress.series[name] || null;
}

function chapterProgress(name, file) {
  const s = progress.series[name];
  return (s && s.chapters && s.chapters[file]) || null;
}

function isRead(name, file) {
  const c = chapterProgress(name, file);
  return !!(c && c.read);
}

function readCount(name) {
  const s = progress.series[name];
  if (!s || !s.chapters) return 0;
  return Object.values(s.chapters).filter((c) => c && c.read).length;
}

// Update one chapter's progress: mirror it in memory, persist it locally *now*
// (so it survives a reload or an offline stretch), then try to sync the server.
async function saveProgress(name, file, fields) {
  const s = progress.series[name] || (progress.series[name] = { current: null, chapters: {} });
  if (!s.chapters) s.chapters = {};
  const c = s.chapters[file] || (s.chapters[file] = { page: 0, pages: 0, read: false });
  if (fields.page != null) c.page = fields.page;
  if (fields.page != null) {
    if (fields.panel != null) c.panel = fields.panel;
    else delete c.panel;
  }
  if (fields.pages != null) c.pages = fields.pages;
  if (fields.read != null) c.read = fields.read;
  else if (c.pages && c.page >= c.pages - 1) c.read = true;
  const ts = nowTs();
  c.updated = ts;
  if (fields.page != null) s.current = file;
  s.updated = ts;
  saveLocalProgress(progress); // durable before the network is even attempted
  try {
    const res = await api("/api/progress", {
      method: "POST",
      body: JSON.stringify({ series: name, chapter: file, ...fields }),
    });
    if (res && res.entry) {
      progress.series[name] = res.entry;
      saveLocalProgress(progress);
    }
  } catch {
    // Offline: the local copy already holds it; loadProgress() will push later.
  }
}

// Reading a chapter implies the earlier ones are done: mark everything that
// sorts before `chapterFile` as read (the current chapter is left alone until
// finished normally). Server resolves the ordering and writes in one go.
async function markReadThrough(name, chapterFile, chapterFiles) {
  // Persist the catch-up marks locally first, using the ordered chapter-file
  // list the caller already has, so read-through still records while offline.
  if (Array.isArray(chapterFiles)) {
    const cut = chapterFiles.indexOf(chapterFile);
    if (cut > 0) {
      const s = progress.series[name] || (progress.series[name] = { current: null, chapters: {} });
      if (!s.chapters) s.chapters = {};
      const ts = nowTs();
      let changed = false;
      for (const file of chapterFiles.slice(0, cut)) {
        const c = s.chapters[file] || (s.chapters[file] = { page: 0, pages: 0, read: false });
        if (!c.read) { c.read = true; c.updated = ts; changed = true; }
      }
      if (changed) { s.updated = ts; saveLocalProgress(progress); }
    }
  }
  try {
    const res = await api("/api/progress/read-through", {
      method: "POST",
      body: JSON.stringify({ series: name, chapter: chapterFile }),
    });
    if (res && res.entry) {
      progress.series[name] = res.entry;
      saveLocalProgress(progress);
    }
  } catch {}
}

// ---------- library ----------

let allSeries = [];

async function loadLibrary() {
  try {
    const res = await api("/api/library");
    allSeries = res.series || [];
    renderSections();
  } catch (e) {
    els.library.innerHTML = `<div class="lib-empty">Couldn't load library: ${e.message}</div>`;
  }
}

// A series is "finished" once every chapter is marked read.
function isFinished(s) {
  return s.chapter_count > 0 && readCount(s.name) >= s.chapter_count;
}

// "In progress" = has a resume pointer and isn't finished.
function isInProgress(s) {
  if (isFinished(s)) return false;
  const sp = seriesProgress(s.name);
  return !!(sp && sp.current);
}

// Fill a hide-when-empty section.
function fillSection(sectionEl, gridEl, items, kind) {
  gridEl.innerHTML = "";
  if (items.length) {
    sectionEl.classList.remove("hidden");
    for (const s of items) gridEl.appendChild(renderCard(s, kind));
  } else {
    sectionEl.classList.add("hidden");
  }
}

function renderSections() {
  const inprog = allSeries.filter(isInProgress);
  const finished = allSeries.filter(isFinished);
  const rest = allSeries.filter((s) => !isInProgress(s) && !isFinished(s));

  fillSection(els.inprogressSection, els.inprogress, inprog, "inprogress");
  fillSection(els.finishedSection, els.finished, finished, "complete");

  // "In Library" is the always-visible section (it holds Refresh).
  els.library.innerHTML = "";
  if (!allSeries.length) {
    els.library.innerHTML = HAS_FINDER
      ? `<div class="lib-empty">Nothing downloaded yet. Tap “Download manga” to start.</div>`
      : `<div class="lib-empty">Your library is empty. Add manga to your library folder to read them here.</div>`;
    return;
  }
  if (!rest.length) {
    els.library.innerHTML = `<div class="lib-empty">Nothing new to start — see the sections above and below.</div>`;
    return;
  }
  for (const s of rest) els.library.appendChild(renderCard(s, "library"));
}

function seriesCoverUrl(name) {
  const base = `/api/series/${encodeURIComponent(name)}/cover`;
  const current = seriesProgress(name)?.current;
  return current ? base + "?chapter=" + encodeURIComponent(current) : base;
}

function renderCard(s, kind) {
  const card = document.createElement("div");
  card.className = "series-card";
  const cover = s.has_cover
    ? `<img class="cover" src="${seriesCoverUrl(s.name)}" alt="" loading="lazy">`
    : `<div class="cover-placeholder">${escapeHtml(initials(s.title))}</div>`;

  if (kind === "inprogress") {
    const sp = seriesProgress(s.name);
    const cp = sp && sp.current ? chapterProgress(s.name, sp.current) : null;
    const read = readCount(s.name);
    const niceName = sp && sp.current ? chapterDisplayName(sp.current) : "";
    const where = `pg ${((cp && cp.page) || 0) + 1}/${(cp && cp.pages) || "?"}`;
    let sub = `${s.chapter_count} chapter${s.chapter_count === 1 ? "" : "s"}`;
    if (read) sub += ` · ${read} read`;
    card.innerHTML = `
      ${cover}
      <div class="resume-strip" title="${escapeHtml(niceName)}">
        <span class="resume-ch">${escapeHtml(niceName)}</span>
        <span class="resume-pg">${where}</span>
      </div>
      <div class="series-meta">
        <p class="title">${escapeHtml(s.title)}</p>
        <div class="sub">${sub}</div>
        <div class="card-actions">
          <button class="btn primary act-continue">Continue</button>
          <button class="btn ghost act-chapters">Chapters</button>
        </div>
      </div>
    `;
    card.querySelector(".act-continue").addEventListener("click", (e) => {
      e.stopPropagation();
      continueSeries(s);
    });
    card.querySelector(".act-chapters").addEventListener("click", (e) => {
      e.stopPropagation();
      openChapters(s);
    });
    card.addEventListener("click", () => continueSeries(s));
  } else {
    // Library / Complete: cover + title + count only. Tap the card to browse.
    const sub = `${s.chapter_count} chapter${s.chapter_count === 1 ? "" : "s"}`;
    card.innerHTML = `
      ${cover}
      <div class="series-meta">
        <p class="title">${escapeHtml(s.title)}</p>
        <div class="sub">${sub}</div>
      </div>
    `;
    card.addEventListener("click", () => openChapters(s));
  }
  return card;
}

// ---------- chapter list ----------

let chaptersSeries = null;
let chaptersRequestGeneration = 0;
let seriesChapterPicker = null;
let readerChapterPicker = null;
const chapterDisplayName = ChapterPicker.displayName;

function pickerAnchor(chapters, seriesName, currentFile) {
  const current = chapters.findIndex((chapter) => chapter.file === currentFile);
  if (current >= 0) {
    const saved = chapterProgress(seriesName, chapters[current].file);
    if (!saved || !saved.read) return current;
  }
  const nextUnread = chapters.findIndex((chapter, index) => {
    const saved = chapterProgress(seriesName, chapter.file);
    return (current < 0 || index > current) && (!saved || !saved.read);
  });
  return nextUnread >= 0 ? nextUnread : Math.max(current, 0);
}

function knownPages(chapter, saved) {
  if (Number.isInteger(chapter.pages)) return chapter.pages;
  return saved && Number.isInteger(saved.pages) ? saved.pages : null;
}

const STATUS_LABELS = { 1: "Ongoing", 2: "Completed", 3: "Licensed", 5: "Cancelled", 6: "Hiatus" };

function renderSeriesDetail(series, d, hasCover) {
  d = d || {};
  const cover = hasCover
    ? `<img class="sd-cover" src="${seriesCoverUrl(series.name)}" alt="">`
    : "";
  const author = d.author ? escapeHtml(d.author) : "";
  const artist = d.artist && d.artist !== d.author ? escapeHtml(d.artist) : "";
  let people = "";
  if (author) people += `<span class="label">Story</span> ${author}`;
  if (artist) people += `${people ? "<br>" : ""}<span class="label">Art</span> ${artist}`;
  const peopleEl = people ? `<div class="sd-people">${people}</div>` : "";
  const status = STATUS_LABELS[d.status];
  const statusEl = status ? `<span class="sd-status">${status}</span>` : "";
  const genres = (d.genre || []).map((g) => `<span class="sd-genre">${escapeHtml(g)}</span>`).join("");
  const genreEl = genres ? `<div class="sd-genres">${genres}</div>` : "";
  const desc = d.description ? `<p class="sd-desc">${escapeHtml(d.description)}</p>` : "";

  if (!cover && !peopleEl && !statusEl && !genreEl && !desc) {
    els.seriesDetail.innerHTML = ""; // nothing to show; CSS hides the empty box
    return;
  }
  els.seriesDetail.innerHTML = `
    <div class="sd-top">
      ${cover}
      <div class="sd-meta">${peopleEl}${statusEl}${genreEl}</div>
    </div>
    ${desc}
  `;
}

async function openChapters(series) {
  const requestGeneration = ++chaptersRequestGeneration;
  if (seriesChapterPicker) seriesChapterPicker.clear();
  chaptersSeries = series;
  els.chaptersTitle.textContent = series.title;
  els.seriesDetail.innerHTML = "";
  els.chaptersList.innerHTML = "<div class='lib-empty' style='padding:18px'>Loading…</div>";
  els.modal.classList.remove("hidden");
  try {
    const res = await api(`/api/series/${encodeURIComponent(series.name)}/chapters`);
    if (requestGeneration !== chaptersRequestGeneration) return;
    renderSeriesDetail(series, res.details, res.has_cover);
    if (!res.chapters.length) {
      els.chaptersList.innerHTML = "<div class='lib-empty' style='padding:18px'>No chapters yet.</div>";
      return;
    }
    const sp = seriesProgress(series.name);
    const currentFile = sp && sp.current;
    if (!seriesChapterPicker) {
      seriesChapterPicker = ChapterPicker.create({
        list: els.chaptersList,
        scroller: els.chaptersList.parentElement,
      });
    }
    seriesChapterPicker.reset(res.chapters, (ch) => {
      const row = document.createElement("div");
      row.className = "chap-item";
      const cp = chapterProgress(series.name, ch.file);
      if (cp && cp.read) row.classList.add("read");
      if (ch.file === currentFile) row.classList.add("current");
      const niceName = chapterDisplayName(ch.file);
      let badge = "";
      const pages = knownPages(ch, cp);
      if (ch.file === currentFile && cp && !cp.read) {
        badge = `<span class="chap-badge">on pg ${cp.page + 1}${pages === null ? "" : `/${pages}`}</span>`;
      } else if (cp && !cp.read && cp.page > 0) {
        badge = `<span class="chap-badge faint">pg ${cp.page + 1}${pages === null ? "" : `/${pages}`}</span>`;
      }
      row.innerHTML = `
        <button class="chap-read" title="Toggle read" aria-label="Toggle read">
          <span class="check">✓</span>
        </button>
        <span class="chap-name">${escapeHtml(niceName)}</span>
        ${badge}
        ${pages === null ? "" : `<span class="pages">${pages} page${pages === 1 ? "" : "s"}</span>`}
      `;
      return row;
    }, (i, event, row) => {
      const ch = res.chapters[i];
      if (!ch) return;
      if (event.target.closest(".chap-read")) {
        const nowRead = !row.classList.contains("read");
        saveProgress(series.name, ch.file, { read: nowRead });
        row.classList.toggle("read", nowRead);
      } else {
        closeModal();
        const cp = chapterProgress(series.name, ch.file);
        const start = cp && !cp.read ? (cp.page || 0) : 0;
        openReader(series, res.chapters, i, start);
      }
    }, pickerAnchor(res.chapters, series.name, currentFile));
  } catch (e) {
    if (requestGeneration !== chaptersRequestGeneration) return;
    els.chaptersList.innerHTML = `<div class='lib-empty' style='padding:18px'>Error: ${e.message}</div>`;
  }
}

function closeModal() {
  chaptersRequestGeneration += 1;
  if (seriesChapterPicker) seriesChapterPicker.clear();
  els.modal.classList.add("hidden");
}

els.modal.addEventListener("click", (e) => {
  if (e.target === els.modal || e.target.hasAttribute("data-close-modal")) closeModal();
});

// Wipe all read marks + the resume point for the open series, after confirming.
els.chaptersReset.addEventListener("click", async () => {
  if (!chaptersSeries) return;
  const ok = confirm(
    `Reset all reading progress for “${chaptersSeries.title}”?\n\n` +
    `This clears read marks and the resume point for every chapter. It can't be undone.`
  );
  if (!ok) return;
  try {
    await api("/api/progress/reset", {
      method: "POST",
      body: JSON.stringify({ series: chaptersSeries.name }),
    });
    delete progress.series[chaptersSeries.name];
    saveLocalProgress(progress); // keep the durable copy in step with the reset
    openChapters(chaptersSeries); // re-render the list with marks cleared
    loadLibrary();                // drop it out of "Continue reading"
  } catch (e) {
    alert("Couldn't reset progress: " + e.message);
  }
});

// Resume a series at its saved chapter + page (advancing past a finished chapter).
async function continueSeries(series) {
  const sp = seriesProgress(series.name);
  if (!sp || !sp.current) {
    openChapters(series);
    return;
  }
  try {
    const res = await api(`/api/series/${encodeURIComponent(series.name)}/chapters`);
    let idx = res.chapters.findIndex((c) => c.file === sp.current);
    if (idx < 0) {
      openChapters(series);
      return;
    }
    const cp = chapterProgress(series.name, sp.current);
    let start = 0;
    if (cp && cp.read) {
      // Current chapter is finished — jump to the next one if it exists.
      if (idx + 1 < res.chapters.length) idx += 1;
    } else if (cp) {
      start = cp.page || 0;
    }
    openReader(series, res.chapters, idx, start);
  } catch (e) {
    alert("Couldn't resume: " + e.message);
  }
}

// ---------- reader (right-to-left) ----------

let reader = null;

async function openReader(series, chapters, chapIdx, startPage = 0) {
  const chapter = chapters[chapIdx];
  const res = await api(
    `/api/series/${encodeURIComponent(series.name)}/chapters/${encodeURIComponent(chapter.file)}/pages`
  );
  reader = {
    series: series.name,
    seriesTitle: series.title,
    chapters,
    chapIdx,
    chapter: chapter.file,
    pages: res.pages,
    index: Math.min(Math.max(0, startPage), Math.max(0, res.pages - 1)),
  };
  const previous = chapterProgress(series.name, chapter.file);
  if (previous?.page === reader.index) reader.resumePanel = previous.panel;
  pageTurnsSinceRefresh = 0;
  updateReaderTitle();
  markReadThrough(series.name, chapter.file, chapters.map((c) => c.file)); // catch up earlier chapters
  els.reader.classList.remove("hidden");
  els.reader.classList.remove("chrome-hidden"); // open with the menu up, like HonLib
  positionMenuStrip();
  els.reader.focus();
  document.body.classList.add("reader-open"); // lock the page behind it
  // Push a history entry so the device/browser Back button closes the reader
  // instead of leaving the app.
  history.pushState({ readerOpen: true }, "");
  showPage();
}

function updateReaderTitle() {
  const niceName = chapterDisplayName(reader.chapter);
  els.readerChapterLabel.textContent = niceName;
}

// ---------- reader chapter picker ----------

function openChapterPicker() {
  if (!reader) return;
  closeRefreshPanel();
  const pickerReader = reader;
  if (!readerChapterPicker) {
    readerChapterPicker = ChapterPicker.create({
      list: els.readerChapterList,
      scroller: els.readerChapterList,
    });
  }
  els.readerChapterPicker.classList.add("open");
  readerChapterPicker.reset(pickerReader.chapters, (ch, i) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "rcp-item" + (i === pickerReader.chapIdx ? " current" : "");
    item.textContent = chapterDisplayName(ch.file);
    return item;
  }, (i) => {
    if (reader !== pickerReader) return;
    const previous = reader.chapIdx;
    closeChapterPicker();
    // Always start the chosen chapter at page 0 (lets you restart a chapter).
    if (i !== previous) switchChapter(i, false);
  }, pickerReader.chapIdx);
}

function closeChapterPicker() {
  if (readerChapterPicker) readerChapterPicker.clear();
  els.readerChapterPicker.classList.remove("open");
}

els.readerChapterBtn.addEventListener("click", openChapterPicker);
els.readerChapterPickerBackdrop.addEventListener("click", closeChapterPicker);

let transitionTimer = null;

function showChapterTransition(direction, ch) {
  const niceName = chapterDisplayName(ch.file);
  els.transitionLabel.textContent =
    direction === "next" ? "Next chapter" : "Previous chapter";
  els.transitionTitle.textContent = niceName;
  els.transition.classList.add("show");
  if (transitionTimer) clearTimeout(transitionTimer);
  transitionTimer = setTimeout(() => {
    els.transition.classList.remove("show");
  }, 1100);
}

async function switchChapter(newIdx, startAtEnd) {
  const ch = reader.chapters[newIdx];
  const direction = newIdx > reader.chapIdx ? "next" : "prev";
  // The chapter list doesn't carry page counts — fetch before swapping in,
  // otherwise reader.pages is undefined and the boundary checks in
  // nextPage/prevPage skip every page of the new chapter.
  const seriesName = reader.series;
  const res = await api(
    `/api/series/${encodeURIComponent(seriesName)}/chapters/${encodeURIComponent(ch.file)}/pages`
  );
  if (!reader || reader.series !== seriesName) return; // reader closed mid-await
  reader.chapIdx = newIdx;
  reader.chapter = ch.file;
  reader.pages = res.pages;
  reader.index = startAtEnd ? Math.max(0, res.pages - 1) : 0;
  reader.pageEdge = startAtEnd ? "bottom" : "top";
  updateReaderTitle();
  markReadThrough(reader.series, ch.file, reader.chapters.map((c) => c.file)); // catch up earlier chapters
  showChapterTransition(direction, ch);
  showPage();
}

// Crop empty margins (server-side). Opt-in, persisted, applies to all pages.
let cropEnabled = false;
try { cropEnabled = localStorage.getItem("manga-dl.crop") === "1"; } catch (_) {}

function updateCropSwitch() {
  els.readerCrop.setAttribute("aria-pressed", cropEnabled ? "true" : "false");
}

// Spread mode: rotate landscape (two-page) pages 90° to fill a portrait screen.
// Opt-in, persisted. Detection is by the loaded image's aspect ratio.
let spreadEnabled = false;
try { spreadEnabled = localStorage.getItem("manga-dl.spread") === "1"; } catch (_) {}

function updateSpreadSwitch() {
  els.readerSpread.setAttribute("aria-pressed", spreadEnabled ? "true" : "false");
}

const viewButton = $("#reader-view");
const viewPanel = $("#reader-view-panel");
const viewChoices = [...viewPanel.querySelectorAll("[data-view]")];
const dualViewport = matchMedia("(orientation: landscape) and (min-width: 640px)");
const portraitViewport = matchMedia("(orientation: portrait)");
let readingView = "page";
try {
  const saved = localStorage.getItem("manga-dl.readingView");
  if (viewChoices.some(choice => choice.dataset.view === saved)) readingView = saved;
  else if (localStorage.getItem("manga-dl.dual") === "1") readingView = "dual";
  else if (localStorage.getItem("manga-dl.fullWidth") === "1") readingView = "width";
} catch (_) {}

function dualActive() { return readingView === "dual" && dualViewport.matches; }
function updateReadingView() {
  const effective = readingView === "dual" && !dualActive() ? "page" : readingView;
  for (const choice of viewChoices) {
    const active = choice.dataset.view === effective;
    choice.setAttribute("aria-pressed", String(active));
    choice.disabled = choice.dataset.view === "dual" && !dualViewport.matches;
    if (active) {
      viewButton.replaceChildren(choice.querySelector("svg").cloneNode(true));
      viewButton.title = "Reading view: " + choice.textContent.trim();
      viewButton.setAttribute("aria-label", viewButton.title);
    }
  }
  GuidedReader.syncControls();
  updateRefreshButton();
  $("#dual-hint").hidden = dualViewport.matches;
  els.readerSpread.hidden = readingView !== "page";
  els.readerStage.classList.toggle("full-width-active", effective === "width");
}
function closeViewPanel() {
  viewPanel.hidden = true;
  viewButton.setAttribute("aria-expanded", "false");
}
viewButton.addEventListener("click", () => {
  if (!viewPanel.hidden) return closeViewPanel();
  closeRefreshPanel();
  viewPanel.hidden = false;
  viewButton.setAttribute("aria-expanded", "true");
  positionMenuStrip();
  viewPanel.querySelector('[data-view][aria-pressed="true"]').focus();
});
for (const choice of viewChoices) {
  choice.addEventListener("click", () => {
    readingView = choice.dataset.view;
    pageTurnsSinceRefresh = 0;
    refreshEvery = clampRefresh(localStorage.getItem(refreshKey()));
    try { localStorage.setItem("manga-dl.readingView", readingView); } catch (_) {}
    updateReadingView();
    if (readingView === "guided") {
      positionMenuStrip();
      $("#guided-options").scrollIntoView({ block: "nearest" });
    } else {
      closeViewPanel();
      viewButton.focus();
    }
    if (reader) showPage();
  });
}
document.addEventListener("pointerdown", event => {
  if (!viewPanel.hidden && !viewPanel.contains(event.target) && !viewButton.contains(event.target)) closeViewPanel();
});
dualViewport.addEventListener("change", () => {
  updateReadingView();
  if (reader && readingView === "dual") showPage();
});

// E-ink page refresh: after N forward page turns, flash the screen solid
// black→white to force a full waveform refresh and clear ghosting. 0 = off.
// Opt-in, persisted. Counts only forward turns (like the read direction).
let refreshEvery = 0;
function refreshKey() { return readingView === "guided" ? "manga-dl.panelRefresh" : "manga-dl.refresh"; }
try { refreshEvery = clampRefresh(localStorage.getItem(refreshKey())); } catch (_) {}
let pageTurnsSinceRefresh = 0;
let refreshFlashTimer = null;

function clampRefresh(v) {
  return Math.max(0, Math.min(25, Math.round(Number(v) || 0)));
}

function formatRefreshEvery(v) {
  const unit = readingView === "guided" ? "panel" : "page";
  return v > 0 ? `After ${v} ${unit}${v === 1 ? "" : "s"}` : "Off";
}

function updateRefreshButton() {
  const unit = readingView === "guided" ? "panel" : "page";
  const title = unit === "panel" ? "Panel refresh" : "Page refresh";
  $("#refresh-title").textContent = title;
  els.readerRefreshPanel.setAttribute("aria-label", title);
  els.readerRefresh.setAttribute("aria-label", title);
  els.readerRefresh.setAttribute("aria-pressed", String(refreshEvery > 0));
  els.readerRefresh.title = title + " · " + formatRefreshEvery(refreshEvery);
  els.readerRefreshSlider.setAttribute("aria-label", "Refresh every N " + unit + "s");
  $(".reader-refresh-copy").textContent = "Flash the screen after this many forward " + unit + " turns to clear e-ink ghosting. 0 turns it off.";
}

function updateRefreshPanelUI() {
  els.readerRefreshSlider.value = String(refreshEvery);
  els.readerRefreshValue.textContent = formatRefreshEvery(refreshEvery);
}

function closeRefreshPanel() {
  els.readerRefreshPanel.classList.add("hidden");
}

function toggleRefreshPanel() {
  if (els.readerRefreshPanel.classList.contains("hidden")) {
    updateRefreshPanelUI();
    els.readerRefreshPanel.classList.remove("hidden");
  } else {
    closeRefreshPanel();
  }
}

// Count one forward page turn; flash when the threshold is reached.
function noteForwardTurn() {
  if (!refreshEvery) return;
  pageTurnsSinceRefresh += 1;
  if (pageTurnsSinceRefresh >= refreshEvery) {
    pageTurnsSinceRefresh = 0;
    triggerReaderRefreshFlash();
  }
}

function triggerReaderRefreshFlash() {
  const flash = els.readerFlash;
  if (!flash) return;
  clearTimeout(refreshFlashTimer);
  // Paint solid black, hold, then solid white, hold — each long enough for the
  // panel to settle. A fast fade doesn't trigger a global e-ink update.
  flash.classList.remove("hidden", "phase-black", "phase-white");
  void flash.offsetWidth; // restart the transition from a clean state
  flash.classList.add("phase-black");
  refreshFlashTimer = setTimeout(() => {
    flash.classList.remove("phase-black");
    flash.classList.add("phase-white");
    refreshFlashTimer = setTimeout(() => {
      flash.classList.remove("phase-white");
      flash.classList.add("hidden");
    }, 400);
  }, 400);
}

// ---------- pinch-to-zoom ----------
// A translate+scale (composed with spread's rotate) applied inline to
// #reader-img. Pointer events on the stage drive it — two fingers pinch,
// one finger pans while zoomed, and a double-tap toggles between 1× and 2.5×.
const MAX_ZOOM = 5;
let zoomState = { scale: 1, tx: 0, ty: 0 };
const activePointers = new Map();
let pinchStart = null;
let panStart = null;
let lastTapAt = 0;
let lastTapPos = null;

function zoomTarget() { return els.companion.hidden ? els.readerImg : els.leaves; }

function isZoomed() { return zoomState.scale > 1.001; }

function applyZoomTransform() {
  const img = zoomTarget();
  const spread = els.readerStage.classList.contains("spread-active");
  const parts = [];
  if (zoomState.tx || zoomState.ty) parts.push(`translate(${zoomState.tx}px, ${zoomState.ty}px)`);
  if (zoomState.scale !== 1) parts.push(`scale(${zoomState.scale})`);
  if (spread) parts.push("rotate(90deg)");
  img.style.transform = parts.join(" ");
  els.reader.classList.toggle("is-zoomed", isZoomed());
}

function resetZoom() {
  zoomState = { scale: 1, tx: 0, ty: 0 };
  applyZoomTransform();
}

function clampPan() {
  const stage = els.readerStage.getBoundingClientRect();
  const w = zoomTarget().offsetWidth * zoomState.scale;
  const h = zoomTarget().offsetHeight * zoomState.scale;
  const maxX = Math.max(0, (w - stage.width) / 2);
  const maxY = Math.max(0, (h - stage.height) / 2);
  zoomState.tx = Math.max(-maxX, Math.min(maxX, zoomState.tx));
  zoomState.ty = Math.max(-maxY, Math.min(maxY, zoomState.ty));
}

function stageLocal(clientX, clientY) {
  const r = els.readerStage.getBoundingClientRect();
  return { x: clientX - (r.left + r.width / 2), y: clientY - (r.top + r.height / 2) };
}

// Taps are detected from pointerdown/up ourselves (HonLib's approach), not from
// `click`: iOS Safari drops the synthetic click after setPointerCapture, and
// e-ink WebViews drop it when a finger drifts a pixel. A tap is one finger,
// short, and near-stationary.
const TAP_SLOP_PX = 12;
const TAP_MAX_MS = 500;
let tapStart = null;

function onStagePointerDown(e) {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  activePointers.set(e.pointerId, stageLocal(e.clientX, e.clientY));
  try { els.readerStage.setPointerCapture(e.pointerId); } catch (_) {}
  tapStart = activePointers.size === 1 && e.isPrimary !== false
    ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() }
    : null; // a second finger makes it a pinch, never a tap
  if (activePointers.size === 2) {
    finishGuidedPan();
    const [a, b] = [...activePointers.values()];
    pinchStart = {
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      scale: zoomState.scale,
      tx: zoomState.tx,
      ty: zoomState.ty,
    };
    panStart = null;
    e.preventDefault();
  } else if (activePointers.size === 1 && readingView === "guided") {
    panStart = GuidedReader.startPan(reader?.guided, e.clientX, e.clientY);
    if (panStart) e.preventDefault();
  } else if (activePointers.size === 1 && isZoomed()) {
    const p = [...activePointers.values()][0];
    panStart = { x: p.x, y: p.y, tx: zoomState.tx, ty: zoomState.ty };
  }
}

function onStagePointerMove(e) {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, stageLocal(e.clientX, e.clientY));
  if (tapStart && tapStart.id === e.pointerId &&
      (Math.abs(e.clientX - tapStart.x) > TAP_SLOP_PX || Math.abs(e.clientY - tapStart.y) > TAP_SLOP_PX)) {
    tapStart = null;
  }
  if (readingView === "guided") {
    if (activePointers.size === 1 && !tapStart && panStart?.state) {
      GuidedReader.pan(panStart, e.clientX, e.clientY);
      e.preventDefault();
    }
    return;
  }
  if (activePointers.size >= 2 && pinchStart) {
    const [a, b] = [...activePointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let s = pinchStart.scale * (d / pinchStart.dist);
    s = Math.max(1, Math.min(MAX_ZOOM, s));
    const ratio = s / pinchStart.scale;
    zoomState.scale = s;
    // Keep the content point under the initial midpoint anchored under the
    // current midpoint (handles simultaneous pinch + pan).
    zoomState.tx = m.x - ratio * (pinchStart.mid.x - pinchStart.tx);
    zoomState.ty = m.y - ratio * (pinchStart.mid.y - pinchStart.ty);
    clampPan();
    applyZoomTransform();
    e.preventDefault();
  } else if (activePointers.size === 1 && panStart && isZoomed()) {
    const p = [...activePointers.values()][0];
    zoomState.tx = panStart.tx + (p.x - panStart.x);
    zoomState.ty = panStart.ty + (p.y - panStart.y);
    clampPan();
    applyZoomTransform();
    e.preventDefault();
  }
}

function finishGuidedPan() {
  if (!panStart?.dragging) return;
  const {state} = panStart;
  panStart = null;
  if (reader?.guided === state) GuidedReader.paint(state);
}

function onStagePointerUp(e) {
  finishGuidedPan();
  const tap = e.type === "pointerup" && tapStart && tapStart.id === e.pointerId &&
    activePointers.size === 1 && Date.now() - tapStart.t <= TAP_MAX_MS;
  tapStart = null;
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchStart = null;
  if (activePointers.size < 1) panStart = null;
  if (zoomState.scale <= 1.001) {
    // Snap back cleanly if a pinch out-then-in ended below 1×.
    resetZoom();
  }
  if (tap) onStageTap(e.clientX, e.clientY);
}

function onStageTap(clientX, clientY) {
  // HonLib pattern: while the menu is up, the first tap on the page puts it
  // away instead of turning, so dismissing never also flips the page.
  if (!els.reader.classList.contains("chrome-hidden")) {
    hideReaderChrome();
    return;
  }
  // While zoomed, single taps must not turn the page, and a double-tap
  // exits the zoom cleanly. (We don't offer double-tap-to-zoom-in because
  // it would race with the existing tap-to-turn-page gesture on every tap.)
  if (!isZoomed()) {
    turnAtStagePoint(clientX, clientY);
    return;
  }
  const now = Date.now();
  const pos = stageLocal(clientX, clientY);
  const isDouble =
    lastTapAt && now - lastTapAt < 300 && lastTapPos &&
    Math.hypot(pos.x - lastTapPos.x, pos.y - lastTapPos.y) < 40;
  if (isDouble) {
    resetZoom();
    lastTapAt = 0;
    lastTapPos = null;
  } else {
    lastTapAt = now;
    lastTapPos = pos;
  }
}

// Page zones, decided by where the tap landed on the stage (same layout the
// .hit overlays draw). RTL: the LEFT side advances, the RIGHT side goes back.
// Spread mode rotates them: top band forward, bottom band back, and the middle
// band's left/right flanks keep the portrait meaning.
function turnAtStagePoint(clientX, clientY) {
  const r = els.readerStage.getBoundingClientRect();
  const fx = (clientX - r.left) / r.width;
  const fy = (clientY - r.top) / r.height;
  if (els.readerStage.classList.contains("spread-active")) {
    if (fy < 0.33) return nextPage();
    if (fy > 0.67) return prevPage();
  }
  if (fx < 0.33) nextPage();
  else if (fx > 0.67) prevPage();
  else toggleFullscreen();
}

els.readerStage.addEventListener("pointerdown", onStagePointerDown);
els.readerStage.addEventListener("pointermove", onStagePointerMove);
els.readerStage.addEventListener("pointerup", onStagePointerUp);
els.readerStage.addEventListener("pointercancel", onStagePointerUp);

// Rotate + size a page for spread mode, given the image's natural dimensions
// (falling back to the live <img> when not supplied). A page is a "spread" when
// it's wider than it is tall; sizing makes that landscape image fit the portrait
// stage once rotated 90°.
function applySpreadLayout(natW, natH) {
  const img = els.readerImg;
  if (!natW || !natH) { natW = img.naturalWidth; natH = img.naturalHeight; }
  // A landscape spread takes precedence over full-width's portrait scrolling.
  // The full-width preference remains enabled and resumes on the next portrait
  // page; only the current page's layout changes.
  const active = readingView === "page" && portraitViewport.matches && spreadEnabled && natW > 0 && natW > natH;
  els.readerStage.classList.toggle("spread-active", active);
  if (!active) {
    img.style.width = "";
    img.style.height = "";
    applyZoomTransform();
    return;
  }
  const sw = els.readerStage.clientWidth;
  const sh = els.readerStage.clientHeight;
  const ar = natW / natH; // > 1 (landscape)
  // After rotating 90°, a box of width Wd / height Hd occupies (Hd × Wd) on
  // screen. Fit into the stage: Hd ≤ sw and Wd = ar·Hd ≤ sh.
  const Hd = Math.min(sw, sh / ar);
  img.style.width = ar * Hd + "px";
  img.style.height = Hd + "px";
  applyZoomTransform();
}

// Re-apply from the currently displayed image (resize / fullscreen / toggle).
function updateSpreadLayout() {
  if (reader?.guided && readingView === "guided") return GuidedReader.paint(reader.guided);
  applySpreadLayout();
  if (reader?.pairRatio && !els.companion.hidden) {
    els.leaves.style.height = Math.min(els.readerStage.clientHeight,
      els.readerStage.clientWidth / reader.pairRatio) + "px";
  }
}

window.addEventListener("resize", () => { updateSpreadLayout(); positionMenuStrip(); });

function pageUrl(idx) {
  const u = `/api/series/${encodeURIComponent(reader.series)}/chapters/${encodeURIComponent(reader.chapter)}/page/${idx}`;
  return cropEnabled ? u + "?crop=1" : u;
}

// Bumped on every page turn so a slow decode from an old turn can't apply late.
let pageToken = 0;

async function decodePage(url) {
  const image = new Image();
  image.src = url;
  try { await image.decode(); } catch (_) {}
  return image;
}

async function showPage() {
  if (!reader) return;
  const token = ++pageToken;
  const key = reader.chapter + "/" + reader.index;
  const same = reader.guided?.key === key;
  const storedPanel = same ? reader.guided.index : reader.resumePanel;
  delete reader.resumePanel;
  reader.guided = null;
  els.readerStage.classList.remove("guided");
  els.leaves.style.transition = "";
  reader.visiblePages = 1;
  const url = pageUrl(reader.index);
  const metadata = readingView === "guided" ? GuidedReader.frames(url) : null;
  const dual = dualActive();
  const backward = reader.pageEdge === "bottom";
  const adjacent = reader.index + (backward ? -1 : 1);
  // Remember actual boundaries so reversing at an odd trailing page or a wide
  // illustration returns to exactly the same spread.
  reader.spreads ??= new Map();
  const historyKey = reader.chapter + "/" + (cropEnabled ? "cropped/" : "original/");
  const knownSingle = reader.spreads.get(historyKey + reader.index) === 1;
  const candidate = dual && !knownSingle && adjacent >= 0 && adjacent < reader.pages;
  reader.loadingSpread = dual;
  const [probe, neighbor] = await Promise.all([
    decodePage(url), candidate ? decodePage(pageUrl(adjacent)) : null,
  ]);
  if (token !== pageToken || !reader) return;
  const portrait = image => image && image.naturalWidth > 0 && image.naturalWidth <= image.naturalHeight;
  const paired = portrait(probe) && portrait(neighbor);
  const first = paired && backward ? neighbor : probe;
  const second = paired && backward ? probe : neighbor;
  if (paired && backward) reader.index = adjacent;
  reader.visiblePages = paired ? 2 : 1;
  const end = reader.index + reader.visiblePages;
  if (dual) {
    reader.spreads.set(historyKey + reader.index, reader.visiblePages);
    reader.spreads.set(historyKey + (end - 1), reader.visiblePages);
  }
  reader.loadingSpread = false;
  els.readerCounter.textContent = paired
    ? `${reader.index + 1}–${end} / ${reader.pages}`
    : `${reader.index + 1} / ${reader.pages}`;
  if (!metadata) saveReaderProgress();
  resetZoom();
  els.readerImg.style.transform = "";
  els.leaves.style.transform = "";
  els.leaves.classList.toggle("paired", Boolean(paired));
  els.companion.hidden = !paired;
  reader.pairRatio = paired ? first.naturalWidth / first.naturalHeight + second.naturalWidth / second.naturalHeight : 0;
  if (paired) els.companion.src = second.src;
  else els.leaves.style.height = "";
  els.readerImg.src = first.src;
  applySpreadLayout(first.naturalWidth, first.naturalHeight);
  if (paired) updateSpreadLayout();
  // New pages start at the top when reading forward and at the bottom when
  // reading backward. Waiting a frame lets the new full-width image establish
  // its scroll height before the edge is selected.
  const edge = reader.pageEdge || "top";
  reader.pageEdge = "top";
  try { await els.readerImg.decode(); } catch (_) {}
  if (token !== pageToken || !reader) return;
  requestAnimationFrame(() => {
    if (token !== pageToken || !reader) return;
    els.readerStage.scrollTop = edge === "bottom"
      ? Math.max(0, els.readerStage.scrollHeight - els.readerStage.clientHeight)
      : 0;
  });

  if (metadata) {
    const frames = await metadata;
    if (token !== pageToken || !reader) return;
    const sequence = GuidedReader.steps(frames.length);
    const index = sequence.includes(storedPanel) ? storedPanel : backward ? sequence[sequence.length - 1] : sequence[0];
    if (els.readerImg.naturalWidth) {
      reader.guided = {key, frames, index, width: els.readerImg.naturalWidth, height: els.readerImg.naturalHeight};
      GuidedReader.paint(reader.guided);
      if (reader.enteredForward && frames[index]) noteForwardTurn();
    }
    reader.enteredForward = false;
    saveReaderProgress();
    if (end < reader.pages) GuidedReader.frames(pageUrl(end));
  }

  // preload the following page
  if (end < reader.pages) {
    const pre = new Image();
    pre.src = pageUrl(end);
  }
}

// Safety net for the rare path where decode() didn't give us dimensions in time.
els.readerImg.addEventListener("load", updateSpreadLayout);

// Debounce progress writes so rapid page turns don't spam the server.
let progressSaveTimer = null;
function readerProgressFields() {
  const fields = { page: reader.index, pages: reader.pages };
  if (reader.guided && readingView === "guided") {
    fields.panel = reader.guided.index;
    if (reader.index === reader.pages - 1 && !chapterProgress(reader.series, reader.chapter)?.read) {
      const steps = GuidedReader.steps(reader.guided.frames.length);
      fields.read = fields.panel === steps[steps.length - 1];
    }
  }
  if (reader.visiblePages === 2 && reader.index + 2 === reader.pages) fields.read = true;
  return fields;
}
function saveReaderProgress() {
  if (!reader) return;
  const { series, chapter } = reader;
  const fields = readerProgressFields();
  if (progressSaveTimer) clearTimeout(progressSaveTimer);
  progressSaveTimer = setTimeout(() => {
    saveProgress(series, chapter, fields);
  }, 300);
}

function nextPage() {
  if (!reader || reader.loadingSpread) return;
  closeRefreshPanel();
  if (GuidedReader.turn(1)) return;
  if (readingView === "width" && !els.readerStage.classList.contains("spread-active")) {
    const stage = els.readerStage;
    const bottom = Math.max(0, stage.scrollHeight - stage.clientHeight);
    if (stage.scrollTop < bottom - 1) {
      stage.scrollTo({ top: Math.min(bottom, stage.scrollTop + stage.clientHeight), behavior: "smooth" });
      return;
    }
  }
  if (reader.index + reader.visiblePages < reader.pages) {
    reader.index += reader.visiblePages;
    reader.pageEdge = "top";
    if (readingView === "guided") reader.enteredForward = true;
    else noteForwardTurn();
    showPage();
  } else if (reader.chapIdx + 1 < reader.chapters.length) {
    if (readingView === "guided") reader.enteredForward = true;
    else noteForwardTurn();
    switchChapter(reader.chapIdx + 1, false);
  }
}

function prevPage() {
  if (!reader || reader.loadingSpread) return;
  closeRefreshPanel();
  if (GuidedReader.turn(-1)) return;
  if (
    readingView === "width" &&
    !els.readerStage.classList.contains("spread-active") &&
    els.readerStage.scrollTop > 1
  ) {
    els.readerStage.scrollTo({
      top: Math.max(0, els.readerStage.scrollTop - els.readerStage.clientHeight),
      behavior: "smooth",
    });
    return;
  }
  if (reader.index > 0) {
    reader.index--;
    reader.pageEdge = "bottom";
    showPage();
  } else if (reader.chapIdx > 0) {
    switchChapter(reader.chapIdx - 1, true);
  }
}

// Actual teardown. Safe to call more than once.
function closeReaderUI() {
  if (els.reader.classList.contains("hidden")) return;
  closeChapterPicker();
  closeViewPanel();
  closeRefreshPanel();
  // Cancel any in-flight flash so it can't linger over the library.
  clearTimeout(refreshFlashTimer);
  els.readerFlash.classList.add("hidden");
  els.readerFlash.classList.remove("phase-black", "phase-white");
  // Flush any pending progress write before tearing the reader down.
  if (progressSaveTimer) { clearTimeout(progressSaveTimer); progressSaveTimer = null; }
  if (reader) saveProgress(reader.series, reader.chapter, readerProgressFields());
  resetZoom();
  els.reader.classList.add("hidden");
  els.readerImg.src = "";
  els.transition.classList.remove("show");
  if (transitionTimer) { clearTimeout(transitionTimer); transitionTimer = null; }
  reader = null;
  document.body.classList.remove("reader-open");
  loadLibrary();  // reflect the new resume point on the cards
}

// User-initiated close (button / Esc / bar tap): unwind the history entry we
// pushed on open, which fires popstate -> closeReaderUI. Falls back to a direct
// teardown if that entry isn't there.
function closeReader() {
  if (history.state && history.state.readerOpen) {
    history.back();
  } else {
    closeReaderUI();
  }
}

// Back button (or our own history.back above) closes the reader, not the app.
window.addEventListener("popstate", closeReaderUI);

// Reading menu (the bar). Only the bottom edge strip toggles it; fullscreen is
// independent of it. The stage resizes when the bar shows/hides, so re-fit.
// The bottom strip sits at the screen edge when the bar is hidden, and in the
// same-size gap directly above the bar when it's shown, so the tap that opened
// the bar is also the tap that closes it.
const MENU_STRIP_PX = 56; // keep in sync with .hit-bar.menu height
function positionMenuStrip() {
  const shown = !els.reader.classList.contains("chrome-hidden");
  const barH = shown ? els.readerBar.offsetHeight : 0;
  if (!viewPanel.hidden) {
    const anchor = viewButton.getBoundingClientRect();
    const right = Math.max(8, Math.min(els.reader.clientWidth - viewPanel.offsetWidth - 8,
      els.reader.getBoundingClientRect().right - anchor.right));
    viewPanel.style.right = right + "px";
    viewPanel.style.bottom = (barH - els.readerBar.clientTop) + "px";
  }
  els.hitMenu.style.bottom = `${barH}px`;
  // The refresh panel floats above the strip, never over it, so the close gap
  // stays tappable while the panel is open.
  if (shown) els.readerRefreshPanel.style.bottom = `${barH + MENU_STRIP_PX}px`;
}
function setReaderChrome(visible) {
  els.reader.classList.toggle("chrome-hidden", !visible);
  positionMenuStrip();
  if (!visible) {
    closeViewPanel();
    closeRefreshPanel();
    closeChapterPicker();
  }
  updateSpreadLayout();
}
function hideReaderChrome() { setReaderChrome(false); }
function toggleReaderChrome() {
  setReaderChrome(els.reader.classList.contains("chrome-hidden"));
}
// Edge-strip taps, detected from pointerdown/up like the page taps. The
// touchend preventDefault cancels the browser's follow-up synthetic click:
// once the strip has acted, the spot under the finger is a bar button (menu
// shown) or the library (book closed), and a ghost click there would hit it.
function onEdgeTap(el, handler) {
  let start = null;
  el.addEventListener("pointerdown", (e) => {
    start = e.isPrimary === false ? null : { x: e.clientX, y: e.clientY, t: Date.now() };
  });
  el.addEventListener("pointermove", (e) => {
    if (start && (Math.abs(e.clientX - start.x) > TAP_SLOP_PX || Math.abs(e.clientY - start.y) > TAP_SLOP_PX)) start = null;
  });
  el.addEventListener("pointercancel", () => { start = null; });
  el.addEventListener("pointerup", () => {
    const ok = start && Date.now() - start.t <= TAP_MAX_MS;
    start = null;
    if (ok) handler();
  });
  el.addEventListener("touchend", (e) => e.preventDefault(), { passive: false });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handler(); }
  });
}
// Top edge closes the book; bottom edge toggles the menu (HonLib layout).
onEdgeTap(els.hitBack, closeReader);
onEdgeTap(els.hitMenu, toggleReaderChrome);
els.readerClose.addEventListener("click", closeReader);
els.readerCrop.addEventListener("click", () => {
  cropEnabled = !cropEnabled;
  try { localStorage.setItem("manga-dl.crop", cropEnabled ? "1" : "0"); } catch (_) {}
  updateCropSwitch();
  if (reader) showPage();
});
els.readerSpread.addEventListener("click", () => {
  spreadEnabled = !spreadEnabled;
  try { localStorage.setItem("manga-dl.spread", spreadEnabled ? "1" : "0"); } catch (_) {}
  updateSpreadSwitch();
  resetZoom();
  updateSpreadLayout();
});
els.readerRefresh.addEventListener("click", toggleRefreshPanel);
els.readerRefreshSlider.addEventListener("input", () => {
  refreshEvery = clampRefresh(els.readerRefreshSlider.value);
  pageTurnsSinceRefresh = 0;
  try { localStorage.setItem(refreshKey(), String(refreshEvery)); } catch (_) {}
  updateRefreshButton();
  updateRefreshPanelUI();
  GuidedReader.syncControls();
});
updateCropSwitch();
updateSpreadSwitch();
updateReadingView();
updateRefreshButton();

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen();
  } else {
    (els.reader.requestFullscreen
      ? els.reader.requestFullscreen()
      : Promise.reject()
    ).catch(() => {});
  }
}

document.addEventListener("fullscreenchange", () => {
  els.reader.classList.toggle("is-fullscreen", !!document.fullscreenElement);
  updateSpreadLayout(); // stage resizes when the bar hides/shows
});

// Android shells use this hook for short presses of the physical page buttons.
window.mangaTurnPage = (direction) => {
  const key = { next: "ArrowLeft", prev: "ArrowRight" }[direction];
  if (key) document.dispatchEvent(new KeyboardEvent("keydown", { key }));
};

document.addEventListener("keydown", (e) => {
  if (els.reader.classList.contains("hidden")) return;
  if (!viewPanel.hidden) {
    if (e.key === "Escape") { closeViewPanel(); viewButton.focus(); }
    return;
  }
  if (e.key === " " && e.target.closest("button, input")) return;
  if (els.readerChapterPicker.classList.contains("open")) {
    if (e.key === "Escape") closeChapterPicker();
    return; // picker open: swallow page-turn keys
  }
  if (e.key === "Escape") closeReader();
  else if (e.key === "ArrowLeft") nextPage();   // RTL: left arrow = forward
  else if (e.key === "ArrowRight") prevPage();  // RTL: right arrow = back
  else if (e.key === " ") { e.preventDefault(); nextPage(); }
});

// ---------- theme (system / light / dark) ----------

const THEME_KEY = "manga-dl.theme";
const themeButtons = document.querySelectorAll(".theme-toggle [data-theme-set]");
const systemDark = window.matchMedia
  ? window.matchMedia("(prefers-color-scheme: dark)")
  : null;

function currentThemeMode() {
  const m = localStorage.getItem(THEME_KEY);
  return m === "light" || m === "dark" ? m : "system";
}

// True when the page is actually rendering dark, accounting for "system".
function effectiveDark(mode) {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return !!(systemDark && systemDark.matches);
}

function applyTheme(mode) {
  if (mode === "system") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", mode);
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", effectiveDark(mode) ? "#000000" : "#ffffff");
  for (const b of themeButtons) {
    b.classList.toggle("active", b.dataset.themeSet === mode);
  }
}

function setTheme(mode) {
  if (mode === "system") localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, mode);
  applyTheme(mode);
}

for (const b of themeButtons) {
  b.addEventListener("click", () => setTheme(b.dataset.themeSet));
}
// Keep the status bar colour (and a re-render trigger) in sync while on "system".
if (systemDark) {
  systemDark.addEventListener("change", () => {
    if (currentThemeMode() === "system") applyTheme("system");
  });
}
applyTheme(currentThemeMode());

// ---------- feature detection ----------

// Hide every download affordance when the finder plugin isn't installed, so the
// app degrades to a pure library/reader.
async function loadFeatures() {
  try {
    const features = await api("/api/features");
    HAS_FINDER = !!features.finder;
  } catch {
    HAS_FINDER = false;
  }
  if (!HAS_FINDER) {
    els.openDownload?.classList.add("hidden");
    els.downloadModal?.classList.add("hidden");
    document.querySelector(".topbar-actions .ext")?.classList.add("hidden");
  }
}

// ---------- init ----------

loadFeatures().then(() => loadProgress().then(loadLibrary));

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
