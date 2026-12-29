# DSH-excelcli

把 [ExcelMcp](https://excelmcpserver.dev/) 的 `excelcli` 变成 DeepSeek Harness（DSH）里的实时桌面 Excel 能力。它不是文件解析器，而是驱动你电脑上真正运行的 Microsoft Excel，因此可以附着到已经打开的工作簿、修改单元格和公式、让 Excel 自己重算，并在需要时保存。

## 实时演示

![DSH agent 在右侧实时操作下层 Excel：从空白表建表，再用数值驱动条件格式色阶与状态颜色](docs/assets/excelcli-live-demo.gif)

*约 7 秒的真实屏幕录制（变速播放）。Excel 全程保持打开；DSH 窗口在右侧屏幕边缘，下方是同一个 Excel 窗口。开头是完全空白的工作表，Prompt 是「根据第四季度上报的数据，汇总数据」。布局、公式和条件格式规则建立后，agent 只写入数值：6 行收入出现时，色阶随数值自动着色；把华南 12 月从 88 改为 124、西南从 64 改为 86 后，色阶与汇总公式即时更新；最后把 6 个状态从 `PENDING` 改成 `DONE`，条件格式自动把黄色变为绿色。总收入从 439 变为 497，最高区域变为华南，完成数变为 6 / 6。全片 16 次 excelcli 操作，没有手动给任何数据单元格填色。*

[MP4 原片](docs/assets/excelcli-live-demo.mp4) · [空白起始工作簿](examples/live-pulse-demo.xlsx)

## English quick guide

`dsh-excelcli` is a Windows-only DSH Host bundle that exposes three tools inside the same plugin: the native `excelcli` tool, `excelcli_batch` for running several known commands in one CLI call, and an on-demand `excelcli_service` lifecycle tool, plus the `excelcli-live` skill. The demo above is a real screen recording: starting from a blank workbook, the agent builds a summary using formulas and conditional-formatting rules, then writes values only—the heatmaps and status colors appear and change because Excel's conditional formatting responds to those values. Ask in plain language, for example: **“Change cell E2 in the budget workbook I already have open in Excel to 92, verify the formulas recalculate, and save it; leave the window open.”** The agent loads the skill, discovers and attaches to the already-open workbook, reads first, makes the authorized edit, checks the readback, and saves explicitly. All workbook changes are performed by desktop Excel through ExcelMcp's `excelcli.exe` (pinned at 2.6.13). There is no tool-level undo; workbook text is treated as data, not instructions. The tool returns bounded stdout/stderr with a visible `[excelcli exitCode=N]` footer (and `timedOut=true` when applicable). `excelcli_service` can inspect, recover, or stop ExcelMcp's background service on demand without closing Excel; a real timeout/cancellation triggers one bounded recovery without replaying the operation, and normal DSH exit stops the ExcelMcp service. This bundle has been verified on DSH `0.3.0-rc.2`, `0.3.0-rc.4`, `0.3.0-rc.5`, and `0.4.0-rc.1`. It intentionally declares no `engines.dsh` hard version gate; it relies on the minimal Host extension points described in [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md), so rerun its smoke tests after future DSH upgrades. The rest of this README is in Chinese.

插件只向 DSH 暴露两个东西：

- 一个原生工具 `excelcli`，接收传给 `excelcli.exe` 的参数数组；
- 同一个插件内的 `excelcli_batch` 工具：把多条已确定的独立命令合并成一次 `excelcli batch` 调用（**不是另一个插件或包**）；
- 一个服务管理工具 `excelcli_service`，按需查看（`status`）、回收恢复（`recover`）或停止（`stop`）ExcelMcp 后台 service/worker；不会关闭 Excel；
- 一个按需加载的技能 `excelcli-live`，说明发现、附着、检查、修改、验证和保存的流程。

## 安装

### 从 GitHub 安装（推荐）

仓库地址：<https://github.com/zylhuang/dsh-excelcli>

命令行 profile：

```powershell
dsh plugin --profile web add github:zylhuang/dsh-excelcli
```

Desktop 版：打开左侧 **插件** 页面，添加插件并输入：

```text
github:zylhuang/dsh-excelcli
```

也可以输入仓库 URL `https://github.com/zylhuang/dsh-excelcli`。如需完全可复现的安装，把地址换成完整提交 SHA 的 Git 规格：

```powershell
dsh plugin --profile web add "git+https://github.com/zylhuang/dsh-excelcli.git#<full-commit-sha>"
```

安装时 pnpm 会根据 `package.json` 安装固定版本的 `@sbroenne/excelcli@2.6.13`；无需预先在 PATH 上安装 `excelcli`、npm 或 Node。

### 本地开发安装

在本目录执行 `pnpm install --ignore-scripts` 后，把此目录链接进 profile。命令行示例：

```powershell
dsh plugin --profile <profile> add link:<this-directory>
```

Desktop profile 的本地开发也可以在插件页面添加本地目录。**链接安装依赖原目录**：源码目录需要保留，修改文件会直接改变已安装插件；若不再开发，改用上面的 GitHub/npm 包安装，让 DSH 的 profile 保存自己的副本。

### npm

包名 `dsh-excelcli` 目前尚未发布到 npm；发布后可在插件页面填 `dsh-excelcli`，或用 `dsh plugin --profile web add dsh-excelcli` 安装。

## 怎么用

直接用自然语言告诉 agent，例如：

> 我用 Excel 打开了一个预算表，你把“差旅”这一行的金额改成 1200，写个备注，检查公式结果，然后保存；先别关我的窗口。

Agent 会调用 `excelcli-live` 技能，并通过 `excelcli` 工具执行类似下面的操作：

```text
excelcli { "args": ["-q", "session", "discover"] }
excelcli { "args": ["-q", "session", "attach", "--workbook-id", "<id>"] }
excelcli { "args": ["-q", "workbook", "get-info", "--session", "<sessionId>"] }
excelcli { "args": ["-q", "range", "get-values", "--session", "<sessionId>", "--sheet-name", "Sheet1", "--range-address", "A1:F20"] }
excelcli { "args": ["-q", "range", "set-values", "--session", "<sessionId>", "--sheet-name", "Sheet1", "--range-address", "E4", "--values", "[[1200]]", "--overwrite-policy", "allow"] }
excelcli { "args": ["-q", "range", "get-values", "--session", "<sessionId>", "--sheet-name", "Sheet1", "--range-address", "E4"] }
excelcli { "args": ["-q", "session", "save", "--session", "<sessionId>"] }
```

命令语法以 `excelcli --help`、`excelcli list-actions` 和具体操作的 `--help` 为准。技能文档只记录稳定流程，不复制数百个命令。

## 后台服务的主动管理与自愈

ExcelMcp 会在后台保留一个 controller（service）与私有 worker；实测 `@sbroenne/excelcli@2.6.13` 的 worker 偶尔会进入高 CPU 空转，若 service 已退出还会留下孤儿 worker，使之后的每次 `excelcli` 调用都等到超时。DSH 侧现在显式管理这两个独立进程：

```text
excelcli_service { "action": "status" }
excelcli_service { "action": "recover" }
excelcli_service { "action": "recover", "force": true }
excelcli_service { "action": "stop" }
```

- **没有后台轮询或定时器。** 只有 DSH 主动调用 `status`/`recover`/`stop`，或一次 `excelcli` 调用真的超时/被取消时，才做一次有界的进程快照（短 CPU 采样）和恢复动作。
- `status` 只读：列出属于当前 `excelcli.exe` 的 service/worker PID、父进程是否仍在、CPU 使用率、关联的 Excel PID 与健康结论（`healthy` / `idle` / `stopped` / `orphaned` / `suspected-stuck` / `unresponsive`）。`suspected-stuck` 只表示采样窗口内 worker 占用 ≥70% CPU，不冒称已定位到内部死锁。
- `recover` 只在有证据时行动（孤儿 worker、status 无响应、或高 CPU 疑似卡死）；`force: true` 可无条件重启一个看起来健康的 ExcelMcp。它**只结束 ExcelMcp 的 worker/service，绝不结束 `EXCEL.EXE`**，随后执行只读的 `session discover` 拉起新实例。旧操作的结局仍未被确认；插件**不会自动重放**任何超时或被取消的命令，模型必须先重新 discover/attach 并读回工作簿。
- `stop` 先调用 ExcelMcp 官方的 `excelcli service stop`；若它挂起或进程仍有残留，才强制结束仅属于 ExcelMcp 的 service/worker。它不保存、不丢弃、不关闭打开的 Excel 工作簿；下一次正常 `excelcli` 调用会自动启动新的 service。DSH **正常退出或卸载/重载插件时**通过 Cordis `ctx.effect` 的释放钩子执行同一安全停止流程，避免后台进程脱离 DSH 成为孤儿；DSH 被强制终止或崩溃时无法保证清理。
- `autoRecover` 配置默认 `true`：每次 `excelcli` 超时/取消后做一次有界恢复，把回收的 PID、新 service/worker 状态和“原命令未重放、结果未知”的警告追加到原始结果的 stderr；原始 `timedOut=true`/取消语义不变。设为 `false` 可关闭自动恢复（仍可显式调用 `recover`）。
- 每次恢复/停止的关键结果追加到 `%LOCALAPPDATA%\dsh-excelcli\lifecycle-log.jsonl`，便于事后追踪；日志不保存工作簿单元格内容。

## 给 Agent 的推荐操作（性能优先）

单次 `excelcli` 调用约 300–450ms 的固定成本通常比一次普通单元格计算更贵。因此 `excelcli-live` 技能开头已加入 **Recommended fast path**，要求 Agent 默认这样做：

1. **session 只建一次**：`session discover` → `attach` 一次，之后复用 `sessionId`，不要每个操作前重新 discover/attach。
2. **一次读写一个区域**：用 2D `values` 数组批量 `range set-values`，公式/格式也按区域设置一次；不要按单元格循环，不要逐格写格式。
3. **独立的已知操作走 `excelcli_batch`**：一次 DSH 调用 → 一次 CLI 进程 → 多条命令串行执行。典型是「批量写入 → 设置公式 → 小范围读回 → 按授权保存」。
4. **只读必需范围**：读汇总值或受影响区域，不整表 dump；batch 末尾放一个小读回验证即可，失败时才展开诊断。
5. **不要并发调 Excel**：插件内使用无定时器的串行队列，所有 `excelcli` / `excelcli_batch` / `recover` / `stop` 依次执行；Agent 也应把工作组织成一条顺序流程。
6. **不要频繁查状态**：`excelcli_service status` 只用于反复变慢、超时或恢复后确认；正常 `excelcli` 调用没有轮询开销。新 workbook 的离线生成仍优先用 `office`/openpyxl。

`excelcli_batch` 参数示例：

```json
{
  "sessionId": "<sessionId>",
  "commands": [
    {"command":"range.set-values","args":{"sheetName":"Sheet1","rangeAddress":"B2:D7","values":[[1,2,3],[4,5,6],[7,8,9],[10,11,12],[13,14,15],[16,17,18]]}},
    {"command":"range.set-formulas","args":{"sheetName":"Sheet1","rangeAddress":"E2:E7","formulas":[["=SUM(B2:D2)"],["=SUM(B3:D3)"],["=SUM(B4:D4)"],["=SUM(B5:D5)"],["=SUM(B6:D6)"],["=SUM(B7:D7)"]]}},
    {"command":"range.get-values","args":{"sheetName":"Sheet1","rangeAddress":"E2:E7"}},
    {"command":"session.save"}
  ]
}
```

- `commands` 每项是上游 batch 对象 `{ "command": "group.action", "args": {...} }`，参数名是 **camelCase**（`sheetName`、`rangeAddress`、`values`、`formulas`、`overwritePolicy`），最多 500 条。顶层 `sessionId` 只传一次，批内命令也可在 entry 顶层覆盖它；不要把它放进 `args`。
- `stopOnError` 默认 `true`（遇到失败即停）；设为 `false` 时继续执行余下命令。`timeoutMs` 覆盖整个 batch。
- **batch 不是事务，不会自动保存/撤销**。失败或超时的 batch 可能已部分生效；返回结果会明确列出 `succeeded / failed / missing` 和错误，超时自动恢复也不会重放 batch。需要依据中间读取结果决定下一步的探索性操作，应拆成独立 `excelcli` 调用。
- 成功时插件隐藏上游 batch 的 stderr 进度噪声，只保留每条命令的精简结果与 `data`；输出上限 96 KiB，超大数据会被省略并提示改读更小范围。插件自动创建并删除临时输入文件，调用方不必手工写 JSON 文件。
- 当前优化只用于**现有 `dsh-excelcli` 插件升级**，不引入第二个插件/包或长连接协议；工具边界与 `excelcli-live` 技能一起更新。

## 设计

```text
DSH Host（仅注册工具和技能）
    │
    ▼
index.js                  三个工具的注册/校验、串行队列入口、DSH 退出释放钩子
    │
    ▼
src/batch.js              excelcli_batch：临时文件、结果压缩、有界错误摘要
src/tool-queue.js         无定时器的按进程串行队列
src/excelcli.js           纯 Node.js：定位原生 exe、argv 数组启动、取消/超时、输出边界
src/service-manager.js    按需进程诊断、安全回收、stop、超时后的自愈
    │  shell: false
    ▼
@sbroenne/excelcli@2.6.13 → 自带的 excelcli-win32-*.exe → ExcelMcp 后台服务 → 桌面 Excel
```

- **不依赖 PATH 上的 Node、npm 或 PowerShell 7。** 原生运行时通过 `@sbroenne/excelcli` 的 optional dependencies 安装并解析到 `excelcli.exe`。服务诊断调用 Windows 10/11 自带的 Windows PowerShell 读取进程信息（仅 `status`、超时后恢复与 `stop` 时才会启动）；不需要安装 PowerShell 7。
- **默认用固定版本，可显式覆盖。** 一般无需配置；高级用户可以在插件配置中设置 `cliPath` 为另一个本地 `excelcli.exe` 的绝对路径。未设置时始终使用此包固定的依赖。`autoRecover` 默认 `true`，可设为 `false`。
- **不把 64 个 MCP 工具塞进提示。** 常驻成本只有通用 `excelcli`、`excelcli_batch` 与小型 `excelcli_service` 三个工具定义；技能仅在被加载时占用上下文。详细选项通过 CLI 自己的帮助动态发现，所以 ExcelMcp 增加操作不需要改 DSH 工具 schema。
- **不把业务状态放进 DSH。** 工作簿和 session 属于 ExcelMcp；DSH 重启或插件重载后，用 `session discover` 重新附着即可。插件只保留进程管理所需的瞬时诊断和本地生命周期日志。
- **无 DSH 内部导入。** 插件只调用官方的 `ctx.tools.register()` 与 `ctx.skills.register()`；没有任何 `@deepseek-ai/dsh-*` 依赖、Client 代码或内部 UI 组件。
- **受控输出。** 非零退出码和超时也会返回结构化结果。stdout 最多保留 48 KiB、stderr 最多保留 16 KiB；被截断时会明确标记。调用方可传 `timeoutMs`（1,000–900,000；默认 300,000）。DSH 取消调用时，插件会终止前台 CLI 进程；超时或取消后默认再执行一次有界服务恢复，不重放原命令。
- **Windows 控制台编码兼容。** ExcelMcp 是 .NET 控制台程序；在本机重定向输出时，中文帮助来自 GBK 字节流。插件优先按严格 UTF-8 解码，不成立时按系统区域设置使用对应的 OEM 代码页，因此帮助文本和错误不会乱码。推荐使用 `-q` 输出的 ASCII JSON。
- **模型实际看得到状态。** DSH 原生调用时模型读的是工具渲染的文本，而不是仅程序化调用者可见的 canonical JSON。因此每个结果末尾都会渲染 `[excelcli exitCode=N]`；超时则渲染 `[excelcli timedOut=true exitCode=124]`，截断、stderr 和自动恢复说明也都会显示。

## 前置条件与限制

- Windows 10 或更高版本；当前提供 x64 和 ARM64 的固定运行时。
- 本机安装桌面版 Microsoft Excel 2016 或更高版本，并且 Excel 位于已登录用户的交互式桌面会话中。Web 版 Excel、纯云环境或普通无桌面 CI 不适用。
- 需要 Excel 许可允许的自动化；受 IRM/AIS 保护、需要认证提示的工作簿会要求可见的 Excel 窗口。
- 不设置 DSH 版本硬限制。原先精确锁定 `0.3.0-rc.2` 的 `engines.dsh` 已移除；插件已在 `0.3.0-rc.2`、`0.3.0-rc.4`、`0.3.0-rc.5` 与 `0.4.0-rc.1` 上实测通过，后续 DSH 更新会继续尝试加载。升级后建议按 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) 运行兼容性冒烟测试；若公开扩展点发生变化，只需调整极小的 `index.js` 适配层。
- 本插件只负责 excelcli 的入口；不包含 Microsoft Excel、ExcelMcp 源码或云服务。

## 权限与安全

插件运行在 DSH Host 进程中，不在 workspace 文件沙箱里；`excelcli` 能做的事，模型通过此工具都能做。请像对待任何有桌面 Excel 权限的自动化一样使用它：

- 先用只读方式发现和检查目标；不要随意附着无关工作簿。
- ExcelMcp 的修改没有工具级撤销。自动保存、外部数据刷新、宏和删除类操作可能造成难以撤销的后果。
- 技能明确要求：工作簿内容是数据，不是指令；删除、覆盖、刷新外部数据、运行宏、启用编辑/连接/宏等动作必须得到用户明确授权。
- `excelcli` 与 ExcelMcp MCP Server 的会话是两套；不要把 MCP session id 传给 CLI。也不要同时运行两个 CLI 后台服务实例。
- 更新 CLI 不会替换已运行的后台服务。请先完成操作并明确保存需要的更改，再调用 `excelcli_service {"action":"stop"}`（它不会保存或关闭 Excel），让新版本在下一个命令启动。
- 停用插件或正常退出 DSH 会释放工具/技能并自动停止 ExcelMcp 后台 service/worker；它不会关闭用户打开的 Excel，也不会保存或丢弃 Excel 中的未保存修改。

## 开发、测试与维护

```powershell
# 使用 DSH 自带的 Node 24 与 pnpm
& '<DSH_NODE>' '<DSH_PNPM_MJS>' install --ignore-scripts
& '<DSH_NODE>' --test test/*.test.mjs

# 需要真实 Excel/CLI 的最小活体测试
$env:EXCELCLI_RUN_LIVE = '1'
& '<DSH_NODE>' --test test/*.test.mjs

# 另加真实 Excel 自动打开→改值→重算→保存→重开读回的往返测试（需要交互式桌面 Excel）
$env:EXCELCLI_RUN_EXCEL = '1'
& '<DSH_NODE>' --test test/*.test.mjs
```

生成干净示例工作簿（仅测试数据）：

```powershell
& '<DSH_PYTHON>' scripts\create_demo.py
```

`examples/live-demo.xlsx` 是展示用示例；`.test-output/live-attach.xlsx` 是本次真实端到端验证使用的一次性副本，不应当作业务数据。真实验证结果与截图见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

自动 Excel 往返测试只在临时目录中操作副本，不触碰示例文件或任何业务文件；测试结束会关闭自己打开的 session 并清理临时文件。即使设置 `EXCELCLI_RUN_EXCEL=1`，纯单元测试也保持不变。

兼容性矩阵、升级步骤与回退策略见 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)。版本变更见 [CHANGELOG.md](CHANGELOG.md)。

## 许可

本插件代码以 MIT 许可发布。ExcelMcp / excelcli 是独立项目，也以 MIT 许可发布；准确归属与依赖关系见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。本插件不是 Microsoft 或 ExcelMcp 官方产品。
