# Changelog

## 1.1.0 — 2026-12-25

- Added `excelcli_service` with three explicit actions: `status` (read-only on-demand PID/CPU/controller health snapshot), `recover` (reclaim orphaned, unresponsive, or high-CPU ExcelMcp service/worker and start a fresh controller via read-only discovery), and `stop` (normal `excelcli service stop`, with force fallback only for ExcelMcp processes). It never closes `EXCEL.EXE` and never replays an earlier command.
- Added bounded `autoRecover` (default `true`): after an `excelcli` timeout or cancellation the plugin attempts one service recovery and appends a clear “outcome unknown / operation not replayed / re-read before retrying writes” notice to the original result. No timers or background polling were added.
- Added a Cordis `ctx.effect` disposal hook so normal DSH exit, plugin unload, or reload stops the ExcelMcp daemon/worker instead of leaving orphan processes. Stopping does not save, discard, or close user Excel workbooks.
- Appends recovery/stop outcomes (PIDs, verdicts, discovery warnings) to `%LOCALAPPDATA%\dsh-excelcli\lifecycle-log.jsonl` and updated `excelcli-live` instructions, README, and compatibility notes.
- Reworked common timeout tests plus new manager tests (35 total with live Excel): health classification, forced recovery, graceful/forced stop, cancellation recovery, and no automatic replay.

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
