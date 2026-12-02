# Configuration

`@teelicht/pi-superagents` loads configuration in two layers: **bundled defaults** and **user overrides**.

This reference targets Pi `>=1.2.0` and Superpowers `v6.4.1`.

Bundled defaults ship inside the package and provide sensible baseline values. User overrides live in:

```text
~/.pi/agent/extensions/subagent/config.json
```

This file is user-owned. A fresh install creates it by copying the bundled defaults, including behavior flags for the built-in Superpowers entrypoint commands.

## Config Files

Two files are involved in 2.0.0:

- **`superagents.*`** — everything in this reference lives in the extension's own config file, `~/.pi/agent/extensions/subagent/config.json` (bundled defaults: `default-config.json`, example: `config.example.json`).
- **`subagents.agentOverrides`** — the model-tier mapping is *written by the extension* into the **user Pi settings file**, `~/.pi/agent/settings.json` (project-scoped `<projectRoot>/.pi/settings.json` is read by pi-subagents but never written by us). See [Tier Mapping](#tier-mapping-roltiers--subagentsagentoverrides) for ownership rules.

## Tier Mapping (`roleTiers` → `subagents.agentOverrides`)

`superagents.roleTiers` maps the five managed role agents (`sp-recon`, `sp-research`, `sp-implementer`, `sp-review`, `sp-debug`) to `modelTiers` tier names. At config load, the extension reconciles this mapping **idempotently** into `subagents.agentOverrides.<agent>` entries in the user Pi settings file, where pi-subagents reads them.

Ownership rules:

- **Managed fields:** only `model` and `thinking` on the five managed role-agent entries are written. A tier resolving `model: "default"` (the session-model sentinel) without a `thinking` level writes no entry for that role, so the role simply inherits the session model.
- **Foreign settings preserved:** every other key in the settings file — top-level, other `subagents.*` keys, non-managed agent entries, and non-managed fields on managed agents — is preserved value-for-value.
- **Managed fields are overwritten:** because the extension re-reconciles on every config load, manual edits you make directly to `subagents.agentOverrides.sp-*` `model`/`thinking` values are **overwritten on the next load**. Change tiers in `config.json` (`modelTiers`/`roleTiers`), not in the settings file. Entries that end up empty are removed.

## Accepted-but-inactive Keys

Keys that remain accepted for config compatibility but do nothing in 2.0.0 (child subagent execution is owned by the `pi-subagents` package):

- **`superagents.extensions`** and **`superagents.tools`** — still validated and stored (the bundled default documents the common read-only baseline under `tools`), but no longer injected into child processes. Child capabilities come from the role agents' `tools:`/`skills:` frontmatter, which pi-subagents reads.
- **Top-level `maxSubagentDepth`** — this is a **removed key**, not an inert one: config validation reports it as removed and fails closed until you delete it. Per-agent delegation depth now lives in each role agent's `maxSubagentDepth` frontmatter (all bundled bounded roles ship with `0`).

At runtime, user config merges on top of the bundled defaults. You only need to edit the settings you want to change. Full parseable examples are available in:

```text
~/.pi/agent/extensions/subagent/config.example.json
```

> [!NOTE]
> `config.example.json` is illustrative only. Copy only the settings you want to change into `config.json`; unspecified fields are filled in from the bundled defaults.

## Install-time upgrades

Normal installs and `pnpm install:local` safely migrate existing user config.
Before writing, the installer creates `config.json.bak-<timestamp>`. It then:

- adds `superagents.makeSuperpowersSkillsOptInOnly: true` when missing while preserving an explicit `false`;
- adds the bundled `sp-implement-parallel` preset when missing;
- moves legacy `taskScheduling: "parallel"` behavior from `sp-implement` to
  `sp-implement-parallel`, leaving `sp-implement` sequential;
- carries a custom `worktrees.root` into the parallel preset;
- pins missing command `reviewCadence` values to `"per-task"`, preserving historical review timing;
- removes obsolete `sp-spec-review` and `sp-code-review` command presets.

Already-migrated configs are left byte-for-byte unchanged. The extension also
applies this migration on first launch when an update skipped the installer,
with the same timestamped backup. Invalid JSON fails closed instead of being
overwritten. The migration can be run explicitly with
`npx @teelicht/pi-superagents --migrate-config`. Local extension refreshes
preserve existing `config.json.bak-*` migration backups.

## Validation

`pi-superagents` fails closed when `config.json` cannot be trusted. If the file has invalid JSON, unknown keys, or wrong value types, subagent execution is disabled until the file is fixed.

If `config.json` matches the bundled default, the extension may show a non-blocking notice. This is valid for fresh installs; edit only the behavior flags you want to change.

When Pi starts, the extension shows a one-shot notification with the config path and exact diagnostics. You can also inspect user config parseability from the shell with:

```text
npx @teelicht/pi-superagents --check-config
```

## Blocking Execution Contract

Superpowers dispatch is a blocking contract: generated prompts instruct `async: false` on every `subagent` call so each dispatch waits for its child. The pi-subagents tool natively supports its own async runs, but the Superpowers workflow never uses them, and there is no `async`, `wait`, `collect`, or `cancel` frontmatter key or config key. Child execution and the child lifecycle tools (`subagent_done`, `caller_ping`) are owned by the pi-subagents package; they are not user-configurable delegation controls.

## Repository Quality Configuration

The repository includes `.fallowrc.json` for `pnpm exec fallow`. It keeps dead-code checks active, records dynamic entrypoint exceptions used by tests and plugin discovery, and leaves broad duplication/health findings as informational reports rather than blocking this extension's runtime configuration.

## Built-in Commands

Slash commands are registered from interactive entrypoint agent frontmatter, not generated from `config.json`. The bundled defaults include behavior flags for four built-in commands:

| Command | Description | Policy Settings |
|---|---|---|
| `sp-implement` | Run an implementation task sequentially through the Superpowers flow | `taskScheduling: "sequential"`, `reviewCadence: "per-task"`, `useSubagents: true`, `useTestDrivenDevelopment: true`, `useBranches: true`, `worktrees: { enabled: false }` |
| `sp-implement-parallel` | Run dependency-ready implementation Tasks in isolated parallel worktrees | `taskScheduling: "parallel"`, `reviewCadence: "per-task"`, `useSubagents: true`, `useTestDrivenDevelopment: true`, `useBranches: true`, `worktrees: { enabled: false }` |
| `sp-brainstorm` | Brainstorm a task and save a spec, optionally review it with Plannotator | `usePlannotator: true` |
| `sp-plan` | Plan a task with optional Plannotator plan review | `usePlannotator: true` |

The bundled `sp-implement-parallel` preset ships with `worktrees.enabled: false`; because parallel scheduling is rejected before dispatch unless `useSubagents: true` and `worktrees.enabled: true` are both set, enable `worktrees` for that command in your `config.json` before running it.

Each built-in command has a corresponding bundled interactive entrypoint agent file, including `agents/sp-implement.md` and `agents/sp-implement-parallel.md`. The entrypoint agent file provides command metadata (name, description, command name, entry skill) and root lifecycle skills. The command preset in `config.json` only controls runtime behavior flags.

Built-in command behavior can be augmented or overridden by user config. Settings in your `config.json` are deep-merged on top of the bundled defaults: any fields you specify replace the corresponding built-in values, while unspecified fields remain at their built-in defaults. To create a variant of a built-in command, reference the built-in command name in your `commands` map and override only the fields you need. Use a different command name only when you also create a matching interactive entrypoint agent.

## Project Trust

`pi-superagents` mirrors Pi's project-trust decision through `ctx.isProjectTrusted()`. The following project-local inputs load only when the current Pi context reports the project as trusted:

- **Project skills** — see the [Skills Reference](skills.md#skill-locations-project-first-precedence) for the full project skill path policy.
- **Project skill packages** (`.pi/npm/node_modules/*` and `.pi/git/<host>/<path segments>`, both via `package.json -> pi.skills`). See the [Skills Reference](skills.md#skill-locations-project-first-precedence) for the git package discovery rules.
- **Project settings skill entries** (`.pi/settings.json -> skills`).

User-level skills and global npm package skills continue to load before project trust is granted. Project agent discovery for delegated runs is owned by the pi-subagents package, which applies its own trust handling when it launches child processes; this extension no longer launches children itself. Configure project-local Pi resources only for repositories you trust.

### Slash Command Registration

Slash commands are registered from the package-bundled `agents-entries` directory (the four bundled entrypoints). In 2.0.0 the extension does not scan user-level or project-level agent files for entrypoints, so new slash commands cannot be added from user files; command *behavior flags* can still be overridden in `config.json` for the bundled commands.

## Configuration Keys

### `superagents`

Configures the Superpowers workflow.

| Key | Description |
|---|---|
| `commands` | Map of command behavior presets. Each preset has per-command policy booleans. Slash commands are registered from interactive entrypoint agents; `config.json` only controls behavior flags for existing entrypoint commands. |
| `extensions` | **Accepted but inactive in 2.0.0.** Still validated and stored for compatibility; child extension loading is owned by pi-subagents. |
| `tools` | **Accepted but inactive in 2.0.0.** Still validated and stored; the bundled default documents the common read-only baseline. Child capabilities come from role agent frontmatter. |
| `modelTiers` | Maps abstract tier names (`cheap`, `balanced`, `max`, plus any custom tiers) to concrete model configs. A tier `model` (or string-shorthand tier) may be the special value `"default"` to follow the current session model. |
| `roleTiers` | Maps managed role agent names (`sp-recon`, `sp-research`, `sp-implementer`, `sp-review`, `sp-debug`) to `modelTiers` tier names. At config load the mapping is reconciled idempotently into pi-subagents' `subagents.agentOverrides` in the user Pi settings file (`~/.pi/agent/settings.json`). A tier resolving `model: "default"` without a `thinking` level writes no override for that role. |
| `interceptSkillCommands` | List of skill names intercepted for Superpowers entry (`brainstorming`, `writing-plans`). |
| `makeSuperpowersSkillsOptInOnly` | When `true` (default), hides `using-superpowers` from ordinary model skill selection and neutralizes obra/superpowers' automatic Pi bootstrap hook. Explicit `/sp-*` and `/skill:*` commands still work. |

Built-in Superpowers roles normally use their frontmatter tier from `modelTiers`. The root dispatcher omits `model` and `tasks[].model` unless the user explicitly requests a one-off model override.

### Child Capability Keys (`extensions`, `tools`)

`superagents.extensions` and `superagents.tools` are legacy keys from the hand-written subagent core. In 2.0.0 they are still validated (array of non-empty strings) and stored, so copied configs keep working, but they no longer inject anything: pi-subagents launches the children and resolves each child's extensions and tools from the role agent frontmatter plus its own policy. See [Accepted-but-inactive Keys](#accepted-but-inactive-keys).

### Entrypoint Agent Frontmatter

Interactive entrypoint agent files own the slash command metadata (name, description, command name, entry skill) and define root lifecycle skills. `config.json` only controls behavior flags. In 2.0.0 entrypoints are loaded from the package-bundled `agents-entries` directory only (non-recursively), so the bundled command set is fixed; you can still override the behavior flags of those commands:

```json
{
  "superagents": {
    "commands": {
      "sp-implement": {
        "useSubagents": false,
        "useTestDrivenDevelopment": false
      }
    }
  }
}
```

A preset for a command name that has no bundled entrypoint produces a warning at config load; it does not register a new slash command.

### Command Behavior Presets

Each command preset in `config.json` supports these behavior keys:

| Key | Description |
|---|---|
| `useBranches` | Require dedicated git branch for plans/specs. |
| `useSubagents` | Allow delegation through `subagent` tool. |
| `useTestDrivenDevelopment` | Enable TDD guidance. |
| `usePlannotator` | Enable Plannotator browser review at approval points. |
| `taskScheduling` | `"sequential"` (default) or `"parallel"` to opt into parallel Task scheduling. Config-only; not a slash-command token. |
| `reviewCadence` | `"per-task"` uses upstream task review/re-review gates; `"final-only"` rejects those scopes and permits only a single `Review scope: branch` dispatch after all Tasks. Config-only per command. |
| `worktrees.enabled` | Policy gate for pi-subagents worktree isolation on parallel runs (`worktree: true` launch field). Parallel scheduling requires `useSubagents: true` and `worktrees.enabled: true`. |
| `worktrees.root` | **Accepted but inactive in 2.0.0.** pi-subagents owns managed-worktree placement. |

Command metadata (`description`, `entrySkill`) was moved to entrypoint agent frontmatter. Adding or editing command metadata requires adding or editing an `agents/*.md` entrypoint file.

## Parallel SDD Task Scheduling

`/sp-implement` has a bundled sequential preset. `/sp-implement-parallel` has a bundled parallel preset. `taskScheduling` remains **config-only** per command — there is no inline token for switching modes.

Parallel mode is rejected before dispatch if the active command preset does not also enable `useSubagents: true` and `worktrees.enabled: true`; the controller surfaces a clear preflight error and the run never starts.

The bundled implementation commands use `reviewCadence: "per-task"`, preserving the upstream review/fix loop. Set a command to `"final-only"` to reject `Review scope: task` and `Review scope: re-review` calls and permit only one final `Review scope: branch` call after all Tasks. Here, `branch` means the whole-plan diff and does not require a feature branch. When implementation runs on `main`, the controller records `HEAD` before Task 1 and reviews that base through final `HEAD` instead of using `git merge-base main HEAD`.

Bundled `/sp-implement-parallel` preset (note the default `worktrees.enabled: false` — enable it for worktree-isolated parallel runs):

```json
{
  "superagents": {
    "commands": {
      "sp-implement-parallel": {
        "taskScheduling": "parallel",
        "reviewCadence": "per-task",
        "useSubagents": true,
        "worktrees": { "enabled": false }
      }
    }
  }
}
```

When preflight passes, the root session controller drives dependency-ready waves and Task-number integration; worktree isolation for each parallel wave is performed by pi-subagents through its `worktree: true` launch field. `"per-task"` cadence follows the upstream task/re-review/final loop; `"final-only"` integrates successful Tasks before one whole-plan review. See the [Skills Reference](skills.md#parallel-sdd-task-scheduling) for the dispatch contract and the [Worktree Isolation](worktrees.md) reference for the lifecycle.

## Inline Role Output

Superpowers role agents return their findings through Pi tool results. For SDD runs, the selected upstream `subagent-driven-development` skill is authoritative for plan-scoped workspace paths, ledger and handoff files, review/fix loops, and final cleanup; Pi Superagents does not duplicate those mechanics in its generated prompt.

## Result Visibility

`subagent` tool results are rendered by the pi-subagents package (inline result rendering plus its status UI for active and recent runs). pi-superagents no longer ships the compact renderer, run-history store, or the `/subagents-status` overlay from earlier releases.

## Common Override Examples

Enable worktree isolation for the built-in implement command (a policy gate for pi-subagents `worktree: true` launches; the `root` key remains accepted but inactive):

```json
{
  "superagents": {
    "commands": {
      "sp-implement": {
        "worktrees": {
          "enabled": true
        }
      }
    }
  }
}
```

Enable Plannotator for the built-in brainstorm command:

```json
{
  "superagents": {
    "commands": {
      "sp-brainstorm": {
        "usePlannotator": true
      }
    }
  }
}
```

## Custom Commands

In 2.0.0 slash commands come from the package-bundled `agents-entries` directory, so custom slash commands cannot be added from user files. You can still override behavior flags for the four bundled commands in `config.json` (for example, disabling subagents and TDD for a leaner `sp-implement` run):

```json
{
  "superagents": {
    "commands": {
      "sp-implement": {
        "useSubagents": false,
        "useTestDrivenDevelopment": false,
        "worktrees": {
          "enabled": false
        }
      }
    }
  }
}
```

Command names must match `superpowers-<name>` or `sp-<name>` (lowercase alphanumeric and hyphens). A preset for a name with no bundled entrypoint produces a config warning and registers nothing. Bounded role context is fixed to isolated `fresh` contexts by the role agents' `defaultContext` frontmatter; the `session-mode` frontmatter field from earlier releases no longer exists.

## Model Tiers

Superpowers agents use abstract model tiers. Define tiers in your configuration:

```json
{
  "superagents": {
    "modelTiers": {
      "cheap": { "model": "openai/gpt-4o-mini", "thinking": "off" },
      "balanced": { "model": "anthropic/claude-3-5-sonnet", "thinking": "low" },
      "max": { "model": "anthropic/claude-3-5-sonnet", "thinking": "medium" }
    }
  }
}
```

The extension maintains no thinking-level allowlist; configured values are passed to Pi for runtime validation (levels are reported by Pi for the selected model).

The `thinking` key is optional.

The reserved tier names `cheap`, `balanced`, `max`, and `reasoning` are always treated as tier references by Superpowers agents. If an agent declares one of these (or any key present in `modelTiers`) and the corresponding entry is missing or has an empty `model`, the subagent launch is halted before spawning with an error naming the tier and the `modelTiers` key to fix — the literal tier name is never passed to Pi as a model id.

> [!NOTE]
> In `config.example.json`, `creative` and `legacy` are illustrative custom tiers added to demonstrate the surface; they are not built-in tiers. `thinking` is optional in any tier definition.

### The `default` model sentinel

Use the special model value `"default"` in a tier's `model` field (or as a string-shorthand tier) to resolve the tier to the **current session's model** at launch time instead of a fixed model. The tier's `thinking` level (when configured) still applies to the resolved session model. If the session model is unknown at launch, the subagent launch is halted with an error naming the `default` sentinel rather than passing the literal `default` to Pi.

```json
{
  "superagents": {
    "modelTiers": {
      "cheap": { "model": "default" },
      "balanced": { "model": "default", "thinking": "medium" },
      "max": "default"
    }
  }
}
```

The same `"default"` value is accepted as a one-off `model` override when invoking the `subagent` tool, so a single delegated run can follow the session model without editing the config.

Model tier mappings and command-scoped workflow toggles are edited directly in `config.json` (the `/sp-settings` overlay from earlier releases is removed in 2.0.0). Edits take effect when the extension next loads config; the reconciler then re-writes `subagents.agentOverrides` in the user Pi settings file, so new child runs pick up the model and thinking level while already-running children keep the model they launched with. See [Tier Mapping](#tier-mapping-roltiers--subagentsagentoverrides) for the mapping mechanics and managed-field ownership rules.

## Opt-in-only Superpowers

Superpowers activation is explicit by default:

```json
{
  "superagents": {
    "makeSuperpowersSkillsOptInOnly": true
  }
}
```

With this setting, Pi does not advertise `using-superpowers` to the model during ordinary requests. If `git:github.com/obra/superpowers` is also installed as a Pi package, Pi Superagents replaces its automatic `using-superpowers` bootstrap with a hidden opt-in guard regardless of extension load order. The upstream skills remain installed and available to `/sp-*` and `/skill:*` commands; no upstream files or Pi package settings are changed.

Set `makeSuperpowersSkillsOptInOnly` to `false` to restore Pi's normal model-driven skill visibility and allow the upstream automatic bootstrap hook to run.

## Direct Skill Interception

Route skill commands through Superpowers:

```json
{
  "superagents": {
    "interceptSkillCommands": ["brainstorming", "writing-plans"]
  }
}
```

When enabled:
- `/skill:brainstorming <task>` → Superpowers with `brainstorming` entry skill
- `/skill:writing-plans <task>` → Superpowers with `writing-plans` entry skill

## Plannotator Browser Review

Plannotator review is enabled per-command via `usePlannotator`. For built-in commands:

- `sp-brainstorm`: `usePlannotator: true` — reviews saved specs
- `sp-plan`: `usePlannotator: true` — reviews saved plans

Install [Plannotator](https://plannotator.ai/) separately:

```text
pi install npm:@plannotator/pi-extension
```

If Plannotator is unavailable, Superpowers falls back to in-chat approval.

## Release Configuration

Maintainer release automation lives in `.github/workflows/release.yml` and uses npm Trusted Publishing. It does not require local configuration keys or npm tokens in `config.json`.

Before changing package metadata, install behavior, or default configuration files, check the [Release Process](releases.md). Release candidates must keep `package.json`, `pnpm-lock.yaml`, `CHANGELOG.md`, and the npm package contents aligned.

## Superpowers Skills

Pi discovers skills dynamically from the installed Superpowers package; Pi Superagents does not maintain a skill registry. Skill selection inside an explicit workflow is trigger-driven via `using-superpowers`. Do not preload domain skills through command config. Entrypoint `skills` are reserved for lifecycle/root skills with explicit trigger points.

## Status and Diagnostics

Subagent run status is owned by the pi-subagents package (inline result rendering plus its status UI); pi-superagents no longer ships the `/subagents-status` overlay or the `Ctrl+Alt+S` shortcut. Config diagnostics are shown as a one-shot notification when Pi starts, and can be checked from the shell with `npx @teelicht/pi-superagents --check-config`.

## Superpowers Workflow Commands

### `/sp-implement`

Run implementation through the Superpowers workflow:

```text
/sp-implement fix the auth regression
/sp-implement tdd implement the cache invalidation
/sp-implement direct update the config
```

**Inline tokens:** `lean`, `full`, `tdd`, `direct`, `subagents`, `no-subagents`

Generated root prompts instruct delegated implementation dispatches to begin the task text with the line `Implementer mode: tdd` or `Implementer mode: direct`, matching the resolved `useTestDrivenDevelopment` value for the active command. TDD mode rides in the task text, not in a tool argument, so each dispatch carries exactly the mode the active command resolved to.

`/sp-implement` stays sequential by default. The scheduling mode is not an inline token.

### `/sp-implement-parallel`

Run dependency-ready implementation Tasks in isolated worktrees:

```text
/sp-implement-parallel implement the approved plan
```

The bundled preset enables parallel scheduling, subagents, TDD, and worktrees. See [Parallel SDD Task Scheduling](#parallel-sdd-task-scheduling) for the dispatch and preflight rules.

### `/sp-brainstorm`

Run brainstorming with Plannotator spec review:

```text
/sp-brainstorm design the new onboarding flow
/sp-brainstorm explore mobile push options
```

### `/sp-plan`

Run planning with Plannotator plan review:

```text
/sp-plan redesign the auth flow
/sp-plan plan the mobile push integration
```

## Role Agents

| Role | Agent | Purpose |
|---|---|---|
| Recon | `sp-recon` | Context gathering for task discovery |
| Research | `sp-research` | Evidence gathering for complex logic |
| Implementer | `sp-implementer` | Planned code changes with verification |
| Reviewer | `sp-review` | Bounded reviewer for `Review scope: task`, `Review scope: re-review`, or `Review scope: branch`; the supplied upstream reviewer template controls each review; uses the `max` model tier |
| Debug | `sp-debug` | Failure investigation and root-cause analysis; injects `systematic-debugging` |
