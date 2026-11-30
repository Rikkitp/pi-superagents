# Plan: Move the Superpowers workflow onto npm:`pi-subagents`

## Context

`@teelicht/pi-superagents` is a pi-subagents fork that moved far off the original: it ships
its own hand-written subagent machinery (~12.4k lines: `src/execution/` 5,953, `src/shared/`
1,933, `src/ui/` 1,475, `src/agents/` 323) on top of a Superpowers-specific layer
(~2.3k lines: `src/superpowers/`, `src/slash/`, `src/integrations/`, `src/extension/`).

**User decisions (2026-07):**
- Migrate *only the Superpowers workflow* onto the plain npm package `pi-subagents`
  (nicobailon, v0.90.0; requires Pi >= 1.2.0 — user runs Pi 1.7.0). Delete the hand-written core.
- Drop the hand-written `/sp-settings` TUI and `/subagents-status` overlay — pi-subagents'
  FleetView + `/subagents-fleet` inspector + config docs replace them.
- `resumeSession` parity: approximate is fine — SDD fix rounds dispatch a fresh implementer;
  no file-based resume port.

## Scope: what stays, what goes

| Area | Status |
|---|---|
| `src/execution/*` (5,953 lines) | **DELETE** — pi-subagents executor replaces it |
| `src/shared/*` (1,933 lines) | **DELETE** mostly; keep only types the thin layer imports |
| `src/agents/agents.ts`, `frontmatter.ts` (323 lines) | **DELETE** — pi-subagents loads agent md files itself |
| `src/ui/*` (1,475 lines) | **DELETE** (status overlay, sp-settings, render helpers) |
| `subagent` tool + `subagent_done`/`ask_user_question` lifecycle tools in `extension/index.ts` | **DELETE** — pi-subagents owns the tool and child→parent comms (`contact_supervisor`/`intercom`) |
| `src/superpowers/*` (1,122 lines: prompt-dispatch, root-prompt, workflow-profile, skill-entry, config-writer) | **KEEP** (adapt imports) |
| `src/slash/slash-commands.ts` (284 lines) | **KEEP** `/sp-*` registration; drop status/settings overlay wiring |
| `src/integrations/plannotator.ts` (210 lines) | **KEEP** — `superpowers_plan_review`/`superpowers_spec_review` |
| `src/extension/superpowers-opt-in.ts` (130 lines) | **KEEP** — suppress automatic Superpowers bootstrap |
| `src/extension/config-store.ts` (229 lines) | **ADAPT** — merge `subagents.*` section into the shared config file (see tiers below) |
| `agents/*.md` | **SPLIT**: 5 role agents → pi-subagents package agents (rewritten frontmatter); 4 entrypoint agents (sp-brainstorm, sp-plan, sp-implement, sp-implement-parallel) are slash-command definitions, NOT children — move to their own dir, excluded from the pi-subagents agent list |

## Contract mapping (ours → pi-subagents 0.90)

| Ours | pi-subagents equivalent | Notes |
|---|---|---|
| `subagent(agent, task, tasks[], sessionMode, skill, resumeSession)` sync-only tool | `subagent(agent, task, workflow, args, async, options…)` | Model-driven; `async:false` for blocking dispatch. Rewrite the tool-contract text our root prompts/docs inject (drop "pi-subagents-compatible fork", "no async/chain" claims). |
| `sessionMode: lineage-only` (default for roles) | frontmatter `defaultContext: fresh` | Fresh child, no inherited turns. Acceptable approximation. |
| `model: <tier>` frontmatter + `superagents.modelTiers` | `subagents.agentOverrides.<agent>.model` (+ `:thinking` suffix) | Tier `"default"` → no override. Our config-writer maps tiers → `subagents` config section at config load (same config file, `superagents.*` vs `subagents.*` keys). Keep `modelTiers` config surface; drop the TUI. |
| `maxSubagentDepth: 0` | same frontmatter field ✓ | |
| `tools: bash, write` | same ✓ | |
| `skills: systematic-debugging` | same frontmatter `skills` (+ `skillPath`) ✓ | Per-call `skill` override param is **lost** — skills are per-agent. Document. |
| Parallel `tasks[]` + worktrees | `workflow:"parallel"` / `runs.all` + `isolation:"worktree"` | Verify dependency-ready SDD flow e2e. |
| `resumeSession` (JSONL, implementer-only) | **dropped** — fresh implementer per fix round | User-approved. |
| `/sp-settings`, `/subagents-status` | **dropped** — FleetView, `/subagents-fleet`, pi-subagents config docs | User-approved. |

## Approach

Dependency: add `pi-subagents` as a hard **dependency** pinned `~0.90.0` (upstream moves
fast: 0.3 → 0.90); bump Pi peer to `>=1.2.0`. Our extension must guard startup with a
clear error if pi-subagents is absent.

## Files to modify

- `package.json` — deps, Pi peer, `pi-subagents.agents` manifest key, `files`
- `install.mjs` + `scripts/migrate-package-install.mjs` — install both packages, config migration note
- `agents/` — split into `agents/` (5 role agents, rewritten frontmatter) + `agents-entries/` (4 entrypoint defs); rewrite frontmatter: drop `session-mode` → `defaultContext: fresh`, drop `model: <tier>` (tier moves to config mapping), keep `tools`/`skills`/`maxSubagentDepth`
- `src/extension/index.ts` (632 → ~150 lines) — keep plannotator tools, opt-in, `/sp-*` registration; delete executor wiring + tools
- `src/extension/config-store.ts`, `src/superpowers/config-writer.ts` — tier→agentOverrides mapping, keep Superpowers keys
- `src/slash/slash-commands.ts` — remove overlay wiring
- `src/superpowers/root-prompt.ts` — rewrite tool-contract wording
- **DELETE**: `src/execution/`, `src/ui/`, `src/agents/`, most of `src/shared/`
- Docs: `README.md`, `docs/configuration.md`, `docs/parameters.md`, `docs/skills.md`, `docs/worktrees.md`, `CHANGELOG.md`
- Tests: delete tests for removed modules (~80% of `test/unit`); keep workflow-profile/prompt/config/plannotator tests; add e2e smoke

## Steps

- [ ] 1. Add `pi-subagents@~0.90.0` dep; bump Pi peer `>=1.2.0`; add `pi-subagents.agents` manifest key; local install with both packages
- [ ] 2. Split agent files; rewrite the 5 role-agent frontmatters to pi-subagents format
- [ ] 3. Implement tier → `subagents.agentOverrides` config mapping in config-writer/config-store (incl. `thinking` suffix, `"default"` → omit)
- [ ] 4. Delete hand-written core (execution, ui, agents loader, shared remainder) and the `subagent`/lifecycle tool registrations
- [ ] 5. Adapt slash commands (drop status/settings overlays), plannotator, opt-in imports
- [ ] 6. Rewrite tool-contract text in root prompt + `docs/parameters.md`
- [ ] 7. Trim `shared/` to the types the thin layer uses; keep fallow clean
- [ ] 8. Reorganize tests: remove dead suites, keep/adapt surviving ones, add e2e smoke (single SDD dispatch, parallel+worktree, spec review)
- [ ] 9. Update README, all docs, CHANGELOG; update install instructions (two `pi install` lines)
- [ ] 10. `pnpm run qa` green; manual e2e in a clean Pi 1.7.0 profile

## Verification

1. `pnpm run qa` (biome + tsc + unit/integration).
2. Clean profile: `pi install npm:pi-subagents && pi install npm:@teelicht/pi-superagents`.
3. E2E: `/sp-brainstorm` → spec saved + Plannotator review; `/sp-implement` on a small task (sequential SDD, fresh implementer per fix round); `/sp-implement-parallel` with `worktrees.enabled: true` (verify worktree isolation + merge); FleetView shows runs; model tier config changes take effect via agentOverrides.

## Risks

- **Upstream drift** (main risk): pi-subagents schema churns (chain/tasks removed between versions). Mitigate with tight pin `~0.90.0` + e2e smoke; expect a maintenance cadence per upstream major.
- **Config-file interop**: we merge a `subagents.*` section into the shared extension config; verify pi-subagents' exact config path/key expectations in step 1 before finalizing the writer.
- **Parallel SDD semantics**: `workflow:"parallel"` + worktree must reproduce dependency-ready dispatch; verify in step 8, fall back to sequential-only if semantics diverge.
- **Lost per-call `skill` override** and `/tree` lineage linkage: accepted trade-offs, documented.
