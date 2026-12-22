import { expect, it } from "vitest";
import { redisCredentials } from "./redisConfig";

it("accepts Upstash's names and the older project names", () => {
  const expected = { url: "u", token: "t" };
  expect(redisCredentials({ UPSTASH_REDIS_REST_URL: "u", UPSTASH_REDIS_REST_TOKEN: "t" })).toEqual(expected);
  expect(redisCredentials({ UPSTASH_REDIS_URL: "u", UPSTASH_REDIS_TOKEN: "t" })).toEqual(expected);
  expect(redisCredentials({ UPSTASH_REDIS_REST_URL: "u" })).toBeNull();
});
