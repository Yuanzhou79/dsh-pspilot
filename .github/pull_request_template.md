## Summary

<!-- What changed and why, in two or three sentences. -->

## Type of change

- [ ] Bug fix
- [ ] New capability
- [ ] UI / readability
- [ ] Documentation
- [ ] Packaging / CI
- [ ] Refactor with no behavior change

## User-visible effect

<!-- What does a user see differently? Include the tab and, if helpful, a before/after description. -->

## Verification performed

```text
npm run check
npm run verify
npm test
```

- [ ] Checked the panel in a real DSH profile
- [ ] Checked light and dark theme
- [ ] Checked both English and Chinese text
- [ ] Exercised the affected agent tool

<!-- If something could not be verified (no browser, no PTY, no macOS), say so here. -->

## Security review

- [ ] This change does not alter process spawning, route admission, or sandbox handling
- [ ] If it does, the impact is described below

<!-- Describe new file writes, new network access, or new child processes here. -->

## Checklist

- [ ] Engine behavior changes have a test in `test/`
- [ ] New visible text exists in both `locale/en.json` and `locale/zh.json`
- [ ] `docs/DETAIL.md` is still exactly one image line
- [ ] No new runtime dependencies
- [ ] `scripts/verify-manifest.mjs` still passes after manifest, patch or module-id changes
