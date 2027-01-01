import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig } from "vitest/config";

const require = createRequire(import.meta.url);
const betterAuthDir = path.dirname(require.resolve("better-auth"));
const betterAuthZodPkgPath = require.resolve("zod/package.json", {
  paths: [betterAuthDir],
});
const betterAuthZodDir = path.dirname(betterAuthZodPkgPath);
const betterAuthZodPkg = require(betterAuthZodPkgPath) as {
  exports?: Record<string, string | { import?: string; default?: string }>;
};

function resolveZodSubpath(subpath: string): string | null {
  const entry = betterAuthZodPkg.exports?.[subpath];
  const target = typeof entry === "string" ? entry : (entry?.import ?? entry?.default ?? undefined);
  if (!target) {
    return subpath === "." ? path.join(betterAuthZodDir, "index.js") : null;
  }
  return path.resolve(betterAuthZodDir, target);
}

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
          (source === "zod" || source.startsWith("zod/")) &&
          importer &&
          /[\\/]node_modules[\\/](?:better-auth|@better-auth|better-call)[\\/]/.test(importer)
        ) {
          const subpath = source === "zod" ? "." : `./${source.slice("zod/".length)}`;
          return resolveZodSubpath(subpath);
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
