import type { OutgoingHttpHeaders } from "node:http";

import { KPRINT } from "#lib/contracts";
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

export const specifiedVersion = (
	input: string,
	repository: ReleaseRepository = parseRepository(),
): string | undefined => {
	const requested = input.trim();
	if (requested === "" || requested.toLowerCase() === KPRINT.latestVersion) return undefined;
	const firstDigit = requested.charAt(1);
	return repository.name === KPRINT_REPOSITORY && requested.startsWith("v") && firstDigit >= "0" && firstDigit <= "9"
		? requested.slice(1)
		: requested;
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

export const resolveRelease = async (
	input: string,
	token = "",
	http: JsonClient = jsonClient,
	repository: ReleaseRepository = parseRepository(),
): Promise<Release> => {
	const requested = specifiedVersion(input, repository);
	const releasesUrl = `${GITHUB_API.baseUrl}/repos/${repository.name}/releases`;
	const endpoint = requested === undefined
		? `${releasesUrl}/${KPRINT.latestVersion}`
		: `${releasesUrl}/tags/${encodeURIComponent(requested)}`;
	const headers = githubApiHeaders(token);
	let response = await http.getJson<unknown>(endpoint, headers);
	const exact = input.trim();
	if (response.statusCode === 404 && requested !== undefined && requested !== exact) {
		response = await http.getJson<unknown>(`${releasesUrl}/tags/${encodeURIComponent(exact)}`, headers);
	}
	if (
		response.statusCode === 404 && requested !== undefined && repository.name === KPRINT_REPOSITORY
		&& /^\d+\.\d+\.\d+$/u.test(requested)
	) {
		response = await http.getJson<unknown>(`${endpoint}-kjanat`, headers);
	}
	if (response.statusCode === 404) {
		throw new Error(
			requested === undefined ? "The latest kprint release was not found" : `kprint release ${requested} was not found`,
		);
	}
	if (response.statusCode !== 200 || !isRelease(response.result)) {
		throw new Error(
			`Failed to resolve kprint release ${requested ?? KPRINT.latestVersion} (HTTP ${response.statusCode})`,
		);
	}
	return response.result;
};
