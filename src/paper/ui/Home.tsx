"use client";
// Home: the capture button, sample papers, and the papers saved on this phone.
import { ArrowRightIcon, CameraIcon, CheckIcon, CircleNotchIcon, CopySimpleIcon, ImagesIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { frameFromBlob, frameFromUrl } from "../image";
import { SAMPLES, type Sample } from "../samples";
import { createPaper, papers, readHeader, type SavedPaper } from "../store";
import { HeroDemo } from "./HeroDemo";
import { ago, kindLabel } from "./summary";
import "./home.css";

/** Copy text to the clipboard. Falls back to a hidden textarea where the async API is missing (plain http, old browsers). */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fall through to the old way
  }
  try {
    const box = document.createElement("textarea");
    box.value = text;
    box.setAttribute("readonly", "");
    box.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(box);
    box.select();
    const ok = document.execCommand("copy");
    box.remove();
    return ok;
  } catch {
    return false;
  }
}

export function Home() {
  const router = useRouter();
  const [recent, setRecent] = useState<SavedPaper[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ where: "upload" | "sample"; text: string } | null>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const captureRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    let alive = true;
    papers
      .list()
      .then((all) => alive && setRecent(all.filter((p) => p.program).slice(0, 8)))
      .catch(() => alive && setRecent([]));
    return () => {
      alive = false;
    };
  }, []);

  async function openSample(s: Sample) {
    if (busy) return;
    setBusy(s.id);
    setNotice(null);
    try {
      const frame = await frameFromUrl(s.image);
      // Open from the saved result: no model call, and the layout is the same every time.
      // If the saved file can't be read, the paper opens empty and the scan page scans it instead.
      const program = await fetch(s.program)
        .then((r) => (r.ok ? r.text() : ""))
        .catch(() => "");
      const saved = program ? { ...readHeader(program), program, model: "saved" } : {};
      const id = await createPaper(frame, `sample:${s.id}`, { ...saved, title: s.title });
      router.push(`/p/${id}`);
    } catch {
      setBusy(null);
      setNotice({ where: "sample", text: "Couldn't open that. Try again." });
    }
  }

  async function openFile(file: File | undefined) {
    if (!file) return;
    setBusy("upload");
    setNotice(null);
    let frame;
    try {
      frame = await frameFromBlob(file);
    } catch {
      setBusy(null);
      setNotice({ where: "upload", text: "Couldn't read that photo. Try a JPEG or PNG." });
      return;
    }
    try {
      const id = await createPaper(frame, "upload");
      router.push(`/p/${id}`);
    } catch {
      setBusy(null);
      setNotice({ where: "upload", text: "Couldn't open that. Try again." });
    }
  }

  async function copyLink() {
    const ok = await copyText(`${window.location.origin}${window.location.pathname}`);
    setCopied(ok ? "yes" : "no");
    window.setTimeout(() => setCopied(null), 2500);
  }

  const [lead, ...rest] = SAMPLES;
  return (
    <main className="pt-app pt-home">
      <header className="pt-top">
        <span className="pt-logo">
          <i />
          Paper Trail
        </span>
      </header>

      <a
        href="#capture"
        className="pt-skip"
        onClick={(e) => {
          e.preventDefault();
          captureRef.current?.focus();
        }}
      >
        Skip the demo
      </a>

      {/* Plain CSS fade (home.css), not JS motion: the text must be readable before the page hydrates. */}
      <h1 className="pt-hl pt-rise" style={{ "--i": 0 } as React.CSSProperties}>
        This paper is <span className="dead">dead.</span>
      </h1>
      <p className="pt-sub pt-rise" style={{ "--i": 1 } as React.CSSProperties}>
        Point your phone at it. The numbers, steps and lines on it turn into controls you can use.
      </p>
      <p className="pt-how pt-rise" style={{ "--i": 2 } as React.CSSProperties}>
        A model writes <b>OpenUI Lang</b>, and that code turns the paper into controls.
      </p>

      <HeroDemo />

      <div className="pt-rise" style={{ "--i": 3 } as React.CSSProperties}>
        <Link href="/scan" className="pt-capture" id="capture" ref={captureRef}>
          <span>
            <b>Point at paper</b>
            <small>Opens the camera</small>
          </span>
          <CameraIcon weight="bold" />
        </Link>
      </div>
      <p className="pt-laptop">
        <span>On a laptop? Open this page on your phone to point it at real paper.</span>
        <button type="button" onClick={copyLink}>
          {copied === "yes" ? <CheckIcon weight="bold" /> : <CopySimpleIcon weight="bold" />}
          {copied === "yes" ? "Copied" : copied === "no" ? "Copy failed" : "Copy link"}
        </button>
        <span className="pt-sr" role="status">
          {copied === "yes" ? "Link copied" : copied === "no" ? "Could not copy the link" : ""}
        </span>
      </p>
      <label className="pt-upload">
        <ImagesIcon weight="bold" />
        <u>{busy === "upload" ? "Opening the photo…" : "or pick a photo you already have"}</u>
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const input = e.currentTarget;
            const file = input.files?.[0];
            input.value = ""; // so the same photo can be picked again after a failure
            void openFile(file);
          }}
        />
      </label>
      {notice?.where === "upload" && (
        <p className="pt-note" role="alert">
          {notice.text}
        </p>
      )}

      <div className="pt-sec" id="samples">
        <h2>Try a sample</h2>
        <span>{SAMPLES.length} papers</span>
      </div>
      {notice?.where === "sample" && (
        <p className="pt-note" role="alert">
          {notice.text}
        </p>
      )}
      <div className="pt-picks">
        <button
          className={`pt-pic${busy === lead.id ? " is-busy" : ""}`}
          onClick={() => openSample(lead)}
          disabled={busy !== null}
          aria-busy={busy === lead.id}
          aria-label={`Open sample: ${lead.title}, ${lead.kind}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- small local sample */}
          <img src={lead.image} alt="" />
          {busy === lead.id && (
            <em className="pt-opening" aria-hidden>
              <CircleNotchIcon weight="bold" /> Opening
            </em>
          )}
          <span>{busy === lead.id ? "opening…" : "Real photo"}</span>
        </button>
        <div className="pt-tiles">
          {rest.map((s) => (
            <button
              key={s.id}
              className={`pt-tile${busy === s.id ? " is-busy" : ""}`}
              onClick={() => openSample(s)}
              disabled={busy !== null}
              aria-busy={busy === s.id}
            >
              <span>
                <b>{s.title}</b>
                <small>{busy === s.id ? "Opening…" : `${s.kind} · ${s.detail}`}</small>
              </span>
              {busy === s.id ? <CircleNotchIcon weight="bold" className="pt-spin" /> : <ArrowRightIcon weight="bold" />}
            </button>
          ))}
        </div>
      </div>

      <div className="pt-sec">
        <h2>Recent</h2>
        <span>on this phone</span>
      </div>
      {recent && recent.length === 0 && (
        <p className="pt-empty">Nothing yet. Every paper you scan stays here, on this phone, with the values you set.</p>
      )}
      {recent && recent.length > 0 && (
        <ul className="pt-recent">
          {recent.map((p) => (
            <li key={p.id}>
              <Link href={`/p/${p.id}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL thumbnail */}
                <img src={p.frame.url} alt="" style={{ objectPosition: "center" }} />
                <span>
                  <b>{p.title}</b>
                  <small>
                    {kindLabel(p.kind)}
                    {p.command ? ` · “${p.command}”` : ""}
                  </small>
                </span>
                <time dateTime={new Date(p.updatedAt).toISOString()}>{ago(p.updatedAt)}</time>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="pt-foot">
        Built with <a href="https://www.openui.com">OpenUI</a>: the model writes OpenUI Lang, and every control is pinned to the
        spot on the paper it came from. Photos are sent to the model only when you scan; papers are saved on this phone only.
      </p>
    </main>
  );
}
