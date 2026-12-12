"use client";
// The bill sample with its saved program, live and usable right on the home page, so anyone (on a
// phone or a desktop) can feel what a scan gives you before they open the camera.
// On phones only the useful band of the bill is shown, to keep the "Point at paper" button high.
import { useEffect, useState } from "react";

import { frameFromUrl, type Frame } from "../image";
import { SAMPLES } from "../samples";
import { Stage } from "./Stage";

const DEMO = SAMPLES.find((s) => s.id === "restaurant-bill") ?? SAMPLES[0];

/** Phone crop of the bill, as fractions of its height: from just above the people slider down to below the tip chips (on phones the pins grow, so the chips end near 0.82). */
const BAND = { top: 0.25, height: 0.58 };
/** Width / height of the bill photo (the sample is 1000 × 1300), so the box is the right size before it loads. */
const GUESS_AR = 1000 / 1300;

export function HeroDemo() {
  const [demo, setDemo] = useState<{ frame: Frame; program: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([frameFromUrl(DEMO.image), fetch(DEMO.program).then((r) => (r.ok ? r.text() : Promise.reject(new Error("missing"))))])
      .then(([frame, program]) => alive && setDemo({ frame, program }))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  if (failed) return null;
  const ar = demo ? (demo.frame.rect.w * demo.frame.aspect) / demo.frame.rect.h : GUESS_AR;
  return (
    <aside
      className={`pt-demo${demo ? "" : " is-loading"}`}
      aria-label="Try a scanned bill here"
      style={{ "--ar": ar, "--top": BAND.top, "--band": BAND.height } as React.CSSProperties}
    >
      <p className="pt-demo-tag">
        <b>Live</b>
        <span className="long"> A scanned bill, written in OpenUI Lang. Slide the people, tap what you ate.</span>
        <span className="short"> written in OpenUI Lang · try it</span>
      </p>
      <div className="pt-demo-stage">
        <div className="pt-demo-crop">
          {demo && (
            <Stage frame={demo.frame} program={demo.program} streaming={false} scanning={false} runKey="home-demo" alt={`Photo of ${DEMO.title}`} />
          )}
        </div>
      </div>
    </aside>
  );
}
