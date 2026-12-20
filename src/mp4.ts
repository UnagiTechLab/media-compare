/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */

export interface Mp4Sample {
  offset: number;
  size: number;
  /** Presentation time in seconds. */
  time: number;
  duration: number;
  key: boolean;
}

export interface Mp4VideoTrack {
  codec: string;
  description: Uint8Array;
  width: number;
  height: number;
  samples: Mp4Sample[];
}

interface Box {
  type: string;
  start: number;
  end: number;
  header: number;
}

function readBoxes(view: DataView, start: number, end: number): Box[] {
  const out: Box[] = [];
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

function child(view: DataView, box: Box, type: string, extra = 0): Box | null {
  return readBoxes(view, box.start + box.header + extra, box.end).find((b) => b.type === type) ?? null;
}

function path(view: DataView, box: Box, types: string[]): Box | null {
  let current: Box | null = box;
  for (const type of types) {
    if (!current) return null;
    current = child(view, current, type);
  }
  return current;
}

/** Read the first H.264 video track of an MP4 file. Returns null for other formats. */
export function parseMp4Video(buffer: ArrayBuffer): Mp4VideoTrack | null {
  try {
    return readMp4Video(buffer);
  } catch {
    // A damaged or truncated file falls back to playback.
    return null;
  }
}

function readMp4Video(buffer: ArrayBuffer): Mp4VideoTrack | null {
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
      view.getUint8(hdlr.start + hdlr.header + 11),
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
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    const codec = `avc1.${hex(description[1])}${hex(description[2])}${hex(description[3])}`;

    // Sample sizes
    const stsz = child(view, stbl, "stsz");
    if (!stsz) return null;
    const fixedSize = view.getUint32(stsz.start + stsz.header + 4);
    const sampleCount = view.getUint32(stsz.start + stsz.header + 8);
    const sizes: number[] = [];
    for (let i = 0; i < sampleCount; i++) {
      sizes.push(fixedSize || view.getUint32(stsz.start + stsz.header + 12 + i * 4));
    }

    // Chunk offsets
    const stco = child(view, stbl, "stco");
    const co64 = child(view, stbl, "co64");
    const offsets: number[] = [];
    if (stco) {
      const n = view.getUint32(stco.start + stco.header + 4);
      for (let i = 0; i < n; i++) offsets.push(view.getUint32(stco.start + stco.header + 8 + i * 4));
    } else if (co64) {
      const n = view.getUint32(co64.start + co64.header + 4);
      for (let i = 0; i < n; i++) offsets.push(Number(view.getBigUint64(co64.start + co64.header + 8 + i * 8)));
    } else {
      return null;
    }

    // Samples per chunk
    const stsc = child(view, stbl, "stsc");
    if (!stsc) return null;
    const stscCount = view.getUint32(stsc.start + stsc.header + 4);
    const runs: { firstChunk: number; perChunk: number }[] = [];
    for (let i = 0; i < stscCount; i++) {
      const base = stsc.start + stsc.header + 8 + i * 12;
      runs.push({ firstChunk: view.getUint32(base), perChunk: view.getUint32(base + 4) });
    }
    const sampleOffsets: number[] = [];
    let sampleIndex = 0;
    for (let chunk = 0; chunk < offsets.length && sampleIndex < sampleCount; chunk++) {
      let perChunk = runs[0]?.perChunk ?? 0;
      for (const run of runs) if (run.firstChunk <= chunk + 1) perChunk = run.perChunk;
      let offset = offsets[chunk];
      for (let j = 0; j < perChunk && sampleIndex < sampleCount; j++) {
        sampleOffsets.push(offset);
        offset += sizes[sampleIndex];
        sampleIndex++;
      }
    }

    // Decode times
    const stts = child(view, stbl, "stts");
    const decodeTimes: number[] = [];
    const durations: number[] = [];
    if (stts) {
      const n = view.getUint32(stts.start + stts.header + 4);
      let t = 0;
      for (let i = 0; i < n; i++) {
        const base = stts.start + stts.header + 8 + i * 8;
        const count = view.getUint32(base);
        const delta = view.getUint32(base + 4);
        for (let j = 0; j < count; j++) {
          decodeTimes.push(t);
          durations.push(delta);
          t += delta;
        }
      }
    }

    // Composition offsets (B-frames)
    const ctts = child(view, stbl, "ctts");
    const compOffsets: number[] = new Array<number>(sampleCount).fill(0);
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

    // Key frames
    const stss = child(view, stbl, "stss");
    const keys = new Set<number>();
    if (stss) {
      const n = view.getUint32(stss.start + stss.header + 4);
      for (let i = 0; i < n; i++) keys.add(view.getUint32(stss.start + stss.header + 8 + i * 4) - 1);
    }

    // Edit list: media start offset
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

    const minComp = Math.min(...decodeTimes.map((t, i) => t + (compOffsets[i] ?? 0)));
    const samples: Mp4Sample[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const presentation = (decodeTimes[i] ?? 0) + (compOffsets[i] ?? 0) - (mediaStart || minComp);
      samples.push({
        offset: sampleOffsets[i] ?? 0,
        size: sizes[i],
        time: presentation / timescale,
        duration: (durations[i] ?? 0) / timescale,
        key: stss ? keys.has(i) : true,
      });
    }
    return { codec, description, width, height, samples };
  }
  return null;
}
