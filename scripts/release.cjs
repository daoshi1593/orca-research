// Resolve the tag from the public upstream, never from a fork or an event argument.
const { execFileSync } = require("node:child_process");
const { appendFileSync } = require("node:fs");
const current = require("../upstream.json");
const release = JSON.parse(
  execFileSync("gh", ["api", "repos/stablyai/orca/releases/latest"], { encoding: "utf8" }),
);
const tag = release.tag_name;
const stable = /^v\d+\.\d+\.\d+$/;
if (release.draft || release.prerelease || !stable.test(tag) || !stable.test(current.tag))
  throw new Error("Unexpected stable release");
const ref = "refs/tags/" + tag;
const refs = new Map(
  execFileSync(
    "git",
    ["ls-remote", "--exit-code", "https://github.com/stablyai/orca.git", ref, ref + "^{}"],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .map((line) => {
      const [sha, name] = line.trim().split(/\s+/);
      return [name, sha];
    }),
);
const commit = refs.get(ref + "^{}") || refs.get(ref);
if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("Invalid commit");
if (current.tag === tag && current.commit !== commit) throw new Error("Upstream tag moved");
const parts = tag.slice(1).split(".").map(Number);
const delta = current.tag
  .slice(1)
  .split(".")
  .map((n, i) => parts[i] - Number(n))
  .find((n) => n !== 0);
if (delta < 0) throw new Error("Refusing to downgrade");
const changed = Boolean(delta);
console.log(tag, commit, changed ? "New version" : "Already current");
if (process.env.GITHUB_OUTPUT)
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    "tag=" + tag + "\ncommit=" + commit + "\nchanged=" + changed + "\n",
  );
