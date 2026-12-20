# kprint check action

This action installs kprint, caches the plugin store, then runs `kprint check`. Binary caching is optional.
Formatting failures are emitted as GitHub file annotations while retaining kprint's diff in the job log.
Set `annotations` to `false` to retain only the job-log output.

## Usage

1. Check out your repo.
2. Run the `kjanat/kprint-check` action.

```yml
jobs:
  style:
    runs-on: ubuntu-latest
    permissions: { contents: read }
    steps:
      - uses: actions/checkout@v7
      - uses: kjanat/kprint-check@v4
```

The plugin cache is enabled by default. Its key includes the release repository, kprint version, runner target (including Linux libc), and the
contents of every root and inherited config. The action warms the plugins after a cache miss so the following
kprint invocation does not compile them.

Binary caching is disabled by default. Set `cache-binary: true` to opt in. It controls both tool-cache and Actions
binary-cache reads and writes independently of plugin caching.

To disable only plugin caching:

```yml
- uses: kjanat/kprint-check@v4
  with: { cache: false }
```

To cache the binary while disabling plugin caching:

```yml
- uses: kjanat/kprint-check@v4
  with: { cache: false, cache-binary: true }
```

GitHub Enterprise Server does not provide the cache service this action uses.
On GHES the action installs kprint without caching.

kprint 0.61.0 and newer use `KPRINT_CACHE_DIR`. Older releases use `DPRINT_CACHE_DIR`.

### Install only

Set `install-only` to `true` to install kprint and populate its caches without checking formatting. The installed binary is
added to `PATH` for later steps.

```yml
- uses: kjanat/kprint-check@v4
  with: { install-only: true }
- run: kprint fmt
```

File annotations are only emitted for the check the action runs itself; a `kprint check` in a later step prints its
regular output without annotations.

### PR formatting review

Set `review: true` to publish one PR review containing inline, applicable formatting suggestions across files and
line ranges. Check out the PR head so the reviewed text and suggestion coordinates match:

```yml
jobs:
  style:
    runs-on: ubuntu-latest
    permissions: { contents: read, pull-requests: write }
    steps:
      - uses: actions/checkout@v7
        with: { ref: "${{ github.event.pull_request.head.sha }}" }
      - uses: kjanat/kprint-check@v4
        with: { review: true }
```

The action probes the installed binary's `check --help`. When JSON unified diffs are supported, it collects
`kprint check --diff-format unified --json` output from every config root and submits all suggestions together.
Older binaries retain the regular check and annotations; the review is skipped. `--list-different` cannot be used
with a supported review because it suppresses replacement text.

Suggestions are limited to commentable PR ranges and files unchanged from the checked-out PR head. Insertions
retain adjacent context; deletions and multi-line replacements preserve exact replacement lines. Conflicting
config results, line-ending-only changes, and changes involving a missing final newline are not offered as
inline suggestions. Run `kprint fmt` for the complete result.

Before posting, the action checks every existing PR review thread, including threads from earlier commits. An
unresolved, current kprint suggestion suppresses a duplicate only when the file, current line range, and replacement
text match. Covered ranges also skip repeated workflow annotations. New or changed suggestions are grouped into
one review; when every suggestion is covered, no new review is posted. Resolved, outdated, deleted, and unrelated
review comments do not suppress suggestions.

Publication or thread lookup failures retain the original formatting result and workflow annotations. No review is
posted for clean checks, non-PR events, or `install-only: true`.

### Version

The action installs the latest stable release from `kjanat/kprint` by default. To pin a release:

```yml
- uses: kjanat/kprint-check@v4
  with: { kprint-version: "0.70.0" }
```

Existing `dprint-version` pins still work. Use `kprint-version` in new workflows.

To pin an older release, use its tag, for example `kprint-version: "0.58.0-kjanat"`.

Downloads are verified against the release's SHA-256 digest or `SHASUMS256.txt`.

### Config path

By default, kprint discovers the configuration in your checkout.

`config-path` also accepts a local path, glob, or remote HTTP(S)
URL:

```yml
- uses: kjanat/kprint-check@v4
  with: { config-path: https://raw.githubusercontent.com/example/configs/HEAD/dprint.json }
```

To check multiple explicit configurations, separate paths, globs, or URLs with line breaks, tabs, or `|`. Each
resolved configuration is checked separately:

```yml
- uses: kjanat/kprint-check@v4
  with:
    config-path: |
      https://raw.githubusercontent.com/example1/configs/HEAD/dprint.json
      https://raw.githubusercontent.com/example2/configs/HEAD/dprint.json
```

The action passes remote config URLs directly to kprint, so relative references resolve from the remote config's
location. kprint applies its normal restrictions on remote configs.

### Args

Pass extra `kprint check` flags in `args`:

```yml
- uses: kjanat/kprint-check@v4
  with: { args: "--excludes generated/**" }
```

## Inputs

| Input            | Default         | Description                                           |
| ---------------- | --------------- | ----------------------------------------------------- |
| `kprint-version` | latest          | kprint release tag to install                         |
| `repository`     | `kjanat/kprint` | GitHub repository containing kprint releases          |
| `token`          | `github.token`  | Used for release metadata and optional PR reviews     |
| `cache`          | `true`          | Cache the plugin store (`KPRINT_CACHE_DIR`)           |
| `cache-binary`   | `false`         | Cache the binary via tool-cache and Actions cache     |
| `install-only`   | `false`         | Install without running `kprint check`                |
| `config-path`    | auto-discovered | Config path(s), glob(s), or HTTP(S) URL(s)            |
| `annotations`    | `true`          | Emit annotations for formatting failures              |
| `review`         | `false`         | Post one PR review with inline formatting suggestions |
| `args`           |                 | Additional arguments passed to `kprint check`         |

## Outputs

| Output             | Description                                          |
| ------------------ | ---------------------------------------------------- |
| `version`          | Installed kprint version                             |
| `location`         | Absolute path to the installed binary                |
| `cache-hit`        | Whether the binary was restored from cache           |
| `plugin-cache-hit` | Whether the exact compiled-plugin cache was restored |
| `plugin-cache-key` | Cache key for the compiled plugins                   |

## Troubleshooting

### Windows line endings

When running on Windows, you may get a lot of messages like:

```plaintext
from D:\a\check\check\README.md:
 | Text differed by line endings.
--
```

This is because unfortunately git is configured in GH actions to check out line
endings as CRLF (`\r\n`).

You can fix this by only running the action on Linux as shown above (recommended),
or to do the following before checking out the repo:

```yml
- name: Ensure LF line endings for Windows
  run: |
    git config --global core.autocrlf false
    git config --global core.eol lf

# or use our re-useable action to do this for you:
- uses: kjanat/kprint-check/actions/git-lf@v4

- uses: actions/checkout@v7
```
