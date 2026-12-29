/** The contract's, the plugin's and the scripts' tests: plain Node, no live calls. */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
