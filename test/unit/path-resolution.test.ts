/**
 * Unit coverage for project and user skill path resolution.
 *
 * Responsibilities:
 * - verify skills resolve from project-local and user-global `.agents` folders
 * - verify project-local skill discovery is skipped when includeProject is false
 *   (Pi project trust policy)
 *
 * Note: the agent-discovery coverage was removed with `src/agents/agents.ts`
 * (replaced by the pi-subagents entrypoint loader); only skill path
 * resolution remains in this suite.
 */

import * as assert from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, test } from "node:test";

interface ResolvedSkill {
	path: string;
}

let resolveSkillPath: ((skillName: string, cwd: string, options?: { includeProject?: boolean }) => ResolvedSkill | null | undefined) | undefined;
let clearSkillCache: (() => void) | undefined;
let discoverAvailableSkills: ((cwd: string, options?: { includeProject?: boolean }) => Array<{ name: string; source: string; description?: string }>) | undefined;
let moduleLoadError: unknown;

const originalHome = process.env.HOME;
const originalUserProfile = process.env.USERPROFILE;
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pi-path-resolution-test-"));
const cwdDir = path.join(tempRoot, "cwd");
const fakeHomeDir = path.join(tempRoot, "home");
const fakeUserAgentsDir = path.join(fakeHomeDir, ".agents");

/**
 * Throw the deferred module-load error if the refactored modules are still absent.
 *
 * @throws The original dynamic import error.
 */
function assertModulesLoaded(): void {
	if (moduleLoadError) throw moduleLoadError;
	if (!resolveSkillPath || !clearSkillCache || !discoverAvailableSkills) {
		throw new Error("Path resolution test modules were not initialized.");
	}
}

before(async () => {
	fs.mkdirSync(cwdDir, { recursive: true });
	fs.mkdirSync(fakeHomeDir, { recursive: true });
	process.env.HOME = fakeHomeDir;
	process.env.USERPROFILE = fakeHomeDir;

	try {
		({ resolveSkillPath, clearSkillCache, discoverAvailableSkills } = await import("../../src/shared/skills.ts"));
	} catch (error) {
		moduleLoadError = error;
	}
});

after(() => {
	if (originalHome === undefined) delete process.env.HOME;
	else process.env.HOME = originalHome;

	if (originalUserProfile === undefined) delete process.env.USERPROFILE;
	else process.env.USERPROFILE = originalUserProfile;

	fs.rmSync(tempRoot, { recursive: true, force: true });
});

void describe("Path resolution for .agents and ~/.agents skills", () => {
	void test("should resolve skills in .agents/skills", () => {
		assertModulesLoaded();

		const skillsDir = path.join(cwdDir, ".agents", "skills");
		fs.mkdirSync(skillsDir, { recursive: true });
		fs.writeFileSync(path.join(skillsDir, "test-skill-1.md"), "---\nname: test-skill-1\ndescription: test desc\n---\nSkill content");

		clearSkillCache!();
		const resolved = resolveSkillPath!("test-skill-1", cwdDir);
		if (!resolved) {
			console.error("DEBUG SKILLS:", discoverAvailableSkills!(cwdDir));
			console.error("EXPECTED DIR:", skillsDir);
		}
		assert.ok(resolved);
		assert.strictEqual(resolved?.path, path.join(skillsDir, "test-skill-1.md"));
	});

	void test("should resolve skills in ~/.agents/skills", () => {
		assertModulesLoaded();

		const userSkillsDir = path.join(fakeUserAgentsDir, "skills");
		fs.mkdirSync(userSkillsDir, { recursive: true });
		fs.writeFileSync(path.join(userSkillsDir, "test-skill-2.md"), "---\nname: test-skill-2\ndescription: test desc\n---\nSkill content");

		clearSkillCache!();
		const resolved = resolveSkillPath!("test-skill-2", cwdDir);
		if (!resolved) {
			console.error("DEBUG SKILLS 2:", discoverAvailableSkills!(cwdDir));
			console.error("EXPECTED DIR 2:", userSkillsDir);
		}
		assert.ok(resolved);
		assert.strictEqual(resolved?.path, path.join(userSkillsDir, "test-skill-2.md"));
	});

	void test("skips project skills when project inputs are not trusted", () => {
		assertModulesLoaded();

		const isolatedCwd = fs.mkdtempSync(path.join(tempRoot, "untrusted-skills-"));
		const skillsDir = path.join(isolatedCwd, ".agents", "skills");
		fs.mkdirSync(skillsDir, { recursive: true });
		fs.writeFileSync(path.join(skillsDir, "untrusted-skill.md"), "---\nname: untrusted-skill\ndescription: test desc\n---\nSkill content");

		clearSkillCache!();
		const resolved = resolveSkillPath!("untrusted-skill", isolatedCwd, { includeProject: false });

		assert.equal(resolved, undefined);
	});

	void test("discoverAvailableSkills excludes project skill entries when project inputs are not trusted", () => {
		assertModulesLoaded();

		const isolatedCwd = fs.mkdtempSync(path.join(tempRoot, "untrusted-discover-skills-"));
		const skillsDir = path.join(isolatedCwd, ".agents", "skills");
		fs.mkdirSync(skillsDir, { recursive: true });
		fs.writeFileSync(path.join(skillsDir, "untrusted-discover-skill.md"), "---\nname: untrusted-discover-skill\ndescription: Untrusted discoverable skill\n---\nSkill content");

		clearSkillCache!();
		const skills = discoverAvailableSkills!(isolatedCwd, { includeProject: false });

		assert.strictEqual(
			skills.find((skill) => skill.name === "untrusted-discover-skill"),
			undefined,
			"expected project skill to be absent from discoverAvailableSkills when includeProject is false",
		);
	});

	void test("discoverAvailableSkills includes project skill entries when project inputs are trusted", () => {
		assertModulesLoaded();

		const isolatedCwd = fs.mkdtempSync(path.join(tempRoot, "trusted-discover-skills-"));
		const skillsDir = path.join(isolatedCwd, ".agents", "skills");
		fs.mkdirSync(skillsDir, { recursive: true });
		fs.writeFileSync(path.join(skillsDir, "trusted-discover-skill.md"), "---\nname: trusted-discover-skill\ndescription: Trusted discoverable skill\n---\nSkill content");

		clearSkillCache!();
		const skills = discoverAvailableSkills!(isolatedCwd, { includeProject: true });
		const found = skills.find((skill) => skill.name === "trusted-discover-skill");

		assert.ok(found, "expected project skill to appear in discoverAvailableSkills when includeProject is true");
	});
});
