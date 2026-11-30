/**
 * Runtime dependency guard for the pi-subagents hard dependency.
 *
 * Key responsibilities:
 * - check whether an npm package is resolvable from this extension module's
 *   location (i.e. installed in the Pi package tree)
 *
 * Important dependencies / side effects:
 * - node:module `createRequire` bound to this file's URL; no filesystem writes.
 */

import { createRequire } from "node:module";

const requireFromModule = createRequire(import.meta.url);

/**
 * Check whether an npm package can be resolved from this module's package tree.
 *
 * Inputs/outputs:
 * - accepts an npm package name (e.g. `"pi-subagents"`)
 * - returns `true` when `require.resolve` finds a matching package entry
 *
 * Invariants/failures:
 * - never throws; every resolution error (missing package, bad name, broken
 *   install) maps to `false`
 *
 * @param packageName npm package name to probe.
 * @returns Whether the package is installed and resolvable from this module.
 */
export function canResolvePackage(packageName: string): boolean {
	try {
		requireFromModule.resolve(packageName);
		return true;
	} catch {
		return false;
	}
}
