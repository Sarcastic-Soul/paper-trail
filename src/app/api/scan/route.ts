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
 * Kimi K3.1 Pro (Nebius, thinking off) is the default: first control in 2.4–3.4 s, good boxes once
 * frames are padded to 1000×1000 (it answers in pixels; see src/paper/image.ts).
 * Gemini 4 Hydrogen through OpenUI Gateway has the most exact boxes but takes 6–10 s with "minimal"
 * reasoning (Gateway refuses "none"); it is the "careful scan" and the fallback.
 * Also tested and dropped (Dec 11): Qwen3.8-27B (scrambled boxes, empty answers), Nemotron 3.5
 * Super VL (hung for minutes), GLM-5.3 Flash (30–60 s).
 */
const MODELS = {
  "kimi-k3.1-pro": { make: () => viaNebius("moonshotai/Kimi-K3.1-Pro"), key: "NEBIUS_API_KEY" },
  "gemini-4-hydrogen": { make: () => viaGateway("google/gemini-4-hydrogen-free"), key: "THESYS_API_KEY" },
  "gemini-4-neon": { make: () => viaGateway("google/gemini-4-neon-free"), key: "THESYS_API_KEY" },
} satisfies Record<string, { make: () => LanguageModel; key: string }>;
type ScanModel = keyof typeof MODELS;
const FALLBACK: Partial<Record<ScanModel, ScanModel>> = { "kimi-k3.1-pro": "gemini-4-hydrogen", "gemini-4-hydrogen": "gemini-4-neon" };
const isGateway = (m: ScanModel) => MODELS[m].key === "THESYS_API_KEY";
const configured = (m: ScanModel) => Boolean(process.env[MODELS[m].key]);

/** The requested model, or the first configured one after it in the fallback chain. */
function firstConfigured(m: ScanModel | undefined): ScanModel | null {
  for (let c: ScanModel | undefined = m; c; c = FALLBACK[c]) if (configured(c)) return c;
  return null;
}

// A small per-visitor limit so a public link can't burn through the model credits.
// In memory, so it is per server instance: enough to stop a runaway loop, not a determined attacker.
const WINDOW_MS = 10 * 60_000;
const MAX_SCANS_PER_WINDOW = 40;
const recent = new Map<string, number[]>();
function overLimit(req: Request): boolean {
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const now = Date.now();
  const times = (recent.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.clear();
  return times.length > MAX_SCANS_PER_WINDOW;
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

export async function POST(req: Request) {
  const { image, model = "kimi-k3.1-pro", command } = (await req.json().catch(() => ({}))) as {
    image?: string;
    model?: ScanModel;
    /** What the person said while pointing the camera, e.g. "split this 3 ways". Optional. */
    command?: string;
  };
  if (command !== undefined && (typeof command !== "string" || command.length > 500)) {
    return new Response("command must be a string of at most 500 characters", { status: 400 });
  }
  if (typeof image !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) {
    return new Response("image must be a JPEG, PNG or WebP data URL", { status: 400 });
  }
  if (image.length > MAX_IMAGE_CHARS) return new Response("image is too large", { status: 413 });
  if (!(model in MODELS)) return new Response(`model must be one of ${Object.keys(MODELS).join(", ")}`, { status: 400 });
  const start = firstConfigured(model);
  if (!start) {
    return new Response("Scanning isn't set up on this server yet (no model API key). The samples still work offline.", {
      status: 503,
    });
  }
  if (overLimit(req)) return new Response("That's a lot of scans in a few minutes. Wait a little and try again.", { status: 429 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let current: ScanModel | null = start;
      while (current) {
        const { wrote, error } = await generate(current, image, command?.trim(), req.signal, (t) =>
          controller.enqueue(encoder.encode(t)),
        );
        if (!error) break;
        // Fall back only if nothing reached the client yet; otherwise the program would be mixed.
        const next: ScanModel | null = wrote ? null : firstConfigured(FALLBACK[current]);
        if (!next) {
          controller.enqueue(encoder.encode(`\n// ERROR: ${error}`));
          break;
        }
        console.warn(`[scan] ${current} failed (${error}); trying ${next}`);
        current = next;
      }
      controller.close();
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
): Promise<{ wrote: boolean; error?: string }> {
  let wrote = false;
  // Stops the model when it starts over or runs on (Kimi sometimes rewrites the whole program).
  const stop = new AbortController();
  try {
    const result = streamText({
      model: MODELS[model].make(),
      system,
      temperature: 0.2,
      // Gateway refuses "none"; Nebius models get thinking turned off in the fetch wrapper instead.
      ...(isGateway(model) ? { reasoning: "minimal" as const } : {}),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      abortSignal: AbortSignal.any([signal, stop.signal]),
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
    const emit = (line: string) => {
      if (/^\s*```/.test(line) || (!line.trim() && !statements)) return true; // code fences, leading blank lines
      if (!statements && !PROGRAM_START.test(line)) {
        leaked = true;
        return false;
      }
      if (/^\s*root\s*=/.test(line) && ++roots > 1) return false;
      if (line.trim() && ++statements > MAX_STATEMENTS) return false;
      write(line);
      wrote = true;
      return true;
    };
    // fullStream, not textStream: provider errors (e.g. a 400 or 429) arrive as parts, not throws.
    for await (const part of result.fullStream) {
      if (part.type === "error") return { wrote, error: describe(part.error) };
      if (part.type !== "text-delta" || !part.text) continue;
      pending += part.text;
      for (let nl = pending.indexOf("\n"); nl >= 0; nl = pending.indexOf("\n")) {
        const line = pending.slice(0, nl + 1);
        pending = pending.slice(nl + 1);
        if (!emit(line)) {
          stop.abort();
          return leaked ? { wrote, error: "the model started thinking out loud instead of answering" } : { wrote };
        }
      }
    }
    if (pending) emit(pending);
    return { wrote };
  } catch (error) {
    if (stop.signal.aborted && !signal.aborted) return { wrote };
    return { wrote, error: describe(error) };
  }
}

function describe(error: unknown): string {
  const e = error as { responseBody?: string; message?: string };
  return (e?.responseBody || e?.message || String(error)).slice(0, 500);
}
