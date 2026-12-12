"use client";
// Live camera. The shutter (or holding still, or speaking) freezes the current frame and opens it as a
// new paper, which scans itself.
import {
  ArrowLeftIcon,
  ImagesIcon,
  MicrophoneIcon,
  PaperPlaneRightIcon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { frameFromBlob, frameFromVideo, type Frame } from "../image";
import {
  AUTO_COOLDOWN_MS,
  DETAIL_ABOVE,
  HOLD_MS,
  PAGE_ABOVE,
  SMOOTH,
  STILL_BELOW,
  SteadyMeter,
} from "../steady";
import { createPaper } from "../store";
import { PaperTracker } from "../track";
import { useSpeech } from "../useSpeech";
import "./camera.css";
import { LiveView, type LiveSession } from "./LiveView";

type CamState = "starting" | "live" | "denied" | "insecure";

export function Camera() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<CamState>("starting");
  const [flash, setFlash] = useState(0);
  const [busy, setBusy] = useState(false);
  // A short message when a scan or a picked photo fails (storage blocked, bad file).
  const [note, setNote] = useState("");
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  // After a camera scan the video keeps running and the paper's controls follow it (LiveView).
  const [live, setLive] = useState<LiveSession | null>(null);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  // Say what you want while pointing; when you stop talking, the frame is scanned with your words.
  const speech = useSpeech((said) => void shoot(said));
  const listening = speech.state === "listening";
  // Without a working recognizer (no support, mic blocked, no speech service) the request is typed instead.
  const typeOnly = speech.state === "unsupported" || speech.state === "blocked";
  const showTyping = typing || speech.state === "blocked";

  // Auto-scan: hold the phone still on a page of text for HOLD_MS and it scans by itself.
  // Paused while you talk or type, so a spoken request always goes with the scan.
  const [auto, setAuto] = useState(true);
  const [steady, setSteady] = useState(0);
  const main = useRef<HTMLElement>(null);
  const needMove = useRef(false);
  const lastAuto = useRef(0); // when auto scan last fired; it waits AUTO_COOLDOWN_MS between scans
  const shootRef = useRef<(command?: string) => Promise<void>>(async () => {});
  // No live camera at all (blocked, none, or not https): only picking a photo works.
  const dead = cam === "denied" || cam === "insecure";
  const paused = busy || listening || showTyping || live !== null;
  useEffect(() => {
    if (cam !== "live" || !auto || paused) return;
    const meter = new SteadyMeter();
    let stillFor = 0;
    let motion = 255;
    const TICK = 150;
    const id = setInterval(() => {
      const v = video.current;
      const look = v && meter.look(v);
      if (!look || look.motion === 255) return; // first sample has nothing to compare with
      motion =
        motion === 255 ? look.motion : motion + SMOOTH * (look.motion - motion);
      main.current?.setAttribute(
        "data-look",
        `${motion.toFixed(1)} ${look.detail.toFixed(1)}`,
      );
      // After leaving a live paper, wait until the camera has moved, or it would scan the same page again.
      if (needMove.current && motion > STILL_BELOW * 2) needMove.current = false;
      const cooling = Date.now() - lastAuto.current < AUTO_COOLDOWN_MS;
      stillFor =
        !needMove.current &&
        !cooling &&
        motion < STILL_BELOW &&
        look.detail > DETAIL_ABOVE &&
        look.page > PAGE_ABOVE
          ? stillFor + TICK
          : 0;
      setSteady(Math.min(1, stillFor / HOLD_MS));
      if (stillFor >= HOLD_MS) {
        clearInterval(id);
        lastAuto.current = Date.now();
        void shootRef.current();
      }
    }, TICK);
    return () => {
      clearInterval(id);
      setSteady(0);
    };
  }, [cam, auto, paused]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let alive = true;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCam(window.isSecureContext ? "denied" : "insecure");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            // The capture is 1000 px, so 720p is plenty and cheaper to draw every frame.
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (!alive || !video.current)
          return stream.getTracks().forEach((t) => t.stop());
        video.current.srcObject = stream;
        await video.current.play();
        setCam("live");
      } catch {
        if (alive) setCam("denied");
      }
    })();
    return () => {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function open(frame: Frame, source: string, command?: string) {
    const id = await createPaper(frame, source, command ? { command } : {});
    router.replace(`/p/${id}`);
  }

  async function shoot(command?: string) {
    const v = video.current;
    if (!v || cam !== "live" || busy) return;
    setBusy(true);
    setNote("");
    setFlash((f) => f + 1);
    // Freeze for a moment so the photo and the tracker's reference are the same picture.
    v.pause();
    let handedOver = false; // the live view or the still view now owns the video
    let leaving = false; // heading to the still view: keep the button busy until the page changes
    try {
      const frame = frameFromVideo(v);
      const tracker = new PaperTracker();
      let points = 0;
      try {
        points = tracker.start(v);
      } catch {
        points = 0; // the tracker failed: fall back to the still view
      }
      const c = command?.trim() || undefined;
      const id = await createPaper(frame, "camera", c ? { command: c } : {});
      // Too few corners to follow (blank page, dark room): use the still view instead.
      if (points < 20) {
        handedOver = leaving = true;
        router.replace(`/p/${id}`);
        return;
      }
      await v.play().catch(() => {});
      setTyped("");
      setTyping(false);
      setLive({ id, frame, tracker, video: v });
      handedOver = true;
    } catch {
      setNote(
        "Couldn't save this scan. The browser may be blocking storage (private mode?). Try again, or pick a photo.",
      );
    } finally {
      if (!handedOver) void v.play().catch(() => {});
      if (!leaving) setBusy(false);
    }
  }

  function closeLive() {
    needMove.current = true;
    setLive(null);
  }

  useEffect(() => {
    shootRef.current = shoot;
  });

  function mic() {
    if (typeOnly) return setTyping(!typing);
    if (listening) speech.stop();
    else speech.start();
  }

  async function pick(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = ""; // so the same photo can be picked again after a failure
    if (!file) return;
    setBusy(true);
    setNote("");
    try {
      await open(await frameFromBlob(file), "upload");
    } catch {
      setNote(
        "Couldn't open that photo. The browser may be blocking storage (private mode?). Try another photo.",
      );
      setBusy(false);
    }
  }

  return (
    <main className={`pt-app pt-cam${live ? " is-live" : ""}`} ref={main}>
      <div
        className="pt-viewport"
        ref={setViewport}
        data-pt-stage={live ? "live" : undefined}
      >
        <video ref={video} playsInline muted aria-label="Camera view" />
        {cam === "live" && !live && (
          <>
            <div className="pt-corners" aria-hidden>
              <i />
              <i />
              <i />
              <i />
            </div>
            {!listening && !showTyping && (
              <p className="pt-hint" aria-live="polite">
                {steady > 0
                  ? "Hold still…"
                  : auto
                    ? "Point at a paper and hold still, or tap the mic and ask"
                    : "Fill the frame with the paper"}
              </p>
            )}
          </>
        )}
        {dead && (
          <div className="pt-camfail" role="alert">
            <b>No live camera here</b>
            <p>
              {cam === "insecure"
                ? "Browsers only allow the live camera on a secure (https) page. Pick a photo instead, or open the https address."
                : "Camera access was blocked or there's no camera. Allow it in the browser settings, or pick a photo instead."}
            </p>
            <label className="pt-btn is-ink pt-pickbig">
              <ImagesIcon weight="bold" />
              {busy ? "Opening the photo…" : "Pick a photo"}
              <input
                type="file"
                accept="image/*"
                disabled={busy}
                onChange={(e) => void pick(e.currentTarget)}
              />
            </label>
            <Link href="/#samples" className="pt-camlink">
              Or try a sample paper
            </Link>
          </div>
        )}
        {note && !live && (
          <p className="pt-note" role="alert">
            {note}
          </p>
        )}
        {flash > 0 && <div key={flash} className="pt-flash" aria-hidden />}
        {!live && (
          <div className="pt-bar">
            <Link href="/" className="pt-sq" aria-label="Back to home">
              <ArrowLeftIcon weight="bold" />
            </Link>
            {!dead && (
              <button
                className={`pt-pill${auto ? " is-on" : ""}`}
                role="switch"
                aria-checked={auto}
                onClick={() => setAuto(!auto)}
              >
                Auto scan <b>{auto ? "on" : "off"}</b>
              </button>
            )}
          </div>
        )}
      </div>
      {live && viewport && (
        <LiveView
          key={live.id}
          session={live}
          viewport={viewport}
          onClose={closeLive}
        />
      )}
      {!live && !dead && (
        <div className="pt-cambar">
          {(listening || speech.text) && !busy && (
            <p className="pt-bubble" aria-live="polite">
              {speech.text || "Listening… say what you want from this paper"}
            </p>
          )}
          {showTyping && !busy && (
            <form
              className="pt-ask pt-ask-cam"
              onSubmit={(e) => {
                e.preventDefault();
                void shoot(typed);
              }}
            >
              <input
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="split this 3 ways, I had the paneer"
                aria-label="What do you want from this paper?"
              />
              <button
                className="pt-sq"
                aria-label="Scan with this request"
                disabled={cam !== "live"}
              >
                <PaperPlaneRightIcon weight="bold" />
              </button>
            </form>
          )}
          <label className="pt-sq" aria-label="Pick a photo instead">
            <ImagesIcon weight="bold" />
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void pick(e.currentTarget)}
            />
          </label>
          <button
            className="pt-shutter"
            style={{ "--p": steady } as React.CSSProperties}
            aria-label={
              listening ? "Scan now with what you said" : "Scan this paper"
            }
            onClick={() =>
              listening ? speech.stop() : shoot(showTyping ? typed : undefined)
            }
            disabled={cam !== "live" || busy}
          />
          <button
            className={`pt-sq pt-mic${listening ? " is-on" : ""}`}
            aria-label={
              typeOnly
                ? "Type what you want"
                : listening
                  ? "Stop listening"
                  : "Say what you want"
            }
            aria-pressed={listening || showTyping}
            onClick={mic}
            disabled={cam !== "live" || busy}
          >
            <MicrophoneIcon weight="bold" />
          </button>
        </div>
      )}
    </main>
  );
}
