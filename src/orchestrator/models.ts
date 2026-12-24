/**
 * Model selection for the pipeline, configurable through environment variables.
 *
 * NVIDIA retires hosted models regularly, and its public list includes models
 * that some accounts cannot call. HTTP 404 or 410 means: pick another one.
 */

/** Fast model for the high-volume steps. Also rewrites the comparison if MEDIUM's attempt fails. */
const SMALL = "nvidia/nemotron-3.5-lightning-30b-a3b";
/** Picks relevant headlines, writes the comparison and checks it. */
const MEDIUM = "nvidia/nemotron-3.5-super-vl-120b-a12b";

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
    fallbackSynthesizerModel: env.NVIDIA_FALLBACK_SYNTHESIZER_MODEL || all || SMALL,
    verifierModel: env.NVIDIA_VERIFIER_MODEL || all || MEDIUM,
    guardrailModel: env.NVIDIA_GUARDRAIL_MODEL || all || SMALL,
  };
}
