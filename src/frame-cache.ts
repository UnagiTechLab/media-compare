/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */

import { requestUrl } from "obsidian";
import { frameFromTime, timeForFrame } from "./frames";

function readLocalUrl(url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("GET", url);
    request.responseType = "arraybuffer";
    request.onload = () => resolve(request.response as ArrayBuffer);
    request.onerror = () => reject(new Error("read"));
    request.send();
  });
}
import { parseMp4Video } from "./mp4";

/**
 * Decodes every frame of a video once and keeps it as a JPEG, so moving the
 * slider can show each frame immediately. Seeking the video itself is slow
 * when keyframes are far apart.
 *
 * H.264 MP4 files are decoded with WebCodecs, which returns every frame.
 * Other files fall back to playing a hidden video and filling skipped frames.
 */
export class FrameCache {
  private frames = new Map<number, string>();
  private video: HTMLVideoElement;
  private canvas: HTMLCanvasElement;
  private stopped = false;
  private done = false;
  private encoding = 0;
  ready = false;
  onFrame: ((frame: number) => void) | null = null;

  constructor(
    private src: string,
    private fps: number,
    private start: number,
  ) {
    this.video = createEl("video");
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.preload = "auto";
    if (src) this.video.src = src;
    this.video.addClass("rc-cache-video");
    this.canvas = createEl("canvas");
  }

  setSource(src: string): void {
    this.src = src;
    this.video.src = src;
  }

  get complete(): boolean {
    return this.done;
  }

  get size(): number {
    return this.frames.size;
  }

  get(frame: number): string | undefined {
    const url = this.frames.get(frame);
    return url || undefined;
  }

  async build(): Promise<void> {
    if (await this.buildWithWebCodecs()) {
      this.finish();
      return;
    }
    await this.buildByPlayback();
    this.finish();
  }

  private finish(): void {
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    this.video.remove();
    this.done = true;
    this.ready = this.frames.size > 0;
  }

  private async buildWithWebCodecs(): Promise<boolean> {
    if (typeof VideoDecoder !== "function" || !this.src) return false;
    let buffer: ArrayBuffer;
    try {
      if (this.src.startsWith("blob:") || this.src.startsWith("data:")) {
        // Local blob and data URLs are not network requests; read them with XMLHttpRequest.
        buffer = await readLocalUrl(this.src);
      } else {
        buffer = await requestUrl({ url: this.src }).arrayBuffer;
      }
    } catch {
      return false;
    }
    if (this.stopped) return true;
    const track = parseMp4Video(buffer);
    if (!track || !track.samples.length) return false;

    const config: VideoDecoderConfig = {
      codec: track.codec,
      description: track.description,
      codedWidth: track.width,
      codedHeight: track.height,
      optimizeForLatency: true,
    };
    try {
      const support = await VideoDecoder.isConfigSupported(config);
      if (!support.supported) return false;
    } catch {
      return false;
    }

    this.canvas.width = track.width;
    this.canvas.height = track.height;
    const bytes = new Uint8Array(buffer);
    let failed = false;
    const decoder = new VideoDecoder({
      output: (frame) => {
        if (!this.stopped) {
          const number = frameFromTime(frame.timestamp / 1_000_000, this.fps, this.start);
          this.storeImage(number, frame, frame.displayWidth, frame.displayHeight);
        }
        frame.close();
      },
      error: () => {
        failed = true;
      },
    });
    try {
      decoder.configure(config);
      for (const sample of track.samples) {
        if (this.stopped || failed) break;
        decoder.decode(
          new EncodedVideoChunk({
            type: sample.key ? "key" : "delta",
            timestamp: Math.round(sample.time * 1_000_000),
            duration: Math.round(sample.duration * 1_000_000),
            data: bytes.subarray(sample.offset, sample.offset + sample.size),
          }),
        );
        if (decoder.decodeQueueSize > 30) {
          await new Promise((resolve) => window.setTimeout(resolve, 5));
        }
      }
      if (!failed && !this.stopped) await decoder.flush();
    } catch {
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

  private async buildByPlayback(): Promise<void> {
    const video = this.video;
    try {
      await new Promise<void>((resolve, reject) => {
        if (video.readyState >= 2) return resolve();
        video.addEventListener("loadeddata", () => resolve(), { once: true });
        video.addEventListener("error", () => reject(new Error("load")), { once: true });
      });
    } catch {
      return;
    }
    if (this.stopped) return;
    this.video.ownerDocument.body.appendChild(video);
    this.canvas.width = video.videoWidth;
    this.canvas.height = video.videoHeight;

    video.playbackRate = 0.5;
    if (typeof video.requestVideoFrameCallback === "function") {
      const capture: VideoFrameRequestCallback = (_now, metadata) => {
        if (this.stopped) return;
        this.storeImage(
          frameFromTime(metadata.mediaTime, this.fps, this.start),
          video,
          video.videoWidth,
          video.videoHeight,
        );
        if (!video.ended) video.requestVideoFrameCallback(capture);
      };
      video.requestVideoFrameCallback(capture);
    }
    await new Promise<void>((resolve) => {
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

  private seekTo(time: number): Promise<void> {
    return new Promise((resolve) => {
      const video = this.video;
      const done = () => {
        video.removeEventListener("seeked", done);
        resolve();
      };
      video.addEventListener("seeked", done);
      video.currentTime = Math.min(time, Math.max(0, video.duration - 0.001));
    });
  }

  private nextPresentedFrame(): Promise<void> {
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

  private storeImage(frame: number, source: CanvasImageSource, width: number, height: number): void {
    if (this.frames.has(frame) || !this.canvas.width) return;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(source, 0, 0, width || this.canvas.width, height || this.canvas.height);
    this.frames.set(frame, "");
    this.encoding++;
    this.canvas.toBlob(
      (blob) => {
        this.encoding--;
        if (!blob || this.stopped) {
          this.frames.delete(frame);
          return;
        }
        this.frames.set(frame, URL.createObjectURL(blob));
        this.ready = true;
        this.onFrame?.(frame);
      },
      "image/jpeg",
      0.9,
    );
  }

  private async waitEncoding(): Promise<void> {
    while (this.encoding > 0 && !this.stopped) {
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    }
  }

  destroy(): void {
    this.stopped = true;
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    this.video.remove();
    for (const url of this.frames.values()) if (url) URL.revokeObjectURL(url);
    this.frames.clear();
  }
}
