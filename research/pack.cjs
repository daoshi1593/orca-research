const fs = require("node:fs");
const path = require("node:path");
const asar = require("@electron/asar");
const { execFileSync } = require("node:child_process");
const { join } = path;
const root = path.resolve(__dirname, "..");
const data = path.resolve(process.argv[2]);
const dest = join(data, "App", "resources");
const src = join(dest, "app.asar");
const version = require("../package.json").version;
const expected = execFileSync("git", ["rev-parse", "v" + version + "^{commit}"], {
  cwd: root,
  encoding: "utf8",
}).trim();
const meta = JSON.parse(asar.extractFile(src, "out/package.json"));
if (
  meta.commit !== expected ||
  meta.version !== version ||
  !fs.existsSync(join(dest, "bin", "orca.exe")) ||
  !fs.existsSync(join(data, ".research-stage")) ||
  path.basename(path.dirname(data)) !== "updates" ||
  fs.lstatSync(dest).isSymbolicLink() ||
  fs.existsSync(join(dest, "research-build")) ||
  fs.existsSync(join(data, "staging"))
)
  throw new Error("Expected fresh matching release copy in a new build directory");
if (!fs.existsSync(join(root, "out/renderer/index.html")))
  throw new Error("Renderer build incomplete");
// A developer distribution may supply an independently built reader. Never
// bundle the local runtime override, which can be a private test executable.
const reader = process.env.ORCA_RESEARCH_PACKAGE_READER;
if (reader) {
  const digest = process.env.ORCA_RESEARCH_PACKAGE_READER_SHA256;
  if (!path.isAbsolute(reader) || path.basename(reader) !== "orca-cloud-reader.exe" ||
      !fs.lstatSync(reader).isFile() || !/^[a-f0-9]{64}$/.test(digest || "") ||
      require("node:crypto").createHash("sha256").update(fs.readFileSync(reader)).digest("hex") !== digest)
    throw new Error("Invalid cloud reader artifact");
  fs.copyFileSync(reader, join(dest, "bin", path.basename(reader)), fs.constants.COPYFILE_EXCL);
}
const staging = join(data, "staging");
if (!fs.existsSync(join(staging, "out", "cli", "index.js"))) {
  fs.cpSync(src + ".unpacked", staging, { recursive: true });
  fs.writeFileSync(join(staging, "LICENSE"), asar.extractFile(src, "LICENSE"));
}
for (const part of ["main", "preload", "renderer"]) {
  const dir = join(staging, "out", part);
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true });
  fs.cpSync(join(root, "out", part), dir, { recursive: true });
}
const pkg = JSON.parse(asar.extractFile(src, "package.json"));
pkg.productName = "Orca Research";
fs.writeFileSync(join(staging, "package.json"), JSON.stringify(pkg));
fs.renameSync(src + ".unpacked", join(data, "original-unpacked"));
fs.renameSync(src, join(data, "original.asar"));
fs.renameSync(join(dest, "app-update.yml"), join(data, "original-update.yml"));
fs.writeFileSync(join(dest, "research-build"), version);
asar
  .createPackageWithOptions(staging, join(dest, "app.asar"), {
    unpackDir: "{out,resources}",
    dot: true,
  })
  .then(() =>
    console.log(
      "Packaged",
      meta.version,
      execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }),
    ),
  )
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
