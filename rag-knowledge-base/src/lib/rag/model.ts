import { createOpenAI, openai } from "@ai-sdk/openai";
import {
  defaultSettingsMiddleware,
  wrapLanguageModel,
  type LanguageModel,
} from "ai";
import { MAX_HISTORY_CHARS } from "@/lib/chat/sanitize";
import { CHAT_MODEL } from "@/lib/rag/prompt";

// Why: the answer generator is swappable by env so a self-hosted, fine-tuned
// model (vLLM or any OpenAI-compatible server) can replace the hosted default
// (CHAT_MODEL in prompt.ts) with zero changes to the route or the UI. Four
// traps this module exists to avoid:
//
//   1. `openai("id")` in @ai-sdk/openai v4 targets the Responses API
//      (/v1/responses). Self-hosted servers implement Chat Completions, so the
//      custom path must go through `.chat()` or every request 404s.
//   2. OPENAI_BASE_URL is NOT the switch. Both @ai-sdk/openai and the official
//      `openai` SDK (src/lib/openai.ts, used for embeddings) read it, so
//      setting it would redirect embedding calls to the chat server and break
//      retrieval. The switch is the dedicated CHAT_* variables below.
//   3. createOpenAI() falls back to OPENAI_API_KEY when no apiKey is passed —
//      which would send the real OpenAI key to a third-party host. The custom
//      path therefore ALWAYS passes an explicit key, a placeholder if needed.
//   4. The hosted default is a reasoning model. Left alone it reasons at
//      effort "medium", and @ai-sdk/openai then silently DROPS the pinned
//      temperature (a call warning, no error) while reasoning tokens eat into
//      the output cap. getChatModel therefore bakes reasoning effort "none"
//      into the default model, so no call site can forget it.
//
// Env:
//   CHAT_BASE_URL            e.g. http://localhost:8000/v1 (must include /v1).
//                            Unset → the OpenAI default, CHAT_MODEL.
//   CHAT_MODEL_ID            required with CHAT_BASE_URL; the served model name.
//   CHAT_API_KEY             optional bearer token for the custom server.
//   CHAT_MAX_HISTORY_CHARS   optional tighter history budget for small-context
//                            models (see sanitizeChatMessages).

export const CUSTOM_PROVIDER_NAME = "rag-custom";

// Why: "none" is the only effort at which the hosted default accepts
// `temperature` (per OpenAI's docs and the capability table shipped in
// @ai-sdk/openai), and with no reasoning tokens the whole CHAT_MAX_OUTPUT_TOKENS
// budget goes to the visible answer. It also keeps the hosted model comparable
// with the self-hosted one, which does not reason either.
export const OPENAI_REASONING_EFFORT = "none";
const PLACEHOLDER_API_KEY = "not-needed";

type Env = Record<string, string | undefined>;

export type ChatModelConfig =
  | { provider: "openai"; modelId: string; maxHistoryChars: number }
  | {
      provider: "custom";
      modelId: string;
      baseURL: string;
      apiKey: string;
      maxHistoryChars: number;
    };

// Why: distinct class so the route can log a precise "fix your env" message
// instead of a generic chat failure.
export class ChatModelConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatModelConfigError";
  }
}

/**
 * Pure env → config mapping (no provider is constructed), so every branch is
 * unit-testable. Resolved per request rather than at module scope because
 * process.env is only reliably populated at request time in Next 16 — the same
 * reason src/lib/openai.ts builds its client lazily.
 */
export function resolveChatModelConfig(env: Env = process.env): ChatModelConfig {
  const maxHistoryChars = parseHistoryBudget(env.CHAT_MAX_HISTORY_CHARS);

  const baseURL = env.CHAT_BASE_URL?.trim();
  if (!baseURL) {
    return { provider: "openai", modelId: CHAT_MODEL, maxHistoryChars };
  }

  let parsed: URL;
  try {
    parsed = new URL(baseURL);
  } catch {
    throw new ChatModelConfigError("CHAT_BASE_URL is not a valid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ChatModelConfigError("CHAT_BASE_URL must be an http(s) URL");
  }

  const modelId = env.CHAT_MODEL_ID?.trim();
  if (!modelId) {
    throw new ChatModelConfigError(
      "CHAT_MODEL_ID is required when CHAT_BASE_URL is set",
    );
  }

  return {
    provider: "custom",
    modelId,
    baseURL,
    apiKey: env.CHAT_API_KEY?.trim() || PLACEHOLDER_API_KEY,
    maxHistoryChars,
  };
}

function parseHistoryBudget(raw: string | undefined): number {
  const value = raw?.trim();
  if (!value) return MAX_HISTORY_CHARS;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new ChatModelConfigError(
      "CHAT_MAX_HISTORY_CHARS must be a positive integer",
    );
  }
  return Math.min(n, MAX_HISTORY_CHARS);
}

/**
 * Build the AI SDK model for a resolved config. Callers pass the pinned
 * sampling (CHAT_TEMPERATURE, CHAT_MAX_OUTPUT_TOKENS) to streamText themselves;
 * the provider-specific setting that makes it take effect lives here.
 */
export function getChatModel(
  config: ChatModelConfig = resolveChatModelConfig(),
): LanguageModel {
  if (config.provider === "openai") {
    // Why: a model-level default rather than a `providerOptions` argument at
    // each streamText call, so the route and the eval scripts get it without
    // knowing which provider they are talking to. The custom path below is
    // deliberately left unwrapped: vLLM must not receive a reasoning field.
    return wrapLanguageModel({
      model: openai(config.modelId),
      middleware: defaultSettingsMiddleware({
        settings: {
          providerOptions: {
            openai: { reasoningEffort: OPENAI_REASONING_EFFORT },
          },
        },
      }),
    });
  }

  const provider = createOpenAI({
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    name: CUSTOM_PROVIDER_NAME,
  });
  return provider.chat(config.modelId);
}
