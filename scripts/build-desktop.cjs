const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const rootDir = path.resolve(__dirname, "..");
const isDirOnly = process.argv.includes("--dir");
const isPortableOnly = process.argv.includes("--portable");

console.log("==================================================");
console.log("  Himgiri Biller Desktop Standalone Build");
console.log("==================================================");

console.log("\n[1/4] Building Vite production bundle...");
execSync("cmd.exe /c npm run build", {
  cwd: rootDir,
  stdio: "inherit",
  env: process.env,
});

const indexHtmlPath = path.join(rootDir, "dist", "index.html");
if (!fs.existsSync(indexHtmlPath)) {
  console.error("Error: dist/index.html was not generated.");
  process.exit(1);
}
console.log("[2/4] Verified dist/index.html.");

let builderArgs = "--win";
if (isDirOnly) {
  builderArgs += " dir";
} else if (isPortableOnly) {
  builderArgs += " portable";
}

console.log(`\n[3/4] Packaging Windows EXE via electron-builder (${builderArgs})...`);
const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
execSync(`${npxCmd} electron-builder ${builderArgs}`, {
  cwd: rootDir,
  stdio: "inherit",
  env: process.env,
});

console.log("\n[4/4] Copying EXE artifacts to releases/...");
const distDesktop = path.join(rootDir, "dist-desktop");
const releasesDir = path.join(rootDir, "releases");
fs.mkdirSync(releasesDir, { recursive: true });

if (fs.existsSync(distDesktop)) {
  for (const file of fs.readdirSync(distDesktop)) {
    const fullPath = path.join(distDesktop, file);
    const stat = fs.statSync(fullPath);
    if (stat.isFile() && file.endsWith(".exe")) {
      const destPath = path.join(releasesDir, file);
      fs.copyFileSync(fullPath, destPath);
      const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
      console.log(`  -> releases/${file} (${sizeMb} MB)`);
    }
  }
}

console.log("\n==================================================");
console.log("  Himgiri Biller Windows EXE Build Completed!");
console.log("==================================================\n");
