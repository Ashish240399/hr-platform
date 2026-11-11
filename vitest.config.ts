import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Cheap scrypt parameters keep the suite fast; production uses 2^14.
    env: { PASSWORD_HASH_COST: "1024" },
  },
});
