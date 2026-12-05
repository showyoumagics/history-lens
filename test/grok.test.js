const assert = require("node:assert/strict");
const test = require("node:test");
const grok = require("../grok.js");

test("normalizeModelId falls back to default", () => {
  assert.equal(grok.normalizeModelId(""), grok.DEFAULT_GROK_MODEL);
  assert.equal(grok.normalizeModelId("  grok-4.7  "), "grok-4.7");
});

test("buildCandidatePayload keeps only metadata and caps size", () => {
  const urls = Array.from({ length: 5 }, (_, index) => ({
    title: `Title ${index}`,
    url: `https://example.com/${index}`,
    domain: "example.com",
    rangeVisits: index + 1,
    lastVisitTime: 1_700_000_000_000 + index,
    secret: "should-not-appear"
  }));

  const payload = grok.buildCandidatePayload(urls, { maxItems: 3 });
  assert.equal(payload.length, 3);
  assert.equal(payload[0].url, "https://example.com/4");
  assert.deepEqual(Object.keys(payload[0]).sort(), [
    "domain",
    "lastVisited",
    "title",
    "url",
    "visitCount"
  ]);
  assert.equal(payload[0].secret, undefined);
});

test("buildAskMessages includes query and candidates", () => {
  const candidates = [
    {
      title: "Rust ownership",
      url: "https://doc.rust-lang.org/book/ch04-00-understanding-ownership.html",
      domain: "doc.rust-lang.org",
      visitCount: 2,
      lastVisited: "2026-03-01T12:00:00.000Z"
    }
  ];
  const messages = grok.buildAskMessages(
    "that Rust article I read last week",
    candidates,
    "Mar 1 - Mar 7"
  );

  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, "system");
  assert.match(messages[0].content, /JSON object/);
  assert.equal(messages[1].role, "user");
  assert.match(messages[1].content, /that Rust article I read last week/);
  assert.match(messages[1].content, /doc\.rust-lang\.org/);
  assert.match(messages[1].content, /Mar 1 - Mar 7/);
});

test("parseAskResponse accepts fenced JSON and ranks matches", () => {
  const parsed = grok.parseAskResponse(`\`\`\`json
{
  "interpretation": "Looking for a Rust ownership article",
  "matches": [
    {
      "url": "https://b.example/low",
      "score": 0.2,
      "reason": "weak"
    },
    {
      "url": "https://a.example/high",
      "score": 0.91,
      "reason": "strong"
    }
  ]
}
\`\`\``);

  assert.equal(parsed.interpretation, "Looking for a Rust ownership article");
  assert.equal(parsed.matches.length, 2);
  assert.equal(parsed.matches[0].url, "https://a.example/high");
  assert.equal(parsed.matches[0].score, 0.91);
});

test("parseAskResponse rejects non-JSON content", () => {
  assert.throws(() => grok.parseAskResponse("no json here"), /JSON/);
});

test("rankUrlsByMatches preserves local page fields and order", () => {
  const urls = [
    {
      url: "https://a.example/high",
      title: "High",
      domain: "a.example",
      rangeVisits: 3,
      lastVisitTime: 100
    },
    {
      url: "https://b.example/low",
      title: "Low",
      domain: "b.example",
      rangeVisits: 1,
      lastVisitTime: 50
    }
  ];
  const ranked = grok.rankUrlsByMatches(urls, [
    { url: "https://missing.example", score: 1, reason: "gone" },
    { url: "https://a.example/high", score: 0.9, reason: "best" },
    { url: "https://b.example/low", score: 0.4, reason: "maybe" }
  ]);

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].title, "High");
  assert.equal(ranked[0].grokScore, 0.9);
  assert.equal(ranked[0].grokReason, "best");
  assert.equal(ranked[1].url, "https://b.example/low");
});

test("askHistory handles missing key and API errors", async () => {
  await assert.rejects(
    () => grok.askHistory({ query: "rust", candidates: [{ url: "https://x.test" }] }),
    /API key/
  );

  await assert.rejects(
    () =>
      grok.askHistory({
        apiKey: "xai-test",
        query: "rust",
        candidates: [{ url: "https://x.test" }],
        fetchFn: async () => ({
          ok: false,
          status: 429,
          text: async () => "rate limited"
        })
      }),
    /rate limit/i
  );
});

test("askHistory parses a successful chat completion", async () => {
  const result = await grok.askHistory({
    apiKey: "xai-test",
    model: "grok-4.7",
    query: "rust ownership",
    rangeLabel: "Today",
    candidates: [
      {
        title: "Ownership",
        url: "https://doc.rust-lang.org/book/ch04.html",
        domain: "doc.rust-lang.org",
        visitCount: 2,
        lastVisited: "2026-03-01T12:00:00.000Z"
      }
    ],
    fetchFn: async (url, init) => {
      assert.equal(url, "https://api.x.ai/v1/chat/completions");
      assert.equal(init.method, "POST");
      assert.match(init.headers.Authorization, /^Bearer xai-test$/);
      const body = JSON.parse(init.body);
      assert.equal(body.model, "grok-4.7");
      assert.equal(body.messages[1].role, "user");
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    interpretation: "Rust ownership docs",
                    matches: [
                      {
                        url: "https://doc.rust-lang.org/book/ch04.html",
                        score: 0.97,
                        reason: "Exact topic match"
                      }
                    ]
                  })
                }
              }
            ]
          })
      };
    }
  });

  assert.equal(result.interpretation, "Rust ownership docs");
  assert.equal(result.matches[0].score, 0.97);
});
