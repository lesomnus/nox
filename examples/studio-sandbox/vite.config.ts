import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5198,
    // The server in the page counts in shared memory, which browsers give only to such pages.
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
    // With VITE_BACKEND=http the pages talk to a real server instead.
    proxy: { "/api": process.env.API_ADDR ?? "http://localhost:8080" },
  },
});
