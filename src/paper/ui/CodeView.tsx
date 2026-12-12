"use client";
// The OpenUI Lang program as it streams in, lightly coloured: component names pink, $variables yellow,
// the 4-number boxes grey (they only say where a control sits). A one-line caption says how to read it.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

const TOKEN = /(\/\/.*$)|(\$[A-Za-z_]\w*)|(\b[A-Z][A-Za-z]*(?=\())|(@[A-Za-z]+)|(\[\s*-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?){3}\s*\])/gm;
const CLASS = ["", "c", "v", "f", "f", "b"];

function highlight(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > last) out.push(line.slice(last, i));
    const g = m.findIndex((x, k) => k > 0 && x !== undefined);
    out.push(
      <span key={i} className={CLASS[g]}>
        {m[0]}
      </span>,
    );
    last = i + m[0].length;
  }
  out.push(line.slice(last));
  return out;
}

/** Does this line mention one of the $variables (without the $)? */
function mentions(line: string, vars: ReadonlySet<string>): boolean {
  for (const m of line.matchAll(/\$([A-Za-z_]\w*)/g)) if (vars.has(m[1])) return true;
  return false;
}

export function CodeView({ code, streaming, hotVars }: { code: string; streaming: boolean; hotVars?: ReadonlySet<string> }) {
  const ref = useRef<HTMLPreElement>(null);
  const [more, setMore] = useState(false);
  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 6);
  }, []);
  useEffect(() => {
    if (streaming && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
    measure();
  }, [code, streaming, measure]);
  const lines = code ? code.split("\n") : [];
  return (
    <div className="pt-codebox">
      <p className="pt-codecap">
        Each line is one control. <span className="v">$variables</span> hold the state; move a control and every line that uses it updates. The{" "}
        <span className="b">box</span> says where it sits on the paper.
      </p>
      <div className={`pt-codewrap${more ? " has-more" : ""}`}>
        <pre className="pt-code" ref={ref} onScroll={measure} aria-label="OpenUI Lang program" aria-live="off" tabIndex={0}>
          {lines.length ? (
            lines.map((line, i) => (
              <span key={i} className={`pt-ln${hotVars?.size && mentions(line, hotVars) ? " is-hot" : ""}`}>
                {highlight(line)}
                {i < lines.length - 1 && "\n"}
              </span>
            ))
          ) : (
            <span className="c">{"// waiting for the first line…"}</span>
          )}
          {streaming && <span className="pt-caret" aria-hidden />}
        </pre>
      </div>
    </div>
  );
}
