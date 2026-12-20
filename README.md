# Media Compare

**Unagi Tech Inc.（株式会社うなぎテック）** · MIT License

English | [日本語](README.ja.md)

[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20us-e11982?logo=ko-fi&logoColor=white)](https://ko-fi.com/unagitech)

Obsidian plugin that compares two images or videos written in a note. You can place them side by side, compare them with a movable divider, or switch between them. Videos play together and can be stepped one frame at a time. Desktop only, because it reads files outside the vault.

The buttons and messages follow Obsidian's language setting. They appear in Japanese when Obsidian is set to Japanese, and in English otherwise.

![Comparing two videos side by side, with a divider, and by switching between them, then stepping through frames and switching between Take A and Take B](images/demo.gif)

## Install

**From Community plugins**

1. **Settings → Community plugins → Browse**
2. Search for **Media Compare** and select **Install**, then **Enable**.

**Manually**

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/UnagiTechLab/media-compare/releases/latest).
2. Put them in `<vault>/.obsidian/plugins/media-compare/`.
3. **Settings → Community plugins**: select the reload button next to **Installed plugins**, then enable **Media Compare**.

## Usage

````markdown
```media-compare
a: D:/renders/shot_v01.mp4
b: D:/renders/shot_v02.mp4
label: v01 / v02
mode: wipe        # side, wipe, blink
fps: 24
start: 1
cache: on       # on, off
```
````

Blocks written with the earlier name, ```` ```render-compare ````, are still displayed.

| Key | Meaning |
|---|---|
| `a`, `b` | Files to compare. A path inside the vault, an absolute path such as `D:/renders/shot_v01.mp4`, or a `file:///` URL. |
| `label` | Names shown on the two files, separated by `/`. |
| `mode` | `side` (side by side), `wipe` (compare with a movable divider), `blink` (switch). Default `side`. |
| `fps` | Frames per second of the video. Default `24`. |
| `start` | Number of the first frame. Default `1`. |
| `cache` | `on` loads every frame of each video in advance and keeps it in memory as a JPEG, so the slider shows each frame at once. `off` skips this and saves memory. When off, the slider seeks the video itself, which can take longer and may skip frames while you drag quickly. Default `on`. |

Paths copied with "Copy as path" in Windows Explorer include surrounding quotes. You can paste them as they are, because the quotes are ignored. Paths may use `/` or `\`, and may contain spaces.

Supported files: PNG, JPG, WebP, GIF, BMP, and AVIF (images), and MP4 (H.264), M4V, WebM, and MOV (videos). EXR is not supported.

## Controls

| Action | Result |
|---|---|
| Side by side / Compare / Switch | Switch the comparison mode. |
| Drag in Compare | Move the divider left and right. |
| Click in Switch, or ⇄ Swap | Switch between a and b. The label "Showing:" shows which one is visible. |
| Mouse wheel | Scroll the note. |
| Ctrl + mouse wheel | Zoom in and out, from 10% to 1200%. Both files use the same zoom and position. |
| − / + | Zoom out / zoom in. |
| Reset to 100% | Return the zoom and position to 100%. |
| Slider | Move to any frame. With `cache: on`, the picture follows each frame while the slider is dragged. |
| Drag while zoomed | Move the view. Double-click resets the zoom. |
| ▶ Play | Play or pause both videos together. Playback stops at the end of the shorter video. |
| ◀ Previous frame / Next frame ▶ | Move one frame. With Shift, move 10 frames. |
| ← → | Move one frame. With Shift, move 10 frames. |
| Space | Play or pause. |
| Note | Add a line such as `- F235 (v02):` below the block, with the cursor at the end of the line. |
| Click `F235` in a note line | Jump to that frame. |

## Screenshots

**Side by side** shows the two images next to each other.

![Two images side by side](images/side-by-side.png)

**Compare** overlays the two images. Drag the divider left and right to move the boundary.

![Two images compared with a divider](images/compare.png)

**Switch** shows one of the two images at a time. The label "Showing:" shows which one is visible.

![Switching between two images](images/switch.png)

For videos, the current frame number appears above the picture. Notes with frame numbers can be added below the block.

![Two videos compared with a divider, with frame-numbered notes](images/video.png)

## Development

```
npm install
npm run build
npm test
```

Copy `main.js`, `manifest.json`, and `styles.css` to `<vault>/.obsidian/plugins/media-compare/`.

## Privacy

This plugin makes no network requests of its own and collects no data. It reads the files named in the block, including files outside the vault. If a block names an `http://` or `https://` address, that file is loaded from that address.

## License

[MIT](LICENSE) — Copyright (c) 2026 Unagi Tech Inc.

Keep the copyright notice when you modify or redistribute.

## Disclaimer

This plugin is provided "as is", as stated in the [license](LICENSE). Keep backups of your vault. Unagi Tech Inc. is not liable for any loss of data or other damage arising from its use.

This is an independently developed plugin. It is not made, endorsed or supported by Obsidian (Dynalist Inc.).

## Support

We'd be happy if Media Compare is useful to you.

If you like it, a coffee on Ko-fi would mean a lot to us. Your support will go toward plugin development.

[![Support on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/unagitech)

## Links

- Lab org: [UnagiTechLab](https://github.com/UnagiTechLab)
- Company: [unagi.tech](https://www.unagi.tech)
- Bug reports and requests: [Issues](https://github.com/UnagiTechLab/media-compare/issues)
