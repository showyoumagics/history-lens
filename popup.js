const dayStrip = document.querySelector("#dayStrip");
const summary = document.querySelector("#summary");
const rankList = document.querySelector("#rankList");
const openDashboard = document.querySelector("#openDashboard");
const expandedDomains = new Set();
let currentSettings = null;
let loadedPeriodCount = PERIOD_OPTION_COUNT;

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
    button.addEventListener("click", async () => {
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

function renderDomainList(list, domains) {
  list.textContent = "";

  if (!domains.length) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No matching history in this range.";
    list.append(empty);
    return;
  }

  for (const domain of domains.slice(0, 8)) {
    const item = document.createElement("li");
    item.className = "rankItem";

    const title = document.createElement("div");
    title.className = "rankTitle";
    title.textContent = domain.domain;

    const meta = document.createElement("div");
    meta.className = "rankMeta";
    meta.textContent = `Visit count ${domain.rangeVisits} · URL count ${domain.uniqueUrls} · Last visited ${formatDateTime(
      domain.lastVisitTime
    )}`;

    item.append(title, meta, renderDomainPages(domain));
    list.append(item);
  }
}

function renderDomainPages(domain) {
  if (!domain.pages.length) {
    return null;
  }

  const isExpanded = expandedDomains.has(domain.domain);
  const visiblePages = isExpanded ? domain.pages : domain.pages.slice(0, 5);
  const wrapper = document.createElement("div");
  const list = document.createElement("div");
  list.className = "urlList";
  for (const page of visiblePages) {
    list.append(createUrlRow(page));
  }
  wrapper.append(list);

  if (domain.pages.length > 5) {
    const hiddenCount = domain.pages.length - visiblePages.length;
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
      renderDomainList(rankList, lastReportDomains);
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

let lastReportDomains = [];

async function refresh() {
  const settings = await getSettings();
  currentSettings = settings;
  renderPeriodStrip(settings);
  summary.textContent = `Reading ${getRangeLabel(settings)}...`;

  const report = await loadHistoryFrequency(settings);
  summary.textContent = `${getRangeLabel(settings)} · Visit count ${report.scannedVisits} · Page count ${report.scannedPages}`;

  lastReportDomains = report.domains;
  renderDomainList(rankList, report.domains);
}

dayStrip.addEventListener("scroll", () => {
  const nearEnd =
    dayStrip.scrollLeft + dayStrip.clientWidth >= dayStrip.scrollWidth - 160;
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

openDashboard.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

refresh().catch((error) => {
  summary.textContent = error.message;
});
