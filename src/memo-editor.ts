/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */

import { RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { MEMO_LINE } from "./parse";
import { t } from "./i18n";

class FrameWidget extends WidgetType {
  constructor(readonly text: string, readonly frame: string) {
    super();
  }

  eq(other: FrameWidget): boolean {
    return other.text === this.text && other.frame === this.frame;
  }

  toDOM(): HTMLElement {
    const span = createSpan();
    span.className = "rc-memo-frame";
    span.dataset.frame = this.frame;
    span.textContent = this.text;
    span.title = t("jumpTitle");
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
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
            Decoration.replace({ widget: new FrameWidget(frameText, match[1]) }),
          );
        }
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

export function memoEditorExtension(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
