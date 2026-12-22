# Changelog

## 1.0.1 — 2026-12-22

- Added a README live demo of a real, already-open Excel workbook: the agent builds a Q4 sales summary from a blank sheet and then changes values only; conditional formatting drives the revenue heatmap, vs-target scale, and PENDING/DONE status colors. Includes animated GIF and H.264 MP4 assets plus deterministic recipe/composition scripts.
- Removed the hard `engines.dsh` version gate so the bundle is no longer rejected by DSH solely on a version-string mismatch. Verified on DSH Desktop `0.3.0-rc.4`: bundle re-enabled, config schema registered, native `excelcli` tool and `excelcli-live` skill restored, real Excel edit/recalculate/save round-trip passed, and the full 17-test suite passed. Added a manifest regression test that keeps `engines.dsh` absent. The adapter code itself was already compatible; no runtime changes were needed.
- Documented the upgrade check, the exact reason rc.4 was initially refused, and the tradeoff of relying on the minimal public tool/skill extension points without a version gate.

## 1.0.0 — 2026-12-21

- Initial Host-only DSH bundle for the pinned ExcelMcp CLI (`@sbroenne/excelcli@2.6.13`).
- One native `excelcli` tool: argv array passthrough, bounded outputs, structured exit codes, timeout handling, caller cancellation, Windows console encoding fallback.
- Optional `cliPath` configuration for advanced users who need to point at a different local `excelcli.exe`.
- One on-demand `excelcli-live` skill: discover/attach workflow, explicit save and safety rules, verification guidance.
- Windows-only bundle declaration, exact DSH `0.3.0-rc.2` compatibility gate, Chinese and English display metadata, original SVG icon, user and maintainer documentation.
- Local unit/adapter/CLI tests, an opt-in real Excel round-trip test, and a sample workbook for real desktop Excel verification.
