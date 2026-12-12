"use client";
// Home: the capture button, sample papers, and the papers saved on this phone.
import { ArrowRightIcon, CameraIcon, CircleNotchIcon, ImagesIcon } from "@phosphor-icons/react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { frameFromBlob, frameFromUrl } from "../image";
import { SAMPLES, type Sample } from "../samples";
import { createPaper, papers, readHeader, type SavedPaper } from "../store";
import { HeroDemo } from "./HeroDemo";
import { ago, kindLabel } from "./summary";

export function Home() {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [recent, setRecent] = useState<SavedPaper[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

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
    }
  }

  async function openFile(file: File | undefined) {
    if (!file) return;
    setBusy("upload");
    try {
      const id = await createPaper(await frameFromBlob(file), "upload");
      router.push(`/p/${id}`);
    } catch {
      setBusy(null);
    }
  }

  const [lead, ...rest] = SAMPLES;
  const rise = (i: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 14 },
          animate: { opacity: 1, y: 0 },
          transition: { type: "spring" as const, bounce: 0, duration: 0.45, delay: 0.05 + i * 0.05 },
        };

  return (
    <main className="pt-app pt-home">
      <header className="pt-top">
        <span className="pt-logo">
          <i />
          Paper Trail
        </span>
      </header>

      <motion.h1 className="pt-hl" {...rise(0)}>
        This paper is <span className="dead">dead.</span>
      </motion.h1>
      <motion.p className="pt-sub" {...rise(1)}>
        Point your phone at it. The numbers, steps and lines on it turn into controls you can use.
      </motion.p>

      <HeroDemo />

      <motion.div {...rise(2)}>
        <Link href="/scan" className="pt-capture">
          <span>
            <b>Point at paper</b>
            <small>Opens the camera</small>
          </span>
          <CameraIcon weight="bold" />
        </Link>
      </motion.div>
      <label className="pt-upload">
        <ImagesIcon weight="bold" />
        <u>{busy === "upload" ? "Opening the photo…" : "or pick a photo you already have"}</u>
        <input type="file" accept="image/*" onChange={(e) => openFile(e.target.files?.[0])} />
      </label>

      <div className="pt-sec" id="samples">
        <h2>Try a sample</h2>
        <span>{SAMPLES.length} papers</span>
      </div>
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
          <span>{busy === lead.id ? "opening…" : `${lead.kind} · real photo`}</span>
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
