import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig } from "vitest/config";

const require = createRequire(import.meta.url);
const betterAuthDir = path.dirname(require.resolve("better-auth"));
const betterAuthZodPkgPath = require.resolve("zod/package.json", {
  paths: [betterAuthDir],
});
const betterAuthZodDir = path.dirname(betterAuthZodPkgPath);

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
  plugins: [
    {
      name: "better-auth-zod-v4-test",
      enforce: "pre",
      resolveId(source, importer) {
        if (
          source === "zod" &&
          importer &&
          /[\\/]node_modules[\\/](?:better-auth|@better-auth|better-call)[\\/]/.test(importer)
        ) {
          return path.join(betterAuthZodDir, "index.js");
        }
        return null;
      },
    },
  ],
  test: {
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
