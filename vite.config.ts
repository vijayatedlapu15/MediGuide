import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

function betterAuthZodV4Plugin(): Plugin {
  const require = createRequire(import.meta.url);
  const betterAuthDir = path.dirname(require.resolve("better-auth"));
  const betterAuthZodPkgPath = require.resolve("zod/package.json", {
    paths: [betterAuthDir],
  });
  const betterAuthZodDir = path.dirname(betterAuthZodPkgPath);
  const betterAuthZodPkg = require(betterAuthZodPkgPath) as {
    exports?: Record<string, string | { import?: string; default?: string }>;
  };

  const resolveZodSubpath = (subpath: string): string | null => {
    const entry = betterAuthZodPkg.exports?.[subpath];
    const target =
      typeof entry === "string" ? entry : (entry?.import ?? entry?.default ?? undefined);
    if (!target) {
      return subpath === "." ? path.join(betterAuthZodDir, "index.js") : null;
    }
    return path.resolve(betterAuthZodDir, target);
  };

  return {
    name: "better-auth-zod-v4",
    enforce: "pre",
    resolveId(source, importer) {
      if (
        (source === "zod" || source.startsWith("zod/")) &&
        importer &&
        /[\\/]node_modules[\\/](?:better-auth|@better-auth|better-call)[\\/]/.test(importer)
      ) {
        const subpath = source === "zod" ? "." : `./${source.slice("zod/".length)}`;
        const resolved = resolveZodSubpath(subpath);
        if (resolved) {
          return { id: resolved, external: false };
        }
      }
      return null;
    },
  };
}

export default defineConfig({
  server: {
    port: 3000,
  },
  plugins: [
    betterAuthZodV4Plugin(),
    tsConfigPaths({
      projects: ["./tsconfig.json"],
    }),
    tailwindcss(),
    tanstackStart({
      server: {
        entry: "server",
      },
    }),
    nitro(),
    viteReact(),
  ],
});
