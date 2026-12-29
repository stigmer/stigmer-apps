// manifest.test.ts: the committed Agent is what `npm run manifest` makes, its
// instructions carry the contract's schema, and the Environment installs the
// checker at the version the skill names.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { reviewJsonSchema } from "../contract/review.js";
import { AGENT_SLUG, ENVIRONMENT_SLUG, MAX_COST_USD, MODEL, manifestPath, PLUGIN_SLUG, renderAgentManifest } from "../scripts/manifest.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("stigmer/design-reviewer.yaml", () => {
  const committed = readFileSync(manifestPath, "utf8");
  const agent = parse(committed) as {
    metadata: { slug: string };
    spec: {
      instructions: string;
      environment_ref: { slug: string };
      plugins: { slug: string }[];
      tools: string[];
      harness: string;
      computer: string;
      run_config: { model_name: string; max_cost_usd: number };
    };
  };

  it("is what npm run manifest makes", () => {
    expect(committed).toBe(renderAgentManifest());
  });

  it("carries the contract's JSON Schema in its instructions", () => {
    expect(agent.spec.instructions).toContain(reviewJsonSchema());
  });

  it("names the exact check the plugin's hook allows", () => {
    expect(agent.spec.instructions).toContain("`dwic-audit --json --no-baseline --no-telemetry`");
  });

  it("runs on a computer in the design-review Environment, with the plugin, the model and the cap", () => {
    expect(agent.metadata.slug).toBe(AGENT_SLUG);
    expect(agent.spec.computer).toBe("COMPUTER_REQUIRED");
    expect(agent.spec.environment_ref.slug).toBe(ENVIRONMENT_SLUG);
    expect(agent.spec.plugins.map((p) => p.slug)).toEqual([PLUGIN_SLUG]);
    expect(agent.spec.harness).toBe("HARNESS_STIGMER");
    expect(agent.spec.run_config).toEqual({ model_name: MODEL, max_cost_usd: MAX_COST_USD });
    expect(agent.spec.tools).toContain("Bash");
  });
});

describe("stigmer/environment.yaml", () => {
  const env = parse(read("../stigmer/environment.yaml")) as {
    metadata: { slug: string };
    spec: { networking: { type: string; allowed_hosts: string[]; allow_package_managers: boolean }; packages: { npm: string[] } };
  };

  it("installs the checker at the version the skill names", () => {
    const pinned = /npx (dwic-audit@[0-9A-Za-z.+-]+)/.exec(read("../plugin/skills/design-enforce/SKILL.md"))?.[1];
    expect(pinned).toBe("dwic-audit@1.0.0-alpha.13");
    expect(env.spec.packages.npm).toEqual([pinned]);
  });

  it("limits the network to GitHub, with the registries the packages need", () => {
    expect(env.metadata.slug).toBe(ENVIRONMENT_SLUG);
    expect(env.spec.networking).toEqual({ type: "limited", allowed_hosts: ["github.com", "api.github.com"], allow_package_managers: true });
  });
});

describe("plugin/.claude-plugin/plugin.json", () => {
  it("names the plugin the Agent lists", () => {
    const plugin = JSON.parse(read("../plugin/.claude-plugin/plugin.json")) as { name: string; version: string };
    expect(plugin.name).toBe(PLUGIN_SLUG);
    expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
