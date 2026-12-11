import type { ModelOption } from "@openuidev/react-ui";

export const DEFAULT_MODEL = "google/gemini-4-hydrogen-free";

/** Model ids starting with this go to Nebius Token Factory instead of OpenUI Gateway. */
export const NEBIUS_PREFIX = "nebius/";

// Per-model { light, dark } logo pairs — the switcher swaps them by theme.
const logo = {
  anthropic: {
    light: <img src="/logos/anthropic-light.svg" alt="" />,
    dark: <img src="/logos/anthropic-dark.svg" alt="" />,
  },
  openai: {
    light: <img src="/logos/openai-light.svg" alt="" />,
    dark: <img src="/logos/openai-dark.svg" alt="" />,
  },
  google: {
    light: <img src="/logos/google-light.svg" alt="" />,
    dark: <img src="/logos/google-dark.svg" alt="" />,
  },
};

// The app's model menu, a curated subset of https://www.openui.com/cloud/gateway/models.
// `group` drives the dropdown sections, in this order.
export const MODEL_OPTIONS: ModelOption[] = [
  {
    id: "google/gemini-4-hydrogen-free",
    name: "Gemini 4 Hydrogen",
    group: "Included",
    badge: "Free",
    logo: logo.google,
  },
  {
    id: "google/gemini-4-neon-free",
    name: "Gemini 4 Neon",
    group: "Included",
    badge: "Free",
    logo: logo.google,
  },
  {
    id: "google/gemini-4-carbon-free",
    name: "Gemini 4 Carbon",
    group: "Included",
    badge: "Free",
    logo: logo.google,
  },

  // Nebius Token Factory (sponsor credits). These ids skip OpenUI Gateway and go straight
  // to Token Factory's OpenAI-compatible API; see the chat route. Needs NEBIUS_API_KEY.
  // All four read images. List all models: GET https://api.tokenfactory.nebius.com/v1/models?verbose=true
  {
    id: `${NEBIUS_PREFIX}deepseek-ai/DeepSeek-V4.1-Flash-1017-fast`,
    name: "DeepSeek V4.1 Flash (fast)",
    group: "Nebius",
    badge: "Credits",
    recommended: true,
  },
  {
    id: `${NEBIUS_PREFIX}deepseek-ai/DeepSeek-V4.1-Flash-1017`,
    name: "DeepSeek V4.1 Flash",
    group: "Nebius",
    badge: "Credits",
  },
  {
    id: `${NEBIUS_PREFIX}zai-org/GLM-5.3-Flash`,
    name: "GLM-5.3 Flash",
    group: "Nebius",
    badge: "Credits",
  },
  {
    id: `${NEBIUS_PREFIX}moonshotai/Kimi-K3.1-Pro`,
    name: "Kimi K3.1 Pro",
    group: "Nebius",
    badge: "Credits",
  },

  { id: "openai/gpt-6.2-astra", name: "GPT-6.2 Astra", group: "OpenAI", logo: logo.openai },
  { id: "openai/gpt-6.2-sol", name: "GPT-6.2 Sol", group: "OpenAI", logo: logo.openai },
  { id: "openai/gpt-6.1-terra", name: "GPT-6.1 Terra", group: "OpenAI", logo: logo.openai },
  { id: "openai/gpt-6.1-sol", name: "GPT-6.1 Sol", group: "OpenAI", logo: logo.openai },
  { id: "openai/gpt-6-luna", name: "GPT-6 Luna", group: "OpenAI", logo: logo.openai },
  { id: "openai/gpt-6-sol", name: "GPT-6 Sol", group: "OpenAI", logo: logo.openai },
  { id: "openai/gpt-6-astra", name: "GPT-6 Astra", group: "OpenAI", logo: logo.openai },

  {
    id: "anthropic/claude-haiku-5.5",
    name: "Claude Haiku 5.5",
    group: "Anthropic",
    logo: logo.anthropic,
  },
  {
    id: "anthropic/claude-sonnet-5.5",
    name: "Claude Sonnet 5.5",
    group: "Anthropic",
    logo: logo.anthropic,
  },
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    group: "Anthropic",
    logo: logo.anthropic,
  },
  {
    id: "anthropic/claude-opus-5",
    name: "Claude Opus 5",
    group: "Anthropic",
    logo: logo.anthropic,
  },
  {
    id: "anthropic/claude-sonnet-5",
    name: "Claude Sonnet 5",
    group: "Anthropic",
    logo: logo.anthropic,
  },

  { id: "google/gemini-4-neon", name: "Gemini 4 Neon", group: "Google", logo: logo.google },
  { id: "google/gemini-4-hydrogen", name: "Gemini 4 Hydrogen", group: "Google", logo: logo.google },
  { id: "google/gemini-4-carbon", name: "Gemini 4 Carbon", group: "Google", logo: logo.google },
  { id: "google/gemini-4-argon", name: "Gemini 4 Argon", group: "Google", logo: logo.google },
];

const MODEL_IDS = new Set(MODEL_OPTIONS.map((model) => model.id));

/** Absent → default; unknown → null (the route rejects it). */
export function resolveRequestedModel(model: unknown): string | null {
  if (model === undefined || model === null || model === "") return DEFAULT_MODEL;
  return typeof model === "string" && MODEL_IDS.has(model) ? model : null;
}
