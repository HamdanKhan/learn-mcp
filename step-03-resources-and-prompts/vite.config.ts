import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// cf builds the Worker with Vite. The Cloudflare plugin (2.0) reads
// cloudflare.config.ts for the Worker's name, entry point and bindings.
export default defineConfig({
  plugins: [cloudflare()],
});
