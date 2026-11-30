/**
 * Unit coverage for the pi-subagents runtime dependency guard.
 *
 * Responsibilities:
 * - verify `canResolvePackage` reports true for the installed pi-subagents hard dependency
 * - verify `canResolvePackage` reports false for packages that are not installed
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canResolvePackage } from "../../src/extension/dependency-guard.ts";

void describe("dependency guard", () => {
	void it("resolves the installed pi-subagents dependency", () => {
		assert.equal(canResolvePackage("pi-subagents"), true);
	});

	void it("reports a missing package as unresolvable", () => {
		assert.equal(canResolvePackage("@definitely-not-installed-xyz"), false);
	});
});
