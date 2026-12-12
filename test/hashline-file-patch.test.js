import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installHashlineFileOperations, patchHashlineFileOperations } from "../src/bundled-pi-patches.js";

const source = `import { randomUUID } from "crypto";
export async function resolveTarget(path: string): Promise<string> {
  const absolutePath = resolve(path);
  const { root } = parse(absolutePath);
  return originalResolver(root, absolutePath);
}
`;

test("native path patch is idempotent and retains the original fallback", () => {
  const patched = patchHashlineFileOperations(source);
  assert.match(patched, /import \{ realpath \} from "fs\/promises"/);
  assert.match(patched, /return await realpath\(absolutePath\)/);
  assert.ok(patched.endsWith('  const { root } = parse(absolutePath);\n  return originalResolver(root, absolutePath);\n}\n'));
  assert.equal(patchHashlineFileOperations(patched), patched);
  assert.equal(patched.split("AXUM_HASHLINE_NATIVE_REALPATH_V1").length, 2);
});

test("native path patch rejects drift instead of claiming success", () => {
  for (const anchor of ['import { randomUUID } from "crypto";', 'export async function resolveTarget(path: string): Promise<string> {', '  const absolutePath = resolve(path);']) {
    assert.throws(() => patchHashlineFileOperations(source.replace(anchor, "changed")), /resolveTarget layout changed/);
  }
});

test("file operation installer only patches its designated source", async t => {
  const root = await mkdtemp(join(tmpdir(), "axum-file-patch-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal(installHashlineFileOperations(root), undefined);
  const file = join(root, "fs-write.ts");
  const unrelated = join(root, "unrelated.ts");
  await writeFile(file, source);
  await writeFile(unrelated, "untouched");
  assert.deepEqual(installHashlineFileOperations(root), { patched: true, file });
  assert.deepEqual(installHashlineFileOperations(root), { patched: false, file });
  assert.equal(await readFile(file, "utf8"), patchHashlineFileOperations(source));
  assert.equal(await readFile(unrelated, "utf8"), "untouched");
});
