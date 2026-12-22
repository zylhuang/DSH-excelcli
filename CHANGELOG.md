# Changelog

## 1.0.0 — 2026-12-21

- Initial Host-only DSH bundle for the pinned ExcelMcp CLI (`@sbroenne/excelcli@2.6.13`).
- One native `excelcli` tool: argv array passthrough, bounded outputs, structured exit codes, timeout handling, caller cancellation, Windows console encoding fallback.
- Optional `cliPath` configuration for advanced users who need to point at a different local `excelcli.exe`.
- One on-demand `excelcli-live` skill: discover/attach workflow, explicit save and safety rules, verification guidance.
- Windows-only bundle declaration, exact DSH `0.3.0-rc.2` compatibility gate, Chinese and English display metadata, original SVG icon, user and maintainer documentation.
- Local unit/adapter/CLI tests, an opt-in real Excel round-trip test, and a sample workbook for real desktop Excel verification.
