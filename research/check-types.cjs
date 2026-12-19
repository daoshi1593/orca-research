// Check the overlay against the actual upstream projects, one program at a time.
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const requireSource = require("node:module").createRequire(path.resolve("package.json"));
const { API } = requireSource("typescript/unstable/sync");
const tag = "v" + requireSource("./package.json").version;
if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error("Invalid upstream version");
const changed = execFileSync("git", [
  "diff", "--name-only", "--diff-filter=ACMRT", "-z", tag, "--", "src"
], { encoding: "utf8" }).split("\0").filter((f) => /\.tsx?$/.test(f));
if (!changed.some((f) => f.endsWith("/ResearchDesk.tsx"))) throw new Error("Missing overlay");

function check(configName, files) {
  if (!files.length) return;
  const config = path.resolve("config", configName);
  const api = new API({ cwd: process.cwd() });
  try {
    const snapshot = api.updateSnapshot({ openProjects: [config] });
    const program = snapshot.getProject(config).program;
    const available = new Set(program.getSourceFileNames().map((f) => path.resolve(f).toLowerCase()));
    // Global diagnostics force a full upstream compiler pass. CI runs that separately.
    const errors = [...program.getConfigFileParsingDiagnostics()];
    for (const name of files) {
      const file = path.resolve(name);
      if (!available.has(file.toLowerCase())) throw new Error("Outside project: " + name);
      errors.push(...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file));
    }
    for (const d of errors) console.error(d.fileName, d.pos, "TS" + d.code, d.text);
    if (errors.length) throw new Error("Type check failed for " + configName);
    console.log(configName, files.length, "overlay files checked");
  } finally {
    api.close();
  }
}
check("tsconfig.node.json", changed.filter((f) => /^src\/(main|shared)\//.test(f)));
check("tsconfig.tc.web.json", changed.filter((f) => !f.startsWith("src/main/")));
