/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */

export type Lang = "en" | "ja";

const STRINGS = {
  en: {
    modeSide: "Side by side",
    modeWipe: "Compare",
    modeBlink: "Switch",
    swap: "⇄ Swap",
    swapTitle: "Swap a and b (clicking the picture also swaps them)",
    showing: "Showing: ",
    zoomOut: "Zoom out",
    zoomLevel: "Current zoom",
    zoomIn: "Zoom in",
    zoomReset: "Reset to 100%",
    zoomResetTitle: "Return the zoom and position to 100% (double-clicking the picture also resets them)",
    memo: "Note",
    memoTitle: "Add a note line below the block, with the number of the current frame",
    stageTitle: "Mouse wheel: scroll the note    Ctrl + mouse wheel: zoom in and out",
    play: "▶ Play",
    pause: "❚❚ Pause",
    prev: "◀ Previous frame",
    prevTitle: "← (Shift for 10 frames)",
    next: "Next frame ▶",
    nextTitle: "→ (Shift for 10 frames)",
    unsupported: (label: string, path: string) =>
      `${label}: ${path} is not a supported format. Use PNG, JPG, WebP, mp4, or webm.`,
    loadFailed: (label: string, path: string) =>
      `${label}: Could not load ${path}. Check the path and the file format.`,
    missingA: "a: Enter the path of a file.",
    missingB: "b: Enter the path of a file.",
    badMode: (value: string) => `mode: ${value} is not valid. Use side, wipe, or blink.`,
    badFps: (value: string) => `fps: ${value} must be a number (frames per second).`,
    badStart: (value: string) => `start: ${value} must be an integer.`,
    badCache: (value: string) => `cache: ${value} is not valid. Use on or off.`,
    jumpTitle: "Jump to this frame",
    noticeNoNote: "Could not find the note to write the note line in.",
    noticeNoBlockEnd: "Could not find the position of the media-compare block, so the note line was not added.",
    noticeNoBlockAbove: "Could not find a media-compare block above this line.",
    noticeImageOnly: "This block shows images, so there are no frames to move to.",
    memoOpen: " (",
    memoClose: "):",
    memoEnd: ":",
  },
  ja: {
    modeSide: "並べる",
    modeWipe: "比較",
    modeBlink: "切り替え",
    swap: "⇄ 入れ替える",
    swapTitle: "a と b を入れ替える（絵を押しても入れ替わる）",
    showing: "表示中：",
    zoomOut: "縮小",
    zoomLevel: "いまの倍率",
    zoomIn: "拡大",
    zoomReset: "100%に戻す",
    zoomResetTitle: "拡大・縮小と位置を 100% に戻す（絵をダブルクリックでも戻る）",
    memo: "メモ",
    memoTitle: "止めたコマの番号つきで、ブロックの下にメモの行を足す",
    stageTitle: "ホイール：ページをスクロール　Ctrl＋ホイール：拡大・縮小",
    play: "▶ 再生",
    pause: "❚❚ 停止",
    prev: "◀ 前のコマ",
    prevTitle: "←（Shift で 10 コマ）",
    next: "次のコマ ▶",
    nextTitle: "→（Shift で 10 コマ）",
    unsupported: (label: string, path: string) =>
      `${label}: ${path} は対応していない形式です。PNG・JPG・WebP・mp4・webm を使ってください。`,
    loadFailed: (label: string, path: string) =>
      `${label}: ${path} を読み込めませんでした。パスとファイルの形式を確かめてください。`,
    missingA: "a: にファイルのパスを書いてください。",
    missingB: "b: にファイルのパスを書いてください。",
    badMode: (value: string) => `mode: ${value} は使えません。side・wipe・blink のどれかにしてください。`,
    badFps: (value: string) => `fps: ${value} は数値（1 秒あたりのコマ数）にしてください。`,
    badStart: (value: string) => `start: ${value} は整数にしてください。`,
    badCache: (value: string) => `cache: ${value} は使えません。on か off にしてください。`,
    jumpTitle: "このコマへ移動",
    noticeNoNote: "メモを書くノートが見つかりませんでした。",
    noticeNoBlockEnd: "media-compare のブロックの位置が見つからず、メモを足せませんでした。",
    noticeNoBlockAbove: "上にある media-compare のブロックが見つかりませんでした。",
    noticeImageOnly: "このブロックは絵なので、コマの移動はありません。",
    memoOpen: "（",
    memoClose: "）：",
    memoEnd: "：",
  },
} as const;

/** Follow Obsidian's language setting: Japanese when it is Japanese, English otherwise. */
export function lang(): Lang {
  let locale = "";
  try {
    const moment = typeof window !== "undefined" ? (window as Window & { moment?: { locale?: () => string } }).moment : undefined;
    if (typeof moment?.locale === "function") locale = moment.locale() ?? "";
  } catch {
    locale = "";
  }
  if (!locale && typeof activeDocument !== "undefined") locale = activeDocument.documentElement.lang;
  return locale && locale.startsWith("ja") ? "ja" : "en";
}

export function t<K extends keyof (typeof STRINGS)["en"]>(key: K): (typeof STRINGS)["en"][K] {
  return STRINGS[lang()][key] as (typeof STRINGS)["en"][K];
}
