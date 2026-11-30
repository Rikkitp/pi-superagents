# Design: Migrate the Superpowers workflow onto npm `pi-subagents`

Date: 2026-11-30 · Status: proposed (awaiting approval) · Source plan: `plans/migrate-to-npm-pi-subagents.md`

## Intent and why

`@teelicht/pi-superagents` is a pi-subagents fork that ships ~12,455 lines of
hand-written subagent machinery (`src/execution/` 5,953, `src/shared/` 1,933,
`src/ui/` 1,475, `src/agents/` 323) plus a ~2,300-line Superpowers-specific layer
(`src/superpowers/`, `src/slash/`, `src/integrations/`, `src/extension/`).

Upstream `pi-subagents` (nicobailon) has moved fast (0.3 → 0.90.0) and the fork
diverges further with every release. The goal is to stop maintaining the fork
machinery entirely: run the Superpowers workflow on the plain npm package
`pi-subagents@~0.90.0` and keep only the thin Superpowers layer.

## Goals

1. The Superpowers workflow (brainstorm → spec → plan → sequential/parallel SDD,
   review cadence, Plannotator spec/plan review, opt-in gate, model tiers) works
   on pi-subagents' `subagent` tool.
2. Delete the hand-written core (~11k lines: execution, ui, agent loader, most of
   shared) and its tests.
3. One coherent config story: `superagents.*` in our extension config file;
   `subagents.*` where pi-subagents reads them (see Config plan).
4. Install = two `pi install` lines; hard version pin; clear startup error when
   pi-subagents is missing.
5. `pnpm run qa` green; manual e2e in a clean Pi 1.7.0 profile.

## Non-goals

- No file-based `resumeSession` port — SDD fix rounds dispatch a fresh implementer
  (user-approved approximation).
- No forked-context mode — `--fork` is dropped in 2.0.0 (user-approved breaking
  change).
- No per-call `skill` override (skills stay per-agent) — documented trade-off.
- No `/sp-settings` TUI, no `/subagents-status` overlay — pi-subagents' FleetView,
  `/subagents-fleet`, and config docs replace them (user-approved).
- No async/chain workflows; sync dispatch only (the tool supports async, but the
  Superpowers root contract does not use it).
- No Pi < 1.2.0 support.

## Anti-goals (what would make this a failure)

- Chasing pi-subagents releases more often than their major bumps.
- The thin layer re-growing beyond ~2k lines.
- Tiers configured in our config not reaching child runs.
- Broken `/sp-*` entrypoints or lost compaction re-arm of the Superpowers contract.

## Constraints

- Hard dependency `pi-subagents@~0.90.0` (upstream moves fast; tight pin per plan).
- Pi peer dep bump `^0.87.0 → >=1.2.0` (user runs Pi 1.7.0; effectively forced).
- TypeScript only (AGENTS.md); docs + CHANGELOG updates required after each change.
- Package version bump **2.0.0** (breaking: our `subagent` tool and TUI disappear).

## Approaches considered

1. **Thin layer over pi-subagents (chosen).** Delete the core, adapt the surviving
   layer. Trades: upstream schema dependence and a one-time migration cost for
   eliminating the maintenance burden that motivated this project.
2. **Keep the fork, resync periodically.** No migration cost, but ~11k lines of
   permanent maintenance and upstream drift already breaking the fork
   (chain/tasks removed upstream). Ruled out by user decision.
3. **Loosely-coupled sibling install, no hard dependency.** Marginally better
   drift tolerance, but loses the version pin and typed contracts the tier mapping
   and startup guard need, and can't guard cleanly when pi-subagents is absent.
   Rejected.

## Decisions

User decisions (plan, 2026-07): migrate only the Superpowers workflow; drop the
TUI and status overlay; fresh implementer per fix round (no resume port).

Confirmed in brainstorm (2026-11-30):

- **`compaction-durability.ts` stays** (it is Superpowers-contract machinery, not
  execution core) — adapted to the new imports.
- **No legacy migration.** The package is single-user (owner-only); there are no
  external 1.x installs to retire. No installer migration/retirement code —
  2.0.0 assumes a fresh two-package install.
- **`--fork` / `sessionMode: fork` is dropped** as a 2.0.0 breaking change.
  The root contract defaults to fresh/lineage-only children; the flag is removed
  from the CLI parser, root-prompt metadata, and `docs/parameters.md`.
  Changelog entry required.

Builder calls (flagged for review, overridable):

- **Version 2.0.0** — breaking release.
- **Tier mapping target**: `subagents.agentOverrides` is a settings-level key that
  pi-subagents reads from the **Pi settings file** (user-level
  `~/.pi/agent/settings.json`), *not* from pi-subagents' own config file
  (`~/.pi/agent/extensions/subagent/config.json`). Our writer targets the user
  settings file. (Verified against upstream docs; exact key shape to be confirmed
  against installed 0.90.0 source in step 1 — see Left to the builder.)
- **Entrypoint definitions move to `agents-entries/`** and are excluded from the
  pi-subagents agent list. A minimal frontmatter parser (current
  `src/agents/frontmatter.ts`, 29 lines) plus a small entrypoint loader survive in
  the slash module, because pi-subagents does not load entrypoint definitions.
- **Install model**: hard dependency (pinning + typed imports) *and* user-facing
  two-package install (pi-subagents' own extension must load as a top-level
  package for its tool/FleetView). Runtime guard emits a clear one-shot error
  naming the fix if pi-subagents is absent.
- **Reconciliation is idempotent**: tier → `agentOverrides` mapping is computed at
  config load and written only when the settings file would actually change
  (no mtime churn).

## Scope: what stays, what goes

| Area | Status |
|---|---|
| `src/execution/*` (5,953) | **DELETE** |
| `src/shared/*` (1,933) | **TRIM** to the types the thin layer imports |
| `src/ui/*` (1,475) | **DELETE** |
| `src/agents/agents.ts` (294 of 323) | **DELETE** — pi-subagents loads role agents itself |
| `src/agents/frontmatter.ts` (29) | **MOVE** to the slash module (entrypoint loading) |
| `src/superpowers/*` (1,122) | **KEEP** (adapt imports; `root-prompt.ts` rewritten) |
| `src/slash/slash-commands.ts` (284) | **KEEP** `/sp-*` registration; drop status/settings overlay wiring; new entrypoint loader |
| `src/integrations/plannotator.ts` (210) | **KEEP** |
| `src/extension/superpowers-opt-in.ts` (130) | **KEEP** |
| `src/extension/compaction-durability.ts` (~164) | **KEEP** — adapt imports (brainstorm decision) |
| `src/extension/config-store.ts` (229) | **KEEP** — add tier → settings-file reconciliation |
| `src/extension/index.ts` (632 → ~150) | **ADAPT** — plannotator tools, opt-in, compaction handlers, `/sp-*` registration; delete executor wiring + `subagent`/lifecycle tool registrations |
| `agents/*.md` (9) | **SPLIT**: 5 role agents stay in `agents/` (frontmatter rewritten); 4 entrypoints → `agents-entries/` |
| `test/` | Delete suites for removed modules (~80% of unit); keep/adapt the rest; add e2e smoke |

## Contract mapping (ours → pi-subagents 0.90)

| Ours | pi-subagents equivalent | Notes |
|---|---|---|
| `subagent(agent, task, tasks[], sessionMode, skill, resumeSession)` sync-only tool | pi-subagents' `subagent` tool (model-driven launch fields) | Rewrite tool-contract text in root prompt/docs: drop "pi-subagents-compatible fork", "no async/chain" claims |
| `sessionMode: lineage-only` (role default) | frontmatter `defaultContext: fresh` | Fresh child, no inherited turns — accepted approximation |
| `model: <tier>` frontmatter + `superagents.modelTiers` | `subagents.agentOverrides.<agent>.model` / `.thinking` in the Pi settings file | Tier `"default"` → omit override. Keep `modelTiers` config surface; TUI gone |
| `maxSubagentDepth: 0` | same frontmatter field | verified in upstream frontmatter docs |
| `tools: bash, write` | same frontmatter field | verified |
| `skills: systematic-debugging` (+ `skillPath`) | same frontmatter fields | verified; per-call `skill` override lost — documented |
| Parallel `tasks[]` + worktrees | `workflow: "parallel"` / `runs.all` + worktree isolation | Verify dependency-ready SDD e2e; fall back to sequential-only if semantics diverge |
| `resumeSession` (JSONL, implementer-only) | **dropped** | fresh implementer per fix round (user-approved) |
| Child→parent lifecycle tools (`subagent_done`, `caller_ping`/`ask_user_question`) | pi-subagents owns child→parent comms (`contact_supervisor`, confirmed in docs) | our registrations deleted |
| Package manifest | `pi-subagents.agents: ["./agents"]` (upstream also accepts `pi.subagents.agents`; use the `pi-subagents` key) | `agents/` contains only the 5 role agents after the split |

## Frontmatter rewrite (role agents)

Current `sp-recon.md`:

```yaml
---
name: sp-recon
description: Superpowers reconnaissance specialist for bounded task discovery
model: cheap
maxSubagentDepth: 0
session-mode: lineage-only
---
```

Target:

```yaml
---
name: sp-recon
description: Superpowers reconnaissance specialist for bounded task discovery
maxSubagentDepth: 0
defaultContext: fresh
---
```

- Drop `model: <tier>` from frontmatter (tier resolution moves to the config
  mapping); drop `session-mode` → `defaultContext: fresh`.
- Keep `tools`, `skills`, `maxSubagentDepth`, and the system prompt body.
- Applies to all 5 role agents: sp-recon, sp-research, sp-implementer, sp-review,
  sp-debug.

## Config plan

- **Our file** (extension config, `superagents.*`): unchanged keys — `commands`,
  `modelTiers`, `interceptSkillCommands`, `makeSuperpowersSkillsOptInOnly`, `tools`.
- **Mapping**: at config load, for each role agent's tier:
  - `model: "default"` and no `thinking` → no managed override (remove managed
    fields if present).
  - `model != "default"` → set `subagents.agentOverrides.<name>.model`.
  - `thinking` set → set `subagents.agentOverrides.<name>.thinking`.
- **Target file**: user-level Pi settings (`~/.pi/agent/settings.json`).
  Read-modify-write; preserve all foreign keys; stable two-space JSON; write only
  on actual change.
- **Ownership**: we manage `model` + `thinking` for the 5 role-agent names only;
  user edits to other agents/keys are never touched. User edits to our managed
  fields are overwritten on next load (documented).
- **Verification step (before finalizing the writer)**: confirm the exact
  0.90.0 key names/shape against the installed package source, not just main-branch
  docs (upstream schema churns).

## Install and packaging

- `package.json`: add `pi-subagents@~0.90.0` to dependencies; Pi peer `>=1.2.0`;
  add `pi-subagents.agents: ["./agents"]`; add `agents-entries/` to `files`.
- User-facing install: `pi install npm:pi-subagents` **and**
  `pi install npm:@teelicht/pi-superagents`.
- `install.mjs` + `scripts/migrate-package-install.mjs`: mention both packages;
  config-migration note for existing users (`modelTiers` stays; TUI settings gone;
  tiers now take effect via the settings-file mapping).
- **Runtime guard**: extension load catches missing pi-subagents (failed import /
  absent tool) and emits a clear one-shot error with the exact `pi install` fix.

## Root prompt / tool-contract rewrite

- `src/superpowers/root-prompt.ts`: rewrite the tool-contract wording to describe
  pi-subagents' `subagent` launch fields; drop fork-specific claims; remove the
  `--fork` flag entirely (parsed in `workflow-profile.ts`, echoed in metadata —
  all deleted, per the 2.0.0 breaking decision).
- Superpowers-specific flags that were tool parameters move into the **task brief
  text** instead: TDD mode (`useTestDrivenDevelopment`), review cadence,
  worktree policy, `sessionMode` lines — the model carries them in the task, not
  in tool arguments.
- `docs/parameters.md` updated to match.

## Test plan

- **Delete** suites for removed modules (execution, ui, loader, jsonl, lifecycle,
  session-mode, fork, sp-settings, render, result-delivery, recursion-guard,
  pi-spawn, parallel-utils, …).
- **Keep/adapt**: config-store, config-validation (trimmed), default-config,
  package-manifest, plannotator-bridge, root-prompt, compaction-durability,
  slash-commands, superpowers-packets (trimmed), config-gating,
  local-extension-install (updated expectations).
- **New**: unit tests for the tier → `agentOverrides` reconciler (merge, idempotence,
  omit-on-default, foreign-key preservation); e2e smoke reusing the existing
  `test/e2e` sandbox harness: single SDD dispatch, parallel + worktree, spec review.

## Docs

- `README.md`: drop the fork framing ("originally a fork of pi-subagents … moved
  far off the original" → this is a Superpowers-workflow layer on top of
  pi-subagents).
- `docs/configuration.md`, `docs/parameters.md`, `docs/skills.md`,
  `docs/worktrees.md`: update to the new contract, config split, and install
  instructions (two `pi install` lines).
- `CHANGELOG.md`: 2.0.0 entry, short.

## Verification / acceptance

1. `pnpm run qa` (biome + tsc + unit/integration/e2e) green.
2. Clean profile: both packages installed; extension starts without errors;
   missing pi-subagents produces the clear guarded error.
3. E2E: `/sp-brainstorm` → spec saved + Plannotator review; `/sp-implement` on a
   small task (sequential SDD, fresh implementer per fix round);
   `/sp-implement-parallel` with `worktrees.enabled: true` (verify worktree
   isolation + merge); FleetView shows runs; a model-tier change in our config
   reaches child runs via `agentOverrides`.

## Risks

- **Upstream drift (main risk).** Mitigate: tight pin `~0.90.0`, e2e smoke,
  documented maintenance cadence per upstream major.
- **Config-file interop.** Settings-level vs pi-subagents config file split
  discovered in this design; exact 0.90.0 key shape still to be confirmed in
  step 1 before the writer is finalized.
- **Parallel SDD semantics.** `workflow: "parallel"` + worktree must reproduce
  dependency-ready dispatch; verify e2e, fall back to sequential-only if divergent.
- **Lost per-call `skill` override and lineage linkage.** Accepted trade-offs,
  documented in `docs/skills.md` / `docs/parameters.md`.

## Left to the builder

- Confirm exact 0.90.0 frontmatter and settings key shapes from the **installed**
  package source (step 1); adjust the writer/mapping if a name differs from
  main-branch docs.
- Settled here (builder's call, documented): managed-field ownership for
  `agentOverrides` = `model` + `thinking` for the 5 role-agent names only.
- E2E sandbox wiring details (reuse `test/e2e` harness; no new harness).
