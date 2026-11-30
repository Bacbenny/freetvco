#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const API_URL =
  process.env.SPSTREAM_API_URL ||
  "https://streamfree.top/api/v1/streams?category=soccer";
const OUTPUT = process.env.SPSTREAM_OUTPUT || "spstream.m3u";
const TIMEOUT_MS = 20_000;
const EMBED_HOSTS = new Set(["strmfree.st", "strmfree.pk", "streamfree.top"]);

function clean(value) {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/"/g, "'")
    .trim();
}

function officialSoccerEmbed(stream) {
  const raw = stream?.iframe || stream?.embed_url;
  if (!raw) return null;

  try {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      !EMBED_HOSTS.has(url.hostname.toLowerCase()) ||
      !url.pathname.startsWith("/embed/soccer/")
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export function filterSoccerStreams(streams) {
  if (!Array.isArray(streams)) {
    throw new TypeError("The API response must contain a streams array");
  }

  const soccerRecords = streams.filter(
    (stream) =>
      stream &&
      String(stream.category || "").trim().toLowerCase() === "soccer",
  );
  const selected = soccerRecords
    .map((stream) => {
      const embedUrl = officialSoccerEmbed(stream);
      if (!embedUrl) return null;
      return {
        name: clean(stream.name || stream.title || stream.stream_key || "Soccer"),
        league: clean(stream.league || ""),
        id: clean(stream.stream_key || ""),
        timestamp: Number(stream.match_timestamp) || 0,
        embedUrl,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestamp - b.timestamp);

  if (soccerRecords.length > 0 && selected.length === 0) {
    throw new Error("No supported official soccer embed URLs were returned");
  }
  return selected;
}

export function buildM3u(streams) {
  const selected = filterSoccerStreams(streams);
  const lines = ["#EXTM3U"];

  for (const stream of selected) {
    const title = clean(
      [stream.name, stream.league].filter(Boolean).join(" — "),
    ).replace(/,/g, " —");
    const attributes = [`group-title="Bóng đá"`];
    if (stream.id) attributes.unshift(`tvg-id="${stream.id}"`);
    attributes.push(`tvg-name="${stream.name}"`);
    lines.push(`#EXTINF:-1 ${attributes.join(" ")},${title}`);
    lines.push(stream.embedUrl);
  }

  return `${lines.join("\n")}\n`;
}

async function fetchSoccerFeed() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(API_URL, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`StreamFree API returned HTTP ${response.status}`);
    }

    const payload = await response.json();
    if (!payload || !Array.isArray(payload.streams)) {
      throw new Error("StreamFree API response did not include a streams array");
    }
    return payload.streams;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const streams = await fetchSoccerFeed();
  const selected = filterSoccerStreams(streams);
  const playlist = buildM3u(streams);

  writeFileSync(OUTPUT, playlist, "utf8");
  console.log(`Wrote ${selected.length} soccer embed entries to ${OUTPUT}`);
}

const invokedPath = process.argv[1]
  ? pathToFileURL(process.argv[1]).href
  : null;
if (invokedPath === import.meta.url) {
  main().catch((error) => {
    console.error(`Failed to update ${OUTPUT}: ${error.message}`);
    process.exitCode = 1;
  });
}
