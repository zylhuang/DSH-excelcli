# 兼容性与维护

插件价值在于把“会变的”和“不该跟着变的”分开。升级时请先读这里。

## 已验证矩阵

| 项目 | 已验证值 | 说明 |
|---|---|---|
| DeepSeek Harness Desktop | `0.3.0-rc.2`、`0.3.0-rc.4` | rc.2 为首次实跑版本；升级到 rc.4 后重新启用，工具/技能注册与真实 Excel 往返均再次通过。 |
| DSH `engines.dsh` | **未声明（无硬性版本限制）** | `package.json` 不再声明 `engines.dsh`；保留了 `engines.node >= 24.22.3`。DSH 不会仅因自身版本号拒绝加载此插件。 |
| DSH 公开扩展点 | `ctx.tools.register(definition)`、`ctx.skills.register(definition)`、`defineTool` 风格的工具定义 | 在 rc.4 的安装包源码中再次核对：原始 `ToolDefinition` 仍包含 `name` / `description` / `parameters` / `output.schema` / `output.render` / `execute(args, exec)`；本次实际激活验证通过。 |
| ExcelMcp / excelcli | `2.6.13`（npm `latest`，2026-11-19 发布） | `package.json` 精确锁定；原生平台包由 wrapper 的 optional dependencies 安装。 |
| 平台 | Windows 桌面 x64（本次机器） | 包声明 `dsh.bundle.platforms: ["win32"]`；ExcelMcp 运行时支持 x64 与 ARM64。 |
| Excel | 16.0.17932.21222（Microsoft 365 桌面版，本机 Office16） | 需要登录用户的交互式桌面；最低要求为 Excel 2016。 |

DSH 升级很快：2026-12-11 到 2026-12-17 间连续出现 `0.3.0-alpha.1`、`rc.1` 到 `rc.4`。本插件的薄适配层是为这种变化速度设计的，但“没有版本硬限制”不等于“永远不会受破坏性更新影响”：每次升级后仍应跑一次冒烟验证。

## rc.2 → rc.4 核对记录

- 升级前：运行时 `cordis_inspect Runtime.getVersion` 返回 `0.3.0-rc.4`；`plugin_manager list_bundles` 显示 `dsh-excelcli` 仍是启用选择，但因为 `engines.dsh = 0.3.0-rc.2` 的精确限制而被标记 `incompatible-version`，`Config.listConfigs` 和工具/技能目录中均没有该插件。
- 核对当前安装包 `docs/upgrade-guide/README.md`：索引中没有针对 `v0.3.0-rc.3` / `v0.3.0-rc.4` 的额外迁移条目。`v0.3.0-rc.2` 的条目涉及内置 chat 预设的工具范围、`computer-use` 默认技能名和 CUA 设置/清理，不涉及本插件使用的 tool-register、skill-register 或 bundle patch 扩展点。
- 核对 rc.4 的 `dsh-tools/src/contracts.ts` 与 `dsh-skill` 源码：工具定义字段、`ctx.tools.register`、`ctx.skills.register` 的使用方式仍存在；不需要改运行时适配代码。
- 修复仅为移除 `package.json` 的 `engines.dsh`，并升级版本号到 `1.0.1`。重新组合（`plugin_manager set_bundle enabled: true`）后返回 `application: applied`，工具 `excelcli` 和技能 `excelcli-live` 立即恢复。

## 插件依赖的 DSH 表面

刻意保持很小：

1. Bundle：`package.json` 的 `dsh.bundle.patch` / `platforms`、`cordis.patch.yml` 的插入行。没有 `engines.dsh` 版本闸门。
2. Host 服务：`ctx.skills.register(definition)`、`ctx.tools.register(definition)`。工具定义保持原始 `ToolDefinition` 形状；不导入任何 `@deepseek-ai/dsh-*` 包，因此没有 DSH peer dependency 的安装锁步问题（只依赖通用 schema 库 `@deepseek-ai/schemastery` 来声明可选配置）。
3. 插件入口：ESM 导出 `name`、`inject = ['tools','skills']`、`apply(ctx)`；注册随插件上下文自动清理。

不依赖：Client 插槽、React 组件、主题 token、`cliAccounts`、`upstreamSkills`、`subprocess`、Session 投影、Session 事件、`systemPrompt` waterfall、MCP client。

## DSH 升级步骤

1. 在测试 profile 或用独立配置先安装新版 DSH。不要直接改当前 profile 后再排障。
2. 阅读新版安装包 `docs/upgrade-guide/` 中涉及 `tools`、`skills`、`plugin`、`bundle`、`session` 的条目。重点看工具定义结构、`ctx.tools.register` 返回值/生命周期、技能注册字段、bundle manifest 与平台声明。
3. 运行 `test/adapter.test.mjs` 与真实 DSH 注册冒烟测试；确认：
   - bundle 能安装并激活（`plugin_manager` 结果为 `applied` 或被文档认可的状态）；
   - `cordis_inspect` 的 `Config.listConfigs` 能看到 `include:excelcli`，状态为 `schema`；
   - 运行中的工具目录能看到 `excelcli`，且 schema 与描述完整；当前会话技能目录能看到 `excelcli-live`；
   - 调用 `excelcli ["--version"]` 与一次真实工作簿操作验证执行、超时/取消与错误返回；
   - 卸载/禁用后工具和技能都消失，Excel 工作簿/服务不受影响。
4. 如果 `ctx.tools` / `ctx.skills` 接口发生变化，只需改 `index.js` 的注册适配；`src/excelcli.js`、技能内容和固定 CLI 依赖保持不动。若 DSH 持续修改这些接口到不值得维护，改用 `@deepseek-ai/dsh-mcp-client` 配置连接 ExcelMcp MCP Server 作为回退（届时会放弃单工具/单技能的轻量路径）。
5. 若测试通过，更新兼容矩阵、版本号与 CHANGELOG。本插件按用户要求不设 `engines.dsh`；因此未来不兼容的版本不会被版本号提前拦截，升级后务必先看插件是否成功激活。

**这样做的取舍：** 移除 `engines.dsh` 后，DSH 新版本不会再因为版本字符串不相等而停用插件；代价是如果某个未来版本真的移除了它使用的公开扩展点，插件可能在激活阶段报错，需要更新 `index.js`。这只会影响本插件这一行，不会影响 DSH core、其他插件或已保存的 Excel 文件。遇到激活错误时，先看 DSH 升级指南与插件管理器诊断，再按上面的步骤修复；需要临时恢复可用性时可在插件页停用本插件。

## ExcelMcp / excelcli 升级步骤

1. 先看上游 changelog，尤其是 CLI 参数/动作改名、JSON envelope 变化、服务更新规则。
2. 修改 `package.json` 中 `@sbroenne/excelcli` 的精确版本，执行 `pnpm install --ignore-scripts`，确认平台运行时版本一致。
3. 运行全部单元测试和真实 Excel 冒烟：发现已打开工作簿、附着、读取、写值、写公式、重算、读回、保存、关闭会话。
4. 更新 `skills/excelcli-live/SKILL.md` 中确实受影响的流程（通常只依赖帮助发现，不需要改）。
5. 注意后台服务不会随文件替换而自动升级。用户应先保存/关闭工作簿会话并按 `service --help` 停止服务；下一个命令将由新二进制启动。插件不自动停服务，避免杀掉用户正在使用的 Excel。
6. 更新版本号与 CHANGELOG，再通知用户升级插件。

## 常见故障定位

- **提示依赖缺失**：本地链接插件使用此目录的 `node_modules`。重新执行 `pnpm install --ignore-scripts`，不要删除 `node_modules`。
- **没有 `excelcli` 工具/技能**：确认 bundle 已启用；查看插件管理器结果与 `Config.listConfigs` 中是否存在 `include:excelcli`。本插件没有 `engines.dsh` 版本门槛；如果 DSH 报告激活失败，通常是公开扩展点发生变化，按上面的 DSH 升级步骤处理。
- **工具返回退出码非零**：模型应先读 stderr/JSON error，用 `--help` 修正语法；不要盲目重复写操作。很多写操作的默认覆盖策略是 `reject-nonempty`，需要用户明确授权的覆盖才可传 `--overwrite-policy allow`。
- **输出乱码**：`-q` 的 JSON 是 ASCII 安全的首选。帮助文本若出现 OEM 编码问题，插件按系统区域设置的代码页解码；其他语言环境的映射在 `src/excelcli.js` 的 `fallbackOutputEncoding()` 中维护。
- **超时/取消**：返回 `exitCode: 124` 且 `timedOut: true`（内部超时）或调用方 AbortError。后台 Excel 工作可能仍在进行；先 `session list`/读回检查状态，不要立即重试。
