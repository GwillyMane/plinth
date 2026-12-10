#!/usr/bin/env node
/**
 * Validates a GLB file using gltf-validator
 */

import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const validator = require("gltf-validator");

const glbPath = process.argv[2];
if (!glbPath) {
  console.error("Usage: node validate-glb.mjs <path-to-glb>");
  process.exit(1);
}

const outputPath = process.argv[3] || glbPath.replace(/\.glb$/, "-validation.json");

async function main() {
  const glbData = await readFile(glbPath);
  const result = await validator.validateBytes(new Uint8Array(glbData));
  
  await writeFile(outputPath, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  
  if (result.issues.numErrors > 0) {
    console.error(`\n❌ GLB validation failed with ${result.issues.numErrors} errors`);
    process.exit(1);
  }
  
  console.log(`\n✅ GLB validation passed with 0 errors`);
  console.log(`Warnings: ${result.issues.numWarnings}`);
  console.log(`Infos: ${result.issues.numInfos}`);
}

main().catch((err) => {
  console.error("Validation error:", err);
  process.exit(1);
});
