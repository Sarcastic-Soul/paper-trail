"use client";
// Live camera. The shutter (or holding still, or speaking) freezes the current frame and opens it as a
// new paper, which scans itself.
import {
  ArrowLeftIcon,
  CameraIcon,
  CheckIcon,
  CopyIcon,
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
import { createPaper, papers } from "../store";
import { PaperTracker } from "../track";
import { useSpeech } from "../useSpeech";
import "./camera.css";
import { LiveView, type LiveSession } from "./LiveView";

// "tap": the camera is on but the browser won't start the video until the person taps (iOS Low Power Mode).
type CamState = "starting" | "live" | "denied" | "insecure" | "tap";

// If the camera hasn't answered by now, show the "blocked" screen (a late answer still turns it live).
const CAMERA_WAIT_MS = 8000;
// Browsers inside other apps (X, LinkedIn, Instagram, Facebook, Line) usually block the camera.
const IN_APP = /FBAN|FBAV|Instagram|Twitter|LinkedInApp|Line\//;

const stopStream = (s: MediaStream | null | undefined) => s?.getTracks().forEach((t) => t.stop());

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older or embedded browsers: select a hidden field and use the old copy command.
    const box = document.createElement("textarea");
    box.value = text;
    box.setAttribute("readonly", "");
    box.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(box);
    box.select();
    box.setSelectionRange(0, text.length);
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      box.remove();
    }
  }
}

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
  const inApp = dead && IN_APP.test(navigator.userAgent);
  const [copied, setCopied] = useState<"" | "yes" | "no">("");

  // Camera lifecycle. `attempt` starts the camera again (the stream ended, e.g. after an app switch on iOS).
  const [attempt, setAttempt] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const liveRef = useRef<LiveSession | null>(null);
  const busyRef = useRef(false);
  const stale = useRef(false); // the camera stopped while a scan or a live paper was open: restart after
  const restartRef = useRef(() => {});
  useEffect(() => {
    liveRef.current = live;
    busyRef.current = busy;
    restartRef.current = () => {
      if (live || busy) {
        stale.current = true;
        return;
      }
      stale.current = false;
      setCam("starting");
      setAttempt((a) => a + 1);
    };
  });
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
    const onEnded = () => {
      if (alive) restartRef.current();
    };
    const timer = setTimeout(() => {
      if (alive) setCam("denied");
    }, CAMERA_WAIT_MS);
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        clearTimeout(timer);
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
        if (!alive || !video.current) {
          clearTimeout(timer);
          stopStream(stream);
          return;
        }
        streamRef.current = stream;
        stream.getVideoTracks()[0]?.addEventListener("ended", onEnded);
        video.current.srcObject = stream;
        try {
          await video.current.play();
          clearTimeout(timer);
          if (alive) setCam("live");
        } catch {
          // The stream works but the browser wants a tap before it plays: ask for one.
          clearTimeout(timer);
          if (alive) setCam("tap");
        }
      } catch {
        clearTimeout(timer);
        if (alive) setCam("denied");
      }
    })();
    return () => {
      alive = false;
      clearTimeout(timer);
      stream?.getVideoTracks()[0]?.removeEventListener("ended", onEnded);
      stopStream(stream);
      if (streamRef.current === stream) streamRef.current = null;
    };
  }, [attempt]);

  // Coming back to the page (after switching apps): restart a camera that was cut off, or resume a paused one.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !streamRef.current) return;
      const track = streamRef.current.getVideoTracks()[0];
      const v = video.current;
      if (!track || track.readyState !== "live") restartRef.current();
      else if (v?.paused && !busyRef.current)
        v.play().catch(() => {
          if (!liveRef.current) restartRef.current();
        });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // Leaving with a scan that never finished: don't leave an empty paper (and its photo) in storage.
  useEffect(
    () => () => {
      if (liveRef.current) void dropIfEmpty(liveRef.current.id);
    },
    [],
  );

  async function tapToStart() {
    try {
      await video.current?.play();
      setCam("live");
    } catch {
      stopStream(streamRef.current);
      streamRef.current = null;
      setCam("denied");
    }
  }

  async function copyLink() {
    setCopied((await copyText(window.location.href)) ? "yes" : "no");
  }

  async function dropIfEmpty(id: string) {
    try {
      const p = await papers.get(id);
      if (p && !p.program) await papers.remove(id);
    } catch {
      // storage is not available: nothing to clean up
    }
  }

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
      let frame: Frame;
      try {
        frame = frameFromVideo(v);
      } catch {
        setNote("Couldn't capture that picture. Try again.");
        return;
      }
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
      if (!handedOver && !leaving && stale.current) {
        stale.current = false;
        setCam("starting");
        setAttempt((a) => a + 1);
      }
    }
  }

  function closeLive() {
    needMove.current = true;
    if (live) void dropIfEmpty(live.id);
    setLive(null);
    if (stale.current) {
      stale.current = false;
      setCam("starting");
      setAttempt((a) => a + 1);
    }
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
    let frame: Frame;
    try {
      frame = await frameFromBlob(file);
    } catch {
      setNote("Couldn't read that photo. Try a JPEG or PNG.");
      setBusy(false);
      return;
    }
    try {
      await open(frame, "upload");
    } catch {
      setNote(
        "Couldn't save that photo. The browser may be blocking storage (private mode?). Try again.",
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
            {inApp && (
              <>
                <p className="pt-inapp">
                  For the live camera, open this page in Safari or Chrome.
                </p>
                <button className="pt-btn pt-copylink" onClick={() => void copyLink()}>
                  {copied === "yes" ? (
                    <CheckIcon weight="bold" />
                  ) : (
                    <CopyIcon weight="bold" />
                  )}
                  {copied === "yes" ? "Link copied" : "Copy link"}
                </button>
                {copied === "no" && (
                  <p className="pt-inapp" role="status">
                    Couldn&apos;t copy. Copy the address from the browser menu.
                  </p>
                )}
              </>
            )}
            <label className="pt-btn is-primary pt-pickbig">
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
        {cam === "tap" && (
          <div className="pt-camfail" role="alert">
            <b>Tap to start the camera</b>
            <p>Your phone needs a tap before it can show the camera.</p>
            <button
              className="pt-btn is-primary pt-pickbig"
              onClick={() => void tapToStart()}
            >
              <CameraIcon weight="bold" />
              Start camera
            </button>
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
            {!dead && cam !== "tap" && (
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
