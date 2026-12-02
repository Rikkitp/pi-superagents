/**
 * Lean slash command registration for Superpowers workflows.
 *
 * Responsibilities:
 * - register Superpowers entrypoint commands from interactive entrypoint agent files
 * - parse workflow arguments and resolve run profiles from config defaults
 * - send root-session prompts via `sendUserMessage`
 * - send skill-entry prompts for supported entry skills (e.g. brainstorming)
 *
 * Custom commands require entrypoint agent markdown files (not config-only definitions).
 *
 * Important dependencies:
 * - `superpowers/workflow-profile` for argument parsing and profile resolution
 * - `superpowers/root-prompt` for prompt construction
 * - `superpowers/skill-entry` for skill-entry prompt building
 * - `shared/types` for `ExtensionConfig`, `SubagentState`
 * - `shared/skills` for `resolveAvailableSkill` and `resolveSkills`
 * - `slash/entrypoints` for entrypoint agent loading
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { resolveAvailableSkill, resolveSkills } from "../shared/skills.ts";
import type { ExtensionConfig, SubagentState } from "../shared/types.ts";
import { createSuperpowersPromptDispatcher } from "../superpowers/prompt-dispatch.ts";
import { buildSuperpowersVisiblePromptSummary } from "../superpowers/root-prompt.ts";
import { buildResolvedSkillEntryPrompt } from "../superpowers/skill-entry.ts";
import { parseSuperpowersWorkflowArgs, type ResolvedSuperpowersRunProfile, resolveSuperpowersRunProfile, validateSuperpowersRunProfile } from "../superpowers/workflow-profile.ts";
import { type EntrypointAgent, loadEntrypointAgents } from "./entrypoints.ts";

/**
 * Config source type: either a static config object or a config accessor function.
 * Allows slash commands to read fresh config values at execution time.
 */
export type ConfigSource = ExtensionConfig | (() => ExtensionConfig);

/**
 * Read config from a config source.
 *
 * @param source Either a static config object or a config accessor function.
 * @returns The effective config.
 */
function readConfig(source: ConfigSource): ExtensionConfig {
	return typeof source === "function" ? source() : source;
}

/**
 * Notify the user when config errors disable execution.
 *
 * @param state Shared extension state containing the config gate.
 * @param ctx Current extension context.
 * @returns True when execution should stop.
 */
function notifyIfConfigBlocked(state: SubagentState, ctx: ExtensionContext): boolean {
	if (!state.configGate.blocked) return false;
	if (ctx.hasUI) ctx.ui.notify(state.configGate.message, "error");
	return true;
}

/**
 * Send a Superpowers root-session prompt for a resolved profile.
 *
 * @param dispatcher Prompt dispatcher that pairs visible summaries with hidden contracts.
 * @param ctx Current extension context.
 * @param profile Resolved Superpowers run profile.
 * @param state Shared extension state; mutated to arm the compaction-durability opt-in flag.
 */
function sendSkillEntryPrompt(
	dispatcher: ReturnType<typeof createSuperpowersPromptDispatcher>,
	ctx: ExtensionContext,
	profile: ResolvedSuperpowersRunProfile,
	state: SubagentState,
): void {
	const profileError = validateSuperpowersRunProfile(profile);
	if (profileError) {
		if (ctx.hasUI) ctx.ui.notify(profileError, "error");
		return;
	}

	const promptResult = buildResolvedSkillEntryPrompt({
		cwd: ctx.cwd,
		profile,
		resolveSkill: resolveAvailableSkill,
		resolveSkillNames: resolveSkills,
	});
	if ("error" in promptResult) {
		if (ctx.hasUI) ctx.ui.notify(promptResult.error, "error");
		return;
	}

	// Arm the compaction-durability opt-in flag at dispatch time so the
	// session_compact/context re-injection handlers can re-arm the root
	// contract after compaction.
	state.superpowersActive = true;
	state.compactionSizing = null;
	state.rootLifecycleSkillNames = profile.rootLifecycleSkillNames ?? [];
	state.rootPromptProfile = profile;

	const wasIdle = ctx.isIdle();
	dispatcher.send(
		buildSuperpowersVisiblePromptSummary({
			task: profile.task,
			useBranches: profile.useBranches,
			useSubagents: profile.useSubagents,
			useTestDrivenDevelopment: profile.useTestDrivenDevelopment,
			usePlannotatorReview: profile.usePlannotatorReview,
			worktrees: profile.worktrees,
			taskScheduling: profile.taskScheduling,
			reviewCadence: profile.reviewCadence,
		}),
		promptResult.prompt,
		ctx,
	);
	if (!wasIdle && ctx.hasUI) ctx.ui.notify("Queued Superpowers skill-entry workflow as a follow-up", "info");
}

/**
 * Register a single Superpowers slash command from an interactive entrypoint agent.
 *
 * @param pi Extension API for command registration and message sending.
 * @param dispatcher Prompt dispatcher used to hide strict contracts from chat.
 * @param state Shared extension state for config gate checks.
 * @param configSource Effective extension config for default resolution.
 * @param entrypointAgent The interactive entrypoint agent providing command metadata.
 */
function registerSuperpowersCommand(
	pi: ExtensionAPI,
	dispatcher: ReturnType<typeof createSuperpowersPromptDispatcher>,
	state: SubagentState,
	configSource: ConfigSource,
	entrypointAgent: EntrypointAgent,
): void {
	const commandName = entrypointAgent.command ?? entrypointAgent.name;
	pi.registerCommand(commandName, {
		description: entrypointAgent.description,
		handler: (rawArgs, ctx) => {
			if (notifyIfConfigBlocked(state, ctx)) return Promise.resolve();
			const config = readConfig(configSource);
			const parsed = parseSuperpowersWorkflowArgs(rawArgs);
			if (!parsed?.task) {
				if (ctx.hasUI) {
					ctx.ui.notify(`Usage: /${commandName} [lean|full|tdd|direct|subagents|no-subagents] <task>`, "error");
				}
				return Promise.resolve();
			}
			const profile = resolveSuperpowersRunProfile({
				config,
				commandName,
				parsed,
				entrypointAgent,
			});
			sendSkillEntryPrompt(dispatcher, ctx, profile, state);
			return Promise.resolve();
		},
	});
}

/**
 * Register all Superpowers slash commands with the Pi extension API.
 *
 * Registers Superpowers entrypoint commands from the entrypoint agent files in
 * `entriesDir` (non-recursively).
 *
 * Custom commands require entrypoint agent markdown files (not config-only definitions).
 *
 * @param pi Extension API for command registration.
 * @param state Shared extension state for config gate checks.
 * @param configSource Effective extension config for default resolution.
 * @param entriesDir Directory containing interactive entrypoint agent markdown files.
 * @param reloadConfig Optional callback to reload config after changes (reserved for future overlays).
 */
export function registerSlashCommands(pi: ExtensionAPI, state: SubagentState, configSource: ConfigSource, entriesDir: string, _reloadConfig?: () => void): void {
	const dispatcher = createSuperpowersPromptDispatcher(pi);

	// Register commands from the interactive entrypoint agent files
	const entrypointAgents = loadEntrypointAgents(entriesDir);
	for (const entrypointAgent of entrypointAgents) {
		registerSuperpowersCommand(pi, dispatcher, state, configSource, entrypointAgent);
	}
}
