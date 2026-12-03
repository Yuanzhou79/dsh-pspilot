# Prototype and research record

This folder is the standalone viewer the plugin engine came from, kept for two reasons: it is the reference implementation of the run/encoding/bounded-buffer behavior, and it is the acceptance harness used before the plugin existed.

It is **not** part of the published npm package. Nothing here is required at runtime.

## Contents

| Path | What it is |
| --- | --- |
| `src/` | Zero-dependency Node viewer: task store, encoding probe, bounded streams, SSE server, CLI and a browser viewer. |
| `test/` | Prototype tests (`node:test`), 23 cases. |
| `test-support/` | Shared fixtures for the prototype tests. |
| `scripts/` | Demo PowerShell scripts, the acceptance runner and the headless-browser screenshot helper. |
| `probe/` | Architecture experiments: streaming, encoding variants, PowerShell 5.1 vs 7 comparisons. |
| `cases/` | The two case reports, including the 12-item PS 5.1 / 7 comparison. |
| `HISTORY.md` | The original combined workspace notes (Chinese). Paths refer to the pre-0.3 layout; kept as a historical record. |

## Run it

```bash
cd prototype
npm test                # 23 prototype cases
node src/cli.mjs run scripts/demo-realtime.ps1 --open
node scripts/run-acceptance.mjs   # regenerates a new evidence folder
```

The acceptance runner writes into `../docs/evidence/` by default; existing evidence is historical and should not be rewritten.

## Relation to the plugin

The plugin's `engine/runs.js`, `engine/encoding.js` and the SSE event shapes mirror this prototype, hardened for the Host (authentication, routing, lifecycle cleanup, bounds). When changing engine behavior, run both suites:

```bash
npm test                # plugin engine
npm run test:prototype  # prototype
```
