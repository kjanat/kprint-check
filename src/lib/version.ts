import type { OutgoingHttpHeaders } from "node:http";

import { DPRINT } from "#lib/contracts";
import { GITHUB_API, githubApiHeaders } from "#lib/github";
import { KPRINT_REPOSITORY, parseRepository, type ReleaseRepository } from "#lib/repository";

export interface ReleaseAsset {
	name: string;
	browser_download_url: string;
	digest: string | null;
}

export interface Release {
	tag_name: string;
	assets: ReleaseAsset[];
}

interface JsonClient {
	getJson<T>(url: string, headers?: OutgoingHttpHeaders): Promise<{ statusCode: number; result: T | null }>;
}

const jsonClient: JsonClient = {
	async getJson<T>(url: string, headers: OutgoingHttpHeaders = {}) {
		const requestHeaders = new Headers();
		for (const [name, value] of Object.entries(headers)) {
			if (value !== undefined) requestHeaders.set(name, Array.isArray(value) ? value.join(", ") : String(value));
		}
		const response = await fetch(url, { headers: requestHeaders });
		return { statusCode: response.status, result: await response.json() as T };
	},
};

export const specifiedVersion = (input: string): string | undefined => {
	const requested = input.trim();
	return requested === "" || requested.toLowerCase() === DPRINT.latestVersion ? undefined : requested;
};

const isRelease = (value: unknown): value is Release => {
	if (value === null || typeof value !== "object") return false;
	const release = value as Partial<Release>;
	return typeof release.tag_name === "string" && release.tag_name !== ""
		&& Array.isArray(release.assets)
		&& release.assets.every(asset =>
			asset !== null
			&& typeof asset === "object"
			&& typeof (asset as Partial<ReleaseAsset>).name === "string"
			&& typeof (asset as Partial<ReleaseAsset>).browser_download_url === "string"
			&& ((asset as Partial<ReleaseAsset>).digest === null
				|| typeof (asset as Partial<ReleaseAsset>).digest === "string")
		);
};

export const historicalKprintTag = (requested: string, repository: ReleaseRepository): string | undefined =>
	repository.name === KPRINT_REPOSITORY && /^\d+\.\d+\.\d+$/u.test(requested) ? `${requested}-kjanat` : undefined;

export const resolveRelease = async (
	input: string,
	token = "",
	http: JsonClient = jsonClient,
	repository: ReleaseRepository = parseRepository(),
): Promise<Release> => {
	const requested = specifiedVersion(input);
	const releasesUrl = `${GITHUB_API.baseUrl}/repos/${repository.name}/releases`;
	const endpoint = requested === undefined
		? `${releasesUrl}/${DPRINT.latestVersion}`
		: `${releasesUrl}/tags/${encodeURIComponent(requested)}`;
	const headers = githubApiHeaders(token);
	let response = await http.getJson<unknown>(endpoint, headers);
	const historicalTag = requested === undefined ? undefined : historicalKprintTag(requested, repository);
	if (response.statusCode === 404 && historicalTag !== undefined) {
		response = await http.getJson<unknown>(`${releasesUrl}/tags/${encodeURIComponent(historicalTag)}`, headers);
	}
	if (response.statusCode === 404) {
		throw new Error(
			requested === undefined
				? `No latest release found in ${repository.name}`
				: `Release ${requested} was not found in ${repository.name}`,
		);
	}
	if (response.statusCode !== 200 || !isRelease(response.result)) {
		throw new Error(
			`Failed to resolve release ${
				requested ?? DPRINT.latestVersion
			} in ${repository.name} (HTTP ${response.statusCode})`,
		);
	}
	return response.result;
};
