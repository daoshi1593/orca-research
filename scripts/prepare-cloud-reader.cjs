// Materialize the standalone reader beside a pinned Codex source checkout.
// No credential or runtime directories are read. This script never launches the reader.
const path = require("node:path")
const fs = require("node:fs")
const {execFileSync} = require("node:child_process")
const revision = "8aedba0c4f5e0f52abb8e49388d9cc8b1f84ec1e"
const origin = "https://github.com/openai/codex.git"
const src = path.resolve(__dirname, "../cloud-reader")
const parent = process.argv[2]
if (!parent || !path.isAbsolute(parent)) throw Error("Provide an absolute, disposable build directory")
fs.mkdirSync(parent, {recursive:true})
const root = path.join(parent, "CodexReaderUpstream")
const dir = path.join(parent, "cloud-reader")
const git = (...args) => execFileSync("git", ["-C",root,...args],{encoding:"utf8",windowsHide:true}).trim()
if (!fs.existsSync(root)) {
  fs.mkdirSync(root)
  git("init", "-q")
  git("remote","add","origin",origin)
  git("fetch","--depth=1","--no-tags","origin",revision)
  git("-c","core.autocrlf=false","checkout","--detach","-q",revision)
}
if (fs.lstatSync(root).isSymbolicLink() || git("rev-parse","HEAD")!==revision ||
   git("status","--porcelain","--untracked-files=all")) {
  throw Error("Unexpected Codex source tree. Choose a clean build directory.")
}
const stamp = path.join(dir, ".orca-reader-build")
if (fs.existsSync(dir) && (fs.lstatSync(dir).isSymbolicLink() ||
    !fs.existsSync(stamp) || fs.readFileSync(stamp,"utf8")!==revision)) {
  throw Error("Refusing to overwrite an unmanaged directory")
}
fs.mkdirSync(path.join(dir,"src"),{recursive:true})
fs.writeFileSync(stamp, revision)
for(const name of ["Cargo.toml","Cargo.lock","src/main.rs"]) {
  const dest=path.join(dir,name)
  if ([path.dirname(dest),dest].some(p=>fs.existsSync(p)&&fs.lstatSync(p).isSymbolicLink())) throw Error("Unexpected link")
  fs.copyFileSync(path.join(src,name),dest)
}
process.stdout.write(dir+"\n")
