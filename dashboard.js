const dayStrip = document.querySelector("#dayStrip");
const rangeModePicker = document.querySelector("#rangeModePicker");
const domainList = document.querySelector("#domainList");
const historySearch = document.querySelector("#historySearch");
const clearSearch = document.querySelector("#clearSearch");
const pageSummary = document.querySelector("#pageSummary");
const openSettings = document.querySelector("#openSettings");
const settingsDialog = document.querySelector("#settingsDialog");
const grokApiKeyInput = document.querySelector("#grokApiKeyInput");
const grokModelInput = document.querySelector("#grokModelInput");
const saveGrokSettingsButton = document.querySelector("#saveGrokSettings");
const clearGrokKeyButton = document.querySelector("#clearGrokKey");
const settingsStatus = document.querySelector("#settingsStatus");
const askGrokButton = document.querySelector("#askGrokButton");
const askPanel = document.querySelector("#askPanel");
const askQuery = document.querySelector("#askQuery");
const askStatus = document.querySelector("#askStatus");
const askResultMeta = document.querySelector("#askResultMeta");
const askResultList = document.querySelector("#askResultList");
const clearAskResults = document.querySelector("#clearAskResults");
const confirmDialog = document.querySelector("#confirmDialog");
const confirmSummary = document.querySelector("#confirmSummary");
const confirmDetails = document.querySelector("#confirmDetails");

let currentSettings = null;
let grokSettings = null;
let lastReport = null;
let lastReportDomains = [];
let askSourceUrls = [];
let askMatches = null;
let pendingAsk = null;
let askInFlight = false;
const expandedDomains = new Set();
let loadedPeriodCount = PERIOD_OPTION_COUNT;
let searchDebounceId = null;
let rangeDragState = null;
let suppressNextPeriodClick = false;
const LONG_PRESS_MS = 260;

function renderRangeModePicker(settings) {
  for (const button of rangeModePicker.querySelectorAll("button")) {
    const isActive = button.dataset.mode === settings.rangeMode;
    button.classList.toggle("active", isActive);
    button.onclick = async () => {
      if (button.dataset.mode === currentSettings?.rangeMode) {
        return;
      }
      loadedPeriodCount = PERIOD_OPTION_COUNT;
      expandedDomains.clear();
      clearAskView();
      await applySettings({
        rangeMode: button.dataset.mode,
        periodOffset: 0,
        periodEndOffset: 0,
        dayOffset: 0
      });
      await refresh();
    };
  }
}

function renderPeriodStrip(settings) {
  dayStrip.textContent = "";
  const periodOffset = settings.periodOffset ?? 0;
  const periodEndOffset = settings.periodEndOffset ?? periodOffset;
  const hasRange = periodOffset !== periodEndOffset;
  loadedPeriodCount = Math.max(
    loadedPeriodCount,
    Math.max(periodOffset, periodEndOffset) + PERIOD_OPTION_COUNT
  );
  for (const option of getPeriodOptions(settings.rangeMode, loadedPeriodCount)) {
    const button = document.createElement("button");
    const isInRange = hasRange && isPeriodSelected(option.periodOffset, {
      periodOffset,
      periodEndOffset
    });
    const isRangeStart = hasRange && option.periodOffset === periodOffset;
    const isRangeEnd = hasRange && option.periodOffset === periodEndOffset;
    const isSingleActive = !hasRange && option.periodOffset === periodOffset;
    const statusText = getPeriodStatusText({
      isSingleActive,
      isRangeStart,
      isRangeEnd,
      isInRange
    });
    button.type = "button";
    button.dataset.periodOffset = String(option.periodOffset);
    button.className = [
      "dateChip",
      isSingleActive ? "active singleActive" : "",
      isInRange ? "inRange" : "",
      isRangeStart ? "rangeStart" : "",
      isRangeEnd ? "rangeEnd" : ""
    ]
      .filter(Boolean)
      .join(" ");
    if (isRangeStart) {
      button.dataset.rangeRole = "START";
    } else if (isRangeEnd) {
      button.dataset.rangeRole = "END";
    } else if (isInRange) {
      button.dataset.rangeRole = "RANGE";
    } else if (isSingleActive) {
      button.dataset.rangeRole = "CURRENT";
    }
    button.innerHTML = `<strong>${option.label}</strong><span>${option.date}</span><small>${statusText}</small>`;
    button.addEventListener("contextmenu", (event) => {
      event.preventDefault();
    });
    button.addEventListener("pointerdown", (event) => {
      startRangeDrag(event, option.periodOffset);
    });
    button.addEventListener("click", async () => {
      if (suppressNextPeriodClick) {
        suppressNextPeriodClick = false;
        return;
      }
      expandedDomains.clear();
      clearAskView();
      await applySettings({
        periodOffset: option.periodOffset,
        periodEndOffset: option.periodOffset,
        dayOffset: option.periodOffset
      });
      await refresh();
    });
    dayStrip.append(button);
  }
}

function isPeriodSelected(periodOffset, settings) {
  const rangeStart = settings.periodOffset ?? 0;
  const rangeEnd = settings.periodEndOffset ?? rangeStart;
  const start = Math.min(rangeStart, rangeEnd);
  const end = Math.max(rangeStart, rangeEnd);
  return periodOffset >= start && periodOffset <= end;
}

function getPeriodStatusText({
  isSingleActive,
  isRangeStart,
  isRangeEnd,
  isInRange
}) {
  if (isSingleActive) {
    return "CURRENT";
  }
  if (isRangeStart) {
    return "START";
  }
  if (isRangeEnd) {
    return "END";
  }
  if (isInRange) {
    return "RANGE";
  }
  return "";
}

function startRangeDrag(event, anchorOffset) {
  if (event.button !== 0) {
    return;
  }

  window.clearTimeout(rangeDragState?.timerId);
  rangeDragState = {
    pointerId: event.pointerId,
    anchorOffset,
    currentOffset: anchorOffset,
    active: false,
    timerId: window.setTimeout(() => {
      if (!rangeDragState || rangeDragState.pointerId !== event.pointerId) {
        return;
      }
      rangeDragState.active = true;
      suppressNextPeriodClick = true;
      dayStrip.classList.add("rangeSelecting");
      previewPeriodRange(anchorOffset, anchorOffset);
    }, LONG_PRESS_MS)
  };
  event.currentTarget.setPointerCapture(event.pointerId);
}

function updateRangeDrag(event) {
  if (!rangeDragState || rangeDragState.pointerId !== event.pointerId) {
    return;
  }
  const nextOffset = getPeriodOffsetFromPoint(event.clientX, event.clientY);
  if (nextOffset === null || nextOffset === rangeDragState.currentOffset) {
    return;
  }
  rangeDragState.currentOffset = nextOffset;
  if (rangeDragState.active) {
    previewPeriodRange(rangeDragState.anchorOffset, nextOffset);
  }
}

async function finishRangeDrag(event) {
  if (!rangeDragState || rangeDragState.pointerId !== event.pointerId) {
    return;
  }

  window.clearTimeout(rangeDragState.timerId);
  const finishedRange = rangeDragState;
  rangeDragState = null;
  dayStrip.classList.remove("rangeSelecting");

  if (!finishedRange.active) {
    return;
  }

  expandedDomains.clear();
  clearAskView();
  await applySettings({
    periodOffset: finishedRange.anchorOffset,
    periodEndOffset: finishedRange.currentOffset,
    dayOffset: finishedRange.anchorOffset
  });
  await refresh();
}

function cancelRangeDrag(event) {
  if (!rangeDragState || rangeDragState.pointerId !== event.pointerId) {
    return;
  }
  window.clearTimeout(rangeDragState.timerId);
  rangeDragState = null;
  dayStrip.classList.remove("rangeSelecting");
  renderPeriodStrip(currentSettings);
}

function getPeriodOffsetFromPoint(clientX, clientY) {
  const element = document
    .elementFromPoint(clientX, clientY)
    ?.closest(".dateChip");
  if (!element || !dayStrip.contains(element)) {
    return null;
  }
  const periodOffset = Number(element.dataset.periodOffset);
  return Number.isInteger(periodOffset) ? periodOffset : null;
}

function previewPeriodRange(anchorOffset, currentOffset) {
  const start = Math.min(anchorOffset, currentOffset);
  const end = Math.max(anchorOffset, currentOffset);
  const hasRange = anchorOffset !== currentOffset;
  for (const chip of dayStrip.querySelectorAll(".dateChip")) {
    const periodOffset = Number(chip.dataset.periodOffset);
    const isSelected = hasRange && periodOffset >= start && periodOffset <= end;
    const isRangeStart = hasRange && periodOffset === anchorOffset;
    const isRangeEnd = hasRange && periodOffset === currentOffset;
    const isSingleActive = !hasRange && periodOffset === anchorOffset;
    chip.classList.toggle("inRange", isSelected);
    chip.classList.toggle("active", isSingleActive);
    chip.classList.toggle("singleActive", isSingleActive);
    chip.classList.toggle("rangeStart", isRangeStart);
    chip.classList.toggle("rangeEnd", isRangeEnd);
    if (isRangeStart) {
      chip.dataset.rangeRole = "START";
    } else if (isRangeEnd) {
      chip.dataset.rangeRole = "END";
    } else if (isSelected) {
      chip.dataset.rangeRole = "RANGE";
    } else if (isSingleActive) {
      chip.dataset.rangeRole = "CURRENT";
    } else {
      delete chip.dataset.rangeRole;
    }
    const status = chip.querySelector("small");
    if (status) {
      status.textContent = getPeriodStatusText({
        isSingleActive,
        isRangeStart,
        isRangeEnd,
        isInRange: isSelected
      });
    }
  }
}

async function applySettings(patch) {
  currentSettings = {
    ...(currentSettings || (await getSettings())),
    ...patch
  };
  await saveSettings(currentSettings);
}

function createOpenButton(text, url, className = "linkButton") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = text;
  button.title = url;
  button.addEventListener("click", () => {
    openUrlInNewTab(url);
  });
  return button;
}

function createNestedUrlList(domain) {
  const isExpanded = expandedDomains.has(domain.domain);
  const pages = isExpanded ? domain.pages : domain.pages.slice(0, 5);
  const list = document.createElement("div");
  list.className = "urlList";
  for (const page of pages) {
    list.append(createUrlRow(page));
  }

  const wrapper = document.createElement("div");
  wrapper.append(list);
  if (domain.pages.length > 5) {
    const hiddenCount = domain.pages.length - pages.length;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "showMoreButton";
    toggle.textContent = isExpanded
      ? "Collapse"
      : `Show ${hiddenCount} more URLs`;
    toggle.addEventListener("click", () => {
      if (isExpanded) {
        expandedDomains.delete(domain.domain);
      } else {
        expandedDomains.add(domain.domain);
      }
      renderDomains(lastReportDomains);
    });
    wrapper.append(toggle);
  }
  return wrapper;
}

function createUrlRow(page, options = {}) {
  const row = document.createElement("div");
  row.className = "urlRow";

  const icon = document.createElement("div");
  icon.className = "urlIcon";
  const fallback = document.createElement("span");
  fallback.textContent = getDomainInitial(page.domain);
  const favicon = document.createElement("img");
  favicon.alt = "";
  favicon.referrerPolicy = "no-referrer";
  favicon.src = getFaviconUrl(page.url);
  favicon.addEventListener("error", () => {
    favicon.remove();
    icon.classList.add("fallbackIcon");
  });
  icon.append(fallback, favicon);

  const main = document.createElement("div");
  main.className = "urlMain";
  main.append(createOpenButton(page.title || page.url, page.url, "urlTitle"));

  const href = document.createElement("div");
  href.className = "urlHref";
  href.textContent = page.url;
  main.append(href);

  if (options.showReason && page.grokReason) {
    const reason = document.createElement("div");
    reason.className = "askReason";
    reason.textContent = page.grokReason;
    main.append(reason);
  }

  const meta = document.createElement("div");
  meta.className = "urlStats";
  const scoreText =
    typeof page.grokScore === "number"
      ? ` · Match ${Math.round(page.grokScore * 100)}%`
      : "";
  meta.textContent = `Visit count ${page.rangeVisits} · Last visited ${formatDateTime(
    page.lastVisitTime
  )}${scoreText}`;

  row.append(icon, main, meta);
  return row;
}

function renderDomains(domains) {
  domainList.textContent = "";
  if (!domains.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No history matches this view.";
    domainList.append(empty);
    return;
  }

  for (const domain of domains.slice(0, 100)) {
    const card = document.createElement("article");
    card.className = "domainCard";

    const header = document.createElement("div");
    header.className = "domainHeader";

    const title = document.createElement("div");
    title.className = "domainTitle";
    title.textContent = domain.domain;

    const meta = document.createElement("div");
    meta.className = "domainMeta";
    meta.textContent = `Visit count ${domain.rangeVisits} · URL count ${domain.uniqueUrls} · Last visited ${formatDateTime(
      domain.lastVisitTime
    )}`;

    header.append(title, meta);
    card.append(header, createNestedUrlList(domain));
    domainList.append(card);
  }
}

function updatePageSummary(report) {
  if (!report) {
    pageSummary.textContent = "Local-first history explorer";
    return;
  }
  const keyHint = grokSettings?.hasApiKey
    ? "Ask Grok ready"
    : "Ask Grok disabled until you add an API key";
  pageSummary.textContent = `${getRangeLabel(report)} · Visit count ${report.scannedVisits} · Page count ${report.scannedPages} · ${keyHint}`;
}

function clearAskView() {
  askMatches = null;
  askSourceUrls = [];
  askResultMeta.hidden = true;
  askResultList.hidden = true;
  askResultMeta.textContent = "";
  askResultList.textContent = "";
  clearAskResults.hidden = true;
  askStatus.textContent = grokSettings?.hasApiKey
    ? "Describe what you remember. Grok ranks pages from the selected range."
    : "Describe what you remember. Add an xAI API key in Settings to enable Ask Grok.";
  askPanel.hidden = true;
}

function renderAskResults(interpretation, rankedPages) {
  askPanel.hidden = false;
  clearAskResults.hidden = false;
  askResultMeta.hidden = false;
  askResultList.hidden = false;
  askResultMeta.textContent = interpretation;
  askResultList.textContent = "";

  if (!rankedPages.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Grok did not match any pages in this range.";
    askResultList.append(empty);
    return;
  }

  for (const page of rankedPages) {
    askResultList.append(createUrlRow(page, { showReason: true }));
  }
}

async function readControlSettings() {
  return {
    rangeMode: currentSettings?.rangeMode || "day",
    periodOffset: currentSettings?.periodOffset || 0,
    periodEndOffset:
      currentSettings?.periodEndOffset ?? currentSettings?.periodOffset ?? 0,
    dayOffset: currentSettings?.periodOffset || 0,
    searchText: historySearch.value.trim()
  };
}

async function refresh() {
  const settings = await readControlSettings();
  await saveSettings({
    rangeMode: settings.rangeMode,
    periodOffset: settings.periodOffset,
    periodEndOffset: settings.periodEndOffset,
    dayOffset: settings.periodOffset
  });
  currentSettings = await getSettings();
  grokSettings = await getGrokSettings();
  renderRangeModePicker(currentSettings);
  renderPeriodStrip(currentSettings);
  const report = await loadHistoryFrequency(settings);
  lastReport = report;
  lastReportDomains = report.domains;
  updatePageSummary(report);
  renderDomains(report.domains);
  syncAskButtonState();
}

function syncAskButtonState() {
  askGrokButton.disabled = askInFlight;
  askGrokButton.textContent = askInFlight ? "Asking..." : "Ask Grok";
}

async function openSettingsDialog() {
  grokSettings = await getGrokSettings();
  grokApiKeyInput.value = grokSettings.grokApiKey || "";
  grokModelInput.value = grokSettings.grokModel || HistoryLensGrok.DEFAULT_GROK_MODEL;
  settingsStatus.textContent = grokSettings.hasApiKey
    ? "API key saved locally. Ask Grok stays opt-in per request."
    : "No API key saved. Ask Grok stays disabled.";
  if (typeof settingsDialog.showModal === "function") {
    settingsDialog.showModal();
  } else {
    settingsDialog.setAttribute("open", "open");
  }
}

async function persistGrokSettingsFromForm({ clearKey = false } = {}) {
  const next = await saveGrokSettings({
    grokApiKey: clearKey ? "" : grokApiKeyInput.value,
    grokModel: grokModelInput.value
  });
  grokSettings = next;
  if (clearKey) {
    grokApiKeyInput.value = "";
  }
  grokModelInput.value = next.grokModel;
  settingsStatus.textContent = next.hasApiKey
    ? "Saved. Your key stays in chrome.storage.local on this device."
    : "Cleared. Ask Grok is disabled until you add a key.";
  if (!askMatches) {
    askStatus.textContent = next.hasApiKey
      ? "Describe what you remember. Grok ranks pages from the selected range."
      : "Add your xAI API key in Settings to enable Ask Grok.";
  }
  updatePageSummary(lastReport);
  syncAskButtonState();
}

function showConfirmDialog(candidates, query, rangeLabel) {
  const summary = HistoryLensGrok.describePayload(candidates);
  pendingAsk = { candidates, query, rangeLabel };
  confirmSummary.textContent = `Send ${summary.pageCount} page records (${summary.domainCount} domains) from “${rangeLabel}” to api.x.ai for: “${query}”.`;
  confirmDetails.textContent = "";
  for (const field of summary.fields) {
    const item = document.createElement("li");
    item.textContent = `Includes ${field}`;
    confirmDetails.append(item);
  }
  for (const field of summary.neverSent) {
    const item = document.createElement("li");
    item.textContent = `Never sends ${field}`;
    confirmDetails.append(item);
  }

  if (typeof confirmDialog.showModal === "function") {
    confirmDialog.showModal();
  } else {
    confirmDialog.setAttribute("open", "open");
  }
}

async function runAskAfterConfirm() {
  if (!pendingAsk || askInFlight) {
    return;
  }

  const { candidates, query, rangeLabel } = pendingAsk;
  pendingAsk = null;
  askInFlight = true;
  syncAskButtonState();
  askPanel.hidden = false;
  askStatus.textContent = "Asking Grok…";
  askResultMeta.hidden = true;
  askResultList.hidden = true;

  try {
    const result = await HistoryLensGrok.askHistory({
      apiKey: grokSettings.grokApiKey,
      model: grokSettings.grokModel,
      query,
      candidates,
      rangeLabel
    });
    const rankedPages = HistoryLensGrok.rankUrlsByMatches(
      askSourceUrls,
      result.matches
    );
    askMatches = rankedPages;
    askStatus.textContent = `Grok ranked ${rankedPages.length} match${rankedPages.length === 1 ? "" : "es"} in ${rangeLabel}.`;
    renderAskResults(result.interpretation, rankedPages);
  } catch (error) {
    askStatus.textContent = error.message || "Ask Grok failed.";
    askResultMeta.hidden = true;
    askResultList.hidden = true;
    clearAskResults.hidden = false;
  } finally {
    askInFlight = false;
    syncAskButtonState();
  }
}

async function loadAskCandidates() {
  const settings = await readControlSettings();
  // Ask Grok always uses the selected time range, not the keyword search filter.
  const report = await loadHistoryFrequency({
    rangeMode: settings.rangeMode,
    periodOffset: settings.periodOffset,
    periodEndOffset: settings.periodEndOffset,
    dayOffset: settings.dayOffset,
    searchText: ""
  });
  return report;
}

async function handleAskGrok() {
  askPanel.hidden = false;
  const query = askQuery.value.trim() || historySearch.value.trim();
  if (!query) {
    askQuery.focus();
    askStatus.textContent = "Type what you remember, then click Ask Grok.";
    return;
  }

  askQuery.value = query;
  grokSettings = await getGrokSettings();
  if (!grokSettings.hasApiKey) {
    askStatus.textContent = "Add your xAI API key in Settings to enable Ask Grok.";
    await openSettingsDialog();
    return;
  }

  askStatus.textContent = "Preparing history metadata from the selected range…";
  const askReport = await loadAskCandidates();
  if (!askReport.urls.length) {
    askStatus.textContent = "No history entries in this range to ask about.";
    return;
  }

  askSourceUrls = askReport.urls;
  const candidates = HistoryLensGrok.buildCandidatePayload(askSourceUrls);
  const rangeLabel = getRangeLabel(askReport);
  showConfirmDialog(candidates, query, rangeLabel);
}

dayStrip.addEventListener("scroll", () => {
  const nearEnd =
    dayStrip.scrollLeft + dayStrip.clientWidth >= dayStrip.scrollWidth - 220;
  if (!nearEnd) {
    return;
  }
  loadedPeriodCount += PERIOD_OPTION_COUNT;
  const currentScrollLeft = dayStrip.scrollLeft;
  renderPeriodStrip(currentSettings || {
    rangeMode: "day",
    periodOffset: 0,
    periodEndOffset: 0
  });
  dayStrip.scrollLeft = currentScrollLeft;
});

dayStrip.addEventListener("pointermove", updateRangeDrag);
dayStrip.addEventListener("pointerup", (event) => {
  finishRangeDrag(event).catch((error) => {
    domainList.textContent = error.message;
  });
});
dayStrip.addEventListener("pointercancel", cancelRangeDrag);

historySearch.addEventListener("input", () => {
  clearSearch.hidden = !historySearch.value;
  window.clearTimeout(searchDebounceId);
  searchDebounceId = window.setTimeout(() => {
    expandedDomains.clear();
    clearAskView();
    refresh();
  }, 260);
});

clearSearch.addEventListener("click", () => {
  historySearch.value = "";
  clearSearch.hidden = true;
  expandedDomains.clear();
  clearAskView();
  refresh();
});

openSettings.addEventListener("click", () => {
  openSettingsDialog().catch((error) => {
    settingsStatus.textContent = error.message;
  });
});

saveGrokSettingsButton.addEventListener("click", () => {
  persistGrokSettingsFromForm().catch((error) => {
    settingsStatus.textContent = error.message;
  });
});

clearGrokKeyButton.addEventListener("click", () => {
  persistGrokSettingsFromForm({ clearKey: true }).catch((error) => {
    settingsStatus.textContent = error.message;
  });
});

askGrokButton.addEventListener("click", () => {
  handleAskGrok().catch((error) => {
    askStatus.textContent = error.message;
    askPanel.hidden = false;
  });
});

clearAskResults.addEventListener("click", () => {
  askQuery.value = "";
  clearAskView();
});

confirmDialog.addEventListener("close", () => {
  if (confirmDialog.returnValue === "default") {
    runAskAfterConfirm().catch((error) => {
      askStatus.textContent = error.message;
      askPanel.hidden = false;
      askInFlight = false;
      syncAskButtonState();
    });
  } else {
    pendingAsk = null;
    askStatus.textContent = "Ask canceled. Nothing was sent.";
    askPanel.hidden = false;
  }
});

async function init() {
  const settings = await getSettings();
  currentSettings = settings;
  grokSettings = await getGrokSettings();
  clearSearch.hidden = true;
  clearAskView();
  renderRangeModePicker(settings);
  renderPeriodStrip(settings);
  await refresh();
}

init().catch((error) => {
  domainList.textContent = error.message;
});
