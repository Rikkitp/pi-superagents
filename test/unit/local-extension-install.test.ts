/**
 * Unit coverage for the local Pi extension installer helper.
 *
 * Responsibilities:
 * - verify installable files are copied into a Pi extension directory
 * - ensure stale files are removed while user config backups are preserved
 * - keep the local debug-install workflow aligned with the two-package layout
 *   (our extension plus `pi-subagents`)
 * - accept both npm pack `--dry-run` output shapes (array and object)
 */

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, it } from "node:test";
import { installLocalExtensionFiles, parsePackDryRunPaths } from "../../scripts/local-extension-install.ts";

/**
 * Create a temporary directory for an isolated installer test case.
 *
 * @param prefix Directory name prefix for the temporary folder.
 * @returns Absolute path to the created directory.
 */
function createTempDir(prefix: string): string {
	return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/**
 * Best-effort recursive cleanup for temporary test directories.
 *
 * @param dir Directory to remove.
 */
function removeTempDir(dir: string): void {
	try {
		fs.rmSync(dir, { recursive: true, force: true });
	} catch {
		/* empty */
	}
}

void describe("installLocalExtensionFiles", () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		while (tempDirs.length > 0) {
			const dir = tempDirs.pop();
			if (dir) removeTempDir(dir);
		}
	});

	void it("copies the requested package files into the target extension directory", () => {
		const sourceRoot = createTempDir("pi-local-install-src-");
		const targetRoot = createTempDir("pi-local-install-dst-");
		tempDirs.push(sourceRoot, targetRoot);

		fs.mkdirSync(path.join(sourceRoot, "src", "extension"), { recursive: true });
		fs.mkdirSync(path.join(sourceRoot, "agents"), { recursive: true });
		fs.writeFileSync(path.join(sourceRoot, "src", "extension", "index.ts"), "export default { /* empty */ };\n", "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "src", "extension", "notify.ts"), "export default { /* empty */ };\n", "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "package.json"), '{\n  "name": "pi-superagents"\n}\n', "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "README.md"), "# Readme\n", "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "agents", "worker.md"), "# Worker\n", "utf-8");

		const copied = installLocalExtensionFiles({
			sourceRoot,
			targetRoot,
			relativePaths: ["src/extension/index.ts", "src/extension/notify.ts", "package.json", "README.md", "agents/worker.md"],
		});

		assert.deepEqual(copied, ["README.md", "agents/worker.md", "package.json", "src/extension/index.ts", "src/extension/notify.ts"]);
		assert.equal(fs.readFileSync(path.join(targetRoot, "src", "extension", "index.ts"), "utf-8"), "export default { /* empty */ };\n");
		assert.equal(fs.readFileSync(path.join(targetRoot, "src", "extension", "notify.ts"), "utf-8"), "export default { /* empty */ };\n");
		assert.equal(fs.readFileSync(path.join(targetRoot, "agents", "worker.md"), "utf-8"), "# Worker\n");
	});

	void it("copies files from both our extension and pi-subagents into the target directory", () => {
		const sourceRoot = createTempDir("pi-local-install-src-");
		const subagentsRoot = createTempDir("pi-subagents-src-");
		const targetRoot = createTempDir("pi-local-install-dst-");
		tempDirs.push(sourceRoot, subagentsRoot, targetRoot);

		fs.mkdirSync(path.join(sourceRoot, "src", "extension"), { recursive: true });
		fs.writeFileSync(path.join(sourceRoot, "src", "extension", "index.ts"), "export default {};\n", "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "package.json"), '{\n  "name": "@teelicht/pi-superagents"\n}\n', "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "README.md"), "# pi-superagents\n", "utf-8");

		fs.mkdirSync(path.join(subagentsRoot, "bundle"), { recursive: true });
		fs.writeFileSync(path.join(subagentsRoot, "bundle", "index.js"), "// pi-subagents bundle\n", "utf-8");
		fs.writeFileSync(path.join(subagentsRoot, "package.json"), '{\n  "name": "pi-subagents"\n}\n', "utf-8");

		const copied = installLocalExtensionFiles({
			sourceRoot,
			targetRoot,
			relativePaths: ["src/extension/index.ts", "package.json", "README.md"],
			additionalPackages: [{ name: "pi-subagents", root: subagentsRoot, relativePaths: ["bundle/index.js", "package.json"] }],
		});

		assert.deepEqual(copied, ["README.md", "bundle/index.js", "package.json", "src/extension/index.ts"]);
		// Files contributed by the secondary package land in the target.
		assert.equal(fs.readFileSync(path.join(targetRoot, "bundle", "index.js"), "utf-8"), "// pi-subagents bundle\n");
		// The primary (our) manifest wins over a colliding secondary path.
		assert.equal(fs.readFileSync(path.join(targetRoot, "package.json"), "utf-8"), '{\n  "name": "@teelicht/pi-superagents"\n}\n');
	});

	void it("replaces an existing install so stale files do not survive refreshes", () => {
		const sourceRoot = createTempDir("pi-local-install-src-");
		const targetRoot = createTempDir("pi-local-install-dst-");
		tempDirs.push(sourceRoot, targetRoot);

		fs.mkdirSync(path.join(sourceRoot, "src", "extension"), { recursive: true });
		fs.writeFileSync(path.join(sourceRoot, "src", "extension", "index.ts"), "export default 1;\n", "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "package.json"), '{\n  "name": "pi-superagents"\n}\n', "utf-8");
		fs.writeFileSync(path.join(targetRoot, "stale.ts"), "old\n", "utf-8");

		installLocalExtensionFiles({
			sourceRoot,
			targetRoot,
			relativePaths: ["src/extension/index.ts", "package.json"],
		});

		assert.equal(fs.existsSync(path.join(targetRoot, "stale.ts")), false);
		assert.equal(fs.readFileSync(path.join(targetRoot, "src", "extension", "index.ts"), "utf-8"), "export default 1;\n");
	});

	void it("preserves user-owned config while refreshing package-owned files", () => {
		const sourceRoot = createTempDir("pi-local-install-src-");
		const targetRoot = createTempDir("pi-local-install-dst-");
		tempDirs.push(sourceRoot, targetRoot);

		fs.writeFileSync(path.join(sourceRoot, "package.json"), '{\n  "name": "pi-superagents"\n}\n', "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "config.example.json"), '{\n  "useSubagents": false\n}\n', "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "default-config.json"), '{\n  "useSubagents": false\n}\n', "utf-8");
		fs.mkdirSync(targetRoot, { recursive: true });
		fs.writeFileSync(path.join(targetRoot, "config.json"), '{\n  "useSubagents": true\n}\n', "utf-8");
		fs.writeFileSync(path.join(targetRoot, "config.json.bak-1234"), '{\n  "useSubagents": false\n}\n', "utf-8");
		fs.writeFileSync(path.join(targetRoot, "config.example.json"), '{\n  "old": true\n}\n', "utf-8");
		fs.writeFileSync(path.join(targetRoot, "stale.ts"), "old\n", "utf-8");

		installLocalExtensionFiles({
			sourceRoot,
			targetRoot,
			relativePaths: ["package.json", "default-config.json", "config.example.json"],
		});

		assert.equal(fs.readFileSync(path.join(targetRoot, "config.json"), "utf-8"), '{\n  "useSubagents": true\n}\n');
		assert.equal(fs.readFileSync(path.join(targetRoot, "config.json.bak-1234"), "utf-8"), '{\n  "useSubagents": false\n}\n');
		assert.equal(fs.readFileSync(path.join(targetRoot, "config.example.json"), "utf-8"), '{\n  "useSubagents": false\n}\n');
		assert.equal(fs.existsSync(path.join(targetRoot, "stale.ts")), false);
	});

	void it("creates an empty user config when the target config is missing", () => {
		const sourceRoot = createTempDir("pi-local-install-src-");
		const targetRoot = createTempDir("pi-local-install-dst-");
		tempDirs.push(sourceRoot, targetRoot);

		fs.writeFileSync(path.join(sourceRoot, "package.json"), '{\n  "name": "pi-superagents"\n}\n', "utf-8");
		fs.writeFileSync(path.join(sourceRoot, "config.example.json"), '{\n  "useSubagents": false\n}\n', "utf-8");

		installLocalExtensionFiles({
			sourceRoot,
			targetRoot,
			relativePaths: ["package.json", "config.example.json"],
		});

		assert.equal(fs.readFileSync(path.join(targetRoot, "config.json"), "utf-8"), "{}\n");
	});
});

void describe("parsePackDryRunPaths", () => {
	void it("reads paths from the npm <12 array shape", () => {
		const stdout = JSON.stringify([{ files: [{ path: "b.ts" }, { path: "a.txt" }] }]);
		assert.deepEqual(parsePackDryRunPaths(stdout), ["b.ts", "a.txt"]);
	});

	void it("reads paths from the npm >=12 object shape keyed by package name", () => {
		const stdout = JSON.stringify({
			"@teelicht/pi-superagents": { files: [{ path: "src/index.ts" }, { path: "README.md" }] },
		});
		assert.deepEqual(parsePackDryRunPaths(stdout), ["src/index.ts", "README.md"]);
	});

	void it("throws when no packaged files are reported", () => {
		const stdout = JSON.stringify({ "empty-pkg": { files: [] } });
		assert.throws(() => parsePackDryRunPaths(stdout), /did not report any packaged files/);
	});
});
