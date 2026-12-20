/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */

import { t } from "./i18n";

export type CompareMode = "side" | "wipe" | "blink";

export interface CompareSpec {
  a: string;
  b: string;
  labelA: string;
  labelB: string;
  mode: CompareMode;
  fps: number;
  start: number;
  /** Keep every decoded frame as a JPEG so the slider can show each frame at once. */
  cache: boolean;
  errors: string[];
}

const MODES: CompareMode[] = ["side", "wipe", "blink"];

function stripComment(value: string): string {
  // Keep '#' inside a path unless it is preceded by whitespace (inline comment).
  const match = value.match(/\s+#/);
  if (match && match.index !== undefined) return value.slice(0, match.index).trim();
  return value.trim();
}

function unquote(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1);
    }
  }
  return value;
}

export function parseSpec(source: string): CompareSpec {
  const values = new Map<string, string>();
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    values.set(key, unquote(stripComment(line.slice(colon + 1))));
  }

  const errors: string[] = [];
  const a = values.get("a") ?? "";
  const b = values.get("b") ?? "";
  if (!a) errors.push(t("missingA"));
  if (!b) errors.push(t("missingB"));

  let mode: CompareMode = "side";
  const modeValue = (values.get("mode") ?? "").toLowerCase();
  if (modeValue) {
    if ((MODES as string[]).includes(modeValue)) mode = modeValue as CompareMode;
    else errors.push(t("badMode")(modeValue));
  }

  let fps = 24;
  const fpsValue = values.get("fps");
  if (fpsValue) {
    const parsed = Number(fpsValue);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1000) fps = parsed;
    else errors.push(t("badFps")(fpsValue));
  }

  let start = 1;
  const startValue = values.get("start");
  if (startValue) {
    const parsed = Number(startValue);
    if (Number.isInteger(parsed)) start = parsed;
    else errors.push(t("badStart")(startValue));
  }

  let cache = true;
  const cacheValue = (values.get("cache") ?? "").toLowerCase();
  if (cacheValue) {
    if (["on", "true", "yes"].includes(cacheValue)) cache = true;
    else if (["off", "false", "no"].includes(cacheValue)) cache = false;
    else errors.push(t("badCache")(cacheValue));
  }

  let labelA = "A";
  let labelB = "B";
  const label = values.get("label");
  if (label) {
    const parts = label.split(/\s*\/\s*/);
    if (parts.length >= 2) {
      labelA = parts[0].trim() || "A";
      labelB = parts.slice(1).join(" / ").trim() || "B";
    } else {
      labelA = label;
      labelB = label;
    }
  } else {
    labelA = fileLabel(a) || "A";
    labelB = fileLabel(b) || "B";
  }

  return { a, b, labelA, labelB, mode, fps, start, cache, errors };
}

export function fileLabel(path: string): string {
  const clean = path.split(/[?#]/)[0].replace(/\\/g, "/");
  const name = clean.slice(clean.lastIndexOf("/") + 1);
  return name.replace(/\.[^.]+$/, "");
}

export type MediaKind = "image" | "video" | "unsupported";

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"]);
const VIDEO_EXT = new Set(["mp4", "m4v", "webm", "mov"]);

export function mediaKind(path: string): MediaKind {
  const clean = path.split(/[?#]/)[0];
  const dot = clean.lastIndexOf(".");
  if (dot < 0) return "unsupported";
  const ext = clean.slice(dot + 1).toLowerCase();
  if (IMAGE_EXT.has(ext)) return "image";
  if (VIDEO_EXT.has(ext)) return "video";
  return "unsupported";
}

/** Lines such as "- F235（v02）：memo" written by the memo button. */
export const MEMO_LINE = /^\s*[-*+]\s+F(-?\d+)(?:\s*(?:（[^）]*）|\([^)]*\)))?\s*[：:]/;

export function memoLine(frame: number, label: string): string {
  return label ? `- F${frame}${t("memoOpen")}${label}${t("memoClose")}` : `- F${frame}${t("memoEnd")}`;
}

/** Memo line for a block that shows only images. */
export function imageMemoLine(label: string): string {
  return label ? `- ${t("memoOpen").trim()}${label}${t("memoClose")}` : `- ${t("memoEnd").trim()}`;
}

/**
 * Index of the line where a new memo should go: right after the closing fence,
 * and after any memo lines already written there.
 */
export function memoInsertLine(lines: string[], blockEndLine: number): number {
  let index = blockEndLine + 1;
  while (index < lines.length && MEMO_LINE.test(lines[index])) index++;
  return index;
}

const COMPARE_LANGUAGES = new Set(["media-compare", "render-compare"]);

/** Find the media-compare block (or the earlier name render-compare) that a memo line belongs to (nearest one above). */
export function blockAbove(lines: string[], line: number): { start: number; end: number } | null {
  let fence: string | null = null;
  let open = -1;
  let openIsCompare = false;
  let found: { start: number; end: number } | null = null;
  const limit = Math.min(line, lines.length);
  for (let i = 0; i < limit; i++) {
    const text = lines[i];
    const match = text.match(/^\s*(`{3,}|~{3,})\s*([^\s`]*)/);
    if (!match) continue;
    const marker = match[1];
    if (fence === null) {
      fence = marker;
      open = i;
      openIsCompare = COMPARE_LANGUAGES.has(match[2].toLowerCase());
    } else if (marker[0] === fence[0] && marker.length >= fence.length && match[2] === "") {
      if (openIsCompare) found = { start: open, end: i };
      fence = null;
    }
  }
  return found;
}
