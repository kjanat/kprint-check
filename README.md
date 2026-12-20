# kprint check action

Install kprint and check formatting in GitHub Actions. Formatting failures appear as file annotations.

## Usage

```yml
jobs:
  style:
    runs-on: ubuntu-latest
    permissions: { contents: read }
    steps:
      - uses: actions/checkout@v7
      - uses: kjanat/kprint-check@v3
```

### Install only

Add kprint to `PATH` without checking formatting:

```yml
- uses: kjanat/kprint-check@v3
  with: { install-only: true }
- run: kprint fmt
```

### PR formatting review

Set `review: true` for inline formatting suggestions. Check out the PR head:

```yml
jobs:
  style:
    runs-on: ubuntu-latest
    permissions: { contents: read, pull-requests: write }
    steps:
      - uses: actions/checkout@v7
        with: { ref: "${{ github.event.pull_request.head.sha }}" }
      - uses: kjanat/kprint-check@v3
        with: { review: true }
```

Inline suggestions require a recent kprint release. Run `kprint fmt` for changes GitHub can’t show inline.

### Version

The action installs the latest stable release from `kjanat/kprint` by default. To pin a release:

```yml
- uses: kjanat/kprint-check@v3
  with: { kprint-version: "0.70.0" }
```

Existing `dprint-version` pins still work. Use `kprint-version` in new workflows.

### Config path

The action finds your kprint configuration automatically. Set `config-path` to use a specific file, glob, or URL:

```yml
- uses: kjanat/kprint-check@v3
  with: { config-path: configs/kprint.toml }
```

Separate multiple paths, globs, or URLs with newlines. Use only remote configurations you trust: they can load process plugins.

### Args

Pass extra `kprint check` flags in `args`:

```yml
- uses: kjanat/kprint-check@v3
  with: { args: "--excludes generated/**" }
```

## Inputs

| Input            | Default         | Description                                           |
| ---------------- | --------------- | ----------------------------------------------------- |
| `kprint-version` | latest          | kprint release tag to install                         |
| `repository`     | `kjanat/kprint` | GitHub repository containing kprint releases          |
| `token`          | `github.token`  | Used for release metadata and optional PR reviews     |
| `cache`          | `true`          | Cache kprint plugins                                  |
| `cache-binary`   | `false`         | Cache the kprint binary                               |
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

If Windows reports line-ending differences, run the check on Linux or set Git to check out LF before checkout:

```yml
- uses: kjanat/kprint-check/actions/git-lf@v3
- uses: actions/checkout@v7
- uses: kjanat/kprint-check@v3
```
