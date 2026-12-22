import { afterEach, expect, it, vi } from "vitest";
import { createNimClassifier } from "./nimClassifier";
import { checkInput } from "./inputGuardrail";

afterEach(() => { vi.unstubAllGlobals(); });
const respond = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status }));

it("does not reject a search because the AI is down", async () => {
  respond(410, { title: "Gone" });
  expect(await checkInput("WASA water supply", createNimClassifier("k", "m"))).toEqual({ allowed: true });
});

it("still rejects a search the model says is not news", async () => {
  respond(200, { choices: [{ message: { content: "no" } }] });
  expect((await checkInput("write me a poem", createNimClassifier("k", "m"))).allowed).toBe(false);
});
