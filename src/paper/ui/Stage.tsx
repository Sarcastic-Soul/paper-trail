"use client";
// The photo with the live overlay on top. The frame may be a padded square (see image.ts):
// the visible area is the photo, and the square around it is shifted so its padding is clipped.
// Pins are positioned in the square's own units, so the model's boxes need no conversion.
import { Renderer } from "@openuidev/react-lang";
import type { ReactNode } from "react";

import type { Frame } from "../image";
import { library } from "../library";

type Props = {
  frame: Frame;
  program: string;
  streaming: boolean;
  scanning: boolean;
  /** Change it to remount the Renderer (new scan, reset). */
  runKey: string;
  initialState?: Record<string, unknown>;
  onState?: (state: Record<string, unknown>) => void;
  overlay?: boolean;
  children?: ReactNode;
  alt: string;
};

export function Stage({ frame, program, streaming, scanning, runKey, initialState, onState, overlay = true, children, alt }: Props) {
  const r = frame.rect;
  return (
    <div className={`pt-stage${overlay ? "" : " is-off"}`} data-paper-stage style={{ aspectRatio: `${r.w * frame.aspect} / ${r.h}`, ["--sar" as string]: (r.w * frame.aspect) / r.h }}>
      <div
        className="pt-frame"
        style={{
          width: `${(1000 / r.w) * 100}%`,
          height: `${(1000 / r.h) * 100}%`,
          left: `${(-r.x / r.w) * 100}%`,
          top: `${(-r.y / r.h) * 100}%`,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL from the camera, not a static asset */}
        <img src={frame.url} alt={alt} draggable={false} />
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
      {scanning && <div className="pt-sweep" aria-hidden />}
      {children}
    </div>
  );
}
