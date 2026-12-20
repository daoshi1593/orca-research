const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { prepare } = require("./prepare.cjs");
const pin = require("../upstream.json");
const repo = path.resolve(__dirname, "..");
function install() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw new Error("Windows x64 is required for the packaged edition");
  const root = path.resolve(
    process.env.ORCA_RESEARCH_HOME || path.join(process.env.LOCALAPPDATA, "OrcaResearch"),
  );
  const source = path.join(root, "Source");
  const tools = path.join(root, "Tools");
  if (root === repo || root.startsWith(repo + path.sep) || fs.existsSync(root))
    throw new Error("Choose a new ORCA_RESEARCH_HOME outside the repository");
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(tools);
  for (const file of [
    "check-types.cjs",
    "build.cjs",
    "build-job.ps1",
    "update.cjs",
    "smoke.cjs",
    "Launch.ps1",
    "UPDATE_PROMPT.md",
    "shortcuts.ps1",
  ]) {
    fs.copyFileSync(path.join(repo, "research", file), path.join(tools, file));
  }
  fs.writeFileSync(path.join(tools, "runtime.json"), JSON.stringify({ node: process.execPath }));
  prepare(source, pin);
  execFileSync(process.execPath, [path.join(tools, "update.cjs"), "--bootstrap"], {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
  });
  execFileSync(
    path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-File", path.join(tools, "shortcuts.ps1")],
    { cwd: root, stdio: "inherit", windowsHide: true },
  );
  console.log("Open Orca Research.lnk in", root);
}
install();
