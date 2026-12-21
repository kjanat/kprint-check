# kprint/check v4.0.0

This is the generated JavaScript Action package for [v4.0.0](https://github.com/kjanat/kprint-check/releases/tag/v4.0.0). It was built from source commit [`94bf7f4`](https://github.com/kjanat/kprint-check/commit/94bf7f4d639b0cf4a543d11f208ce4c088c4912d).

## Usage

~~~yaml
- uses: kjanat/kprint-check@v4.0.0
~~~

## Provenance

- Bundle attestation: [view on GitHub](https://github.com/kjanat/kprint-check/attestations/84331347)
- Checksum manifest: [`SHA256SUMS`](https://github.com/kjanat/kprint-check/blob/v4.0.0/SHA256SUMS)
- Immutable release: [v4.0.0](https://github.com/kjanat/kprint-check/releases/tag/v4.0.0)
## Verify

~~~sh
release_dir="$(mktemp -d)"
test "$(gh release view v4.0.0 -R kjanat/kprint-check --json isDraft --jq .isDraft)" = false
test "$(gh api repos/kjanat/kprint-check/commits/v4.0.0 --jq .commit.verification.verified)" = true
mkdir -p "$release_dir/dist"
gh release download v4.0.0 -R kjanat/kprint-check --pattern SHA256SUMS --dir "$release_dir"
gh release download v4.0.0 -R kjanat/kprint-check --pattern main.mjs --dir "$release_dir/dist"
gh release download v4.0.0 -R kjanat/kprint-check --pattern post.mjs --dir "$release_dir/dist"
if command -v sha256sum >/dev/null; then
  (cd "$release_dir" && sha256sum --check SHA256SUMS)
else
  (cd "$release_dir" && shasum -a 256 --check SHA256SUMS)
fi
gh attestation verify "$release_dir/dist/main.mjs" --repo kjanat/kprint-check --source-digest 94bf7f4d639b0cf4a543d11f208ce4c088c4912d
gh attestation verify "$release_dir/dist/post.mjs" --repo kjanat/kprint-check --source-digest 94bf7f4d639b0cf4a543d11f208ce4c088c4912d
~~~