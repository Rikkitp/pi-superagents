/**
 * Superpowers thin-layer extension entrypoint
 *
 * Key responsibilities:
 * - register the two root-session Plannotator review tools (`superpowers_plan_review`,
 *   `superpowers_spec_review`)
 * - register `/sp-*` slash commands, the Superpowers opt-in guard, compaction-durability
 *   handlers, and the direct skill-command input interception
 * - guard the pi-subagents hard dependency at load and notify once per session on
 *   `session_start` when it is missing
 *
 * Important dependencies / side effects:
 * - `node:fs`/`node:path`/`node:os` for package-root and config-dir resolution
 * - `./dependency-guard.ts` for the pi-subagents resolution check
 * - subagent execution itself is owned by the pi-subagents package; this extension
 *   no longer registers any `subagent` or lifecycle tools
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { requestPlannotatorPlanReview } from "../integrations/plannotator.ts";
import { resolveAvailableSkill, resolveSkills } from "../shared/skills.ts";
import type { Details, SubagentState } from "../shared/types.ts";
import { loadEntrypointAgents } from "../slash/entrypoints.ts";
import { registerSlashCommands } from "../slash/slash-commands.ts";
import { createSuperpowersPromptDispatcher } from "../superpowers/prompt-dispatch.ts";
import { buildSuperpowersVisiblePromptSummary } from "../superpowers/root-prompt.ts";
import { buildResolvedSkillEntryPrompt, parseSkillCommandInput, shouldInterceptSkillCommand } from "../superpowers/skill-entry.ts";
import { parseSuperpowersWorkflowArgs, resolveSuperpowersRunProfile } from "../superpowers/workflow-profile.ts";
import { registerCompactionDurabilityHandlers } from "./compaction-durability.ts";
import { createRuntimeConfigStore } from "./config-store.ts";
import { canResolvePackage } from "./dependency-guard.ts";
import { registerSuperpowersOptInGuard } from "./superpowers-opt-in.ts";

/**
 * User-facing one-shot message for the missing pi-subagents hard dependency.
 */
const PI_SUBAGENTS_MISSING_MESSAGE = "pi-subagents is missing. Install it with: pi install npm:pi-subagents";

/**
 * Derive interactive entrypoint command names from the bundled entrypoint agents.
 *
 * Inputs/outputs:
 * - loads entrypoint agents from the package `agents-entries` directory
 * - extracts the command name from agent.command ?? agent.name
 *
 * Invariants:
 * - only bundled (package-root) entrypoint agents are considered
 *
 * @param entriesDir Directory containing entrypoint agent markdown files.
 * @returns Array of interactive entrypoint command names.
 */
function discoverEntrypointCommandNames(entriesDir: string): string[] {
	return loadEntrypointAgents(entriesDir)
		.map((agent) => agent.command ?? agent.name)
		.filter((commandName): commandName is string => Boolean(commandName));
}

/**
 * Locate the package root from the extension entry directory.
 *
 * Inputs/outputs:
 * - walks upward from `entryDir`
 * - returns the first ancestor containing `default-config.json`
 *
 * Invariants/failures:
 * - falls back to `entryDir` when no package root marker is found
 * - performs only synchronous filesystem metadata checks during extension startup
 *
 * @param entryDir Directory containing the loaded extension entry module.
 * @returns Package root directory for bundled extension assets.
 */
function resolvePackageRoot(entryDir: string): string {
	let current = entryDir;
	while (true) {
		if (fs.existsSync(path.join(current, "default-config.json"))) return current;
		const parent = path.dirname(current);
		if (parent === current) return entryDir;
		current = parent;
	}
}

/**
 * Resolve the user-owned extension config directory.
 *
 * Inputs/outputs:
 * - reads the current OS home directory
 * - returns the documented Pi extension config directory
 *
 * Invariants:
 * - this path is user-owned; package defaults remain loaded from the package root
 *
 * @returns Absolute path to the user config directory.
 */
function resolveUserConfigDir(): string {
	return path.join(os.homedir(), ".pi", "agent", "extensions", "subagent");
}

const SuperpowersPlanReviewParams = Type.Object({
	planContent: Type.Optional(
		Type.String({ description: "Final Superpowers implementation plan content to review. Omit when planFilePath is provided; the file is read instead." }),
	),
	planFilePath: Type.Optional(Type.String({ description: "Saved plan file path. When provided without planContent, the file is read and sent for review." })),
});

/**
 * Type definition for the saved-spec review tool parameters.
 *
 * Used by the Superpowers brainstorming entry flow to send the final saved spec
 * through the Plannotator browser review bridge.
 */
const SuperpowersSpecReviewParams = Type.Object({
	specContent: Type.Optional(
		Type.String({ description: "Final saved Superpowers brainstorming spec content to review. Omit when specFilePath is provided; the file is read instead." }),
	),
	specFilePath: Type.Optional(Type.String({ description: "Saved spec file path. When provided without specContent, the file is read and sent for review." })),
});

/**
 * Build a text-only tool result for root-session review calls.
 *
 * @param text User-facing tool response text.
 * @returns Minimal tool result payload with no delegated subagent details.
 */
function createTextToolResult(text: string): AgentToolResult<Details> {
	return {
		content: [{ type: "text", text }],
		details: { mode: "single", results: [] },
	};
}

/**
 * Resolve the built-in command that owns a supported direct skill entry.
 *
 * Inputs/outputs:
 * - accepts a Superpowers entry skill name from direct skill interception
 * - returns the matching built-in command preset name, when one exists
 *
 * Invariants:
 * - intercepted brainstorming uses the same policy as `/sp-brainstorm`
 * - intercepted writing-plans uses the same policy as `/sp-plan`
 *
 * @param skillName Supported Superpowers entry skill name.
 * @returns Matching built-in slash command name or undefined.
 */
function commandNameForInterceptedSkill(skillName: string): string | undefined {
	if (skillName === "brainstorming") return "sp-brainstorm";
	if (skillName === "writing-plans") return "sp-plan";
	return undefined;
}

/**
 * Register the Superpowers thin-layer extension surface with Pi.
 *
 * @param pi Extension API used to register tools, commands, and lifecycle hooks.
 * @returns Nothing. Registration mutates Pi's runtime extension registry.
 */
export default function registerSubagentExtension(pi: ExtensionAPI): void {
	const extensionEntryDir = path.dirname(fileURLToPath(import.meta.url));

	// Create state first so config store can reference live session cwd
	const state: SubagentState = {
		baseCwd: process.cwd(),
		currentSessionId: null,
		configGate: { blocked: false, diagnostics: [], message: "", configPath: undefined, examplePath: undefined },
		superpowersActive: false,
		compactionSizing: null,
		rootLifecycleSkillNames: [],
		rootPromptProfile: null,
	};

	const packageRoot = resolvePackageRoot(extensionEntryDir);
	const entriesDir = path.join(packageRoot, "agents-entries");

	// Create runtime config store with callback that uses live session baseCwd
	// for stale command detection (avoids reliance on process.cwd() which may be wrong)
	const configStore = createRuntimeConfigStore(packageRoot, resolveUserConfigDir(), { getEntrypointCommands: () => discoverEntrypointCommandNames(entriesDir) });

	// Trigger initial load so gate state reflects the session cwd
	configStore.reloadConfig();
	state.configGate = configStore.getGateState();

	// Guard the pi-subagents hard dependency at load time; the one-shot console
	// message fires here, the UI notification fires once per session on session_start.
	const piSubagentsMissing = !canResolvePackage("pi-subagents");
	if (piSubagentsMissing) {
		console.error(PI_SUBAGENTS_MISSING_MESSAGE);
	}

	/**
	 * Resolve review artifact content, reading the saved file when inline content is omitted.
	 *
	 * @param content Inline artifact content, when provided.
	 * @param filePath Saved artifact path used when inline content is omitted.
	 * @param cwd Base directory for resolving relative artifact paths.
	 * @returns Resolved content, or an error message when neither source yields content.
	 */
	function resolveArtifactContent(content: string | undefined, filePath: string | undefined, cwd: string): { ok: true; content: string } | { ok: false; error: string } {
		if (content?.trim()) {
			return { ok: true, content };
		}
		if (filePath) {
			try {
				return { ok: true, content: fs.readFileSync(path.isAbsolute(filePath) ? filePath : path.resolve(cwd, filePath), "utf-8") };
			} catch (error) {
				return { ok: false, error: `Could not read saved artifact at ${filePath}: ${error instanceof Error ? error.message : String(error)}` };
			}
		}
		return { ok: false, error: "No review content provided. Pass the saved artifact content or a readable artifact file path." };
	}

	/**
	 * Execute the root-session Plannotator plan review bridge.
	 *
	 * @param params Optional final plan content plus optional saved plan path; the file is read when content is omitted.
	 * @param ctx Extension context for optional UI notifications.
	 * @returns Fail-soft review status text for the Superpowers root prompt contract.
	 */
	async function executeSuperpowersPlanReview(params: { planContent?: string; planFilePath?: string }, ctx: ExtensionContext): Promise<AgentToolResult<Details>> {
		// Read live config at execution time to respect runtime changes
		if (configStore.getConfig().superagents?.commands?.["sp-plan"]?.usePlannotator !== true) {
			return createTextToolResult("Plannotator review is disabled in config. Continue with the normal text-based Superpowers approval flow.");
		}

		const resolved = resolveArtifactContent(params.planContent, params.planFilePath, ctx.cwd);
		if (!resolved.ok) {
			return createTextToolResult(resolved.error);
		}

		try {
			const result = await requestPlannotatorPlanReview({
				events: pi.events,
				planContent: resolved.content,
				planFilePath: params.planFilePath,
			});

			if (result.status === "approved") {
				return createTextToolResult("Plannotator approved the plan review. Continue the Superpowers workflow.");
			}

			if (result.status === "rejected") {
				return createTextToolResult(`Plannotator requested plan changes:\n${result.feedback}`);
			}

			if (ctx.hasUI) {
				ctx.ui.notify(`Plannotator unavailable: ${result.reason}. Falling back to text-based approval.`, "warning");
			}
			return createTextToolResult(`Plannotator unavailable: ${result.reason}\nContinue with the normal text-based Superpowers approval flow.`);
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			if (ctx.hasUI) {
				ctx.ui.notify(`Plannotator unavailable: ${reason}. Falling back to text-based approval.`, "warning");
			}
			return createTextToolResult(`Plannotator unavailable: ${reason}\nContinue with the normal text-based Superpowers approval flow.`);
		}
	}

	/**
	 * Execute the root-session Plannotator saved-spec review bridge.
	 *
	 * Reuses the existing `requestPlannotatorPlanReview` bridge internally,
	 * mapping specContent/planContent for compatibility with the Plannotator event contract.
	 * Emits the same "plan-review" action as plan review to maintain bridge compatibility.
	 *
	 * @param params Optional final spec content plus optional saved spec path; the file is read when content is omitted.
	 * @param ctx Extension context for optional UI notifications.
	 * @returns Fail-soft saved-spec review status text.
	 */
	async function executeSuperpowersSpecReview(params: { specContent?: string; specFilePath?: string }, ctx: ExtensionContext): Promise<AgentToolResult<Details>> {
		// Read live config at execution time to respect runtime changes
		if (configStore.getConfig().superagents?.commands?.["sp-brainstorm"]?.usePlannotator !== true) {
			return createTextToolResult("Plannotator saved spec review is disabled in config. Continue with the normal text-based Superpowers review flow.");
		}

		const resolved = resolveArtifactContent(params.specContent, params.specFilePath, ctx.cwd);
		if (!resolved.ok) {
			return createTextToolResult(resolved.error);
		}

		try {
			// Reuse the plan-review bridge internally; map specContent to planContent
			const result = await requestPlannotatorPlanReview({
				events: pi.events,
				planContent: resolved.content,
				planFilePath: params.specFilePath,
			});

			if (result.status === "approved") {
				return createTextToolResult("Plannotator approved the saved spec review. Continue the Superpowers workflow.");
			}

			if (result.status === "rejected") {
				return createTextToolResult(`Plannotator requested saved spec changes:\n${result.feedback}`);
			}

			if (ctx.hasUI) {
				ctx.ui.notify(`Plannotator unavailable: ${result.reason}. Falling back to text-based spec review.`, "warning");
			}
			return createTextToolResult(`Plannotator unavailable: ${result.reason}\nContinue with the normal text-based Superpowers review flow.`);
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			if (ctx.hasUI) {
				ctx.ui.notify(`Plannotator unavailable: ${reason}. Falling back to text-based spec review.`, "warning");
			}
			return createTextToolResult(`Plannotator unavailable: ${reason}\nContinue with the normal text-based Superpowers review flow.`);
		}
	}

	const planReviewTool: ToolDefinition<typeof SuperpowersPlanReviewParams, Details> = {
		name: "superpowers_plan_review",
		label: "Superpowers Plan Review",
		description: "Send the final Superpowers implementation plan through the optional Plannotator browser review bridge. Use only at the normal plan approval point.",
		parameters: SuperpowersPlanReviewParams,
		execute(_id, params, _signal, _onUpdate, ctx) {
			return executeSuperpowersPlanReview(params as { planContent?: string; planFilePath?: string }, ctx);
		},
	};

	const specReviewTool: ToolDefinition<typeof SuperpowersSpecReviewParams, Details> = {
		name: "superpowers_spec_review",
		label: "Superpowers Spec Review",
		description: "Send the final saved Superpowers brainstorming spec through the optional Plannotator browser review bridge. Use only after the saved brainstorming spec exists.",
		parameters: SuperpowersSpecReviewParams,
		execute(_id, params, _signal, _onUpdate, ctx) {
			return executeSuperpowersSpecReview(params as { specContent?: string; specFilePath?: string }, ctx);
		},
	};

	pi.registerTool(planReviewTool);
	pi.registerTool(specReviewTool);
	registerSlashCommands(
		pi,
		state,
		() => configStore.getConfig(),
		entriesDir,
		() => configStore.reloadConfig(),
	);
	// Register compaction-durability handlers (session_compact, context, agent_settled)
	// so Superpowers opt-in survives context compaction.
	registerCompactionDurabilityHandlers(pi, state, { cwd: () => state.baseCwd });
	const skillCommandPromptDispatcher = createSuperpowersPromptDispatcher(pi);
	registerSuperpowersOptInGuard(pi, () => configStore.getConfig());

	/**
	 * Intercept opted-in skill commands before native Pi skill expansion.
	 *
	 * Handles `/skill:brainstorming <task>` when `interceptSkillCommands` includes "brainstorming".
	 * Uses the same prompt builder as /sp-brainstorm so command and interception paths stay identical.
	 *
	 * @param event Input event with text and source.
	 * @param ctx Extension context for cwd and UI.
	 * @returns Continue for non-intercepted input, handled for intercepted skill commands.
	 */
	pi.on("input", (event, ctx) => {
		// Never intercept extension-injected messages to prevent loops
		if (event.source === "extension") return { action: "continue" as const };
		// Allow config-blocked execution to fall through to other handlers
		if (state.configGate.blocked) return { action: "continue" as const };

		// Parse skill command from raw input
		const parsedSkillCommand = parseSkillCommandInput(event.text);
		if (!parsedSkillCommand) return { action: "continue" as const };

		// Check if this skill is opted-in for interception (read live config at execution time)
		if (!shouldInterceptSkillCommand(parsedSkillCommand.skillName, configStore.getConfig())) {
			return { action: "continue" as const };
		}

		// Parse workflow arguments from the task portion
		const parsedWorkflowArgs = parseSuperpowersWorkflowArgs(parsedSkillCommand.task);
		if (!parsedWorkflowArgs) {
			if (ctx.hasUI) ctx.ui.notify(`Usage: /skill:${parsedSkillCommand.skillName} <task>`, "error");
			return { action: "handled" as const };
		}

		// Resolve the Superpowers run profile with intercepted-skill entry
		const profile = resolveSuperpowersRunProfile({
			config: configStore.getConfig(),
			commandName: commandNameForInterceptedSkill(parsedSkillCommand.skillName) ?? `skill:${parsedSkillCommand.skillName}`,
			parsed: parsedWorkflowArgs,
			entrySkill: parsedSkillCommand.skillName,
		});

		// Build the prompt using the shared skill-entry helper
		const promptResult = buildResolvedSkillEntryPrompt({
			cwd: ctx.cwd,
			profile,
			resolveSkill: resolveAvailableSkill,
			resolveSkillNames: resolveSkills,
		});

		if ("error" in promptResult) {
			if (ctx.hasUI) ctx.ui.notify(promptResult.error, "error");
			return { action: "handled" as const };
		}

		// Arm the compaction-durability opt-in flag at dispatch time so the
		// session_compact/context re-injection handlers can re-arm the root
		// contract after compaction.
		state.superpowersActive = true;
		state.compactionSizing = null;
		state.rootLifecycleSkillNames = profile.rootLifecycleSkillNames ?? [];
		state.rootPromptProfile = profile;

		// Send the prompt to the agent with only flags visible in chat.
		skillCommandPromptDispatcher.send(
			buildSuperpowersVisiblePromptSummary({
				task: profile.task,
				useBranches: profile.useBranches,
				useSubagents: profile.useSubagents,
				useTestDrivenDevelopment: profile.useTestDrivenDevelopment,
				usePlannotatorReview: profile.usePlannotatorReview,
				worktrees: profile.worktrees,
			}),
			promptResult.prompt,
			ctx,
		);
		return { action: "handled" as const };
	});

	const resetSessionState = (ctx: ExtensionContext) => {
		state.baseCwd = ctx.cwd;
		state.currentSessionId = ctx.sessionManager.getSessionFile() ?? `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	};

	let configDiagnosticNotifiedForSession: string | null = null;
	let dependencyGuardNotifiedForSession: string | null = null;

	pi.on("session_start", (_event, ctx) => {
		resetSessionState(ctx);
		// Reset the compaction-durability opt-in flag at session start so
		// Superpowers state is never carried across sessions.
		state.superpowersActive = false;
		state.compactionSizing = null;
		state.rootLifecycleSkillNames = [];
		state.rootPromptProfile = null;
		if (state.configGate.message && ctx.hasUI && configDiagnosticNotifiedForSession !== state.currentSessionId) {
			configDiagnosticNotifiedForSession = state.currentSessionId;
			ctx.ui.notify(state.configGate.message, state.configGate.blocked ? "error" : "warning");
		}
		if (piSubagentsMissing && ctx.hasUI && dependencyGuardNotifiedForSession !== state.currentSessionId) {
			dependencyGuardNotifiedForSession = state.currentSessionId;
			ctx.ui.notify(PI_SUBAGENTS_MISSING_MESSAGE, "error");
		}
	});
	pi.on("session_shutdown", () => {
		// Nothing to clean up anymore
	});
}
