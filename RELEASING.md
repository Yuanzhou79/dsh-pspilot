# Releasing dsh-pspilot

This is the maintainer runbook for a public release. It assumes the repository root is the package root and that `main` is the release branch.

## 1. Pre-flight

```bash
npm run check
npm run verify
npm test
npm run test:prototype   # only needed if prototype/ or engine/ changed
npm run pack:check       # inspect the exact published file list
```

Confirm manually:

- [ ] `package.json` version is the version you intend to publish, and `engines.dsh` still matches the DSH build you verified on.
- [ ] `CHANGELOG.md` has an entry for this version, with the date.
- [ ] `docs/DETAIL.md` is still exactly one image line, and `docs/preview.svg` renders in light and dark themes.
- [ ] The panel was opened in a real DSH profile: Runs, Agent activity and PTY tabs.
- [ ] English and Chinese strings both render without overflow.
- [ ] No personal paths, tokens or session ids are in the diff (`git diff --cached`).
- [ ] If a screenshot of the real panel is available, add it under `docs/` and reference it from the READMEs instead of only the illustration.

## 2. Version rules

- SemVer: a visible behavior or UI change bumps the minor version while the plugin is pre-1.0; a compatibility fix bumps patch.
- `engines.dsh` is a compatibility statement. Raise its lower bound only after verifying against the new Host; lower it only after verifying the old one.
- DSH is in developer preview: when the Host moves to `0.3.x`, expect a compatibility release and update the matrix in `README.md` and `README.zh.md`.

## 3. Tag and release

```bash
git add -A
git commit -m "release: v0.3.0"
git tag v0.3.0
git push origin main --follow-tags
```

The `Release` workflow (`.github/workflows/release.yml`) runs the checks, packs the tarball, and attaches `dsh-pspilot-0.3.0.tgz` to a GitHub Release with generated notes.

## 4. Publish to npm (optional)

The release workflow leaves npm publishing commented out so a missing secret cannot fail a release. To publish:

```bash
npm login                      # once per machine
npm whoami                     # confirm the account
npm publish --access public    # from the repository root
```

For provenance through CI, add an `NPM_TOKEN` repository secret (granular publish token), grant `id-token: write`, and uncomment the publish step in `release.yml`; then `npm publish --provenance --access public` runs on the tag.

Verify the published artifact before announcing:

```bash
npm view dsh-pspilot version dist.tarball
npm pack dsh-pspilot@0.3.0 --dry-run
```

Then install into a clean profile and open the panel once:

```bash
dsh plugin --profile clean-test add dsh-pspilot@0.3.0
```

## 5. Optional listings

Community discovery is opt-in and separate from publishing:

- **GitHub topic**: add `dsh-plugin` and `deepseek-harness` topics to the repository so aggregators find it.
- **Community catalogs**: submit a PR to `awesome-dsh-plugins` (and its siblings) with the repository URL, one-line capability, install command, license, and the real risks. Entries are reviewed for a reproducible install and a public license.
- **Market indexes**: a DSH plugin market reads an index JSON whose entries carry the package name, versions, `engines.dsh`, `install` target and `registry`; listing is the index owner's decision, not an npm side effect.

## 6. Rollback

- **GitHub Release**: delete the release and tag, then re-tag the fix.
- **npm**: unpublish is only allowed within 72 hours and breaks anyone who already pinned the version; prefer `npm deprecate dsh-pspilot@0.3.0 "reason"` and publish a patch.
- **Security issue**: follow `SECURITY.md`; publish a patch release and a GitHub Security Advisory linking the fix.

## 7. Post-release checks

- `npm view dsh-pspilot` shows the expected version, license and repository.
- The GitHub Release has the tarball and notes.
- A fresh install with `dsh plugin add dsh-pspilot` reaches `active` and the `>_` icon appears after a page refresh.
- The plugin detail page shows the localized description and the preview image.
