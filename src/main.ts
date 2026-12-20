/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */

import {
  FileSystemAdapter,
  MarkdownView,
  Notice,
  Plugin,
  TFile,
  normalizePath,
  type MarkdownPostProcessorContext,
} from "obsidian";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { CompareView, type MediaSource, type ViewState } from "./view";
import { imageMemoLine, mediaKind, memoInsertLine, memoLine, parseSpec, MEMO_LINE } from "./parse";
import { t } from "./i18n";
import { classifyPath } from "./paths";
import { memoEditorExtension } from "./memo-editor";

const MIME: Record<string, string> = {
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
  mov: "video/quicktime",
};

interface RegisteredView {
  view: CompareView;
  sourcePath: string;
  el: HTMLElement;
}

export default class MediaComparePlugin extends Plugin {
  private views = new Set<RegisteredView>();
  private states = new Map<string, ViewState>();

  async onload(): Promise<void> {
    this.registerMarkdownCodeBlockProcessor("media-compare", (source, el, ctx) => {
      this.renderBlock(source, el, ctx);
    });
    // Blocks written under the earlier name keep working.
    this.registerMarkdownCodeBlockProcessor("render-compare", (source, el, ctx) => {
      this.renderBlock(source, el, ctx);
    });

    this.registerMarkdownPostProcessor((el, ctx) => {
      this.decorateMemos(el, ctx);
    });

    this.registerEditorExtension(memoEditorExtension());

    const onClick = (event: MouseEvent) => {
      const target = event.target;
      const node = target as Node | null;
      if (!node || node.nodeType !== 1) return;
      const hit = (node as Element).closest<HTMLElement>(".rc-memo-frame");
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      const frame = Number(hit.dataset.frame);
      this.jumpToFrame(hit, frame);
    };
    const docs = new Set<Document>([activeDocument]);
    this.app.workspace.iterateAllLeaves((leaf) => docs.add(leaf.view.containerEl.ownerDocument));
    for (const doc of docs) this.registerDomEvent(doc, "click", onClick);
    // Popout windows have their own document, so memo clicks there need their own listener.
    this.registerEvent(
      this.app.workspace.on("window-open", (_workspaceWindow, win) => {
        this.registerDomEvent(win.document, "click", onClick);
      }),
    );
  }

  onunload(): void {
    this.views.clear();
  }

  private vaultBase(): string | null {
    const adapter = this.app.vault.adapter;
    return adapter instanceof FileSystemAdapter ? adapter.getBasePath() : null;
  }

  private resolveSource(raw: string, sourcePath: string): MediaSource {
    const kind = mediaKind(raw);
    const noteFile = this.app.vault.getAbstractFileByPath(sourcePath);
    const noteDir = noteFile instanceof TFile && noteFile.parent ? noteFile.parent.path : "";
    const resolved = classifyPath(raw, noteDir === "/" ? "" : noteDir, (p) => {
      const file = this.app.vault.getAbstractFileByPath(normalizePath(p));
      return file instanceof TFile;
    });

    if (resolved.kind === "url") return { url: resolved.path, kind, display: raw };

    if (resolved.kind === "vault") {
      const file = this.app.vault.getAbstractFileByPath(normalizePath(resolved.path));
      if (file instanceof TFile) {
        const vaultFile = file;
        const ext = vaultFile.extension.toLowerCase();
        return {
          url: this.app.vault.getResourcePath(vaultFile),
          kind,
          display: raw,
          fallback: async () => {
            const data = await this.app.vault.readBinary(vaultFile);
            return URL.createObjectURL(new Blob([data], { type: MIME[ext] ?? "application/octet-stream" }));
          },
        };
      }
      // Not in the vault: try it as a path relative to the vault folder on disk.
      const base = this.vaultBase();
      if (base) {
        const abs = `${base}/${resolved.path}`;
        if (existsSync(abs)) return this.externalSource(abs, kind, raw);
      }
      return {
        url: "",
        kind,
        display: raw,
        fallback: async () => null,
      };
    }

    let abs = resolved.path;
    if (!existsSync(abs) && this.vaultBase() && !/^[a-zA-Z]:|^\\\\|^\/\//.test(abs)) {
      abs = `${this.vaultBase()}/${abs}`;
    }
    return this.externalSource(abs, kind, raw);
  }

  private externalSource(abs: string, kind: MediaSource["kind"], display: string): MediaSource {
    const ext = abs.slice(abs.lastIndexOf(".") + 1).toLowerCase();
    // Read the file from disk and hand it over as a blob URL. This avoids
    // Obsidian's internal file URL scheme and lets frames be exported to a canvas.
    let loading: Promise<string | null> | null = null;
    return {
      url: "",
      kind,
      display,
      fallback: () => {
        loading ??= (async () => {
          if (!existsSync(abs) || !statSync(abs).isFile()) return null;
          const data = await readFile(abs);
          const blob = new Blob([new Uint8Array(data)], { type: MIME[ext] ?? "application/octet-stream" });
          return URL.createObjectURL(blob);
        })().catch(() => null);
        return loading;
      },
    };
  }

  private renderBlock(source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
    const spec = parseSpec(source);
    if (spec.errors.length) {
      const box = el.createDiv({ cls: "media-compare render-compare rc-error" });
      for (const error of spec.errors) box.createDiv({ text: error });
      if (!spec.a || !spec.b) return;
    }

    const info = ctx.getSectionInfo(el);
    const sourcePath = ctx.sourcePath;
    const stateKey = `${sourcePath}\n${info ? info.lineStart : ""}\n${source.trim()}`;
    const view = new CompareView(el, {
      spec,
      a: this.resolveSource(spec.a, sourcePath),
      b: this.resolveSource(spec.b, sourcePath),
      saved: this.states.get(stateKey),
      onState: (state) => this.states.set(stateKey, state),
      onMemo: (frame, label) => {
        const current = ctx.getSectionInfo(el) ?? info;
        void this.insertMemo(sourcePath, current ? current.lineEnd : null, source, frame, label);
      },
    });
    ctx.addChild(view);

    const entry: RegisteredView = { view, sourcePath, el };
    this.views.add(entry);
    view.register(() => this.views.delete(entry));
  }

  private async insertMemo(
    sourcePath: string,
    blockEnd: number | null,
    blockSource: string,
    frame: number | null,
    label: string,
  ): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(sourcePath);
    if (!(file instanceof TFile)) {
      new Notice(t("noticeNoNote"));
      return;
    }
    const text = frame === null ? imageMemoLine(label) : memoLine(frame, label);
    let insertAt = -1;

    const markdownView = this.app.workspace
      .getLeavesOfType("markdown")
      .map((leaf) => leaf.view)
      .find((v): v is MarkdownView => v instanceof MarkdownView && v.file?.path === sourcePath);

    await this.app.vault.process(file, (data) => {
      const eol = data.includes("\r\n") ? "\r\n" : "\n";
      const lines = data.split(/\r?\n/);
      let end = blockEnd;
      if (end === null || !/^\s*(`{3,}|~{3,})\s*$/.test(lines[end] ?? "")) {
        end = findBlockEnd(lines, blockSource);
      }
      if (end === null) return data;
      insertAt = memoInsertLine(lines, end);
      lines.splice(insertAt, 0, text);
      return lines.join(eol);
    });

    if (insertAt < 0) {
      new Notice(t("noticeNoBlockEnd"));
      return;
    }

    if (markdownView) {
      const state = markdownView.leaf.getViewState();
      if (state.state && (state.state as { mode?: string }).mode === "preview") {
        (state.state as { mode?: string }).mode = "source";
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

  private decorateMemos(el: HTMLElement, _ctx: MarkdownPostProcessorContext): void {
    const items = el.matches("li") ? [el] : Array.from(el.querySelectorAll("li"));
    for (const item of items) {
      if (item.querySelector(".rc-memo-frame")) continue;
      const walker = item.ownerDocument.createTreeWalker(item, NodeFilter.SHOW_TEXT);
      const first = walker.nextNode();
      if (!first || !first.textContent) continue;
      const lineText = `- ${item.textContent ?? ""}`;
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

  private jumpToFrame(target: HTMLElement, frame: number): void {
    if (!Number.isFinite(frame)) return;
    const candidates = Array.from(this.views).filter(
      (entry) => entry.el.isConnected && entry.el.getBoundingClientRect().width > 0,
    );
    let best: RegisteredView | null = null;
    for (const entry of candidates) {
      const position = entry.el.compareDocumentPosition(target);
      if (position & Node.DOCUMENT_POSITION_FOLLOWING) {
        if (!best || best.el.compareDocumentPosition(entry.el) & Node.DOCUMENT_POSITION_FOLLOWING) best = entry;
      }
    }
    if (!best) {
      // Live Preview can render the memo outside the block's container tree order; use the same note.
      const sameDoc = candidates.filter((entry) => entry.el.ownerDocument === target.ownerDocument);
      best = sameDoc.length === 1 ? sameDoc[0] : null;
    }
    if (!best) {
      new Notice(t("noticeNoBlockAbove"));
      return;
    }
    if (!best.view.hasVideo) {
      new Notice(t("noticeImageOnly"));
      return;
    }
    best.view.pause();
    best.view.seekFrame(frame);
    best.el.scrollIntoView({ block: "nearest" });
  }
}

function findBlockEnd(lines: string[], blockSource: string): number | null {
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
