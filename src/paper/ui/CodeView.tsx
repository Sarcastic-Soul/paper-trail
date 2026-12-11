"use client";
// The OpenUI Lang program as it streams in, lightly coloured: component names pink, $variables yellow.
import { useEffect, useRef, type ReactNode } from "react";

const TOKEN = /(\/\/.*$)|(\$[A-Za-z_]\w*)|(\b[A-Z][A-Za-z]*(?=\())|(@[A-Za-z]+)/gm;

function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > last) out.push(code.slice(last, i));
    const cls = m[1] ? "c" : m[2] ? "v" : "f";
    out.push(
      <span key={i} className={cls}>
        {m[0]}
      </span>,
    );
    last = i + m[0].length;
  }
  out.push(code.slice(last));
  return out;
}

export function CodeView({ code, streaming }: { code: string; streaming: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (streaming && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [code, streaming]);
  return (
    <pre className="pt-code" ref={ref} aria-label="OpenUI Lang program" aria-live="off">
      {code ? highlight(code) : <span className="c">{"// waiting for the first line…"}</span>}
      {streaming && <span className="pt-caret" aria-hidden />}
    </pre>
  );
}
