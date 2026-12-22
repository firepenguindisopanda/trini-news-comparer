/**
 * One-word classifier backed by NVIDIA NIMs, shared by the input and output
 * guardrails.
 *
 * Throws when the API fails, so an outage is never mistaken for a verdict.
 */

import { chatCompletionsUrl, NO_THINKING } from "../../src/orchestrator/nimApi.js";
import { traceModelCall } from "./tracing.js";

const TIMEOUT_MS = 15_000;

export type Classifier = (prompt: string) => Promise<string>;

interface ClassifierResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

export function createNimClassifier(apiKey: string, model: string): Classifier {
  const send = async (body: object): Promise<ClassifierResponse> => {
    const response = await fetch(chatCompletionsUrl(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Classifier model "${model}" returned HTTP ${response.status}`);
    }
    return (await response.json()) as ClassifierResponse;
  };

  return async (prompt) => {
    const json = await traceModelCall("Guardrail", {
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.1,
      max_tokens: 10,
      ...NO_THINKING,
    }, send);
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error(`Classifier model "${model}" returned no answer`);
    return content;
  };
}
