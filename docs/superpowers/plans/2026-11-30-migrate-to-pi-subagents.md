# Migrate the Superpowers workflow onto npm `pi-subagents` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the Superpowers workflow (brainstorm → spec → plan → SDD, Plannotator reviews, model tiers) on the npm `pi-subagents@~0.90.0` package and delete the hand-written subagent core (~11k lines), keeping only the thin Superpowers layer.

**Architecture:** The surviving thin layer keeps slash entrypoints (`/sp-*`), the root-prompt contract, the config store, the Plannotator review bridge, the opt-in guard, and compaction-durability. All execution, the `subagent` tool, child→parent comms, and agent loading are owned by pi-subagents. Our `superagents.modelTiers` config is reconciled at config load into `subagents.agentOverrides` in the user-level Pi settings file (`~/.pi/agent/settings.json`). Entrypoint definitions move to `agents-entries/` and are loaded by our own minimal loader; the 5 role agents stay in `agents/` and are loaded by pi-subagents via `pi-subagents.agents`.

**Tech stack:** TypeScript (Node `--experimental-strip-types` runtime, no build step), pi-coding-agent `>=1.2.0`, pi-subagents `~0.90.0` (hard dependency), node:test, biome, tsc.

**Spec:** `docs/superpowers/specs/2026-11-30-migrate-to-pi-subagents-design.md` (argues the plan; read both).

## Global Constraints

- Hard dependency `pi-subagents@~0.90.0` — tight pin; do not loosen.
- Pi peer dep `>=1.2.0`; no Pi < 1.2.0 support (user runs Pi 1.7.0).
- TypeScript only (AGENTS.md); no new plain JS source files — the existing `.mjs` install scripts are the documented exception.
- Package version bump **2.0.0** (breaking: our `subagent` tool, `subagent_done`/`caller_ping`, and the TUI disappear).
- No `resumeSession` port — SDD fix rounds dispatch a fresh `sp-implementer`.
- `--fork` / `sessionMode: fork` is dropped: CLI parser, root-prompt metadata, and docs (2.0.0 breaking, changelog entry required).
- No per-call `skill` override (skills stay per-agent frontmatter); sync dispatch only (no async/chain workflows).
- Thin layer stays ≤ ~2k lines; never re-add execution machinery to `src/`.
- After each change: update `README.md` (lean), `docs/configuration.md`, `docs/parameters.md`, `docs/skills.md`, `docs/worktrees.md`, and `CHANGELOG.md` (AGENTS.md). Every source file and non-trivial function gets a doc header.
- Exact upstream key shapes come from **Appendix A** (verified against the installed 0.90.0 source in Task 1), not from docs.

## Review Focus

1. **Upstream key-shape drift** — a 0.90.x rename of `subagents.agentOverrides` or the `defaultContext` frontmatter key makes the tier reconciler write nothing and agents silently lose tiers. Pinned by: Task 1 verification appendix, Task 4 reconciler tests, Task 8 sandbox-install e2e against the pinned version.
2. **Malformed user `~/.pi/agent/settings.json`** — reconciler must not clobber a file it cannot parse, and extension load must not crash. Pinned by: Task 4 "malformed settings file" test.
3. **Foreign keys / user edits in the settings file** — must be preserved value-for-value across reloads, with no write (mtime churn) when nothing changes. Pinned by: Task 4 idempotence + foreign-key preservation tests.
4. **pi-subagents absent** (user installed only our package) — startup must emit one clear one-shot error naming the exact `pi install npm:pi-subagents` fix; `/sp-*` commands must not crash. Pinned by: Task 5 guard unit test + Task 8 sandbox e2e.
5. **Parallel SDD semantics** — pi-subagents `workflow: "parallel"` + worktree isolation must reproduce dependency-ready dispatch; if semantics diverge, fall back to a documented sequential-only contract. Pinned by: Task 8 parallel e2e smoke + spec acceptance step 3 (manual).

**Builder calls (flagged, overridable by the reviewer):**

- **`roleTiers` config key (new)** — with `model: <tier>` removed from frontmatter, the role→tier association needs a home. It goes in our config as `superagents.roleTiers` (map: role agent name → tier name), defaulting to the current frontmatter assignments (`sp-recon`/`sp-research`/`sp-implementer` → `cheap`, `sp-review`/`sp-debug` → `max`). This is the only new `superagents.*` key; everything else is unchanged.
- **`superagents.tools`, `superagents.extensions`, top-level `maxSubagentDepth` become accepted-but-inactive** — the thin layer no longer owns subagent launches, so these can no longer be injected. Keys stay accepted in config (no user-config breakage) but are documented as inactive in 2.0.0; per-agent `tools`/`skills` frontmatter and `maxSubagentDepth: 0` frontmatter replace them.
- **`src/superpowers/config-writer.ts` is deleted** — its only caller was the removed TUI; the new settings-file writer is its replacement.
- **Runtime guard mechanism** — `createRequire(import.meta.url).resolve("pi-subagents")` at extension load (synchronous, no import side effects) plus a one-shot `session_start` UI notification.

---

## Task 1: Install pi-subagents and verify upstream shapes

**Files:**
- Modify: `package.json` (dependencies, peerDependencies, devDependencies)
- Modify: this plan file (append filled Appendix A)

**Interfaces:**
- Consumes: nothing
- Produces: `pi-subagents` importable in `node_modules`; Appendix A answers used by Tasks 4, 6, 8

- [x] **Step 1: Edit `package.json`**

Add to `dependencies`: `"pi-subagents": "~0.90.0"`.
Set `peerDependencies["@earendil-works/pi-coding-agent"]` to `">=1.2.0"`.
Bump all four `@earendil-works/*` `devDependencies` to `^1.7.0`.

- [x] **Step 2: Install**

Run: `pnpm install`
Expected: resolves `pi-subagents@0.90.x` without peer conflicts.

- [x] **Step 3: Verify the five upstream shape questions from installed source**

Inspect `node_modules/pi-subagents` source (not main-branch docs):
a. Settings-file key for per-agent model/thinking overrides — expected `subagents.agentOverrides.<agent>.model` / `.thinking`, read from the user Pi settings file (`~/.pi/agent/settings.json`), not pi-subagents' own config file.
b. Frontmatter fields honored in 0.90.0: `defaultContext` (and its values), `maxSubagentDepth`, `tools`, `skills`, `skillPath`, `model`.
c. Package manifest key that declares bundled agent dirs — expected `pi-subagents.agents`, paths relative to package root.
d. `subagent` tool launch schema: exact field names for single vs parallel dispatch, the blocking (non-async) flag, model override field, and how worktree isolation is expressed for parallel runs.
e. Runtime read path for `agentOverrides` (file + key) as implemented in 0.90.0.

- [x] **Step 4: Append filled Appendix A to this plan file**

Replace the Appendix A placeholder table rows with the verified values (exact key names + the source file/line that proved them). If a verified value differs from the spec's expectation, record the discrepancy and use the verified value in Tasks 4/6/8.

- [x] **Step 5: Typecheck**

Run: `pnpm run typecheck`
Expected: PASS.

- [x] **Step 6: Commit**

```bash
git add package.json pnpm-lock.yaml docs/superpowers/plans/2026-11-30-migrate-to-pi-subagents.md
git commit -m "build: add pi-subagents ~0.90.0 dependency and Pi >=1.2.0 peer"
```

---

## Task 2: Split agent files and rewrite role frontmatter

**Files:**
- Move: `agents/sp-brainstorm.md`, `agents/sp-plan.md`, `agents/sp-implement.md`, `agents/sp-implement-parallel.md` → `agents-entries/`
- Modify: `agents/sp-recon.md`, `agents/sp-research.md`, `agents/sp-implementer.md`, `agents/sp-review.md`, `agents/sp-debug.md` (frontmatter only; prompt bodies untouched)
- Modify: `package.json` (`files`, `pi-subagents` manifest key)
- Test: `test/unit/role-frontmatter.test.ts` (new)

**Interfaces:**
- Consumes: spec "Frontmatter rewrite" section (target frontmatter is fixed there)
- Produces: `agents/` = exactly the 5 role agents in pi-subagents format; `agents-entries/` = 4 entrypoint defs; `package.json` keys used by Task 8

- [x] **Step 1: Write the failing test `test/unit/role-frontmatter.test.ts`**

Test-local frontmatter parse (split on `---` lines; ~5 lines; Task 3's parser doesn't exist yet):
- For each of the 5 files in `agents/`: `model` and `session-mode` keys absent; `defaultContext === "fresh"`; `maxSubagentDepth === "0"`; `name` and `description` unchanged from the spec's current/target table; `tools` present only where the spec keeps it (`sp-implementer: "bash, write"`, `sp-debug: "bash"`); `skills` present only for `sp-debug` (`"systematic-debugging"`).
- `agents-entries/` contains exactly `sp-brainstorm.md`, `sp-plan.md`, `sp-implement.md`, `sp-implement-parallel.md`; each frontmatter has `kind: entrypoint`, `execution: interactive`, `command` equal to its name, and an `entrySkill`.
- `package.json`: `files` includes `"agents-entries/"`; manifest key `pi-subagents.agents === ["./agents"]`.

- [x] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test test/unit/role-frontmatter.test.ts`
Expected: FAIL (files/keys not yet moved or rewritten).

- [x] **Step 3: Move + rewrite files**

Move the 4 entrypoint files to `agents-entries/` (content unchanged). Rewrite each role frontmatter to the spec target, e.g. `sp-recon.md`:

```yaml
---
name: sp-recon
description: Superpowers reconnaissance specialist for bounded task discovery
maxSubagentDepth: 0
defaultContext: fresh
---
```

`package.json`: add `"agents-entries/"` to `files`; add top-level `"pi-subagents": { "agents": ["./agents"] }`.

- [x] **Step 4: Run test to verify it passes**

Run: `node --experimental-strip-types --test test/unit/role-frontmatter.test.ts`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add agents agents-entries package.json test/unit/role-frontmatter.test.ts
git commit -m "refactor(agents): split entrypoints, rewrite role frontmatter to pi-subagents format"
```

---

## Task 3: Entrypoint loader, slash trim, `--fork` removal

**Files:**
- Move: `src/agents/frontmatter.ts` → `src/slash/frontmatter.ts`
- Create: `src/slash/entrypoints.ts`
- Delete: `src/agents/agents.ts` (and the now-empty `src/agents/` dir)
- Modify: `src/slash/slash-commands.ts`, `src/superpowers/workflow-profile.ts`, `src/superpowers/skill-entry.ts`, `src/extension/index.ts`, `src/shared/skills.ts` (import path)
- Test: `test/unit/entrypoints.test.ts` (new); adapt `test/integration/slash-commands.test.ts`

**Interfaces:**
- Consumes: `parseFrontmatter(content: string): { frontmatter: Record<string, string>; body: string }` (moved, unchanged)
- Produces: `interface EntrypointAgent { name: string; description: string; command?: string; entrySkill?: string; skills?: string[] }`; `loadEntrypointAgents(entriesDir: string): EntrypointAgent[]` (missing dir → `[]`; `command` defaults to `name`; `skills` comma-split). `registerSlashCommands(pi, state, configSource, entriesDir: string, reloadConfig?)` — new `entriesDir` parameter replaces the internal `discoverAgents` call.

- [x] **Step 1: Write the failing test `test/unit/entrypoints.test.ts`**

- Temp dir with two entrypoint `.md` files (frontmatter: `name`, `description`, `command`, `entrySkill`, `skills: "a, b"`): `loadEntrypointAgents` returns both with parsed fields; `skills` split into `["a", "b"]`.
- File without `command` → `command === name`.
- Nonexistent dir → `[]`.

- [x] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test test/unit/entrypoints.test.ts`
Expected: FAIL (module does not exist).

- [x] **Step 3: Move the frontmatter parser and create the loader**

Move `src/agents/frontmatter.ts` → `src/slash/frontmatter.ts` (update `src/shared/skills.ts` import to `../slash/frontmatter.ts`). Create `src/slash/entrypoints.ts` with `EntrypointAgent` + `loadEntrypointAgents` (read non-recursively `*.md`, parse via `parseFrontmatter`, comma-split `skills`).

- [x] **Step 4: Trim `slash-commands.ts`**

- Replace `discoverAgents(...)` filtering with `loadEntrypointAgents(entriesDir)`; new `entriesDir` parameter on `registerSlashCommands`.
- Delete: `openSubagentsStatusOverlay`, `openSuperpowersSettingsOverlay`, the `subagents-status` command, `ctrl+alt+s` shortcut, `sp-settings` command, and all `../ui/*` + `@earendil-works/pi-ai` imports (incl. `SettingsModelOption`, `ConfigSource` overlay params).
- Usage string → `` `Usage: /${commandName} [lean|full|tdd|direct|subagents|no-subagents] <task>` `` (no `--fork`).

- [x] **Step 5: Remove `--fork` from the profile chain**

- `workflow-profile.ts`: delete `fork` from `ParsedSuperpowersWorkflowArgs` and `ResolvedSuperpowersRunProfile`, delete the `--fork` extraction in `extractExecutionFlags` (keep the now-simpler token parse), change `entrypointAgent?: AgentConfig` → `entrypointAgent?: EntrypointAgent` (import from `../slash/entrypoints.ts`).
- `skill-entry.ts`: drop the `fork:` line in `buildSkillEntryPromptInput`.
- `index.ts`: drop `fork:` from the `buildSuperpowersVisiblePromptSummary` call; `discoverEntrypointCommandNames` → built from `loadEntrypointAgents(path.join(packageRoot, "agents-entries"))`; pass `entriesDir` into `registerSlashCommands`.

- [x] **Step 6: Delete `src/agents/agents.ts`** and the empty `src/agents/` directory. *(executed in Task 5 — file still imported by execution layer until then; see ledger)*

- [x] **Step 7: Adapt `test/integration/slash-commands.test.ts`** (new loader/entries-dir wiring; drop fork/overlay assertions).

- [x] **Step 8: Verify**

Run: `pnpm run typecheck && node --experimental-strip-types --test test/unit/entrypoints.test.ts test/integration/slash-commands.test.ts`
Expected: PASS.

- [x] **Step 9: Commit**

```bash
git add -A
git commit -m "refactor(slash): entrypoint loader replaces agent discovery, drop --fork and TUI wiring"
```

---

## Task 4: Tier → `agentOverrides` reconciler + `roleTiers` config

**Files:**
- Move: `src/execution/config-validation.ts` → `src/extension/config-validation.ts`, `src/execution/config-migration.ts` → `src/extension/config-migration.ts` (imports of `config-store.ts` updated)
- Create: `src/extension/tier-reconciler.ts`, `test/unit/tier-reconciler.test.ts`
- Modify: `src/shared/types.ts` (`roleTiers`), `src/extension/config-store.ts` (wiring + options), `src/extension/config-validation.ts` (accept `roleTiers`), `default-config.json`, `config.example.json`

**Interfaces:**
- Consumes: Appendix A (settings-file key shape); `SuperpowersSettings` (types.ts)
- Produces (exact names used by Tasks 5+):
  - `MANAGED_ROLE_AGENTS: readonly string[]` = `["sp-recon", "sp-research", "sp-implementer", "sp-review", "sp-debug"]`
  - `interface AgentOverride { model?: string; thinking?: string }`
  - `resolveManagedOverrides(settings: SuperpowersSettings | undefined): Record<string, AgentOverride>` — for each `roleTiers` entry whose agent is in `MANAGED_ROLE_AGENTS`: tier missing from `modelTiers` → skip agent; resolved `model === "default"` (or absent) **and** no `thinking` → no entry for that agent; otherwise entry with the set fields.
  - `reconcileAgentOverrides(settingsPath: string, overrides: Record<string, AgentOverride>): { changed: boolean; error?: string }` — read-modify-write of the Pi settings file: missing file created only when there is something to write (shape `{"subagents":{"agentOverrides":{...}}}`); only `model`/`thinking` on the 5 managed agent names touched (agent key removed when it becomes empty); all foreign keys preserved; stable two-space JSON + trailing newline; compare canonicalized JSON and skip the write when equal (→ `changed: false`); unparseable file → no write, `{ changed: false, error }`.
  - `createRuntimeConfigStore(packageConfigDir, userConfigDir?, options?: { settingsPath?: string; getEntrypointCommands?: () => readonly string[] })` — default `settingsPath = path.join(os.homedir(), ".pi", "agent", "settings.json")`; reconciler runs after every config load; reconcile errors append a warning diagnostic (non-blocking).

- [x] **Step 1: Move the two config modules**

Move both files to `src/extension/`; update `config-store.ts` imports. Run `pnpm run typecheck` → PASS (pure move).

- [x] **Step 2: Add `roleTiers` to the config surface**

`types.ts`: `SuperpowersSettings.roleTiers?: Record<string, string>`. `config-validation.ts`: accept it; a tier name not present in `modelTiers` → warning diagnostic (`roleTiers_unknown_tier`). `default-config.json` + `config.example.json`: add `"roleTiers": { "sp-recon": "cheap", "sp-research": "cheap", "sp-implementer": "cheap", "sp-review": "max", "sp-debug": "max" }`.

- [x] **Step 3: Write the failing tests in `test/unit/tier-reconciler.test.ts`** (temp dirs via `fs.mkdtempSync`)

- `resolveManagedOverrides`: full mapping (model + thinking); `model: "default"` without `thinking` → agent absent from result; unknown tier → agent skipped, no throw; role name outside `MANAGED_ROLE_AGENTS` → ignored.
- `reconcileAgentOverrides` merge: existing settings file with foreign top-level keys, `subagents.agentOverrides.other-agent`, and nested objects → written file preserves all of them; managed agents get their `model`/`thinking`.
- Idempotence: second call returns `changed: false` and file content is byte-identical (no mtime churn — assert content equality).
- Omit-on-default: settings file already contains managed fields for an agent whose tier now resolves `model: "default"` + no `thinking` → fields removed; agent key removed when it becomes empty.
- Missing file: created with exactly `{"subagents":{"agentOverrides":{...}}}`, two-space indent, trailing newline.
- Malformed JSON file: returns `{ changed: false, error: <string> }`; file content unchanged.

- [x] **Step 4: Run tests to verify they fail**

Run: `node --experimental-strip-types --test test/unit/tier-reconciler.test.ts`
Expected: FAIL (module missing).

- [x] **Step 5: Implement `src/extension/tier-reconciler.ts`**

Per the Interfaces contract above. Record the Appendix A-verified key names in the module JSDoc header (module purpose, key shape, idempotence rule, failure modes).

- [x] **Step 6: Wire into `config-store.ts`**

`createRuntimeConfigStore` options param (per Interfaces); update the `index.ts` call site to the new options-object third argument; after each `loadRuntimeConfigState` success call `reconcileAgentOverrides(settingsPath, resolveManagedOverrides(config.superagents))`; on `error` append a warning `ConfigDiagnostic` (`agentOverrides_reconcile_failed`) to the gate diagnostics without blocking.

- [x] **Step 7: Run tests to verify they pass**

Run: `node --experimental-strip-types --test test/unit/tier-reconciler.test.ts test/unit/config-store.test.ts`
Expected: PASS (config-store tests may need the new options param — adapt there).

- [x] **Step 8: Commit**

```bash
git add -A
git commit -m "feat(config): reconcile model tiers into pi-subagents agentOverrides settings"
```

---

## Task 5: Delete the hand-written core; trim shared; runtime guard

**Files:**
- Delete: rest of `src/execution/*`; `src/agents/agents.ts` + the empty `src/agents/` dir (carried from Task 3 step 6); all of `src/ui/*`; `src/shared/schemas.ts`, `formatters.ts`, `message-utils.ts`, `tool-registry.ts`, `tool-utils.ts`, `utils.ts`, `thinking-levels.ts`, `artifacts.ts`; `src/superpowers/config-writer.ts`
- Modify: `src/shared/types.ts` (trim), `src/shared/skills.ts` (trim), `src/extension/index.ts` (632 → ~150)
- Delete (dead unit suites): `test/unit/child-runner.test.ts`, `execution-planner.test.ts`, `jsonl-writer.test.ts`, `lifecycle-signals.test.ts`, `parallel-utils.test.ts`, `pi-args.test.ts`, `pi-spawn.test.ts`, `recursion-guard.test.ts`, `render-helpers.test.ts`, `result-delivery.test.ts`, `run-history.test.ts`, `schemas.test.ts`, `session-mode.test.ts`, `sp-settings-picker-helpers.test.ts`, `sp-settings.test.ts`, `subagent-result-lines.test.ts`, `subagents-status.test.ts`, `superagents-config.test.ts`, `superpowers-config-writer.test.ts`, `superpowers-policy.test.ts`, `thinking-levels.test.ts`, `tool-registry.test.ts`, `types-fork-preamble.test.ts`, `worktree.test.ts`
- Keep (verify green): `agent-prompts`, `role-frontmatter`, `entrypoints`, `compaction-durability`, `config-store`, `config-validation`, `config-migration`, `default-config`, `package-manifest`, `local-extension-install`, `path-handling`, `plannotator-bridge`, `subagent-state`, `ts-loader`, `superpowers-prompt-dispatch` + adapt the rest in Task 7

**Interfaces:**
- Consumes: `loadEntrypointAgents` (Task 3), `createRuntimeConfigStore` (Task 4)
- Produces: `index.ts` registers exactly: `superpowers_plan_review`, `superpowers_spec_review`, `/sp-*` commands, opt-in guard, compaction handlers, input interception, pi-subagents guard. No `subagent`/lifecycle tool registrations remain. `canResolvePackage(packageName: string): boolean` (exported from `index.ts` or a small `src/extension/dependency-guard.ts` — implementer's choice, testable name).

- [x] **Step 1: Trim `src/extension/index.ts`**

Delete: `getSubagentSessionRoot`, executor creation, `effectiveParallelTaskCount`, `configBlockedResult`, `SubagentDoneParams`/`CallerPingParams`/`subagentDoneTool`/`callerPingTool`/`getRequiredChildSessionFile`, the `subagent` tool definition + its registration, `renderSubagentResult` import, `tool_result` listener, artifact cleanup (`cleanupAllArtifactDirs`, `cleanupOldArtifacts`, `getArtifactsDir`, `DEFAULT_ARTIFACT_CONFIG`, `cleanupSessionArtifacts`), `discoverAgents` import. Keep `resolveArtifactContent` (the plannotator tools need it).
Add the pi-subagents guard: at load, `canResolvePackage("pi-subagents")` via `createRequire(import.meta.url).resolve`; on failure `console.error` the one-shot message `pi-subagents is missing. Install it with: pi install npm:pi-subagents` and set a flag; on `session_start`, if the flag is set notify via `ctx.ui.notify(..., "error")` once per session. Keep: `resolvePackageRoot`, state, config store (+ gate notify), both plannotator tools, slash registration, compaction handlers, opt-in guard, skill-command input interception, `session_start`/`session_shutdown`.
Trim `SubagentState` usage: drop `lastUiContext` (no remaining reader); keep `currentSessionId` (gate notify uses it).

- [x] **Step 2: Delete the core**

Delete the files listed above (everything in `src/execution/` — `config-validation.ts`/`config-migration.ts` already moved in Task 4 — all of `src/ui/`, the listed `src/shared/*` files, `src/superpowers/config-writer.ts`).

- [x] **Step 3: Trim `src/shared/types.ts` and `src/shared/skills.ts`**

Keep in `types.ts`: `ThinkingLevel` re-export, `ModelTierConfig`/`ModelTierSetting`, `TaskScheduling`, `ReviewCadence`, `SuperpowersCommandPreset`, `SuperpowersSettings` (drop nothing — `tools`/`extensions` stay accepted-but-inactive), `ExtensionConfig` (drop top-level `maxSubagentDepth`), `ConfigGateState`, `ConfigDiagnostic`, `SubagentState` (minus `lastUiContext`), minimal `Details`/`SingleResult` (plannotator tool result shape), `ResolvedSuperpowersRunProfile` import (SubagentState uses it).
Delete from `types.ts`: `SessionMode`, `TaskDeliveryMode`, `Usage`, `TruncationResult`, `MaxOutputConfig`, `AgentProgress`/`ProgressSummary`, execution-result/lifecycle/delivery types, `DEFAULT_ARTIFACT_CONFIG`/`ArtifactConfig`, fork preamble + `wrapForkTask`, depth-guard constants, `DisplayItem`/`ErrorInfo`, `RunSyncOptions` and friends.
Keep in `skills.ts`: `SkillSource`, `SkillDiscoveryOptions`, `ResolvedSkill`, `buildSkillPathsForTest`, `resolveSkillPath`, `resolveSkills`, `discoverAvailableSkills`, `resolveAvailableSkill`, `clearSkillCache` + internal helpers. Delete: `ExecutionSkillResolution`, `getPublishedExecutionSkills`, `buildLoadSkillsOptionsForPi`, `resolveExecutionSkills`, `buildSkillInjection`, `normalizeSkillInput`, `getAvailableSkillNames`, `buildGitPackageSkillPathsForTest`.

- [x] **Step 4: Delete the dead unit suites** (list above) and make `pnpm run typecheck && pnpm run test:unit` green, adapting the kept suites that broke on imports (e.g. `config-validation`/`config-migration` path changes).

- [x] **Step 5: Guard unit test** — add to `test/unit/dependency-guard.test.ts`: `canResolvePackage("pi-subagents")` returns `true` (installed in this repo); `canResolvePackage("@definitely-not-installed-xyz")` returns `false`.

- [x] **Step 6: Verify**

Run: `pnpm run typecheck && pnpm run test:unit`
Expected: PASS. Confirm `src/` total line count is ≤ ~2k (`find src -name "*.ts" | xargs wc -l | tail -1`). *(re-baselined to ~4.2k — see ledger ruling)*

- [x] **Step 7: Commit**

```bash
git add -A
git commit -m "refactor: delete hand-written subagent core, trim shared, add pi-subagents runtime guard"
```

---

## Task 6: Root-prompt tool-contract rewrite

**Files:**
- Modify: `src/superpowers/root-prompt.ts`, `src/superpowers/skill-entry.ts` (input type already fork-free from Task 3)
- Test: adapt `test/unit/superpowers-root-prompt.test.ts` (and `test/unit/root-prompt.test.ts`)

**Interfaces:**
- Consumes: Appendix A (pi-subagents launch fields); `ResolvedSuperpowersRunProfile` (fork-free)
- Produces: `buildSuperpowersRootPrompt(input: SuperpowersRootPromptInput)` where `SuperpowersRootPromptInput` no longer has `fork`; visible summary has no `sessionMode:` line

- [x] **Step 1: Write failing tests** (adapt existing suites)

- `buildMetadata`/visible summary: no `fork`, no `sessionMode:` line for any profile.
- Delegation contract (enabled) contains the pi-subagents dispatch wording from Appendix A (single + parallel field names) and does **not** contain `resumeSession`, `pi-subagents-compatible fork`, or "no async, chain".
- Delegation contract contains the task-brief instruction: when `useTestDrivenDevelopment` is set, dispatched task text must begin with `Implementer mode: tdd` (or `direct`); review-scope marker lines carried in the task text for `sp-review`.
- SDD adapter contract (per-task cadence): contains "dispatch a fresh `sp-implementer`" for fix rounds; does not contain `resumeSession`.
- Disabled subagents path: unchanged behavior ("Do not call `subagent`").

- [x] **Step 2: Run tests to verify they fail.** Run: `node --experimental-strip-types --test test/unit/superpowers-root-prompt.test.ts`

- [x] **Step 3: Rewrite `root-prompt.ts`**

- `buildMetadata` + `buildSuperpowersVisiblePromptSummary`: drop `fork`/`sessionMode`.
- `buildDelegationContract(useSubagents, useTestDrivenDevelopment)`: describe pi-subagents' `subagent` launch fields per Appendix A; keep "omit model overrides during normal dispatch" (tiers arrive via `agentOverrides`); add the task-brief instruction (implementer mode line; task text carries Superpowers-specific flags, tool arguments do not).
- `buildTaskSchedulingContract`: parallel branch references the Appendix A parallel fields + worktree isolation; sequential branch unchanged.
- `buildSddAdapterContract`: replace the `resumeSession` line with "When review finds issues, dispatch a fresh `sp-implementer` with the fix brief — there is no resume mechanism."
- `buildWorktreeContract`: enabled branch — isolation is performed by pi-subagents per Appendix A; disabled branch unchanged.
- Plannotator + branch + task-tracking contracts: unchanged.

- [x] **Step 4: Run tests to verify they pass.** Run: `node --experimental-strip-types --test test/unit/superpowers-root-prompt.test.ts test/unit/root-prompt.test.ts`

- [x] **Step 5: Commit** `git add -A && git commit -m "feat(root-prompt): rewrite tool contract for pi-subagents launch fields"`

---

## Task 7: Adapt the remaining unit and integration tests

**Files:**
- Adapt: `test/unit/config-store.test.ts` (options param + reconcile), `config-validation.test.ts` (new path, `roleTiers` diagnostics), `config-migration.test.ts` (new path), `default-config.test.ts` (expect `roleTiers` key), `package-manifest.test.ts` (files + `pi-subagents.agents` + deps + version), `local-extension-install.test.ts`, `agent-prompts.test.ts` (role-agent file expectations), `path-resolution.test.ts` (drop the agent-discovery section, keep skill paths), `skills-compat.test.ts`/`skills-git.test.ts` (trimmed skills.ts), `superpowers-workflow-profile.test.ts` (no fork), `superpowers-skill-entry.test.ts`, `compaction-durability.test.ts`
- Delete (integration): `caller-ping-lifecycle`, `detect-error`, `error-handling`, `fork-context-execution`, `parallel-execution`, `parallel-sdd-execution`, `render-fork-badge`, `single-execution`, `superpowers-packets`
- Keep/adapt (integration): `compaction-durability`, `config-gating`, `plannotator-review-tool`, `skill-entry-interception`, `slash-commands`, `skill-git-package` (if it tests skill discovery)

**Interfaces:**
- Consumes: all Tasks 1–6 surfaces
- Produces: green `pnpm run test:unit && pnpm run test:integration`

- [ ] **Step 1: Delete the dead integration suites** (list above).
- [ ] **Step 2: Adapt the kept suites** listed above until:

Run: `pnpm run typecheck && pnpm run test:unit && pnpm run test:integration`
Expected: PASS.

- [ ] **Step 3: Commit** `git add -A && git commit -m "test: adapt surviving suites to the thin layer"`

---

## Task 8: E2E smoke (sandbox)

**Files:**
- Modify: `test/e2e/e2e-sandbox-install.test.ts`, `test/e2e/e2e-sandbox.test.ts`, `test/e2e/e2e-tool.test.ts`
- Modify (if needed): `test/support/mock-pi.ts` / `helpers.ts`

**Interfaces:**
- Consumes: Appendix A; packed package with `pi-subagents` hard dependency; `pi-subagents.agents: ["./agents"]`
- Produces: green `pnpm run test:e2e` (harness-unavailable or npm-registry-unavailable → existing skip behavior, not failure)

- [x] **Step 1: `e2e-sandbox-install.test.ts`**

Sandbox install now installs **both** packages (ours from the local pack; `pi-subagents` from the registry with the existing `isNpmRegistryUnavailable` skip logic, or from the local `node_modules/pi-subagents` tarball if the harness supports local tarballs — implementer's choice, documented in the test header). `EXPECTED_TOOLS = ["subagent", "superpowers_plan_review", "superpowers_spec_review"]` (`subagent` now registered by pi-subagents). Keep the manifest assertions; add: installed profile contains our `agents/` dir discoverable via `pi-subagents.agents`.

- [x] **Step 2: `e2e-sandbox.test.ts`**

Load both extensions (ours + pi-subagents' entry from `node_modules`) in one `createTestSession`. Assert: extension loads without errors; all three tools registered; a scripted model call `subagent({ agent: "sp-recon", task: "..." })` returns a non-error tool result (child handled by the existing mock-pi mechanism — adapt `mock-pi.ts` to pi-subagents 0.90's spawn mechanism if its child protocol differs; record any harness wiring change in the test header).

- [x] **Step 3: `e2e-tool.test.ts`** — three smokes (same harness):

- Single dispatch: `subagent({ agent: "sp-recon", task })` → result text contains the mocked child output.
- Parallel dispatch: `subagent({ tasks: [{ agent, task }, { agent, task }], <parallel fields per Appendix A> })` → both child outputs present in the result (assert 2 results/entries, not just 1).
- Spec review fail-soft: scripted model call `superpowers_spec_review({ specContent: "..." })` with Plannotator unavailable → result text contains "Continue with the normal" (fail-soft fallback wording from the tool).

- [x] **Step 4: Verify**

Run: `pnpm run test:e2e`
Expected: PASS (or harness/registry skip with reason printed). If the sandbox cannot drive pi-subagents' child spawn at all, keep Steps 2–3 at the registration + fail-soft level, record the gap in Appendix A, and note that full dispatch verification moves to manual acceptance (spec step 3).

*(State: harness `@marcfargas/pi-test-harness` not installed — needs network — so e2e skip-clean (`tests 0, pass 0, fail 0`, all suites skipped with reason). Adapted: sandbox-install adds our agents/ assertion; sandbox loads both extensions + asserts 3 tools register + single dispatch; tool tests add parallel dispatch (Appendix A shape `{workflow:"parallel", args:{tasks:[...]}}`, asserting 2 child results) and spec-review fail-soft `/Continue with the normal/`. Skip guard preserved on every harness-dependent block. Parallel/spec-review assertions structurally correct vs Appendix A but unexecuted → full dispatch verification is manual per Step 4 guidance.)*

- [x] **Step 5: Commit** `git add -A && git commit -m "test(e2e): sandbox smoke for two-package install and pi-subagents dispatch"`

---

## Task 9: Packaging and install story

**Files:**
- Modify: `package.json` (version), `install.mjs`, `scripts/migrate-package-install.ts` (source of the generated script), `scripts/local-extension-install.ts`; rebuild `scripts/migrate-package-install.mjs`

**Interfaces:**
- Consumes: Tasks 1–8
- Produces: published 2.0.0 package; user-facing two-package install; install-time config-migration note

- [x] **Step 1: Version bump** `package.json` → `"version": "2.0.0"`.
- [x] **Step 2: Install scripts**

`install.mjs`: help text + install flow mention both `pi install npm:pi-subagents` and `pi install npm:@teelicht/pi-superagents`; add the config-migration note for existing users: `modelTiers` stays; TUI settings are gone; tiers take effect via the Pi settings-file mapping; top-level `maxSubagentDepth` and `superagents.tools`/`extensions` are inactive in 2.0.0.
`scripts/migrate-package-install.ts`: emit the same note (drop TUI-only migrations); rebuild via `pnpm run build:install-scripts` (generated `scripts/migrate-package-install.mjs` — do not hand-edit the generated file).
`scripts/local-extension-install.ts`: local debug install loads both packages (ours + `node_modules/pi-subagents`).

- [x] **Step 3: Adapt `test/unit/local-extension-install.test.ts`** to the two-package behavior; run it → PASS.
- [x] **Step 4: Commit** `git add -A && git commit -m "release: 2.0.0 packaging and two-package install story"`

*(State: version → 2.0.0; install.mjs help now documents both packages + config-migration note (modelTiers stays, TUI gone, tiers via `subagents.agentOverrides`, maxSubagentDepth/superagents.tools/extensions inactive); migrate-package-install.ts source had no TUI migration to drop — generated .mjs rebuilt byte-identical; local-extension-install.ts merges both packages (primary wins) with hardened parser for npm-12 object output; test 8/8 pass. Generated mjs confirmed current + no tui/settings.json patterns.)*

---

## Task 10: Docs, CHANGELOG, full QA, manual acceptance

**Files:**
- Modify: `README.md` (lean), `docs/configuration.md`, `docs/parameters.md`, `docs/skills.md`, `docs/worktrees.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: everything above
- Produces: `pnpm run qa` green; manual acceptance checklist complete

- [ ] **Step 1: Docs** (spec "Docs" section, verbatim intent):
  - `README.md`: drop the fork framing → "a Superpowers-workflow layer on top of pi-subagents"; installation = two `pi install` lines; keep it lean (basic description + install + references to `docs/`).
  - `docs/configuration.md`: the config split — `superagents.*` in our extension config (`~/.pi/agent/extensions/subagent/config.json`), `subagents.agentOverrides` written by us into `~/.pi/agent/settings.json`; `roleTiers` surface; managed-field ownership (`model` + `thinking` for the 5 role agents only; user edits to managed fields are overwritten on next load — documented); `tools`/`extensions`/top-level `maxSubagentDepth` accepted-but-inactive.
  - `docs/parameters.md`: new tool contract (Appendix A fields); `--fork` removed (2.0.0); Superpowers-specific flags (TDD mode, review cadence, worktree policy) ride in the task brief text, not tool arguments.
  - `docs/skills.md`: per-call `skill` override lost — skills are per-agent frontmatter (documented trade-off).
  - `docs/worktrees.md`: worktree isolation owned by pi-subagents; `worktrees.enabled` semantics per Appendix A; parallel SDD fallback note if Task 8 found divergent semantics.
- [ ] **Step 2: `CHANGELOG.md`** — short 2.0.0 entry: migrated to npm `pi-subagents@~0.90.0`; `subagent` tool/TUI/fork/resumeSession removed; tier mapping now via `roleTiers` → `subagents.agentOverrides` in the Pi settings file; two-package install.
- [ ] **Step 3: Full QA**

Run: `pnpm run qa`
Expected: PASS (biome + tsc + unit + integration + e2e).

- [ ] **Step 4: Manual acceptance (clean Pi 1.7.0 profile)** — spec "Verification / acceptance" steps 2–3, executed by the human:
  1. `pi install npm:pi-subagents && pi install npm:@teelicht/pi-superagents` — extension starts without errors.
  2. Uninstall pi-subagents in the same profile → startup shows the guarded one-shot error naming the fix.
  3. `/sp-brainstorm` on a tiny task → spec saved + Plannotator review opens.
  4. `/sp-implement` on a small task (sequential SDD, fresh implementer per fix round) → plan executed, reviewed per cadence.
  5. `/sp-implement-parallel` with `worktrees.enabled: true` → worktree isolation + merge verified; FleetView shows runs.
  6. Change a `modelTiers` value in our config → new child runs pick up the model via `agentOverrides` (visible in FleetView/child logs).

- [ ] **Step 5: Commit** `git add -A && git commit -m "docs: 2.0.0 migration docs and changelog"`

---

## Appendix A — Verified upstream shapes (pi-subagents 0.90.0)

Filled in by Task 1 against the **installed** package source. Until filled, Tasks 4/6/8 must not finalize key names — they read from this table.

| Question | Verified value | Evidence (file:line in node_modules/pi-subagents) |
|---|---|---|
| A. Settings-file key for per-agent overrides | `subagents.agentOverrides.<agent>` object; entry fields include `model` (non-empty string, or `false` to reset) and `thinking` (`off`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max`, or `false`), plus `systemPromptMode`, `inherit*`, `skills`, `tools`, `defaultContext`, `fast`, `machine`, `defaultProvider`, etc. Read from the **user Pi settings file** `<agentDir>/settings.json` (default `~/.pi/agent/settings.json`; `PI_CODING_AGENT_DIR` overrides). Project-scoped overrides live in `<projectRoot>/.pi/settings.json`. There is also a sibling key `subagents.agentOverridesByProvider.<provider>.<agent>`. | `src/agents/agents.js:950` (`readSubagentSettings`), `:953` (strict settings read), `:1050` (`subagentsObject.agentOverrides`), `:1068-1073` (per-agent entry parse), `:1075-1089` (`agentOverridesByProvider`), `:811` (`model` field), `:823-829` (`thinking` field), `:663-664` (`getUserAgentSettingsPath` = `agentDir/settings.json`), `src/shared/utils.js:83-91` (`getAgentDir`, default `~/.pi/agent`) |
| B. Frontmatter fields honored (defaultContext values, maxSubagentDepth, tools, skills, skillPath, model) | All honored: `defaultContext` — values `"fork"` or `"fresh"` only (anything else ignored as unset); `maxSubagentDepth` — non-negative integer; `tools` — quoted tool list (also `excludeTools`, `mcpDirectTools`); `skills` — list; `skill` is an accepted alias for `skills`; `skillPath` — list of paths; `model` — string. (Also honored but out of scope: `thinking`, `fast`, `async`, `timeoutMs`, `outputMode`, `acceptance`, `acceptanceRole`, `permissions`, `toolBudget`, `outputSchema`, `machine`, `launcher`, `runner`, `advertise`, `aliases`, `allowedAgents`, `defaultReads`, `extensions`, `subagentOnlyExtensions`, `inheritProjectContext`, `inheritGlobalContext`, `inheritSkills`, `systemPromptMode`, `memory`.) | `src/agents/agents.js:1999-2003` (`defaultContext` fork/fresh), `:2070` + `:2092-2094` (`maxSubagentDepth`), `:1966-1968` (`tools`), `:1978-1979` (`skill` / `skills`), `:1980` (`skillPath`), `:2120` (`model`) |
| C. Manifest key for bundled agent dirs | `pi-subagents.agents` in the package's `package.json` — string array of dirs **resolved relative to the package root**; sibling key `pi.subagents.agents` is also accepted (both merged). `agents` and `chains` arrays are supported. Note: pi-subagents' own 15 bundled agents do NOT use the manifest key — they are a compiled builtin list loaded from `<pkg>/agents` (`BUILTIN_AGENTS_DIR`), so a first-party agent is `builtin`-scoped, while third-party packages (like ours) must declare `pi-subagents.agents`. | `src/agents/agents.js:268-295` (`extractSubagentPathsFromPackageRoot`: `pkg["pi-subagents"]` at `:276-279`, `pi.subagents` at `:280-286`, `root.agents` resolution at `:290-291`), `src/agents/agents.js:2235` (`BUILTIN_AGENTS_DIR = <pkg>/agents`), `src/agents/builtin-names.js:1-17` (builtin agent names) |
| D. `subagent` tool launch schema (single/parallel fields, async flag, model override, worktree isolation) | Model-facing `SubagentParams` top level: `agent`, `task`, `workflow`, `args`, `async`, `model`, `cwd`, `worktree`, `output`, `action`, `id`, `message`, `options` (opaque object holding every other field), `label`. **Single dispatch:** `{agent, task}`. **Parallel dispatch:** `{workflow: "parallel", args: {tasks: [{agent, task, cwd?, model?}, ...]}}` (results in order). **Blocking (non-async) flag:** there is no separate flag — `async: false` blocks the parent (`async` defaults to `asyncByDefault`). **Model override:** `model` (string `provider/id`; a `:off…:max` suffix overrides the agent's thinking default). **Worktree isolation for parallel runs:** top-level `worktree: true` ("Isolate each workflow child in a managed git worktree; child worktree:false overrides default"); `isolation: "none"|"worktree"` exists only in the flat/RPC schema and is stripped from the model-facing schema. | `src/extension/schemas.js:136-137` (`agent`/`task`), `:203-207` (`workflow`/`args`), `:221` (`async: false` blocks parent), `:251` (`model`), `:214` (`worktree`), `:213` + `:267` (`isolation` flat-only, removed from model schema), `:272-278` (`ModelTopLevelProperties`/`SubagentParams`), `src/extension/tool-description.js:17` (single vs parallel call convention), `src/extension/index.js:698-705` (tool registration + `flattenSubagentToolOptions`) **Task 8 e2e smoke** uses these exact shapes (`{agent,task}` single; `{workflow:"parallel",args:{tasks:[...]}}` parallel) in `test/e2e/`. Full child-spawn dispatch verification is manual pending install of the optional `@marcfargas/pi-test-harness` (network unavailable at authoring); E2E suites currently SKIP cleanly with reason "pi-test-harness not available" rather than fail. |
| E. Runtime read path for agentOverrides | User scope: `readSubagentSettings(getUserAgentSettingsPath())` with `getUserAgentSettingsPath() = <agentDir>/settings.json` (default `~/.pi/agent/settings.json`, i.e. Pi's user settings file — not pi-subagents' own config file). Project scope (only when project trusted): `readSubagentSettings(getProjectAgentSettingsPath(cwd))` = `<projectRoot>/.pi/settings.json`. Both are parsed by `readSubagentSettings` (`subagents` key), merged via `applyBuiltinOverrides` with user→project precedence for `model`/`fast`/`thinking` fields, then projected per provider with `selectProviderOverrides`. | `src/agents/agents.js:2439-2440` (settings paths in discovery), `:2554` + `:2559` (user/project `readSubagentSettings` calls), `:663-669` (path helpers), `:1377` (`applyBuiltinOverrides`), `:2582` (override application), `:1050` + `:1102-1113` (`agentOverrides` parse; `selectProviderOverrides`) |
