# 验证记录

日期：2026-12-21（Asia/Shanghai）。所有真实验证都在工作区中的一次性副本 `.test-output/live-attach.xlsx` 上进行（该副本不进入发布 tarball）；包内 `examples/live-demo.xlsx` 保持为干净示例（E2 = 88）。

> 2026-12-22：源码目录已从桌面迁移到 `C:\Users\webber\webber\我的资料库\DEV\dsh-excelcli`。迁移后重新生成了 pnpm 依赖链接、重新安装到 Desktop profile，并重跑单元测试与 `excelcli` 工具冒烟测试，全部通过。

## DSH 0.3.0-rc.4 升级验证（2026-12-22）

- **升级前状态**：`cordis_inspect Runtime.getVersion` 返回 `0.3.0-rc.4`；`plugin_manager list_bundles` 显示 `dsh-excelcli@1.0.0` 为 `enabled: true, installed: true`，但带 `error.code = incompatible-version`：`runtimeVersion = 0.3.0-rc.4`，`requirements["engines.dsh"] = 0.3.0-rc.2`。此时 `Config.listConfigs(name=dsh-excelcli)` 为空，工具与技能目录里没有该插件。
- **迁移说明与接口核对**：读取安装包 `docs/upgrade-guide/README.md`，索引中没有 `v0.3.0-rc.3` / `v0.3.0-rc.4` 的额外条目；`v0.3.0-rc.2` 的条目（chat 预设工具范围、`computer-use` 默认技能、CUA 设置）不影响本插件的扩展点。读取 rc.4 的 `dsh-tools/src/contracts.ts`，原始 `ToolDefinition` 的 `name` / `description` / `parameters` / `output` / `execute(args, exec)` 仍存在；`ctx.skills.register` 扩展点仍在。
- **修改**：`package.json` 版本号 `1.0.0 → 1.0.1`，从 `engines` 中完全删除 `dsh` 字段（不再声明硬性 DSH 版本限制），保留 `node >= 24.22.3`。运行时插件代码 `index.js` / `src/` 无需改动。
- **重新启用**：用错 `set_plugin include:excelcli` 时因该插件行尚未组合而返回 `unknown-plugin`；调用 `plugin_manager set_bundle(target=dsh-excelcli, enabled=true)` 触发重新组合后返回 `application: applied`。随后 `Config.listConfigs(name=dsh-excelcli)` 返回 `include:excelcli`、`status: schema`；当前会话的工具定义中重新出现 `excelcli`，技能目录中重新出现 `excelcli-live`。
- **真实工具调用（通过升级后的 DSH `excelcli` 工具）**：`excelcli ["--version"]` 返回 `2.6.13`、exitCode 0；`session list` 成功；对一次性副本 `.test-output/rc4-upgrade-test.xlsx` 依次 `session open` → 读取 `Sales!E2:F2 = [88, 1056]` → 写 `E2=93` → 读回 `[93, 1116]`（公式已重算）→ `session save` 成功 → 带 `--save` 关闭会话；后台服务已 `service stop`，Excel 进程退出。
- **自动化测试**：在 rc.4 运行时上以 `EXCELCLI_RUN_LIVE=1 EXCELCLI_RUN_EXCEL=1` 运行 `test/*.test.mjs`，**17 / 17 通过**（含适配、超时、取消、编码、新增的无 `engines.dsh` 版本闸门回归测试，以及真实 Excel 打开-编辑-重算-保存往返）。
- **已知取舍**：不再有版本闸门，所以未来若 DSH 破坏这些公开扩展点，需要升级插件适配；当前 rc.4 实际运行与工具/技能调用均通过。验证只覆盖 rc.2 与 rc.4 等已测版本，不能保证未测试版本也必然兼容。

## DSH 0.4.0-rc.1 兼容性复验（2026-12-29）

- 升级后 `Runtime.getVersion = 0.4.0-rc.1`；profile 的 `github:zylhuang/DSH-excelcli#v1.2.0` 安装副本（1.2.0，非链接，无 `engines.dsh`）保持原样，升级后无需重装。`Config.listConfigs(name=dsh-excelcli)` 返回 `include:excelcli / status: schema`。
- 升级指南索引仍到 `v0.4.0-alpha.3` / `v0.3.0-rc.4` 等（没有单独 rc.1 迁移条目）；官方 v0.4.0-rc.1 发布说明的主要变更为会话全文搜索、辅助模型配置、多目录工作区、CUA/插件管理/预览优化，以及面向开发者的 Cordis/Agent/Session/Forge/PTC 接口调整。本插件使用的 `ctx.tools.register`、`ctx.skills.register`、`ctx.effect` 与 `ToolDefinition` 接口无需迁移。
- 自动测试（Node 24.22.3，`EXCELCLI_RUN_LIVE=1 EXCELCLI_RUN_EXCEL=1`）**45 / 45 通过**。
- 真实 DSH 工具：`excelcli` 打开一次性副本（`.test-output/rc1-040-e2e.xlsx`，session `3acd278a844b4ea291b3bfb31aaedb30`）；`excelcli_batch` 一次执行 `set-values E2=97`、`get-values E2:F2`、`session.save` → `3/3` 成功、读回 `[[97,1164]]`、`saved=true`；关闭保存 exitCode 0。`excelcli_service status` 在卸载测试前返回 `healthy`（service 20208 / worker 19520，Excel 15456，responsive true）。
- 在 rc.1 宿主禁用 `dsh-excelcli` bundle 触发 Cordis disposer：`lifecycle-log.jsonl` 最后记录 `action=stop reason=dsh-dispose ok=true graceful.success=true forced=0 before=healthy after=stopped`；`excelcli.exe` 2→0，Excel PID 15456 仍 `Responding=True`。重新启用 `applied`，系统工具定义刷新出现 `excelcli`、`excelcli_batch`、`excelcli_service` 及技能 `excelcli-live`。
- 结论：v1.2.0 在 DSH `0.4.0-rc.1` 上兼容，无需升级插件或改代码；当前服务因卸载验证处于 stopped，下一次调用自动启动。

## DSH 0.3.0-rc.5 兼容性复验（2026-12-25）

- 升级后 `cordis_inspect Runtime.getVersion` 返回 `0.3.0-rc.5`；profile 仍为 `github:zylhuang/DSH-excelcli#v1.2.0` 的安装副本（1.2.0，非链接，未声明 `engines.dsh`），`Config.listConfigs(name=dsh-excelcli)` 返回 `include:excelcli / status: schema`。
- rc.5 安装包的升级指南索引没有 rc.3/rc.4/rc.5 新条目（最新仍为 rc.2，不涉及本插件表面）；以实际调用验证为准。
- 在 Node 24.22.3 上以 `EXCELCLI_RUN_LIVE=1 EXCELCLI_RUN_EXCEL=1` 运行完整 `test/*.test.mjs`：**45 / 45 通过**。
- 真实 DSH 工具：`excelcli session open` 打开一次性副本 `.test-output/rc5-e2e.xlsx`（session `1a9af03aedeb433d8da9aff324ce1288`），`excelcli_batch` 3/3 成功（set-values `E2=96`，读回 `E2:F2=[[96,1152]]`，session.save `saved=true`），读回摘要无 stderr 噪声，随后 `session close --save` exitCode 0。
- 服务与卸载钩子：清理测试路径差异后，安装副本启动 `session discover` → `excelcli_service status` 报告 `healthy`（service 7892 / worker 10700，controller alive，Excel 8432，responsive true）；在 rc.5 宿主中 `plugin_manager set_bundle(enabled=false)` 触发 Cordis disposer，`lifecycle-log.jsonl` 显示 `dsh-dispose ok=true graceful.success=true forced=0 after=stopped`，`excelcli.exe` 数量 0、Excel PID 8432 `Responding=True`；重新启用 `applied` 后三个工具定义与技能重新出现（系统工具 schema 刷新可见）。
- 结论：v1.2.0 在 DSH `0.3.0-rc.5` 上完全可用，无需升级插件或修改代码；当前服务因卸载钩子验证而已停止，下一次 excelcli 调用自动启动。

## 批量工具与 Agent 效率优化验证（1.2.0，2026-12-25）

- **仍是同一个 `dsh-excelcli` 插件**：仅升级现有仓库/包到 `1.2.0`，没有新增独立插件或包。插件现在在同一进程内注册三个工具：`excelcli`、`excelcli_batch`、`excelcli_service`，并更新同一个 `excelcli-live` 技能。
- **`excelcli_batch`**：输入校验 1–500 条上游 batch 对象（只接受 `command` / `args` / `sessionId` 字段），自动生成临时 JSON、调用一次 `excelcli batch --input <file>`，无论成功/异常都清理临时目录；成功时只保留每条结果的关键字段，省略上游 stderr 进度输出。支持顶层 `sessionId`、`stopOnError`（默认 true）与整批 `timeoutMs`。响应固定上限 96 KiB，大数据时保留条目索引/状态并报告 `dataOmittedBytes` 与重读提示。
- **结果安全语义**：失败/超时摘要显示 `succeeded/failed/missing` 和 stderr，明确提示 batch 非事务且可能已部分生效；超时沿用 1.1.0 的自动回收并声明不重放 batch。仅确定且独立的工作放同一批；依赖中间读取结果的探索步骤继续用单条 `excelcli`。
- **真实 Excel 批量验证（插件 DEV 模块）**：复制 `examples/live-demo.xlsx` 到 `.test-output/batch-live.xlsx`，打开后在一个 `runBatch` 调用中执行 3 条命令：`range.set-values E2=93`、`range.get-values E2:F2`、`session.save`；返回 `Batch succeeded: 3/3 commands in one excelcli call.`，结果顺序与 index 一致，读回 `values=[[93,1116]]`（公式已重算），`saved=true`，临时目录随后已删除，测试工作簿保存关闭成功。单批内三条命令耗时约为 296ms / 97ms / 462ms（只在第一次命令有 CLI 启动固定成本）。
- **串行队列**：新增 `src/tool-queue.js`，无 `setInterval`/定时器；`excelcli`、`excelcli_batch` 与 `excelcli_service` 的 `recover/stop` 在同一 Host 进程中串行执行，`status` 只读不排队。单测验证并发最多为 1、按调用顺序执行、第一项失败不会阻塞后续项。队列在其它工具开始前检查 AbortSignal，避免已取消的排队任务触发无意义的 worker 回收。
- **给 Agent 的说明**：`skills/excelcli-live/SKILL.md` 开头新增 “Recommended fast path (read this first)”，明确要求 session 只建一次并复用、一次读写一个区域/2D 数组、公式/格式批量设置、已知独立操作优先 `excelcli_batch`（带最终小范围读回）、不要并发调用、状态只在异常时查询、离线新文件继续走 office/openpyxl。README、工具 description、兼容性文档同步更新。
- **自动化测试**：完整套件（含真实 Excel 往返、实时 `excelcli --version/JSON`、35 个 v1.1.0 生命周期测试以及新增 batch/queue 测试）**45 / 45 通过**。
- **真实 DSH 安装后的 v1.2.0 验证**：从 `github:zylhuang/DSH-excelcli#v1.2.0`（commit `610692e`）安装并激活；升级前移除旧 1.1.0 时其 disposer 自动触发 `reason=dsh-dispose`、`ok=true` 停止旧 ExcelMcp。安装后工具目录出现 `excelcli_batch`，安装副本的 `excelcli-live/SKILL.md` 确认包含 “Recommended fast path (read this first)”。
  - 对新建的 `.test-output/v120-e2e.xlsx` 副本，在一次真实 `excelcli_batch` 调用中传 `sessionId` + 3 条命令：`range.set-values E2=93 (allow)`、`range.get-values E2:F2`、`session.save`。返回 `Batch succeeded: 3/3 commands in one excelcli call.`，摘要行 `ok:true,total:3,succeeded:3,failed:0,missing:0`；读回 `data.values=[[93,1116]]`、`saved=true`；每条命令 durationMs 约 275/104/466，整批只付出一次工具/CLI 启动，输出无上游 progress noise。
  - 随后同一 session 的真实失败 batch（`range.get-values` 后接无效 `no.such-command`）返回 `Batch finished with issues: 1/2 succeeded, 1 failed, 0 missing. ... not transactional`，保留第 0 条数据与第 1 条 `InvalidInput` 详情并附带 stderr；测试 session 随后保存关闭。
  - 在同一个回复中并发发起两个真实 `excelcli -q session list` 调用，均成功返回；队列代码按模块测试保证同一进程串行，两个调用期间 service 保持运行。

## 主动服务管理与 DSH 退出清理验证（1.1.0，2026-12-25）

- **故障复盘**：2026-12-25 09:47 左右首次出现 `excelcli` 命令 30 秒超时，而 Excel 保持 `Responding=True`；根因是 ExcelMcp 的旧 service/worker 残留，worker 高 CPU 空转。运营商记录显示 09:49 重启服务后 worker 恢复低 CPU，但 14:04 再次复现：旧 worker PID `14372` 累计 CPU 约 13,245 秒（3 秒内增加 2.72 秒），其父 controller PID `7336` 已退出，新 daemon PID `9064` 无法接管它；同一时间 Excel PID `8432` 正常响应且两个工作簿 `saved=true`。这是 ExcelMcp 2.6.13 的后台进程生命周期缺陷，不是工作簿或 Excel 卡死；npm 当前 `latest` 仍是 2.6.13。
- **现场恢复（修复验证前）**：只结束 PID 14372/9064 后，下一次 `session discover` 1.385 秒返回，新的 service/worker PID 14588/15048 CPU 每秒约 0.02 秒；重新附着 `医技楼ONU台账.xlsx` 后 `session list` 显示 `excelState=ready, activeOperations=0`，discover 给出“上次结果未确认、只重新连接、不重放编辑”的警告。Excel PID 8432 全程未重启。
- **新增实现**：`excelcli_service` 三个按需动作（`status` / `recover` / `stop`）；`src/service-manager.js` 仅在显式调用或超时/取消后做进程快照，使用 `Win32_Process` + 750ms CPU 采样，通过命令行区分本插件 `excelcli.exe` 的 service/worker 与其他进程；只向 ExcelMcp 的 PID 发送终止信号，不结束 `EXCEL.EXE`。没有 `setInterval`、定时任务或后台监控循环。
- **自动恢复**：`excelcli` 超时/取消后最多一次恢复（`autoRecover` 默认 true）。它只回收 ExcelMcp 的 service/worker 并执行只读 `session discover`，**绝不重放原命令**；原始结果仍为 `timedOut=true`/`exitCode=124` 或 `AbortError`，并在 stderr 追加回收的 PID、新状态以及“结果未知，重试写操作前先读回”的警告。恢复/停止记录追加到 `%LOCALAPPDATA%\dsh-excelcli\lifecycle-log.jsonl`。
- **真实进程验证**：
  - 新 `inspectService` 对运行中的 service/worker 返回 `healthy`（PID 14588/15048，CPU 采样低，controller alive，关联 Excel PID 8432）。
  - 新 `stopService` 对实际 ExcelMcp 执行官方 `excelcli service stop`：`graceful.success=true, forced=[]`，之后 `excelcli.exe` 进程数 0；`EXCEL.EXE` PID 8432 仍存在且 `Responding=True`。下一次 `session discover` 正常重新拉起 service。
  - 新 `recoverService(force=true)` 对运行中的健康实例做验证：先结束 worker PID 15256 再结束 service PID 2300，只读 discover 返回 2 个工作簿及预期的“上次结果未确认”警告；新实例为 service PID 17640、worker PID 16024，`after.verdict=healthy`，Excel PID 8432 仍在运行。此过程未重放任何业务编辑。
  - 通过真实 `index.js` 的 `apply(ctx)` 注册的 Cordis disposer：单测 fake ctx 中调用 disposer 前有 2 个 `excelcli.exe` 进程，调用后为 0，Excel 仍有 1 个进程。
- **从 GitHub Release 实际安装并走真实 DSH 工具路径**：将 Desktop profile 旧安装替换为 `github:zylhuang/DSH-excelcli#v1.1.0`（提交 `ba1679402758e3ac2e1e607e5bff578a74fdb8af`，GitHub Release 资产 `dsh-excelcli-1.1.0.tgz`），`plugin_manager` 返回 `applied, version=1.1.0`；运行中工具目录出现 `excelcli_service`（action enum status/recover/stop），技能 `excelcli-live` 恢复。
  - `excelcli_service status` 在服务关闭时返回 `stopped`；`excelcli -q session discover` 启动后返回 `healthy`（service PID 11868 / worker PID 12536，controller alive，Excel PID 8432）。
  - 通过真实 DSH 工具调用 `excelcli_service recover force=true`：只结束 worker PID 12536 与 service PID 11868，只读 discover 拉起新 service PID 2924 / worker PID 17704，返回 healthy；Excel 未关闭。
  - 通过真实 DSH 工具对一次性副本 `.test-output/v110-e2e.xlsx` 执行：读取 `Sales!E2:F2=[88,1056]` → 写 `E2=95` → 读回 `[95,1140]` → 保存关闭；随后真实调用 `excelcli_service stop` 返回 `ok=true, graceful.success=true, forced=[], verdict=stopped`，`Get-Process excelcli` 数量为 0，而 `EXCEL.EXE` PID 8432 仍为 `Responding=True`。
  - 通过真实 DSH `excelcli` 工具把只读 `session discover` 的 timeoutMs 设为 1000：返回原 `timedOut=true, exitCode=124`，stderr 同时显示自动回收 service PID 12632 并拉起新 service PID 15052 / worker PID 13948；紧接着 `status` 为 healthy，Excel 仍响应，原命令没有自动重放。
  - 在真实运行中的 DSH 里禁用 `dsh-excelcli` bundle：Cordis 卸载调用 disposer，`lifecycle-log.jsonl` 最后一条为 `action=stop, reason=dsh-dispose, ok=true, graceful.success=true, forced_count=0, after=stopped`，当时 2 个 ExcelMcp 进程降为 0、Excel PID 8432 仍响应；重新启用返回 `applied`，`excelcli_service status` 再次可用且报告 stopped。未退出当前 DSH 本身（那会中断本会话），但已实际走过同一插件卸载路径。
- **自动化测试**：`node --test test/*.test.mjs` 在实时 Excel 环境下 **35 / 35 通过**。新增 `test/service-manager.test.mjs` 覆盖：只选中本 exe 的 service/worker、孤儿/疑似卡死/无响应判定、健康时 no-op、force 恢复、worker 先于 service、恢复失败不重启、`service stop` 正常路径与超时后的强制兜底、超时后仅恢复不重放、取消后恢复并保留 AbortError、恢复失败仍返回原超时与警告。适配测试验证两个工具和 `ctx.effect` disposer 注册。
- **限制**：`suspected-stuck` 是采样到 worker CPU ≥70% 的信号，不等同于内部堆栈级根因；无法强制拦截 DSH 崩溃/被强杀时的清理，只能依靠正常 Cordis 生命周期释放。上游 ExcelMcp 若发布修复版，可在保持服务管理接口的前提下更新固定依赖。

## 环境

| 项目 | 值 |
|---|---|
| 操作系统 | Windows 10 专业版 10.0.19045，x64 桌面会话 |
| DeepSeek Harness Desktop | `0.3.0-rc.2`（`cordis_inspect Runtime.getVersion`） |
| Excel | Microsoft 365 桌面版 `16.0.17932.21222` |
| ExcelMcp CLI | `2.6.13`，`@sbroenne/excelcli-win32-x64`，由锁定依赖解析为原生 `excelcli.exe` |
| 插件 | `dsh-excelcli@1.0.0`，`dsh-excelcli` bundle，plugin row `include:excelcli` |

## 安装与注册

- 首次安装时 `plugin_manager install_bundle` 传入当时的桌面目录，结果：`stage: "enable"`、`application: "applied"`、`enabled: true`、`version: "1.0.0"`、`warnings: []`。源码迁移后以 DEV 目录重新安装，profile 依赖成功切换为该路径，工具与技能恢复注册。
- 插件管理列表确认：`dsh-excelcli` 为 profile 依赖，`installed: true`、`enabled: true`，包含 row `excelcli`（entry `include:excelcli`）。
- 运行中 `cordis_inspect Config.listConfigs` 查到 `include:excelcli`，状态 `schema`；可选的 `cliPath` 配置 schema 可读。
- 运行中的工具目录新增了唯一原生工具 `excelcli`；会话技能目录新增了 `excelcli-live`，并成功加载了完整技能正文。
- `excelcli --version` 工具调用成功，返回 ExcelMcp `2.6.13`。

## 自动化测试

使用 DSH 自带的 Node.js 24.22.3 运行：

```powershell
$env:EXCELCLI_RUN_LIVE = '1'
& '<DSH_NODE>' --test test/*.test.mjs
```

最近一次（同时设置 `EXCELCLI_RUN_LIVE=1`、`EXCELCLI_RUN_EXCEL=1`）：**16 / 16 通过，0 失败，0 跳过**。覆盖：

- DSH 适配层导出、单个工具与单个技能注册、工具参数校验、输出渲染/截断/错误标记；
- 进程 stdout/stderr/退出码、非零退出、输出上限、1000 ms 超时（返回 124）、调用方取消（AbortError）以及子进程清理；
- 非法参数/超时值拒绝；
- UTF-8、截断在 UTF-8 多字节字符中间、GBK OEM 帮助文本解码；
- 固定版本原生依赖解析、`cliPath` 绝对路径覆盖及相对路径拒绝；
- `EXCELCLI_RUN_LIVE=1` 时真实 `excelcli --version` 与 `-q session list` JSON。
- `EXCELCLI_RUN_EXCEL=1` 时，自动把示例复制到临时目录，使用真实 Excel 执行：`session open` → 读 E2:F2 为 `[88, 1056]` → 写入 E2=92 → 读回 `[92, 1104]` → 保存并关闭 → 重新打开 → 读回 `[92, 1104]`、F2 仍为 `=D2*E2` → 关闭并删除临时副本。该测试不需要事先手工打开工作簿，也不触碰任何业务文件。

## 真实 Excel 端到端

1. 将 `examples/live-demo.xlsx` 复制为 `.test-output/live-attach.xlsx`。
2. 用本机 `EXCEL.EXE` 打开副本。受保护视图提示下，通过 Excel 无障碍控件点击“启用编辑(E)”（该文件是我们自己创建的测试数据）。
3. `excelcli ["-q","session","discover"]` 返回：
   - `workbookId: "d990004f7c554d07937abe8d0bb379b4"`，`name: "live-attach.xlsx"`，`saved: true`，`autoSaveOn: false`，`protectedView: false`，`complete: true`。
4. `excelcli ["-q","session","attach","--workbook-id","..."]` 成功附着到已打开的工作簿，返回新的 `sessionId`，没有重新打开或另存文件。`session list` 显示 `isAttached: true`、`isExcelVisible: true`、`canClose: true`、`excelState: "ready"`。
5. `workbook get-info` 显示 `saved: true`、`readOnly: false`、`autoSaveOn: false`。
6. `workbook inspect` 得到 `Sales` 工作表（`$A$1:$F$8`）和 `SalesData` 表格（`$A$1:$F$6`）。
7. `range get-values A1:F8` 成功读取中文单元格（JSON 中以 `\uXXXX` 转义返回）以及 Excel 已计算的收入：F2 = 1056、F8 = 5544。`range get-formulas F2:F8` 返回 `=D2*E2` … `=SUM(F2:F6)` 及对应计算值。
8. 默认覆盖保护测试：未带 `--overwrite-policy allow` 时尝试将 E2 写为 99，返回 `range.set-values`、`success: false`、`category: "Conflict"`、`conflicting addresses: $E$2`，明确说明未尝试写入；工具渲染为 `[excelcli exit code: 1]`。随后 E2 仍为 88。
9. 获得用户本次任务授权后，执行 `range set-values E2 = 92 --overwrite-policy allow`，`success: true`。
10. 立即读回 E2:F2，得到 `[92, 1104]`：**Excel 的活公式 `=D2*E2` 自动重算，F2 从 1056 变为 1104**。
11. 保存前 `workbook get-info` 显示 `saved: false`；随后 `session save` 返回 `success: true`，`data.saved: true`。
12. 保存后再次 `workbook get-info` 为 `saved: true`；读回 E2:F2 仍为 `[92, 1104]`。另用 `openpyxl` 从磁盘读取该副本：E2 = 92，F2 的缓存值为 1104、公式仍为 `=D2*E2`，F8 的缓存值与公式为 5592 / `=SUM(F2:F6)`，E2 已更新。**核对的是保存后的文件，而不只是内存中的 Excel 状态。**
13. 可见的 Excel 窗口显示了修改后的 `¥92.00`、`¥1,104.00` 和合计 `¥5,592.00`。截图作为 `docs/assets/live-verification.webp` 随文档保存（同时保留在 `.test-output/live-verification.webp`），由桌面控制工具从真实 Excel 窗口捕获。

## 清理

- 调用 `session close --session <sessionId> --save` 关闭测试会话，`session list` 的 `count` 回到 0。
- `service stop` 成功；`service status` 返回 `daemonState: "stopped"`、`retainedExcelProcessCount: 0`。
- 检查系统进程：没有残留 `EXCEL.EXE` 或 `excelcli.exe`。ExcelMcp 服务与 Excel 进程均回到开始时的未运行状态。
- `.test-output/live-attach.xlsx` 保留为已修改并保存的测试证物；它不是业务文件。

注：自动 Excel 往返测试会按需启动 ExcelMcp 后台服务；运行后可用 `excelcli -q service stop` 让服务回到停止状态。最终交付前已再次停止服务，并确认无残留 Excel/excelcli 进程。

## 独立用户体验审阅与修复

交付前由一个只读的 UX 审阅子代理检查了工具/技能描述、README、locale、图标与验证证据。没有阻断问题；已修复它指出的实质问题：

- README 示例的“要求保存”与技能“仅在授权时保存”一致；
- 所有工具结果（包括成功与超时）都在模型可见文本中渲染 `exitCode` 和 `timedOut`，不再只存在于 canonical JSON；
- `engines.dsh` 改为精确锁定实际验证版本；新增真实 Excel 自动往返测试；明确 DSH 新版本仍需通过兼容测试；
- 覆盖参数文档修正为 `--overwrite-policy allow`，预览指引补充必需的 `--sheet-name`；
- README 顶部加入英文快捷使用说明，英文 locale 描述给出明确调用示例；澄清 `@deepseek-ai/schemastery` 是可选配置所用的通用 schema 库，不是 DSH 运行时插件依赖。

## GitHub 发布与安装验证（2026-12-22）

- 公开仓库：<https://github.com/zylhuang/dsh-excelcli>，默认分支 `main`，MIT 许可。
- 初始提交：`fabbeacb726f2361df00cdfd3fa019dd90bf952e`（`feat: initial dsh-excelcli plugin`）；附注标签 `v1.0.0` 指向同一提交。
- GitHub API 确认仓库为公开、默认分支 main，main 与 `v1.0.0` 均已推送。
- 从 GitHub 安装验证：在干净临时项目中执行 `pnpm add github:zylhuang/dsh-excelcli#v1.0.0 --ignore-scripts`，成功安装 `dsh-excelcli@1.0.0` 及其依赖；在已安装目录运行 `test/adapter.test.mjs`，4/4 通过；临时目录随后清理。
- 当前 Desktop profile 的插件依赖在迁移后为 `link:C:/Users/webber/webber/我的资料库/DEV/dsh-excelcli`，运行时工具 `excelcli` 与技能 `excelcli-live` 均恢复可用。

## README 条件格式演示视频（2026-12-22）

- 交付物：[动画 GIF](assets/excelcli-live-demo.gif)（约 1.1 MB，README 内嵌）、[MP4](assets/excelcli-live-demo.mp4)（约 0.45 MB，1600×1086，7.13 秒，15 fps，H.264）；空白起始工作簿为 [examples/live-pulse-demo.xlsx](../examples/live-pulse-demo.xlsx)。
- 录制前，工作簿被完全清空为空白工作表；没有预置标题、表头、公式、样式、合并单元格或条件格式。空白工作簿仅由 `openpyxl` 保存，并在真实 Excel 中可见打开。
- 录制使用 `.test-output/recording/raw.mp4`：**整张物理桌面的真实录屏**（1600×956 缩放捕获，Excel 在前台运行，DSH Desktop 窗口被缩小并固定在右侧边缘、置顶但不遮挡表格，工作簿会话通过当前安装的 `excelcli` 驱动）。录屏期间 Excel 保持打开，未关闭/重开工作簿。
- Prompt 画面显示真实用户消息「根据第四季度上报的数据，汇总数据」。Agent 从空白开始完成 16 次 `excelcli` 命令：重命名工作表、批量建立表头/区域/公式/样式、设置缩放、添加 4 条条件格式规则、逐行写入 6 个区域 10–12 月收入、写入目标与 `PENDING` 状态、修订两个 12 月值、将 6 个状态改为 `DONE`。
- 条件格式规则：`B6:D11` 使用最小-中位（50 百分位）-最大三色色阶；`H6:H11` 使用 80%–100%–120% 的三色色阶；`G6:G11` 用单元格值等于 `PENDING`（黄底深黄字）与 `DONE`（绿底深绿字）两条规则。建表阶段的标题/表头/卡片等为固定样式；**所有随数据变化的填充色**（收入矩阵、达标率、状态）均来自条件格式，没有任何数据单元格被手动填色。
- 初始数据填完后的读回验证：`TOTAL=439`、`TOP REGION=华东`、`DONE 0 / 6`；修订 `D8=124`、`D9=86` 后：`TOTAL=497`、`TOP REGION=华南`、`GROWTH=52%`、`VS TARGET=108%`；状态改 `DONE` 后：`6 / 6`。录屏帧中可见 `PENDING` 黄色列在最后一次纯值写入后变为六个绿色 `DONE`，124/123 的达标率格子为深绿色；条件格式规则经 `conditionalformat list-rules` 核实为 `="PENDING"` / `="DONE"`。
- 为在几秒内展示完整过程，成片是**变速**的：建表阶段 12×、建规则 4.5×、逐行填数 3×、修订与完成阶段 1.7×、最终停留 1.2×，开头短暂定格；没有伪造或重排表格画面，只有叠加的品牌条、字幕与进度条。成片 107 帧，时长 7.133 秒。
- 可复现脚本：[create_video_demo.py](../scripts/create_video_demo.py)、[demo_recipe.mjs](../scripts/demo_recipe.mjs)、[record_video_demo.mjs](../scripts/record_video_demo.mjs)、[compose_video_demo.py](../scripts/compose_video_demo.py)。录制与合成前曾在独立隐藏副本上 `--check` 验证配方，最后在空白可见工作簿上正式录制。

## 未能视觉验证的部分

桌面控制工具两次在枚举 DeepSeek Harness Desktop 窗口时超时，因此**没有取得插件详情页的渲染截图**，不能声称已在运行中的 DSH 页面目视确认插件图标、中文/英文 locale 的实际排版与详情页布局。已核验的是：安装结果与运行态注册、中英文 locale JSON 及 `meta.title`/`meta.description` 字段、`icon.svg` 资源的文件名/格式/声明路径和大小（远低于 256 KiB 限制）。元数据没有声明 `meta.detail`，所以详情页预期回退到包 README；README 存在且可读。插件的 Host 功能、工具、技能和真实 Excel 编辑/保存均已实际操作验证。
