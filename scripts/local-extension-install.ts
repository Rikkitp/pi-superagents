/**
 * Local Pi extension installer for development workflows.
 *
 * Responsibilities:
 * - derive the installable file list from `npm pack --dry-run --json`
 * - copy the packaged extension files into a local Pi extensions directory
 * - provide a simple CLI for refreshing the local development install
 * - support the two-package layout by merging our extension with `pi-subagents`
 *
 * Important side effects:
 * - replaces the target extension directory while preserving user config and backups
 * - shells out to `npm pack --dry-run --json` in the source repository
 */

import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { applyInstallMigrations } from "../src/extension/config-migration.ts";

export interface InstallLocalExtensionFilesOptions {
	sourceRoot: string;
	targetRoot: string;
	relativePaths: string[];
	/** Additional npm packages (e.g. `pi-subagents`) merged into the same target. */
	additionalPackages?: AdditionalPackageSource[];
}

/**
 * A secondary package whose packaged files are merged alongside our extension.
 *
 * Its paths fill gaps only: a path already provided by the primary source
 * (`sourceRoot` / `relativePaths`) is never overwritten, so our manifest stays
 * authoritative when both packages ship the same top-level file.
 */
export interface AdditionalPackageSource {
	/** Human-readable package name for diagnostics. */
	name: string;
	/** Absolute path to the package root whose files are copied. */
	root: string;
	/** Relative file paths (as reported by `npm pack --dry-run`) to copy. */
	relativePaths: string[];
}

interface NpmPackDryRunFileEntry {
	path?: string;
	files?: NpmPackDryRunFileEntry[];
}

interface CliOptions {
	sourceRoot: string;
	targetRoot: string;
}

const DEFAULT_EXTENSION_NAME = "subagent";

/**
 * Normalize and validate one packaged file path before copying it.
 *
 * @param relativePath Relative file path reported by `npm pack --dry-run`.
 * @returns Safe normalized relative path.
 * @throws When the path is empty, absolute, or escapes the source root.
 */
function normalizeRelativePath(relativePath: string): string {
	const normalized = path.normalize(relativePath).replace(/\\/g, "/");
	if (!normalized || normalized === ".") {
		throw new Error("Pack file list contains an empty path.");
	}
	if (path.isAbsolute(normalized)) {
		throw new Error(`Pack file list contains an absolute path: ${relativePath}`);
	}
	if (normalized.startsWith("../") || normalized === "..") {
		throw new Error(`Pack file list contains an unsafe parent path: ${relativePath}`);
	}
	return normalized;
}

const USER_CONFIG_FILE = "config.json";

/**
 * Copy the installable files into the target Pi extension directory.
 *
 * Preserves the user-owned config.json and its migration backups across
 * refreshes by saving and restoring them around target directory removal.
 *
 * When `additionalPackages` is provided, those packages' files are merged into
 * the same target; the primary source (`sourceRoot`) wins on any path collision
 * so our extension manifest stays authoritative.
 *
 * @param options Source root, target root, packaged relative file paths, and optional extra packages.
 * @returns Sorted list of copied relative paths.
 * @throws When a packaged file is missing or is not a regular file.
 */
export function installLocalExtensionFiles(options: InstallLocalExtensionFilesOptions): string[] {
	const sourceRoot = path.resolve(options.sourceRoot);
	const targetRoot = path.resolve(options.targetRoot);

	// Build an ordered (relativePath, absoluteSourcePath) list from every package,
	// primary first. `seen` keeps the first writer of a path so the primary package
	// is never overwritten by a colliding secondary file.
	type FileSpec = { relativePath: string; sourcePath: string };
	const specs: FileSpec[] = [];
	const seen = new Set<string>();
	const addSpecs = (root: string, relativePaths: string[]): void => {
		for (const relativePath of relativePaths) {
			const normalized = normalizeRelativePath(relativePath);
			if (seen.has(normalized)) continue;
			seen.add(normalized);
			specs.push({ relativePath: normalized, sourcePath: path.join(root, normalized) });
		}
	};

	addSpecs(sourceRoot, options.relativePaths);
	for (const pkg of options.additionalPackages ?? []) {
		addSpecs(path.resolve(pkg.root), pkg.relativePaths);
	}

	if (specs.length === 0) {
		throw new Error("No packaged files were provided for local extension installation.");
	}

	const relativePaths = specs.map((spec) => spec.relativePath).sort();

	const userConfigPath = path.join(targetRoot, USER_CONFIG_FILE);
	const existingUserConfig = fs.statSync(userConfigPath, { throwIfNoEntry: false })?.isFile()
		? fs.readFileSync(userConfigPath, "utf-8")
		: undefined;
	const existingConfigBackups = fs.existsSync(targetRoot)
		? fs
				.readdirSync(targetRoot, { withFileTypes: true })
				.filter((entry) => entry.isFile() && entry.name.startsWith(`${USER_CONFIG_FILE}.bak-`))
				.map((entry) => [entry.name, fs.readFileSync(path.join(targetRoot, entry.name))] as const)
		: [];

	fs.rmSync(targetRoot, { recursive: true, force: true });
	fs.mkdirSync(targetRoot, { recursive: true });

	for (const spec of specs) {
		const sourceStat = fs.statSync(spec.sourcePath, { throwIfNoEntry: false });
		if (!sourceStat) {
			throw new Error(`Packaged file is missing from the source tree: ${spec.relativePath}`);
		}
		if (!sourceStat.isFile()) {
			throw new Error(`Packaged path is not a regular file: ${spec.relativePath}`);
		}

		const targetPath = path.join(targetRoot, spec.relativePath);
		fs.mkdirSync(path.dirname(targetPath), { recursive: true });
		fs.copyFileSync(spec.sourcePath, targetPath);
		fs.chmodSync(targetPath, sourceStat.mode);
	}

	const finalUserConfigPath = path.join(targetRoot, USER_CONFIG_FILE);
	if (existingUserConfig !== undefined) {
		fs.writeFileSync(finalUserConfigPath, existingUserConfig, "utf-8");
	} else if (!fs.existsSync(finalUserConfigPath)) {
		fs.writeFileSync(finalUserConfigPath, "{}\n", "utf-8");
	}
	for (const [fileName, contents] of existingConfigBackups) fs.writeFileSync(path.join(targetRoot, fileName), contents);

	return relativePaths;
}

/**
 * Parse the JSON output produced by `npm pack --dry-run --json`.
 *
 * Accepts both shapes emitted across npm versions: an array of package records
 * (npm < 12) and an object keyed by package name (npm >= 12). The first record
 * that carries a `files` array is used.
 *
 * @param stdout Raw JSON text emitted by npm.
 * @returns Packaged file paths in declared order.
 * @throws When the JSON shape does not include packaged files.
 */
export function parsePackDryRunPaths(stdout: string): string[] {
	const parsed = JSON.parse(stdout) as NpmPackDryRunFileEntry | Record<string, NpmPackDryRunFileEntry>;

	let entries: NpmPackDryRunFileEntry[] | undefined;
	if (Array.isArray(parsed)) {
		entries = parsed;
	} else if (parsed && typeof parsed === "object") {
		const records = parsed as Record<string, NpmPackDryRunFileEntry>;
		for (const name of Object.keys(records)) {
			const record = records[name];
			if (record && Array.isArray(record.files)) {
				entries = [record];
				break;
			}
		}
	}

	if (!Array.isArray(entries) || entries.length === 0) {
		throw new Error("npm pack --dry-run returned no package entries.");
	}

	const files = entries[0]?.files ?? [];
	const relativePaths = files
		.map((entry) => entry.path)
		.filter((value): value is string => typeof value === "string" && value.length > 0);

	if (relativePaths.length === 0) {
		throw new Error("npm pack --dry-run did not report any packaged files.");
	}

	return relativePaths;
}

/**
 * Resolve the package file list from npm without creating a tarball.
 *
 * @param sourceRoot Repository root to inspect.
 * @returns Relative file paths that would be included in the package.
 * @throws When npm is unavailable or the dry run fails.
 */
function resolvePackagedPaths(sourceRoot: string): string[] {
	const stdout = execFileSync("npm", ["pack", "--dry-run", "--json"], {
		cwd: sourceRoot,
		encoding: "utf-8",
	});
	return parsePackDryRunPaths(stdout);
}

/**
 * Parse supported CLI arguments for the local installer.
 *
 * @param argv Raw command-line arguments after the script path.
 * @param scriptDir Absolute path to the current script directory.
 * @returns Resolved source and target directories.
 * @throws When a flag is unknown or missing its required value.
 */
function parseCliArgs(argv: string[], scriptDir: string): CliOptions {
	let sourceRoot = path.resolve(scriptDir, "..");
	let targetRoot = path.join(os.homedir(), ".pi", "agent", "extensions", DEFAULT_EXTENSION_NAME);

	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--source") {
			const value = argv[index + 1];
			if (!value) throw new Error("Missing value for --source.");
			sourceRoot = path.resolve(value);
			index += 1;
			continue;
		}
		if (arg === "--target") {
			const value = argv[index + 1];
			if (!value) throw new Error("Missing value for --target.");
			targetRoot = path.resolve(value);
			index += 1;
			continue;
		}
		if (arg === "--help" || arg === "-h") {
			printHelp();
			process.exit(0);
		}
		throw new Error(`Unknown argument: ${arg}`);
	}

	return { sourceRoot, targetRoot };
}

/**
 * Print CLI usage information for the local installer.
 */
function printHelp(): void {
	process.stdout.write(
		[
			"Local Pi extension installer",
			"",
			"Usage:",
			"  pnpm run debug:pi-local",
			"  pnpm run debug:pi-local -- --target ~/.pi/agent/extensions/subagent",
			"  pnpm run debug:pi-local -- --source /path/to/repo",
			"",
			"Options:",
			"  --source <path>  Source repository to package and copy",
			"  --target <path>  Target Pi extension directory",
			"  --help           Show this help",
			"",
		].join("\n"),
	);
}

/**
 * Run the local installer CLI end to end.
 *
 * Copies our packaged files plus `pi-subagents` (from the repository
 * `node_modules`) into the target Pi extension directory so a single local
 * debug install can load both packages of the two-package layout.
 *
 * @param argv Command-line arguments after the script path.
 * @returns Process exit code.
 */
function main(argv: string[]): number {
	const scriptPath = fileURLToPath(import.meta.url);
	const scriptDir = path.dirname(scriptPath);
	const packageRoot = path.resolve(scriptDir, "..");
	const { sourceRoot, targetRoot } = parseCliArgs(argv, scriptDir);

	const packagedPaths = resolvePackagedPaths(sourceRoot);

	// Merge the second package of the two-package layout so both extensions are
	// present in the local debug install. Skip it gracefully if absent.
	const subagentsRoot = path.join(packageRoot, "node_modules", "pi-subagents");
	const additionalPackages = fs.existsSync(path.join(subagentsRoot, "package.json"))
		? [{ name: "pi-subagents", root: subagentsRoot, relativePaths: resolvePackagedPaths(subagentsRoot) }]
		: [];

	const copiedPaths = installLocalExtensionFiles({
		sourceRoot,
		targetRoot,
		relativePaths: packagedPaths,
		additionalPackages,
	});
	const migration = applyInstallMigrations({
		userConfigPath: path.join(targetRoot, USER_CONFIG_FILE),
		defaultConfigPath: path.join(targetRoot, "default-config.json"),
		requiredReviewAgentPath: path.join(targetRoot, "agents", "sp-review.md"),
		userAgentDirs: [path.join(os.homedir(), ".pi", "agent", "agents"), path.join(os.homedir(), ".agents")],
	});

	process.stdout.write(
		[
			`Installed local Pi extension refresh to ${targetRoot}`,
			`Copied ${copiedPaths.length} packaged files from ${sourceRoot}${additionalPackages.length > 0 ? ` and ${additionalPackages.map((pkg) => pkg.name).join(", ")}` : ""}`,
			...(migration.changes.length > 0 ? migration.changes.map((change) => `Migrated: ${change}`) : ["User config already current."]),
			"",
			"Restart pi to load the refreshed extension.",
			"",
		].join("\n"),
	);
	return 0;
}

const isMainModule = process.argv[1] !== undefined
	&& path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
	try {
		process.exitCode = main(process.argv.slice(2));
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		process.stderr.write(`Failed to install local Pi extension: ${message}\n`);
		process.exitCode = 1;
	}
}
