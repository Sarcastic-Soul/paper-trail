// Share a result: a short text with the key numbers, and a picture of the paper with its pink
// stickers on it. Works for the still view and the live camera view, because it reads the pins from
// the DOM (the `.pk-layer`) and only uses their layout positions, not where the screen shows them.
import type { Frame } from "./image";

const INK = "#241d1f";
const HOT = "#ff4da6";
const PAPER = "#f3ede1";

/** The overlay layer of the paper on this page (still view: inside `[data-paper-stage]`; live view: `.pt-live-layer`). */
export function findLayer(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-paper-stage] .pk-layer, .pt-live-layer .pk-layer");
}

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** The text of every Ink pin, in order. Taken once after a scan, it tells later which numbers changed. */
export function readInks(layer: HTMLElement): string[] {
  return [...layer.querySelectorAll(".pk-ink")].map((e) => clean(e.textContent));
}

const asPercent = (label: string, value: string) =>
  /%\s*$/.test(label) && /^[\d.]+$/.test(value) ? `${label.replace(/\s*%\s*$/, "").trim()} ${value}%` : `${label}: ${value}`;

/** "Table 12 · Your share ₹380 · 3 people · Tip 5%": notes first, then inks that changed, then control labels. */
export function buildShareText(layer: HTMLElement, title: string, baseline: string[] | null): string {
  const parts: string[] = [];
  const add = (t: string) => {
    const v = clean(t);
    if (v && !parts.some((p) => p.toLowerCase() === v.toLowerCase())) parts.push(v);
  };

  for (const n of layer.querySelectorAll(".pk-note")) add(n.textContent ?? "");

  const inks = readInks(layer)
    .map((t, i) => ({ t, changed: !baseline || baseline[i] !== t }))
    .filter((x) => x.t);
  const changed = inks.filter((x) => x.changed).slice(0, 3);
  // Nothing was moved yet: the first few inks are still the best summary there is.
  for (const x of changed.length || parts.length ? changed : inks.slice(0, 3)) add(x.t);

  for (const pin of layer.querySelectorAll<HTMLElement>(".pk-slider")) {
    const t = clean(pin.querySelector("span")?.textContent);
    if (t && !/^[\d.,\s]+$/.test(t)) add(t);
  }
  for (const pin of layer.querySelectorAll<HTMLElement>(".pk-choice")) {
    const label = clean(pin.querySelector(".pk-choice-label")?.textContent);
    const value = clean(pin.querySelector('[aria-checked="true"]')?.textContent);
    if (label && value) add(asPercent(label, value));
  }
  const checks = layer.querySelectorAll(".pk-check");
  const done = layer.querySelectorAll(".pk-check.done").length;
  if (checks.length && done) add(`${done} of ${checks.length} steps done`);

  const head = clean(title);
  let line = [head, ...parts.slice(0, 6)].filter(Boolean).join(" · ");
  while (line.length > 220 && parts.length > 1) {
    parts.pop();
    line = [head, ...parts.slice(0, 6)].filter(Boolean).join(" · ");
  }
  return `${line}\n${siteUrl()}\nMade with Paper Trail (OpenUI)`;
}

const LIVE_SITE = "https://paper-trail-openui.vercel.app";

/** The address people can open from a shared post. On a dev machine or a LAN address that would be useless, so the live site is used instead. */
function siteUrl(): string {
  const o = window.location.origin;
  return /^https:\/\/[^/]*\./.test(o) && !/^https:\/\/(192\.168|10\.|127\.)/.test(o) ? o : LIVE_SITE;
}

// ---------- the picture ----------

type R = { x: number; y: number; w: number; h: number };

/** Where `el` sits inside `root`, in CSS px, from layout offsets. Transforms (the live view's warp) don't change it. */
function rectIn(el: HTMLElement, root: HTMLElement): R | null {
  let x = 0;
  let y = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== root) {
    x += cur.offsetLeft;
    y += cur.offsetTop;
    // Pins moved apart by the library (so they don't overlap) carry an inline `translate: 0 Npx`.
    const [tx = "0", ty = "0"] = cur.style.translate.split(/\s+/);
    x += parseFloat(tx) || 0;
    y += parseFloat(ty) || 0;
    cur = cur.offsetParent as HTMLElement | null;
  }
  return cur === root ? { x, y, w: el.offsetWidth, h: el.offsetHeight } : null;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read the photo"));
    img.src = src;
  });
}

function path(ctx: CanvasRenderingContext2D, r: R, radius: number) {
  const rad = Math.min(radius, r.w / 2, r.h / 2);
  ctx.beginPath();
  ctx.moveTo(r.x + rad, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, rad);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, rad);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, rad);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, rad);
  ctx.closePath();
}

type Box = { fill: string; line: number; radius?: number; shadow?: number; shadowColor?: string };

/** A sticker: hard offset shadow, fill, ink outline. */
function sticker(ctx: CanvasRenderingContext2D, r: R, k: number, o: Box) {
  const radius = (o.radius ?? 0) * k;
  if (o.shadow) {
    path(ctx, { ...r, x: r.x + o.shadow * k, y: r.y + o.shadow * k }, radius);
    ctx.fillStyle = o.shadowColor ?? INK;
    ctx.fill();
  }
  path(ctx, r, radius);
  ctx.fillStyle = o.fill;
  ctx.fill();
  if (o.line) {
    ctx.lineWidth = o.line * k;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
}

/** Centred text in the same font the page uses for that element. */
function label(ctx: CanvasRenderingContext2D, el: HTMLElement, r: R, k: number, color = INK, text = clean(el.textContent)) {
  if (!text) return;
  const cs = getComputedStyle(el);
  const size = parseFloat(cs.fontSize) || 12;
  ctx.font = `${cs.fontWeight} ${size * k}px ${cs.fontFamily}`;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + size * k * 0.04, Math.max(r.w - 2 * k, 4));
}

const ORDER = ["toggle", "check", "ink", "slider", "choice", "stepper", "timer", "note"];
const kindOf = (pin: HTMLElement) => ORDER.find((k) => pin.classList.contains(`pk-${k}`)) ?? "";

/** The paper photo as shown (cropped to the photo area), every pin drawn on it as a sticker, and a footer strip. 2× scale. */
export async function renderShareImage(layer: HTMLElement, frame: Frame): Promise<Blob> {
  const img = await loadImage(frame.url);
  const ux = layer.offsetWidth / 1000;
  const uy = layer.offsetHeight / 1000;
  const r = frame.rect;
  const vis: R = { x: r.x * ux, y: r.y * uy, w: r.w * ux, h: r.h * uy };
  if (vis.w < 10 || vis.h < 10) throw new Error("The paper is not on screen");

  const sx = (r.x / 1000) * img.naturalWidth;
  const sy = (r.y / 1000) * img.naturalHeight;
  const sw = (r.w / 1000) * img.naturalWidth;
  const sh = (r.h / 1000) * img.naturalHeight;
  // Canvas pixels per CSS pixel: at least 2×, up to the photo's own sharpness, never a huge picture.
  const width = Math.round(Math.min(2200, Math.max(2 * vis.w, sw)));
  const k = width / vis.w;
  const height = Math.round(vis.h * k);
  const foot = Math.round(34 * k);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height + foot;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not draw the picture");
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);

  // Layer CSS px -> canvas px.
  const T = (e: HTMLElement, rect = rectIn(e, layer)): R | null =>
    rect && { x: (rect.x - vis.x) * k, y: (rect.y - vis.y) * k, w: rect.w * k, h: rect.h * k };

  const pins = [...layer.querySelectorAll<HTMLElement>(".pk-pin")].sort((a, b) => ORDER.indexOf(kindOf(a)) - ORDER.indexOf(kindOf(b)));
  for (const pin of pins) {
    const kind = kindOf(pin);
    const box = T(pin);
    if (!box) continue;
    ctx.save();
    if (kind === "toggle") {
      if (pin.classList.contains("on")) {
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = HOT;
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.globalAlpha = 1;
        ctx.fillRect(box.x, box.y, 4 * k, box.h);
      }
    } else if (kind === "check") {
      const b = pin.querySelector<HTMLElement>("button");
      const r2 = b && T(b);
      if (r2) {
        const done = pin.classList.contains("done");
        sticker(ctx, r2, k, { fill: done ? HOT : PAPER, line: 2, radius: 3, shadow: 1.5 });
        if (done) {
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2.6 * k;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(r2.x + r2.w * 0.25, r2.y + r2.h * 0.55);
          ctx.lineTo(r2.x + r2.w * 0.43, r2.y + r2.h * 0.74);
          ctx.lineTo(r2.x + r2.w * 0.78, r2.y + r2.h * 0.26);
          ctx.stroke();
          ctx.fillStyle = HOT;
          ctx.fillRect(box.x, box.y + box.h * 0.52, box.w, 2.5 * k);
        }
      }
    } else if (kind === "ink") {
      const s = pin.querySelector<HTMLElement>("span");
      const r2 = s && T(s);
      if (s && r2) {
        sticker(ctx, r2, k, { fill: HOT, line: 1.6, shadow: 1.8 });
        label(ctx, s, r2, k);
      }
    } else if (kind === "note") {
      const s = pin.querySelector<HTMLElement>("span");
      const r2 = s && T(s);
      if (s && r2) {
        ctx.translate(r2.x + r2.w / 2, r2.y + r2.h / 2);
        ctx.rotate((-2 * Math.PI) / 180);
        ctx.translate(-(r2.x + r2.w / 2), -(r2.y + r2.h / 2));
        sticker(ctx, r2, k, { fill: PAPER, line: 2, shadow: 3 });
        label(ctx, s, r2, k);
      }
    } else if (kind === "slider") {
      const s = pin.querySelector<HTMLElement>("span");
      const input = pin.querySelector<HTMLInputElement>("input");
      const rs = s && T(s);
      if (s && rs) {
        sticker(ctx, rs, k, { fill: HOT, line: 1.6, shadow: 1.8 });
        label(ctx, s, rs, k);
      }
      const ri = input && T(input);
      if (input && ri) {
        const min = Number(input.min) || 0;
        const max = Number(input.max) || 1;
        const f = max > min ? (Number(input.value) - min) / (max - min) : 0;
        const trackH = 12 * k;
        const track: R = { x: ri.x + 4 * k, y: ri.y + ri.h / 2 - trackH / 2, w: ri.w - 8 * k, h: trackH };
        sticker(ctx, track, k, { fill: PAPER, line: 2.5, radius: 8, shadow: 2 });
        const d = 28 * k;
        const cx = track.x + d / 2 + f * (track.w - d);
        ctx.beginPath();
        ctx.arc(cx + 2 * k, ri.y + ri.h / 2 + 2 * k, d / 2, 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx, ri.y + ri.h / 2, d / 2, 0, Math.PI * 2);
        ctx.fillStyle = HOT;
        ctx.fill();
        ctx.lineWidth = 2.5 * k;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
    } else if (kind === "choice" || kind === "stepper") {
      for (const el of pin.querySelectorAll<HTMLElement>("span, button")) {
        const r2 = T(el);
        if (!r2) continue;
        if (el.tagName === "BUTTON") {
          sticker(ctx, r2, k, { fill: el.getAttribute("aria-checked") === "true" ? HOT : PAPER, line: 2, radius: 8, shadow: 2 });
          label(ctx, el, r2, k);
        } else if (el.classList.contains("pk-choice-label")) {
          sticker(ctx, r2, k, { fill: INK, line: 0 });
          label(ctx, el, r2, k, PAPER);
        } else {
          sticker(ctx, r2, k, { fill: HOT, line: 1.6 });
          label(ctx, el, r2, k);
        }
      }
    } else if (kind === "timer") {
      const b = pin.querySelector<HTMLElement>("button");
      const r2 = b && T(b);
      if (b && r2) {
        const on = pin.classList.contains("running") || pin.classList.contains("ringing");
        sticker(ctx, r2, k, { fill: on ? HOT : INK, line: on ? 2 : 0, radius: 99, shadow: 2, shadowColor: on ? INK : HOT });
        label(ctx, b, r2, k, on ? INK : PAPER);
      }
    }
    ctx.restore();
  }

  // Footer strip.
  ctx.fillStyle = INK;
  ctx.fillRect(0, height, width, foot);
  const mark = foot * 0.5;
  ctx.fillStyle = HOT;
  ctx.fillRect(12 * k, height + (foot - mark) / 2, mark * 0.8, mark);
  const addr = siteUrl().replace(/^https?:\/\//, "");
  const textX = 12 * k + mark * 0.8 + 8 * k;
  const midY = height + foot / 2;
  ctx.textBaseline = "middle";
  // The address sits small on the right, so a screenshot of the picture still says where to go.
  // On a narrow picture the left text gives way first.
  ctx.font = `500 ${11 * k}px ui-monospace, monospace`;
  const addrW = ctx.measureText(addr).width;
  ctx.font = `600 ${12 * k}px ui-monospace, monospace`;
  const room = width - 12 * k - addrW - 14 * k - textX;
  const left = ["Paper Trail · made with OpenUI", "Paper Trail"].find((t) => ctx.measureText(t).width <= room) ?? "";
  ctx.fillStyle = PAPER;
  ctx.textAlign = "left";
  ctx.fillText(left, textX, midY);
  ctx.font = `500 ${11 * k}px ui-monospace, monospace`;
  ctx.fillStyle = HOT;
  ctx.textAlign = "right";
  ctx.fillText(addr, width - 12 * k, midY);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not make the picture"))), "image/png"));
}

// ---------- sharing ----------

export type ShareOutcome = { how: "shared" } | { how: "saved"; copied: boolean } | { how: "cancelled" };

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Share the picture and the text with the phone's share sheet when it can take files.
 * Otherwise save the picture, copy the text, and say which of the two worked.
 */
export async function shareResult(opts: { frame: Frame; title: string; baseline: string[] | null }): Promise<ShareOutcome> {
  const layer = findLayer();
  if (!layer) throw new Error("Nothing to share yet");
  const text = buildShareText(layer, opts.title, opts.baseline);
  const blob = await renderShareImage(layer, opts.frame);
  const slug = clean(opts.title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "paper";
  const name = `paper-trail-${slug}.png`;
  const file = new File([blob], name, { type: "image/png" });

  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text, title: "Paper Trail" });
      return { how: "shared" };
    } catch (e) {
      if ((e as Error).name === "AbortError") return { how: "cancelled" };
      // Any other failure: fall through to saving the picture.
    }
  }
  download(blob, name);
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    copied = false;
  }
  return { how: "saved", copied };
}
