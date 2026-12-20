import { strict as assert } from "assert";
import { frameFromTime, frameCount, lastFrame, needsResync, timeForFrame, clampFrame } from "../src/frames";
import { blockAbove, memoInsertLine, memoLine, parseSpec, mediaKind, MEMO_LINE } from "../src/parse";
import { classifyPath } from "../src/paths";
import { lang } from "../src/i18n";

const globals = globalThis as { window?: { moment?: { locale: () => string } } };
function setLanguage(locale: string): void {
  globals.window = { moment: { locale: () => locale } };
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

test("parse design example", () => {
  const spec = parseSpec(`a: D:/renders/shot_v01.mp4
b: D:/renders/shot_v02.mp4
label: v01 / v02
mode: wipe        # side（並べる）・wipe（境目）・blink（切り替え）
fps: 24
start: 1          # 1 コマ目の番号（Houdini に合わせて 1）`);
  assert.deepEqual(spec.errors, []);
  assert.equal(spec.mode, "wipe");
  assert.equal(spec.fps, 24);
  assert.equal(spec.start, 1);
  assert.equal(spec.labelA, "v01");
  assert.equal(spec.labelB, "v02");
  assert.ok(spec.a.endsWith("shot_v01.mp4"));
});

test("frame cache is on by default and can be turned off", () => {
  assert.equal(parseSpec("a: a.mp4\nb: b.mp4").cache, true);
  assert.equal(parseSpec("a: a.mp4\nb: b.mp4\ncache: on").cache, true);
  assert.equal(parseSpec("a: a.mp4\nb: b.mp4\ncache: off").cache, false);
  assert.equal(parseSpec("a: a.mp4\nb: b.mp4\ncache: OFF").cache, false);
  assert.ok(parseSpec("a: a.mp4\nb: b.mp4\ncache: maybe").errors.some((e) => e.startsWith("cache:")));
});

test("quoted paths lose their quotes", () => {
  const spec = parseSpec(String.raw`a: "D:/My Folder/a.mp4"` + "\n" + String.raw`b: 'D:\renders\b.mp4'`);
  assert.equal(spec.a, "D:/My Folder/a.mp4");
  assert.equal(spec.b, "D:\\renders\\b.mp4");
});

test("parse defaults and missing paths", () => {
  const spec = parseSpec("a: x.png");
  assert.equal(spec.mode, "side");
  assert.equal(spec.start, 1);
  assert.ok(spec.errors.some((e) => e.startsWith("b:")));
  assert.equal(spec.labelA, "x");
});

test("invalid mode and fps reported", () => {
  const spec = parseSpec("a: a.png\nb: b.png\nmode: split\nfps: abc");
  assert.equal(spec.errors.length, 2);
});

test("media kinds", () => {
  assert.equal(mediaKind("a/b.PNG"), "image");
  assert.equal(mediaKind("file:///E:/x/y.mp4"), "video");
  assert.equal(mediaKind("x.webm"), "video");
  assert.equal(mediaKind("x.exr"), "unsupported");
});

test("frame numbers start at 1 and round-trip", () => {
  assert.equal(frameFromTime(0, 24, 1), 1);
  assert.equal(frameFromTime(1 / 24 - 0.0001, 24, 1), 1);
  assert.equal(frameFromTime(1 / 24, 24, 1), 2);
  assert.equal(frameFromTime(234 / 24, 24, 1), 235);
  for (let f = 1; f <= 387; f++) {
    assert.equal(frameFromTime(timeForFrame(f, 24, 1), 24, 1), f);
  }
  assert.equal(frameFromTime(0, 24, 0), 0);
});

test("frame count for 16.125 s at 24 fps is 387", () => {
  assert.equal(frameCount(16.125, 24), 387);
  assert.equal(lastFrame(16.125, 24, 1), 387);
  assert.equal(clampFrame(999, 1, 387), 387);
  assert.equal(clampFrame(-5, 1, 387), 1);
});

test("resync threshold is half a frame", () => {
  assert.equal(needsResync(1, 1 + 0.4 / 24, 24), false);
  assert.equal(needsResync(1, 1 + 0.6 / 24, 24), true);
});

test("memo line format", () => {
  setLanguage("ja");
  assert.equal(memoLine(235, "v02"), "- F235（v02）：");
  assert.ok(MEMO_LINE.test("- F235（v02）：口が赤い"));
  assert.ok(MEMO_LINE.test("- F12："));
  assert.equal(MEMO_LINE.test("- ふつうのメモ"), false);
});

test("interface language follows Obsidian", () => {
  setLanguage("ja");
  assert.equal(lang(), "ja");
  assert.equal(memoLine(235, "v02"), "- F235（v02）：");
  assert.ok(parseSpec("a: x.png").errors.some((e) => e.includes("ファイルのパス")));

  setLanguage("en");
  assert.equal(lang(), "en");
  assert.equal(memoLine(235, "v02"), "- F235 (v02):");
  assert.equal(memoLine(12, ""), "- F12:");
  assert.ok(MEMO_LINE.test("- F235 (v02): mouth is red"));
  assert.ok(MEMO_LINE.test("- F12:"));
  assert.ok(parseSpec("a: x.png").errors.some((e) => e.includes("Enter the path")));
  assert.ok(parseSpec("a: a.png\nb: b.png\ncache: maybe").errors.some((e) => e.includes("Use on or off")));

  setLanguage("fr");
  assert.equal(lang(), "en");
});

test("memo goes after the block and existing memos", () => {
  const lines = ["```render-compare", "a: a.mp4", "b: b.mp4", "```", "- F3（b）：x", "- F9（b）：", "", "本文"];
  assert.equal(memoInsertLine(lines, 3), 6);
  assert.deepEqual(blockAbove(lines, 5), { start: 0, end: 3 });
});

test("memo finds blocks written as media-compare", () => {
  const lines = ["```media-compare", "a: a.mp4", "b: b.mp4", "```", "- F3（b）：x", "", "本文"];
  assert.equal(memoInsertLine(lines, 3), 5);
  assert.deepEqual(blockAbove(lines, 4), { start: 0, end: 3 });
  const upper = ["```Media-Compare", "a: a.mp4", "b: b.mp4", "```", "- F3："];
  assert.deepEqual(blockAbove(upper, 4), { start: 0, end: 3 });
});

test("other code blocks do not count as compare blocks", () => {
  const lines = ["```js", "x", "```", "- F3："];
  assert.equal(blockAbove(lines, 3), null);
});

test("paths: external, file url, vault", () => {
  const exists = (p: string) => p === "images/a.png" || p === "notes/b.png";
  assert.deepEqual(classifyPath("D:/renders/x.mp4", "", exists), { kind: "external", path: "D:/renders/x.mp4" });
  assert.deepEqual(classifyPath("D:\\renders\\x.mp4", "", exists), { kind: "external", path: "D:\\renders\\x.mp4" });
  assert.deepEqual(classifyPath("file:///D:/My%20Folder/x.png", "", exists), {
    kind: "external",
    path: "D:/My Folder/x.png",
  });
  assert.deepEqual(classifyPath("images/a.png", "notes", exists), { kind: "vault", path: "images/a.png" });
  assert.deepEqual(classifyPath("b.png", "notes", exists), { kind: "vault", path: "notes/b.png" });
});

console.log(`\n${passed} tests passed`);
