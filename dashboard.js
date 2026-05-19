const dayStrip = document.querySelector("#dayStrip");
const rangeModePicker = document.querySelector("#rangeModePicker");
const domainList = document.querySelector("#domainList");
const historySearch = document.querySelector("#historySearch");
const clearSearch = document.querySelector("#clearSearch");
let currentSettings = null;
let lastReportDomains = [];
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

function createUrlRow(page) {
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

  const meta = document.createElement("div");
  meta.className = "urlStats";
  meta.textContent = `Visit count ${page.rangeVisits} · Last visited ${formatDateTime(
    page.lastVisitTime
  )}`;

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
  renderRangeModePicker(currentSettings);
  renderPeriodStrip(currentSettings);
  const report = await loadHistoryFrequency(settings);
  lastReportDomains = report.domains;
  renderDomains(report.domains);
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
    refresh();
  }, 260);
});

clearSearch.addEventListener("click", () => {
  historySearch.value = "";
  clearSearch.hidden = true;
  expandedDomains.clear();
  refresh();
});

async function init() {
  const settings = await getSettings();
  currentSettings = settings;
  clearSearch.hidden = true;
  renderRangeModePicker(settings);
  renderPeriodStrip(settings);
  await refresh();
}

init().catch((error) => {
  domainList.textContent = error.message;
});
