// github.test.ts: only a GitHub repository's address is taken; a branch, or
// the default branch, becomes the commit the review clones; a file is read at
// that commit, and a missing or oversized one is not.

import { describe, expect, it } from "vitest";
import { fetchFile, MAX_FILE_BYTES, parseRepoUrl, RepoRefused, resolveRepo, type Fetch } from "../server/github.js";

const SHA = "d55d05cd8a637affe7670aba552a1177cab03736";

function fakeFetch(routes: Record<string, () => Response>): { fetch: Fetch; urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    fetch: async (url) => {
      urls.push(url);
      return routes[url]?.() ?? new Response("not found", { status: 404 });
    },
  };
}

describe("parseRepoUrl", () => {
  it("takes a GitHub repository's address, with or without .git or a trailing slash", () => {
    for (const input of ["https://github.com/stigmer/design-drift-sample", "https://github.com/stigmer/design-drift-sample.git", " https://github.com/stigmer/design-drift-sample/ "]) {
      expect(parseRepoUrl(input)).toEqual({ owner: "stigmer", name: "design-drift-sample", url: "https://github.com/stigmer/design-drift-sample" });
    }
  });

  it("refuses another host, another scheme, a deeper path, a query, and no address", () => {
    for (const input of ["https://gitlab.com/a/b", "http://github.com/a/b", "https://github.com/a/b/tree/main", "https://github.com/a/b?x=1", "https://github.com/a", "a/b", "https://github.com/a/.."]) {
      expect(() => parseRepoUrl(input), input).toThrow(RepoRefused);
    }
  });
});

describe("resolveRepo", () => {
  it("resolves the default branch's head when no ref is given", async () => {
    const { fetch, urls } = fakeFetch({
      "https://api.github.com/repos/stigmer/design-drift-sample": () => Response.json({ default_branch: "main" }),
      "https://api.github.com/repos/stigmer/design-drift-sample/commits/main": () => Response.json({ sha: SHA }),
    });
    expect(await resolveRepo(fetch, "https://github.com/stigmer/design-drift-sample")).toEqual({
      url: "https://github.com/stigmer/design-drift-sample",
      owner: "stigmer",
      name: "design-drift-sample",
      commit: SHA,
    });
    expect(urls).toHaveLength(2);
  });

  it("resolves a commit or a branch given, and refuses one GitHub does not have", async () => {
    const { fetch } = fakeFetch({
      [`https://api.github.com/repos/stigmer/design-drift-sample/commits/${SHA.slice(0, 7)}`]: () => Response.json({ sha: SHA }),
    });
    expect((await resolveRepo(fetch, "https://github.com/stigmer/design-drift-sample", SHA.slice(0, 7))).commit).toBe(SHA);
    await expect(resolveRepo(fetch, "https://github.com/stigmer/design-drift-sample", "nope")).rejects.toThrow(RepoRefused);
    await expect(resolveRepo(fetch, "https://github.com/stigmer/design-drift-sample", "../x")).rejects.toThrow(RepoRefused);
  });
});

describe("fetchFile", () => {
  const repo = { url: "https://github.com/o/r", owner: "o", name: "r", commit: SHA };

  it("reads a file at the commit, and undefined for one that is not there", async () => {
    const { fetch, urls } = fakeFetch({ [`https://raw.githubusercontent.com/o/r/${SHA}/src/a%20b.tsx`]: () => new Response("\uFEFFhello\r\n") });
    expect(await fetchFile(fetch, repo, "src/a b.tsx")).toBe("\uFEFFhello\r\n");
    expect(await fetchFile(fetch, repo, "src/missing.tsx")).toBeUndefined();
    expect(urls[0]).toBe(`https://raw.githubusercontent.com/o/r/${SHA}/src/a%20b.tsx`);
  });

  it("leaves out a file larger than the cap", async () => {
    const { fetch } = fakeFetch({ [`https://raw.githubusercontent.com/o/r/${SHA}/big.css`]: () => new Response("x".repeat(MAX_FILE_BYTES + 1)) });
    expect(await fetchFile(fetch, repo, "big.css")).toBeUndefined();
  });
});
