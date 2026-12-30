// setup.ts: `npm run setup` puts the design reviewer on a Stigmer organization.
//
// Three steps, each idempotent, so a second run changes nothing: push the
// plugin (`plugin/`, its version is its manifest's), then apply the
// Environment and the Agent (`stigmer/`; applying an unchanged Agent records
// no version). An admin's key is needed: only admins install plugins and
// create Environments. The organization itself, its model key and the API key
// are a person's to make in the console; this never creates them.

import { appDir, requireEnv, runCli } from "./stigmer-cli.js";

requireEnv();

const steps: { what: string; args: string[] }[] = [
  {
    what: "the design-review plugin",
    args: ["push", "plugin", `${appDir}plugin`, "--visibility", "org", "-m", "design-enforce skill and the review's command hook"],
  },
  { what: "the Environment and the Agent", args: ["apply", "-f", `${appDir}stigmer`] },
];

for (const step of steps) {
  console.log(`\n== ${step.what}`);
  const code = runCli(step.args);
  if (code !== 0) {
    console.error(`Setup stopped: ${step.what} failed (exit ${code}).`);
    process.exit(code);
  }
}
console.log("\nThe design reviewer is set up.");
