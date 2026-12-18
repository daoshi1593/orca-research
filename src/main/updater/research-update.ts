import { app } from "electron";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

// <home>/updates/<run>/App/resources
const root = resolve(process.resourcesPath, "../../../..");
export function isResearchBuild(): boolean {
  return (
    process.env.ORCA_RESEARCH_BUILD === "1" ||
    (app.isPackaged && existsSync(join(process.resourcesPath, "research-build")))
  );
}

export async function researchUpdate(start: boolean): Promise<{ busy: boolean; message: string }> {
  if (
    !isResearchBuild() ||
    process.platform !== "win32" ||
    resolve(app.getPath("userData")).toLowerCase() !== join(root, "Research").toLowerCase()
  ) {
    return { busy: false, message: "仅限本机研究版" };
  }
  if (start) {
    const { node } = JSON.parse(await readFile(join(root, "Tools", "runtime.json"), "utf8"));
    if (
      typeof node !== "string" ||
      resolve(node) !== node ||
      !node.toLowerCase().endsWith("\\node.exe")
    ) {
      throw new Error("Invalid Node runtime");
    }
    await new Promise<void>((done, fail) => {
      const proc = spawn(node, [join(root, "Tools", "update.cjs")], {
        cwd: root,
        stdio: "ignore",
        detached: true,
        windowsHide: true,
      });
      proc.once("error", fail);
      proc.once("spawn", () => {
        proc.unref();
        done();
      });
    });
    return { busy: true, message: "正在检查新版" };
  }
  let raw: string;
  try {
    raw = await readFile(join(root, "status.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { busy: false, message: "" };
    }
    throw error;
  }
  const status = JSON.parse(raw);
  if (status.busy) {
    try {
      process.kill(status.pid, 0);
    } catch {
      return { busy: false, message: "上次更新中断，可重试" };
    }
  }
  return { busy: Boolean(status.busy), message: String(status.message) };
}
