import librarySpec from "@/generated/spec.json";
import { createOpenAI } from "@ai-sdk/openai";
import { generateSystemPrompt } from "@openuidev/lang-core";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";

import { requiredEnv } from "@/lib/env";
import { storeTurn } from "@/lib/history";
import { NEBIUS_PREFIX, resolveRequestedModel } from "@/lib/models";
import { ownsThread } from "@/lib/openui";
import { appTools } from "@/lib/tools";

// The generated spec carries the library and its prompt options; generateSystemPrompt takes them separately.
const { promptOptions, ...library } = librarySpec;

export const runtime = "nodejs";

const apiKey = requiredEnv("THESYS_API_KEY");
const openai = createOpenAI({ baseURL: "https://api.thesys.dev/v1", apiKey });

/**
 * Token Factory passes vLLM's `chat_template_kwargs` through to the model's chat template.
 * Turning thinking off took DeepSeek V4.1 Flash from ~5.8 s to ~1.5 s on a small answer
 * (`reasoning_effort: "low"` barely helped). DeepSeek/GLM read `thinking`, Qwen reads
 * `enable_thinking`; templates ignore keys they don't use. Set NEBIUS_THINKING=true to keep it.
 */
const withoutThinking: typeof fetch = (input, init) => {
  if (typeof init?.body === "string") {
    const body = JSON.parse(init.body);
    body.chat_template_kwargs = { thinking: false, enable_thinking: false, ...body.chat_template_kwargs };
    init = { ...init, body: JSON.stringify(body) };
  }
  return fetch(input, init);
};

// Nebius Token Factory: OpenAI-compatible, called directly (Gateway BYOK covers only
// OpenAI/Anthropic/Google). These requests skip Gateway's in-stream OpenUI Lang autofix,
// and Gateway can't expand the Cloud config block, so they get the full local prompt.
const nebius = process.env.NEBIUS_API_KEY
  ? createOpenAI({
      name: "nebius",
      baseURL: process.env.NEBIUS_BASE_URL || "https://api.tokenfactory.nebius.com/v1",
      apiKey: process.env.NEBIUS_API_KEY,
      fetch: process.env.NEBIUS_THINKING === "true" ? undefined : withoutThinking,
    })
  : null;

const cloudPrompt = generateSystemPrompt({ cloud: true, library, promptOptions });
const localPrompt = generateSystemPrompt({ library, promptOptions });

export async function POST(req: Request) {
  const {
    messages,
    threadId,
    model: requestedModel,
  } = (await req.json()) as {
    messages?: UIMessage[];
    threadId?: string;
    model?: unknown;
  };

  if (!Array.isArray(messages) || messages.length === 0) {
    return badRequest("messages must be a non-empty UIMessage[]");
  }

  if (typeof threadId !== "string" || !threadId.trim()) {
    return badRequest("threadId is required");
  }

  if (!(await ownsThread(threadId, req.signal))) {
    return Response.json({ error: { message: "Thread not found" } }, { status: 404 });
  }

  const model = resolveRequestedModel(requestedModel);
  if (!model) {
    return badRequest("model is not available in this agent");
  }

  const modelMessages = await convertToModelMessages(messages);
  const question = modelMessages.at(-1);
  if (question?.role !== "user") {
    return badRequest("messages must end with a user message");
  }

  const isNebius = model.startsWith(NEBIUS_PREFIX);
  if (isNebius && !nebius) {
    return badRequest("NEBIUS_API_KEY is not set on the server; add it to .env to use Nebius models");
  }

  const result = streamText({
    model: isNebius ? nebius!.chat(model.slice(NEBIUS_PREFIX.length)) : openai.chat(model),
    system: isNebius ? localPrompt : cloudPrompt,
    messages: modelMessages,
    tools: appTools,
    stopWhen: stepCountIs(5),
    // Gateway maps this for every provider; Nebius models may reject reasoning_effort.
    ...(isNebius ? {} : { reasoning: "low" as const }),
    abortSignal: req.signal,
    // Save the completed turn so OpenUI Cloud storage can reload the thread.
    // Only the new user message and this turn's replies; never the replayed history.
    onEnd: async ({ responseMessages }) => {
      try {
        await storeTurn(threadId, [question, ...responseMessages]);
      } catch (error) {
        console.error("Failed to save the turn to OpenUI Cloud:", error);
      }
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}

function badRequest(message: string): Response {
  return Response.json({ error: { message } }, { status: 400 });
}
