# Pre-Review Gates for Plannotator Spec/Plan Review — Design

## Intent & Why

In `/sp-brainstorm` runs the model frequently skips the upstream brainstorming
**Builder check** (dispatch a fresh subagent with `builder-check-prompt.md`)
and goes straight to `superpowers_spec_review`. In `/sp-plan` runs it skips
the writing-plans **Self-Review** checklist before calling
`superpowers_plan_review`.

Evidence from session logs:

- Of 73 sessions that called `superpowers_spec_review`, the Builder check
  (subagent dispatch + reading `builder-check-prompt.md`) was executed in
  18 (≈25%); the rest went straight to the review tool.
- Of 81 sessions that called `superpowers_plan_review`, only ~6 showed the
  full five-point Self-Review checklist between saving the plan and the
  review call; ~19 (≈23%) showed no self-review markers at all.

Detection note: Builder-check detection is direct (tool calls + file read);
self-review detection is heuristic (assistant text between saving and the
review call), so plan-side numbers approximate real behavior.

Root cause (code-level, not model sloppiness):

1. The root prompt's Plannotator contract
  (`src/superpowers/root-prompt.ts`, `buildPlannotatorReviewContract`) says
  "At the review gate for this workflow phase, call the appropriate
  Plannotator review tool" — the only concrete "next step" instruction the
  model is told to treat as authoritative runtime policy. No pre-review step
  is named, so "artifact saved → review tool" is the path of least
  resistance.
2. The tool descriptions set only minimal preconditions
  (`src/extension/index.ts`): `superpowers_spec_review` = "Use only after
  the saved brainstorming spec exists"; `superpowers_plan_review` = "Use
  only at the normal plan approval point". Neither names the upstream
  pre-review step.
3. The Builder check is additionally hard to execute in this runtime
  (conditional, sibling-file read, asks for a "general-purpose subagent"
  that does not exist here) — see Non-Goals.

## Goals

- Make the Plannotator contract name the upstream pre-review step as an
  explicit precondition of the review gate, for both phases.
- Align both review tool descriptions with that precondition.

## Non-Goals / Anti-Goals

- **No hard runtime gate.** `superpowers_spec_review` must stay callable
  when a Builder check was legitimately skipped (small-change designs skip
  it by the skill's own rule). No session-state tracking.
- **No `useSubagents` preset change** for `sp-brainstorm` and no delegation
  contract in brainstorm runs; the one-line role mapping is sufficient.
  (Original option 1c is out.)
- **No compaction re-arm changes.** The implement-oriented
  task-scheduling text emitted in brainstorm/plan runs remains a known
  smell and is not touched here.
- **No changes to Superpowers skill files** (project rule: never adapt
  skill files directly).

## Constraints

- The fix lives in pi-superagents' own prompt/tool code only.
- Keep the existing rejected/unavailable contract lines verbatim; existing
  tests and downstream behavior depend on them.
- The contract does not duplicate skill-level conditions; it names the
  steps and defers qualification to the skill text (per option 2b).

## Approaches

1. **Wording fix: contract + tool descriptions (confirmed).** Name the
   pre-review steps in `buildPlannotatorReviewContract` and in both tool
   descriptions. Cheapest change that addresses the actual driver; no
   behavior or state machinery. Trade-off: soft enforcement — the model
   could still rationalize, but the contract is the authoritative block it
   follows.
2. **One-line role mapping (included, chosen).** Upstream's
   "general-purpose subagent" (e.g. the brainstorming Builder check) maps
   to `sp-research` in this runtime, expressed as a single contract line.
   Chosen because it makes the Builder check executable in this runtime
   without touching the `sp-brainstorm` preset or adding a delegation
   contract to brainstorm runs. No exception wording is needed alongside
   it (see Decided).
3. **Hard gate in the review tools** (reject the call until the pre-review
   step is proven). Dropped: needs session-state tracking, more code, and
   breaks legitimate small-change flows.

## Decided (by the user)

- Option **1b**: contract wording + tool descriptions + one role-mapping
  line. No preset changes, no hard gate.
- Option **2b**: the small-change exception is **not** stated in the
  contract; the skill's own "(for a project)" wording carries the
  condition. The contract names the pre-review step, the skill qualifies
  it.
- Scope covers both phases: brainstorming Builder check before
  `superpowers_spec_review`, and writing-plans Self-Review before
  `superpowers_plan_review`.

## Left to the builder

- Exact wording of the contract lines and tool descriptions. Requirements:
  the review tool is the *final* gate of the phase; for a brainstorming
  spec, call `superpowers_spec_review` only after the upstream
  brainstorming pre-review steps (the Builder check) are complete; for an
  implementation plan, call `superpowers_plan_review` only after the
  writing-plans Self-Review checklist has been run and findings fixed
  inline. No small-change exception line in the contract (the skill's own
  "(for a project)" wording carries it). One mapping line: upstream
  "general-purpose subagent" (e.g. the Builder check) maps to the
  `sp-research` role in this runtime. Keep the existing rejected/unavailable
  contract lines verbatim.
- Mapping-line placement: it must be visible in brainstorming runs; shared
  block versus entry-skill-conditional emission is the builder's call,
  preferring the smallest diff.
- Tests: assert the new precondition lines and the mapping line in
  `test/unit/superpowers-root-prompt.test.ts` while keeping existing
  assertions green (e.g. "revise the artifact, save it, and resubmit").
- Docs: `docs/parameters.md` (Review Bridge Tools section) and
  `CHANGELOG.md`.
