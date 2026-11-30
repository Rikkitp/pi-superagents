/**
 * Tier -> pi-subagents `agentOverrides` settings reconciler.
 *
 * Purpose:
 * - map our `superagents.roleTiers`/`modelTiers` config onto the managed role
 *   agents (sp-recon, sp-research, sp-implementer, sp-review, sp-debug)
 * - write the mapping idempotently into the user-level Pi settings file
 *   (`~/.pi/agent/settings.json` by default) under the key shape verified
 *   against installed pi-subagents 0.90.0 (Appendix A, plan
 *   docs/superpowers/plans/2026-11-30-migrate-to-pi-subagents.md):
 *   `subagents.agentOverrides.<agent>` objects with per-agent `model`
 *   (non-empty string; `false` resets) and `thinking` fields, read by
 *   pi-subagents from `src/agents/agents.js` `readSubagentSettings`
 *   (agents.js:950/:1050/:1068-1073) at the user settings path
 *   `getUserAgentSettingsPath()` = `<agentDir>/settings.json`
 *   (agents.js:663-664, default `~/.pi/agent/settings.json`).
 *
 * Idempotence rule:
 * - the reconciler performs an idempotent read-modify-write: it canonicalizes
 *   the desired document (two-space JSON + trailing newline), compares it to
 *   the parsed current content, and skips the write entirely when the values
 *   are equal, so reloads never cause mtime churn.
 * - only `model`/`thinking` on the five managed agent names are touched;
 *   every foreign key (top-level, `subagents.*`, non-managed agent entries,
 *   non-managed fields on managed agents) is preserved value-for-value.
 * - a managed agent entry that ends up with no fields is removed.
 *
 * Failure modes:
 * - missing settings file: created only when there is something to write
 *   (shape `{"subagents":{"agentOverrides":{...}}}`);
 * - unparseable settings file: no write, returns `{ changed: false, error }`;
 * - any other I/O failure: no partial write, returns `{ changed: false, error }`.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { ModelTierSetting, SuperpowersSettings } from "../shared/types.ts";

/** The five managed role agents the reconciler may touch in `subagents.agentOverrides`. */
export const MANAGED_ROLE_AGENTS: readonly string[] = ["sp-recon", "sp-research", "sp-implementer", "sp-review", "sp-debug"];

/** Per-agent override entry written to `subagents.agentOverrides.<agent>`. */
export interface AgentOverride {
	/** Non-empty model id; omitted when the tier resolves the session default. */
	model?: string;
	/** Thinking level name as accepted by Pi/pi-subagents. */
	thinking?: string;
}

/**
 * Extract a record object or undefined.
 *
 * @param value Value to test.
 * @returns The value as a record when it is a non-array object.
 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/**
 * Resolve managed role-agent overrides from Superpowers settings.
 *
 * For each `roleTiers` entry whose agent name is in MANAGED_ROLE_AGENTS,
 * resolve its tier in `modelTiers`:
 * - tier missing from `modelTiers` -> the agent is skipped (no entry);
 * - resolved `model === "default"` (or absent) and no `thinking` -> no entry
 *   (nothing to override; the agent keeps its inherited defaults);
 * - otherwise an entry with the set fields (`model` omitted when it is the
 *   `"default"` sentinel, `thinking` omitted when absent).
 *
 * @param settings Effective superagents settings (may be undefined).
 * @returns Map of managed agent name to resolved override entry.
 */
export function resolveManagedOverrides(settings: SuperpowersSettings | undefined): Record<string, AgentOverride> {
	const result: Record<string, AgentOverride> = {};
	const roleTiers = asRecord(settings?.roleTiers);
	if (!roleTiers) return result;
	const modelTiers = asRecord(settings?.modelTiers);

	for (const [agentName, tierName] of Object.entries(roleTiers)) {
		if (!MANAGED_ROLE_AGENTS.includes(agentName)) continue;
		if (typeof tierName !== "string") continue;
		const tierSetting = modelTiers?.[tierName] as ModelTierSetting | undefined;
		if (tierSetting === undefined) continue;

		const model = typeof tierSetting === "string" ? tierSetting : tierSetting.model;
		const thinking = typeof tierSetting === "object" ? tierSetting.thinking : undefined;
		const modelIsDefault = model === "default" || !model;
		if (modelIsDefault && !thinking) continue;

		const entry: AgentOverride = {};
		if (!modelIsDefault) entry.model = model;
		if (thinking) entry.thinking = thinking;
		result[agentName] = entry;
	}
	return result;
}

/**
 * Compute the desired `subagents.agentOverrides` document for a settings file.
 *
 * Merges the desired managed-agent entries over the existing overrides object:
 * - managed agents take exactly the provided `model`/`thinking` fields
 *   (managed fields not in the desired entry are dropped);
 * - non-managed fields on managed agents and all non-managed agent entries
 *   are preserved;
 * - a managed agent entry with no remaining fields is removed.
 *
 * @param existingOverrides Existing `subagents.agentOverrides` object (or undefined).
 * @param overrides Desired managed agent entries from resolveManagedOverrides.
 * @returns The reconciled overrides object.
 */
function applyOverrides(existingOverrides: Record<string, unknown>, overrides: Record<string, AgentOverride>): Record<string, unknown> {
	const result: Record<string, unknown> = { ...existingOverrides };
	for (const agentName of MANAGED_ROLE_AGENTS) {
		const existing = asRecord(result[agentName]) ?? {};
		const desired = overrides[agentName];
		const merged: Record<string, unknown> = { ...existing };
		for (const field of ["model", "thinking"] as const) {
			const value = desired?.[field];
			if (value === undefined) {
				delete merged[field];
			} else {
				merged[field] = value;
			}
		}
		if (Object.keys(merged).length === 0) {
			delete result[agentName];
		} else {
			result[agentName] = merged;
		}
	}
	return result;
}

/**
 * Reconcile managed agent overrides in a Pi settings file (idempotent RMW).
 *
 * Reads the settings file at `settingsPath`, applies the managed-agent
 * overrides described above, and writes the canonicalized two-space JSON
 * document (trailing newline) only when the values differ from the current
 * file content. A missing file is created only when the reconciled
 * `agentOverrides` object is non-empty.
 *
 * @param settingsPath Absolute path to the Pi settings file
 *   (default `~/.pi/agent/settings.json` at the call site).
 * @param overrides Desired managed agent entries.
 * @returns `{ changed: true }` when a write happened; `{ changed: false }`
 *   when nothing changed (or nothing to write); `{ changed: false, error }`
 *   when the file could not be parsed or any I/O failed (no write performed).
 */
export function reconcileAgentOverrides(settingsPath: string, overrides: Record<string, AgentOverride>): { changed: boolean; error?: string } {
	try {
		let current: unknown;
		const fileExists = fs.existsSync(settingsPath);
		if (fileExists) {
			// Unparseable file: never clobber user data.
			current = JSON.parse(fs.readFileSync(settingsPath, "utf-8"));
		}
		// A parseable but non-object document cannot be merged safely: do not clobber.
		const currentDoc = asRecord(current);
		if (fileExists && currentDoc === undefined) {
			return { changed: false, error: "settings root is not a JSON object; no changes were written." };
		}
		const doc = currentDoc ?? {};
		if (doc.subagents !== undefined && asRecord(doc.subagents) === undefined) {
			return { changed: false, error: "settings subagents is not a JSON object; no changes were written." };
		}
		const subagents = asRecord(doc.subagents) ?? {};
		if (subagents.agentOverrides !== undefined && asRecord(subagents.agentOverrides) === undefined) {
			return { changed: false, error: "settings subagents.agentOverrides is not a JSON object; no changes were written." };
		}
		const agentOverrides = asRecord(subagents.agentOverrides) ?? {};

		const desiredOverrides = applyOverrides(agentOverrides, overrides);
		const desiredSubagents: Record<string, unknown> = { ...subagents, agentOverrides: desiredOverrides };
		const desiredDoc: Record<string, unknown> = { ...currentDoc, subagents: desiredSubagents };

		// Canonicalized comparison: skip the write when values are equal.
		if (JSON.stringify(desiredDoc) === JSON.stringify(currentDoc)) {
			return { changed: false };
		}
		// Missing file is created only when there is something to write.
		const hasOverrides = Object.keys(desiredOverrides).length > 0;
		if (!fileExists && !hasOverrides) {
			return { changed: false };
		}
		fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
		fs.writeFileSync(settingsPath, `${JSON.stringify(desiredDoc, null, 2)}\n`, "utf-8");
		return { changed: true };
	} catch (error) {
		return { changed: false, error: error instanceof Error ? error.message : String(error) };
	}
}
