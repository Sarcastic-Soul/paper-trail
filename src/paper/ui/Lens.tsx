"use client";
// One paper, still: the captured photo with its live overlay, plus the sheet.
// A paper without a program is scanned on open; a saved one is replayed with its saved state.
import { ArrowLeftIcon, EyeIcon, EyeSlashIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";

import { usePaper } from "../usePaper";
import { Sheet, Stamp } from "./Sheet";
import { Stage } from "./Stage";

export function Lens({ id }: { id: string }) {
  const view = usePaper(id);
  const { paper, scan, scanning, run, onState } = view;
  const [overlay, setOverlay] = useState(true);

  if (paper === undefined) return <main className="pt-app pt-lens" aria-busy />;
  if (paper === null)
    return (
      <main className="pt-app pt-home">
        <div className="pt-top">
          <Link href="/" className="pt-logo">
            <i />
            Paper Trail
          </Link>
        </div>
        <p className="pt-empty" style={{ marginTop: 32 }}>
          This paper isn&apos;t on this phone any more. <Link href="/">Back to home</Link>
        </p>
      </main>
    );

  return (
    <main className="pt-app pt-lens">
      <div className="pt-stage-wrap">
        <Stage
          frame={paper.frame}
          program={scan.program}
          streaming={scanning}
          scanning={scanning}
          runKey={`${paper.id}-${run.key}`}
          initialState={run.initial}
          onState={onState}
          overlay={overlay}
          alt={`Photo of ${paper.title}`}
        >
          <div className="pt-bar">
            <Link href="/" className="pt-sq" aria-label="Back to home">
              <ArrowLeftIcon weight="bold" />
            </Link>
            <Stamp view={view} />
            <button
              className="pt-pill"
              title={overlay ? "Show the plain paper, without controls" : "Show the controls again"}
              onClick={() => setOverlay(!overlay)}
            >
              {overlay ? <EyeSlashIcon weight="bold" /> : <EyeIcon weight="bold" />}
              {overlay ? "Original" : "Controls"}
            </button>
          </div>
        </Stage>
      </div>
      <Sheet view={view} />
    </main>
  );
}
