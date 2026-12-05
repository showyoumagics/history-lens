(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.HistoryLensGrok = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const XAI_API_BASE = "https://api.x.ai/v1";
  const DEFAULT_GROK_MODEL = "grok-4.7";
  const MAX_CANDIDATES = 80;
  const ASK_SYSTEM_PROMPT = [
    "You help the user find pages in their own browser history.",
    "Only use the candidate list provided by the user.",
    "Never invent URLs. Rank the best matches for the natural-language request.",
    "Respond with a single JSON object only. No markdown fences.",
    'Schema: {"interpretation": string, "matches": [{"url": string, "score": number, "reason": string}]}',
    "score is from 0 to 1. Include at most 12 matches, highest score first.",
    "If nothing fits, return an empty matches array and explain that in interpretation."
  ].join(" ");

  function normalizeModelId(model) {
    const value = String(model || "").trim();
    return value || DEFAULT_GROK_MODEL;
  }

  function formatIso(timestamp) {
    if (!timestamp) {
      return null;
    }
    try {
      return new Date(timestamp).toISOString();
    } catch {
      return null;
    }
  }

  function buildCandidatePayload(urls, options = {}) {
    const maxItems = Number(options.maxItems) > 0 ? Number(options.maxItems) : MAX_CANDIDATES;
    const source = Array.isArray(urls) ? urls : [];
    return source
      .slice()
      .sort((a, b) => {
        const visitDiff = (b.rangeVisits || 0) - (a.rangeVisits || 0);
        if (visitDiff !== 0) {
          return visitDiff;
        }
        return (b.lastVisitTime || 0) - (a.lastVisitTime || 0);
      })
      .slice(0, maxItems)
      .map((page) => ({
        title: String(page.title || page.url || "").slice(0, 180),
        url: String(page.url || ""),
        domain: String(page.domain || ""),
        visitCount: Number(page.rangeVisits) || 0,
        lastVisited: formatIso(page.lastVisitTime)
      }))
      .filter((page) => page.url);
  }

  function describePayload(candidates) {
    const count = candidates.length;
    const domains = new Set(candidates.map((item) => item.domain).filter(Boolean));
    return {
      pageCount: count,
      domainCount: domains.size,
      fields: ["title", "url", "domain", "visitCount", "lastVisited"],
      neverSent: ["page content", "cookies", "DOM", "screenshots", "full history outside the selected range"]
    };
  }

  function buildAskMessages(query, candidates, rangeLabel) {
    const trimmedQuery = String(query || "").trim();
    const label = String(rangeLabel || "selected range").trim() || "selected range";
    const userContent = [
      `Time range: ${label}`,
      `User request: ${trimmedQuery}`,
      "Candidates (JSON):",
      JSON.stringify(candidates)
    ].join("\n");

    return [
      { role: "system", content: ASK_SYSTEM_PROMPT },
      { role: "user", content: userContent }
    ];
  }

  function extractJsonObject(text) {
    const raw = String(text || "").trim();
    if (!raw) {
      throw new Error("Grok returned an empty response.");
    }

    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced ? fenced[1].trim() : raw;
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("Grok response did not include JSON.");
    }

    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      throw new Error("Could not parse Grok JSON response.");
    }
  }

  function parseAskResponse(content) {
    const parsed = extractJsonObject(content);
    const interpretation = String(parsed.interpretation || "").trim();
    const matches = Array.isArray(parsed.matches) ? parsed.matches : [];
    const normalizedMatches = matches
      .map((match) => ({
        url: String(match?.url || "").trim(),
        score: Math.max(0, Math.min(1, Number(match?.score) || 0)),
        reason: String(match?.reason || "").trim()
      }))
      .filter((match) => match.url)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12);

    return {
      interpretation: interpretation || "Ranked matching history entries.",
      matches: normalizedMatches
    };
  }

  function rankUrlsByMatches(urls, matches) {
    const byUrl = new Map((urls || []).map((page) => [page.url, page]));
    const ranked = [];
    const seen = new Set();

    for (const match of matches || []) {
      const page = byUrl.get(match.url);
      if (!page || seen.has(match.url)) {
        continue;
      }
      seen.add(match.url);
      ranked.push({
        ...page,
        grokScore: match.score,
        grokReason: match.reason
      });
    }

    return ranked;
  }

  function classifyGrokError(status, bodyText) {
    if (status === 401 || status === 403) {
      return "xAI rejected the API key. Check the key in Settings.";
    }
    if (status === 429) {
      return "xAI rate limit reached. Wait a moment and try again.";
    }
    if (status >= 500) {
      return "xAI service error. Try again shortly.";
    }
    const detail = String(bodyText || "").trim();
    if (detail) {
      return `Grok request failed (${status}): ${detail.slice(0, 180)}`;
    }
    return `Grok request failed (${status}).`;
  }

  async function askHistory(options = {}) {
    const apiKey = String(options.apiKey || "").trim();
    if (!apiKey) {
      throw new Error("Add your xAI API key in Settings before asking Grok.");
    }

    const query = String(options.query || "").trim();
    if (!query) {
      throw new Error("Enter a natural-language question about your history.");
    }

    const candidates = Array.isArray(options.candidates) ? options.candidates : [];
    if (!candidates.length) {
      throw new Error("No history entries in this range to send to Grok.");
    }

    const model = normalizeModelId(options.model);
    const messages = buildAskMessages(query, candidates, options.rangeLabel);
    const fetchFn = options.fetchFn || fetch;
    let response;

    try {
      response = await fetchFn(`${XAI_API_BASE}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          messages
        })
      });
    } catch {
      throw new Error("Network error while contacting api.x.ai. Check your connection.");
    }

    const bodyText = await response.text();
    if (!response.ok) {
      throw new Error(classifyGrokError(response.status, bodyText));
    }

    let payload;
    try {
      payload = JSON.parse(bodyText);
    } catch {
      throw new Error("xAI returned a non-JSON response.");
    }

    const content = payload?.choices?.[0]?.message?.content;
    return parseAskResponse(content);
  }

  return {
    XAI_API_BASE,
    DEFAULT_GROK_MODEL,
    MAX_CANDIDATES,
    ASK_SYSTEM_PROMPT,
    normalizeModelId,
    buildCandidatePayload,
    describePayload,
    buildAskMessages,
    parseAskResponse,
    rankUrlsByMatches,
    classifyGrokError,
    askHistory
  };
});
