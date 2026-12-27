#!/usr/bin/env node
/**
 * Packages desktop/sidecar/aidnd-server.cjs as a Node SEA (single executable
 * application) binary named for Tauri's sidecar convention:
 *
 *   desktop/src-tauri/binaries/aidnd-server-aarch64-apple-darwin
 *
 * Steps:
 *   1. rebuild the bundle (scripts/build-server.mjs) so it is always fresh
 *   2. write sea-config.json and run `node --experimental-sea-config`
 *   3. copy the current node binary and `codesign --remove-signature`
 *   4. postject the SEA blob (with the Node fuse sentinel)
 *   5. `codesign -s -` re-sign (required on macOS after injection)
 *
 * Run from anywhere:  node scripts/build-sidecar.mjs
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sidecarDir = path.join(repoRoot, "desktop/sidecar");
const bundleFile = path.join(sidecarDir, "aidnd-server.cjs");
const binariesDir = path.join(repoRoot, "desktop/src-tauri/binaries");

const TRIPLE = `${os.arch() === "arm64" ? "aarch64" : os.arch()}-${os.platform() === "darwin" ? "apple-darwin" : "unknown-linux-gnu"}`;
const outBinary = path.join(binariesDir, `aidnd-server-${TRIPLE}`);

function run(cmd, args, opts = {}) {
  const { allowFail = false, ...spawnOpts } = opts;
  console.log(`[build-sidecar] $ ${cmd} ${args.join(" ")}`);
  const res = spawnSync(cmd, args, { stdio: "inherit", ...spawnOpts });
  if (res.status !== 0) {
    if (allowFail) {
      console.warn(`[build-sidecar] command failed (exit ${res.status}), continuing: ${cmd}`);
      return res;
    }
    console.error(`[build-sidecar] command failed (exit ${res.status}): ${cmd}`);
    process.exit(res.status ?? 1);
  }
  return res;
}

// 1. (re)build the esbuild bundle + stage Tauri assets.
run(process.execPath, [path.join(repoRoot, "scripts/build-server.mjs")]);

if (!fs.existsSync(bundleFile)) {
  console.error(`[build-sidecar] missing bundle: ${bundleFile}`);
  process.exit(1);
}
fs.mkdirSync(sidecarDir, { recursive: true });
fs.mkdirSync(binariesDir, { recursive: true });

// 2. SEA config -> sea.blob
const seaConfig = {
  main: bundleFile,
  output: path.join(sidecarDir, "sea.blob"),
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
};
const seaConfigPath = path.join(sidecarDir, "sea-config.json");
fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2));
run(process.execPath, ["--experimental-sea-config", seaConfigPath]);

// 3. copy node binary + strip its signature (macOS refuses blob injection
//    into a signed binary).
fs.copyFileSync(process.execPath, outBinary);
fs.chmodSync(outBinary, 0o755);
run("codesign", ["--remove-signature", outBinary], { allowFail: true });

// 4. inject the blob — the fuse sentinel differs across Node builds (this
//    machine's Node 22.23.4 uses ...df1996b2, docs mention ...df199663),
//    so detect it from the binary instead of hardcoding.
const binaryBytes = fs.readFileSync(outBinary);
const fuseMarker = Buffer.from("NODE_SEA_FUSE_");
const fuseIdx = binaryBytes.indexOf(fuseMarker);
let fuse = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df199663";
if (fuseIdx !== -1) {
  let end = fuseIdx + fuseMarker.length;
  while (end < binaryBytes.length && /[A-Za-z0-9_]/.test(String.fromCharCode(binaryBytes[end]))) {
    end += 1;
  }
  fuse = binaryBytes.subarray(fuseIdx, end).toString("ascii");
}
console.log(`[build-sidecar] sentinel fuse: ${fuse}`);

run("npx", [
  "--yes",
  "postject@latest",
  outBinary,
  "NODE_SEA_BLOB",
  path.join(sidecarDir, "sea.blob"),
  "--sentinel-fuse",
  fuse,
  // macOS: the blob must live in the NODE_SEA segment (PAGEZERO is the
  // zero-fill segment and produces a binary that segfaults at startup).
  "--macho-segment-name",
  "NODE_SEA",
]);

// 5. re-sign ad-hoc (macOS requires a signature after modification)
run("codesign", ["-s", "-", outBinary]);

const size = fs.statSync(outBinary).size;
console.log(
  `[build-sidecar] wrote ${path.relative(repoRoot, outBinary)} (${(size / 1024 / 1024).toFixed(1)} MB)`,
);
