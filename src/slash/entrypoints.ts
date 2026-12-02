/**
 * Entrypoint agent loading for Superpowers slash commands.
 *
 * Responsibilities:
 * - read non-recursively `*.md` entrypoint definitions from a directory
 * - parse entrypoint frontmatter into minimal `EntrypointAgent` metadata
 *   (name, description, command, entrySkill, comma-split skills)
 *
 * Important dependencies:
 * - `slash/frontmatter` for frontmatter parsing; synchronous filesystem reads
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { parseFrontmatter } from "./frontmatter.ts";

/**
 * Minimal interactive entrypoint metadata consumed by slash command registration
 * and Superpowers run profile resolution.
 */
export interface EntrypointAgent {
	name: string;
	description: string;
	command?: string;
	entrySkill?: string;
	skills?: string[];
}

/**
 * Split a comma-separated frontmatter value into trimmed non-empty entries.
 *
 * @param value Raw comma-separated value.
 * @returns Trimmed entries, or an empty array when absent/blank.
 */
function parseCommaSeparated(value: string | undefined): string[] {
	return (
		value
			?.split(",")
			.map((entry) => entry.trim())
			.filter(Boolean) ?? []
	);
}

/**
 * Load entrypoint agents from a directory of entrypoint markdown files.
 *
 * @param entriesDir Directory containing entrypoint `.md` files (read non-recursively).
 * @returns Parsed entrypoint agents; files without a `name` frontmatter field are skipped.
 * Invariants: a missing or unreadable directory yields an empty array; `command` defaults to `name`.
 */
export function loadEntrypointAgents(entriesDir: string): EntrypointAgent[] {
	let dirents: fs.Dirent[];
	try {
		dirents = fs.readdirSync(entriesDir, { withFileTypes: true });
	} catch {
		return [];
	}

	const agents: EntrypointAgent[] = [];
	for (const entry of dirents) {
		if (!entry.name.endsWith(".md")) continue;
		if (!entry.isFile() && !entry.isSymbolicLink()) continue;

		const filePath = path.join(entriesDir, entry.name);
		let content: string;
		try {
			content = fs.readFileSync(filePath, "utf-8");
		} catch {
			continue;
		}

		const { frontmatter } = parseFrontmatter(content);
		const name = frontmatter.name;
		if (!name) continue;

		const skills = parseCommaSeparated(frontmatter.skills);
		agents.push({
			name,
			description: frontmatter.description ?? "",
			command: frontmatter.command ?? name,
			...(frontmatter.entrySkill ? { entrySkill: frontmatter.entrySkill } : {}),
			...(skills.length > 0 ? { skills } : {}),
		});
	}

	return agents;
}
