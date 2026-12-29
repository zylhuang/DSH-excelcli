# 兼容性与维护

插件价值在于把“会变的”和“不该跟着变的”分开。升级时请先读这里。

## 已验证矩阵

| 项目 | 已验证值 | 说明 |
|---|---|---|
| DeepSeek Harness Desktop | `0.3.0-rc.2`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-rc.1` | rc.2 首次实跑；rc.4 解除版本限制；rc.5 兼容性复验；0.4.0-rc.1（2026-12-29）上已安装的 `v1.2.0` 直接通过配置加载、三个工具、批量真实 Excel 往返、45 项测试与 Cordis 卸载钩子验证，无需改代码或重新安装。 |
| DSH `engines.dsh` | **未声明（无硬性版本限制）** | `package.json` 不再声明 `engines.dsh`；保留了 `engines.node >= 24.22.3`。DSH 不会仅因自身版本号拒绝加载此插件。 |
| DSH 公开扩展点 | `ctx.tools.register(definition)`、`ctx.skills.register(definition)`、`ctx.effect(factory)` 释放钩子、`defineTool` 风格的工具定义 | 在 rc.4 的安装包源码中再次核对：原始 `ToolDefinition` 仍包含 `name` / `description` / `parameters` / `output.schema` / `output.render` / `execute(args, exec)`；`ctx.effect(() => async () => cleanup)` 是 DSH 自带插件使用的释放模式，1.1.0 用以在 DSH 正常退出/卸载时停止 ExcelMcp。 |
| ExcelMcp / excelcli | `2.6.13`（npm `latest`，2026-11-19 发布） | `package.json` 精确锁定；原生平台包由 wrapper 的 optional dependencies 安装。 |
| 平台 | Windows 桌面 x64（本次机器） | 包声明 `dsh.bundle.platforms: ["win32"]`；ExcelMcp 运行时支持 x64 与 ARM64。 |
| Excel | 16.0.17932.21222（Microsoft 365 桌面版，本机 Office16） | 需要登录用户的交互式桌面；最低要求为 Excel 2016。 |

DSH 升级很快：2026-12-11 到 2026-12-17 间连续出现 `0.3.0-alpha.1`、`rc.1` 到 `rc.4`。本插件的薄适配层是为这种变化速度设计的，但“没有版本硬限制”不等于“永远不会受破坏性更新影响”：每次升级后仍应跑一次冒烟验证。

## rc.2 → rc.4 核对记录

- 升级前：运行时 `cordis_inspect Runtime.getVersion` 返回 `0.3.0-rc.4`；`plugin_manager list_bundles` 显示 `dsh-excelcli` 仍是启用选择，但因为 `engines.dsh = 0.3.0-rc.2` 的精确限制而被标记 `incompatible-version`，`Config.listConfigs` 和工具/技能目录中均没有该插件。
- 核对当前安装包 `docs/upgrade-guide/README.md`：索引中没有针对 `v0.3.0-rc.3` / `v0.3.0-rc.4` 的额外迁移条目。`v0.3.0-rc.2` 的条目涉及内置 chat 预设的工具范围、`computer-use` 默认技能名和 CUA 设置/清理，不涉及本插件使用的 tool-register、skill-register 或 bundle patch 扩展点。
- 核对 rc.4 的 `dsh-tools/src/contracts.ts` 与 `dsh-skill` 源码：工具定义字段、`ctx.tools.register`、`ctx.skills.register` 的使用方式仍存在；不需要改运行时适配代码。
- 修复仅为移除 `package.json` 的 `engines.dsh`，并升级版本号到 `1.0.1`。重新组合（`plugin_manager set_bundle enabled: true`）后返回 `application: applied`，工具 `excelcli` 和技能 `excelcli-live` 立即恢复。

## rc.4 → rc.5 核对记录（2026-12-25）

- 升级后的 `Runtime.getVersion = 0.3.0-rc.5`。当前 profile 仍是 `github:zylhuang/DSH-excelcli#v1.2.0` 的 GitHub 安装副本（普通目录、version `1.2.0`、无 `engines.dsh` 硬限制）；`Config.listConfigs(name=dsh-excelcli)` 立即返回 `include:excelcli`、`status: schema`，没有加载失败或兼容拒绝。
- 读取 rc.5 安装包 `docs/upgrade-guide/README.md`：最新迁移条目仍是 `v0.3.0-rc.2`，没有 rc.3/rc.4/rc.5 的额外条目；本插件用到的公开面 `ctx.tools.register`、`ctx.skills.register`、`ctx.effect` 经实际加载验证仍可用。
- 在 rc.5 运行时上重新执行完整自动化测试（含真实 Excel、CLI JSON、服务生命周期、batch、queue）：**45 / 45 通过**。
- 真实 DSH 工具路径：`excelcli_service status` 正常；`excelcli session open` 打开 `.test-output/rc5-e2e.xlsx` 后，`excelcli_batch` 一次完成 3 条命令（`E2=96`、读取 `E2:F2`、保存），返回 `3/3`、读回 `[[96,1152]]`、`saved=true`；关闭保存成功。
- 清理 DEV 测试启动的后台服务后，经安装副本的 `excelcli` 重新 discover，`excelcli_service status` 返回 `healthy`（service PID 7892 / worker PID 10700，Excel PID 8432，`responsiveness.responsive=true`）。随后在 rc.5 中禁用 bundle：日志最后一条为 `action=stop, reason=dsh-dispose, ok=true, graceful.success=true, forced=0, after=stopped`，`excelcli.exe` 进程数从 2 变为 0，而 Excel PID 8432 仍为 `Responding=True`。重新启用返回 `application: applied`，系统工具定义成功刷新出 `excelcli`、`excelcli_batch`、`excelcli_service` 三个工具及 `excelcli-live` 技能。
- 结论：**rc.5 兼容，无需代码改动或新版本**；仅补充本记录。

## rc.5 → 0.4.0-rc.1 核对记录（2026-12-29）

- 运行时 `Runtime.getVersion = 0.4.0-rc.1`；当前 profile 仍是 `github:zylhuang/DSH-excelcli#v1.2.0` 的 GitHub 安装副本（普通目录、version `1.2.0`、无 `engines.dsh`）。重装未发生，升级后 `Config.listConfigs(name=dsh-excelcli)` 已返回 `include:excelcli / status: schema`。
- 查阅官方发布说明 [DSH v0.4.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1)（2026-12-26 发布，汇总 rc.5 后变更）：用户向新增会话全文搜索、按任务配置辅助模型、多目录工作区及长会话体验/CUA/插件管理/预览等改进；开发者向主要是 Cordis 监听选项与服务键分隔符迁移、Fiber `signal`/`task()`、Agent/Session/Forge/PTC 接口重构及部分工具/注册表机制移除。本插件不使用 `ctx.on/once`、Agent 工厂、Session 持久化、Forge、workspace 或 PTC 运行时，只依赖公开的 `ctx.tools.register` / `ctx.skills.register` / `ctx.effect` 与原始 `ToolDefinition`；这些在 rc.1 实际加载与调用中仍正常。
- 完整测试（Node 24.22.3，`EXCELCLI_RUN_LIVE=1 EXCELCLI_RUN_EXCEL=1`）：**45 / 45 通过**。
- 真实 DSH 工具路径：`excelcli -q session open` 打开一次性副本 `.test-output/rc1-040-e2e.xlsx`；`excelcli_batch` 一次完成 3 条命令（`range.set-values E2=97`、`range.get-values E2:F2`、`session.save`），返回 `Batch succeeded: 3/3 commands in one excelcli call.`，读回 `[[97,1164]]`、`saved=true`，随后 `session close --save` exitCode 0。
- 服务状态：`excelcli_service status` 报告 `healthy`，service PID 20208（用户 profile 安装路径）、worker PID 19520、controller alive、关联 Excel PID 15456、`responsiveness.responsive=true`。
- 生命周期：在 rc.1 中真实禁用 `dsh-excelcli` bundle → `application=applied`；最新 `lifecycle-log.jsonl` 为 `action=stop, reason=dsh-dispose, ok=true, graceful.success=true, forced=0, before=healthy, after=stopped`，`excelcli.exe` 数量 2→0，Excel PID 15456 仍 `Responding=True`。重新启用后 `application=applied`，系统工具 schema 刷新出 `excelcli`、`excelcli_batch`、`excelcli_service`，`excelcli-live` 技能恢复。
- 结论：**0.4.0-rc.1 兼容，无需代码改动或新版本**。升级后的 Cordis 生命周期变化没有破坏本插件；当前服务因卸载钩子验证已停止，下一次 excelcli 调用会自动启动。

## 插件依赖的 DSH 表面

刻意保持很小：

1. Bundle：`package.json` 的 `dsh.bundle.patch` / `platforms`、`cordis.patch.yml` 的插入行。没有 `engines.dsh` 版本闸门。
2. Host 服务：`ctx.skills.register(definition)`、`ctx.tools.register(definition)`。同一个插件内注册三个原始 `ToolDefinition`：`excelcli`（单条工作簿操作）、`excelcli_batch`（多条独立命令一次 CLI 调用）、`excelcli_service`（服务状态/回收/停止）。不导入任何 `@deepseek-ai/dsh-*` 包，因此没有 DSH peer dependency 的安装锁步问题（只依赖通用 schema 库 `@deepseek-ai/schemastery` 来声明可选配置）。
3. 插件入口：ESM 导出 `name`、`inject = ['tools','skills']`、`apply(ctx)`；工具/技能随上下文自动清理，`ctx.effect` 的异步 disposer 在正常退出或插件卸载时通过 ExcelMcp CLI 的 `service stop` 安全退出后台服务（必要时仅强制结束 ExcelMcp 的 `excelcli.exe` service/worker，绝不结束 Excel）。

不依赖：Client 插槽、React 组件、主题 token、`cliAccounts`、`upstreamSkills`、DSH `subprocess` 服务、Session 投影、Session 事件、`systemPrompt` waterfall、MCP client。服务管理仅在工作簿需要时用 Node 子进程调用 Windows 自带的 Windows PowerShell 读取 `Win32_Process`；没有后台轮询定时器。

## DSH 升级步骤

1. 在测试 profile 或用独立配置先安装新版 DSH。不要直接改当前 profile 后再排障。
2. 阅读新版安装包 `docs/upgrade-guide/` 中涉及 `tools`、`skills`、`plugin`、`bundle`、`session` 的条目。重点看工具定义结构、`ctx.tools.register` 返回值/生命周期、技能注册字段、bundle manifest 与平台声明。
3. 运行 `test/adapter.test.mjs` 与真实 DSH 注册冒烟测试；确认：
   - bundle 能安装并激活（`plugin_manager` 结果为 `applied` 或被文档认可的状态）；
   - `cordis_inspect` 的 `Config.listConfigs` 能看到 `include:excelcli`，状态为 `schema`；
   - 运行中的工具目录能看到 `excelcli`、`excelcli_batch` 与 `excelcli_service`，且 schema 与描述完整；当前会话技能目录能看到 `excelcli-live`；
   - 调用 `excelcli ["--version"]` 与一次真实工作簿操作验证执行、超时/取消与错误返回；
   - `excelcli_service status/recover/stop` 只作用于 ExcelMcp 进程、不关闭 Excel；卸载/禁用后工具和技能都消失，Excel 工作簿保持打开。
4. 如果 `ctx.tools` / `ctx.skills` 接口发生变化，只需改 `index.js` 的注册适配；`src/excelcli.js`、技能内容和固定 CLI 依赖保持不动。若 DSH 持续修改这些接口到不值得维护，改用 `@deepseek-ai/dsh-mcp-client` 配置连接 ExcelMcp MCP Server 作为回退（届时会放弃单工具/单技能的轻量路径）。
5. 若测试通过，更新兼容矩阵、版本号与 CHANGELOG。本插件按用户要求不设 `engines.dsh`；因此未来不兼容的版本不会被版本号提前拦截，升级后务必先看插件是否成功激活。

**这样做的取舍：** 移除 `engines.dsh` 后，DSH 新版本不会再因为版本字符串不相等而停用插件；代价是如果某个未来版本真的移除了它使用的公开扩展点，插件可能在激活阶段报错，需要更新 `index.js`。这只会影响本插件这一行，不会影响 DSH core、其他插件或已保存的 Excel 文件。遇到激活错误时，先看 DSH 升级指南与插件管理器诊断，再按上面的步骤修复；需要临时恢复可用性时可在插件页停用本插件。

## ExcelMcp / excelcli 升级步骤

1. 先看上游 changelog，尤其是 CLI 参数/动作改名、JSON envelope 变化、服务更新规则。
2. 修改 `package.json` 中 `@sbroenne/excelcli` 的精确版本，执行 `pnpm install --ignore-scripts`，确认平台运行时版本一致。
3. 运行全部单元测试和真实 Excel 冒烟：发现已打开工作簿、附着、读取、写值、写公式、重算、读回、保存、关闭会话。
4. 更新 `skills/excelcli-live/SKILL.md` 中确实受影响的流程（通常只依赖帮助发现，不需要改）。
5. 注意后台服务不会随文件替换而自动升级。更新插件前应先完成操作并明确保存需要保留的更改，再调用 `excelcli_service {"action":"stop"}`（或 `service --help`）；它只停止 ExcelMcp，不保存或关闭 Excel。下一个命令会启动新二进制。禁用/重载插件或 DSH 正常退出时，1.1.0 的 `ctx.effect` 也会自动执行该清理。
6. 更新版本号与 CHANGELOG，再通知用户升级插件。

## 常见故障定位

- **提示依赖缺失**：本地链接插件使用此目录的 `node_modules`。重新执行 `pnpm install --ignore-scripts`，不要删除 `node_modules`。
- **没有 `excelcli` 工具/技能**：确认 bundle 已启用；查看插件管理器结果与 `Config.listConfigs` 中是否存在 `include:excelcli`。本插件没有 `engines.dsh` 版本门槛；如果 DSH 报告激活失败，通常是公开扩展点发生变化，按上面的 DSH 升级步骤处理。
- **工具返回退出码非零**：模型应先读 stderr/JSON error，用 `--help` 修正语法；不要盲目重复写操作。很多写操作的默认覆盖策略是 `reject-nonempty`，需要用户明确授权的覆盖才可传 `--overwrite-policy allow`。
- **输出乱码**：`-q` 的 JSON 是 ASCII 安全的首选。帮助文本若出现 OEM 编码问题，插件按系统区域设置的代码页解码；其他语言环境的映射在 `src/excelcli.js` 的 `fallbackOutputEncoding()` 中维护。
- **超时/取消**：返回 `exitCode: 124` 且 `timedOut: true`（内部超时）或调用方 AbortError。`autoRecover=true` 时插件随后至多执行一次有界的 ExcelMcp service/worker 回收与只读 discover，并把结果写入原始结果的 stderr 和 `%LOCALAPPDATA%\dsh-excelcli\lifecycle-log.jsonl`；它不重放原命令。之后先 `session list`/重新 discover 并读回受影响范围，不要立即重试写操作。
- **多次超时、worker 高 CPU 或怀疑僵死**：调用 `excelcli_service {"action":"status"}` 看 `orphaned` / `suspected-stuck` / `unresponsive` 结论；需要时 `{"action":"recover"}`。不要手动结束 `EXCEL.EXE`，也不要因超时自动重放写操作。
- **DSH 退出后仍有 excelcli 进程**：正常退出应通过 `ctx.effect` 停掉 service/worker；如果 DSH 被强制终止或崩溃，`ctx.effect` 可能没有机会执行。下次启动后可用 `excelcli_service {"action":"status"}` 检查并 `recover` 遗留的孤儿 worker。
- **Agent 操作慢或调用次数多**：先按 `excelcli-live` 的 Recommended fast path 检查是否每次重做 discover/attach、逐格读写或每步单独调用。已知独立的批量操作改走 `excelcli_batch`；有依赖的探索步骤保持单条 `excelcli`。并发 Excel 调用会在插件内串行排队，不会带来并行加速。服务状态提示只按需查看，没有后台轮询。
