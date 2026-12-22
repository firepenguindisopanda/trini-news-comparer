import { afterEach, beforeEach, expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());
vi.mock("axios", () => ({ default: { create: () => ({ post }), isAxiosError: () => false } }));
vi.mock("../../server/services/cache.js", () => ({
  checkRateLimit: async () => ({ allowed: true, remaining: 1, resetIn: 0 }),
}));
import { NvidiaNimsClient } from "./NvidiaNimsClient";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("retries when the model returns broken JSON", async () => {
  const body = (content: string) => ({ data: { choices: [{ message: { content } }] } });
  post.mockResolvedValueOnce(body('{"a":')).mockResolvedValueOnce(body('{"a":1}'));
  const call = new NvidiaNimsClient("k").chat({ model: "m", systemPrompt: "", userContent: "", requestId: "r", agent: "Test" });
  await vi.runAllTimersAsync();
  expect((await call).data).toEqual({ a: 1 });
  expect(post).toHaveBeenCalledTimes(2);
});

it("asks for structured output in the format current models accept", async () => {
  post.mockReset().mockResolvedValue({ data: { choices: [{ message: { content: "{}" } }] } });
  const schema = { type: "object" };
  await new NvidiaNimsClient("k").chat({
    model: "m", systemPrompt: "", userContent: "", requestId: "r", agent: "Test", responseSchema: schema,
  });
  const body = post.mock.calls[0][1];
  expect(body.response_format.json_schema.schema).toBe(schema);
  expect(body).not.toHaveProperty("nvext");
});
