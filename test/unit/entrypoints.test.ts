/**
 * Unit tests for the slash entrypoint loader (`src/slash/entrypoints.ts`).
 *
 * Responsibilities:
 * - verify `loadEntrypointAgents` parses entrypoint markdown frontmatter
 *   (name, description, command, entrySkill, comma-split skills)
 * - verify `command` defaults to the agent name when omitted
 * - verify a missing entries directory yields an empty list
 */

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, it } from "node:test";
import { loadEntrypointAgents } from "../../src/slash/entrypoints.ts";

const tempDirs: string[] = [];

afterEach(() => {
	for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * Create a temporary entries directory containing the given markdown files.
 *
 * @param files Map of file name (must end in `.md`) to file content.
 * @returns The temporary entries directory path.
 */
function createEntriesDir(files: Record<string, string>): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sp-entries-"));
	tempDirs.push(dir);
	for (const [name, content] of Object.entries(files)) {
		fs.writeFileSync(path.join(dir, name), content, "utf-8");
	}
	return dir;
}

void describe("loadEntrypointAgents", () => {
	void it("loads entrypoint files with parsed frontmatter fields", () => {
		const dir = createEntriesDir({
			"sp-alpha.md": [
				"---",
				"name: sp-alpha",
				"description: First entrypoint",
				"command: alpha-cmd",
				"entrySkill: brainstorming",
				"skills: a, b",
				"---",
				"Alpha body",
			].join("\n"),
			"sp-beta.md": [
				"---",
				"name: sp-beta",
				"description: Second entrypoint",
				"command: sp-beta",
				"entrySkill: using-superpowers",
				"---",
				"Beta body",
			].join("\n"),
		});

		const agents = loadEntrypointAgents(dir);

		assert.equal(agents.length, 2);
		const alpha = agents.find((agent) => agent.name === "sp-alpha");
		const beta = agents.find((agent) => agent.name === "sp-beta");
		assert.ok(alpha, "expected sp-alpha to be loaded");
		assert.ok(beta, "expected sp-beta to be loaded");
		assert.deepEqual(alpha, {
			name: "sp-alpha",
			description: "First entrypoint",
			command: "alpha-cmd",
			entrySkill: "brainstorming",
			skills: ["a", "b"],
		});
		assert.deepEqual(beta, {
			name: "sp-beta",
			description: "Second entrypoint",
			command: "sp-beta",
			entrySkill: "using-superpowers",
		});
	});

	void it("defaults command to the agent name when command is missing", () => {
		const dir = createEntriesDir({
			"sp-gamma.md": [
				"---",
				"name: sp-gamma",
				"description: No explicit command",
				"entrySkill: using-superpowers",
				"---",
				"Gamma body",
			].join("\n"),
		});

		const agents = loadEntrypointAgents(dir);

		assert.equal(agents.length, 1);
		assert.equal(agents[0].command, "sp-gamma");
	});

	void it("returns an empty array for a nonexistent directory", () => {
		const agents = loadEntrypointAgents(path.join(os.tmpdir(), "sp-entries-missing", "nope"));
		assert.deepEqual(agents, []);
	});
});
