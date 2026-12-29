// github.ts: the repository a review reads, and its files at the reviewed
// commit, from GitHub's public API and raw file host.
//
// Only a public GitHub repository is taken (https://github.com/<owner>/<repo>),
// because the review's Environment admits only GitHub. A branch, or the
// default branch, is resolved to its commit before the review starts, so the
// conversation clones exactly the commit the page later reads its files at.
// A file is read at that commit from raw.githubusercontent.com, capped in size
// and in count, since the agent names the files and the server fetches them.

import type { ReviewedRepo } from "../review/model.js";

/** The largest file the page reads, in bytes. */
export const MAX_FILE_BYTES = 1024 * 1024;
/** The most files one review's sources may name. */
export const MAX_FILES = 50;

/** A refusal to show the person as it is: what was wrong with what they asked for. */
export class RepoRefused extends Error {}

export type Fetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<Response>;

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

/** The repository a link names; refused unless it is a github.com repository's address. */
export function parseRepoUrl(input: string): { owner: string; name: string; url: string } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new RepoRefused("Give a GitHub repository's address, such as https://github.com/owner/repo.");
  }
  const parts = url.pathname.replace(/\/+$/, "").replace(/\.git$/, "").split("/").filter((p) => p !== "");
  const [owner, name] = parts;
  if (url.protocol !== "https:" || url.hostname !== "github.com" || url.search !== "" || parts.length !== 2 || !owner || !name) {
    throw new RepoRefused("Only a GitHub repository's address is taken: https://github.com/owner/repo.");
  }
  if (!NAME.test(owner) || !NAME.test(name) || name === "." || name === "..") throw new RepoRefused("That is not a GitHub repository's name.");
  return { owner, name, url: `https://github.com/${owner}/${name}` };
}

const API_HEADERS = { accept: "application/vnd.github+json", "user-agent": "design-review" };

async function apiJson(fetchFn: Fetch, path: string): Promise<Record<string, unknown>> {
  const res = await fetchFn(`https://api.github.com${path}`, { headers: API_HEADERS });
  if (res.status === 404) throw new RepoRefused("GitHub has no such public repository, branch or commit.");
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path}`);
  return (await res.json()) as Record<string, unknown>;
}

/** The repository at the commit `ref` names (a branch, a tag or a commit), or at its default branch's head. */
export async function resolveRepo(fetchFn: Fetch, input: string, ref?: string): Promise<ReviewedRepo> {
  const { owner, name, url } = parseRepoUrl(input);
  let wanted = (ref ?? "").trim();
  if (wanted === "") {
    const repo = await apiJson(fetchFn, `/repos/${owner}/${name}`);
    if (typeof repo.default_branch !== "string") throw new Error("GitHub named no default branch");
    wanted = repo.default_branch;
  }
  if (!/^[A-Za-z0-9._/-]{1,200}$/.test(wanted) || wanted.split("/").includes("..")) throw new RepoRefused("That is not a branch, tag or commit.");
  const commit = await apiJson(fetchFn, `/repos/${owner}/${name}/commits/${wanted.split("/").map(encodeURIComponent).join("/")}`);
  if (typeof commit.sha !== "string" || !/^[0-9a-f]{40}$/.test(commit.sha)) throw new Error("GitHub named no commit");
  return { url, owner, name, commit: commit.sha };
}

/** One file's text at the repository's commit; undefined when it is not there or is too large. */
export async function fetchFile(fetchFn: Fetch, repo: ReviewedRepo, path: string): Promise<string | undefined> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const res = await fetchFn(`https://raw.githubusercontent.com/${repo.owner}/${repo.name}/${repo.commit}/${encoded}`, {
    headers: { "user-agent": "design-review" },
  });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path}`);
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > MAX_FILE_BYTES) return undefined;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_FILE_BYTES) return undefined;
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}
