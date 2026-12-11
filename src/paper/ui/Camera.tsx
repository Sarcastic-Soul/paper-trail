"use client";
// Live camera. The shutter freezes the current frame and opens it as a new paper, which scans itself.
import { ArrowLeftIcon, ImagesIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { frameFromBlob, frameFromVideo, type Frame } from "../image";
import { createPaper } from "../store";

type CamState = "starting" | "live" | "denied" | "insecure";

export function Camera() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<CamState>("starting");
  const [flash, setFlash] = useState(0);
  const [busy, setBusy] = useState(false);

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
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (!alive || !video.current) return stream.getTracks().forEach((t) => t.stop());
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

  async function open(frame: Frame, source: string) {
    const id = await createPaper(frame, source);
    router.replace(`/p/${id}`);
  }

  async function shoot() {
    const v = video.current;
    if (!v || cam !== "live" || busy) return;
    setBusy(true);
    setFlash((f) => f + 1);
    v.pause();
    await open(frameFromVideo(v), "camera");
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    await open(await frameFromBlob(file), "upload");
  }

  return (
    <main className="pt-app pt-cam">
      <div className="pt-viewport">
        <video ref={video} playsInline muted aria-label="Camera view" />
        {cam === "live" && (
          <>
            <div className="pt-corners" aria-hidden>
              <i />
              <i />
              <i />
              <i />
            </div>
            <p className="pt-hint">Fill the frame with the paper</p>
          </>
        )}
        {(cam === "denied" || cam === "insecure") && (
          <div className="pt-camfail" role="alert">
            <b>No live camera here</b>
            <p>
              {cam === "insecure"
                ? "Browsers only allow the live camera on a secure (https) page. Pick a photo instead, or open the https address."
                : "Camera access was blocked or there's no camera. Allow it in the browser settings, or pick a photo instead."}
            </p>
          </div>
        )}
        {flash > 0 && <div key={flash} className="pt-flash" aria-hidden />}
        <div className="pt-bar">
          <Link href="/" className="pt-sq" aria-label="Back to home">
            <ArrowLeftIcon weight="bold" />
          </Link>
        </div>
      </div>
      <div className="pt-cambar">
        <label className="pt-sq" aria-label="Pick a photo instead">
          <ImagesIcon weight="bold" />
          <input type="file" accept="image/*" capture="environment" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        <button className="pt-shutter" aria-label="Scan this paper" onClick={shoot} disabled={cam !== "live" || busy} />
        <span />
      </div>
    </main>
  );
}
