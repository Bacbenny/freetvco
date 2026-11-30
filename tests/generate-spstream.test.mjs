import assert from "node:assert/strict";
import test from "node:test";
import { buildM3u, filterSoccerStreams } from "../scripts/generate-spstream.mjs";

const fixture = [
  {
    category: "soccer",
    name: "Later match",
    league: "League B",
    stream_key: "later-match",
    match_timestamp: 200,
    iframe: "https://strmfree.st/embed/soccer/later-match",
    hls_url: "https://media.example.invalid/private.m3u8",
  },
  {
    category: "basketball",
    name: "Basketball game",
    stream_key: "basketball",
    iframe: "https://strmfree.st/embed/basketball/basketball",
  },
  {
    category: "soccer",
    name: "Earlier match",
    league: "League A",
    stream_key: "earlier-match",
    match_timestamp: 100,
    iframe: "https://strmfree.st/embed/soccer/earlier-match",
  },
  {
    category: "soccer",
    name: "Unexpected direct source",
    stream_key: "direct-source",
    iframe: "https://media.example.invalid/live/index.m3u8",
  },
];

test("filters soccer records to documented HTTPS embed URLs", () => {
  const selected = filterSoccerStreams(fixture);
  assert.deepEqual(
    selected.map((stream) => stream.name),
    ["Earlier match", "Later match"],
  );
  assert.ok(selected.every((stream) => stream.embedUrl.includes("/embed/soccer/")));
});

test("writes only the football group and does not expose direct media sources", () => {
  const output = buildM3u(fixture);
  assert.match(output, /^#EXTM3U/m);
  assert.equal((output.match(/group-title="Bóng đá"/g) || []).length, 2);
  assert.ok(output.includes("Earlier match — League A"));
  assert.ok(output.indexOf("Earlier match") < output.indexOf("Later match"));
  assert.ok(!output.includes("Basketball game"));
  assert.ok(!output.includes("private.m3u8"));
  assert.ok(!output.includes("Unexpected direct source"));
});

test("an empty soccer feed creates a valid empty playlist", () => {
  assert.equal(buildM3u([]), "#EXTM3U\n");
});

test("rejects malformed API data instead of overwriting with invalid output", () => {
  assert.throws(() => buildM3u(null), /streams array/);
});

test("rejects soccer records with no supported embed URLs", () => {
  assert.throws(
    () =>
      buildM3u([
        {
          category: "soccer",
          name: "Unsupported source",
          iframe: "https://media.example.invalid/live/index.m3u8",
        },
      ]),
    /supported official soccer embed URLs/,
  );
});
