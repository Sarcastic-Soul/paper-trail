"use client";
// The overlay on top of the running camera, glued to the paper by the tracker.
// Every video frame: layer px --F--> captured-video px --T (tracker)--> current-video px --C--> screen px.
// The layer is a square in the frame's 0–1000 units, so the model's boxes need no conversion here either.
// Share/export code: the stage is the camera viewport, marked data-pt-stage="live" by Camera. It holds the <video>
// (object-fit: cover, camera frame) and this layer (data-pt-stage-layer), whose inline `transform` is the
// matrix3d that maps layer px to viewport CSS px (origin 0 0). Layer width/height in CSS px are in its style.
import { Renderer } from "@openuidev/react-lang";
import { useEffect, useRef, useState } from "react";

import type { Frame } from "../image";
import { library } from "../library";
import { IDENTITY, type H, type PaperTracker } from "../track";

type M3 = number[];
const mul = (a: M3, b: M3): M3 => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
  a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
  a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
  a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
  a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
  a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
  a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
/** 3×3 homography (row-major) as a CSS matrix3d (column-major 4×4). */
const css = (m: M3) => `matrix3d(${m[0]},${m[3]},0,${m[6]},${m[1]},${m[4]},0,${m[7]},0,0,1,0,${m[2]},${m[5]},0,${m[8]})`;

type Props = {
  video: HTMLVideoElement;
  viewport: HTMLElement;
  frame: Frame;
  tracker: PaperTracker;
  program: string;
  streaming: boolean;
  runKey: string;
  initialState?: Record<string, unknown>;
  onState?: (state: Record<string, unknown>) => void;
  onTrack?: (lost: boolean) => void;
};

export function LiveStage({ video, viewport, frame, tracker, program, streaming, runKey, initialState, onState, onTrack }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  // Layer size in CSS px = how big the frame's square looks on screen right now, so px-sized
  // parts of the pins (chips, notes) start at their real size.
  const [size, setSize] = useState(0);
  const lostRef = useRef(false);
  const lastH = useRef<H>(IDENTITY);
  const onTrackRef = useRef(onTrack);
  useEffect(() => {
    onTrackRef.current = onTrack;
  });

  useEffect(() => {
    const v = video;
    const vp = viewport;
    if (!v.videoWidth) return;
    const r = frame.rect;
    const s0 = Math.max(vp.clientWidth / v.videoWidth, vp.clientHeight / v.videoHeight);
    const L = 1000 * (v.videoWidth / r.w) * s0;
    let alive = true;
    void Promise.resolve().then(() => alive && setSize(L));

    let handle = 0;
    const hasVfc = "requestVideoFrameCallback" in HTMLVideoElement.prototype;
    const step = () => {
      if (!alive) return;
      const el = layer.current;
      if (el && v.videoWidth) {
        let t: { h: H; points: number; lost: boolean };
        try {
          t = tracker.update(v);
        } catch {
          t = { h: lastH.current, points: 0, lost: true }; // the tracker failed: keep the last place and show "lost"
        }
        const VW = v.videoWidth;
        const VH = v.videoHeight;
        const s = Math.max(vp.clientWidth / VW, vp.clientHeight / VH);
        const C = [s, 0, (vp.clientWidth - VW * s) / 2, 0, s, (vp.clientHeight - VH * s) / 2, 0, 0, 1];
        // layer px -> frame units (1000 / L) -> captured-video px
        const kx = (1000 / L) * (VW / r.w);
        const ky = (1000 / L) * (VH / r.h);
        const F = [kx, 0, (-r.x * VW) / r.w, 0, ky, (-r.y * VH) / r.h, 0, 0, 1];
        el.style.transform = css(mul(C, mul(t.h as H as M3, F)));
        lastH.current = t.h;
        if (t.lost !== lostRef.current) {
          lostRef.current = t.lost;
          el.dataset.lost = String(t.lost);
          onTrackRef.current?.(t.lost);
        }
        el.dataset.points = String(t.points);
      }
      handle = hasVfc
        ? (v as HTMLVideoElement & { requestVideoFrameCallback(cb: () => void): number }).requestVideoFrameCallback(step)
        : requestAnimationFrame(step);
    };
    step();
    return () => {
      alive = false;
      if (hasVfc) (v as HTMLVideoElement & { cancelVideoFrameCallback(h: number): void }).cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
    };
  }, [video, viewport, frame, tracker]);

  return (
    <div
      ref={layer}
      className="pt-live-layer"
      data-pt-stage-layer=""
      style={{ width: size || 1, height: size || 1, visibility: size ? "visible" : "hidden" }}
    >
      {program && (
        <Renderer
          key={runKey}
          response={program}
          library={library}
          isStreaming={streaming}
          initialState={initialState}
          onStateUpdate={onState}
        />
      )}
    </div>
  );
}
