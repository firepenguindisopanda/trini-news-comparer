import { expect, it } from "vitest";
import { resolveModels } from "./models";
import { chatCompletionsUrl } from "./nimApi";

it("prefers a role's own model, then NVIDIA_MODEL", () => {
  const models = resolveModels({ NVIDIA_MODEL: "all", NVIDIA_VERIFIER_MODEL: "checker" });
  expect(models.verifierModel).toBe("checker");
  expect(models.synthesizerModel).toBe("all");
});

it("rewrites a failed comparison with a different model, or there would be no second try", () => {
  const models = resolveModels({});
  expect(models.fallbackSynthesizerModel).not.toBe(models.synthesizerModel);
});

it("builds the endpoint from NVIDIA_BASE_URL", () => {
  expect(chatCompletionsUrl({ NVIDIA_BASE_URL: "https://x/v1/" })).toBe("https://x/v1/chat/completions");
});
