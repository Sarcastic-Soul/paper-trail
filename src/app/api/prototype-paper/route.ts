// PROTOTYPE (throwaway): photo of a recipe -> streamed OpenUI Lang for the Paper Trail library.
import spec from "@/app/prototype-paper/spec.json";
import { createOpenAI } from "@ai-sdk/openai";
import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import { streamText } from "ai";

export const runtime = "nodejs";

const { promptOptions, ...library } = spec;
// Full local prompt for every provider: it teaches $bindings and @Round, which the
// Cloud config block does not carry for custom libraries.
const system = generateSystemPrompt({ library: library as LibrarySpec, promptOptions });

const gateway = createOpenAI({ baseURL: "https://api.thesys.dev/v1", apiKey: process.env.THESYS_API_KEY });

// Same thinking-off trick as the chat route (see the comment there).
const withoutThinking: typeof fetch = (input, init) => {
  if (typeof init?.body === "string") {
    const body = JSON.parse(init.body);
    body.chat_template_kwargs = { thinking: false, enable_thinking: false };
    init = { ...init, body: JSON.stringify(body) };
  }
  return fetch(input, init);
};
const nebius = createOpenAI({
  name: "nebius",
  baseURL: process.env.NEBIUS_BASE_URL || "https://api.tokenfactory.nebius.com/v1",
  apiKey: process.env.NEBIUS_API_KEY,
  fetch: withoutThinking,
});

const MODELS: Record<string, () => ReturnType<typeof gateway.chat>> = {
  "gemini-4-hydrogen-free": () => gateway.chat("google/gemini-4-hydrogen-free"),
  "gemini-4-neon-free": () => gateway.chat("google/gemini-4-neon-free"),
  "deepseek-v4.1-flash-fast": () => nebius.chat("deepseek-ai/DeepSeek-V4.1-Flash-1017-fast"),
  "kimi-k3.1-pro": () => nebius.chat("moonshotai/Kimi-K3.1-Pro"),
  "qwen3.8-27b": () => nebius.chat("Qwen/Qwen3.8-27B"),
};

export async function POST(req: Request) {
  const { image, model, reasoning } = (await req.json()) as { image?: string; model?: string; reasoning?: string };
  if (!image?.startsWith("data:image/")) return new Response("image must be a data URL", { status: 400 });
  const pick = MODELS[model ?? ""];
  if (!pick) return new Response(`model must be one of ${Object.keys(MODELS).join(", ")}`, { status: 400 });

  const result = streamText({
    model: pick(),
    system,
    temperature: 0.2,
    // Gateway (Gemini) thinks by default (~45 s); "minimal" took ~10 s with the same boxes, "none" is refused; Nebius models already have thinking off.
    ...(model?.startsWith("gemini") ? { reasoning: (reasoning ?? "minimal") as "none" | "minimal" | "low" } : {}),
    abortSignal: req.signal,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", image },
          { type: "text", text: "Here is the photo. Write the overlay program." },
        ],
      },
    ],
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        // fullStream, not textStream: provider errors (e.g. a 400) arrive as parts, not throws.
        for await (const part of result.fullStream) {
          if (part.type === "text-delta") controller.enqueue(encoder.encode(part.text));
          if (part.type === "error") controller.enqueue(encoder.encode(`\n// ERROR: ${(part.error as { responseBody?: string })?.responseBody || (part.error as Error)?.message || String(part.error)}`));
        }
      } catch (error) {
        controller.enqueue(encoder.encode(`\n// ERROR: ${(error as Error).message}`));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
