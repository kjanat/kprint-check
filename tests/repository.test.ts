import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

import { parseRepository, PLUGIN_CACHE_ENVIRONMENT, resolvePluginCacheDirectory } from "#lib/repository";

describe("release repository", () => {
	test("defaults to the fork and normalizes GitHub casing", () => {
		assert.strictEqual(parseRepository().name, "kjanat/kprint");
		assert.strictEqual(parseRepository(" ").name, "kjanat/kprint");
		assert.deepStrictEqual(parseRepository(" KJANAT/Dprint "), parseRepository("kjanat/kprint"));
		assert.deepStrictEqual(parseRepository(" DPRINT/Dprint "), parseRepository("dprint/dprint"));
	});

	for (
		const input of [
			"dprint",
			"https://github.com/kjanat/dprint",
			"../dprint",
			"kjanat/../dprint",
			"kjanat/dprint?x=1",
			"kjanat/.",
		]
	) {
		test(`rejects invalid repository ${input}`, () => {
			assert.throws(() => parseRepository(input), /Expected owner\/repo/);
		});
	}

	test("does not collapse distinct repository names into one namespace", () => {
		assert.notStrictEqual(parseRepository("a-b/c").cacheKey, parseRepository("a/b-c").cacheKey);
		assert.notStrictEqual(parseRepository("a-b/c_d").cacheKey, parseRepository("a/b-c_d").cacheKey);
	});

	test("uses separate default cache roots for kprint and upstream dprint", () => {
		assert.strictEqual(
			resolvePluginCacheDirectory(parseRepository(), {}, "0.70.0").directory,
			join(homedir(), ".cache", "kprint", "kjanat_kprint"),
		);
		assert.strictEqual(
			resolvePluginCacheDirectory(parseRepository("dprint/dprint"), {}, "0.56.1").directory,
			join(homedir(), ".cache", "dprint", "dprint_dprint"),
		);
	});

	test("prefers KPRINT_CACHE_DIR for kprint and keeps the dprint fallback", () => {
		const primary = join(import.meta.dirname, "primary");
		const legacy = join(import.meta.dirname, "legacy");
		const env = { KPRINT_CACHE_DIR: primary, DPRINT_CACHE_DIR: legacy };
		const kprint = parseRepository();
		const dprint = parseRepository("dprint/dprint");
		assert.equal(resolvePluginCacheDirectory(kprint, env, "0.61.0").directory, join(primary, "kjanat_kprint"));
		assert.equal(resolvePluginCacheDirectory(kprint, env, "0.60.6-kjanat").settings.variable, "DPRINT_CACHE_DIR");
		assert.equal(resolvePluginCacheDirectory(dprint, env, "0.56.1").directory, join(legacy, "dprint_dprint"));
		assert.equal(resolvePluginCacheDirectory(kprint, { ...env, KPRINT_CACHE_DIR: " " }, "0.70.0").root, legacy);
	});

	test("isolates sequential invocations without nesting and respects a changed cache root", () => {
		const root = join(import.meta.dirname, "cache");
		const fork = resolvePluginCacheDirectory(parseRepository(), { DPRINT_CACHE_DIR: root }, "0.60.6-kjanat");
		const inherited = {
			DPRINT_CACHE_DIR: fork.directory,
			[PLUGIN_CACHE_ENVIRONMENT.dprint.root]: fork.root,
			[PLUGIN_CACHE_ENVIRONMENT.dprint.path]: fork.directory,
		};
		assert.deepStrictEqual(resolvePluginCacheDirectory(parseRepository(), inherited, "0.60.6-kjanat"), fork);
		const upstream = resolvePluginCacheDirectory(parseRepository("dprint/dprint"), inherited, "0.56.1");
		assert.strictEqual(upstream.root, root);
		assert.strictEqual(upstream.directory, join(root, "dprint_dprint"));
		assert.notStrictEqual(upstream.directory, fork.directory);
		const changed = resolvePluginCacheDirectory(parseRepository(), {
			...inherited,
			DPRINT_CACHE_DIR: join(root, "custom"),
		}, "0.70.0");
		assert.strictEqual(changed.directory, join(root, "custom", "kjanat_kprint"));
	});
});
