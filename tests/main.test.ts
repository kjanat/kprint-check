import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

import * as actions from "#lib/actions";
import * as cache from "#lib/cache";
import { ACTION_INPUT, ENVIRONMENT } from "#lib/contracts";
import { PLUGIN_CACHE_ENVIRONMENT } from "#lib/repository";
import { useTestContext } from "#test/helpers";

const context = useTestContext();

test("main controls plugin and binary cache operations independently", async t => {
	const root = await context.temporaryDirectory("kprint-check-main-");
	for (
		const name of [
			ENVIRONMENT.kprintCacheDirectory,
			ENVIRONMENT.dprintCacheDirectory,
			PLUGIN_CACHE_ENVIRONMENT.kprint.root,
			PLUGIN_CACHE_ENVIRONMENT.kprint.path,
			PLUGIN_CACHE_ENVIRONMENT.dprint.root,
			PLUGIN_CACHE_ENVIRONMENT.dprint.path,
		]
	) {
		context.setEnvironment(name, undefined);
	}
	context.setEnvironment(ENVIRONMENT.kprintCacheDirectory, join(root, "plugins"));
	context.setEnvironment(ENVIRONMENT.dprintCacheDirectory, join(root, "legacy-plugins"));
	const configPath = join(root, "dprint.toml");
	await writeFile(configPath, "plugins = []");
	const inputs: Record<string, string> = {
		[ACTION_INPUT.installOnly]: "true",
		[ACTION_INPUT.cache]: "false",
		[ACTION_INPUT.configPath]: configPath,
	};
	const installations: boolean[] = [];
	const versions: string[] = [];
	let releaseTag = "0.70.0";
	const restores: string[] = [];
	const warmups: Array<readonly string[]> = [];
	const actionsMock = {
		cache: false,
		exports: {
			...actions,
			getInput: (name: string) => inputs[name] ?? "",
			info: () => {},
			debug: () => {},
			exportVariable: (name: string, value: string) => {
				process.env[name] = value;
			},
			saveState: () => {},
			setOutput: () => {},
			setFailed: (message: string) => {
				throw new Error(message);
			},
		},
	};
	t.mock.module("#lib/actions", actionsMock);
	const cacheMock = {
		cache: false,
		exports: {
			...cache,
			isCacheAvailable: () => true,
			restoreCache: async (_paths: string[], key: string) => {
				restores.push(key);
				return undefined;
			},
		},
	};
	t.mock.module("#lib/cache", cacheMock);
	const installMock = {
		cache: false,
		exports: {
			installKprint: async (version: string, binaryCache: boolean) => {
				versions.push(version);
				installations.push(binaryCache);
				return {
					version: releaseTag,
					releaseTag,
					location: join(root, "kprint"),
					platformKey: "test-platform",
					cacheHit: false,
				};
			},
		},
	};
	t.mock.module("#lib/install", installMock);
	const warmupMock = {
		cache: false,
		exports: {
			warmupPlugins: async (_path: string, configs: readonly string[]) => {
				warmups.push(configs);
				return true;
			},
		},
	};
	t.mock.module("#lib/warmup", warmupMock);
	const { run } = await import("#main");
	await run(); // Drain the entrypoint's automatic invocation before checking each case.
	assert.equal(process.env.KPRINT_CACHE_DIR, join(root, "plugins", "kjanat_kprint"));
	assert.equal(process.env.DPRINT_CACHE_DIR, join(root, "legacy-plugins"));
	releaseTag = "0.60.6-kjanat";
	await run();
	assert.equal(process.env.DPRINT_CACHE_DIR, join(root, "legacy-plugins", "kjanat_kprint"));
	assert.equal(process.env.KPRINT_CACHE_DIR, join(root, "plugins", "kjanat_kprint"));
	releaseTag = "0.70.0";
	for (
		const [current, legacy, expected] of [
			["", "", "latest"],
			["latest", "", "latest"],
			["", "0.62.0", "0.62.0"],
			["0.70.0", "", "0.70.0"],
			["latest", "0.62.0", "0.62.0"],
			["0.70.0", "0.62.0", "0.70.0"],
		] as const
	) {
		inputs[ACTION_INPUT.kprintVersion] = current;
		inputs[ACTION_INPUT.dprintVersion] = legacy;
		await run();
		assert.equal(versions.at(-1), expected);
	}
	delete inputs[ACTION_INPUT.kprintVersion];
	delete inputs[ACTION_INPUT.dprintVersion];
	for (
		const { plugin, binary, expectedPlugin, expectedBinary } of [
			{ plugin: "", binary: "", expectedPlugin: true, expectedBinary: false },
			{ plugin: "true", binary: "false", expectedPlugin: true, expectedBinary: false },
			{ plugin: "false", binary: "false", expectedPlugin: false, expectedBinary: false },
			{ plugin: "false", binary: "true", expectedPlugin: false, expectedBinary: true },
			{ plugin: "true", binary: "true", expectedPlugin: true, expectedBinary: true },
		]
	) {
		inputs[ACTION_INPUT.cache] = plugin;
		inputs[ACTION_INPUT.cacheBinary] = binary;
		installations.length = 0;
		restores.length = 0;
		warmups.length = 0;
		await run();
		assert.deepStrictEqual(installations, [expectedBinary]);
		assert.strictEqual(restores.length, expectedPlugin ? 1 : 0);
		assert.strictEqual(warmups.length, expectedPlugin ? 1 : 0);
	}

	const url = "https://example.test/configs/kprint.json";
	inputs[ACTION_INPUT.configPath] = url;
	inputs[ACTION_INPUT.cache] = "true";
	const fetch = t.mock.method(
		globalThis,
		"fetch",
		async () => Response.json({ plugins: ["npm:@dprint/json@0.28.3"], toml: { configFile: "tombi.toml" } }),
	);
	warmups.length = 0;
	await run();
	assert.equal(fetch.mock.callCount(), 1);
	assert.deepEqual(warmups, [[url]]);
});
