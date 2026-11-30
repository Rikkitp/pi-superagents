/**
 * Type definitions for the Superpowers thin extension layer
 *
 * Key responsibilities:
 * - define the config contracts (`ExtensionConfig`, `SuperpowersSettings`, model tiers)
 * - define the extension runtime state shape (`SubagentState`) and config gate types
 * - define the minimal plannotator tool result shape (`Details` / `SingleResult`)
 *
 * Important dependencies:
 * - @earendil-works/pi-agent-core (ThinkingLevel type)
 * - ../superpowers/workflow-profile.ts (ResolvedSuperpowersRunProfile, type-only)
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { ResolvedSuperpowersRunProfile } from "../superpowers/workflow-profile.ts";

// ============================================================================
// Model Tiers
// ============================================================================

export type { ThinkingLevel };

export interface ModelTierConfig {
	model: string;
	thinking?: ThinkingLevel;
}

export type ModelTierSetting = string | ModelTierConfig;

/**
 * Scheduling mode for Superpowers task execution.
 *
 * - "sequential" executes tasks one at a time in dispatch order.
 * - "parallel" executes tasks concurrently with bounded concurrency.
 */
export type TaskScheduling = "sequential" | "parallel";

/** Review timing for implementation-plan commands. */
export type ReviewCadence = "per-task" | "final-only";

// ============================================================================
// Config Gate
// ============================================================================

export type ConfigDiagnosticLevel = "warning" | "error";

export interface ConfigDiagnostic {
	level: ConfigDiagnosticLevel;
	code: string;
	path: string;
	message: string;
	action?: string;
}

export interface ConfigGateState {
	blocked: boolean;
	diagnostics: ConfigDiagnostic[];
	message: string;
	configPath?: string;
	examplePath?: string;
}

// ============================================================================
// Extension Runtime State
// ============================================================================

export interface SubagentState {
	baseCwd: string;
	currentSessionId: string | null;
	configGate: ConfigGateState;
	/** Opt-in gate: true only after a Superpowers command has fired this session. */
	superpowersActive: boolean;
	/** Last compaction's sizing class, set by session_compact, read by context. Null when no compaction has occurred. */
	compactionSizing: "full" | "trimmed" | "pointer" | null;
	/** Root lifecycle skill names, captured at command fire for the trimmed/pointer reminder. */
	rootLifecycleSkillNames: string[];
	/** Resolved run profile, captured at command fire for full-sizing re-injection. Skill content is re-resolved at compaction time, not snapshotted. */
	rootPromptProfile: ResolvedSuperpowersRunProfile | null;
}

// ============================================================================
// Plannotator Tool Result Shape
// ============================================================================

/**
 * Minimal per-result entry carried by plannotator tool results.
 *
 * The root-session review tools always return empty result lists; the shape
 * is kept minimal on purpose since subagent execution lives in pi-subagents.
 */
export interface SingleResult {
	agent: string;
	task: string;
}

export interface Details {
	mode: "single" | "parallel";
	results: SingleResult[];
}

// ============================================================================
// Superpowers Settings
// ============================================================================

/**
 * Behavior flags for a named Superpowers entrypoint command.
 */
export interface SuperpowersCommandPreset {
	useBranches?: boolean;
	useSubagents?: boolean;
	useTestDrivenDevelopment?: boolean;
	usePlannotator?: boolean;
	taskScheduling?: TaskScheduling;
	reviewCadence?: ReviewCadence;
	worktrees?: SuperpowersCommandWorktreeSettings;
}

/** Worktree settings allowed inside command behavior presets. */
export interface SuperpowersCommandWorktreeSettings {
	enabled?: boolean;
	root?: string | null;
}

export interface SuperpowersSettings {
	commands?: Record<string, SuperpowersCommandPreset>;
	modelTiers?: Record<string, ModelTierSetting>;
	/** Maps managed role agent names to `modelTiers` tier names; reconciled into pi-subagents agent overrides at config load. */
	roleTiers?: Record<string, string>;
	interceptSkillCommands?: string[];
	/** Require explicit `/sp-*` or `/skill:*` activation instead of automatic using-superpowers bootstrap. */
	makeSuperpowersSkillsOptInOnly?: boolean;
	/** Accepted-but-inactive: kept for config compatibility; pi-subagents owns child extensions. */
	extensions?: string[];
	/** Accepted-but-inactive: kept for config compatibility; pi-subagents owns child tool policy. */
	tools?: string[];
}

export interface ExtensionConfig {
	superagents?: SuperpowersSettings;
}
