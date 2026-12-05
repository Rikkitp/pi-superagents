# Pre-Review Gates for Plannotator Spec/Plan Review — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Name the upstream pre-review steps (brainstorming Builder check, writing-plans Self-Review) as explicit preconditions of the Plannotator review gate in the root prompt contract and in both review tool descriptions.

**Architecture:** Prompt/wording-only change. Extend `buildPlannotatorReviewContract` in `src/superpowers/root-prompt.ts` with five new lines (final-gate statement, two full-run preconditions that name the evidence of a real run, one role-mapping line, one anti-dilution line) and extend the two review tool `description` strings in `src/extension/index.ts`. No runtime state, no hard gates, no Superpowers skill-file changes (project rule).

**Tech Stack:** TypeScript (Pi extension), `node:test` unit + integration tests, Biome + `tsc` quality gates (`pnpm qa`).

**Spec:** `docs/superpowers/specs/2026-12-05-pre-review-gates-design.md`

## Global Constraints

- Never modify Superpowers skill files (project rule and spec non-goal).
- Keep the existing rejected/unavailable contract lines verbatim:
  - `If the review tool returns rejected, treat the response as review feedback, revise the artifact, save it, and resubmit.`
  - `If the tool returns unavailable, show one concise warning and continue with normal text-based approval.`
- No hard runtime gate: both review tools stay callable when a pre-review step was legitimately skipped (the brainstorming skill's own "(for a project)" wording carries the small-change exception; no exception line goes in the contract or the tool descriptions).
- No `useSubagents` preset changes, no delegation-contract additions for brainstorm runs, no compaction re-arm changes.
- All existing tests stay green.

## Review Focus

1. Plan run after context compaction: the compaction reminder re-arms only lifecycle triggers and omits the pre-review precondition, so a model could call `superpowers_plan_review` before Self-Review after re-arming; the spec explicitly excludes compaction changes, so this known gap is not pinned by a test (pinning the absence would block the later fix).
2. `usePlannotatorReview: false`: none of the new lines may appear in the disabled contract — pinned in Task 1 (`doesNotMatch` on the final-gate phrase in the disabled-contract test).
3. Brainstorming run with Plannotator enabled: the spec-precondition and mapping lines must be visible in that prompt — pinned in Task 1 (matches in the brainstorming entry-skill test).
4. Run with subagents absent and Plannotator enabled: the mapping line still emits next to the "Do not call `subagent`" contract and must stay inert, not contradictory — pinned in Task 1 (match in the booleans-absent test).
5. Tool description wording: nothing currently pins it, so a future rewrite could silently drop the precondition — pinned in Task 2 (description assertions in the integration test).
6. Residual risk of the spec's chosen wording-only approach: the model can still run a watered-down Builder check (inline self-check instead of a subagent dispatch) or a one-line Self-Review and claim completion; no test can observe the model's actual run, so the mitigation is the contract's evidence naming (`builder-check-prompt.md` dispatch, every checklist check, findings incorporated/fixed inline) plus the anti-dilution line — accepted per the spec's option-1 trade-off.

---

### Task 1: Precondition lines in the Plannotator review contract

**Files:**
- Modify: `src/superpowers/root-prompt.ts` (`buildPlannotatorReviewContract`, enabled branch)
- Test: `test/unit/superpowers-root-prompt.test.ts`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: the enabled Plannotator contract block gains, in order after the existing `Use `superpowers_plan_review` for implementation plans and `superpowers_spec_review` for brainstorming specs.` line: (1) `The review tool is the final gate of its workflow phase.` (2) `Call `superpowers_spec_review` only after the full upstream brainstorming Builder check is complete: the check subagent has been dispatched with `builder-check-prompt.md` and its findings incorporated into the spec.` (3) `Call `superpowers_plan_review` only after the full writing-plans Self-Review has been run: every check in the checklist executed against the saved plan and its findings fixed inline.` (4) `Upstream references to a general-purpose subagent (for example the Builder check) map to the `sp-research` role in this runtime.` (5) `A watered-down run of a pre-review step, or merely claiming it was done, does not count as having run it; complete the full step before calling the review tool.` All other existing lines stay in place, including the approved/rejected/unavailable lines verbatim.

- [x] **Step 1: Write the failing test assertions**

In `test/unit/superpowers-root-prompt.test.ts`:

In the test `bootstraps using-superpowers and enables delegation when configured`, immediately after the existing line `assert.match(prompt, /If the tool returns unavailable, show one concise warning/);`, add:

```ts
assert.match(prompt, /The review tool is the final gate of its workflow phase/);
assert.match(prompt, /Call `superpowers_spec_review` only after the full upstream brainstorming Builder check is complete/);
assert.match(prompt, /dispatched with `builder-check-prompt.md` and its findings incorporated into the spec/);
assert.match(prompt, /Call `superpowers_plan_review` only after the full writing-plans Self-Review has been run/);
assert.match(prompt, /every check in the checklist executed against the saved plan and its findings fixed inline/);
assert.match(prompt, /does not count as having run it/);
assert.match(prompt, /map to the `sp-research` role in this runtime/);
```

In the test `forbids subagent tools and worktrees when both are disabled`, immediately after `assert.match(prompt, /Plannotator browser review is DISABLED/);`, add:

```ts
assert.doesNotMatch(prompt, /final gate of its workflow phase/);
```

In the test `omits delegation, tdd, branch, worktree contracts when booleans are absent`, immediately after `assert.match(prompt, /superpowers_plan_review/);`, add:

```ts
assert.match(prompt, /map to the `sp-research` role in this runtime/);
```

In the test `includes entry skill content for brainstorming`, immediately after `assert.match(prompt, /superpowers_plan_review/);`, add:

```ts
assert.match(prompt, /upstream brainstorming Builder check is complete/);
assert.match(prompt, /map to the `sp-research` role in this runtime/);
```

- [x] **Step 2: Run tests to verify they fail**

Run: `node --experimental-strip-types --test test/unit/superpowers-root-prompt.test.ts`
Expected: the seven new matches in the first test fail (the current contract lacks those lines); all pre-existing assertions still pass.

- [x] **Step 3: Add the precondition lines to `buildPlannotatorReviewContract` in `src/superpowers/root-prompt.ts`**

In the enabled branch, insert after the existing `"Use `superpowers_plan_review` for implementation plans and `superpowers_spec_review` for brainstorming specs.",` array entry, in this order:

```ts
"The review tool is the final gate of its workflow phase.",
"Call `superpowers_spec_review` only after the full upstream brainstorming Builder check is complete: the check subagent has been dispatched with `builder-check-prompt.md` and its findings incorporated into the spec.",
"Call `superpowers_plan_review` only after the full writing-plans Self-Review has been run: every check in the checklist executed against the saved plan and its findings fixed inline.",
"Upstream references to a general-purpose subagent (for example the Builder check) map to the `sp-research` role in this runtime.",
"A watered-down run of a pre-review step, or merely claiming it was done, does not count as having run it; complete the full step before calling the review tool.",
```

No other change to the function: the disabled branch and the approved/rejected/unavailable lines stay untouched.

- [x] **Step 4: Run tests to verify they pass**

Run: `node --experimental-strip-types --test test/unit/superpowers-root-prompt.test.ts`
Expected: PASS, including all pre-existing assertions (in particular `revise the artifact, save it, and resubmit`, `If the tool returns unavailable, show one concise warning`, and the disabled-contract `doesNotMatch` lines).

- [x] **Step 5: Commit**

```bash
git add src/superpowers/root-prompt.ts test/unit/superpowers-root-prompt.test.ts
git commit -m "feat: name upstream pre-review steps as Plannotator review preconditions"
```

---

### Task 2: Precondition wording in review tool descriptions + docs

**Files:**
- Modify: `src/extension/index.ts` (`planReviewTool.description` and `specReviewTool.description` only)
- Test: `test/integration/plannotator-review-tool.test.ts`
- Modify: `docs/parameters.md` (`## Review Bridge Tools` section intro)
- Modify: `CHANGELOG.md` (`## [Unreleased]`)

**Interfaces:**
- Consumes: the precondition phrasing pinned in Task 1 (`writing-plans Self-Review checklist`, `upstream brainstorming Builder check`).
- Produces: `superpowers_plan_review` description = `Send the final Superpowers implementation plan through the optional Plannotator browser review bridge. Use only at the normal plan approval point, after the full writing-plans Self-Review checklist has been run, with findings fixed inline.`; `superpowers_spec_review` description = `Send the final saved Superpowers brainstorming spec through the optional Plannotator browser review bridge. Use only after the saved brainstorming spec exists and the full upstream brainstorming Builder check is complete.`

- [x] **Step 1: Write the failing test assertions**

In `test/integration/plannotator-review-tool.test.ts`:

In the first test of `describe("superpowers_plan_review tool")` (`emits a plan-review request and returns approval`), immediately after `assert.ok(tool, "expected superpowers_plan_review tool to be registered");`, add:

```ts
assert.match(tool.description, /after the full writing-plans Self-Review checklist has been run, with findings fixed inline/);
```

In the first test of `describe("superpowers_spec_review tool")`, immediately after its `assert.ok(tool, "expected superpowers_spec_review tool to be registered");`, add:

```ts
assert.match(tool.description, /and the full upstream brainstorming Builder check is complete/);
```

- [x] **Step 2: Run tests to verify they fail**

Run: `node --experimental-strip-types --import ./test/support/register-loader.mjs --test test/integration/plannotator-review-tool.test.ts`
Expected: the two new description assertions fail; all pre-existing tests still pass.

- [x] **Step 3: Update the two tool descriptions in `src/extension/index.ts`**

Set `planReviewTool.description` and `specReviewTool.description` to the exact strings given in this task's Interfaces block. No other change to `src/extension/index.ts`.

- [x] **Step 4: Run tests to verify they pass**

Run: `node --experimental-strip-types --import ./test/support/register-loader.mjs --test test/integration/plannotator-review-tool.test.ts`
Expected: PASS.

- [x] **Step 5: Update `docs/parameters.md`**

In the `## Review Bridge Tools` section, after the existing intro paragraph ("These tools are registered for root Superpowers workflows ..."), add:

```md
The root prompt contract treats each review tool as the final gate of its workflow phase: call `superpowers_spec_review` only after the full upstream brainstorming Builder check is complete, and `superpowers_plan_review` only after the full writing-plans Self-Review has been run with its findings fixed inline. A watered-down run of a pre-review step, or merely claiming it was done, does not count as having run it. Upstream references to a general-purpose subagent (for example the Builder check) map to the `sp-research` role in this runtime.
```

- [x] **Step 6: Update `CHANGELOG.md`**

Add as the first bullet under `## [Unreleased]`:

```md
- Named the upstream pre-review steps (brainstorming Builder check, writing-plans Self-Review) as explicit full-run preconditions in the Plannotator review contract and both review tool descriptions: a watered-down run or a claim of having done them does not count; upstream "general-purpose subagent" references now map to the `sp-research` role.
```

- [x] **Step 7: Run the full quality gate**

Run: `pnpm qa`
Expected: Biome check, `tsc --noEmit`, and all unit, integration, and e2e tests pass.

- [x] **Step 8: Commit**

```bash
git add src/extension/index.ts test/integration/plannotator-review-tool.test.ts docs/parameters.md CHANGELOG.md
git commit -m "docs: align review tool descriptions and docs with pre-review preconditions"
```
