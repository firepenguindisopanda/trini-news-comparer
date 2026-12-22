/**
 * Model selection for the pipeline, configurable through environment variables.
 *
 * NVIDIA retires hosted models regularly, and its public list includes models
 * that some accounts cannot call. HTTP 404 or 410 means: pick another one.
 */

/** Fast model for the high-volume steps. */
const SMALL = "nvidia/nemotron-3.5-lightning-30b-a3b";
/** Picks relevant headlines and writes the comparison. */
const MEDIUM = "nvidia/nemotron-3.5-super-vl-120b-a12b";
/** Checks the comparison, and rewrites it if the first attempt fails. */
const LARGE = "nvidia/nemotron-3-ultra-550b-a55b";

export interface ModelConfig {
  expanderModel: string;
  matcherModel: string;
  analystModel: string;
  synthesizerModel: string;
  fallbackSynthesizerModel: string;
  verifierModel: string;
  guardrailModel: string;
}

export function resolveModels(env: Record<string, string | undefined>): ModelConfig {
  // NVIDIA_MODEL changes every role at once; the per-role variables win over it.
  const all = env.NVIDIA_MODEL;
  return {
    expanderModel: env.NVIDIA_EXPANDER_MODEL || all || SMALL,
    matcherModel: env.NVIDIA_MATCHER_MODEL || all || MEDIUM,
    analystModel: env.NVIDIA_ANALYST_MODEL || all || SMALL,
    synthesizerModel: env.NVIDIA_SYNTHESIZER_MODEL || all || MEDIUM,
    fallbackSynthesizerModel: env.NVIDIA_FALLBACK_SYNTHESIZER_MODEL || all || LARGE,
    verifierModel: env.NVIDIA_VERIFIER_MODEL || all || LARGE,
    guardrailModel: env.NVIDIA_GUARDRAIL_MODEL || all || SMALL,
  };
}
