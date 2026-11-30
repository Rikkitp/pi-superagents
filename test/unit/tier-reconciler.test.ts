/**
 * Unit tests for the tier -> pi-subagents agentOverrides reconciler.
 *
 * Responsibilities:
 * - verify resolveManagedOverrides tier mapping semantics (full mapping,
 *   default-model omission, unknown tiers, unmanaged role names)
 * - verify reconcileAgentOverrides read-modify-write behavior (foreign key
 *   preservation, idempotence without write churn, omit-on-default,
 *   missing-file creation shape, malformed-file safety)
 *
 * Important dependencies:
 * - fs.mkdtempSync temp dirs per test (no shared state, no real settings file touched)
 */

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { MANAGED_ROLE_AGENTS, reconcileAgentOverrides, resolveManagedOverrides } from "../../src/extension/tier-reconciler.ts";
import type { SuperpowersSettings } from "../../src/shared/types.ts";

/**
 * Create a temporary directory and register cleanup for the test process.
 *
 * @param prefix Temporary directory prefix.
 * @returns Absolute path to the created temporary directory.
 */
function makeTempDir(prefix: string): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
	return dir;
}

/**
 * Create a temporary settings file with the given content.
 *
 * @param content File content to write.
 * @returns Absolute path to the created settings file.
 */
function writeSettingsFile(content: string): string {
	const dir = makeTempDir("pi-tier-reconciler-");
	const settingsPath = path.join(dir, "settings.json");
	fs.writeFileSync(settingsPath, content, "utf-8");
	return settingsPath;
}

void describe("resolveManagedOverrides", () => {
	void it("maps every managed role to its tier model and thinking", () => {
		const settings: SuperpowersSettings = {
			modelTiers: {
				cheap: { model: "provider/cheap" },
				max: { model: "provider/max", thinking: "high" },
			},
			roleTiers: {
				"sp-recon": "cheap",
				"sp-research": "cheap",
				"sp-implementer": "cheap",
				"sp-review": "max",
				"sp-debug": "max",
			},
		};

		assert.deepEqual(resolveManagedOverrides(settings), {
			"sp-recon": { model: "provider/cheap" },
			"sp-research": { model: "provider/cheap" },
			"sp-implementer": { model: "provider/cheap" },
			"sp-review": { model: "provider/max", thinking: "high" },
			"sp-debug": { model: "provider/max", thinking: "high" },
		});
	});

	void it("supports string-valued tiers as plain model names", () => {
		const settings: SuperpowersSettings = {
			modelTiers: { fast: "provider/fast" },
			roleTiers: { "sp-recon": "fast" },
		};

		assert.deepEqual(resolveManagedOverrides(settings), { "sp-recon": { model: "provider/fast" } });
	});

	void it("omits agents whose tier resolves model default without thinking", () => {
		const settings: SuperpowersSettings = {
			modelTiers: {
				defaultTier: { model: "default" },
				thoughtful: { model: "default", thinking: "high" },
			},
			roleTiers: {
				"sp-recon": "defaultTier",
				"sp-review": "thoughtful",
			},
		};

		assert.deepEqual(resolveManagedOverrides(settings), {
			"sp-review": { thinking: "high" },
		});
	});

	void it("skips agents whose tier is missing from modelTiers without throwing", () => {
		const settings: SuperpowersSettings = {
			modelTiers: { cheap: { model: "provider/cheap" } },
			roleTiers: {
				"sp-recon": "cheap",
				"sp-debug": "nonexistent-tier",
			},
		};

		assert.deepEqual(resolveManagedOverrides(settings), { "sp-recon": { model: "provider/cheap" } });
	});

	void it("ignores role names outside MANAGED_ROLE_AGENTS", () => {
		const settings: SuperpowersSettings = {
			modelTiers: { cheap: { model: "provider/cheap" } },
			roleTiers: {
				"sp-recon": "cheap",
				"sp-brainstorm": "cheap",
				"sp-custom": "cheap",
			},
		};

		assert.deepEqual(resolveManagedOverrides(settings), { "sp-recon": { model: "provider/cheap" } });
	});

	void it("returns an empty map for undefined or tier-less settings", () => {
		assert.deepEqual(resolveManagedOverrides(undefined), {});
		assert.deepEqual(resolveManagedOverrides({}), {});
		assert.deepEqual(resolveManagedOverrides({ modelTiers: { cheap: { model: "x" } } }), {});
	});
});

void describe("reconcileAgentOverrides", () => {
	void it("preserves foreign keys, other agent entries, and nested objects while updating managed agents", () => {
		const settingsPath = writeSettingsFile(
			JSON.stringify({
				theme: "dark",
				agents: { model: "provider/session-model" },
				subagents: {
					asyncByDefault: false,
					agentOverrides: {
						"other-agent": { model: "provider/other", thinking: "low" },
						"sp-implementer": { model: "stale/model", skills: ["kept-skill"] },
						"sp-review": {},
					},
					nested: { keep: [1, 2, 3] },
				},
			}),
		);

		const result = reconcileAgentOverrides(settingsPath, {
			"sp-implementer": { model: "provider/cheap" },
			"sp-review": { model: "provider/max", thinking: "high" },
		});

		assert.equal(result.changed, true);
		assert.equal(result.error, undefined);
		const written = JSON.parse(fs.readFileSync(settingsPath, "utf-8")) as Record<string, any>;
		// Foreign top-level keys preserved value-for-value
		assert.equal(written.theme, "dark");
		assert.deepEqual(written.agents, { model: "provider/session-model" });
		// Foreign subagents keys preserved
		assert.equal(written.subagents.asyncByDefault, false);
		assert.deepEqual(written.subagents.nested, { keep: [1, 2, 3] });
		// Non-managed agent entry preserved
		assert.deepEqual(written.subagents.agentOverrides["other-agent"], { model: "provider/other", thinking: "low" });
		// Managed agents get their model/thinking; non-managed fields on managed agents kept
		assert.deepEqual(written.subagents.agentOverrides["sp-implementer"], { model: "provider/cheap", skills: ["kept-skill"] });
		assert.deepEqual(written.subagents.agentOverrides["sp-review"], { model: "provider/max", thinking: "high" });
	});

	void it("is idempotent: second call changes nothing and content is byte-identical", () => {
		const settingsPath = writeSettingsFile(
			JSON.stringify({
				subagents: { agentOverrides: { "other-agent": { model: "provider/other" } } },
			}),
		);
		const overrides = { "sp-recon": { model: "provider/cheap" }, "sp-debug": { model: "provider/max", thinking: "high" } };

		const first = reconcileAgentOverrides(settingsPath, overrides);
		assert.equal(first.changed, true);
		const firstContent = fs.readFileSync(settingsPath, "utf-8");

		const second = reconcileAgentOverrides(settingsPath, overrides);
		assert.equal(second.changed, false, "second call must not write");
		assert.equal(fs.readFileSync(settingsPath, "utf-8"), firstContent, "content must be byte-identical (no mtime churn)");
	});

	void it("removes managed fields when an agent resolves to default model without thinking, dropping empty agent keys", () => {
		const settingsPath = writeSettingsFile(
			JSON.stringify({
				subagents: {
					agentOverrides: {
						"sp-recon": { model: "provider/old" },
						"sp-review": { model: "provider/old", thinking: "high", skills: ["kept-skill"] },
						"other-agent": { model: "provider/other" },
					},
				},
			}),
		);

		// Only sp-review keeps an override; sp-recon now resolves default/no-thinking.
		const result = reconcileAgentOverrides(settingsPath, { "sp-review": { thinking: "high" } });
		assert.equal(result.changed, true);

		const written = JSON.parse(fs.readFileSync(settingsPath, "utf-8")) as Record<string, any>;
		const overridesOut = written.subagents.agentOverrides;
		// sp-recon had only managed fields -> agent key removed entirely
		assert.equal("sp-recon" in overridesOut, false);
		// sp-review: model dropped, thinking updated, foreign field kept
		assert.deepEqual(overridesOut["sp-review"], { thinking: "high", skills: ["kept-skill"] });
		// Other agents untouched
		assert.deepEqual(overridesOut["other-agent"], { model: "provider/other" });

		// Run again with no overrides -> sp-review loses its managed fields but keeps the foreign skills field
		const second = reconcileAgentOverrides(settingsPath, {});
		assert.equal(second.changed, true);
		const writtenSecond = JSON.parse(fs.readFileSync(settingsPath, "utf-8")) as Record<string, any>;
		assert.deepEqual(writtenSecond.subagents.agentOverrides, {
			"sp-review": { skills: ["kept-skill"] },
			"other-agent": { model: "provider/other" },
		});
	});

	void it("creates a missing file with the exact agentOverrides shape, two-space indent, trailing newline", () => {
		const dir = makeTempDir("pi-tier-reconciler-");
		const settingsPath = path.join(dir, "settings.json");
		assert.equal(fs.existsSync(settingsPath), false);

		const result = reconcileAgentOverrides(settingsPath, { "sp-review": { model: "provider/max", thinking: "high" } });
		assert.equal(result.changed, true);
		const content = fs.readFileSync(settingsPath, "utf-8");
		assert.equal(content, `${JSON.stringify({ subagents: { agentOverrides: { "sp-review": { model: "provider/max", thinking: "high" } } } }, null, 2)}\n`);

		// Empty overrides never create the file
		const otherPath = path.join(dir, "other.json");
		const noOp = reconcileAgentOverrides(otherPath, {});
		assert.equal(noOp.changed, false);
		assert.equal(fs.existsSync(otherPath), false, "no write when there is nothing to write");
	});

	void it("leaves a malformed settings file untouched and reports the error", () => {
		const settingsPath = writeSettingsFile("{ this is not json\n");
		const before = fs.readFileSync(settingsPath, "utf-8");

		const result = reconcileAgentOverrides(settingsPath, { "sp-recon": { model: "provider/cheap" } });
		assert.equal(result.changed, false);
		assert.equal(typeof result.error, "string");
		assert.ok(result.error?.length);
		assert.equal(fs.readFileSync(settingsPath, "utf-8"), before, "file must be untouched on parse failure");
	});

	void it("exposes exactly the five managed role agents", () => {
		assert.deepEqual([...MANAGED_ROLE_AGENTS], ["sp-recon", "sp-research", "sp-implementer", "sp-review", "sp-debug"]);
	});
});
