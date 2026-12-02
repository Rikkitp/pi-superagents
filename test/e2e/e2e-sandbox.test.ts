/**
 * E2E test: extension loading and tool registration.
 *
 * Uses pi-test-harness createTestSession to verify that the extension
 * loads correctly and the foreground subagent tool responds to calls.
 *
 * In pi-subagents 0.90 this is a two-package install, so we load both
 * extensions in one session: our thin layer (`src/extension/index.ts`) plus
 * pi-subagents' entrypoint from `node_modules`. All three tools are registered
 * by these two packages together (`subagent` from pi-subagents, the two
 * Plannotator review tools from our extension). Child dispatch for `subagent`
 * is handled by the existing mock-pi mechanism (see test/support/mock-pi.ts),
 * which intercepts the child spawn that pi-subagents 0.90 performs; no change
 * to mock-pi.ts was required because it drives any spawned child uniformly.
 */

import assert from "node:assert/strict";
import * as path from "node:path";
import { afterEach, describe, it } from "node:test";
import { tryImport } from "../support/helpers.ts";

const harness = await tryImport<any>("@marcfargas/pi-test-harness");
const available = !!harness;

const EXTENSION = path.resolve("src/extension/index.ts");
// pi-subagents' bundled extension entrypoint (two-package install).
const PI_SUBAGENTS_EXTENSION = path.resolve("node_modules/pi-subagents/bundle/index.js");
// `subagent` is now registered by pi-subagents, not by our thin layer.
const EXPECTED_TOOLS = ["subagent", "superpowers_plan_review", "superpowers_spec_review"];

void describe("extension loading", { skip: !available ? "pi-test-harness not available" : undefined }, () => {
	const { createTestSession, when, calls, says } = harness;
	let t: any;

	afterEach(() => t?.dispose());

	void it("loads both extensions and subagent tool responds", async () => {
		t = await createTestSession({
			extensions: [EXTENSION, PI_SUBAGENTS_EXTENSION],
			mockTools: { bash: "ok", read: "ok", write: "ok", edit: "ok" },
		});

		assert.deepEqual(t.loaded?.extensionErrors ?? [], [], "both extensions should load without errors");
		for (const toolName of EXPECTED_TOOLS) {
			assert.ok(t.loaded?.tools.includes(toolName), `expected ${toolName} to be registered`);
		}

		await t.run(when("Run recon", [calls("subagent", { agent: "sp-recon", task: "hello" }), says("Done.")]));

		const results = t.events.toolResultsFor("subagent");
		assert.equal(results.length, 1, "subagent tool should respond");
		// sp-recon is a builtin agent, so this should not be an agent-not-found error
		assert.ok(!results[0].isError, `should not be an error: ${results[0].text}`);
	});
});
