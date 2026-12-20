/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */

import { isAbsolute } from "node:path";

export interface ResolvedPath {
  kind: "vault" | "external" | "url";
  /** Vault-relative path (vault) or absolute file path (external) or URL. */
  path: string;
}

function decodeFileUrl(value: string): string {
  let rest = value.replace(/^file:\/\//i, "");
  try {
    rest = decodeURIComponent(rest);
  } catch {
    // Keep the raw text when the URL has a stray '%'.
  }
  // file:///E:/... -> E:/... ; file://server/share -> //server/share
  if (/^\/[a-zA-Z]:/.test(rest)) rest = rest.slice(1);
  else if (!rest.startsWith("/")) rest = "//" + rest;
  return rest;
}

export function isWindowsAbsolute(value: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(value) || /^\\\\[^\\]/.test(value) || /^\/\/[^/]/.test(value);
}

/**
 * Decide where a path written in the block points.
 * Absolute Windows paths and file:/// URLs are outside the vault.
 */
export function classifyPath(raw: string, noteDir: string, vaultFileExists: (p: string) => boolean): ResolvedPath {
  const value = raw.trim().replace(/^<|>$/g, "");
  if (/^https?:\/\//i.test(value) || /^app:\/\//i.test(value)) return { kind: "url", path: value };
  if (/^file:\/\//i.test(value)) return { kind: "external", path: decodeFileUrl(value) };
  if (isWindowsAbsolute(value)) return { kind: "external", path: value };
  if (process.platform !== "win32" && isAbsolute(value)) return { kind: "external", path: value };

  const cleaned = value.replace(/\\/g, "/").replace(/^\.\//, "");
  const fromRoot = cleaned.replace(/^\/+/, "");
  if (vaultFileExists(fromRoot)) return { kind: "vault", path: fromRoot };
  if (noteDir) {
    const fromNote = normalizeVaultPath(`${noteDir}/${cleaned}`);
    if (vaultFileExists(fromNote)) return { kind: "vault", path: fromNote };
  }
  return { kind: "vault", path: fromRoot };
}

export function normalizeVaultPath(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

