# Contributing to dsh-pspilot

Thanks for taking a look. This plugin is intentionally small: no runtime dependencies, no build step, no generated client bundle. Please keep it that way unless a change genuinely requires otherwise.

## Development setup

- Windows 10/11 (the PTY path is Windows PowerShell 5.1).
- Node.js 20 or newer.
- DeepSeek Harness `0.2.3-alpha.2` (the declared `engines.dsh` range is `^0.2.3-alpha.2`).

```bash
git clone https://github.com/YuanZhou1-user/dsh-pspilot.git
cd dsh-pspilot
npm run check           # node --check for every runtime module
npm test                # engine tests, 10 cases
npm run test:prototype  # standalone viewer prototype, 23 cases
npm run verify          # manifest / locale / patch / loader-id consistency
npm run pack:check      # npm pack dry run; confirms the published file list
```

There are no `npm install` dependencies. The scripts above run on the checked-in files.

## Trying a change in a real profile

1. Point a test profile at the checkout:
   - CLI: `dsh plugin --profile <test-profile> add link:/absolute/path/to/dsh-pspilot`
   - Desktop: **Plugins → Add plugin** and choose the checkout directory.
2. Toggle the plugin row off and on after a Host-side change.
3. Refresh the page after a `client.js` change.
4. Open the panel from the `>_` sidebar icon.

Use a dedicated test profile when you can. Do not test destructive scripts (`exit`, long-running loops, writes outside a temp directory) in a profile you care about.

## Repo layout

| Path | Notes |
| --- | --- |
| `index.js`, `engine/` | Host half. Everything registered inside `apply` must be released through `ctx.effect`. |
| `client.js` | Browser half. One module, React from the host module table, theme tokens only, escaped text only. |
| `locale/` | `meta.title` / `meta.description` / `meta.detail`; keep the English and Chinese key sets identical. |
| `docs/DETAIL.md` | Must stay exactly one Markdown image line pointing at `preview.svg`. Full docs belong in `README*.md` or `docs/USAGE.md`. |
| `test/` | Engine unit tests (`node:test`). Add a case for every store or runner behavior change. |
| `prototype/` | Historical standalone viewer and case studies. Not published to npm. |
| `docs/evidence/` | Historical acceptance evidence. Do not rewrite old evidence; add a new dated folder instead. |

## Change conventions

- **No new runtime dependencies.** If you need a library, explain why in the PR.
- **Bounded memory.** Every new store or stream needs a cap, a dropped-count, and a test.
- **Traceability.** If you add a UI element that shows time, sequence or counts, make the source of that number explicit in code and in `docs/USAGE.md`.
- **Locale parity.** Add every visible string to both `locale/en.json` and `locale/zh.json` (the client dictionaries in `client.js` follow the same rule). A missing key is a bug.
- **Theme tokens only.** Use `--dsw-alias-*` variables; do not introduce literal colors in panel styles.
- **Escape output.** Terminal content is untrusted: render it as React text children, never `dangerouslySetInnerHTML`.
- **Update the guard.** If you rename the package, change the patch row or the client module id, keep `scripts/verify-manifest.mjs` green.

## Pull requests

1. Keep the change focused; separate refactors from behavior changes.
2. Run `npm run check && npm test && npm run verify` (and `test:prototype` if you touched the prototype). Paste the result in the PR.
3. Describe the user-visible effect and the verification you actually performed. If you could not check something visually, say so.
4. Security-sensitive changes (process spawning, route admission, sandbox handling) need an explicit note in the PR body.
5. By contributing you agree your contribution is licensed under the repository's MIT license.

## Reporting bugs

Use the bug report template and include: DSH version, Windows build, PowerShell versions (`$PSVersionTable`), install method, and the shortest script that reproduces the problem. Redact paths and secrets.
