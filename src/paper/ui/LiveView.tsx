"use client";
// A paper scanned from the running camera: the video keeps going and the controls stay on the paper
// as the phone moves (see track.ts). The overlay is portalled into the camera viewport; the sheet
// renders where this component is. "Freeze" switches to the still view of the same paper.
import { ArrowLeftIcon, SnowflakeIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createPortal } from "react-dom";

import type { Frame } from "../image";
import type { PaperTracker } from "../track";
import { usePaper } from "../usePaper";
import { LiveStage } from "./LiveStage";
import { Sheet, Stamp } from "./Sheet";

export type LiveSession = { id: string; frame: Frame; tracker: PaperTracker; video: HTMLVideoElement };

export function LiveView({ session, viewport, onClose }: { session: LiveSession; viewport: HTMLElement; onClose: () => void }) {
  const router = useRouter();
  const { id, frame, tracker, video } = session;
  const view = usePaper(id);
  const { scan, scanning, run, onState } = view;
  const [lost, setLost] = useState(false);

  return (
    <>
      {createPortal(
        <>
          <LiveStage
            video={video}
            viewport={viewport}
            frame={frame}
            tracker={tracker}
            program={scan.program}
            streaming={scanning}
            runKey={`${id}-${run.key}`}
            initialState={run.initial}
            onState={onState}
            onTrack={setLost}
          />
          {scanning && <div className="pt-sweep" aria-hidden />}
          <div className="pt-bar">
            <button className="pt-sq" aria-label="Scan something else" onClick={onClose}>
              <ArrowLeftIcon weight="bold" />
            </button>
            <Stamp view={view} />
            <button className="pt-pill" onClick={() => router.push(`/p/${id}`)} aria-label="Freeze: keep the photo and stop the camera">
              <SnowflakeIcon weight="bold" /> Freeze
            </button>
          </div>
          {lost && <p className="pt-hint">Lost the paper. Point back at it, or freeze</p>}
        </>,
        viewport,
      )}
      {view.paper && <Sheet view={view} className="pt-live-sheet" />}
    </>
  );
}
