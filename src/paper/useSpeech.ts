"use client";
// Speech to text with the browser's own recognizer (Chrome, Edge, Safari). Nothing to install, no key.
// Tap to start; it stops by itself when you stop talking, then calls onDone with what you said.
import { useCallback, useEffect, useRef, useState } from "react";

type Alternative = { transcript: string };
type Result = { isFinal: boolean; 0: Alternative; length: number };
type ResultEvent = { resultIndex: number; results: { length: number; [i: number]: Result } };
type Recognizer = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: ResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecognizerClass = new () => Recognizer;

function recognizerClass(): RecognizerClass | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognizerClass; webkitSpeechRecognition?: RecognizerClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type SpeechState = "idle" | "listening" | "unsupported" | "blocked";

export function useSpeech(onDone: (text: string) => void) {
  const [state, setState] = useState<SpeechState>("idle");
  const [text, setText] = useState("");
  const rec = useRef<Recognizer | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const said = useRef("");
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  // Decide support after mount (the server has no window), without a synchronous setState in the effect.
  useEffect(() => {
    let alive = true;
    void Promise.resolve().then(() => alive && !recognizerClass() && setState("unsupported"));
    return () => {
      alive = false;
      rec.current?.abort();
    };
  }, []);

  const stop = useCallback(() => rec.current?.stop(), []);

  const start = useCallback(() => {
    const R = recognizerClass();
    if (!R) return setState("unsupported");
    rec.current?.abort();
    const r = new R();
    r.lang = navigator.language || "en-US";
    r.continuous = false; // ends by itself after a pause
    r.interimResults = true;
    said.current = "";
    setText("");
    // Some browsers never end on their own (or never hear anything): stop after a while.
    const arm = (ms: number) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => r.stop(), ms);
    };
    arm(7000);
    r.onresult = (e) => {
      arm(4000);
      let all = "";
      for (let i = 0; i < e.results.length; i++) all += e.results[i][0].transcript;
      said.current = all.trim();
      setText(said.current);
    };
    r.onerror = (e) => {
      // No mic permission, no mic, or the speech service is unreachable: fall back to typing.
      if (e.error !== "no-speech" && e.error !== "aborted") setState("blocked");
    };
    r.onend = () => {
      if (timer.current) clearTimeout(timer.current);
      rec.current = null;
      setState((s) => (s === "listening" ? "idle" : s));
      if (said.current) done.current(said.current);
      said.current = "";
    };
    rec.current = r;
    try {
      r.start();
      setState("listening");
    } catch {
      setState("idle");
    }
  }, []);

  const cancel = useCallback(() => {
    said.current = "";
    rec.current?.abort();
    setText("");
    setState((s) => (s === "listening" ? "idle" : s));
  }, []);

  return { state, text, start, stop, cancel };
}
