import { afterEach, expect, it, vi } from "vitest";
import { requireAdmin } from "./requireAdmin";

function call(authorization?: string) {
  const next = vi.fn();
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  requireAdmin({ headers: { authorization } } as never, res as never, next);
  return { allowed: next.mock.calls.length === 1, status: res.status.mock.lastCall?.[0] };
}
afterEach(() => { vi.unstubAllEnvs(); });

it("lets in only the right key", () => {
  vi.stubEnv("ADMIN_KEY", "s3cret");
  expect(call("Bearer s3cret")).toEqual({ allowed: true, status: undefined });
  for (const wrong of ["Bearer nope", "s3cret", "", undefined]) expect(call(wrong)).toEqual({ allowed: false, status: 401 });
});

it("lets nobody in when no key is set", () => {
  vi.stubEnv("ADMIN_KEY", "");
  expect(call("Bearer ").allowed).toBe(false);
  expect(call("Bearer undefined").allowed).toBe(false);
});
