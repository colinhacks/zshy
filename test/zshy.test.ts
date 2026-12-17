import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { supportsTypeScript } from "../src/utils.js";

describe("supportsTypeScript", () => {
  it("accepts TypeScript 7.1 and later, prereleases included", () => {
    for (const version of ["7.1.0-dev.20261020.3", "7.1.0-beta", "7.1.0", "7.2.0", "8.0.0"]) {
      expect(supportsTypeScript(version)).toBe(true);
    }
  });

  it("rejects TypeScript 7.0, which shipped the new API only as an unstable preview, and the classic releases", () => {
    for (const version of ["5.8.3", "6.0.3", "7.0.1-rc", "7.0.2", ""]) {
      expect(supportsTypeScript(version)).toBe(false);
    }
  });
});

describe("zshy with different tsconfig configurations", () => {
  beforeEach(() => {
    // Clean up any existing output directories
    const outputDirs = ["dist", "build", "lib", "output", "types"];
    outputDirs.forEach((dir) => {
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    // Clean up any generated JS/declaration files in root
    const rootFiles = [
      "index.js",
      "index.d.ts",
      "index.d.ts.map",
      "index.cjs",
      "index.d.cts",
      "index.d.cts.map",
      "index.mjs",
      "index.d.mts",
      "index.d.mts.map",
      "utils.js",
      "utils.d.ts",
      "utils.d.ts.map",
      "utils.cjs",
      "utils.d.cts",
      "utils.d.cts.map",
      "utils.mjs",
      "utils.d.mts",
      "utils.d.mts.map",
      "plugins",
    ];
    rootFiles.forEach((file) => {
      // check is file or directory, then unlink
      if (existsSync(file)) {
        if (file === "plugins") {
          rmSync(file, { recursive: true, force: true });
        } else {
          rmSync(file, { force: true });
        }
      }
    });
  });

  afterEach(() => {
    // Clean up after each test
    const outputDirs = ["dist", "build", "lib", "output", "types"];
    outputDirs.forEach((dir) => {
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  // Helper function to run zshy with a specific tsconfig
  const runZshyWithTsconfig = (tsconfigFile: string, opts: { dryRun: boolean; cwd: string }) => {
    let stdout = "";
    let stderr = "";
    let exitCode = 0;

    try {
      // Run zshy using tsx with --project flag in verbose mode and dry-run from test directory
      const args = ["../../src/index.ts", "--project", `./${tsconfigFile}`, "--verbose"];
      if (opts.dryRun) {
        args.push("--dry-run");
      }

      const result = spawnSync("tsx", args, {
        shell: true,
        encoding: "utf8",
        timeout: 30000, // Increase timeout for CI
        cwd: opts.cwd, // Use relative path that works in CI
        env: {
          ...process.env,
          // Force UTF-8 encoding
          LC_ALL: "C.UTF-8",
          LANG: "C.UTF-8",
        },
      });

      stdout = result.stdout || "";
      stderr = result.stderr || "";
      exitCode = result.status || 0;

      // Handle spawn errors
      if (result.error) {
        stderr = result.error.message;
        exitCode = 1;
      }
    } catch (error: any) {
      stderr = error.message || "";
      exitCode = 1;
    }

    // Combine stdout and stderr for comprehensive output capture
    const combinedOutput = [stdout, stderr].filter(Boolean).join("\n");

    // Debug logging for CI issues
    if (process.env.CI && !combinedOutput.trim()) {
      console.log("DEBUG - No output captured:");
      console.log("Exit code:", exitCode);
      console.log("Stdout length:", stdout.length);
      console.log("Stderr length:", stderr.length);
      console.log("Combined output length:", combinedOutput.length);
      console.log("Working directory:", process.cwd());
    }

    return {
      exitCode,
      stdout: normalizeOutput(combinedOutput),
      stderr: normalizeOutput(stderr),
    };
  };

  it("should work with basic.test.tsconfig.json", () => {
    // only run this one with dryRun: false
    // results are tracked in git
    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd: process.cwd() + "/test/basic",
    });

    expect(snapshot).toMatchSnapshot();
  });

  it("should work with custom outDir and declarationDir", () => {
    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd: process.cwd() + "/test/custom-paths",
    });
    expect(snapshot).toMatchSnapshot();
  });

  it("should work with flat build (outDir: '.')", () => {
    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd: process.cwd() + "/test/flat",
    });
    expect(snapshot).toMatchSnapshot();
  });

  it("should not edit package.json when noEdit is true", () => {
    const cwd = process.cwd() + "/test/no-edit-package-json";
    const packageJsonPath = cwd + "/package.json";
    const originalPackageJson = readFileSync(packageJsonPath, "utf-8");

    const snapshot = runZshyWithTsconfig("tsconfig.json", { dryRun: false, cwd });

    const newPackageJson = readFileSync(packageJsonPath, "utf-8");
    expect(newPackageJson).toEqual(originalPackageJson);
    expect(snapshot).toMatchSnapshot();
  });

  it("should work with custom conditions", () => {
    // Run from the custom-conditions directory
    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd: process.cwd() + "/test/custom-conditions",
    });
    expect(snapshot).toMatchSnapshot();
  });

  it("should accept cjs: false, as zshy 0.8 configs spell ESM-only", () => {
    // Run from the esm-only directory
    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd: process.cwd() + "/test/esm-only",
    });
    expect(snapshot).toMatchSnapshot();
  });

  it("points package fields and source maps at the files emitted for .mts and .cts", () => {
    const cwd = process.cwd() + "/test/explicit-extensions";
    const result = runZshyWithTsconfig("tsconfig.json", { dryRun: false, cwd });
    expect(result.exitCode, result.stdout).toBe(0);
    const pkg = JSON.parse(readFileSync(`${cwd}/package.json`, "utf8"));
    const root = pkg.exports["."];
    expect([pkg.main, pkg.module, pkg.bin, pkg.types]).toEqual([root.default, root.default, root.default, root.types]);
    for (const entry of [root, pkg.exports["./other"]]) {
      expect(entry.custom).toBe(entry.default);
      for (const file of [entry.default, entry.types]) {
        const name = file.split("/").pop();
        expect(readFileSync(`${cwd}/${file}`, "utf8")).toContain(`//# sourceMappingURL=${name}.map`);
        expect(JSON.parse(readFileSync(`${cwd}/${file}.map`, "utf8")).file).toBe(name);
      }
    }
  });

  it("should report type errors", () => {
    const result = runZshyWithTsconfig("tsconfig.json", {
      dryRun: true,
      cwd: process.cwd() + "/test/esm-only-error",
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("TS2322");
    expect(result.stdout).toContain("Type 'number' is not assignable to type 'string'.");
  });

  it("should report declaration-emit errors and write nothing", () => {
    const cwd = process.cwd() + "/test/declaration-error";
    const result = runZshyWithTsconfig("tsconfig.json", { dryRun: false, cwd });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("TS9013");
    expect(result.stdout).toContain("Build completed with errors");
    expect(existsSync(`${cwd}/dist`)).toBe(false);
  });

  it("should refuse to build CommonJS", () => {
    const cwd = process.cwd() + "/test/cjs-removed";
    const result = runZshyWithTsconfig("tsconfig.json", { dryRun: false, cwd });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(
      "zshy builds ES modules only, so package.json#/zshy/cjs can no longer be enabled. Remove it, or use zshy 0.8 to build CommonJS."
    );
    expect(existsSync(`${cwd}/dist`)).toBe(false);
  });

  it("should copy exports to jsr.json when jsr.json exists", () => {
    const cwd = process.cwd() + "/test/jsr";
    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd,
    });

    const jsrJson = JSON.parse(readFileSync(`${cwd}/jsr.json`, "utf-8"));
    expect(jsrJson.exports).toEqual({
      ".": "./src/index.ts",
      "./features/index": "./src/index.ts",
    });

    expect(snapshot).toMatchSnapshot();
  });

  it("should support multiple bin entries", () => {
    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd: process.cwd() + "/test/multi-bin",
    });
    expect(snapshot).toMatchSnapshot();
  });

  it("should support bin without exports (should not overwrite existing exports)", () => {
    const cwd = process.cwd() + "/test/bin";
    const packageJsonPath = cwd + "/package.json";

    // Read original exports field
    const originalPackageJson = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
    const originalExports = originalPackageJson.exports;

    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd,
    });

    // Verify exports were not modified
    const newPackageJson = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
    expect(newPackageJson.exports).toEqual(originalExports);

    // Verify bin was updated
    expect(newPackageJson.bin).toBe("./dist/cli.js");

    expect(snapshot).toMatchSnapshot();
  });

  it("should support tsconfig paths aliases with at-sign", () => {
    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd: process.cwd() + "/test/tsconfig-paths",
    });
    expect(snapshot).toMatchSnapshot();
  });

  it("should reproduce issue #53 - test files in __tests__ directories are included in build", () => {
    const cwd = process.cwd() + "/test/ignore-tests";
    const snapshot = runZshyWithTsconfig("tsconfig.json", {
      dryRun: false,
      cwd,
    });

    const jsrJson = JSON.parse(readFileSync(`${cwd}/jsr.json`, "utf-8"));
    expect(jsrJson.exports).toEqual({
      ".": "./src/index.ts",
      "./utils/math": "./src/utils/math.ts",
      "./utils/string": "./src/utils/string.ts",
      "./components/button": "./src/components/button.ts",
    });

    expect(snapshot).toMatchSnapshot();
  });
});

function normalizeOutput(output: string): string {
  const slashPattern = /[\\/]+/g;
  return (
    output
      // Loosely normalize path sep to `/`. Note that we also normalize double
      // escaped backslashes since we `JSON.stringify` some paths in the output.
      .replaceAll(slashPattern, "/")
      .replaceAll(process.cwd().replaceAll(slashPattern, "/"), "<root>")
      // Normalize timestamps and timing info
      .replace(/\d+ms/g, "<time>")
      // Normalize any specific file counts that might vary
      // .replace(/\(\d+ matches\)/g, "(<count> matches)")
      .replace(/Detected package manager: [^\n]+/g, "Detected package manager: <pm>")
      // The compat jobs run this suite against several TypeScript versions
      .replace(/Using TypeScript [^\n]+/g, "Using TypeScript <version>")
      // Remove Node.js process warnings (e.g. DEP0205 `module.register()`) that
      // vary by Node version and otherwise leak into captured stdout/stderr
      .replace(/^\(node:\d+\) .*$/gm, "")
      .replace(/^\(Use `node --[^\n]*$/gm, "")
      // Remove any ANSI color codes
      // biome-ignore lint: intentional
      .replace(/\u001b\[[0-9;]*m/g, "")
      // Remove emoji characters that cause encoding issues in CI
      .replace(/[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/gu, "")
      // Remove specific Unicode symbols that might cause issues
      .replace(/💎|🧱|🎉|⚙️|📦|📁|🗑️|➡️|🔧|🟨|🐢|📜|🔍|⚠️/gu, "")
      // Normalize line endings
      .replace(/\r\n/g, "\n")
      // Trim trailing whitespace
      .split("\n")
      .map((line) => line.trimEnd())
      .join("\n")
      .trim()
  );
}
