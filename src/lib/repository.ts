import { homedir } from "node:os";
import { join } from "node:path";

import { ENVIRONMENT } from "#lib/contracts";

export const PLUGIN_CACHE_ENVIRONMENT = {
	kprint: {
		variable: ENVIRONMENT.kprintCacheDirectory,
		root: "KPRINT_ACTION_CACHE_ROOT",
		path: "KPRINT_ACTION_CACHE_PATH",
	},
	dprint: {
		variable: ENVIRONMENT.dprintCacheDirectory,
		root: "DPRINT_ACTION_CACHE_ROOT",
		path: "DPRINT_ACTION_CACHE_PATH",
	},
} as const;

/** GitHub release source and its unambiguous filesystem/cache namespace. */
export interface ReleaseRepository {
	readonly name: string;
	readonly cacheKey: string;
	readonly cachePrefix: "kprint" | "dprint";
}

export const KPRINT_REPOSITORY = "kjanat/kprint";

export function parseRepository(input = KPRINT_REPOSITORY): ReleaseRepository {
	const requested = input.trim().toLowerCase();
	const name = requested === "" || requested === "kjanat/dprint" ? KPRINT_REPOSITORY : requested;
	if (!/^[a-z\d](?:[a-z\d-]*[a-z\d])?\/[a-z\d][a-z\d._-]*$/u.test(name)) {
		throw new Error(`Invalid repository: ${input}. Expected owner/repo.`);
	}
	return { name, cacheKey: name.replace("/", "_"), cachePrefix: name === KPRINT_REPOSITORY ? "kprint" : "dprint" };
}

/** Keep the user's cache root while avoiding nesting across action invocations. */
export function resolvePluginCacheDirectory(
	repository: ReleaseRepository,
	environment: Readonly<Record<string, string | undefined>>,
	releaseTag: string,
) {
	const tag = releaseTag.startsWith("v") ? releaseTag.slice(1) : releaseTag;
	const [major, minor] = tag.split(".");
	// kprint 0.61.0 introduced KPRINT_CACHE_DIR. Older releases only read DPRINT_CACHE_DIR.
	const profile = repository.name === KPRINT_REPOSITORY && !(major === "0" && Number(minor) < 61)
		? "kprint"
		: "dprint";
	const settings = PLUGIN_CACHE_ENVIRONMENT[profile];
	const source = environment[settings.variable]?.trim() ? settings : PLUGIN_CACHE_ENVIRONMENT.dprint;
	const value = environment[source.variable];
	const configured = value?.trim() ? value : undefined;
	const inheritedRoot = configured !== undefined && configured === environment[source.path]
		? environment[source.root]
		: undefined;
	const root = inheritedRoot ?? configured ?? join(homedir(), ".cache", profile);
	return { root, directory: join(root, repository.cacheKey), settings };
}
