import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { env } from "node:process";

import { addPath, debug, info, saveState, setOutput, warning } from "#lib/actions";
import { isCacheAvailable, restoreCache } from "#lib/cache";
import { resolveReleaseAssetChecksum, verifyReleaseAsset } from "#lib/checksum";
import { ACTION_OUTPUT, ACTION_STATE, ENVIRONMENT, KPRINT, RUNTIME_OS } from "#lib/contracts";
import { describeError } from "#lib/error";
import { execFileAsync } from "#lib/exec";
import { resolveRuntimePlatform, selectReleaseAsset } from "#lib/platform";
import { parseRepository, type ReleaseRepository } from "#lib/repository";
import { cacheToolDirectory, downloadTool, extractZip, findTool } from "#lib/tool";
import { type Release, type ReleaseAsset, resolveRelease, specifiedVersion } from "#lib/version";

export const installKprint = async (
	versionInput: string,
	cacheEnabled: boolean,
	token: string,
	repository: ReleaseRepository = parseRepository(),
): Promise<{
	version: string;
	location: string;
	cacheHit: boolean;
	platformKey: string;
	releaseTag: string;
}> => {
	let release: Release | undefined;
	let version = specifiedVersion(versionInput, repository);
	if (
		version === undefined || version !== versionInput.trim()
		|| (repository.cachePrefix === KPRINT.name && /^\d+\.\d+\.\d+$/u.test(version))
	) {
		release = await resolveRelease(versionInput, token, undefined, repository);
		version = release.tag_name;
	}
	info(`Resolved kprint version: ${version}`);
	const target = await resolveRuntimePlatform();
	debug(
		`Runtime platform: os=${target.os}; cpu=${target.cpu}; libc=${
			target.libc ?? "none"
		}; byte-order=${target.byteOrder}; cache-key=${target.cacheKey}`,
	);
	const extension = target.os === RUNTIME_OS.windows ? ".exe" : "";
	// Hash exact tags: Windows paths must distinguish tags differing only by case.
	const tagKey = createHash(KPRINT.sha256Algorithm).update(version).digest("hex");

	if (cacheEnabled) {
		const cachedDir = findTool(`${repository.cachePrefix}-${repository.cacheKey}`, tagKey, target.cacheKey);
		debug(`Tool-cache lookup for kprint ${version} (${target.cacheKey}): ${cachedDir || "miss"}`);
		const cachedBinary = cachedDir === "" ? undefined : findBinary(cachedDir, extension);
		if (cachedBinary !== undefined) {
			info(`Cache hit: kprint ${version} from tool-cache`);
			return await finalize(cachedBinary, true, target.cacheKey, version);
		}
	}

	const installDir = env[ENVIRONMENT.dprintInstallDirectory] ?? join(homedir(), `.${repository.cachePrefix}`);
	const binDir = join(installDir, "bin", repository.cacheKey, target.cacheKey, tagKey);
	const binaryKey =
		`${repository.cachePrefix}-bin-v${KPRINT.binaryCacheVersion}-${repository.cacheKey}+${target.cacheKey}-${tagKey}`;
	const useActionsCache = cacheEnabled && isCacheAvailable();
	debug(`Binary install directory: ${binDir}`);
	debug(`Binary cache key: ${binaryKey}. Actions cache enabled: ${useActionsCache}`);

	if (cacheEnabled && !useActionsCache) {
		info("GitHub Actions cache is unavailable. Downloading kprint directly.");
	}
	if (useActionsCache) {
		try {
			const hitKey = await restoreCache([binDir], binaryKey);
			const restoredBinary = hitKey === undefined ? undefined : findBinary(binDir, extension);
			debug(`Binary cache restore result: ${hitKey ?? "miss"}. Binary: ${restoredBinary ?? "none"}`);
			if (restoredBinary !== undefined) {
				info(`Cache hit: kprint ${version} from actions/cache`);
				return await finalize(restoredBinary, true, target.cacheKey, version);
			}
		} catch (error) {
			warning(`Failed to restore kprint binary cache: ${describeError(error)}`);
		}
	}

	release ??= await resolveRelease(version, token, undefined, repository);
	debug(`Published release assets: ${release.assets.map(candidate => candidate.name).join(", ")}`);
	let asset: ReleaseAsset;
	try {
		asset = selectReleaseAsset(release.assets, target);
	} catch (error) {
		throw new Error(`kprint ${version} cannot be installed on ${target.cacheKey}: ${describeError(error)}`);
	}
	info(`Selected release asset: ${asset.name}`);
	const expectedChecksum = await resolveReleaseAssetChecksum(version, asset, release.assets);
	info(`Downloading kprint ${version}`);
	const zipPath = await downloadTool(asset.browser_download_url);
	await verifyReleaseAsset(zipPath, asset, expectedChecksum);
	info(`Verified SHA-256 checksum for ${asset.name}`);
	const extractedDir = await extractZip(zipPath);
	const extractedBinary = findBinary(extractedDir, extension);
	if (extractedBinary === undefined) {
		const names = KPRINT.binaryNames.map(name => `${name}${extension}`).join(" nor ");
		throw new Error(`${asset.name} has neither ${names}`);
	}
	debug(`Extracted ${asset.name} to ${extractedDir}`);
	if (target.os !== RUNTIME_OS.windows) await execFileAsync("chmod", ["+x", extractedBinary]);

	// The binary under its own name, and as dprint too, which is what
	// workflows run (kprint's archives hold only kprint).
	await mkdir(binDir, { recursive: true });
	const binaryPath = join(binDir, basename(extractedBinary));
	await cp(extractedBinary, binaryPath);
	const dprintPath = join(binDir, `${KPRINT.legacyBinaryName}${extension}`);
	if (dprintPath !== binaryPath) await cp(extractedBinary, dprintPath);
	if (cacheEnabled) {
		await cacheToolDirectory(binDir, `${repository.cachePrefix}-${repository.cacheKey}`, tagKey, target.cacheKey);
		debug(`Stored kprint ${version} in tool-cache for ${target.cacheKey}`);
	}

	if (useActionsCache) {
		saveState(ACTION_STATE.binaryCacheKey, binaryKey);
		saveState(ACTION_STATE.binaryCacheDirectory, binDir);
	}
	return await finalize(binaryPath, false, target.cacheKey, release.tag_name);
};

/** The binary in a directory, by {@link KPRINT.binaryNames}, or `undefined` if there is none. */
const findBinary = (directory: string, extension: string): string | undefined =>
	KPRINT.binaryNames.map(name => join(directory, `${name}${extension}`)).find(path => existsSync(path));

const finalize = async (
	binaryPath: string,
	cacheHit: boolean,
	platformKey: string,
	releaseTag: string,
): Promise<{ version: string; location: string; cacheHit: boolean; platformKey: string; releaseTag: string }> => {
	addPath(dirname(binaryPath));
	debug(`Verifying installed binary: ${binaryPath} ${KPRINT.command.version}`);
	const { stdout } = await execFileAsync(binaryPath, [KPRINT.command.version]);
	const output = String(stdout);
	const version = output.trim().split(" ").pop() ?? output.trim();
	setOutput(ACTION_OUTPUT.version, version);
	setOutput(ACTION_OUTPUT.location, binaryPath);
	setOutput(ACTION_OUTPUT.cacheHit, cacheHit);
	info(`kprint ${version} ready at ${binaryPath}`);
	return { version, location: binaryPath, cacheHit, platformKey, releaseTag };
};
