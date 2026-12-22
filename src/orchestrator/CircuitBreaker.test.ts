import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CircuitBreaker, CircuitBreakerOpenError, CircuitState } from "./CircuitBreaker";

const fail = () => Promise.reject(new Error("down"));
const ok = () => Promise.resolve("ok");

describe("CircuitBreaker", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  async function openBreaker() {
    const breaker = new CircuitBreaker("test", { failureThreshold: 3, successThreshold: 2, timeout: 1000 });
    for (let i = 0; i < 3; i++) await expect(breaker.call(fail)).rejects.toThrow("down");
    return breaker;
  }

  it("fails fast while open", async () => {
    const breaker = await openBreaker();
    await expect(breaker.call(ok)).rejects.toBeInstanceOf(CircuitBreakerOpenError);
  });

  it("recovers after a failed probe", async () => {
    const breaker = await openBreaker();
    vi.advanceTimersByTime(1001);
    await expect(breaker.call(fail)).rejects.toThrow("down");
    vi.advanceTimersByTime(1001);
    await expect(breaker.call(ok)).resolves.toBe("ok");
    await expect(breaker.call(ok)).resolves.toBe("ok");
    expect(breaker.getState()).toBe(CircuitState.CLOSED);
  });

  it("can recover from a second outage", async () => {
    const breaker = await openBreaker();
    for (let outage = 0; outage < 2; outage++) {
      vi.advanceTimersByTime(1001);
      await breaker.call(ok);
      await breaker.call(ok);
      expect(breaker.getState()).toBe(CircuitState.CLOSED);
      for (let i = 0; i < 3; i++) await expect(breaker.call(fail)).rejects.toThrow("down");
    }
  });
});
