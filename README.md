# @teelicht/pi-superagents

[Pi agent-harness](https://pi.dev) extension to support [Superpowers](https://github.com/obra/superpowers) workflows using subagents. The official Superpowers Pi package registers its skills and automatic bootstrap with Pi. By default, pi-superagents suppresses that automatic bootstrap while keeping the installed skills available for explicit or trigger-driven use.

## Features

- **Superpowers Workflow**: Proven pipeline for robust AI-assisted development.
- **Role-Specific Agents**: Thin agents-layer for every phase of the development lifecycle.
- **Model Tiers & Command Settings**: Abstract model selection (cheap, balanced, max) for each agent. One model and optional thinking level can be configured per tier. Custom tiers are possible. Models, tier thinking, and command-scoped behavior toggles are configured in `config.json`.
- **Plannotator Integration**: Optional event bridge to [Plannotator](https://plannotator.ai/) for browser-based spec/plan review and approval (setting).
- **Worktree Isolation**: Optional git worktree creation for parallel tasks to prevent filesystem conflicts. Worktree-backed parallel children are joined before cleanup; worktree policy is unchanged.
- **Subagent Extension & Tool Defaults**: Child subagent execution is owned by the `pi-subagents` package. The `superagents.extensions` and `superagents.tools` keys are still accepted for config compatibility but no longer inject child policy; role agent `tools:`/`skills:` frontmatter (plus `superagents.tools` documentation of the shared read-only baseline) controls child capabilities.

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
with a timestamped backup. Existing users keep `modelTiers`; TUI settings are
gone, and tiers now take effect through Pi's `subagents.agentOverrides`
settings-file mapping. To remove:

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

- **[Configuration](docs/configuration.md)** - Configuration reference: model tiers, commands, project trust, run history, and settings.
- **[Worktree Isolation](docs/worktrees.md)** - Git worktree setup.
- **[Parameters API](docs/parameters.md)** - Full parameter reference for the `subagent` tool.
- **[Skills Reference](docs/skills.md)** - Skill locations, injection, and frontmatter.
- **[Release Process](docs/releases.md)** - Maintainer steps for GitHub Releases and npm Trusted Publishing.

## Credits

- This was originally a fork of [pi-subagents](https://github.com/nicobailon/pi-subagents), so thanks for all the ground-work. This repo however moved far off the original.
- [pi-interactive-subagents](https://github.com/hazat/pi-interactive-subagents) for the session-mode implementation.
- [@tintinweb/pi-subagents](https://github.com/tintinweb/pi-subagents) for UI inspiration.
- And of course [Pi](https://pi.dev) for the awesome foundation.
