# 兼容性与维护

插件价值在于把“会变的”和“不该跟着变的”分开。升级时请先读这里。

## 已验证矩阵

| 项目 | 本次验证值 | 说明 |
|---|---|---|
| DeepSeek Harness Desktop | `0.3.0-rc.2` | 运行插件的当前安装版本。 |
| DSH `engines.dsh` | `0.3.0-rc.2`（精确） | 只允许在此次实际运行验证的版本加载；其他版本（包括 rc.3、rc.4）在测试通过前被 DSH 安装/启用检查拒绝。 |
| DSH 公开文档检查 | `0.3.0-rc.4` | 查阅了该版本发布的 `dsh-tools`、`dsh-skill`、`dsh-mcp-client` 文档；工具用 `ctx.tools.register`/`defineTool`，技能用 `ctx.skills.registerProvider`/`register` 的扩展点仍在。文档检查不是在该版本上实跑。 |
| ExcelMcp / excelcli | `2.6.13`（npm `latest`，2026-11-19 发布） | `package.json` 精确锁定；原生平台包由 wrapper 的 optional dependencies 安装。 |
| 平台 | Windows 桌面 x64（本次机器） | 包声明 `dsh.bundle.platforms: ["win32"]`；ExcelMcp 运行时支持 x64 与 ARM64。 |
| Excel | 16.0.17932.21222（Microsoft 365 桌面版，本机 Office16） | 需要登录用户的交互式桌面；最低要求为 Excel 2016。 |

DSH 升级很快：2026-12-11 到 2026-12-17 间连续出现 `0.3.0-alpha.1`、`rc.1` 到 `rc.4`。不要根据“版本号只变了一点”来放宽范围；以实际测试为准。

## 插件依赖的 DSH 表面

刻意保持很小：

1. Bundle：`package.json` 的 `dsh.bundle.patch` / `platforms`、`cordis.patch.yml` 的插入行、`engines.dsh`（当前精确为 `0.3.0-rc.2`）。
2. Host 服务：`ctx.skills.register(definition)`、`ctx.tools.register(definition)`。工具定义是当前原始 ToolDefinition 形状（`name`、`description`、`parameters`、`output.schema`、`output.render`、`execute(args, exec)`）；不导入任何 `@deepseek-ai/dsh-*` 包，因此没有 DSH peer dependency 的安装锁步问题（只依赖通用 schema 库 `@deepseek-ai/schemastery` 来声明可选配置）。
3. 插件入口：ESM 导出 `name`、`inject = ['tools','skills']`、`apply(ctx)`；注册随插件上下文自动清理。

不依赖：Client 插槽、React 组件、主题 token、`cliAccounts`、`upstreamSkills`、`subprocess`、Session 投影、Session 事件、`systemPrompt` waterfall、MCP client。

## DSH 升级步骤

1. 在测试 profile 或用独立配置先安装新版 DSH。不要直接改当前 profile 后再排障。
2. 阅读新版安装包 `docs/upgrade-guide/` 中涉及 `tools`、`skills`、`plugin`、`bundle`、`session` 的条目。重点看工具定义结构、`ctx.tools.register` 返回值/生命周期、技能注册字段、bundle manifest 与平台声明、`engines.dsh` 规则。
3. 运行 `test/adapter.test.mjs` 与真实 DSH 注册冒烟测试；确认：
   - bundle 能安装并激活（`plugin_manager` 结果为 `applied` 或被文档认可的状态）；
   - `cordis_inspect` 的 `Tool.listTools` 能看到 `excelcli`，且 schema 与描述完整；
   - 当前会话的技能目录能看到 `excelcli-live`，可加载；
   - 用一次性测试调用验证执行、超时/取消与错误返回；
   - 卸载/禁用后工具和技能都消失，Excel 工作簿/服务不受影响。
4. 只有测试通过才更新 `engines.dsh`。只有在同一版本上全部通过，才把范围从精确版本放宽到覆盖所有已实测版本的 SemVer 范围；pre-release 阶段宁可先精确锁紧。
5. 如果 `ctx.tools` / `ctx.skills` 接口发生变化，只需改 `index.js` 的注册适配；`src/excelcli.js`、技能内容和固定 CLI 依赖保持不动。如果 DSH 持续修改这些接口到不值得维护，改用 `@deepseek-ai/dsh-mcp-client` 配置连接 ExcelMcp MCP Server 作为回退（届时会放弃单工具/单技能的轻量路径）。

更新后若 DSH 因 `engines.dsh` 拒绝加载，是预期的安全失败：插件不可用，但不会执行半兼容代码；当前 profile 中的 ExcelMcp 会话和工作簿不受影响。不要用版本豁免来绕过未验证的升级。

## ExcelMcp / excelcli 升级步骤

1. 先看上游 changelog，尤其是 CLI 参数/动作改名、JSON envelope 变化、服务更新规则。
2. 修改 `package.json` 中 `@sbroenne/excelcli` 的精确版本，执行 `pnpm install --ignore-scripts`，确认平台运行时版本一致。
3. 运行全部单元测试和真实 Excel 冒烟：发现已打开工作簿、附着、读取、写值、写公式、重算、读回、保存、关闭会话。
4. 更新 `skills/excelcli-live/SKILL.md` 中确实受影响的流程（通常只依赖帮助发现，不需要改）。
5. 注意后台服务不会随文件替换而自动升级。用户应先保存/关闭工作簿会话并按 `service --help` 停止服务；下一个命令将由新二进制启动。插件不自动停服务，避免杀掉用户正在使用的 Excel。
6. 更新版本号与 CHANGELOG，再通知用户升级插件。

## 常见故障定位

- **提示依赖缺失**：本地链接插件使用此目录的 `node_modules`。重新执行 `pnpm install --ignore-scripts`，不要删除 `node_modules`。
- **没有 `excelcli` 工具/技能**：确认插件 bundle 已启用且 `engines.dsh` 与当前版本匹配，然后看插件管理器诊断。若 DSH 报告 `incompatible-version`，不要豁免，按上面的 DSH 升级步骤处理。
- **工具返回退出码非零**：模型应先读 stderr/JSON error，用 `--help` 修正语法；不要盲目重复写操作。很多写操作的默认覆盖策略是 `reject-nonempty`，需要用户明确授权的覆盖才可传 `--overwrite-policy allow`。
- **输出乱码**：`-q` 的 JSON 是 ASCII 安全的首选。帮助文本若出现 OEM 编码问题，插件按系统区域设置的代码页解码；其他语言环境的映射在 `src/excelcli.js` 的 `fallbackOutputEncoding()` 中维护。
- **超时/取消**：返回 `exitCode: 124` 且 `timedOut: true`（内部超时）或调用方 AbortError。后台 Excel 工作可能仍在进行；先 `session list`/读回检查状态，不要立即重试。
