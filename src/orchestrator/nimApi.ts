/** Settings shared by every NVIDIA NIM chat request. */

const DEFAULT_BASE_URL = "https://integrate.api.nvidia.com/v1";

export function chatCompletionsUrl(env: Record<string, string | undefined> = process.env): string {
  return `${(env.NVIDIA_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "")}/chat/completions`;
}

/**
 * Turns off the hidden reasoning step. With it on, replies took up to 35 s and
 * one-word answers came back empty because reasoning used the token limit.
 */
export const NO_THINKING = { chat_template_kwargs: { enable_thinking: false } };
