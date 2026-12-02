# Worktree Isolation Reference

When multiple agents run in parallel against the same repository, they can clobber each other's file changes. In 2.0.0, git worktree isolation for parallel Superpowers runs is owned by the `pi-subagents` package: the root session launches parallel waves with the top-level `worktree: true` launch field, and pi-subagents creates and cleans a managed git worktree per child.

This reference targets Pi `>=1.2.0` and Superpowers `v6.4.1`.

Worktree automation starts only from an explicit Pi Superagents workflow while the default `superagents.makeSuperpowersSkillsOptInOnly: true` setting is active; ordinary Pi requests do not enter Superpowers through the upstream automatic bootstrap hook.

> **Relationship to the `using-git-worktrees` skill:** that skill guides the root-session agent in setting up *one* isolated workspace for its own feature work (detect existing isolation, prefer native tools, fall back to `git worktree add`, verify `.gitignore`). Parallel child isolation is a separate concern: it is performed by pi-subagents for concurrent subagent runs. The root session uses `using-git-worktrees` only when the active skill workflow explicitly requires root-session worktree setup; when a command resolves `worktrees.enabled: false`, the root contract forbids using the skill and creating, switching to, or requesting worktrees.

## `worktrees.enabled` Semantics

`worktrees.enabled` is a per-command policy gate (`superagents.commands.<name>.worktrees.enabled`):

- **Enabled (`true`)**: the root contract tells the session that parallel Superpowers subagent runs get their isolation from pi-subagents — launch each parallel wave with top-level `worktree: true` and let pi-subagents create and clean the managed worktrees. For parallel SDD, this is standing approval to create Task worktrees; the session does not ask again for every wave.
- **Disabled (`false`)**: no worktrees at all. The root contract treats this as an explicit user instruction that overrides any skill workflow that would normally create a worktree, and forbids passing or requesting `worktree: true` for Superpowers subagent runs.

Parallel scheduling is rejected before dispatch if the active command preset does not also enable `useSubagents: true` and `worktrees.enabled: true`; the controller surfaces a clear preflight error and the run never starts. The bundled `sp-implement-parallel` preset ships with `worktrees.enabled: false`; set it to `true` before running `/sp-implement-parallel` with worktree isolation.

`worktrees.root` is still accepted in command presets (and install migrations still carry a custom value into the parallel preset) but is **inactive in 2.0.0**: pi-subagents owns managed-worktree placement, so a Superpowers-configured root is not applied.

## Parallel SDD Worktrees

When `/sp-implement-parallel` runs—or another implementation command resolves `taskScheduling: "parallel"`, `useSubagents: true`, and `worktrees.enabled: true`—the root session controller drives the implementation plan in dependency-ready waves of at most 8 Tasks. The controller composes the three existing upstream Superpowers skills — `subagent-driven-development`, `dispatching-parallel-agents`, and `using-git-worktrees` — **without forking or editing them**:

- `subagent-driven-development` is authoritative for SDD scripts, plan workspace and ledger, handoff artifacts, and final cleanup. The active command's `reviewCadence` may override its review timing.
- `dispatching-parallel-agents` provides the wave-building and dependency-ready heuristics.
- `using-git-worktrees` provides the directory convention and safety rules for root-session worktree setup.

Each ready wave is dispatched as one parallel `subagent` call — `{workflow: "parallel", args: {tasks: [{agent, task, cwd?, model?}, ...]}}` — with top-level `worktree: true`. pi-subagents isolates each parallel child in a managed git worktree; when a Task must run in a specific location, the controller passes that absolute path as the Task's `cwd` in the parallel `args.tasks` entries instead.

Commit integration stays with the root session: successful Task commits integrate in Task-number order, then the Task worktrees are cleaned. A failed or blocked Task is never integrated; its dependents wait. If worktree creation fails, the controller reports the reason and runs the affected Tasks sequentially. If a cherry-pick conflicts, it aborts and reruns that Task sequentially from the updated parent HEAD instead of inventing a merge.

## Lifecycle

- **Worktree creation and cleanup** are performed by pi-subagents (per-child managed worktrees for `worktree: true` parallel calls; a child may override with `worktree: false`).
- **Task commit integration and Task-worktree removal** for parallel SDD are performed by the root session controller after integration, as described above.
- Child lifecycle tools (`subagent_done`, `caller_ping`) are internal child-only tools owned by the pi-subagents package; they are not user-configurable delegation controls or worktree settings.

Extension and shared-tool loading for subagents is independent of worktree isolation. Child capabilities come from role agent frontmatter; implicit Pi extension discovery in Superpowers dispatch is governed by the pi-subagents runtime.

## Requirements

- The repository must be a git repository; a dirty working tree is the user's responsibility to commit or stash before running parallel tasks.
- Worktree isolation does not change skill resolution: entrypoint root lifecycle skills and role skills (for example `sp-debug`'s `systematic-debugging`) are resolved before any child runs.
- Subagent results are returned inline through pi-subagents; worktree isolation does not require report files inside the worktree.

## Configuration

See the [Configuration Reference](configuration.md) for `superagents.commands.<name>.worktrees.*` config keys. Worktree scheduling does not change model routing: normal built-in role dispatches omit per-call model overrides and use the role tier configured through `superagents.roleTiers`/`superagents.modelTiers`.

Review timing is independently selected by `superagents.commands.<name>.reviewCadence`. The bundled implementation commands use `"per-task"`; set `"final-only"` to run one whole-plan review after integration.

## Release Notes

Worktree behavior affects parallel execution safety, so user-facing changes to this subsystem should be called out in `CHANGELOG.md` before publishing. Follow the [Release Process](releases.md) when preparing a version that changes worktree defaults, cleanup, or integration behavior.
