# Skills Reference

Skills are specialized instructions loaded from `SKILL.md` files and injected into the agent's system prompt.

This reference targets Pi `>=1.2.0` and Superpowers `v6.4.1`.

Maintenance note: skill discovery helpers are exercised through dynamic tests and plugin entrypoints. `.fallowrc.json` documents the small export surface that remains intentionally available for those dynamic paths.

## Skill Locations (project-first precedence)

- **Project, only when Pi project trust is active:** `.pi/skills/{name}/SKILL.md` and `.agents/skills/{name}/SKILL.md`
- **Project packages, only when Pi project trust is active:** `.pi/npm/node_modules/*` via `package.json -> pi.skills`
- **Project git packages, only when Pi project trust is active:** `.pi/git/<host>/<path segments>` via `package.json -> pi.skills`
- **Project settings, only when Pi project trust is active:** `.pi/settings.json -> skills`
- **User:** `~/.pi/agent/skills/{name}/SKILL.md` and `~/.agents/skills/{name}/SKILL.md`
- **User packages:** `~/.pi/agent/npm/node_modules/*` via `package.json -> pi.skills`
- **User git packages:** `~/.pi/agent/git/<host>/<path segments>` via `package.json -> pi.skills`
- **User settings:** `~/.pi/agent/settings.json -> skills`
- **Global packages:** global npm packages with `package.json -> pi.skills`

Git packages are resolved through their `pi.skills` metadata only. Repo roots are located by their `.git` entry (a directory for clones, a file for worktrees), so multi-segment paths such as GitLab subgroups resolve like plain `owner/repo` ones. Discovery remains inside each canonical git-install root and ignores symlinks whose targets leave it. The git-install root itself is never passed to Pi's skill loader, because Pi writes a `.gitignore` containing `*` there; packages without a `pi.skills` declaration contribute no skills, matching the npm package collector. Temporary git installs under `<agentDir>/tmp/extensions/git-*` are not scanned.

## Usage

The `subagent` tool is provided by the `pi-subagents` package. Superpowers dispatch uses its model-facing launch fields:

```typescript
// Single dispatch: skills come from the role agent's frontmatter
{ agent: "sp-recon", task: "Inspect the auth flow", async: false }

// Parallel dispatch; Superpowers flags ride in the task text
{
  workflow: "parallel",
  async: false,
  worktree: true,
  args: { tasks: [
    { agent: "sp-implementer", task: "Implementer mode: tdd
Implement auth" },
    { agent: "sp-review", task: "Review scope: task
Review the diff" }
  ] }
}
```

**Per-call `skill` override is lost in 2.0.0.** There is no `skill` (or `skills`) field on the model-facing `subagent` schema, so skills can no longer be overridden or disabled per call. Skills are per-agent frontmatter: each role agent declares its own `skills:` list, which pi-subagents resolves for that child. To change a role's skills, edit the role agent's frontmatter (for example `agents/sp-debug.md` declares `systematic-debugging`); there is no per-call knob. TDD guidance is not a skill override either — it rides in the task text as the `Implementer mode: tdd` line, and `sp-implementer` has no fixed skill list of its own.

## Injection Format

Two delivery paths remain:

- **Root session**: the extension inlines the full content of `using-superpowers`, the active entry skill, and entrypoint root lifecycle skills into the Superpowers root prompt so the root session can follow them without re-reading files.
- **Bounded role agents**: skills declared in the role agent's frontmatter are resolved by pi-subagents and delivered through Pi's normal skill mechanism for that child session.

In both cases the skill content is the `SKILL.md` body with frontmatter stripped.

## Skill Frontmatter

Skills declare metadata in YAML frontmatter at the top of their `SKILL.md` file:

```yaml
---
name: my-skill
description: When to use this skill
scope: root   # optional
---
```

| Field | Required | Description |
|-------|----------|-------------|
| `name` | Yes | Unique skill identifier |
| `description` | Yes | Short description of when to use the skill |
| `scope` | No | `root` restricts the skill to root-planning agents only; omit or use `agent` for skills available to all roles |

Skills with `scope: root` are orchestration-level skills that should never be delegated to bounded role agents (e.g., `sp-recon`, `sp-implementer`). The extension enforces this restriction when resolving root-session skills (bootstrap, entry, and lifecycle skills); bounded roles resolve their own frontmatter skills through pi-subagents.

## Agent Frontmatter

Agent definitions (`agents/sp-*.md`) declare metadata in YAML frontmatter. Bounded role agents use `kind: role` or omit `kind`; interactive root commands use `kind: entrypoint` with `execution: interactive`.

### Entrypoint Agent Fields

Interactive entrypoint agents (used for slash command registration) support these frontmatter fields:

```yaml
---
name: sp-example
description: Example Superpowers entrypoint
kind: entrypoint
execution: interactive
command: sp-example
entrySkill: using-superpowers
skills: verification-before-completion
---
```

The `subagent` tool is the one the upstream Superpowers skills reference as "subagent from pi-subagents". It is provided by the `pi-subagents` package itself; pi-superagents is a thin layer on top of it and adds no delegation tool of its own (only the two Plannotator review bridges). The tool supports blocking single dispatch (`async: false`), parallel dispatch (`workflow: "parallel"` with `args.tasks`), top-level `model` overrides, and `worktree: true` worktree isolation; there is no fork session mode and no resume mechanism in pi-subagents 0.90.

| Field | Required | Description |
|-------|----------|-------------|
| `name` | Yes | Agent identifier used by the `subagent` tool or matching entrypoint name |
| `description` | Yes | Short description of the agent's purpose |
| `kind` | Yes | `entrypoint` for interactive root command agents |
| `execution` | Yes | `interactive` for root entrypoints |
| `command` | Yes | Slash command name (e.g., `sp-example`) |
| `entrySkill` | Yes | Entry skill for the workflow (e.g., `using-superpowers`, `brainstorming`, `writing-plans`) |
| `skills` | No | Comma-separated root lifecycle skills. For root entrypoints, these are lifecycle/root skills with explicit trigger points, not overlay replacements. |

### Bounded Role Agent Fields

Bounded role agents (`agents/sp-*.md`) use the pi-subagents frontmatter fields:

| Field | Required | Description |
|-------|----------|-------------|
| `name` | Yes | Agent identifier used by the `subagent` tool |
| `description` | No | Short description |
| `skills` | No | Comma-separated skills resolved for the child (e.g., `sp-debug` declares `systematic-debugging`) |
| `tools` | No | Comma-separated list of tool names available to this agent (e.g., `bash, write`) |
| `maxSubagentDepth` | No | Maximum subagent delegation depth (0 disables delegation; all bundled bounded roles ship with `0`) |
| `defaultContext` | No | `fresh` for an isolated child context (all bundled bounded roles ship with `fresh`) |

Bounded roles carry no `model` frontmatter tier in 2.0.0: role model routing comes from `superagents.roleTiers`/`superagents.modelTiers`, reconciled into pi-subagents' `subagents.agentOverrides` in the user Pi settings file (see [Configuration Reference](configuration.md#model-tiers)).

## Entrypoint Lifecycle Skills

The `skills` field in entrypoint agents is reserved for root lifecycle skills. These are skills with explicit trigger points (e.g., `verification-before-completion`, `receiving-code-review`, `finishing-a-development-branch`) that apply to the root session only.

## Superpowers Skill Selection

Pi discovers skills dynamically from the installed Superpowers package; Pi Superagents does not maintain a skill registry. Skill selection inside an explicit workflow is trigger-driven via `using-superpowers`. With the default `superagents.makeSuperpowersSkillsOptInOnly: true`, ordinary prompts do not advertise that bootstrap skill and the obra/superpowers Pi package's automatic bootstrap hook is neutralized. `/sp-*` and explicit `/skill:*` commands still resolve the installed upstream skills. Do not preload domain skills through command config. Entrypoint `skills` are not overlay replacements — they are lifecycle/root skills with explicit trigger points.

`diagnosing-superpowers` (Superpowers v6.4.1) is diagnostic, not workflow-entry: it remains model-invocable when the user asks "figure out what went wrong with superpowers in this session" and works through `/skill:diagnosing-superpowers`. It reads Pi session transcripts itself and dispatches its analyst subagents through the bundled `subagent` tool; the extension requires no additional wiring for it.

Command-scoped workflow toggles and model tiers are configured in `config.json` (see the [Configuration Reference](configuration.md#command-behavior-presets)); the `/sp-settings` overlay from earlier releases is removed in 2.0.0.

Bundled entrypoint assignments:

- `agents/sp-implement.md` and `agents/sp-implement-parallel.md` assign `verification-before-completion`, `receiving-code-review`, and `finishing-a-development-branch` as root lifecycle skills.
- `agents/sp-brainstorm.md` and `agents/sp-plan.md` assign their respective entry skills.

Bundled role assignments:

- `agents/sp-debug.md` assigns `systematic-debugging` to the bounded debug role.
- `agents/sp-implementer.md` ships on the `cheap` model tier and reads/writes implementer reports by path; its `maxSubagentDepth: 0` keeps it from delegating further.
- `agents/sp-review.md` is the only Superpowers reviewer; it ships on the `max` tier and supports three scopes, declared explicitly in the dispatch:
  - `Review scope: task` — use the supplied upstream task-review template.
  - `Review scope: re-review` — verify only prior findings and the fix diff using the supplied upstream scoped re-review template.
  - `Review scope: branch` — use the supplied upstream final code-review template.
  Missing or unknown scope markers return `NEEDS_CONTEXT`. Successful reports follow the supplied upstream template rather than a fixed local status vocabulary.

Normal dispatches omit `model` and `tasks[].model`, allowing these frontmatter tiers to resolve through `superagents.modelTiers`. Those tool fields are only for one-off model overrides explicitly requested by the user.

Install upgrades rename user-level `sp-spec-review.md` and
`sp-code-review.md` files to timestamped backups. This prevents stale user
agents from surviving beside the consolidated bundled `sp-review` role.

### Re-arming after compaction

When pi compacts the session context mid-Superpowers-run, the extension
re-injects the lifecycle-skill trigger points so the model can continue
invoking `verification-before-completion`, `receiving-code-review`, and
`finishing-a-development-branch` at their trigger points without re-running
the original command. The re-injection is sized by the compaction reason
(threshold = full, overflow = trimmed, manual = pointer) and only occurs
in sessions where a Superpowers command has been explicitly activated.

## Parallel SDD Task Scheduling

When `/sp-implement-parallel` runs—or another implementation command resolves `taskScheduling: "parallel"`, `useSubagents: true`, and `worktrees.enabled: true`—the root session controller drives the implementation plan in dependency-ready waves. The controller composes the three existing upstream Superpowers skills — `subagent-driven-development`, `dispatching-parallel-agents`, and `using-git-worktrees` — **without forking or editing them**:

- `subagent-driven-development` is authoritative for SDD scripts, plan workspace and ledger, handoff artifacts, and final cleanup. The active command's `reviewCadence` may override its review timing.
- `dispatching-parallel-agents` provides the wave-building and dependency-ready heuristics.
- `using-git-worktrees` provides the directory convention and safety rules for root-session worktree setup.

Each ready wave is dispatched as one parallel `subagent` call — `{workflow: "parallel", args: {tasks: [{agent, task, cwd?, model?}, ...]}}` — with top-level `worktree: true`. pi-subagents isolates each parallel child in a managed git worktree and cleans it up; when a Task must run in a specific location, the controller passes that absolute path as the Task's `cwd` in the parallel `args.tasks` entries instead.

A **Task** is the whole numbered block of Steps from the implementation plan. The controller dispatches all Steps of one Task together to a single `sp-implementer` session — it never dispatches or reviews individual Steps. `reviewCadence: "per-task"` retains the upstream task/re-review/final mapping. `"final-only"` skips and runtime-rejects task/re-review dispatches, integrates successful Task commits in Task-number order, then runs `Review scope: branch` alone against the whole-plan diff. This marker works on `main`; the review base is `HEAD` recorded before Task 1, not `git merge-base main HEAD`.

Sequential scheduling keeps Pi-owned Task order only: one complete Task at a time, with no parallel writers and no worktrees. The Task-includes-all-Steps rule still holds.

Worktree isolation for parallel SDD waves is owned by pi-subagents (managed worktrees per parallel child, launched with `worktree: true` at the top level of the parallel call) — the controller no longer pre-creates or patches per-Task worktrees itself. Per-task cadence re-dispatches through the same Task `cwd` across implement, review, fix, and re-review; final-only cadence integrates successful implementation commits before the single final review. Successful Task commits integrate in Task-number order, then the Task worktrees are cleaned. See the [Worktree Isolation reference](worktrees.md) for the full lifecycle and fallbacks.

## Child Lifecycle Tools

Child lifecycle tools (`subagent_done`, `caller_ping`) are owned by the pi-subagents package for semantic completion signaling and parent request handling. These are internal child-only tools; they are not general-purpose delegation tools and are not listed in the parameters API.

The `superagents.tools` and `superagents.extensions` config keys remain accepted for compatibility but are **inactive in 2.0.0**: pi-subagents launches the children, and child capabilities come from each role agent's `tools:` frontmatter plus pi-subagents' own tool policy. The bundled default config still lists the common read-only baseline (`read`, `grep`, `find`, `ls`) under `superagents.tools` as documentation of that baseline.

## Missing Skills

For delegated subagent runs, missing role frontmatter skills are reported by pi-subagents in its run output and execution continues with the skills that were found. For root Superpowers entry-skill flows, missing required `using-superpowers`, entry, or entrypoint lifecycle skills block prompt dispatch so the user can fix the configuration.

## Status Visibility

Subagent runs are surfaced by the pi-subagents package (its inline result rendering and status UI); pi-superagents no longer ships the `/subagents-status` overlay. Use the pi-subagents status surface to inspect active and recent runs, including the runtime-confirmed model, thinking level, and resolved skills for each run.

## Role Output

Skills and role prompts should return findings in the assistant response. pi-subagents forwards that response through the `subagent` tool result. For SDD execution, the installed upstream `subagent-driven-development` skill is authoritative for scripts, plan workspace and ledger, handoff artifacts, review/fix cadence, retry and adjudication rules, and final cleanup. The generated root contract supplies only role names, the three local review-scope markers, fresh-`sp-implementer` fix dispatch (there is no resume mechanism in 2.0.0), Task scheduling, and parallel worktree orchestration. After a clean final branch review, complete upstream's final cleanup before invoking `finishing-a-development-branch`.

Subagent results are rendered by pi-subagents in the Pi conversation, keeping long-running Superpowers workflows readable without scrolling through verbose output.

## Release Notes

Skill discovery and injection behavior are part of the public extension contract. Before publishing changes to skill paths, frontmatter handling, scope enforcement, or missing-skill behavior, update this reference, `README.md`, and `CHANGELOG.md`, then follow the [Release Process](releases.md).

Skill discovery targets Pi `>=1.2.0` runtimes; project-local inputs load only under Pi project trust (see the [Configuration Reference](configuration.md#project-trust)).
