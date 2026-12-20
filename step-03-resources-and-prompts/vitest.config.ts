import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

// Runs the tests inside the real Workers runtime (workerd), using cloudflare.config.ts.
export default defineConfig({
  plugins: [cloudflareTest({ config: true })],
});
