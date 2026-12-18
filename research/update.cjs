// Windows updater. This controller runs outside the merge workspace.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const { join } = path;
// Windows PowerShell 5.1 must load its own signing modules even when launched by pwsh 7.
delete process.env.PSModulePath;
const root = path.dirname(__dirname);
const live = join(root, "Source");
const bootstrap = process.argv.includes("--bootstrap");
const curl = join(process.env.SystemRoot, "System32/curl.exe");
function binary(name, extra = []) {
  const dirs = process.env.PATH.split(path.delimiter).filter(path.isAbsolute);
  const match = [...extra, ...dirs.map((d) => join(d, name))].find(
    (p) => p && path.isAbsolute(p) && fs.existsSync(p),
  );
  if (!match) throw new Error("Missing " + name + " on PATH");
  return match;
}
function getRelease(which) {
  try {
    return JSON.parse(
      run(binary("gh.exe"), [
        "api",
        "--hostname",
        "github.com",
        "repos/stablyai/orca/releases/" + which,
      ]),
    );
  } catch {
    // Public downloads work without gh unless GitHub's anonymous quota is exhausted.
  }
  return JSON.parse(
    run(curl, [
      "-fsSL",
      "--proto",
      "=https",
      "--retry",
      "3",
      "https://api.github.com/repos/stablyai/orca/releases/" + which,
    ]),
  );
}
const branch = "codex/research-desk";
const official = "https://github.com/stablyai/orca";
const preflight = process.argv.includes("--preflight");
const stamp = new Date().toISOString().replace(/\D/g, "");
const dir = join(root, preflight ? "checks" : "updates", stamp);
const src = bootstrap ? live : join(dir, "src");
const gitExe = binary("git.exe");
const ps = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
const pnpm = binary("pnpm.exe", [
  process.env.ORCA_RESEARCH_PNPM,
  join(process.env.APPDATA, "npm/node_modules/pnpm/pnpm.exe"),
]);
const active = join(root, "active.json");
const lock = join(root, preflight ? "check.lock" : "update.lock");
const status = join(root, preflight ? "check.json" : "status.json");
const read = (p) => fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "");
const json = (p) => JSON.parse(read(p));
function save(p, data) {
  const tmp = p + "." + stamp;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, p);
}
function check(test, message) {
  if (!test) throw new Error(message);
}
function acquire() {
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    const pid = Number(read(lock));
    try {
      process.kill(pid, 0);
    } catch (err) {
      if (err.code === "ESRCH") {
        fs.renameSync(lock, lock + "." + stamp);
        fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
        return;
      }
      throw err;
    }
    throw new Error("另一个更新正在运行");
  }
}
let stage = "准备更新";
function progress(message, busy = true) {
  stage = message;
  console.log(message);
  save(status, { pid: process.pid, message, busy, dir });
  fs.appendFileSync(join(dir, "update.log"), new Date().toISOString() + " " + message + "\n");
}
function run(command, args, cwd = dir, options = {}) {
  const { allowed = [0], input, timeout = 600000, stream = false } = options;
  const log = fs.openSync(join(dir, "update.log"), "a");
  try {
    fs.writeSync(log, "\n" + path.basename(command) + " " + args.join(" ") + "\n");
    const env = { ...process.env };
    if (path.basename(command).toLowerCase() !== "gh.exe") {
      for (const name of Object.keys(env)) {
        if (/TOKEN|PASSWORD|SECRET|API_KEY|SSH_AUTH_SOCK/i.test(name)) delete env[name];
      }
    }
    const result = spawnSync(command, args, {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      timeout,
      input,
      env: {
        ...env,
        GOMEMLIMIT: "14GiB",
        GOMAXPROCS: "4",
        GIT_TERMINAL_PROMPT: "0",
        NODE_OPTIONS: "--max-old-space-size=8192",
      },
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["pipe", stream ? log : "pipe", log],
    });
    if (result.error) throw result.error;
    if (!allowed.includes(result.status)) {
      if (result.stdout) fs.writeSync(log, result.stdout);
      throw new Error(path.basename(command) + " 退出码 " + result.status);
    }
    return result.stdout || "";
  } finally {
    fs.closeSync(log);
  }
}
const git = (cwd, ...args) => run(gitExe, args, cwd).trim();
const local = (...args) => git(live, ...args);
const work = (...args) => git(src, ...args);
function validateLive() {
  check(
    local("branch", "--show-current") === branch && !local("status", "--porcelain"),
    "请先保存研究版源码改动",
  );
  return local("rev-parse", "HEAD");
}
function newer(current, next) {
  for (let i = 0; i < 3; i++) {
    const n = Number(next.slice(1).split(".")[i]) - Number(current.slice(1).split(".")[i]);
    if (n) return n > 0;
  }
  return false;
}
function prepare(from, to, head) {
  progress("隔离合并 " + from + " → " + to);
  git(
    dir,
    "clone",
    "--no-checkout",
    "--no-hardlinks",
    "--single-branch",
    "--branch",
    branch,
    live,
    src,
  );
  check(work("rev-parse", "HEAD") === head, "源码发生变化");
  work("config", "user.name", "Orca Research Contributors");
  work("config", "user.email", "contributors@orca-research.invalid");
  const ref = "refs/tags/" + to;
  work("fetch", "--no-tags", "--depth=1", official + ".git", ref + ":" + ref);
  const upstream = work("rev-parse", to + "^{commit}");
  check(
    "v" + JSON.parse(work("show", to + ":package.json")).version === to,
    "官方标签与源码版本不一致",
  );
  const base = local("rev-parse", from + "^{commit}");
  work("merge-base", "--is-ancestor", base, "HEAD");
  const fields = run(
    gitExe,
    ["merge-tree", "--write-tree", "--name-only", "-z", "--merge-base=" + base, "HEAD", upstream],
    src,
    { allowed: [0, 1] },
  ).split("\0");
  const tree = fields.shift();
  const conflicts = fields.slice(0, fields.indexOf(""));
  check(/^[0-9a-f]{40}$/.test(tree), "合并树无效");
  for (const file of conflicts) {
    check(
      /^src\/[\w./-]+\.(tsx?|css)$/.test(file) &&
        !file.includes("..") &&
        work("show", tree + ":" + file).includes("<<<<<<< "),
      "需要人工检查的冲突 " + file,
    );
  }
  work("read-tree", "--reset", "-u", tree);
  const prompt = read(join(__dirname, "UPDATE_PROMPT.md"))
    .replaceAll("{{FROM}}", from)
    .replaceAll("{{TO}}", to)
    .replaceAll("{{HEAD}}", head)
    .replaceAll("{{CONFLICTS}}", conflicts.join("\n") || "无");
  fs.writeFileSync(join(dir, "prompt.md"), prompt);
  let location = "";
  try {
    location = run(ps, [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "(Get-AppxPackage OpenAI.Codex | Select-Object -First 1).InstallLocation",
    ]).trim();
  } catch {
    // Windows installations without the Store module can still use PATH.
  }
  const codex = binary("codex.exe", [
    process.env.ORCA_RESEARCH_CODEX,
    location && join(location, "app/resources/codex.exe"),
  ]);
  check(path.isAbsolute(codex) && fs.existsSync(codex), "未找到 Codex 桌面版 CLI");
  run(codex, ["exec", "--help"]);
  return { conflicts, tree, upstream, prompt, codex };
}
function review(plan, head) {
  progress("Codex 审查兼容性 · " + plan.conflicts.length + " 个冲突文件");
  const report = join(dir, "codex-result.txt");
  run(
    plan.codex,
    [
      "exec",
      "--ephemeral",
      "--ignore-user-config",
      "--sandbox",
      "workspace-write",
      "-C",
      src,
      "-o",
      report,
      "-",
    ],
    src,
    { input: plan.prompt, stream: true, timeout: 2400000 },
  );
  check(read(report).trim().split(/\r?\n/).pop() === "READY", "Codex 未通过审查，请查看报告");
  check(
    work("rev-parse", "HEAD") === head &&
      work("write-tree") === plan.tree &&
      !work("ls-files", "--others", "--exclude-standard"),
    "审查越界，已停止",
  );
  const touched = work("diff", "--name-only", "--no-renames").split("\n").filter(Boolean);
  check(
    touched.every((f) => plan.conflicts.includes(f)) &&
      plan.conflicts.every((f) => touched.includes(f)),
    "冲突文件范围不符",
  );
  for (const f of touched) {
    check(
      fs.lstatSync(join(src, f)).isFile() &&
        !/^(<<<<<<< |=======|>>>>>>> )/m.test(read(join(src, f))),
      "冲突尚未解决",
    );
  }
  if (touched.length) {
    work("diff", "--check");
    work("add", "-u", "--", ...touched);
  }
  for (const [file, key] of Object.entries({
    "src/renderer/src/components/sidebar/index.tsx": "ResearchSidebar",
    "src/renderer/src/app-shell/AppWorkspaceShell.tsx": "ResearchDesk",
    "src/renderer/src/research/ResearchSidebar.tsx": "<ResearchUpdate",
    "src/main/updater/lifecycle/main-window-updater.ts": "isResearchBuild()",
    "src/main/updater/updater-service.ts": "unsupported-install",
  }))
    check(read(join(src, file)).includes(key), "研究版入口缺失 " + file);
  return work("write-tree");
}

function runtime(asset, to) {
  const url = official + "/releases/download/" + to + "/orca-windows-setup.exe";
  check(
    asset?.browser_download_url === url && /^sha256:[a-f0-9]{64}$/.test(asset.digest),
    "缺少可信安装包散列值",
  );
  progress("下载并核验官方运行时 " + to);
  const cache = join(root, "cache");
  fs.mkdirSync(cache, { recursive: true });
  const installer = join(cache, asset.digest.slice(7) + ".exe");
  const download = join(dir, "download.exe");
  const file = fs.existsSync(installer) ? installer : download;
  if (file === download)
    run(join(process.env.SystemRoot, "System32/curl.exe"), [
      "-fsSL",
      "--proto",
      "=https",
      "--retry",
      "3",
      "-o",
      file,
      url,
    ]);
  check(
    fs.statSync(file).size === asset.size &&
      "sha256:" + crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") ===
        asset.digest,
    "安装包校验失败",
  );
  const verify =
    "$s=Get-AuthenticodeSignature -LiteralPath '" +
    file.replaceAll("'", "''") +
    "';if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch '^CN=(SignPath Foundation|Lovecast Inc\\. d/b/a Stably AI),'){throw 'Publisher verification failed'}";
  run(ps, ["-NoProfile", "-NonInteractive", "-Command", verify]);
  if (file === download) fs.renameSync(file, installer);
  const zip = binary("7z.exe", [join(process.env.ProgramFiles, "7-Zip", "7z.exe")]);
  run(zip, ["e", "-y", "-o" + dir, installer, "$PLUGINSDIR\\app-64.7z"]);
  run(zip, ["x", "-y", "-o" + join(dir, "App"), join(dir, "app-64.7z")], dir, { stream: true });
  check(fs.existsSync(join(dir, "App/resources/app.asar")), "运行时提取失败");
}
function build(conflicts) {
  const options = { stream: true, timeout: 1800000 };
  progress("安装锁定依赖并构建");
  run(pnpm, ["install", "--ignore-scripts", "--frozen-lockfile"], src, options);
  run(pnpm, ["run", "build:electron-vite"], src, options);
  progress("检查更新入口与冲突文件");
  run(
    process.execPath,
    [
      "node_modules/oxlint/bin/oxlint",
      "--format",
      "unix",
      "src/main/updater/research-update.ts",
      "src/main/updater/updater-service.ts",
      "src/main/updater/lifecycle/main-window-updater.ts",
      "src/main/updater/lifecycle/updater-ipc-handlers.ts",
      "src/preload/api/updater/updater-api.ts",
      "src/preload/api/updater/updater-bridge.ts",
      "src/renderer/src/research/ResearchUpdate.tsx",
      "src/renderer/src/research/ResearchSidebar.tsx",
      ...conflicts.filter((f) => /\.tsx?$/.test(f)),
    ],
    src,
    options,
  );
  progress("检查界面类型");
  run(
    process.execPath,
    [
      "config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs",
      "--project=config/tsconfig.tc.web.json",
      "--compiler=native",
    ],
    src,
    options,
  );
  progress("打包并在独立资料目录验证启动");
  fs.writeFileSync(join(dir, ".research-stage"), "1", { flag: "wx" });
  run(process.execPath, ["research/pack.cjs", dir], src, options);
  run(process.execPath, [join(__dirname, "smoke.cjs"), dir, src], src, {
    stream: true,
    timeout: 240000,
  });
}
function publish(head, tree, upstream, to, prior) {
  check(
    work("write-tree") === tree &&
      !work("status", "--porcelain")
        .split("\n")
        .some((l) => l.startsWith("??")),
    "构建产生意外文件",
  );
  work("diff", "--exit-code");
  const commit = work(
    "commit-tree",
    tree,
    "-p",
    head,
    "-p",
    upstream,
    "-m",
    "Integrate Orca " + to + " with Research workspace",
  );
  work("update-ref", "refs/heads/" + branch, commit, head);
  check(validateLive() === head && read(active) === prior, "当前版本已变化，保留候选版本供检查");
  const current = JSON.parse(prior);
  const next = {
    current: join(dir, "App/Orca.exe"),
    previous: current.current,
    version: to,
    commit,
    previousVersion: current.version,
    previousCommit: current.commit,
  };
  save(join(dir, "candidate.json"), next);
  const ref = "refs/tags/" + to;
  local("fetch", "--update-shallow", "--no-tags", src, "refs/heads/" + branch, ref + ":" + ref);
  check(
    local("rev-parse", to + "^{commit}") === upstream && validateLive() === head,
    "本地基线发生变化",
  );
  local("merge", "--ff-only", commit);
  check(validateLive() === commit, "源码同步失败");
  save(active, next);
}
function main() {
  progress("检查官方稳定版");
  const head = validateLive();
  const from = "v" + json(join(live, "package.json")).version;
  if (bootstrap) {
    check(!fs.existsSync(active) && /^v\d+\.\d+\.\d+$/.test(from), "Expected a fresh installation");
    const release = getRelease("tags/" + from);
    check(!release.draft && !release.prerelease && release.tag_name === from, "Release mismatch");
    runtime(
      release.assets.find((a) => a.name === "orca-windows-setup.exe"),
      from,
    );
    build([]);
    check(validateLive() === head, "Source changed while building");
    save(active, {
      current: join(dir, "App/Orca.exe"),
      version: from,
      commit: head,
      previous: null,
      previousVersion: null,
      previousCommit: null,
    });
    progress(from + " 安装完成", false);
    return;
  }
  const prior = read(active);
  const current = JSON.parse(prior);
  const rolledBack = current.previousVersion === from && current.version !== from;
  check(current.version === from || rolledBack, "源码与启动版本不一致，请检查当前版本");
  const release = getRelease("latest");
  const to = release.tag_name;
  check(
    !release.draft &&
      !release.prerelease &&
      /^v\d+\.\d+\.\d+$/.test(to) &&
      /^v\d+\.\d+\.\d+$/.test(from),
    "官方版本信息异常",
  );
  if (!newer(from, to)) {
    progress(
      rolledBack
        ? "已回退到 " + current.version + "，等待比 " + from + " 更新的版本"
        : from + " 已是最新稳定版",
      false,
    );
    return;
  }
  const plan = prepare(from, to, head);
  runtime(
    release.assets.find((a) => a.name === "orca-windows-setup.exe"),
    to,
  );
  if (preflight) {
    progress("预检完成，未调用模型。冲突文件 " + plan.conflicts.length, false);
    return;
  }
  const tree = review(plan, head);
  build(plan.conflicts);
  progress("保存已验证的版本");
  publish(head, tree, plan.upstream, to, prior);
  progress(to + " 已就绪，完全退出后重开生效", false);
}
function start() {
  check(
    path.basename(__dirname) === "Tools" && fs.existsSync(join(__dirname, "runtime.json")),
    "Run scripts/install.cjs first",
  );
  fs.mkdirSync(dir, { recursive: true });
  try {
    acquire();
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
    return;
  }
  try {
    main();
  } catch (e) {
    fs.appendFileSync(join(dir, "update.log"), String(e.stack) + "\n");
    progress(stage + "失败 · " + String(e.message).slice(0, 90), false);
    process.exitCode = 1;
  } finally {
    fs.unlinkSync(lock);
  }
}
start();
console.log("日志目录 " + dir);
if (process.argv.includes("--console") && process.stdin.isTTY) {
  console.log("按回车关闭");
  process.stdin.once("data", () => process.exit(process.exitCode || 0));
}
