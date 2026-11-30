/**
 * Unit coverage for PI skill loader trust policy.
 *
 * Responsibilities:
 * - verify project-local skill inputs are gated on project trust
 */

import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { buildSkillPathsForTest } from "../../src/shared/skills.ts";

void describe("buildSkillPathsForTest trust policy", () => {
	void it("excludes project-local skill paths when project inputs are not trusted", () => {
		const projectRoot = path.resolve("repo");
		const paths = buildSkillPathsForTest(projectRoot, { includeProject: false });

		assert.equal(paths.includes(path.join(projectRoot, ".pi", "skills")), false);
		assert.equal(paths.includes(path.join(projectRoot, ".agents", "skills")), false);
		assert.ok(paths.some((entry) => entry.endsWith(path.join(".pi", "agent", "skills"))));
		assert.ok(paths.some((entry) => entry.endsWith(path.join(".agents", "skills"))));
	});

	void it("includes project-local skill paths when project inputs are trusted", () => {
		const projectRoot = path.resolve("repo");
		const paths = buildSkillPathsForTest(projectRoot, { includeProject: true });

		assert.ok(paths.includes(path.join(projectRoot, ".pi", "skills")));
		assert.ok(paths.includes(path.join(projectRoot, ".agents", "skills")));
	});
});
