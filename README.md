# @teelicht/pi-superagents

[Pi agent-harness](https://pi.dev) extension: a [Superpowers](https://github.com/obra/superpowers) workflow layer on top of the [`pi-subagents`](https://github.com/nicobailon/pi-subagents) package. The official Superpowers Pi package registers its skills and automatic bootstrap with Pi. By default, pi-superagents suppresses that automatic bootstrap while keeping the installed skills available for explicit or trigger-driven use.

## Features

- **Superpowers Workflow**: Proven pipeline for robust AI-assisted development.
- **Role-Specific Agents**: Thin agents-layer for every phase of the development lifecycle.
- **Model Tiers & Command Settings**: Abstract model selection (cheap, balanced, max) for each agent. One model and optional thinking level can be configured per tier. Custom tiers are possible. Models, tier thinking, and command-scoped behavior toggles are configured in `config.json`.
- **Plannotator Integration**: Optional event bridge to [Plannotator](https://plannotator.ai/) for browser-based spec/plan review and approval (setting).
- **Worktree Isolation**: Optional git worktree isolation for parallel Superpowers runs, owned by the `pi-subagents` package. When a command resolves `worktrees.enabled: true`, parallel waves are launched with the pi-subagents `worktree: true` launch field and each child runs in a managed git worktree; when disabled, no worktrees are created at all.
- **Subagent Extension & Tool Defaults**: Child subagent execution is owned by the `pi-subagents` package. The `superagents.extensions` and `superagents.tools` keys remain accepted for config compatibility but are inactive in 2.0.0; child capabilities come from the role agents' `tools:`/`skills:` frontmatter, which pi-subagents reads.

## Installation

```bash
pi install npm:@teelicht/pi-superagents
pi install npm:pi-subagents
```

> [!NOTE]
> Requires Pi `>=1.2.0` and Superpowers v6.4.1+ ([`superpowers` skills](https://skills.sh/obra/superpowers)), installable with `pi install git:github.com/obra/superpowers`.

This is a two-package install: this package provides the thin layer and role
agents, while [`pi-subagents`](https://github.com/nicobailon/pi-subagents)
provides the `subagent` tool and runtime. On install, the extension creates
`config.json` from the bundled defaults and migrates existing configs in place
with a timestamped backup. Only the `modelTiers` mapping is migrated; nothing
else is. The TUI settings overlay and run history from earlier releases are
gone, and all workflow toggles now live in `config.json`, with model tiers
taking effect through Pi's `subagents.agentOverrides` settings-file mapping.
To remove:

```bash
pi remove npm:@teelicht/pi-superagents
```

For local development, use the package shortcut for the repository-local
installer. It copies both this package and `pi-subagents` (from `node_modules`)
into the target extension directory so a single dev install loads both packages:

```bash
pnpm run install:local
```

## Slash Commands

| Command                          | Description                                                           |
| -------------------------------- | --------------------------------------------------------------------- |
| `/sp-brainstorm <task>`          | Brainstorm a task and save a spec, optionally review it with Plannotator |
| `/sp-plan <task>`                | Plan a task with optional Plannotator plan review                     |
| `/sp-implement <task>`           | Run an implementation task sequentially through the Superpowers flow  |
| `/sp-implement-parallel <task>`  | Run dependency-ready implementation Tasks in isolated parallel worktrees |

With `superagents.makeSuperpowersSkillsOptInOnly: true` (default), the automatic `using-superpowers` bootstrap is disabled. Start workflows through `/sp-*` or explicit `/skill:*` commands; other installed skills such as `diagnosing-superpowers` remain available through their own triggers. Set the option to `false` to restore automatic bootstrap.

## Documentation

- **[Configuration](docs/configuration.md)** - Configuration reference: model tiers and role tiers, commands, project trust, and config diagnostics.
- **[Worktree Isolation](docs/worktrees.md)** - Git worktree setup.
- **[Parameters API](docs/parameters.md)** - Full parameter reference for the `subagent` tool.
- **[Skills Reference](docs/skills.md)** - Skill locations, injection, and frontmatter.
- **[Release Process](docs/releases.md)** - Maintainer steps for GitHub Releases and npm Trusted Publishing.

## Credits

- [pi-subagents](https://github.com/nicobailon/pi-subagents) — the subagent runtime this layer builds on: it launches the children, renders results, owns worktree isolation, and provides the status UI. Thanks for all the ground work.
- [@tintinweb/pi-subagents](https://github.com/tintinweb/pi-subagents) for UI inspiration.
- And of course [Pi](https://pi.dev) for the awesome foundation.
