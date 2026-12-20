import assert from "node:assert/strict";
import type { OutgoingHttpHeaders } from "node:http";
import { describe, test } from "node:test";

import { KPRINT } from "#lib/contracts";
import { GITHUB_API, githubApiHeaders } from "#lib/github";
import { parseRepository } from "#lib/repository";
import { resolveRelease, specifiedVersion } from "#lib/version";
import { releaseAsset, TEST_KPRINT_ASSET, TEST_KPRINT_VERSION } from "#test/helpers";

const release = {
	tag_name: TEST_KPRINT_VERSION,
	assets: [releaseAsset(TEST_KPRINT_ASSET)],
};

const successfulClient = () => {
	const requests: Array<{ url: string; headers?: OutgoingHttpHeaders }> = [];
	const getJson = async <T>(url: string, headers?: OutgoingHttpHeaders): Promise<{
		statusCode: number;
		result: T | null;
	}> => {
		requests.push({ url, headers });
		return { statusCode: 200, result: release as T };
	};
	return { client: { getJson }, requests };
};

const normalizationCases = [
	{ label: "explicit version", input: ` ${TEST_KPRINT_VERSION} `, expected: TEST_KPRINT_VERSION },
	{ label: "leading v", input: " v0.70.0 ", expected: "0.70.0" },
	{ label: "leading v on historical tag", input: "v0.58.0-kjanat", expected: "0.58.0-kjanat" },
	{ label: "leading v on a named tag", input: "version/preview", expected: "ersion/preview" },
	{ label: "latest", input: KPRINT.latestVersion, expected: undefined },
	{ label: "case-insensitive latest", input: " LATEST ", expected: undefined },
	{ label: "empty input", input: "", expected: undefined },
];

for (const { label, input, expected } of normalizationCases) {
	test(`normalizes ${label}`, () => {
		assert.strictEqual(specifiedVersion(input), expected);
	});
}

describe("resolveRelease", () => {
	test("reports a missing requested release explicitly", async () => {
		const http = {
			getJson: async () => ({ statusCode: 404, result: null }),
		};
		await assert.rejects(resolveRelease("99.0.0", "", http), {
			message: "kprint release 99.0.0 was not found",
		});
	});

	test("authenticates release metadata requests", async () => {
		const { client, requests } = successfulClient();

		assert.deepStrictEqual(await resolveRelease(TEST_KPRINT_VERSION, "test-token", client), release);
		assert.deepStrictEqual(requests, [{
			url: `${GITHUB_API.baseUrl}/repos/kjanat/kprint/releases/tags/${TEST_KPRINT_VERSION}`,
			headers: githubApiHeaders("test-token"),
		}]);
	});

	test("requests the latest release without an authorization header", async () => {
		const { client, requests } = successfulClient();

		assert.deepStrictEqual(await resolveRelease(KPRINT.latestVersion, "", client), release);
		assert.deepStrictEqual(requests, [{
			url: `${GITHUB_API.baseUrl}/repos/kjanat/kprint/releases/${KPRINT.latestVersion}`,
			headers: githubApiHeaders(),
		}]);
	});

	test("rejects malformed release metadata", async () => {
		const http = {
			getJson: async <T>() => ({ statusCode: 200, result: { tag_name: TEST_KPRINT_VERSION, assets: [{}] } as T }),
		};
		await assert.rejects(resolveRelease(KPRINT.latestVersion, "", http), {
			message: "Failed to resolve kprint release latest (HTTP 200)",
		});
	});

	for (const input of ["latest", "v0.70.0", "v0.56.1-fork.1", "fork/preview+1"]) {
		test(`resolves ${input} from the selected repository`, async () => {
			const { client, requests } = successfulClient();
			await resolveRelease(input, "test-token", client, parseRepository("dprint/dprint"));
			const suffix = input === "latest" ? "latest" : `tags/${encodeURIComponent(input)}`;
			assert.deepStrictEqual(requests, [{
				url: `${GITHUB_API.baseUrl}/repos/dprint/dprint/releases/${suffix}`,
				headers: githubApiHeaders("test-token"),
			}]);
		});
	}
});

test("uses the historical kprint tag only after an exact bare tag returns 404", async () => {
	for (
		const { repository, input, status, expected } of [
			{ repository: "kjanat/kprint", input: "0.58.0", status: 404, expected: ["0.58.0", "0.58.0-kjanat"] },
			{ repository: "kjanat/kprint", input: "v0.70.0", status: 200, expected: ["0.70.0"] },
			{ repository: "kjanat/kprint", input: "0.58.0-kjanat", status: 404, expected: ["0.58.0-kjanat"] },
			{ repository: "kjanat/kprint", input: "0.58.0", status: 403, expected: ["0.58.0"] },
			{ repository: "dprint/dprint", input: "0.58.0", status: 404, expected: ["0.58.0"] },
		]
	) {
		const tags: string[] = [];
		const client = {
			getJson: async <T>(url: string) => {
				const tag = decodeURIComponent(url.split("/").at(-1) ?? "");
				tags.push(tag);
				const code = tags.length === 1 ? status : 200;
				return { statusCode: code, result: code === 200 ? { ...release, tag_name: tag } as T : null };
			},
		};
		const result = resolveRelease(input, "", client, parseRepository(repository));
		if (status === 200 || expected.length === 2) assert.equal((await result).tag_name, expected.at(-1));
		else await assert.rejects(result);
		assert.deepStrictEqual(tags, expected);
	}
});

test("tries the unprefixed version before the exact v tag and only retries on 404", async () => {
	for (
		const { statuses, expected } of [
			{ statuses: [200], expected: ["0.58.0"] },
			{ statuses: [404, 200], expected: ["0.58.0", "v0.58.0"] },
			{ statuses: [404, 404, 200], expected: ["0.58.0", "v0.58.0", "0.58.0-kjanat"] },
			{ statuses: [403], expected: ["0.58.0"] },
			{ statuses: [404, 403], expected: ["0.58.0", "v0.58.0"] },
		]
	) {
		const tags: string[] = [];
		const client = {
			getJson: async <T>(url: string) => {
				const statusCode = statuses[tags.length] ?? 500;
				const tag = decodeURIComponent(url.split("/").at(-1) ?? "");
				tags.push(tag);
				return { statusCode, result: statusCode === 200 ? { ...release, tag_name: tag } as T : null };
			},
		};
		const result = resolveRelease("v0.58.0", "", client);
		if (statuses.at(-1) === 200) assert.equal((await result).tag_name, expected.at(-1));
		else await assert.rejects(result);
		assert.deepEqual(tags, expected);
	}
});
