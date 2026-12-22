import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Never send traces from tests, even if the shell has tracing on.
    env: { LANGSMITH_TRACING: "false" },
  },
});
