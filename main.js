/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => MediaComparePlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian3 = require("obsidian");
var import_node_fs = require("node:fs");
var import_promises = require("node:fs/promises");

// src/view.ts
var import_obsidian2 = require("obsidian");

// src/frames.ts
function frameFromTime(time, fps, start) {
  if (!Number.isFinite(time) || time < 0) return start;
  return start + Math.floor(time * fps + 1e-4);
}
function timeForFrame(frame, fps, start) {
  return Math.max(0, (frame - start + 0.5) / fps);
}
function frameCount(duration, fps) {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.max(1, Math.round(duration * fps));
}
function lastFrame(duration, fps, start) {
  const count = frameCount(duration, fps);
  return count > 0 ? start + count - 1 : start;
}
function clampFrame(frame, first, last) {
  return Math.min(last, Math.max(first, frame));
}
function needsResync(timeA, timeB, fps) {
  return Math.abs(timeA - timeB) > 0.5 / fps;
}

// src/frame-cache.ts
var import_obsidian = require("obsidian");

// src/mp4.ts
function readBoxes(view, start, end) {
  const out = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = view.getUint32(pos);
    const type = String.fromCharCode(view.getUint8(pos + 4), view.getUint8(pos + 5), view.getUint8(pos + 6), view.getUint8(pos + 7));
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(pos + 8));
      header = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < header || pos + size > end) break;
    out.push({ type, start: pos, end: pos + size, header });
    pos += size;
  }
  return out;
}
function child(view, box, type, extra = 0) {
  var _a;
  return (_a = readBoxes(view, box.start + box.header + extra, box.end).find((b) => b.type === type)) != null ? _a : null;
}
function path(view, box, types) {
  let current = box;
  for (const type of types) {
    if (!current) return null;
    current = child(view, current, type);
  }
  return current;
}
function parseMp4Video(buffer) {
  try {
    return readMp4Video(buffer);
  } catch (e) {
    return null;
  }
}
function readMp4Video(buffer) {
  var _a, _b, _c, _d, _e, _f;
  const view = new DataView(buffer);
  const top = readBoxes(view, 0, buffer.byteLength);
  const moov = top.find((b) => b.type === "moov");
  if (!moov) return null;
  for (const trak of readBoxes(view, moov.start + moov.header, moov.end).filter((b) => b.type === "trak")) {
    const hdlr = path(view, trak, ["mdia", "hdlr"]);
    if (!hdlr) continue;
    const handler = String.fromCharCode(
      view.getUint8(hdlr.start + hdlr.header + 8),
      view.getUint8(hdlr.start + hdlr.header + 9),
      view.getUint8(hdlr.start + hdlr.header + 10),
      view.getUint8(hdlr.start + hdlr.header + 11)
    );
    if (handler !== "vide") continue;
    const mdhd = path(view, trak, ["mdia", "mdhd"]);
    const stbl = path(view, trak, ["mdia", "minf", "stbl"]);
    if (!mdhd || !stbl) return null;
    const version = view.getUint8(mdhd.start + mdhd.header);
    const timescale = version === 1 ? view.getUint32(mdhd.start + mdhd.header + 20) : view.getUint32(mdhd.start + mdhd.header + 12);
    const stsd = child(view, stbl, "stsd");
    if (!stsd) return null;
    const entries = readBoxes(view, stsd.start + stsd.header + 8, stsd.end);
    const entry = entries.find((b) => b.type === "avc1" || b.type === "avc3");
    if (!entry) return null;
    const width = view.getUint16(entry.start + entry.header + 24);
    const height = view.getUint16(entry.start + entry.header + 26);
    const avcC = readBoxes(view, entry.start + entry.header + 78, entry.end).find((b) => b.type === "avcC");
    if (!avcC) return null;
    const description = new Uint8Array(buffer, avcC.start + avcC.header, avcC.end - avcC.start - avcC.header);
    const hex = (n) => n.toString(16).padStart(2, "0");
    const codec = `avc1.${hex(description[1])}${hex(description[2])}${hex(description[3])}`;
    const stsz = child(view, stbl, "stsz");
    if (!stsz) return null;
    const fixedSize = view.getUint32(stsz.start + stsz.header + 4);
    const sampleCount = view.getUint32(stsz.start + stsz.header + 8);
    const sizes = [];
    for (let i = 0; i < sampleCount; i++) {
      sizes.push(fixedSize || view.getUint32(stsz.start + stsz.header + 12 + i * 4));
    }
    const stco = child(view, stbl, "stco");
    const co64 = child(view, stbl, "co64");
    const offsets = [];
    if (stco) {
      const n = view.getUint32(stco.start + stco.header + 4);
      for (let i = 0; i < n; i++) offsets.push(view.getUint32(stco.start + stco.header + 8 + i * 4));
    } else if (co64) {
      const n = view.getUint32(co64.start + co64.header + 4);
      for (let i = 0; i < n; i++) offsets.push(Number(view.getBigUint64(co64.start + co64.header + 8 + i * 8)));
    } else {
      return null;
    }
    const stsc = child(view, stbl, "stsc");
    if (!stsc) return null;
    const stscCount = view.getUint32(stsc.start + stsc.header + 4);
    const runs = [];
    for (let i = 0; i < stscCount; i++) {
      const base = stsc.start + stsc.header + 8 + i * 12;
      runs.push({ firstChunk: view.getUint32(base), perChunk: view.getUint32(base + 4) });
    }
    const sampleOffsets = [];
    let sampleIndex = 0;
    for (let chunk = 0; chunk < offsets.length && sampleIndex < sampleCount; chunk++) {
      let perChunk = (_b = (_a = runs[0]) == null ? void 0 : _a.perChunk) != null ? _b : 0;
      for (const run of runs) if (run.firstChunk <= chunk + 1) perChunk = run.perChunk;
      let offset = offsets[chunk];
      for (let j = 0; j < perChunk && sampleIndex < sampleCount; j++) {
        sampleOffsets.push(offset);
        offset += sizes[sampleIndex];
        sampleIndex++;
      }
    }
    const stts = child(view, stbl, "stts");
    const decodeTimes = [];
    const durations = [];
    if (stts) {
      const n = view.getUint32(stts.start + stts.header + 4);
      let t2 = 0;
      for (let i = 0; i < n; i++) {
        const base = stts.start + stts.header + 8 + i * 8;
        const count = view.getUint32(base);
        const delta = view.getUint32(base + 4);
        for (let j = 0; j < count; j++) {
          decodeTimes.push(t2);
          durations.push(delta);
          t2 += delta;
        }
      }
    }
    const ctts = child(view, stbl, "ctts");
    const compOffsets = new Array(sampleCount).fill(0);
    if (ctts) {
      const cttsVersion = view.getUint8(ctts.start + ctts.header);
      const n = view.getUint32(ctts.start + ctts.header + 4);
      let index = 0;
      for (let i = 0; i < n; i++) {
        const base = ctts.start + ctts.header + 8 + i * 8;
        const count = view.getUint32(base);
        const offset = cttsVersion === 1 ? view.getInt32(base + 4) : view.getUint32(base + 4);
        for (let j = 0; j < count && index < sampleCount; j++) compOffsets[index++] = offset;
      }
    }
    const stss = child(view, stbl, "stss");
    const keys = /* @__PURE__ */ new Set();
    if (stss) {
      const n = view.getUint32(stss.start + stss.header + 4);
      for (let i = 0; i < n; i++) keys.add(view.getUint32(stss.start + stss.header + 8 + i * 4) - 1);
    }
    let mediaStart = 0;
    const elst = path(view, trak, ["edts", "elst"]);
    if (elst) {
      const elstVersion = view.getUint8(elst.start + elst.header);
      const n = view.getUint32(elst.start + elst.header + 4);
      for (let i = 0; i < n; i++) {
        const base = elst.start + elst.header + 8 + i * (elstVersion === 1 ? 20 : 12);
        const mediaTime = elstVersion === 1 ? Number(view.getBigInt64(base + 8)) : view.getInt32(base + 4);
        if (mediaTime >= 0) {
          mediaStart = mediaTime;
          break;
        }
      }
    }
    const minComp = Math.min(...decodeTimes.map((t2, i) => {
      var _a2;
      return t2 + ((_a2 = compOffsets[i]) != null ? _a2 : 0);
    }));
    const samples = [];
    for (let i = 0; i < sampleCount; i++) {
      const presentation = ((_c = decodeTimes[i]) != null ? _c : 0) + ((_d = compOffsets[i]) != null ? _d : 0) - (mediaStart || minComp);
      samples.push({
        offset: (_e = sampleOffsets[i]) != null ? _e : 0,
        size: sizes[i],
        time: presentation / timescale,
        duration: ((_f = durations[i]) != null ? _f : 0) / timescale,
        key: stss ? keys.has(i) : true
      });
    }
    return { codec, description, width, height, samples };
  }
  return null;
}

// src/frame-cache.ts
function readLocalUrl(url) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("GET", url);
    request.responseType = "arraybuffer";
    request.onload = () => resolve(request.response);
    request.onerror = () => reject(new Error("read"));
    request.send();
  });
}
var FrameCache = class {
  constructor(src, fps, start) {
    this.src = src;
    this.fps = fps;
    this.start = start;
    this.frames = /* @__PURE__ */ new Map();
    this.stopped = false;
    this.done = false;
    this.encoding = 0;
    this.ready = false;
    this.onFrame = null;
    this.video = createEl("video");
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.preload = "auto";
    if (src) this.video.src = src;
    this.video.addClass("rc-cache-video");
    this.canvas = createEl("canvas");
  }
  setSource(src) {
    this.src = src;
    this.video.src = src;
  }
  get complete() {
    return this.done;
  }
  get size() {
    return this.frames.size;
  }
  get(frame) {
    const url = this.frames.get(frame);
    return url || void 0;
  }
  async build() {
    if (await this.buildWithWebCodecs()) {
      this.finish();
      return;
    }
    await this.buildByPlayback();
    this.finish();
  }
  finish() {
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    this.video.remove();
    this.done = true;
    this.ready = this.frames.size > 0;
  }
  async buildWithWebCodecs() {
    if (typeof VideoDecoder !== "function" || !this.src) return false;
    let buffer;
    try {
      if (this.src.startsWith("blob:") || this.src.startsWith("data:")) {
        buffer = await readLocalUrl(this.src);
      } else {
        buffer = await (0, import_obsidian.requestUrl)({ url: this.src }).arrayBuffer;
      }
    } catch (e) {
      return false;
    }
    if (this.stopped) return true;
    const track = parseMp4Video(buffer);
    if (!track || !track.samples.length) return false;
    const config = {
      codec: track.codec,
      description: track.description,
      codedWidth: track.width,
      codedHeight: track.height,
      optimizeForLatency: true
    };
    try {
      const support = await VideoDecoder.isConfigSupported(config);
      if (!support.supported) return false;
    } catch (e) {
      return false;
    }
    this.canvas.width = track.width;
    this.canvas.height = track.height;
    const bytes = new Uint8Array(buffer);
    let failed = false;
    const decoder = new VideoDecoder({
      output: (frame) => {
        if (!this.stopped) {
          const number = frameFromTime(frame.timestamp / 1e6, this.fps, this.start);
          this.storeImage(number, frame, frame.displayWidth, frame.displayHeight);
        }
        frame.close();
      },
      error: () => {
        failed = true;
      }
    });
    try {
      decoder.configure(config);
      for (const sample of track.samples) {
        if (this.stopped || failed) break;
        decoder.decode(
          new EncodedVideoChunk({
            type: sample.key ? "key" : "delta",
            timestamp: Math.round(sample.time * 1e6),
            duration: Math.round(sample.duration * 1e6),
            data: bytes.subarray(sample.offset, sample.offset + sample.size)
          })
        );
        if (decoder.decodeQueueSize > 30) {
          await new Promise((resolve) => window.setTimeout(resolve, 5));
        }
      }
      if (!failed && !this.stopped) await decoder.flush();
    } catch (e) {
      failed = true;
    }
    if (decoder.state !== "closed") decoder.close();
    await this.waitEncoding();
    if (failed || this.frames.size === 0) {
      for (const url of this.frames.values()) if (url) URL.revokeObjectURL(url);
      this.frames.clear();
      return false;
    }
    return true;
  }
  async buildByPlayback() {
    const video = this.video;
    try {
      await new Promise((resolve, reject) => {
        if (video.readyState >= 2) return resolve();
        video.addEventListener("loadeddata", () => resolve(), { once: true });
        video.addEventListener("error", () => reject(new Error("load")), { once: true });
      });
    } catch (e) {
      return;
    }
    if (this.stopped) return;
    this.video.ownerDocument.body.appendChild(video);
    this.canvas.width = video.videoWidth;
    this.canvas.height = video.videoHeight;
    video.playbackRate = 0.5;
    if (typeof video.requestVideoFrameCallback === "function") {
      const capture = (_now, metadata) => {
        if (this.stopped) return;
        this.storeImage(
          frameFromTime(metadata.mediaTime, this.fps, this.start),
          video,
          video.videoWidth,
          video.videoHeight
        );
        if (!video.ended) video.requestVideoFrameCallback(capture);
      };
      video.requestVideoFrameCallback(capture);
    }
    await new Promise((resolve) => {
      video.addEventListener("ended", () => resolve(), { once: true });
      video.play().catch(() => resolve());
    });
    if (this.stopped) return;
    const count = Math.max(1, Math.round(video.duration * this.fps));
    for (let i = 0; i < count && !this.stopped; i++) {
      const frame = this.start + i;
      if (this.frames.has(frame)) continue;
      await this.seekTo(timeForFrame(frame, this.fps, this.start));
      await this.nextPresentedFrame();
      this.storeImage(frame, video, video.videoWidth, video.videoHeight);
    }
    await this.waitEncoding();
  }
  seekTo(time) {
    return new Promise((resolve) => {
      const video = this.video;
      const done = () => {
        video.removeEventListener("seeked", done);
        resolve();
      };
      video.addEventListener("seeked", done);
      video.currentTime = Math.min(time, Math.max(0, video.duration - 1e-3));
    });
  }
  nextPresentedFrame() {
    const video = this.video;
    if (typeof video.requestVideoFrameCallback !== "function") return Promise.resolve();
    return new Promise((resolve) => {
      const timer = window.setTimeout(resolve, 300);
      video.requestVideoFrameCallback(() => {
        window.clearTimeout(timer);
        resolve();
      });
    });
  }
  storeImage(frame, source, width, height) {
    if (this.frames.has(frame) || !this.canvas.width) return;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(source, 0, 0, width || this.canvas.width, height || this.canvas.height);
    this.frames.set(frame, "");
    this.encoding++;
    this.canvas.toBlob(
      (blob) => {
        var _a;
        this.encoding--;
        if (!blob || this.stopped) {
          this.frames.delete(frame);
          return;
        }
        this.frames.set(frame, URL.createObjectURL(blob));
        this.ready = true;
        (_a = this.onFrame) == null ? void 0 : _a.call(this, frame);
      },
      "image/jpeg",
      0.9
    );
  }
  async waitEncoding() {
    while (this.encoding > 0 && !this.stopped) {
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    }
  }
  destroy() {
    this.stopped = true;
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    this.video.remove();
    for (const url of this.frames.values()) if (url) URL.revokeObjectURL(url);
    this.frames.clear();
  }
};

// src/i18n.ts
var STRINGS = {
  en: {
    modeSide: "Side by side",
    modeWipe: "Compare",
    modeBlink: "Switch",
    swap: "\u21C4 Swap",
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
    play: "\u25B6 Play",
    pause: "\u275A\u275A Pause",
    prev: "\u25C0 Previous frame",
    prevTitle: "\u2190 (Shift for 10 frames)",
    next: "Next frame \u25B6",
    nextTitle: "\u2192 (Shift for 10 frames)",
    unsupported: (label, path2) => `${label}: ${path2} is not a supported format. Use PNG, JPG, WebP, mp4, or webm.`,
    loadFailed: (label, path2) => `${label}: Could not load ${path2}. Check the path and the file format.`,
    missingA: "a: Enter the path of a file.",
    missingB: "b: Enter the path of a file.",
    badMode: (value) => `mode: ${value} is not valid. Use side, wipe, or blink.`,
    badFps: (value) => `fps: ${value} must be a number (frames per second).`,
    badStart: (value) => `start: ${value} must be an integer.`,
    badCache: (value) => `cache: ${value} is not valid. Use on or off.`,
    jumpTitle: "Jump to this frame",
    noticeNoNote: "Could not find the note to write the note line in.",
    noticeNoBlockEnd: "Could not find the position of the media-compare block, so the note line was not added.",
    noticeNoBlockAbove: "Could not find a media-compare block above this line.",
    noticeImageOnly: "This block shows images, so there are no frames to move to.",
    memoOpen: " (",
    memoClose: "):",
    memoEnd: ":"
  },
  ja: {
    modeSide: "\u4E26\u3079\u308B",
    modeWipe: "\u6BD4\u8F03",
    modeBlink: "\u5207\u308A\u66FF\u3048",
    swap: "\u21C4 \u5165\u308C\u66FF\u3048\u308B",
    swapTitle: "a \u3068 b \u3092\u5165\u308C\u66FF\u3048\u308B\uFF08\u7D75\u3092\u62BC\u3057\u3066\u3082\u5165\u308C\u66FF\u308F\u308B\uFF09",
    showing: "\u8868\u793A\u4E2D\uFF1A",
    zoomOut: "\u7E2E\u5C0F",
    zoomLevel: "\u3044\u307E\u306E\u500D\u7387",
    zoomIn: "\u62E1\u5927",
    zoomReset: "100%\u306B\u623B\u3059",
    zoomResetTitle: "\u62E1\u5927\u30FB\u7E2E\u5C0F\u3068\u4F4D\u7F6E\u3092 100% \u306B\u623B\u3059\uFF08\u7D75\u3092\u30C0\u30D6\u30EB\u30AF\u30EA\u30C3\u30AF\u3067\u3082\u623B\u308B\uFF09",
    memo: "\u30E1\u30E2",
    memoTitle: "\u6B62\u3081\u305F\u30B3\u30DE\u306E\u756A\u53F7\u3064\u304D\u3067\u3001\u30D6\u30ED\u30C3\u30AF\u306E\u4E0B\u306B\u30E1\u30E2\u306E\u884C\u3092\u8DB3\u3059",
    stageTitle: "\u30DB\u30A4\u30FC\u30EB\uFF1A\u30DA\u30FC\u30B8\u3092\u30B9\u30AF\u30ED\u30FC\u30EB\u3000Ctrl\uFF0B\u30DB\u30A4\u30FC\u30EB\uFF1A\u62E1\u5927\u30FB\u7E2E\u5C0F",
    play: "\u25B6 \u518D\u751F",
    pause: "\u275A\u275A \u505C\u6B62",
    prev: "\u25C0 \u524D\u306E\u30B3\u30DE",
    prevTitle: "\u2190\uFF08Shift \u3067 10 \u30B3\u30DE\uFF09",
    next: "\u6B21\u306E\u30B3\u30DE \u25B6",
    nextTitle: "\u2192\uFF08Shift \u3067 10 \u30B3\u30DE\uFF09",
    unsupported: (label, path2) => `${label}: ${path2} \u306F\u5BFE\u5FDC\u3057\u3066\u3044\u306A\u3044\u5F62\u5F0F\u3067\u3059\u3002PNG\u30FBJPG\u30FBWebP\u30FBmp4\u30FBwebm \u3092\u4F7F\u3063\u3066\u304F\u3060\u3055\u3044\u3002`,
    loadFailed: (label, path2) => `${label}: ${path2} \u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u30D1\u30B9\u3068\u30D5\u30A1\u30A4\u30EB\u306E\u5F62\u5F0F\u3092\u78BA\u304B\u3081\u3066\u304F\u3060\u3055\u3044\u3002`,
    missingA: "a: \u306B\u30D5\u30A1\u30A4\u30EB\u306E\u30D1\u30B9\u3092\u66F8\u3044\u3066\u304F\u3060\u3055\u3044\u3002",
    missingB: "b: \u306B\u30D5\u30A1\u30A4\u30EB\u306E\u30D1\u30B9\u3092\u66F8\u3044\u3066\u304F\u3060\u3055\u3044\u3002",
    badMode: (value) => `mode: ${value} \u306F\u4F7F\u3048\u307E\u305B\u3093\u3002side\u30FBwipe\u30FBblink \u306E\u3069\u308C\u304B\u306B\u3057\u3066\u304F\u3060\u3055\u3044\u3002`,
    badFps: (value) => `fps: ${value} \u306F\u6570\u5024\uFF081 \u79D2\u3042\u305F\u308A\u306E\u30B3\u30DE\u6570\uFF09\u306B\u3057\u3066\u304F\u3060\u3055\u3044\u3002`,
    badStart: (value) => `start: ${value} \u306F\u6574\u6570\u306B\u3057\u3066\u304F\u3060\u3055\u3044\u3002`,
    badCache: (value) => `cache: ${value} \u306F\u4F7F\u3048\u307E\u305B\u3093\u3002on \u304B off \u306B\u3057\u3066\u304F\u3060\u3055\u3044\u3002`,
    jumpTitle: "\u3053\u306E\u30B3\u30DE\u3078\u79FB\u52D5",
    noticeNoNote: "\u30E1\u30E2\u3092\u66F8\u304F\u30CE\u30FC\u30C8\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093\u3067\u3057\u305F\u3002",
    noticeNoBlockEnd: "media-compare \u306E\u30D6\u30ED\u30C3\u30AF\u306E\u4F4D\u7F6E\u304C\u898B\u3064\u304B\u3089\u305A\u3001\u30E1\u30E2\u3092\u8DB3\u305B\u307E\u305B\u3093\u3067\u3057\u305F\u3002",
    noticeNoBlockAbove: "\u4E0A\u306B\u3042\u308B media-compare \u306E\u30D6\u30ED\u30C3\u30AF\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093\u3067\u3057\u305F\u3002",
    noticeImageOnly: "\u3053\u306E\u30D6\u30ED\u30C3\u30AF\u306F\u7D75\u306A\u306E\u3067\u3001\u30B3\u30DE\u306E\u79FB\u52D5\u306F\u3042\u308A\u307E\u305B\u3093\u3002",
    memoOpen: "\uFF08",
    memoClose: "\uFF09\uFF1A",
    memoEnd: "\uFF1A"
  }
};
function lang() {
  var _a;
  let locale = "";
  try {
    const moment = typeof window !== "undefined" ? window.moment : void 0;
    if (typeof (moment == null ? void 0 : moment.locale) === "function") locale = (_a = moment.locale()) != null ? _a : "";
  } catch (e) {
    locale = "";
  }
  if (!locale && typeof activeDocument !== "undefined") locale = activeDocument.documentElement.lang;
  return locale && locale.startsWith("ja") ? "ja" : "en";
}
function t(key) {
  return STRINGS[lang()][key];
}

// src/view.ts
function isVideoElement(el) {
  return el.tagName === "VIDEO";
}
function isElementNode(node) {
  return node.nodeType === 1;
}
function isHtmlElement(node) {
  return node.nodeType === 1 && node.namespaceURI === "http://www.w3.org/1999/xhtml";
}
function isInputElement(node) {
  return node.nodeType === 1 && node.tagName === "INPUT";
}
function modeLabel(mode) {
  if (mode === "side") return t("modeSide");
  if (mode === "wipe") return t("modeWipe");
  return t("modeBlink");
}
var MODES = ["side", "wipe", "blink"];
var MIN_SCALE = 0.1;
var MAX_SCALE = 12;
var CompareView = class extends import_obsidian2.MarkdownRenderChild {
  constructor(containerEl, options) {
    super(containerEl);
    this.sides = [];
    this.blinkSide = "a";
    this.wipe = 0.5;
    this.scale = 1;
    this.panX = 0;
    this.panY = 0;
    this.playing = false;
    this.modeButtons = /* @__PURE__ */ new Map();
    this.destroyed = false;
    this.restored = false;
    this.pendingSeek = /* @__PURE__ */ new Map();
    this.scrubbed = false;
    this.syncTimer = null;
    this.options = options;
    this.spec = options.spec;
    this.mode = options.spec.mode;
    this.frame = options.spec.start;
    const saved = options.saved;
    if (saved) {
      this.frame = saved.frame;
      this.mode = saved.mode;
      this.wipe = saved.wipe;
      this.scale = saved.scale;
      this.panX = saved.panX;
      this.panY = saved.panY;
      this.blinkSide = saved.blinkSide;
    }
  }
  saveState() {
    var _a, _b;
    (_b = (_a = this.options).onState) == null ? void 0 : _b.call(_a, {
      frame: this.frame,
      mode: this.mode,
      wipe: this.wipe,
      scale: this.scale,
      panX: this.panX,
      panY: this.panY,
      blinkSide: this.blinkSide
    });
  }
  get hasVideo() {
    return this.sides.some((s) => s.source.kind === "video");
  }
  get currentFrame() {
    return this.frame;
  }
  onload() {
    this.build();
  }
  onunload() {
    var _a;
    this.saveState();
    this.destroyed = true;
    this.pause();
    if (this.syncTimer !== null) window.clearInterval(this.syncTimer);
    for (const side of this.sides) {
      if (isVideoElement(side.el)) {
        side.el.pause();
        side.el.removeAttribute("src");
        side.el.load();
      }
      if (side.objectUrl) URL.revokeObjectURL(side.objectUrl);
      (_a = side.cache) == null ? void 0 : _a.destroy();
      if (side.cacheUrl) URL.revokeObjectURL(side.cacheUrl);
    }
  }
  build() {
    const root = this.containerEl;
    root.empty();
    root.addClass("media-compare");
    root.addClass("render-compare");
    root.tabIndex = 0;
    root.setAttribute("aria-label", "Media Compare");
    const toolbar = root.createDiv({ cls: "rc-toolbar" });
    const modes = toolbar.createDiv({ cls: "rc-modes" });
    MODES.forEach((mode) => {
      const button = modes.createEl("button", { cls: "rc-button", text: modeLabel(mode) });
      button.type = "button";
      button.addEventListener("click", (event) => {
        event.preventDefault();
        this.setMode(mode);
        root.focus({ preventScroll: true });
      });
      this.modeButtons.set(mode, button);
    });
    const blinkGroup = toolbar.createDiv({ cls: "rc-blink-group" });
    this.blinkLabel = blinkGroup.createSpan({ cls: "rc-blink-label" });
    const blinkButton = blinkGroup.createEl("button", { cls: "rc-button rc-blink-button", text: t("swap") });
    blinkButton.type = "button";
    blinkButton.title = t("swapTitle");
    blinkButton.addEventListener("click", (event) => {
      event.preventDefault();
      this.toggleBlink();
      root.focus({ preventScroll: true });
    });
    this.frameLabel = toolbar.createSpan({ cls: "rc-frame" });
    const spacer = toolbar.createSpan({ cls: "rc-spacer" });
    spacer.setAttribute("aria-hidden", "true");
    const zoomOut = toolbar.createEl("button", { cls: "rc-button", text: "\u2212" });
    zoomOut.type = "button";
    zoomOut.title = t("zoomOut");
    zoomOut.addEventListener("click", () => this.zoomBy(1 / 1.25));
    const zoomLevel = toolbar.createSpan({ cls: "rc-zoom", text: "100%" });
    zoomLevel.title = t("zoomLevel");
    const zoomIn = toolbar.createEl("button", { cls: "rc-button", text: "\uFF0B" });
    zoomIn.type = "button";
    zoomIn.title = t("zoomIn");
    zoomIn.addEventListener("click", () => this.zoomBy(1.25));
    const zoomReset = toolbar.createEl("button", { cls: "rc-button rc-zoom-reset", text: t("zoomReset") });
    zoomReset.type = "button";
    zoomReset.title = t("zoomResetTitle");
    zoomReset.addEventListener("click", () => this.resetZoom());
    const memo = toolbar.createEl("button", { cls: "rc-button rc-memo", text: t("memo") });
    memo.type = "button";
    memo.title = t("memoTitle");
    memo.addEventListener("click", (event) => {
      event.preventDefault();
      this.pause();
      this.options.onMemo(this.hasVideo ? this.frame : null, this.memoLabel());
    });
    this.stage = root.createDiv({ cls: "rc-stage" });
    this.stage.title = t("stageTitle");
    this.canvas = this.stage.createDiv({ cls: "rc-canvas" });
    this.sides = [
      this.createSide("a", this.spec.labelA, this.options.a),
      this.createSide("b", this.spec.labelB, this.options.b)
    ];
    this.divider = this.canvas.createDiv({ cls: "rc-divider" });
    this.divider.createDiv({ cls: "rc-divider-grip", text: "\u21D4" });
    this.status = root.createDiv({ cls: "rc-status" });
    this.status.hide();
    this.controls = root.createDiv({ cls: "rc-controls" });
    this.playButton = this.controls.createEl("button", { cls: "rc-button", text: t("play") });
    this.playButton.type = "button";
    this.playButton.addEventListener("click", () => {
      this.togglePlay();
      root.focus({ preventScroll: true });
    });
    const prev = this.controls.createEl("button", { cls: "rc-button", text: t("prev") });
    prev.type = "button";
    prev.title = t("prevTitle");
    prev.addEventListener("click", (event) => this.step(event.shiftKey ? -10 : -1));
    const next = this.controls.createEl("button", { cls: "rc-button", text: t("next") });
    next.type = "button";
    next.title = t("nextTitle");
    next.addEventListener("click", (event) => this.step(event.shiftKey ? 10 : 1));
    this.slider = this.controls.createEl("input", { cls: "rc-slider" });
    this.slider.type = "range";
    this.slider.min = String(this.spec.start);
    this.slider.max = String(this.spec.start);
    this.slider.step = "1";
    this.slider.value = String(this.spec.start);
    this.slider.addEventListener("input", () => {
      this.pause();
      this.seekFrame(Number(this.slider.value));
    });
    this.bindPointer();
    this.bindKeys();
    this.setMode(this.mode);
    this.clampPan();
    this.applyTransform();
    this.updateRange();
    this.updateFrameLabel();
  }
  createSide(key, label, source) {
    const wrap = this.canvas.createDiv({ cls: `rc-side rc-side-${key}` });
    let el;
    if (source.kind === "video") {
      const video = wrap.createEl("video", { cls: "rc-media" });
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.controls = false;
      video.draggable = false;
      el = video;
    } else {
      const img = wrap.createEl("img", { cls: "rc-media" });
      img.draggable = false;
      img.alt = label;
      el = img;
    }
    wrap.createDiv({ cls: "rc-label", text: label });
    const side = {
      key,
      label,
      source,
      el,
      wrap,
      shownTime: null,
      objectUrl: null,
      failed: false,
      overlay: null,
      cache: null,
      cacheUrl: null
    };
    if (source.kind === "video") {
      const overlay = wrap.createEl("img", { cls: "rc-media rc-frame-overlay" });
      overlay.draggable = false;
      overlay.alt = "";
      overlay.hide();
      side.overlay = overlay;
    }
    const fail = () => void this.handleLoadError(side);
    el.addEventListener("error", fail);
    if (isVideoElement(el)) {
      const video = el;
      if (this.spec.cache) {
        video.addEventListener("loadeddata", () => this.startCache(side, video), { once: true });
      }
      video.addEventListener("loadedmetadata", () => {
        this.applyAspect(video.videoWidth, video.videoHeight);
        this.updateRange();
        if (this.options.saved && this.frame !== this.spec.start && !this.restored) {
          if (this.videos().every((v) => v.readyState >= 1)) {
            this.restored = true;
            this.seekFrame(this.frame);
          }
        }
        this.updateFrameLabel();
      });
      video.addEventListener("ended", () => this.pause());
      video.addEventListener("seeked", () => {
        const pending = this.pendingSeek.get(video);
        if (pending !== void 0) {
          this.pendingSeek.delete(video);
          if (Math.abs(video.currentTime - pending) > 5e-4) {
            video.currentTime = pending;
            return;
          }
        }
        if (!this.playing) this.updateFrameFromVideo();
      });
      this.trackFrames(side, video);
    } else {
      el.addEventListener("load", () => {
        const img = el;
        this.applyAspect(img.naturalWidth, img.naturalHeight);
      });
    }
    if (source.kind === "unsupported") {
      side.failed = true;
      this.showError(t("unsupported")(label, source.display));
    } else if (source.url) {
      el.src = source.url;
    } else if (source.fallback) {
      void source.fallback().then((url) => {
        if (url && this.destroyed) {
          URL.revokeObjectURL(url);
          return;
        }
        if (!url || this.destroyed) {
          if (!this.destroyed) {
            side.failed = true;
            this.showError(t("loadFailed")(label, source.display));
          }
          return;
        }
        side.objectUrl = url;
        el.src = url;
      }).catch(() => {
        if (this.destroyed) return;
        side.failed = true;
        this.showError(t("loadFailed")(label, source.display));
      });
    }
    return side;
  }
  async handleLoadError(side) {
    if (this.destroyed || side.failed) return;
    if (!side.objectUrl && side.source.fallback) {
      const url = await side.source.fallback().catch(() => null);
      if (url && this.destroyed) {
        URL.revokeObjectURL(url);
        return;
      }
      if (url && !this.destroyed) {
        side.objectUrl = url;
        side.el.src = url;
        return;
      }
    }
    side.failed = true;
    this.showError(t("loadFailed")(side.label, side.source.display));
  }
  showError(message) {
    this.status.show();
    this.status.createDiv({ text: message });
  }
  applyAspect(width, height) {
    if (!width || !height) return;
    if (this.canvas.dataset.aspect) return;
    this.canvas.dataset.aspect = `${width}/${height}`;
    this.canvas.style.setProperty("--rc-aspect", `${width} / ${height}`);
    this.canvas.style.setProperty("--rc-ratio", String(width / height));
  }
  trackFrames(side, video) {
    if (typeof video.requestVideoFrameCallback !== "function") return;
    const callback = (_now, metadata) => {
      if (this.destroyed) return;
      side.shownTime = metadata.mediaTime;
      if (side.key === "a" || !this.videoOf("a")) this.updateFrameFromVideo();
      video.requestVideoFrameCallback(callback);
    };
    video.requestVideoFrameCallback(callback);
  }
  videoOf(key) {
    const side = this.sides.find((s) => s.key === key);
    return side && isVideoElement(side.el) ? side.el : null;
  }
  videos() {
    return this.sides.map((s) => s.el).filter((el) => isVideoElement(el));
  }
  /** The video that drives playback: a when it is a video, otherwise b. */
  master() {
    var _a;
    return (_a = this.videoOf("a")) != null ? _a : this.videoOf("b");
  }
  masterSide() {
    const master = this.master();
    return this.sides.find((s) => s.el === master);
  }
  /** End of the shorter video, in seconds. */
  limitTime() {
    const durations = this.videos().map((v) => v.duration).filter((d) => Number.isFinite(d) && d > 0);
    return durations.length ? Math.min(...durations) : 0;
  }
  lastFrameNumber() {
    const limit = this.limitTime();
    return limit ? lastFrame(limit, this.spec.fps, this.spec.start) : this.spec.start;
  }
  updateRange() {
    this.slider.min = String(this.spec.start);
    this.slider.max = String(this.lastFrameNumber());
    const show = this.hasVideo;
    this.controls.toggle(show);
    this.frameLabel.toggle(show);
  }
  updateFrameFromVideo() {
    var _a;
    if (!this.playing && this.scrubbed) return;
    const side = this.masterSide();
    const master = this.master();
    if (!side || !master) return;
    const time = (_a = side.shownTime) != null ? _a : master.currentTime;
    let frame = frameFromTime(time, this.spec.fps, this.spec.start);
    frame = clampFrame(frame, this.spec.start, this.lastFrameNumber());
    if (frame !== this.frame) {
      this.frame = frame;
      this.updateFrameLabel();
      this.saveState();
    }
  }
  updateFrameLabel() {
    if (!this.hasVideo) return;
    const count = Math.max(0, this.lastFrameNumber() - this.spec.start + 1);
    this.frameLabel.setText(`F${this.frame} / ${count}`);
    this.slider.value = String(this.frame);
  }
  setMode(mode) {
    this.mode = mode;
    this.stage.dataset.mode = mode;
    this.containerEl.dataset.mode = mode;
    for (const [key, button] of this.modeButtons) button.toggleClass("is-active", key === mode);
    this.applyWipe();
    this.applyBlink();
    this.clampPan();
    this.applyTransform();
    this.saveState();
  }
  applyWipe() {
    this.stage.style.setProperty("--rc-wipe", `${(this.wipe * 100).toFixed(2)}%`);
  }
  applyBlink() {
    this.stage.dataset.blink = this.blinkSide;
    const side = this.sides.find((s) => s.key === this.blinkSide);
    this.blinkLabel.setText(this.mode === "blink" && side ? `${t("showing")}${side.label}` : "");
  }
  toggleBlink() {
    this.blinkSide = this.blinkSide === "a" ? "b" : "a";
    this.applyBlink();
    this.saveState();
  }
  memoLabel() {
    if (this.mode === "blink") {
      return this.blinkSide === "a" ? this.spec.labelA : this.spec.labelB;
    }
    return this.spec.labelB;
  }
  // ---------- playback ----------
  togglePlay() {
    if (this.playing) this.pause();
    else void this.play();
  }
  async play() {
    const master = this.master();
    if (!master) return;
    const limit = this.limitTime();
    if (limit && master.currentTime >= limit - 0.5 / this.spec.fps) {
      this.seekFrame(this.spec.start);
      await new Promise((resolve) => window.setTimeout(resolve, 30));
    }
    this.playing = true;
    this.scrubbed = false;
    this.hideOverlays();
    this.playButton.setText(t("pause"));
    for (const video of this.videos()) {
      video.muted = true;
      if (video !== master) video.currentTime = master.currentTime;
      video.play().catch(() => void 0);
    }
    if (this.syncTimer !== null) window.clearInterval(this.syncTimer);
    this.syncTimer = window.setInterval(() => this.syncFollowers(), 1e3 / this.spec.fps);
  }
  pause() {
    if (!this.playing && this.syncTimer === null) {
      for (const video of this.videos()) if (!video.paused) video.pause();
      return;
    }
    this.playing = false;
    if (this.playButton) this.playButton.setText(t("play"));
    if (this.syncTimer !== null) {
      window.clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    for (const video of this.videos()) video.pause();
    const master = this.master();
    if (master) {
      for (const video of this.videos()) {
        if (video !== master && Math.abs(video.currentTime - master.currentTime) > 1e-3) {
          video.currentTime = master.currentTime;
        }
      }
    }
    this.updateFrameFromVideo();
    this.showCachedFrame(this.frame);
  }
  syncFollowers() {
    const master = this.master();
    if (!master) return;
    const limit = this.limitTime();
    if (limit && master.currentTime >= limit - 0.25 / this.spec.fps) {
      this.pause();
      this.seekFrame(this.lastFrameNumber());
      return;
    }
    for (const video of this.videos()) {
      if (video === master) continue;
      if (needsResync(master.currentTime, video.currentTime, this.spec.fps)) {
        video.currentTime = master.currentTime;
      }
      if (video.paused && this.playing) video.play().catch(() => void 0);
    }
    if (typeof master.requestVideoFrameCallback !== "function") this.updateFrameFromVideo();
  }
  step(delta) {
    if (!this.hasVideo) return;
    this.pause();
    this.seekFrame(this.frame + delta);
  }
  seekFrame(frame) {
    if (!this.hasVideo) return;
    const target = clampFrame(Math.round(frame), this.spec.start, this.lastFrameNumber());
    const time = timeForFrame(target, this.spec.fps, this.spec.start);
    const limit = this.limitTime();
    const safeTime = limit ? Math.min(time, Math.max(0, limit - 0.25 / this.spec.fps)) : time;
    for (const video of this.videos()) {
      if (video.seeking) {
        this.pendingSeek.set(video, safeTime);
      } else {
        this.pendingSeek.delete(video);
        video.currentTime = safeTime;
      }
    }
    for (const side of this.sides) side.shownTime = null;
    this.frame = target;
    this.scrubbed = true;
    this.showCachedFrame(target);
    this.updateFrameLabel();
    this.saveState();
  }
  // ---------- frame cache for scrubbing ----------
  startCache(side, video) {
    if (this.destroyed || side.cache) return;
    const cache = new FrameCache("", this.spec.fps, this.spec.start);
    side.cache = cache;
    const load = side.objectUrl ? Promise.resolve(side.objectUrl) : side.source.fallback ? side.source.fallback() : Promise.resolve(video.currentSrc || video.src);
    void load.then((src) => {
      if (this.destroyed) {
        if (src && src !== side.objectUrl && src.startsWith("blob:")) URL.revokeObjectURL(src);
        return;
      }
      if (!src) return;
      if (src !== side.objectUrl && src.startsWith("blob:")) side.cacheUrl = src;
      cache.setSource(src);
      return cache.build();
    });
    cache.onFrame = (frame) => {
      if (!this.destroyed && !this.playing && frame === this.frame) this.showCachedFrame(this.frame);
    };
  }
  showCachedFrame(frame) {
    if (this.playing) return;
    for (const side of this.sides) {
      if (!side.overlay || !side.cache) continue;
      const url = side.cache.get(frame);
      if (!url) continue;
      if (side.overlay.getAttribute("src") !== url) side.overlay.src = url;
      side.overlay.show();
    }
  }
  hideOverlays() {
    var _a;
    for (const side of this.sides) (_a = side.overlay) == null ? void 0 : _a.hide();
  }
  // ---------- zoom and pan ----------
  zoomBy(factor, originX, originY) {
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.scale * factor));
    if (next === this.scale) return;
    const rect = this.stage.getBoundingClientRect();
    const cx = originX != null ? originX : rect.width / 2;
    const cy = originY != null ? originY : rect.height / 2;
    const ratio = next / this.scale;
    this.panX = cx - (cx - this.panX) * ratio;
    this.panY = cy - (cy - this.panY) * ratio;
    this.scale = next;
    this.clampPan();
    this.applyTransform();
    this.saveState();
  }
  resetZoom() {
    this.scale = 1;
    this.panX = 0;
    this.panY = 0;
    this.applyTransform();
  }
  clampPan() {
    const box = this.mode === "side" && this.sides[0] ? this.sides[0].wrap : this.canvas;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    if (this.scale <= 1) {
      this.panX = width * (1 - this.scale) / 2;
      this.panY = height * (1 - this.scale) / 2;
      return;
    }
    const minX = width - width * this.scale;
    const minY = height - height * this.scale;
    this.panX = Math.min(0, Math.max(minX, this.panX));
    this.panY = Math.min(0, Math.max(minY, this.panY));
  }
  applyTransform() {
    const transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.scale})`;
    for (const side of this.sides) {
      side.el.style.transform = transform;
      if (side.overlay) side.overlay.style.transform = transform;
    }
    const zoom = this.containerEl.querySelector(".rc-zoom");
    if (zoom) zoom.setText(`${Math.round(this.scale * 100)}%`);
    this.stage.toggleClass("is-zoomed", this.scale > 1);
    this.saveState();
  }
  // ---------- input ----------
  bindPointer() {
    this.stage.addEventListener(
      "wheel",
      (event) => {
        if (!event.ctrlKey) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = this.canvas.getBoundingClientRect();
        const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
        const factor = Math.exp(-delta * 15e-4);
        const target = !!event.target && isHtmlElement(event.target) ? event.target.closest(".rc-side") : null;
        const base = this.mode === "side" && target ? target.getBoundingClientRect() : rect;
        this.zoomBy(factor, event.clientX - base.left, event.clientY - base.top);
      },
      { passive: false }
    );
    let drag = null;
    this.stage.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      this.containerEl.focus({ preventScroll: true });
      const targetNode = event.target;
      const onDivider = !!targetNode && isElementNode(targetNode) && targetNode.closest(".rc-divider") !== null;
      let kind = "pan";
      if (this.mode === "wipe" && (onDivider || this.scale <= 1)) kind = "wipe";
      if (kind === "pan" && this.scale <= 1 && this.mode !== "blink") return;
      drag = { kind, x: event.clientX, y: event.clientY, panX: this.panX, panY: this.panY, moved: false };
      this.stage.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    this.stage.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (drag.kind === "wipe") {
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width > 0) this.wipe = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
        this.applyWipe();
        this.saveState();
      } else {
        this.panX = drag.panX + dx;
        this.panY = drag.panY + dy;
        this.clampPan();
        this.applyTransform();
      }
    });
    const end = (event) => {
      if (!drag) return;
      const wasClick = !drag.moved;
      drag = null;
      if (this.stage.hasPointerCapture(event.pointerId)) this.stage.releasePointerCapture(event.pointerId);
      if (wasClick && this.mode === "blink") this.toggleBlink();
    };
    this.stage.addEventListener("pointerup", end);
    this.stage.addEventListener("pointercancel", end);
    this.stage.addEventListener("dblclick", () => this.resetZoom());
  }
  bindKeys() {
    this.containerEl.addEventListener("keydown", (event) => {
      const keyTarget = event.target;
      if (keyTarget && isInputElement(keyTarget) && keyTarget.type === "range" && !event.shiftKey) {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.stopPropagation();
          return;
        }
      }
      const step = event.shiftKey ? 10 : 1;
      if (event.key === "ArrowLeft" && this.hasVideo) {
        event.preventDefault();
        event.stopPropagation();
        this.step(-step);
      } else if (event.key === "ArrowRight" && this.hasVideo) {
        event.preventDefault();
        event.stopPropagation();
        this.step(step);
      } else if (event.key === " " && this.hasVideo) {
        event.preventDefault();
        event.stopPropagation();
        this.togglePlay();
      } else if ((event.key === "b" || event.key === "B") && this.mode === "blink") {
        event.preventDefault();
        this.toggleBlink();
      }
    });
  }
};

// src/parse.ts
var MODES2 = ["side", "wipe", "blink"];
function stripComment(value) {
  const match = value.match(/\s+#/);
  if (match && match.index !== void 0) return value.slice(0, match.index).trim();
  return value.trim();
}
function unquote(value) {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if (first === '"' && last === '"' || first === "'" && last === "'") {
      return value.slice(1, -1);
    }
  }
  return value;
}
function parseSpec(source) {
  var _a, _b, _c, _d;
  const values = /* @__PURE__ */ new Map();
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    values.set(key, unquote(stripComment(line.slice(colon + 1))));
  }
  const errors = [];
  const a = (_a = values.get("a")) != null ? _a : "";
  const b = (_b = values.get("b")) != null ? _b : "";
  if (!a) errors.push(t("missingA"));
  if (!b) errors.push(t("missingB"));
  let mode = "side";
  const modeValue = ((_c = values.get("mode")) != null ? _c : "").toLowerCase();
  if (modeValue) {
    if (MODES2.includes(modeValue)) mode = modeValue;
    else errors.push(t("badMode")(modeValue));
  }
  let fps = 24;
  const fpsValue = values.get("fps");
  if (fpsValue) {
    const parsed = Number(fpsValue);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1e3) fps = parsed;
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
  const cacheValue = ((_d = values.get("cache")) != null ? _d : "").toLowerCase();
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
function fileLabel(path2) {
  const clean = path2.split(/[?#]/)[0].replace(/\\/g, "/");
  const name = clean.slice(clean.lastIndexOf("/") + 1);
  return name.replace(/\.[^.]+$/, "");
}
var IMAGE_EXT = /* @__PURE__ */ new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"]);
var VIDEO_EXT = /* @__PURE__ */ new Set(["mp4", "m4v", "webm", "mov"]);
function mediaKind(path2) {
  const clean = path2.split(/[?#]/)[0];
  const dot = clean.lastIndexOf(".");
  if (dot < 0) return "unsupported";
  const ext = clean.slice(dot + 1).toLowerCase();
  if (IMAGE_EXT.has(ext)) return "image";
  if (VIDEO_EXT.has(ext)) return "video";
  return "unsupported";
}
var MEMO_LINE = /^\s*[-*+]\s+F(-?\d+)(?:\s*(?:（[^）]*）|\([^)]*\)))?\s*[：:]/;
function memoLine(frame, label) {
  return label ? `- F${frame}${t("memoOpen")}${label}${t("memoClose")}` : `- F${frame}${t("memoEnd")}`;
}
function imageMemoLine(label) {
  return label ? `- ${t("memoOpen").trim()}${label}${t("memoClose")}` : `- ${t("memoEnd").trim()}`;
}
function memoInsertLine(lines, blockEndLine) {
  let index = blockEndLine + 1;
  while (index < lines.length && MEMO_LINE.test(lines[index])) index++;
  return index;
}

// src/paths.ts
var import_node_path = require("node:path");
function decodeFileUrl(value) {
  let rest = value.replace(/^file:\/\//i, "");
  try {
    rest = decodeURIComponent(rest);
  } catch (e) {
  }
  if (/^\/[a-zA-Z]:/.test(rest)) rest = rest.slice(1);
  else if (!rest.startsWith("/")) rest = "//" + rest;
  return rest;
}
function isWindowsAbsolute(value) {
  return /^[a-zA-Z]:[\\/]/.test(value) || /^\\\\[^\\]/.test(value) || /^\/\/[^/]/.test(value);
}
function classifyPath(raw, noteDir, vaultFileExists) {
  const value = raw.trim().replace(/^<|>$/g, "");
  if (/^https?:\/\//i.test(value) || /^app:\/\//i.test(value)) return { kind: "url", path: value };
  if (/^file:\/\//i.test(value)) return { kind: "external", path: decodeFileUrl(value) };
  if (isWindowsAbsolute(value)) return { kind: "external", path: value };
  if (process.platform !== "win32" && (0, import_node_path.isAbsolute)(value)) return { kind: "external", path: value };
  const cleaned = value.replace(/\\/g, "/").replace(/^\.\//, "");
  const fromRoot = cleaned.replace(/^\/+/, "");
  if (vaultFileExists(fromRoot)) return { kind: "vault", path: fromRoot };
  if (noteDir) {
    const fromNote = normalizeVaultPath(`${noteDir}/${cleaned}`);
    if (vaultFileExists(fromNote)) return { kind: "vault", path: fromNote };
  }
  return { kind: "vault", path: fromRoot };
}
function normalizeVaultPath(path2) {
  const out = [];
  for (const part of path2.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

// src/memo-editor.ts
var import_state = require("@codemirror/state");
var import_view = require("@codemirror/view");
var FrameWidget = class extends import_view.WidgetType {
  constructor(text, frame) {
    super();
    this.text = text;
    this.frame = frame;
  }
  eq(other) {
    return other.text === this.text && other.frame === this.frame;
  }
  toDOM() {
    const span = createSpan();
    span.className = "rc-memo-frame";
    span.dataset.frame = this.frame;
    span.textContent = this.text;
    span.title = t("jumpTitle");
    return span;
  }
  ignoreEvent() {
    return false;
  }
};
function buildDecorations(view) {
  const builder = new import_state.RangeSetBuilder();
  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      const match = line.text.match(MEMO_LINE);
      if (match && !/^\s*(`{3,}|~{3,})/.test(line.text)) {
        const frameText = `F${match[1]}`;
        const offset = line.text.indexOf(frameText, line.text.search(/[-*+]/));
        if (offset >= 0) {
          const start = line.from + offset;
          builder.add(
            start,
            start + frameText.length,
            import_view.Decoration.replace({ widget: new FrameWidget(frameText, match[1]) })
          );
        }
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}
function memoEditorExtension() {
  return import_view.ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = buildDecorations(view);
      }
      update(update) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations }
  );
}

// src/main.ts
var MIME = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  avif: "image/avif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime"
};
var MediaComparePlugin = class extends import_obsidian3.Plugin {
  constructor() {
    super(...arguments);
    this.views = /* @__PURE__ */ new Set();
    this.states = /* @__PURE__ */ new Map();
  }
  async onload() {
    this.registerMarkdownCodeBlockProcessor("media-compare", (source, el, ctx) => {
      this.renderBlock(source, el, ctx);
    });
    this.registerMarkdownCodeBlockProcessor("render-compare", (source, el, ctx) => {
      this.renderBlock(source, el, ctx);
    });
    this.registerMarkdownPostProcessor((el, ctx) => {
      this.decorateMemos(el, ctx);
    });
    this.registerEditorExtension(memoEditorExtension());
    const onClick = (event) => {
      const target = event.target;
      const node = target;
      if (!node || node.nodeType !== 1) return;
      const hit = node.closest(".rc-memo-frame");
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      const frame = Number(hit.dataset.frame);
      this.jumpToFrame(hit, frame);
    };
    const docs = /* @__PURE__ */ new Set([activeDocument]);
    this.app.workspace.iterateAllLeaves((leaf) => docs.add(leaf.view.containerEl.ownerDocument));
    for (const doc of docs) this.registerDomEvent(doc, "click", onClick);
    this.registerEvent(
      this.app.workspace.on("window-open", (_workspaceWindow, win) => {
        this.registerDomEvent(win.document, "click", onClick);
      })
    );
  }
  onunload() {
    this.views.clear();
  }
  vaultBase() {
    const adapter = this.app.vault.adapter;
    return adapter instanceof import_obsidian3.FileSystemAdapter ? adapter.getBasePath() : null;
  }
  resolveSource(raw, sourcePath) {
    const kind = mediaKind(raw);
    const noteFile = this.app.vault.getAbstractFileByPath(sourcePath);
    const noteDir = noteFile instanceof import_obsidian3.TFile && noteFile.parent ? noteFile.parent.path : "";
    const resolved = classifyPath(raw, noteDir === "/" ? "" : noteDir, (p) => {
      const file = this.app.vault.getAbstractFileByPath((0, import_obsidian3.normalizePath)(p));
      return file instanceof import_obsidian3.TFile;
    });
    if (resolved.kind === "url") return { url: resolved.path, kind, display: raw };
    if (resolved.kind === "vault") {
      const file = this.app.vault.getAbstractFileByPath((0, import_obsidian3.normalizePath)(resolved.path));
      if (file instanceof import_obsidian3.TFile) {
        const vaultFile = file;
        const ext = vaultFile.extension.toLowerCase();
        return {
          url: this.app.vault.getResourcePath(vaultFile),
          kind,
          display: raw,
          fallback: async () => {
            var _a;
            const data = await this.app.vault.readBinary(vaultFile);
            return URL.createObjectURL(new Blob([data], { type: (_a = MIME[ext]) != null ? _a : "application/octet-stream" }));
          }
        };
      }
      const base = this.vaultBase();
      if (base) {
        const abs2 = `${base}/${resolved.path}`;
        if ((0, import_node_fs.existsSync)(abs2)) return this.externalSource(abs2, kind, raw);
      }
      return {
        url: "",
        kind,
        display: raw,
        fallback: async () => null
      };
    }
    let abs = resolved.path;
    if (!(0, import_node_fs.existsSync)(abs) && this.vaultBase() && !/^[a-zA-Z]:|^\\\\|^\/\//.test(abs)) {
      abs = `${this.vaultBase()}/${abs}`;
    }
    return this.externalSource(abs, kind, raw);
  }
  externalSource(abs, kind, display) {
    const ext = abs.slice(abs.lastIndexOf(".") + 1).toLowerCase();
    let loading = null;
    return {
      url: "",
      kind,
      display,
      fallback: () => {
        loading != null ? loading : loading = (async () => {
          var _a;
          if (!(0, import_node_fs.existsSync)(abs) || !(0, import_node_fs.statSync)(abs).isFile()) return null;
          const data = await (0, import_promises.readFile)(abs);
          const blob = new Blob([new Uint8Array(data)], { type: (_a = MIME[ext]) != null ? _a : "application/octet-stream" });
          return URL.createObjectURL(blob);
        })().catch(() => null);
        return loading;
      }
    };
  }
  renderBlock(source, el, ctx) {
    const spec = parseSpec(source);
    if (spec.errors.length) {
      const box = el.createDiv({ cls: "media-compare render-compare rc-error" });
      for (const error of spec.errors) box.createDiv({ text: error });
      if (!spec.a || !spec.b) return;
    }
    const info = ctx.getSectionInfo(el);
    const sourcePath = ctx.sourcePath;
    const stateKey = `${sourcePath}
${info ? info.lineStart : ""}
${source.trim()}`;
    const view = new CompareView(el, {
      spec,
      a: this.resolveSource(spec.a, sourcePath),
      b: this.resolveSource(spec.b, sourcePath),
      saved: this.states.get(stateKey),
      onState: (state) => this.states.set(stateKey, state),
      onMemo: (frame, label) => {
        var _a;
        const current = (_a = ctx.getSectionInfo(el)) != null ? _a : info;
        void this.insertMemo(sourcePath, current ? current.lineEnd : null, source, frame, label);
      }
    });
    ctx.addChild(view);
    const entry = { view, sourcePath, el };
    this.views.add(entry);
    view.register(() => this.views.delete(entry));
  }
  async insertMemo(sourcePath, blockEnd, blockSource, frame, label) {
    const file = this.app.vault.getAbstractFileByPath(sourcePath);
    if (!(file instanceof import_obsidian3.TFile)) {
      new import_obsidian3.Notice(t("noticeNoNote"));
      return;
    }
    const text = frame === null ? imageMemoLine(label) : memoLine(frame, label);
    let insertAt = -1;
    const markdownView = this.app.workspace.getLeavesOfType("markdown").map((leaf) => leaf.view).find((v) => {
      var _a;
      return v instanceof import_obsidian3.MarkdownView && ((_a = v.file) == null ? void 0 : _a.path) === sourcePath;
    });
    await this.app.vault.process(file, (data) => {
      var _a;
      const eol = data.includes("\r\n") ? "\r\n" : "\n";
      const lines = data.split(/\r?\n/);
      let end = blockEnd;
      if (end === null || !/^\s*(`{3,}|~{3,})\s*$/.test((_a = lines[end]) != null ? _a : "")) {
        end = findBlockEnd(lines, blockSource);
      }
      if (end === null) return data;
      insertAt = memoInsertLine(lines, end);
      lines.splice(insertAt, 0, text);
      return lines.join(eol);
    });
    if (insertAt < 0) {
      new import_obsidian3.Notice(t("noticeNoBlockEnd"));
      return;
    }
    if (markdownView) {
      const state = markdownView.leaf.getViewState();
      if (state.state && state.state.mode === "preview") {
        state.state.mode = "source";
        await markdownView.leaf.setViewState(state);
      }
      const editor = markdownView.editor;
      window.setTimeout(() => {
        const line = Math.min(insertAt, editor.lastLine());
        const ch = editor.getLine(line).length;
        editor.setCursor({ line, ch });
        editor.focus();
      }, 50);
    }
  }
  decorateMemos(el, _ctx) {
    var _a;
    const items = el.matches("li") ? [el] : Array.from(el.querySelectorAll("li"));
    for (const item of items) {
      if (item.querySelector(".rc-memo-frame")) continue;
      const walker = item.ownerDocument.createTreeWalker(item, NodeFilter.SHOW_TEXT);
      const first = walker.nextNode();
      if (!first || !first.textContent) continue;
      const lineText = `- ${(_a = item.textContent) != null ? _a : ""}`;
      if (!MEMO_LINE.test(lineText)) continue;
      const match = first.textContent.match(/^(\s*)(F(-?\d+))/);
      if (!match) continue;
      const span = item.ownerDocument.createSpan();
      span.className = "rc-memo-frame";
      span.dataset.frame = match[3];
      span.textContent = match[2];
      span.title = t("jumpTitle");
      const after = first.textContent.slice(match[0].length);
      const parent = first.parentNode;
      if (!parent) continue;
      parent.insertBefore(item.ownerDocument.createTextNode(match[1]), first);
      parent.insertBefore(span, first);
      first.textContent = after;
    }
  }
  jumpToFrame(target, frame) {
    if (!Number.isFinite(frame)) return;
    const candidates = Array.from(this.views).filter(
      (entry) => entry.el.isConnected && entry.el.getBoundingClientRect().width > 0
    );
    let best = null;
    for (const entry of candidates) {
      const position = entry.el.compareDocumentPosition(target);
      if (position & Node.DOCUMENT_POSITION_FOLLOWING) {
        if (!best || best.el.compareDocumentPosition(entry.el) & Node.DOCUMENT_POSITION_FOLLOWING) best = entry;
      }
    }
    if (!best) {
      const sameDoc = candidates.filter((entry) => entry.el.ownerDocument === target.ownerDocument);
      best = sameDoc.length === 1 ? sameDoc[0] : null;
    }
    if (!best) {
      new import_obsidian3.Notice(t("noticeNoBlockAbove"));
      return;
    }
    if (!best.view.hasVideo) {
      new import_obsidian3.Notice(t("noticeImageOnly"));
      return;
    }
    best.view.pause();
    best.view.seekFrame(frame);
    best.el.scrollIntoView({ block: "nearest" });
  }
};
function findBlockEnd(lines, blockSource) {
  const wanted = blockSource.replace(/\r\n/g, "\n").trim();
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i].match(/^\s*(`{3,}|~{3,})\s*(?:media-compare|render-compare)\s*$/i);
    if (!open) continue;
    const marker = open[1];
    for (let j = i + 1; j < lines.length; j++) {
      if (new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`).test(lines[j])) {
        const body = lines.slice(i + 1, j).join("\n").trim();
        if (body === wanted) return j;
        i = j;
        break;
      }
    }
  }
  return null;
}
