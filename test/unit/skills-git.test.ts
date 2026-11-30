/**
 * Unit coverage for git-installed package skill discovery.
 *
 * Responsibilities:
 * - collect `pi.skills` paths declared by packages under project and user
 *   git-install roots (`<root>/<host>/<path>` structure)
 * - stay consistent with npm package metadata resolution (pi.skills only, no root skills fallback)
 * - gate project-local git packages on project trust
 *
 * Note: the git-root scan is exercised through the public `buildSkillPathsForTest`
 * surface (the dedicated git-only test export was removed with the execution
 * core), using the project git root `<cwd>/.pi/git` as the fixture location so
 * the user-global root is never touched. Results are filtered to the fixture
 * root so user-global and npm package paths do not interfere. Symlink-dependent
 * tests skip gracefully when the environment forbids symlink creation
 * (e.g. unprivileged Windows hosts).
 */

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import path from "node:path";
import { afterEach, describe, it, type TestContext } from "node:test";
import { buildSkillPathsForTest } from "../../src/shared/skills.ts";

const tempDirs: string[] = [];

afterEach(() => {
	for (const dir of tempDirs.splice(0)) {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

function makeTempDir(prefix: string): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

/**
 * Create an isolated project cwd and return its project git-install root
 * (`<cwd>/.pi/git`), which the shared discovery surface scans when
 * `includeProject` is true.
 *
 * @returns Isolated project cwd and its project git root.
 */
function makeProjectWithGitRoot(): { project: string; gitRoot: string } {
	const project = makeTempDir("pi-skills-git-proj-");
	return { project, gitRoot: path.join(project, ".pi", "git") };
}

/**
 * Collect skill paths that the shared discovery surface reports beneath one
 * fixture git root, ignoring user-global and npm package skill paths.
 *
 * @param gitRoot Fixture git-install root used by the test.
 * @param project Isolated project cwd for the discovery call.
 * @returns Git-root skill paths in discovery order.
 */
function gitSkillPaths(gitRoot: string, project: string): string[] {
	return buildSkillPathsForTest(project, { includeProject: true }).filter((p) => p.startsWith(gitRoot + path.sep));
}

function trySymlink(target: string, linkPath: string, t: TestContext): boolean {
	try {
		fs.symlinkSync(target, linkPath);
		return true;
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "EPERM" || code === "EACCES") {
			console.warn(`skipping symlink-dependent assertion: symlink creation not permitted in this environment (${code})`);
			t.skip();
			return false;
		}
		throw error;
	}
}

/**
 * Create a git-installed package fixture. Pi clones git packages, so a
 * `.git` marker (directory for clones, file for worktrees) is always present
 * and the collector uses it to locate the repo root.
 */
function makeGitPackageDir(gitRoot: string, packagePath: string): string {
	const repoDir = path.join(gitRoot, ...packagePath.split("/"));
	fs.mkdirSync(repoDir, { recursive: true });
	fs.mkdirSync(path.join(repoDir, ".git"), { recursive: true });
	return repoDir;
}

function writePackageManifest(repoDir: string, manifest: unknown): void {
	fs.writeFileSync(path.join(repoDir, "package.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest), "utf-8");
}

void describe("git package skill path collection", () => {
	void it("collects skill paths declared by git packages under host/owner/repo", () => {
		const { project, gitRoot } = makeProjectWithGitRoot();
		const repoDir = makeGitPackageDir(gitRoot, "github.com/obra/superpowers");
		writePackageManifest(repoDir, { pi: { skills: ["./skills"] } });

		assert.deepEqual(gitSkillPaths(gitRoot, project), [path.join(repoDir, "skills")]);
	});

	void it("locates repos below multi-segment paths such as GitLab subgroups", () => {
		const { project, gitRoot } = makeProjectWithGitRoot();
		const repoDir = makeGitPackageDir(gitRoot, "gitlab.com/group/subgroup/repo");
		writePackageManifest(repoDir, { pi: { skills: ["./skills"] } });

		assert.deepEqual(gitSkillPaths(gitRoot, project), [path.join(repoDir, "skills")]);
	});

	void it("locates repositories with dot-prefixed names", () => {
		const { project, gitRoot } = makeProjectWithGitRoot();
		const repoDir = makeGitPackageDir(gitRoot, "github.com/owner/.dotfiles");
		writePackageManifest(repoDir, { pi: { skills: ["./skills"] } });

		assert.deepEqual(gitSkillPaths(gitRoot, project), [path.join(repoDir, "skills")]);
	});

	void it("skips entries without valid pi.skills metadata", () => {
		const { project, gitRoot } = makeProjectWithGitRoot();

		// No package.json at the repo root
		makeGitPackageDir(gitRoot, "example.com/owner/no-manifest");

		// Package.json that is not valid JSON
		const badJson = makeGitPackageDir(gitRoot, "example.com/owner/bad-json");
		writePackageManifest(badJson, "{ not json");

		// pi.skills that is not an array
		const nonArray = makeGitPackageDir(gitRoot, "example.com/owner/non-array");
		writePackageManifest(nonArray, { pi: { skills: "skills-dir" } });

		// Mixed array keeps only string entries
		const mixed = makeGitPackageDir(gitRoot, "example.com/owner/mixed-entries");
		writePackageManifest(mixed, { pi: { skills: ["./skills", 42, null] } });

		assert.deepEqual(gitSkillPaths(gitRoot, project), [path.join(mixed, "skills")]);
	});

	void it("returns an empty list when no git root exists", () => {
		const project = makeTempDir("pi-skills-git-missing-");
		const gitRoot = path.join(project, ".pi", "git");

		assert.deepEqual(gitSkillPaths(gitRoot, project), []);
	});

	void it("ignores dot-prefixed host directories and does not descend into repo content", () => {
		const { project, gitRoot } = makeProjectWithGitRoot();

		// Dot-prefixed host-level directory
		const hiddenHost = makeGitPackageDir(gitRoot, ".github.com/owner/hidden");
		writePackageManifest(hiddenHost, { pi: { skills: ["./skills"] } });

		// Manifest nested below the .git marker must not be scanned
		const repoDir = makeGitPackageDir(gitRoot, "github.com/owner/repo");
		const nested = path.join(repoDir, "sub", "pkg");
		fs.mkdirSync(nested, { recursive: true });
		writePackageManifest(nested, { pi: { skills: ["./skills"] } });

		assert.deepEqual(gitSkillPaths(gitRoot, project), []);
	});

	void it("discovers repositories deeper than 8 levels below the host", () => {
		const { project, gitRoot } = makeProjectWithGitRoot();

		// 8 segments below the host.
		const eightLevels = makeGitPackageDir(gitRoot, "gitlab.com/g1/g2/g3/g4/g5/g6/g7/repo");
		writePackageManifest(eightLevels, { pi: { skills: ["./skills"] } });

		// 9 segments below the host: previously past the depth cap.
		const nineLevels = makeGitPackageDir(gitRoot, "example.com/g1/g2/g3/g4/g5/g6/g7/g8/repo");
		writePackageManifest(nineLevels, { pi: { skills: ["./skills"] } });

		const expected = [path.join(eightLevels, "skills"), path.join(nineLevels, "skills")].sort();
		assert.deepEqual(gitSkillPaths(gitRoot, project).sort(), expected);
	});

	void it("terminates on symlink cycles and reports each real package once", (t) => {
		const { project, gitRoot } = makeProjectWithGitRoot();

		const ancestor = path.join(gitRoot, "example.com", "a");
		fs.mkdirSync(ancestor, { recursive: true });
		if (!trySymlink(ancestor, path.join(ancestor, "self"), t)) return;

		// Package inside the cycle target: reachable as `a/repo` but also as
		// `a/self/repo`, `a/self/self/repo`, ... without cycle detection.
		const cycleRepo = makeGitPackageDir(gitRoot, "example.com/a/repo");
		writePackageManifest(cycleRepo, { pi: { skills: ["./skills"] } });

		const siblingRepo = makeGitPackageDir(gitRoot, "example.com/b/repo");
		writePackageManifest(siblingRepo, { pi: { skills: ["./skills"] } });

		const expected = [path.join(cycleRepo, "skills"), path.join(siblingRepo, "skills")].sort();
		assert.deepEqual(gitSkillPaths(gitRoot, project).sort(), expected);
	});

	void it("does not follow symlinks outside the git install root", (t) => {
		const { project, gitRoot } = makeProjectWithGitRoot();
		const fixtureRoot = path.join(project, ".pi");
		const outsideRepo = makeGitPackageDir(fixtureRoot, "outside-repo");
		writePackageManifest(outsideRepo, { pi: { skills: ["./skills"] } });

		const hostRoot = path.join(gitRoot, "example.com");
		fs.mkdirSync(hostRoot, { recursive: true });
		if (!trySymlink(outsideRepo, path.join(hostRoot, "outside-link"), t)) return;

		const inRootRepo = makeGitPackageDir(gitRoot, "example.com/owner/in-root-repo");
		writePackageManifest(inRootRepo, { pi: { skills: ["./skills"] } });

		assert.deepEqual(gitSkillPaths(gitRoot, project), [path.join(inRootRepo, "skills")]);
	});

	void it("de-duplicates paths within the collected set", () => {
		const { project, gitRoot } = makeProjectWithGitRoot();
		const repoDir = makeGitPackageDir(gitRoot, "github.com/obra/superpowers");
		writePackageManifest(repoDir, { pi: { skills: ["./skills"] } });

		assert.deepEqual(gitSkillPaths(gitRoot, project), [path.join(repoDir, "skills")]);
	});
});

void describe("buildSkillPathsForTest git package integration", () => {
	void it("gates project-local git packages on trust and orders them after npm, before settings", () => {
		const project = makeTempDir("pi-skills-git-order-");
		const gitRoot = path.join(project, ".pi", "git");

		const npmPackage = path.join(project, ".pi", "npm", "node_modules", "fixture-package");
		fs.mkdirSync(npmPackage, { recursive: true });
		writePackageManifest(npmPackage, { pi: { skills: ["./skills"] } });

		const gitPackage = makeGitPackageDir(gitRoot, "github.com/obra/git-fixture");
		writePackageManifest(gitPackage, { pi: { skills: ["./skills"] } });

		const settingsDir = path.join(project, ".pi");
		fs.writeFileSync(path.join(settingsDir, "settings.json"), JSON.stringify({ skills: ["./skills-from-settings"] }), "utf-8");

		const npmSkillPath = path.join(npmPackage, "skills");
		const gitSkillPath = path.join(gitPackage, "skills");
		const settingsSkillPath = path.join(settingsDir, "skills-from-settings");

		const trustedPaths = buildSkillPathsForTest(project, { includeProject: true });
		assert.ok(trustedPaths.includes(gitSkillPath), "git skill path should be included when trusted");
		assert.ok(trustedPaths.includes(npmSkillPath));
		assert.ok(trustedPaths.includes(settingsSkillPath));

		const gitIndex = trustedPaths.indexOf(gitSkillPath);
		assert.ok(gitIndex > trustedPaths.indexOf(npmSkillPath), "git paths come after npm paths");
		assert.ok(gitIndex < trustedPaths.indexOf(settingsSkillPath), "git paths come before settings paths");

		const untrustedPaths = buildSkillPathsForTest(project, { includeProject: false });
		assert.equal(untrustedPaths.includes(gitSkillPath), false, "project git path should be excluded when untrusted");
		assert.equal(untrustedPaths.includes(npmSkillPath), false);
		assert.equal(untrustedPaths.includes(settingsSkillPath), false);
	});
});
