import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const installScript = path.join(repoRoot, "scripts", "install.mjs");

const EXPECTED_SKILLS = [
  "dev",
  "explain",
  "fix-rules",
  "idgas",
  "idgas-help",
  "principles",
  "setup-idgas",
  "unslop",
  "verify-project",
];

function makeTempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "idgas-install-test-"));
}

function runInstall(args) {
  return execFileSync(process.execPath, [installScript, ...args], {
    cwd: repoRoot,
    encoding: "utf8",
  });
}

describe("scripts/install.mjs", () => {
  it("--dry-run does not write any files", () => {
    const home = makeTempHome();
    try {
      const output = runInstall(["--runtime", "claude-code", "--with-hooks", "--dry-run", "--home", home]);
      assert.match(output, /\(dry-run\)/);
      assert.deepEqual(fs.readdirSync(home), []);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("--link installs all main skills plus principles and dev as symlinks", () => {
    const home = makeTempHome();
    try {
      runInstall(["--runtime", "claude-code", "--link", "--home", home]);
      const skillsDir = path.join(home, ".claude", "skills");
      for (const name of EXPECTED_SKILLS) {
        const dest = path.join(skillsDir, name);
        const stat = fs.lstatSync(dest);
        assert.equal(stat.isSymbolicLink(), true, `${name} should be a symlink`);
        const target = path.resolve(path.dirname(dest), fs.readlinkSync(dest));
        assert.equal(target, path.join(repoRoot, "skills", name));
      }
      assert.equal(fs.existsSync(path.join(skillsDir, "scripts")), false);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("--with-hooks installs hooks/ into adapter.hooksDir/idgas", () => {
    const home = makeTempHome();
    try {
      runInstall(["--runtime", "antigravity", "--link", "--with-hooks", "--home", home]);
      const hooksDest = path.join(home, ".gemini", "config", "hooks", "idgas");
      assert.equal(fs.lstatSync(hooksDest).isSymbolicLink(), true);
      const target = path.resolve(path.dirname(hooksDest), fs.readlinkSync(hooksDest));
      assert.equal(target, path.join(repoRoot, "hooks"));
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("--copy copies files instead of symlinking", () => {
    const home = makeTempHome();
    try {
      runInstall(["--runtime", "pi", "--copy", "--with-hooks", "--home", home]);
      const skillsDir = path.join(home, ".pi", "agent", "skills");
      for (const name of EXPECTED_SKILLS) {
        const dest = path.join(skillsDir, name);
        const stat = fs.lstatSync(dest);
        assert.equal(stat.isSymbolicLink(), false, `${name} should be a directory copy`);
        assert.equal(stat.isDirectory(), true);
        assert.equal(fs.existsSync(path.join(dest, ".idgas-installed.json")), true);
      }
      const hooksDest = path.join(home, ".pi", "agent", "extensions", "idgas");
      assert.equal(fs.lstatSync(hooksDest).isDirectory(), true);
      assert.equal(fs.existsSync(path.join(hooksDest, "secret-guard.mjs")), true);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("skips existing non-idgas files and --uninstall removes only idgas entries", () => {
    const home = makeTempHome();
    try {
      const skillsDir = path.join(home, ".claude", "skills");
      const hooksDir = path.join(home, ".claude", "hooks");
      const customSkill = path.join(skillsDir, "my-custom-skill");
      const collidingSkill = path.join(skillsDir, "explain");
      fs.mkdirSync(customSkill, { recursive: true });
      fs.mkdirSync(collidingSkill, { recursive: true });
      fs.writeFileSync(path.join(customSkill, "SKILL.md"), "# Custom\n", "utf8");
      fs.writeFileSync(path.join(collidingSkill, "SKILL.md"), "# User owned explain\n", "utf8");

      const installOut = runInstall(["--runtime", "claude-code", "--link", "--with-hooks", "--home", home]);
      assert.match(installOut, /skip .*explain/);
      assert.equal(fs.readFileSync(path.join(collidingSkill, "SKILL.md"), "utf8"), "# User owned explain\n");
      assert.equal(fs.lstatSync(path.join(skillsDir, "idgas")).isSymbolicLink(), true);
      assert.equal(fs.lstatSync(path.join(hooksDir, "idgas")).isSymbolicLink(), true);

      const uninstallOut = runInstall(["--runtime", "claude-code", "--uninstall", "--home", home]);
      assert.match(uninstallOut, /skip .*explain/);
      assert.equal(fs.existsSync(path.join(skillsDir, "idgas")), false);
      assert.equal(fs.existsSync(path.join(hooksDir, "idgas")), false);
      assert.equal(fs.existsSync(path.join(customSkill, "SKILL.md")), true);
      assert.equal(fs.readFileSync(path.join(collidingSkill, "SKILL.md"), "utf8"), "# User owned explain\n");
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
