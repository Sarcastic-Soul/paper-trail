// POST /api/scan: a photo of paper in, a stream of OpenUI Lang for the Paper Trail library out.
// Body: { image: "data:image/jpeg;base64,…", model?: ScanModel }. Response: text/plain stream.
// Errors inside the stream are written as a final line starting with "// ERROR:".
import spec from "@/paper/spec.json";
import { createOpenAI } from "@ai-sdk/openai";
import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import { streamText, type LanguageModel } from "ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const { promptOptions, ...library } = spec;
// The full local prompt, not the Cloud config block: it teaches $bindings and the custom
// @Frac/@Num functions, which the Cloud prompt doesn't carry for a custom library.
const system = generateSystemPrompt({ library: library as LibrarySpec, promptOptions });

/** Nebius Token Factory (sponsor credits). Thinking is turned off: it made answers 5–10× slower. */
const withoutThinking: typeof fetch = (input, init) => {
  if (typeof init?.body === "string") {
    const body = JSON.parse(init.body);
    body.chat_template_kwargs = { thinking: false, enable_thinking: false, ...body.chat_template_kwargs };
    init = { ...init, body: JSON.stringify(body) };
  }
  return fetch(input, init);
};

// Providers are created on first use, so a missing key gives a clear message instead of a crash.
let gateway: ReturnType<typeof createOpenAI> | undefined;
let nebius: ReturnType<typeof createOpenAI> | undefined;
const viaGateway = (id: string) =>
  (gateway ??= createOpenAI({ baseURL: "https://api.thesys.dev/v1", apiKey: process.env.THESYS_API_KEY })).chat(id);
const viaNebius = (id: string) =>
  (nebius ??= createOpenAI({
    name: "nebius",
    baseURL: process.env.NEBIUS_BASE_URL || "https://api.tokenfactory.nebius.com/v1",
    apiKey: process.env.NEBIUS_API_KEY,
    fetch: withoutThinking,
  })).chat(id);

/**
 * Gemini 4 Hydrogen through OpenUI Gateway is the default: the most exact boxes, 6–12 s with "minimal"
 * reasoning (Gateway refuses "none"). It is a free model with a daily allowance (about 100 calls per org).
 * Kimi K3.1 Pro (Nebius, thinking off) is the "quick scan" and the fallback: about 5 s, good boxes once
 * frames are padded to 1000×1000 (it answers in pixels; see src/paper/image.ts), but more slips
 * (Dec 12 test, 6 samples × 3 runs each: extra or misplaced controls on 4 of 6 papers).
 * Also tested and dropped (Dec 11): Qwen3.8-27B (scrambled boxes, empty answers), Nemotron 3.5
 * Super VL (hung for minutes), GLM-5.3 Flash (30–60 s).
 */
const MODELS = {
  "kimi-k3.1-pro": { make: () => viaNebius("moonshotai/Kimi-K3.1-Pro"), key: "NEBIUS_API_KEY" },
  "gemini-4-hydrogen": { make: () => viaGateway("google/gemini-4-hydrogen-free"), key: "THESYS_API_KEY" },
  "gemini-4-neon": { make: () => viaGateway("google/gemini-4-neon-free"), key: "THESYS_API_KEY" },
} satisfies Record<string, { make: () => LanguageModel; key: string }>;
type ScanModel = keyof typeof MODELS;
// Each model falls back to the other provider: when the Gateway's free allowance runs out it refuses at
// once, and Kimi takes over. (Neon shares that allowance, so it is never a fallback.)
const FALLBACK: Record<ScanModel, ScanModel[]> = {
  "gemini-4-hydrogen": ["kimi-k3.1-pro"],
  "gemini-4-neon": ["kimi-k3.1-pro"],
  "kimi-k3.1-pro": ["gemini-4-hydrogen"],
};
const isGateway = (m: ScanModel) => MODELS[m].key === "THESYS_API_KEY";
const configured = (m: ScanModel) => Boolean(process.env[MODELS[m].key]);

/** The first configured model that hasn't been tried yet: the requested one, then its fallbacks. */
function firstConfigured(m: ScanModel, tried: ReadonlySet<ScanModel> = new Set()): ScanModel | null {
  return [m, ...FALLBACK[m]].find((c) => !tried.has(c) && configured(c)) ?? null;
}

// A small per-visitor limit so a public link can't burn through the model credits.
// In memory, so it is per server instance (each Vercel instance counts on its own): it only stops a
// runaway loop. The real limit is the Vercel Firewall rate-limit rule on /api/scan.
// Limit and window can be changed with SCAN_RATE_LIMIT (scans) and SCAN_RATE_WINDOW_S (seconds).
const positiveInt = (value: string | undefined, fallback: number) => {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const recent = new Map<string, number[]>();
function overLimit(req: Request): boolean {
  const windowMs = positiveInt(process.env.SCAN_RATE_WINDOW_S, 10 * 60) * 1000;
  const max = positiveInt(process.env.SCAN_RATE_LIMIT, 40);
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const now = Date.now();
  const times = (recent.get(ip) ?? []).filter((t) => now - t < windowMs);
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.clear();
  return times.length > max;
}

/** A page that isn't ours (another site calling the API from a browser) has a different Origin host. */
function foreignOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin === null) return false; // curl and server-to-server calls send none; the rate limit still applies
  let host: string;
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    return true; // "null" and other junk
  }
  const ours = [req.headers.get("host"), req.headers.get("x-forwarded-host")?.split(",")[0]];
  return !ours.some((h) => h?.trim().toLowerCase() === host);
}

const MAX_COMMAND_CHARS = 500;
const ABSURD_COMMAND_CHARS = 5000;
/** The client joins every follow-up into one string, so keep the most recent part, cut at a word. */
function recentPart(command: string): string {
  const text = command.trim();
  if (text.length <= MAX_COMMAND_CHARS) return text;
  const cut = text.length - MAX_COMMAND_CHARS;
  let tail = text.slice(cut);
  if (!/\s/.test(text[cut - 1])) {
    const space = tail.search(/\s/);
    if (space > 0) tail = tail.slice(space);
  }
  return tail.trim();
}

/**
 * Kimi sometimes "thinks out loud" in the answer even with thinking off (~13k characters, ~20 s).
 * Saying this in the user turn stopped it in testing (3/3 clean vs 1/3 leaking without it).
 */
const ANSWER_NOW =
  "Reply with the OpenUI Lang program only, starting with `root = Paper(` on the first line. Do not think out loud, do not plan, do not explain: estimate each box in one pass.";
/** First line of a real program: a statement, a $variable, or a comment. Anything else is leaked thinking. */
const PROGRAM_START = /^\s*(\$?\w+\s*=|\/\/|```)/;

/** A full paper is 10–40 statements; anything far past that is the model looping. */
const MAX_STATEMENTS = 90;
const MAX_OUTPUT_TOKENS = 4000;
const MAX_IMAGE_CHARS = 4_000_000; // ~3 MB of JPEG as base64; the client sends ≤1280 px

// Time limits (ms). All models together stay under maxDuration, so a fallback still has room to run.
const FIRST_OUTPUT_MS = { nebius: 12_000, gateway: 18_000 }; // no text yet by then: give up on this model
// Longest one model may run in total. Generous: a long paper takes a while to write, and once a model has
// written something there's no fallback anyway. A model that stalls is caught by FIRST_OUTPUT_MS instead.
const MODEL_CAP_MS = { nebius: 45_000, gateway: 50_000 };
const TOTAL_MS = 55_000; // a little under maxDuration (60 s)
const MIN_FALLBACK_MS = 6_000; // less time than this left: don't start another model

export async function POST(req: Request) {
  const started = Date.now();
  // Kill switch: set SCAN_DISABLED=1 to stop live scans (and the model spend) without a deploy of code.
  if (/^(1|true)$/i.test(process.env.SCAN_DISABLED ?? "")) {
    return new Response("Live scans are paused right now. The samples still work.", { status: 503 });
  }
  if (foreignOrigin(req)) return new Response("This request came from another site.", { status: 403 });

  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return new Response("The request body must be a JSON object with an image.", { status: 400 });
  }
  const { image, model = "kimi-k3.1-pro", command: rawCommand } = body as {
    image?: unknown;
    model?: unknown;
    /** What the person said while pointing the camera, e.g. "split this 3 ways". Optional. */
    command?: unknown;
  };
  if (rawCommand != null && typeof rawCommand !== "string") {
    return new Response("command must be a string", { status: 400 });
  }
  if (typeof rawCommand === "string" && rawCommand.length > ABSURD_COMMAND_CHARS) {
    return new Response("command is too long", { status: 400 });
  }
  const command = typeof rawCommand === "string" ? recentPart(rawCommand) : undefined;
  if (typeof image !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) {
    return new Response("image must be a JPEG, PNG or WebP data URL", { status: 400 });
  }
  if (image.length > MAX_IMAGE_CHARS) return new Response("image is too large", { status: 413 });
  if (typeof model !== "string" || !Object.hasOwn(MODELS, model)) {
    return new Response(`model must be one of ${Object.keys(MODELS).join(", ")}`, { status: 400 });
  }
  const start = firstConfigured(model as ScanModel);
  if (!start) {
    return new Response("Scanning isn't set up on this server yet (no model API key). The samples still work offline.", {
      status: 503,
    });
  }
  if (overLimit(req)) return new Response("That's a lot of scans in a few minutes. Wait a little and try again.", { status: 429 });

  const encoder = new TextEncoder();
  // The reader going away (cancel) also stops the model call.
  const gone = new AbortController();
  const signal = AbortSignal.any([req.signal, gone.signal]);
  let closed = false;
  const stream = new ReadableStream({
    async start(controller) {
      // After a client abort enqueue/close throw, so every write goes through here.
      const send = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          closed = true;
        }
      };
      let current: ScanModel | null = start;
      const tried = new Set<ScanModel>();
      while (current) {
        tried.add(current);
        // Tells the app which model is answering (it changes on a fallback); the app strips this line.
        send(`// MODEL: ${current}\n`);
        const { wrote, error } = await generate(current, image, command || undefined, signal, send, started + TOTAL_MS);
        if (signal.aborted) break;
        if (!error) break;
        // Fall back only if nothing reached the client yet; otherwise the program would be mixed.
        let next: ScanModel | null = wrote ? null : firstConfigured(current, tried);
        if (next && started + TOTAL_MS - Date.now() < MIN_FALLBACK_MS) next = null;
        if (!next) {
          send(`\n// ERROR: ${error}`);
          break;
        }
        console.warn(`[scan] ${current} failed; trying ${next}`);
        current = next;
      }
      if (!closed) {
        closed = true;
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      closed = true;
      gone.abort();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

async function generate(
  model: ScanModel,
  image: string,
  command: string | undefined,
  signal: AbortSignal,
  write: (text: string) => void,
  deadline: number,
): Promise<{ wrote: boolean; error?: string }> {
  let wrote = false;
  // Stops the model when it starts over or runs on (Kimi sometimes rewrites the whole program).
  const stop = new AbortController();
  // Stops the model when it is too slow.
  const late = new AbortController();
  let timedOut = false;
  const timer = (ms: number) =>
    setTimeout(() => {
      timedOut = true;
      late.abort();
    }, Math.max(ms, 0));
  const kind = isGateway(model) ? "gateway" : "nebius";
  const left = deadline - Date.now();
  const capTimer = timer(Math.min(MODEL_CAP_MS[kind], left));
  const firstTimer = timer(Math.min(FIRST_OUTPUT_MS[kind], left));
  const failed = (error: unknown) => ({ wrote, error: describe(model, error) });
  try {
    const result = streamText({
      model: MODELS[model].make(),
      system,
      temperature: 0.2,
      // Gateway refuses "none"; Nebius models get thinking turned off in the fetch wrapper instead.
      ...(isGateway(model) ? { reasoning: "minimal" as const } : {}),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      // Our own fallback chain handles failures; the SDK's silent retries only add waiting.
      maxRetries: 0,
      abortSignal: AbortSignal.any([signal, stop.signal, late.signal]),
      messages: [
        {
          role: "user",
          content: [
            { type: "image", image },
            {
              type: "text",
              text:
                (command
                  ? `The person pointing the camera said: "${command}"\nBuild only what serves that request and preset the $variables from what they said (if they said several things, later ones update earlier ones).\n`
                  : "Here is the photo.\n") + ANSWER_NOW,
            },
          ],
        },
      ],
    });
    // Pass whole lines through (one statement each), so a restart can be cut cleanly.
    let pending = "";
    let roots = 0;
    let statements = 0;
    let leaked = false;
    let tooLong = false;
    let hitTokenCap = false;
    const emit = (line: string) => {
      if (/^\s*```/.test(line) || (!line.trim() && !statements)) return true; // code fences, leading blank lines
      if (!statements && !PROGRAM_START.test(line)) {
        leaked = true;
        return false;
      }
      if (/^\s*root\s*=/.test(line) && ++roots > 1) return false;
      if (line.trim() && ++statements > MAX_STATEMENTS) {
        tooLong = true;
        return false;
      }
      write(line);
      wrote = true;
      return true;
    };
    // fullStream, not textStream: provider errors (e.g. a 400 or 429) arrive as parts, not throws.
    for await (const part of result.fullStream) {
      if (signal.aborted) return { wrote }; // the person left; the caller stops quietly
      if (timedOut) return failed(TIMED_OUT);
      if (part.type === "error") return failed(part.error);
      if (part.type === "finish" && part.finishReason === "length") hitTokenCap = true;
      if (part.type !== "text-delta" || !part.text) continue;
      clearTimeout(firstTimer);
      pending += part.text;
      for (let nl = pending.indexOf("\n"); nl >= 0; nl = pending.indexOf("\n")) {
        const line = pending.slice(0, nl + 1);
        pending = pending.slice(nl + 1);
        if (!emit(line)) {
          stop.abort();
          if (leaked) return failed(LEAKED);
          // Stopped for running on: the app keeps what was made and says it is only part of the paper.
          return tooLong && wrote ? failed(TOO_LONG) : { wrote };
        }
      }
    }
    if (signal.aborted) return { wrote };
    if (timedOut) return failed(TIMED_OUT);
    // A last line with no newline is kept only if it looks finished; a cut-off one would break the program.
    const looksDone = /\)\s*$/.test(pending) || /^\s*\$\w+\s*=\s*\S/.test(pending);
    if (pending.trim() && looksDone && !hitTokenCap && !emit(pending + "\n") && leaked) return failed(LEAKED);
    // A model that finishes with nothing is a failure too, so the next model gets a turn.
    if (!wrote) return failed(EMPTY);
    return hitTokenCap || tooLong ? failed(TOO_LONG) : { wrote };
  } catch (error) {
    if (signal.aborted) return { wrote };
    if (timedOut) return failed(TIMED_OUT);
    if (stop.signal.aborted) return { wrote };
    return failed(error);
  } finally {
    clearTimeout(capTimer);
    clearTimeout(firstTimer);
  }
}

// Our own failure reasons (not provider errors), passed to describe().
const TIMED_OUT = Symbol("timed out");
const EMPTY = Symbol("empty answer");
const LEAKED = Symbol("thinking out loud");
/** Sent to the app as a plain line, so it keeps what was made and marks the paper as cut short. */
const TOO_LONG = Symbol("too long");

/** Gateway refusals worth showing as they are (limits, credits, free allowance); AGENTS.md says to show these unchanged. */
const SHOWN_AS_IS =
  /^(limit_exceeded|promotion_blocked|insufficient_balance|org_blocked|org_inactive|enrollment_incomplete|byok_\w+|ERR_(QUOTA_EXCEEDED|BILLING_THRESHOLD_EXCEEDED|FREE_MODEL_LIMIT))$/;

/** Looks through an error (and what it wraps) for a Gateway refusal: { type, message }. */
function gatewayRefusal(value: unknown, depth = 0): string | null {
  if (typeof value === "string" && depth < 3 && value.trimStart().startsWith("{")) {
    try {
      return gatewayRefusal(JSON.parse(value), depth + 1);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || depth > 4) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.type === "string" && typeof v.message === "string" && SHOWN_AS_IS.test(v.type)) return v.message;
  for (const inner of [v.error, v.data, v.responseBody, v.cause]) {
    const found = gatewayRefusal(inner, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * Logs the details on the server and returns a short plain message for the person.
 * Never returns provider response bodies, URLs with keys, request data or stack traces.
 */
function describe(model: ScanModel, error: unknown): string {
  const tryAgain = isGateway(model) ? "Try again, or use the quick scan." : "Try again in a moment.";
  if (error === TIMED_OUT) {
    console.warn(`[scan] ${model}: timed out`);
    return `The scanner didn't answer in time. ${tryAgain}`;
  }
  if (error === EMPTY) {
    console.warn(`[scan] ${model}: finished with no output`);
    return `The scanner sent back nothing. ${tryAgain}`;
  }
  if (error === TOO_LONG) {
    console.warn(`[scan] ${model}: stopped at the length limit`);
    return "The paper was too long; this is part of it.";
  }
  if (error === LEAKED) {
    console.warn(`[scan] ${model}: started thinking out loud instead of answering`);
    return `The scanner got confused. ${tryAgain}`;
  }
  const e = error as { statusCode?: number; message?: string; responseBody?: string; name?: string } | undefined;
  const status = typeof e?.statusCode === "number" ? e.statusCode : undefined;
  // Details stay in the server log. The request (image, headers) is deliberately not logged.
  console.warn(`[scan] ${model} error`, { name: e?.name, status, message: e?.message?.slice(0, 300), body: e?.responseBody?.slice(0, 500) });
  if (isGateway(model)) {
    const refusal = gatewayRefusal(error);
    if (refusal) {
      return refusal
        .replace(/\b(sk|pk)-[A-Za-z0-9_-]{8,}/g, "[removed]")
        .replace(/([?&](?:key|api_key|token)=)[^\s&]+/gi, "$1[removed]")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 500);
    }
  }
  if (status === 429) return `The scanner is busy right now. ${tryAgain}`;
  if (status === 401 || status === 403) return "The scanner isn't set up correctly on this server.";
  return `The scanner ran into a problem. ${tryAgain}`;
}
