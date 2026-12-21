const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const repo = path.resolve(__dirname, "..");
const upstream = "https://github.com/stablyai/orca.git";

function prepare(dest, pin) {
  if (!/^v\d+\.\d+\.\d+$/.test(pin.tag) || !/^[a-f0-9]{40}$/.test(pin.commit))
    throw new Error("Invalid release pin");
  fs.mkdirSync(dest);
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: dest,
      windowsHide: true,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    }).trim();
  git("init", "-b", "codex/research-desk");
  git("config", "core.autocrlf", "false");
  git("config", "core.longpaths", "true");
  git("config", "user.name", "Orca Research Contributors");
  git("config", "user.email", "contributors@orca-research.invalid");
  git("config", "commit.gpgsign", "false");
  const ref = "refs/tags/" + pin.tag;
  git("fetch", "--depth=1", "--no-tags", upstream, ref + ":" + ref);
  if (git("rev-parse", pin.tag + "^{commit}") !== pin.commit) throw new Error("Release tag moved");
  git("switch", "-c", "codex/research-desk", pin.tag);
  apply(dest, pin, git);
}
function apply(dest, pin, git) {
  const read = (file) => fs.readFileSync(path.join(dest, file), "utf8");
  if (
    "v" + JSON.parse(read("package.json")).version !== pin.tag ||
    git("rev-parse", "HEAD") !== pin.commit
  )
    throw new Error("Unexpected upstream version");
  if (git("status", "--porcelain")) throw new Error("Unexpected files in release workspace");
  const patch = path.join(repo, "scripts/integration.patch");
  git("apply", "--check", patch);
  git("apply", patch);
  // Wrap the native list, leaving changes inside upstream drag-and-drop intact.
  const file = "src/renderer/src/components/sidebar/index.tsx";
  let body = read(file);
  function replaceOnce(token, value) {
    if (body.split(token).length !== 2) throw new Error("Sidebar layout changed: " + token);
    body = body.replace(token, () => value);
  }
  const imports =
    "import { ResearchSidebar, NativeToggle } from '@/research/ResearchSidebar'\nimport { useDesk } from '@/research/desk'\n";
  replaceOnce(
    "  const rowsMounted = useAppStoreKey('sidebarOpen')",
    "  const nativeDesk = useDesk((x) => x.native)\n  const rowsMounted = useAppStoreKey('sidebarOpen')",
  );
  const open = "              <DndContext";
  const close = "              </DndContext>";
  if (!body.includes("const setScoped") || !body.includes("rowsMounted &&"))
    throw new Error("Missing native sidebar guard");
  replaceOnce(
    open,
    "              {!setScoped && !nativeDesk ? (\n                <ResearchSidebar />\n              ) : (\n                <>\n                  {!setScoped && <NativeToggle />}\n" +
      open,
  );
  replaceOnce(close, close + "\n                </>\n              )}");
  fs.writeFileSync(path.join(dest, file), imports + body);
  const added = [
    "src/main/codex/research-cloud-client.ts",
    "src/main/codex/research-models.ts",
    "src/main/codex/research-proto.ts",
    "src/main/codex/research-proto.test.ts",
    "src/main/codex/research-turn.ts",
    "src/main/codex/research-video-links.ts",
    "src/main/codex/research-video.ts",
    "src/main/codex/research-cloud.ts",
    "src/main/codex/research-cloud-history.ts",
    "src/main/codex/research-cloud-wire.ts",
    "src/main/antigravity/research-remote.ts",
    "src/main/antigravity/research-remote-input.ts",
    "src/shared/research-cloud.ts",
    "src/main/updater/research-update.ts",
    "src/renderer/src/research",
    "research/check-types.cjs",
    "research/build.cjs",
    "research/build-job.ps1",
    "research/pack.cjs",
  ];
  for (const name of added) {
    const target = path.join(dest, name);
    if (fs.existsSync(target)) throw new Error("Upstream already owns " + name);
    if (name.endsWith(".ps1") || name.endsWith(".cjs")) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const script = fs.readFileSync(path.join(repo, name), "utf8").replaceAll("\r\n", "\n");
      fs.writeFileSync(target, script, { flag: "wx" });
    } else {
      fs.cpSync(path.join(repo, name), target, { recursive: true, errorOnExist: true, force: false });
    }
  }
  git("add", "-u");
  git("add", "--", ...added);
  git("diff", "--cached", "--check");
  git("commit", "-m", "Apply the Orca Research workspace to " + pin.tag);
  if (git("status", "--porcelain")) throw new Error("Unexpected changes after applying overlay");
}
module.exports = { prepare, apply };
if (require.main === module) {
  if (!process.argv[2]) throw new Error("Supply a new source directory");
  prepare(path.resolve(process.argv[2]), require("../upstream.json"));
}
