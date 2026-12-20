/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */

import { MarkdownRenderChild } from "obsidian";
import { clampFrame, frameFromTime, lastFrame, needsResync, timeForFrame } from "./frames";
import type { CompareMode, CompareSpec, MediaKind } from "./parse";
import { FrameCache } from "./frame-cache";
import { t } from "./i18n";

// Check element types by tag name so the check also works for elements in pop-out windows,
// including on Obsidian versions older than 1.16.0.
function isVideoElement(el: Element): el is HTMLVideoElement {
  return el.tagName === "VIDEO";
}

function isElementNode(node: Node): node is Element {
  return node.nodeType === 1;
}

function isHtmlElement(node: Node): node is HTMLElement {
  return node.nodeType === 1 && (node as Element).namespaceURI === "http://www.w3.org/1999/xhtml";
}

function isInputElement(node: Node): node is HTMLInputElement {
  return node.nodeType === 1 && (node as Element).tagName === "INPUT";
}

export interface MediaSource {
  url: string;
  kind: MediaKind;
  display: string;
  /** Fallback loader used when the direct URL cannot be opened. */
  fallback?: () => Promise<string | null>;
}

interface Side {
  key: "a" | "b";
  label: string;
  source: MediaSource;
  el: HTMLImageElement | HTMLVideoElement;
  wrap: HTMLElement;
  shownTime: number | null;
  objectUrl: string | null;
  failed: boolean;
  overlay: HTMLImageElement | null;
  cache: FrameCache | null;
  cacheUrl: string | null;
}

function modeLabel(mode: CompareMode): string {
  if (mode === "side") return t("modeSide");
  if (mode === "wipe") return t("modeWipe");
  return t("modeBlink");
}

const MODES: CompareMode[] = ["side", "wipe", "blink"];

const MIN_SCALE = 0.1;
const MAX_SCALE = 12;

export interface CompareViewOptions {
  spec: CompareSpec;
  a: MediaSource;
  b: MediaSource;
  onMemo: (frame: number | null, label: string) => void;
  /** State kept from the previous rendering of the same block, e.g. after a memo was added. */
  saved?: ViewState;
  onState?: (state: ViewState) => void;
}

export interface ViewState {
  frame: number;
  mode: CompareMode;
  wipe: number;
  scale: number;
  panX: number;
  panY: number;
  blinkSide: "a" | "b";
}

export class CompareView extends MarkdownRenderChild {
  readonly spec: CompareSpec;
  private options: CompareViewOptions;
  private sides: Side[] = [];
  private mode: CompareMode;
  private blinkSide: "a" | "b" = "a";
  private wipe = 0.5;
  private scale = 1;
  private panX = 0;
  private panY = 0;
  private frame: number;
  private playing = false;
  private stage!: HTMLElement;
  private canvas!: HTMLElement;
  private divider!: HTMLElement;
  private frameLabel!: HTMLElement;
  private playButton!: HTMLButtonElement;
  private slider!: HTMLInputElement;
  private controls!: HTMLElement;
  private modeButtons = new Map<CompareMode, HTMLButtonElement>();
  private blinkLabel!: HTMLElement;
  private status!: HTMLElement;
  private destroyed = false;
  private restored = false;
  private pendingSeek = new Map<HTMLVideoElement, number>();
  private scrubbed = false;
  private syncTimer: number | null = null;

  constructor(containerEl: HTMLElement, options: CompareViewOptions) {
    super(containerEl);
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

  private saveState(): void {
    this.options.onState?.({
      frame: this.frame,
      mode: this.mode,
      wipe: this.wipe,
      scale: this.scale,
      panX: this.panX,
      panY: this.panY,
      blinkSide: this.blinkSide,
    });
  }

  get hasVideo(): boolean {
    return this.sides.some((s) => s.source.kind === "video");
  }

  get currentFrame(): number {
    return this.frame;
  }

  onload(): void {
    this.build();
  }

  onunload(): void {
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
      side.cache?.destroy();
      if (side.cacheUrl) URL.revokeObjectURL(side.cacheUrl);
    }
  }

  private build(): void {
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

    const zoomOut = toolbar.createEl("button", { cls: "rc-button", text: "−" });
    zoomOut.type = "button";
    zoomOut.title = t("zoomOut");
    zoomOut.addEventListener("click", () => this.zoomBy(1 / 1.25));
    const zoomLevel = toolbar.createSpan({ cls: "rc-zoom", text: "100%" });
    zoomLevel.title = t("zoomLevel");
    const zoomIn = toolbar.createEl("button", { cls: "rc-button", text: "＋" });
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
      this.createSide("b", this.spec.labelB, this.options.b),
    ];

    this.divider = this.canvas.createDiv({ cls: "rc-divider" });
    this.divider.createDiv({ cls: "rc-divider-grip", text: "⇔" });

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

  private createSide(key: "a" | "b", label: string, source: MediaSource): Side {
    const wrap = this.canvas.createDiv({ cls: `rc-side rc-side-${key}` });
    let el: HTMLImageElement | HTMLVideoElement;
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

    const side: Side = {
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
      cacheUrl: null,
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
        if (pending !== undefined) {
          this.pendingSeek.delete(video);
          if (Math.abs(video.currentTime - pending) > 0.0005) {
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
      // Files outside the vault are read from disk and shown from a blob URL.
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

  private async handleLoadError(side: Side): Promise<void> {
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

  private showError(message: string): void {
    this.status.show();
    this.status.createDiv({ text: message });
  }

  private applyAspect(width: number, height: number): void {
    if (!width || !height) return;
    if (this.canvas.dataset.aspect) return;
    this.canvas.dataset.aspect = `${width}/${height}`;
    this.canvas.style.setProperty("--rc-aspect", `${width} / ${height}`);
    this.canvas.style.setProperty("--rc-ratio", String(width / height));
  }

  private trackFrames(side: Side, video: HTMLVideoElement): void {
    if (typeof video.requestVideoFrameCallback !== "function") return;
    const callback: VideoFrameRequestCallback = (_now, metadata) => {
      if (this.destroyed) return;
      side.shownTime = metadata.mediaTime;
      if (side.key === "a" || !this.videoOf("a")) this.updateFrameFromVideo();
      video.requestVideoFrameCallback(callback);
    };
    video.requestVideoFrameCallback(callback);
  }

  private videoOf(key: "a" | "b"): HTMLVideoElement | null {
    const side = this.sides.find((s) => s.key === key);
    return side && isVideoElement(side.el) ? side.el : null;
  }

  private videos(): HTMLVideoElement[] {
    return this.sides.map((s) => s.el).filter((el): el is HTMLVideoElement => isVideoElement(el));
  }

  /** The video that drives playback: a when it is a video, otherwise b. */
  private master(): HTMLVideoElement | null {
    return this.videoOf("a") ?? this.videoOf("b");
  }

  private masterSide(): Side | undefined {
    const master = this.master();
    return this.sides.find((s) => s.el === master);
  }

  /** End of the shorter video, in seconds. */
  private limitTime(): number {
    const durations = this.videos()
      .map((v) => v.duration)
      .filter((d) => Number.isFinite(d) && d > 0);
    return durations.length ? Math.min(...durations) : 0;
  }

  private lastFrameNumber(): number {
    const limit = this.limitTime();
    return limit ? lastFrame(limit, this.spec.fps, this.spec.start) : this.spec.start;
  }

  private updateRange(): void {
    this.slider.min = String(this.spec.start);
    this.slider.max = String(this.lastFrameNumber());
    const show = this.hasVideo;
    this.controls.toggle(show);
    this.frameLabel.toggle(show);
  }

  private updateFrameFromVideo(): void {
    // While paused, keep the frame chosen by the slider or the step buttons.
    if (!this.playing && this.scrubbed) return;
    const side = this.masterSide();
    const master = this.master();
    if (!side || !master) return;
    const time = side.shownTime ?? master.currentTime;
    let frame = frameFromTime(time, this.spec.fps, this.spec.start);
    frame = clampFrame(frame, this.spec.start, this.lastFrameNumber());
    if (frame !== this.frame) {
      this.frame = frame;
      this.updateFrameLabel();
      this.saveState();
    }
  }

  private updateFrameLabel(): void {
    if (!this.hasVideo) return;
    const count = Math.max(0, this.lastFrameNumber() - this.spec.start + 1);
    this.frameLabel.setText(`F${this.frame} / ${count}`);
    this.slider.value = String(this.frame);
  }

  private setMode(mode: CompareMode): void {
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

  private applyWipe(): void {
    this.stage.style.setProperty("--rc-wipe", `${(this.wipe * 100).toFixed(2)}%`);
  }

  private applyBlink(): void {
    this.stage.dataset.blink = this.blinkSide;
    const side = this.sides.find((s) => s.key === this.blinkSide);
    this.blinkLabel.setText(this.mode === "blink" && side ? `${t("showing")}${side.label}` : "");
  }

  private toggleBlink(): void {
    this.blinkSide = this.blinkSide === "a" ? "b" : "a";
    this.applyBlink();
    this.saveState();
  }

  memoLabel(): string {
    if (this.mode === "blink") {
      return this.blinkSide === "a" ? this.spec.labelA : this.spec.labelB;
    }
    return this.spec.labelB;
  }

  // ---------- playback ----------

  private togglePlay(): void {
    if (this.playing) this.pause();
    else void this.play();
  }

  private async play(): Promise<void> {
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
      video.play().catch(() => undefined);
    }
    if (this.syncTimer !== null) window.clearInterval(this.syncTimer);
    this.syncTimer = window.setInterval(() => this.syncFollowers(), 1000 / this.spec.fps);
  }

  pause(): void {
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
        if (video !== master && Math.abs(video.currentTime - master.currentTime) > 0.001) {
          video.currentTime = master.currentTime;
        }
      }
    }
    this.updateFrameFromVideo();
    this.showCachedFrame(this.frame);
  }

  private syncFollowers(): void {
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
      if (video.paused && this.playing) video.play().catch(() => undefined);
    }
    if (typeof master.requestVideoFrameCallback !== "function") this.updateFrameFromVideo();
  }

  step(delta: number): void {
    if (!this.hasVideo) return;
    this.pause();
    this.seekFrame(this.frame + delta);
  }

  seekFrame(frame: number): void {
    if (!this.hasVideo) return;
    const target = clampFrame(Math.round(frame), this.spec.start, this.lastFrameNumber());
    const time = timeForFrame(target, this.spec.fps, this.spec.start);
    const limit = this.limitTime();
    const safeTime = limit ? Math.min(time, Math.max(0, limit - 0.25 / this.spec.fps)) : time;
    for (const video of this.videos()) {
      // While a seek is still running, keep only the newest target and apply it
      // when the current seek finishes, so dragging the slider follows frame by frame.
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

  private startCache(side: Side, video: HTMLVideoElement): void {
    if (this.destroyed || side.cache) return;
    // Read the file into a blob URL: frames drawn from Obsidian's app:// URL
    // cannot be exported from a canvas.
    const cache = new FrameCache("", this.spec.fps, this.spec.start);
    side.cache = cache;
    const load = side.objectUrl
      ? Promise.resolve(side.objectUrl)
      : side.source.fallback
        ? side.source.fallback()
        : Promise.resolve(video.currentSrc || video.src);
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

  private showCachedFrame(frame: number): void {
    if (this.playing) return;
    for (const side of this.sides) {
      if (!side.overlay || !side.cache) continue;
      const url = side.cache.get(frame);
      if (!url) continue;
      if (side.overlay.getAttribute("src") !== url) side.overlay.src = url;
      side.overlay.show();
    }
  }

  private hideOverlays(): void {
    for (const side of this.sides) side.overlay?.hide();
  }

  // ---------- zoom and pan ----------

  private zoomBy(factor: number, originX?: number, originY?: number): void {
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.scale * factor));
    if (next === this.scale) return;
    const rect = this.stage.getBoundingClientRect();
    const cx = originX ?? rect.width / 2;
    const cy = originY ?? rect.height / 2;
    // Keep the point under the cursor in place.
    const ratio = next / this.scale;
    this.panX = cx - (cx - this.panX) * ratio;
    this.panY = cy - (cy - this.panY) * ratio;
    this.scale = next;
    this.clampPan();
    this.applyTransform();
    this.saveState();
  }

  private resetZoom(): void {
    this.scale = 1;
    this.panX = 0;
    this.panY = 0;
    this.applyTransform();
  }

  private clampPan(): void {
    const box = this.mode === "side" && this.sides[0] ? this.sides[0].wrap : this.canvas;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    if (this.scale <= 1) {
      // Smaller than the frame: keep the picture centered.
      this.panX = (width * (1 - this.scale)) / 2;
      this.panY = (height * (1 - this.scale)) / 2;
      return;
    }
    const minX = width - width * this.scale;
    const minY = height - height * this.scale;
    this.panX = Math.min(0, Math.max(minX, this.panX));
    this.panY = Math.min(0, Math.max(minY, this.panY));
  }

  private applyTransform(): void {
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

  private bindPointer(): void {
    this.stage.addEventListener(
      "wheel",
      (event) => {
        // A plain wheel scrolls the note. Ctrl + wheel zooms.
        // Trackpad pinch arrives as a wheel event with ctrlKey set.
        if (!event.ctrlKey) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = this.canvas.getBoundingClientRect();
        const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
        const factor = Math.exp(-delta * 0.0015);
        // Zoom relative to the canvas of the side under the pointer.
        const target =
          !!event.target && isHtmlElement(event.target as Node)
            ? (event.target as HTMLElement).closest<HTMLElement>(".rc-side")
            : null;
        const base = this.mode === "side" && target ? target.getBoundingClientRect() : rect;
        this.zoomBy(factor, event.clientX - base.left, event.clientY - base.top);
      },
      { passive: false },
    );

    let drag: null | { kind: "pan" | "wipe"; x: number; y: number; panX: number; panY: number; moved: boolean } = null;

    this.stage.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      this.containerEl.focus({ preventScroll: true });
      const targetNode = event.target as Node | null;
      const onDivider = !!targetNode && isElementNode(targetNode) && targetNode.closest(".rc-divider") !== null;
      let kind: "pan" | "wipe" = "pan";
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

    const end = (event: PointerEvent) => {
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

  private bindKeys(): void {
    this.containerEl.addEventListener("keydown", (event) => {
      const keyTarget = event.target as Node | null;
      if (keyTarget && isInputElement(keyTarget) && keyTarget.type === "range" && !event.shiftKey) {
        // The slider handles its own arrow keys.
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
}
