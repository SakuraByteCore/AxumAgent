import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { tryFastNpmUpdate } from "../src/fast-npm-update.js";

const skip = !["linux", "android"].includes(process.platform) || Boolean(process.env.AXUM_BUNDLED_PI_NPM)
  || !spawnSync("tar", ["--version"], { encoding: "utf8" }).stdout?.includes("GNU tar");

function fixture(t, { changeDependencies, rebuildStatus = 0, unsafeArchive, npmListStatus = 0 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-fast-update-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const modules = path.join(root, "node_modules");
  const installed = path.join(modules, "axum");
  const incoming = path.join(root, "AxumAgent-main");
  for (const [dir, version] of [[installed, "1.2.3"], [incoming, "1.2.4"]]) {
    const pkg = { name: "axum", version, type: "module", dependencies: { example: dir === incoming && changeDependencies ? "2.0.0" : "1.0.0" } };
    fs.mkdirSync(path.join(dir, "bin"), { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg));
    fs.writeFileSync(path.join(dir, "package-lock.json"), JSON.stringify({ name: pkg.name, version, packages: { "": pkg } }));
    for (const script of ["axum.js", "code.js"]) fs.writeFileSync(path.join(dir, "bin", script), `console.log('${version}');`, { mode: 0o755 });
  }
  const dependency = path.join(installed, "node_modules", "example");
  fs.mkdirSync(dependency, { recursive: true });
  fs.writeFileSync(path.join(dependency, "package.json"), '{"version":"1.0.0"}');
  fs.writeFileSync(path.join(installed, "obsolete"), "old");
  if (unsafeArchive) fs.symlinkSync(path.join(installed, "obsolete"), path.join(incoming, "link"));
  const archive = path.join(root, "axum-1.2.4.tgz");
  const packed = spawnSync("tar", ["-czf", archive, "-C", root, "AxumAgent-main"], { encoding: "utf8" });
  assert.equal(packed.status, 0, packed.stderr);
  const entry = path.join(installed, "bin", "axum.js");
  const rebuilds = [];
  const npm = args => {
    if (args[0] === "config") return { status: 0, stdout: "dry-run=false\npackage-lock-only=false\nforce=false\n" };
    if (args[0] === "root") return { status: 0, stdout: modules };
    if (args[0] === "pack") {
      const filename = path.basename(archive);
      fs.copyFileSync(archive, path.join(args.at(-1), filename));
      return { status: 0, stdout: JSON.stringify([{ name: "axum", filename }]) };
    }
    if (args[0] === "ls") return { status: npmListStatus };
    rebuilds.push(args);
    return { status: rebuildStatus };
  };
  return { installed, dependency, rebuilds, modules,
    update: () => tryFastNpmUpdate({ npm, url: "https://example.invalid/axum", entry }),
    version: () => spawnSync(process.execPath, [entry], { encoding: "utf8" }).stdout.trim() };
}

test("source-only update activates the new command and keeps dependencies", { skip }, t => {
  const f = fixture(t);
  const inode = fs.statSync(f.dependency).ino;
  assert.equal(f.update(), true);
  assert.equal(f.version(), "1.2.4");
  assert.equal(fs.statSync(f.dependency).ino, inode);
  assert.equal(fs.existsSync(path.join(f.installed, "obsolete")), false);
  assert.equal(fs.existsSync(path.join(f.modules, ".axum-update")), false);
  assert.deepEqual(f.rebuilds.map(args => args.slice(0, 3)), [["rebuild", "-g", "axum"]]);
});

for (const [name, options] of [
  ["dependency changes", { changeDependencies: true }],
  ["npm rebuild failure", { rebuildStatus: 1 }],
  ["linked archive entry", { unsafeArchive: true }],
  ["broken installed dependencies", { npmListStatus: 1 }],
]) {
  test(`source-only update leaves the original installation on ${name}`, { skip }, t => {
    const f = fixture(t, options);
    assert.equal(f.update(), false);
    assert.equal(f.version(), "1.2.3");
    assert.equal(fs.existsSync(f.dependency), true);
    assert.equal(fs.existsSync(path.join(f.modules, ".axum-update")), false);
  });
}

test("source-only update does not touch an interrupted replacement", { skip }, t => {
  const f = fixture(t);
  const backup = path.join(f.modules, ".axum-update", "previous");
  fs.mkdirSync(backup, { recursive: true });
  assert.throws(f.update, /another Axum update is in progress or interrupted/);
  assert.equal(fs.existsSync(backup), true);
  assert.equal(f.version(), "1.2.3");
});
