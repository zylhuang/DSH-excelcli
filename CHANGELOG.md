# Changelog

## Unreleased

- Verified the GitHub-installed `dsh-excelcli@1.2.0` on DSH Desktop `0.4.0-rc.1`: configuration loaded without reinstalling, all three tools and `excelcli-live` were available, 45/45 tests passed with live Excel, `excelcli_batch` wrote/read/saved a real workbook (`E2=97`, `F2=1164`), `excelcli_service status` was healthy, and the rc.1 Cordis disposal hook gracefully stopped ExcelMcp while leaving Excel open. No code changes or migration were required.
- Verified the GitHub-installed `dsh-excelcli@1.2.0` on DSH Desktop `0.3.0-rc.5`: 45/45 tests passed with live Excel, all three tools and the skill loaded, `excelcli_batch` completed a real write/read/save round trip, `excelcli_service` reported the installed-path service healthy, and the rc.5 Cordis disposal hook stopped ExcelMcp while leaving Excel open. No code changes were required.

## 1.2.0 — 2026-12-25

- Added `excelcli_batch` inside the existing `dsh-excelcli` plugin (no new plugin/package): it validates 1–500 upstream batch entries, writes a plugin-owned temp JSON file, runs one managed `excelcli batch` process, removes the temp file, and returns a compact per-command summary (preserving successful `data`, explicit failures/missing counts, stderr only on failure, 96 KiB bound with data omission notice). Supports top-level `sessionId`, per-entry overrides, `stopOnError` (default true) and whole-batch `timeoutMs`. Timeout recovery never replays a batch; batch is explicitly not transactional.
- Added a timer-free in-process serial queue for `excelcli`, `excelcli_batch`, `excelcli_service recover/stop` so concurrent DSH calls cannot contend for single-threaded Excel COM; `status` stays read-only and on-demand.
- Made agent efficiency instructions prominent in `excelcli-live` (Recommended fast path), tool descriptions, and README: reuse one session, bulk range reads/writes, formulas once, prefer `excelcli_batch` for known independent work with final readback, avoid per-cell loops, avoid dumping whole sheets, avoid concurrent calls, and use `excelcli_service status` only when needed. New independent workbook generation still belongs to the offline office/openpyxl path.
- Tests now cover batch validation/argv/temp cleanup, summary for success/failure/timeout/oversized data, serial queue ordering/failure recovery, plus the existing live Excel and lifecycle tests.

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
