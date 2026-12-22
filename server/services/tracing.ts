/**
 * LangSmith tracing. Active only when LANGSMITH_TRACING=true; otherwise the
 * wrapped functions run unchanged. Everything passed to or returned from a
 * wrapped function is sent to LangSmith, so never pass credentials through one.
 */

import { traceable } from "langsmith/traceable";

/** Body of a chat completion request. */
export interface ModelRequest {
  model: string;
  [field: string]: unknown;
}

interface ChatResponse {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

/** Trace one model call, including token usage. */
export function traceModelCall<T extends ChatResponse>(
  name: string,
  body: ModelRequest,
  send: (body: ModelRequest) => Promise<T>,
): Promise<T> {
  return traceable(send, {
    name,
    run_type: "llm",
    metadata: { ls_provider: "nvidia", ls_model_name: body.model, ls_model_type: "chat" },
    processOutputs: (output) => {
      const { choices, usage } = output as ChatResponse;
      return {
        choices,
        usage_metadata: {
          input_tokens: usage?.prompt_tokens ?? 0,
          output_tokens: usage?.completion_tokens ?? 0,
          total_tokens: usage?.total_tokens ?? 0,
        },
      };
    },
  })(body) as Promise<T>;
}

/** Trace a whole comparison; model calls made inside appear as its children. */
export function traceComparison<T>(topic: string, sessionId: string, run: () => Promise<T>): Promise<T> {
  return traceable(async (_input: { topic: string }) => run(), {
    name: "compare-news",
    run_type: "chain",
    metadata: { sessionId },
  })({ topic }) as Promise<T>;
}
