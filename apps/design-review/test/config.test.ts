// config.test.ts: the server reads the scripts' three variables, turns the
// CLI's host:port into the SDK's URL, names the console it can be sure of,
// and refuses to start without what it needs.

import { describe, expect, it } from "vitest";
import { consoleUrlFor, loadConfig, stigmerUrlFor } from "../server/config.js";

const env = { STIGMER_SERVER_ADDRESS: "api.demo.stigmer.ai:443", STIGMER_ORG: "design-review", STIGMER_API_KEY: "k" };

describe("stigmerUrlFor", () => {
  it("is https for port 443 or none, http for another port, and keeps a full URL", () => {
    expect(stigmerUrlFor("api.demo.stigmer.ai:443")).toBe("https://api.demo.stigmer.ai");
    expect(stigmerUrlFor("api.stigmer.ai")).toBe("https://api.stigmer.ai");
    expect(stigmerUrlFor("localhost:7234")).toBe("http://localhost:7234");
    expect(stigmerUrlFor("https://api.stigmer.ai/")).toBe("https://api.stigmer.ai");
  });
});

describe("consoleUrlFor", () => {
  it("turns api. into app., takes an explicit address, and names none it cannot be sure of", () => {
    expect(consoleUrlFor("https://api.demo.stigmer.ai")).toBe("https://app.demo.stigmer.ai");
    expect(consoleUrlFor("https://api.demo.stigmer.ai", "https://console.example/")).toBe("https://console.example");
    expect(consoleUrlFor("http://localhost:7234")).toBeUndefined();
  });
});

describe("loadConfig", () => {
  it("reads the three variables, and 5173 unless PORT says otherwise", () => {
    expect(loadConfig(env)).toEqual({
      stigmerUrl: "https://api.demo.stigmer.ai",
      consoleUrl: "https://app.demo.stigmer.ai",
      org: "design-review",
      apiKey: "k",
      port: 5173,
    });
    expect(loadConfig({ ...env, PORT: "3001" }).port).toBe(3001);
  });

  it("names every missing variable, and a port that is not one", () => {
    expect(() => loadConfig({ STIGMER_ORG: "x" })).toThrow("Set STIGMER_SERVER_ADDRESS, STIGMER_API_KEY:");
    expect(() => loadConfig({ ...env, PORT: "http" })).toThrow('PORT must be a port number, not "http".');
  });
});
