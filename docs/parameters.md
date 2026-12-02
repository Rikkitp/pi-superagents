# Parameters API Reference

These are the parameters the **LLM agent** passes when it calls the `subagent` tool. The tool is provided by the `pi-subagents` package; these parameters are used to delegate work to Superpowers role agents.

This reference targets Pi `>=1.2.0` and Superpowers `v6.4.1`.

These parameters apply when an active Superpowers skill delegates through the `subagent` tool. The default `superagents.makeSuperpowersSkillsOptInOnly: true` setting disables the automatic `using-superpowers` bootstrap; `/sp-*`, explicit `/skill:*`, and independently triggered skills can still delegate.

Maintenance note: static analysis runs with `pnpm exec fallow`; keep documented tool parameters and shared parameter types exported only when they are part of runtime or test-facing API.

## Tool Parameters (pi-subagents model-facing schema)

| Param | Type | Default | Description |
| ----- | ---- | ------- | ----------- |
| `agent` | string | - | Name of the role agent (e.g., `sp-recon`, `sp-implementer`). Used for single-agent delegation. |
| `task` | string | - | The specific task for the role agent to execute. Superpowers-specific flags ride in this text (see below). |
| `workflow` | `"parallel"` | - | Marks a parallel dispatch. Combined with `args`; results come back in task order. |
| `args` | `{ tasks: TaskItem[] }` | - | The task list for a parallel dispatch. Each item specifies `agent` and `task` plus optional `cwd`/`model`. |
| `async` | boolean | pi-subagents default | Superpowers dispatch always passes `async: false` so the call blocks until the child reports back. |
| `model` | string | agent default | Explicit user-requested one-off model override as `provider/id` (a `:off`…`:max` suffix overrides the agent's thinking default). Omit during normal Superpowers dispatch so the role's configured tier stays active; the special value `"default"` follows the current session's model. |
| `cwd` | string | parent cwd | Working directory for the subagent. Parallel SDD passes a Task's absolute worktree path here when a Task must run in a specific location. |
| `worktree` | boolean | `false` | Top-level flag for parallel runs: `true` isolates each workflow child in a managed git worktree created and cleaned by pi-subagents. A child may override with `worktree: false`. |

Other model-facing fields (`output`, `action`, `id`, `message`, `label`, and the opaque `options` object) are pi-subagents runtime fields and are not part of the Superpowers dispatch contract.

### Superpowers Flags Ride in the Task Text

Superpowers-specific flags are **not** tool arguments in 2.0.0; the generated root contract instructs the model to embed them in the dispatched `task` text:

- **TDD mode** — implementation dispatches begin with the line `Implementer mode: tdd` or `Implementer mode: direct`, matching the resolved `useTestDrivenDevelopment` value for the active command.
- **Review scope** — `sp-review` dispatches carry exactly `Review scope: task`, `Review scope: re-review`, or `Review scope: branch` in the task text; the supplied upstream reviewer template in the dispatch controls the review inputs and output format.
- **Worktree policy** — parallel waves are launched with top-level `worktree: true` when the command resolves `worktrees.enabled: true`; with worktrees disabled the contract forbids passing or requesting `worktree: true`.

### Removed in 2.0.0

- **`--fork` / `sessionMode`** — the `fork` session mode is gone with the hand-written core; pi-subagents 0.90 has no fork semantics, and Bounded role context comes from `defaultContext: fresh` frontmatter.
- **`resumeSession`** — there is no session-resume mechanism in pi-subagents. SDD fix rounds always dispatch a **fresh** `sp-implementer` with the fix brief; the reviewer's findings and the diff are the handoff, not a continued session.
- **Per-call `skill` / `skills` overrides** — skills are per-agent frontmatter (see [Skills Reference](skills.md#usage)).
- **`artifacts` / `includeProgress`** — result and artifact handling is owned by the pi-subagents runtime.
- **Top-level `tasks`** — parallel task lists now live under `args.tasks`.

### No Wait, Collect, or Cancel Parameters

Superpowers execution is a blocking contract: dispatches pass `async: false` and the call does not return until the child completes. The tool natively supports pi-subagents' own async runs, but the Superpowers workflow never uses them, and there are no `wait`, `collect`, or `cancel` parameters in the contract.

For normal built-in role dispatch, omit `model` and per-task `model`: role model tiers are resolved through the current `superagents.roleTiers`/`superagents.modelTiers` configuration and arrive via the Pi settings-file key `subagents.agentOverrides`. Set a model override only when the user explicitly requests a one-off override; generic skill guidance must not invent one.

Provide either `agent` plus `task` for a single delegation, or `workflow: "parallel"` plus `args.tasks` for a parallel dispatch.

Subagent output is inline: the child streams its answer back through the `subagent` tool result. SDD work briefs, review packages, and reports are files under the upstream `subagent-driven-development` skill's plan-scoped workspace (for example `.superpowers/sdd/`); the upstream skill owns their creation and cleanup, and the extension does not write debug artifacts of its own.

> **Note:** Extension loading for child Pi processes is owned by the pi-subagents runtime and agent frontmatter in 2.0.0. The `superagents.extensions` and `superagents.tools` config keys remain accepted but inactive (see [Configuration Reference](configuration.md#accepted-but-inactive-keys)).

### TaskItem (for parallel tasks, under `args.tasks`)

| Field | Type | Description |
| ----- | ---- | ----------- |
| `agent` | string | Role agent name. |
| `task` | string | Task description, including any Superpowers flag lines (`Implementer mode: …`, `Review scope: …`). |
| `cwd` | string | Optional absolute directory (e.g., the Task's worktree path) for this specific parallel task. |
| `model` | string | Explicit user-requested one-off override for this task; omit it during normal tier-routed dispatch. The special value `"default"` follows the current session's model. |

## Review Bridge Tools

These tools are registered by pi-superagents for root Superpowers workflows and are used by the prompt contract when Plannotator review is enabled. They are not general-purpose delegation tools.

### `superpowers_plan_review`

| Param | Type | Description |
| ----- | ---- | ----------- |
| `planContent` | string, optional | Final Superpowers implementation plan content to review. Omit when `planFilePath` is provided; the file is read instead. |
| `planFilePath` | string, optional | Saved plan file path. When provided without `planContent`, the file is read and sent for review. |

### `superpowers_spec_review`

| Param | Type | Description |
| ----- | ---- | ----------- |
| `specContent` | string, optional | Final saved Superpowers brainstorming spec content to review. Omit when `specFilePath` is provided; the file is read instead. |
| `specFilePath` | string, optional | Saved spec file path. When provided without `specContent`, the file is read and sent for review. |

When Plannotator is unavailable, both tools return a fail-soft text result so the workflow continues with normal text-based approval.

## Result Rendering

`subagent` tool results are rendered by the pi-subagents package (inline result rendering plus its status UI for active and recent runs). pi-superagents no longer ships the compact renderer or the `/subagents-status` overlay from earlier releases.

## Release Notes

Tool parameter changes can affect prompts, docs, and downstream workflows. Before publishing a version that adds, removes, or changes a parameter, update this reference, `README.md`, and `CHANGELOG.md`, then follow the [Release Process](releases.md).
