/**
 * Verifies the Task 2 agent-file split and role-frontmatter rewrite:
 *
 * - `agents/` holds exactly the 5 role agents in pi-subagents frontmatter format
 *   (no `model` / `session-mode`; `defaultContext: fresh`; `maxSubagentDepth: 0`;
 *   `tools`/`skills` kept only where the spec keeps them).
 * - `agents-entries/` holds exactly the 4 entrypoint defs with entrypoint frontmatter.
 * - `package.json` ships `agents-entries/` and declares `pi-subagents.agents`.
 *
 * Uses a test-local frontmatter parser (Task 3's parser does not exist yet).
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { test } from "node:test";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const agentsDir = join(repoRoot, "agents");
const entriesDir = join(repoRoot, "agents-entries");

/**
 * Test-local frontmatter parser: splits the file on `---` lines and parses the
 * leading block as simple `key: value` pairs. No multiline values are used.
 * @param path - Absolute path to a markdown agent file.
 * @returns The frontmatter as a plain string map.
 */
function parseFrontmatter(path: string): Record<string, string> {
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  assert.equal(lines[0], "---", `missing frontmatter open in ${path}`);
  const end = lines.indexOf("---", 1);
  assert.notEqual(end, -1, `missing frontmatter close in ${path}`);
  const out: Record<string, string> = {};
  for (const line of lines.slice(1, end)) {
    const idx = line.indexOf(":");
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

const roleAgents: Record<string, { description: string; tools?: string; skills?: string }> = {
  "sp-recon": { description: "Superpowers reconnaissance specialist for bounded task discovery" },
  "sp-research": { description: "Superpowers research specialist for focused evidence gathering" },
  "sp-implementer": {
    description: "Superpowers-native implementer for one bounded plan task",
    tools: "bash, write",
  },
  "sp-review": {
    description: "Superpowers reviewer for a bounded task, scoped fix re-review, or whole branch",
  },
  "sp-debug": {
    description: "Superpowers debug specialist for one bounded failure investigation",
    tools: "bash",
    skills: "systematic-debugging",
  },
};

test("agents/ contains exactly the 5 role agents in pi-subagents frontmatter", () => {
  const files = readdirSync(agentsDir).sort();
  assert.deepEqual(files, ["sp-debug.md", "sp-implementer.md", "sp-recon.md", "sp-research.md", "sp-review.md"]);

  for (const [name, expected] of Object.entries(roleAgents)) {
    const fm = parseFrontmatter(join(agentsDir, `${name}.md`));
    assert.equal(fm.name, name);
    assert.equal(fm.description, expected.description);
    assert.equal(fm.model, undefined, `${name}: model must be dropped`);
    assert.equal(fm["session-mode"], undefined, `${name}: session-mode must be dropped`);
    assert.equal(fm.defaultContext, "fresh");
    assert.equal(fm.maxSubagentDepth, "0");
    assert.equal(fm.tools, expected.tools, `${name}: tools must match spec`);
    assert.equal(fm.skills, expected.skills, `${name}: skills must match spec`);
  }
});

test("agents-entries/ contains exactly the 4 entrypoint defs with entrypoint frontmatter", () => {
  const files = readdirSync(entriesDir).sort();
  assert.deepEqual(files, ["sp-brainstorm.md", "sp-implement-parallel.md", "sp-implement.md", "sp-plan.md"]);

  for (const file of files) {
    const name = file.replace(/\.md$/, "");
    const fm = parseFrontmatter(join(entriesDir, file));
    assert.equal(fm.kind, "entrypoint");
    assert.equal(fm.execution, "interactive");
    assert.equal(fm.command, name);
    assert.ok(fm.entrySkill, `${name}: entrySkill must be present`);
  }
});

test("package.json ships agents-entries/ and declares pi-subagents.agents", () => {
  const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
  assert.ok(pkg.files.includes("agents-entries/"), "files must include agents-entries/");
  assert.deepEqual(pkg["pi-subagents"]?.agents, ["./agents"]);
});
