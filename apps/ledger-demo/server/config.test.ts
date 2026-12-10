/**
 * The presenter's console link: an explicit address wins, an `api.` address gives its `app.` twin,
 * and anything else gives no link rather than a guess.
 */
import { describe, expect, it } from "vitest";
import { consoleUrlFor } from "./config.js";

describe("consoleUrlFor", () => {
  it("turns the API's api. address into the console's app. address", () => {
    expect(consoleUrlFor("https://api.demo.stigmer.ai")).toBe("https://app.demo.stigmer.ai/");
    expect(consoleUrlFor("https://api.stigmer.ai")).toBe("https://app.stigmer.ai/");
  });

  it("takes STIGMER_CONSOLE_URL over the derived address", () => {
    expect(consoleUrlFor("https://api.demo.stigmer.ai", "https://console.example.test/")).toBe("https://console.example.test/");
  });

  it("gives no link for an address it cannot read the console from", () => {
    expect(consoleUrlFor("http://localhost:7234")).toBeUndefined();
    expect(consoleUrlFor("not a url")).toBeUndefined();
  });
});
