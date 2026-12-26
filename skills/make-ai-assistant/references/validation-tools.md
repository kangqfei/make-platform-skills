# 可移植验证工具

命令从本 Skill 实际安装目录执行。`<consumer-workspace>` 是安装正式 SDK 的消费工作区。工具不读取业务凭据、不访问真实 Gateway、不依赖参考 App。

## TypeScript 编译器 API

App 保留既有编译器和构建命令。审计及文档示例按能力依次检查消费工作区的 `typescript`、官方兼容包 `@typescript/typescript6`、官方 TypeScript 制品的 `typescript-compiler-api` 别名；不只看版本号。TypeScript 7 原生入口缺少旧 API 时继续寻找兼容入口。

项目可使用现有包管理器，仅为开发工具安装正式兼容包并核对实际解析结果；不替换主编译器、不增加生产依赖。也可使用精确版本别名 `typescript-compiler-api: npm:typescript@6.0.3`，或显式提供已有工具工作区：

```bash
node scripts/audit-make-ai-assistant-project.mjs "<project-root>" --expected-package-version=0.4.10 --compiler-workspace="<tooling-workspace>"
node scripts/verify-host-example.mjs "<consumer-workspace>" --compiler-workspace="<tooling-workspace>"
```

审计新项目使用上例的版本。审计存量项目时，将 `--expected-package-version` 设为锁文件中的实际版本。执行 [MakeDesign 手机主题验收](package-integration.md#makedesign-手机主题制品验收) 时，为 `verify-agent-ui.mjs` 追加 `--verify-makedesign-theme`，验证已启用的公开底色和品牌色接口。

省略参数时按消费工作区的 Node 依赖规则解析，不主动扫描全局安装或开发者私有目录。显式工具工作区必须存在；缺少能力时返回 `compiler_api_unavailable`，不改用消费工作区兜底。纯 Service 的生产依赖预检仍不强制安装解析器；无法证明纯类型引用时不能豁免运行时依赖。

示例检查用兼容 API 验证消费工作区实际 SDK/React 类型，不替代 App 自身的 TypeScript 7 检查和构建。复制工具到 App 时保留 `load-agent-compiler.mjs` 和 `load-typescript-compiler.mjs`，审计器另需 `react-component-contract.mjs`。日志中的安装包版本来自 manifest，API 自报版本单独标记，不以其中一个代替另一个。维护者执行 `test-load-agent-compiler.mjs` 和 `test-audit-make-ai-assistant-project.mjs`，覆盖完整 API、原生入口、兼容入口、能力缺失和显式工具工作区。认证与错误出口审计的独立随包工具配置分别见关联 Skill，不因 Agent 审计通过而省略它们。

## SDK 终态失败通知

```bash
node scripts/verify-agent-terminal-notice.mjs "<consumer-workspace>"
```

需要机器可读报告时追加 `--report="<json-file>"`；SDK 自身可能输出诊断日志，不直接把整个标准输出当作 JSON。

通过真实公开 `createAgentClient` / `AgentSessionController` 和隔离传输夹具验证 JSON HTTP/网络/业务/协议失败及重试成功、SSE 拒绝/协议错误、下载响应/正文失败、并发相同操作、游标快照/重订阅恢复、写入未知结果的回执 404/403。每次网络尝试分配独立测试 Trace 标识，通过公开 `CallOptions.onAttemptFailure` 登记闭包，检查通知次数、终态时机和请求归属。成功重试/恢复保持静默，不凭 `onDiagnostic.operation` 猜测最近请求。全部场景逐项执行并汇总，任一失败返回非零；不添加已知缺陷豁免。

同时验证 JSON／SSE／下载主动取消不通知，流连接与读取超时以 `AI_REQUEST_TIMEOUT` 终止并通知，以及服务端同名 `AI_CLIENT_ABORTED` 仍按失败通知；不能仅按错误码字符串推断用户取消。

夹具证明 SDK 通知合同，不证明宿主真实 Header/Span。宿主按 `make-app-auth` / `make-app-observability` 提供认证字节桥、每次网络尝试的 Trace、安全日志、取消和 reader 释放，每个 Span 只收束一次。SDK 负责协议/业务错误、唯一重试与恢复决策，执行最终有效尝试登记的失败通知。宿主不重复解析 JSON/SSE、不按 operation 全局关联、不重放写入来补漏。该公开回调是失败通知，不是成功或主动取消都应触发的通用结束回调。

原 `verify-agent-package.mjs` 检查发现范围、DTO 和未知写入恢复；通过不代表终态通知通过，两项都要执行。

## 公开 UI 夹具

```bash
node scripts/verify-agent-ui.mjs "<consumer-workspace-with-jsdom>"
```

使用该工作区的正式 SDK、React、React DOM 和开发测试依赖 `jsdom`（CI 为 29.1.1），不向 App 生产依赖增加 DOM 模拟器。夹具兼容 SDK 支持的 React 18.2 与 19，CI 分别使用正式依赖执行，不要求宿主升级 React。`scripts/fixtures/agent-ui/question.json` 随 Skill 分发；公开 `AgentChatPanel` 使用公开快照作为视图输入，实际控件与草稿存储来自包，不导入内部组件或复制状态机。

按可访问标签/角色操作日期、日期时间确认/取消、秒编辑和日期范围起点边界；检查非敏感草稿同身份恢复、用户/租户/App/Agent/Session/问题隔离、密码及显式敏感值不落 sessionStorage、关闭题面清理草稿。DOM 未处理错误也会使验证失败。示例 schema 的日期控件扩展只测试既有渲染，不授权宿主改写服务端题面；普通 `format: date-time` 不保证渲染同一控件。可追加 `--report="<json-file>"` 保存报告。

DOM 模拟不证明真实弹窗定位、原生交互、焦点/滚动几何或手机布局。真实 App 仍需桌面/手机浏览器验收，未覆盖项单列记录。

## 新项目默认合同

安装正式 0.4.10 后，从本 Skill 根目录执行与公开 CI 相同的命令。检查发布包的版本与文件摘要，验证 25 项合法请求及其额外字段拒绝，另验证 11 项扩展请求被拒绝。

```bash
node scripts/verify-agent-default-contract.mjs "<consumer-workspace>"
```

此检查使用公开 SDK 和隔离 Gateway 夹具，覆盖空输入能力、文档处理状态、普通发送与显式 Skill 引用、运行中任务的详情补读和 400 回退。存量项目运行与锁定版本匹配的验证；基础 SDK、终态通知与 UI 继续分别检查。

## 门禁结果与包问题

分别记录静态审计、基础 SDK、终态通知、公开 UI、宿主自身类型/测试/构建及认证/Trace 检查。包合同失败时保留非零结果，报告版本、场景和最小复现给维护者；不降低断言、不增加宿主补丁、不改已安装包。正式修复版本发布后用相同夹具重验，再调整安装基线。

## 运行流制品联验

公开 CI 从固定公开合同离线重建 33 个 POST 组合和 3 个 GET，另用公开 npm 正式包验证实际能力。离线清单通过不能代替候选实包检查。

测试通道显式选择获准的 beta 精确版本。先从独立发布记录核对版本和压缩包 SHA-256，再在隔离工作区用该压缩包安装。UI 和 Service 分别运行下列命令，使用同一份获准摘要，禁止从待测文件自动生成预期值。本地构建只能作为候选功能证据，不能据此认定 beta 或正式发布。

```bash
node scripts/verify-agent-default-contract.mjs "<candidate-workspace>" --run-stream "$EXACT_VERSION" "$ABSOLUTE_TGZ" "$APPROVED_SHA256"
```

命令在导入前检查压缩包 SHA-256、包名、精确版本与已安装文件树。该模式逐项验证 36 项合法请求和额外字段拒绝，检查能力头和步骤翻页。要求普通发送和显式引用都携带 clientMsgId 与 idempotentAttach，逐项核验运行流的路径、查询、Last-Event-ID、断流去重、终态和取消。缺证或失败时保留非零退出码，禁止自动切回正式模式。模拟传输通过后，仍需对实际 Service 分别测首帧、断流和上游取消。

正式发布 0.4.11 后，先从公开 registry 独立核验 tarball 与 dist.integrity，复用候选命令对正式字节执行完整检查。再同步更新 `agent-distribution.mjs` 中的发布版本和文件树摘要、CI 精确版本及接入文档。文件树按包内相对路径排序，使用正斜线。对每个文件取 SHA-256，计算紧凑 JSON 数组 `[[路径, 摘要], ...]` 的 UTF-8 字节 SHA-256，排除安装生成的 node_modules。切换后公开 CI 必须在同一步精确安装正式 0.4.11 并执行下列命令，核验 36 项、消息身份与运行流。存量锁定版本仍独立验证。

```bash
node scripts/verify-agent-default-contract.mjs "<consumer-workspace>" --run-stream
```

单独的 `--run-stream` 仅适用于已切换并核准文件树的正式 0.4.11。在此之前会拒绝。候选联验始终使用前述三项制品参数。即使省略标志，已核准的正式 0.4.11 也不能降级到旧合同。
