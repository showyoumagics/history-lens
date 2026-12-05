const MS_PER_DAY = 24 * 60 * 60 * 1000;
const RANGE_MODES = ["day", "week", "month"];
const DEFAULT_GROK_MODEL =
  typeof HistoryLensGrok !== "undefined"
    ? HistoryLensGrok.DEFAULT_GROK_MODEL
    : "grok-4.7";
const DEFAULT_SETTINGS = {
  rangeMode: "day",
  periodOffset: 0,
  periodEndOffset: 0,
  dayOffset: 0
};
const DEFAULT_GROK_SETTINGS = {
  grokApiKey: "",
  grokModel: DEFAULT_GROK_MODEL
};

const DAY_OPTION_COUNT = 30;
const PERIOD_OPTION_COUNT = 30;
const HISTORY_SEARCH_LIMIT = 100000;

function chromeCall(receiver, methodName, ...args) {
  return new Promise((resolve, reject) => {
    receiver[methodName](...args, (result) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve(result);
    });
  });
}

async function getSettings() {
  const stored = await chromeCall(
    chrome.storage.local,
    "get",
    DEFAULT_SETTINGS
  );
  const rangeMode = RANGE_MODES.includes(stored.rangeMode)
    ? stored.rangeMode
    : DEFAULT_SETTINGS.rangeMode;
  const periodOffset = Number.isInteger(Number(stored.periodOffset))
    ? Number(stored.periodOffset)
    : Number.isInteger(Number(stored.dayOffset))
      ? Number(stored.dayOffset)
      : DEFAULT_SETTINGS.periodOffset;
  const periodEndOffset = Number.isInteger(Number(stored.periodEndOffset))
    ? Number(stored.periodEndOffset)
    : periodOffset;
  return {
    rangeMode,
    periodOffset,
    periodEndOffset,
    dayOffset: periodOffset
  };
}

async function saveSettings(settings) {
  const normalized = { ...settings };
  if (
    normalized.dayOffset !== undefined &&
    normalized.periodOffset === undefined
  ) {
    normalized.periodOffset = Number(normalized.dayOffset);
  }
  if (
    normalized.periodOffset !== undefined &&
    normalized.dayOffset === undefined
  ) {
    normalized.dayOffset = Number(normalized.periodOffset);
  }
  if (
    normalized.periodOffset !== undefined &&
    normalized.periodEndOffset === undefined
  ) {
    normalized.periodEndOffset = Number(normalized.periodOffset);
  }
  await chromeCall(chrome.storage.local, "set", normalized);
}

async function getGrokSettings() {
  const stored = await chromeCall(
    chrome.storage.local,
    "get",
    DEFAULT_GROK_SETTINGS
  );
  const grokApiKey = typeof stored.grokApiKey === "string" ? stored.grokApiKey : "";
  const grokModel =
    typeof HistoryLensGrok !== "undefined"
      ? HistoryLensGrok.normalizeModelId(stored.grokModel)
      : String(stored.grokModel || DEFAULT_GROK_MODEL).trim() || DEFAULT_GROK_MODEL;
  return {
    grokApiKey,
    grokModel,
    hasApiKey: Boolean(grokApiKey.trim())
  };
}

async function saveGrokSettings(settings) {
  const grokApiKey =
    typeof settings.grokApiKey === "string" ? settings.grokApiKey.trim() : "";
  const grokModel =
    typeof HistoryLensGrok !== "undefined"
      ? HistoryLensGrok.normalizeModelId(settings.grokModel)
      : String(settings.grokModel || DEFAULT_GROK_MODEL).trim() || DEFAULT_GROK_MODEL;
  await chromeCall(chrome.storage.local, "set", {
    grokApiKey,
    grokModel
  });
  return {
    grokApiKey,
    grokModel,
    hasApiKey: Boolean(grokApiKey)
  };
}

function getDayStart(dayOffset) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.getTime() - dayOffset * MS_PER_DAY;
}

function resolveRangeMode(settings = {}) {
  return RANGE_MODES.includes(settings.rangeMode) ? settings.rangeMode : "day";
}

function resolvePeriodOffset(settings = {}) {
  if (Number.isInteger(Number(settings.periodOffset))) {
    return Number(settings.periodOffset);
  }
  if (Number.isInteger(Number(settings.dayOffset))) {
    return Number(settings.dayOffset);
  }
  return 0;
}

function resolvePeriodEndOffset(settings = {}) {
  if (Number.isInteger(Number(settings.periodEndOffset))) {
    return Number(settings.periodEndOffset);
  }
  return resolvePeriodOffset(settings);
}

function resolvePeriodBounds(settings = {}) {
  const periodOffset = resolvePeriodOffset(settings);
  const periodEndOffset = resolvePeriodEndOffset(settings);
  return {
    newerOffset: Math.min(periodOffset, periodEndOffset),
    olderOffset: Math.max(periodOffset, periodEndOffset)
  };
}

function getWeekStart(periodOffset) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  const mondayBasedDay = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - mondayBasedDay - periodOffset * 7);
  return date.getTime();
}

function getMonthStart(periodOffset) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(1);
  date.setMonth(date.getMonth() - periodOffset);
  return date.getTime();
}

function getYearStart(periodOffset) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setMonth(0, 1);
  date.setFullYear(date.getFullYear() - periodOffset);
  return date.getTime();
}

function getPeriodRange(rangeMode, periodOffset) {
  if (rangeMode === "week") {
    const startTime = getWeekStart(periodOffset);
    return {
      startTime,
      endTime: startTime + 7 * MS_PER_DAY
    };
  }
  if (rangeMode === "month") {
    const start = new Date(getMonthStart(periodOffset));
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    return {
      startTime: start.getTime(),
      endTime: end.getTime()
    };
  }
  if (rangeMode === "year") {
    const start = new Date(getYearStart(periodOffset));
    const end = new Date(start);
    end.setFullYear(end.getFullYear() + 1);
    return {
      startTime: start.getTime(),
      endTime: end.getTime()
    };
  }

  const dayStart = getDayStart(periodOffset);
  return {
    startTime: dayStart,
    endTime: dayStart + MS_PER_DAY
  };
}

function getTimeRange(settings = {}) {
  const rangeMode = resolveRangeMode(settings);
  const { newerOffset, olderOffset } = resolvePeriodBounds(settings);
  return {
    startTime: getPeriodRange(rangeMode, olderOffset).startTime,
    endTime: getPeriodRange(rangeMode, newerOffset).endTime
  };
}

function getDayOptions(count = DAY_OPTION_COUNT, startOffset = 0) {
  return Array.from({ length: count }, (_, dayOffset) => {
    const offset = startOffset + dayOffset;
    const start = getDayStart(offset);
    const date = new Date(start);
    let label = new Intl.DateTimeFormat(undefined, {
      weekday: "short"
    }).format(date);
    if (offset === 0) {
      label = "Today";
    } else if (offset === 1) {
      label = "Yesterday";
    }
    return {
      dayOffset: offset,
      label,
      date: new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric"
      }).format(date)
    };
  });
}

function getPeriodOptions(
  rangeMode = "day",
  count = PERIOD_OPTION_COUNT,
  startOffset = 0
) {
  const mode = RANGE_MODES.includes(rangeMode) ? rangeMode : "day";
  if (mode === "day") {
    return getDayOptions(count, startOffset).map((option) => ({
      periodOffset: option.dayOffset,
      label: option.label,
      date: option.date
    }));
  }

  return Array.from({ length: count }, (_, index) => {
    const periodOffset = startOffset + index;
    const { startTime, endTime } = getPeriodRange(mode, periodOffset);
    const start = new Date(startTime);
    const end = new Date(endTime - 1);

    if (mode === "week") {
      return {
        periodOffset,
        label: "",
        date: `${formatMonthDay(start)}-${formatMonthDay(end)}`
      };
    }

    if (mode === "month") {
      return {
        periodOffset,
        label: "",
        date: new Intl.DateTimeFormat(undefined, {
          month: "short",
          year: "numeric"
        }).format(start)
      };
    }

    return {
      periodOffset,
      label: "",
      date: start.getFullYear().toString()
    };
  });
}

function formatMonthDay(date) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric"
  }).format(date);
}

function getRangeLabel(settings) {
  const rangeMode = resolveRangeMode(settings);
  const { newerOffset, olderOffset } = resolvePeriodBounds(settings);
  const periods = getPeriodOptions(rangeMode, olderOffset + 1);
  const newer = periods[newerOffset];
  const older = periods[olderOffset];
  if (newerOffset === olderOffset) {
    return [newer.label, newer.date].filter(Boolean).join(" ");
  }
  return `${older.date} - ${newer.date}`;
}

function normalizeUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (!["http:", "https:"].includes(url.protocol)) {
      return null;
    }

    url.hash = "";
    url.search = "";
    url.pathname = normalizePath(url.hostname, url.pathname);
    return url.toString();
  } catch {
    return null;
  }
}

function normalizePath(hostname, pathname) {
  let normalizedPath = pathname.replace(/\/+$/, "") || "/";
  if (hostname.endsWith("linux.do")) {
    normalizedPath = normalizedPath.replace(/^(\/t\/[^/]+\/\d+)\/\d+$/, "$1");
  }
  return normalizedPath;
}

function getDomain(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return "unknown";
  }
}

function getDomainInitial(domain) {
  return (domain || "?").replace(/^www\./, "").charAt(0).toUpperCase() || "?";
}

function getFaviconUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (!["http:", "https:"].includes(url.protocol)) {
      return "";
    }
    return `${url.origin}/favicon.ico`;
  } catch {
    return "";
  }
}

function byRecentThenRangeVisits(a, b) {
  if (b.lastVisitTime !== a.lastVisitTime) {
    return b.lastVisitTime - a.lastVisitTime;
  }
  return b.rangeVisits - a.rangeVisits;
}

function openUrlInNewTab(url) {
  chrome.tabs.create({
    url,
    active: true
  });
}

async function loadHistoryFrequency(settings = {}) {
  const rangeMode = resolveRangeMode(settings);
  const periodOffset = resolvePeriodOffset(settings);
  const periodEndOffset = resolvePeriodEndOffset(settings);
  const searchText = settings.searchText || "";
  const { startTime, endTime } = getTimeRange({
    rangeMode,
    periodOffset,
    periodEndOffset
  });
  const historyItems = await chromeCall(chrome.history, "search", {
    text: searchText.trim(),
    startTime,
    endTime,
    maxResults: HISTORY_SEARCH_LIMIT
  });

  const urlStats = new Map();
  const domainStats = new Map();
  let scannedVisits = 0;

  await Promise.all(
    historyItems.map(async (item) => {
      if (!item.url) {
        return;
      }

      const normalizedUrl = normalizeUrl(item.url);
      if (!normalizedUrl) {
        return;
      }

      const visits = await chromeCall(chrome.history, "getVisits", {
        url: item.url
      });
      const visitsInRange = visits.filter(
        (visit) =>
          visit.visitTime &&
          visit.visitTime >= startTime &&
          visit.visitTime < endTime
      );
      if (!visitsInRange.length) {
        return;
      }

      scannedVisits += visitsInRange.length;
      const latestVisitInRange = Math.max(
        ...visitsInRange.map((visit) => visit.visitTime || 0)
      );

      const existingUrl = urlStats.get(normalizedUrl) || {
        url: normalizedUrl,
        title: item.title || normalizedUrl,
        domain: getDomain(normalizedUrl),
        allTimeVisits: 0,
        typedCount: 0,
        rangeVisits: 0,
        lastVisitTime: 0,
        visitTimes: []
      };

      existingUrl.title = item.title || existingUrl.title;
      existingUrl.allTimeVisits += item.visitCount || 0;
      existingUrl.typedCount += item.typedCount || 0;
      existingUrl.rangeVisits += visitsInRange.length;
      existingUrl.visitTimes.push(
        ...visitsInRange
          .map((visit) => visit.visitTime)
          .filter(Boolean)
      );
      existingUrl.lastVisitTime = Math.max(
        existingUrl.lastVisitTime,
        latestVisitInRange
      );
      urlStats.set(normalizedUrl, existingUrl);

      const domain = existingUrl.domain;
      const existingDomain = domainStats.get(domain) || {
        domain,
        allTimeVisits: 0,
        typedCount: 0,
        rangeVisits: 0,
        uniqueUrls: 0,
        lastVisitTime: 0
      };

      existingDomain.allTimeVisits += item.visitCount || 0;
      existingDomain.typedCount += item.typedCount || 0;
      existingDomain.rangeVisits += visitsInRange.length;
      existingDomain.lastVisitTime = Math.max(
        existingDomain.lastVisitTime,
        latestVisitInRange
      );
      domainStats.set(domain, existingDomain);
    })
  );

  const urls = [...urlStats.values()]
    .map((url) => ({
      ...url,
      visitTimes: url.visitTimes.sort((a, b) => b - a).slice(0, 12)
    }))
    .sort(byRecentThenRangeVisits);
  const pagesByDomain = new Map();
  for (const page of urls) {
    const pages = pagesByDomain.get(page.domain) || [];
    pages.push(page);
    pagesByDomain.set(page.domain, pages);
  }
  const domains = [...domainStats.values()]
    .map((domain) => ({
      ...domain,
      pages: pagesByDomain.get(domain.domain) || [],
      uniqueUrls: (pagesByDomain.get(domain.domain) || []).length
    }))
    .sort(byRecentThenRangeVisits);

  return {
    generatedAt: Date.now(),
    rangeMode,
    periodOffset,
    periodEndOffset,
    dayOffset: periodOffset,
    startTime,
    endTime,
    scannedPages: historyItems.length,
    scannedVisits,
    urls,
    domains
  };
}

function formatDateTime(timestamp) {
  if (!timestamp) {
    return "-";
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(timestamp));
}
