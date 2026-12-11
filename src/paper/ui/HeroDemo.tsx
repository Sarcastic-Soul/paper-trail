"use client";
// Desktop only: the bill sample with its saved program, live and usable right on the home page,
// so someone without a phone at hand can still feel what a scan gives you.
import { useEffect, useState } from "react";

import { frameFromUrl, type Frame } from "../image";
import { SAMPLES } from "../samples";
import { Stage } from "./Stage";

const DEMO = SAMPLES.find((s) => s.id === "restaurant-bill") ?? SAMPLES[0];

export function HeroDemo() {
  const [wide, setWide] = useState(false);
  const [demo, setDemo] = useState<{ frame: Frame; program: string } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1100px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    if (!wide || demo) return;
    let alive = true;
    Promise.all([frameFromUrl(DEMO.image), fetch(DEMO.program).then((r) => r.text())])
      .then(([frame, program]) => alive && setDemo({ frame, program }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wide, demo]);

  if (!wide || !demo) return null;
  const r = demo.frame.rect;
  return (
    <aside className="pt-demo" aria-label="Try a scanned bill here" style={{ "--ar": (r.w * demo.frame.aspect) / r.h } as React.CSSProperties}>
      <p className="pt-demo-tag">
        <b>Live</b> a scanned bill. Slide the people, tap what you ate.
      </p>
      <div className="pt-demo-stage">
        <Stage frame={demo.frame} program={demo.program} streaming={false} scanning={false} runKey="home-demo" alt={`Photo of ${DEMO.title}`} />
      </div>
    </aside>
  );
}
