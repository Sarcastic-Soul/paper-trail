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
  // Freezing opens the still view, which would start another paid scan if there is no result yet
  // (still scanning, failed or cancelled). So only when the scan is done and the paper has a program.
  const canFreeze = !scanning && !!view.paper?.program;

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
            {/* Not without a result: leaving now would cancel the scan and the still view would start a second, paid one. */}
            <button
              className="pt-pill"
              onClick={() => router.push(`/p/${id}`)}
              disabled={!canFreeze}
              aria-label={canFreeze ? "Freeze: keep the photo and stop the camera" : "Freeze (available when the scan is done)"}
            >
              <SnowflakeIcon weight="bold" /> Freeze
            </button>
          </div>
          {lost && (
            <p className="pt-hint pt-lost" role="status">
              Lost the paper. Point back at it.
              <button className="pt-pill" onClick={onClose}>
                Scan again
              </button>
              {canFreeze && (
                <button className="pt-pill" onClick={() => router.push(`/p/${id}`)}>
                  Freeze last view
                </button>
              )}
            </p>
          )}
        </>,
        viewport,
      )}
      {view.paper && <Sheet view={view} className="pt-live-sheet" />}
    </>
  );
}
