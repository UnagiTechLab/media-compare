/*
 * Media Compare
 * Copyright (c) 2026 Unagi Tech Inc.
 * Released under the MIT License. See LICENSE.
 */

/** Frame number shown for a playback time. Frame `start` covers [0, 1/fps). */
export function frameFromTime(time: number, fps: number, start: number): number {
  if (!Number.isFinite(time) || time < 0) return start;
  return start + Math.floor(time * fps + 1e-4);
}

/** Seek target in the middle of a frame, so rounding cannot land on the frame before. */
export function timeForFrame(frame: number, fps: number, start: number): number {
  return Math.max(0, (frame - start + 0.5) / fps);
}

export function frameCount(duration: number, fps: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.max(1, Math.round(duration * fps));
}

export function lastFrame(duration: number, fps: number, start: number): number {
  const count = frameCount(duration, fps);
  return count > 0 ? start + count - 1 : start;
}

export function clampFrame(frame: number, first: number, last: number): number {
  return Math.min(last, Math.max(first, frame));
}

/** True when b is more than half a frame away from a. */
export function needsResync(timeA: number, timeB: number, fps: number): boolean {
  return Math.abs(timeA - timeB) > 0.5 / fps;
}
