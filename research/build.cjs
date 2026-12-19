const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const MiB = 1024 * 1024;

function budget(free, requested = "6144") {
  const max = Number(requested);
  if (!Number.isInteger(max) || max < 512 || max > 6144)
    throw new Error("BUILD_MAX_MIB must be between 512 and 6144");
  const limit = Math.min(max, Math.floor(free / MiB) - 6144);
  if (limit < Math.min(2048, max)) throw new Error("Low available memory. Build deferred.");
  return limit;
}

function bounded(command, args, options = {}) {
  if (process.platform !== "win32") throw new Error("Windows Job Objects required");
  const env = options.env ?? process.env;
  const limit = budget(os.freemem(), env.BUILD_MAX_MIB);
  const shell = path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  return spawnSync(shell, [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-File", path.join(__dirname, "build-job.ps1")
  ], {
    ...options, windowsHide: true,
    env: {
      ...env, BUILD_JOB_NODE: process.execPath, BUILD_JOB_ARGS: JSON.stringify([command, ...args]),
      BUILD_JOB_MIB: String(limit)
    }
  });
}

function supervise() {
  const [file, ...args] = JSON.parse(process.env.BUILD_JOB_ARGS);
  const limit = Number(process.env.BUILD_JOB_MIB);
  for (const key of ["BUILD_JOB_NODE", "BUILD_JOB_ARGS", "BUILD_JOB_MIB"]) delete process.env[key];
  if (os.freemem() < (limit + 5120) * MiB) process.exit(75);
  const heap = Math.min(3584, Math.floor(limit * 0.65));
  Object.assign(process.env, {
    NODE_OPTIONS: "--max-old-space-size=" + heap,
    GOMEMLIMIT: Math.floor(limit * 0.75) + "MiB",
    GOMAXPROCS: "2", RAYON_NUM_THREADS: "2", ROLLDOWN_WORKER_THREADS: "2",
    CARGO_BUILD_JOBS: "2", CMAKE_BUILD_PARALLEL_LEVEL: "2", MAKEFLAGS: "-j2",
    npm_config_child_concurrency: "1", npm_config_network_concurrency: "4"
  });
  const child = spawn(file, args, { stdio: "inherit", windowsHide: true });
  const timer = setInterval(() => {
    if (os.freemem() < 4096 * MiB) {
      console.error("Available RAM below 4 GiB. Stopping build.");
      process.exit(75);
    }
  }, 500);
  child.once("error", (error) => console.error(error.message));
  child.once("close", (code) => {
    clearInterval(timer);
    process.exitCode = code >= 0 && code !== null ? code : 1;
  });
}

module.exports = { bounded, budget };
if (require.main === module) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--supervise" && process.env.BUILD_JOB_ARGS) supervise();
  else {
    if (!command) throw new Error("Supply an executable and its arguments");
    const result = bounded(command, args, { stdio: "inherit" });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
}
