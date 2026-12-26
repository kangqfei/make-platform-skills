# Agent Public API v1 与 Service 边界

核对来源：[接口总览](https://make-agent-design-1183132516685447241.make.qfei.cn/api-reference/overview)、锁定制品的 `/agent` 生成类型和校验器。Service 代理清单的合同源为 `agent-design/docs/contracts` 提交 `5f93f007e681314611cf3600efb66ba498f9ed54`。存量项目按其锁定制品校验，请求和响应以相应制品的公开合同为准。

## 路径与操作

Service-fronted：浏览器 `/api/make/app/agent/v1/**` → Service。
Service 使用现有可信 Gateway origin：
- local preview：`make_api_origin + /api/make/agent/v1/**`；
- published：运行时 Gateway origin + `/make/agent/v1/**`。

origin 只来自可信部署配置（既有 MAKE_API_BASE_URL/MAKE_SERVER_URL 等），必须是 HTTP(S) origin，禁止用户信息、path、query、fragment。受信内部 HTTP Gateway 可用；不新增 Agent 专用域名/Token，不接受浏览器指定上游。保留项目既有 auth、Scope 与转发头 helper。

[机器可读操作清单](service-operations.json) 限定 33 个 POST 组合和 3 个 GET。POST 在资源路径上用 `X-Make-Target: MakeService.<Action>` 区分，不能只按 URL 放行所有动作。

| POST 路径（相对版本前缀） | 允许的 Action |
| --- | --- |
| /agent | GetResource、ListResources |
| /agent/input-capabilities | GetResource |
| /session | CreateResource、GetResource、ListResources |
| /session/preference | UpdateResource |
| /session/message | CreateResource、GetResource、ListResources |
| /session/message/queue | ListResources |
| /session/message/cancel | CreateResource |
| /session/message/resume | CreateResource |
| /session/message/feedback | UpdateResource |
| /session/task | GetResource、ListResources |
| /session/task/step | ListResources |
| /control-gate | ListResources、GetResource |
| /control-gate/decision | CreateResource |
| /control-gate/rollback | CreateResource |
| /control-gate/challenge | CreateResource、StatusResource |
| /control-gate/challenge/response | CreateResource |
| /oauth/launch | CreateResource |
| /oauth/complete | CreateResource |
| /session/task/stop | CreateResource |
| /session/task/steer | ListResources |
| /session/run | GetResource、ListResources |
| /session/run/answer | CreateResource |
| /session/request | GetResource |
| /content | CreateResource（multipart；公共合同允许省略操作头） |

另有 GET `/session/stream`、GET `/session/run-stream` 与 GET `/content`（metadata/download）。Agent Get 是公共只读合同，但标准入口不主动查询管理详情；其权限仍由服务端校验。Agent 管理写入、插件管理、Model、Runtime 目录和批量清理归平台控制面，普通 App 仅开放上述操作。未知方法、路径、action 返回安全拒绝，不做 wildcard 透明代理。

## 校验与范围

Service 从部署配置读取 appKey，不信任 body/query 覆盖。按精确 method/path/action allowlist 处理后，复用同版本公开 `assertAgentRequest(operation,input)` 校验请求；操作名形如 `session.message.CreateResource`（斜杠转点），不是重新实现 SDK DTO。

JSON 校验先作用于原始请求，再检查 App 范围并重建允许的常量 filter；不能先裁剪或规范化再校验，以免吞掉合同禁止的顶层或嵌套字段。保留实际版本的公开校验器允许的扩展。例如 0.4.10 的消息创建可以带 `recipients[].pluginReferences`，它仍走原消息操作和 App 鉴权。任务恢复可在现有 `/session/task` 的 `GetResource` 请求中使用 `expand: ["frozenPlugins", "pluginLoads"]`，对应信息随 Task 详情返回。

multipart 例外：`assertAgentRequest("content.CreateResource", metadata)` 只接收 `{requestId,fileName?,mediaType?}`，不传二进制 file 或 file 占位字符串；这个公开校验器已经移除了 multipart 的 file 字段。Service 另行验证恰好一个 file、大小、字段数量与重复项，再以 FormData 转发。不能套用生成类型里的 `N17Request.file:string`，也不必借用无关 Request 查询来校验 upload requestId。

Agent List 的部署范围不能靠括号拼接未经解析的 CEL 文本保证。默认 App 入口只接受省略的 `filter`、`filter: null`，或 SDK 自动生成的对象 `{ filter: { expression } }`。其中 `filter.expression` 必须等于按可信配置生成的字符串 `appKey == ${JSON.stringify(deployedAppKey)}`。Service 按部署值重建同形状的 `filter` 对象，其余 Agent 筛选明确返回 400。此限制针对 App 入口，不是声称公共 Agent 管理列表不支持 CEL。需要扩展 Agent 查询条件时，使用已有可信的完整 CEL 解析器生成 AST 后构造 AND；不可仅用 schema 字符串校验或局部括号/引号扫描冒充完整语法校验。`assertAgentRequest` 只验证 DTO，不能证明 filter 的 CEL 语法或 App 隔离；例如 `true) || true || (true` 仍可能通过 DTO 校验。Agent Get 的 appKey 必须匹配。WebChat 输入能力 source 限定 webchat；建会话限定 personal、channel/webchat、externalId:null。Session/Message/Task/Run/Content 的归属由服务端独立鉴权，不能从客户端 scope 或可见状态推断。

所有 POST（包括读取类 POST）要求恰好一个合法同源 HTTP(S) Origin，与实际 App Host 对比，拒绝缺失、重复或跨源值；不能信任浏览器的 X-Forwarded-Host。preview 在验证浏览器 App origin 后，才采用 Service 的预览凭据与可信上游 origin；published 保留经验证的 App origin。认证、Trace、转发 Host/Proto 和断开取消复用共享 helper。

query 用 Map 或无原型对象累积并逐项拒绝重复/未知键，包括 `__proto__`、`constructor`；不能先赋给普通对象后依赖 Object.entries 校验，避免原型 setter 吞键。拒绝无效编码和错误 Content-Type。按清单限制 JSON 请求及响应字节数，例如控制卡请求上限 512 KiB，响应 8 MiB；multipart 单文件上限复用 `AGENT_UPLOAD_LIMIT`，限制字段与开销。若用 multer，必须用真实 SDK 四段 requestId/fileName/mediaType/file 验证限制：已验证 files=1、fields=3、parts=5 可接收，parts=4 会误拒绝；这是该解析器配置证据，不把阈值当成通用协议常量。GET content 使用 `contentId,mode,viaType,viaId,viaView`，校验公开 DTO，不接受任意下载 URL。POST 不额外接受 query。

### 两条只读 SSE 路由

两条路由都只允许 GET，拒绝 X-Make-Target 和额外路径。清单的 `stream.query`、`stream.requiredQuery`、`stream.cursorHeader` 来自对应 OpenAPI 参数。分别校验查询和请求头，禁止按共同的 session 前缀放行。

| 路由 | 查询参数 | 续传范围和事件 |
| --- | --- | --- |
| `/session/stream` | 必填 `sessionId`，可选 `after`、`streamDeltas` | 同一会话的消息、任务、队列、门禁以及 `run.changed`。至少提供 after 或 Last-Event-ID 之一，同时提供须相同。 |
| `/session/run-stream` | 必填 `sessionId`、`runId`，可选 `after_seq` | 仅当前会话下指定运行的 `run.event`。SSE id 是 seqNo。after_seq 与 Last-Event-ID 均可省略，双游标分别原样转发，由 Context 取较大值。 |

运行流在 UI 与 Service 使用支持该操作的同版 SDK。用 `assertAgentRequest("session.run-stream.GetResource", query)` 校验查询。sessionId 为公开会话 ID，runId 是服务端已建立的运行标识，禁止使用 inboxId。after_seq 和 Last-Event-ID 分别只允许单个 1 至 19 位十进制非负整数字符串，上限 9223372036854775807。空值、符号、重复、溢出、错误编码或混入 after、streamDeltas 均返回 400。请求头单独校验，不能塞进查询对象。保留合法游标原文，不转 Number。会话流保留原有校验规则，不接收 runId 或 after_seq。

## 响应

JSON 为 `{code,msg,data,pagination?}`；成功 code 为数字 200。HTTP 状态和业务 code 分别处理，不能套普通 Service 的 data envelope、旧 bare JSON 或把“保存成功”当“任务完成”。Agent 管理列表是 page/size/total，数据面 cursor/nextCursor；入口列表按 view 使用专门响应结构。

公开错误为 `{code:number,msg:string,data:{reason:string,requestId?,currentRevision?,agentMsg?,details?}}` 等声明字段。currentRevision 可为不透明字符串或整数，不能只保留数值或转 Number；数据面的 agentMsg 按公开合同有界保留。reason 可扩展，不能闭集匹配或根据文案决定流程。保留实际 HTTP/业务状态与可展示字段；限制大小，未知 reason 仍保留状态，不自动映射 502。仅输出经审查的公开字段，内部 details/诊断不能原样泄露。HTML、重定向或畸形响应变安全 Service 错误；认证边界的非 JSON 401/403仍保留认证状态。

两条 SSE 路由均返回 `text/event-stream`，GET content download 是字节；保留 Content-Type、Content-Disposition、Cache-Control、Retry-After、X-Request-ID、WWW-Authenticate 等需要的响应头，移除逐跳头。SSE 禁缓冲、禁代理转换，及时 flush；开始响应后遇错关闭流，不追加 JSON。下游断开取消上游并释放资源。

本协议不要求旧私有 API 的版本响应头、分片上传或 responses 路由。不要为旧错误结构在宿主增加兼容层。

## 代理清单校验

在 Skill 根目录运行 `node scripts/check-service-operations.mjs`，检查四个合同文件摘要、来源、操作、大小限制和透传头。加 `--print` 从随包合同的 `x-make-app-proxy: true` 重新生成清单。也可传入 Service 导出的同格式 JSON 路径逐项比较。清单不证明运行时路由，仍需逐项执行真实 handler。使用 `actions` 按操作限制请求与响应，`capabilityHeader` 表示合同声明了能力协商。列表、详情和 SSE 只影响读取投影，只有消息创建绑定任务能力。

- POST 按 method、精确路径、唯一 X-Make-Target 三者匹配，重建合同指定的目标头。GET 按完整路径匹配，不传 X-Make-Target。保留上文 multipart 省略目标头的例外。浏览器 GET launch、callback 留给既定受信跳转与回调入口。App 代理拒绝 GET OAuth、其他 OAuth 路径、重复或不匹配的动作，禁止通配和平台管理接口。
- 逐项走当前 App 登录态、同源校验、应用归属和同版 SDK 请求校验。服务端核对当前用户与目标会话、任务、控制卡的关系。回跳后由 SDK 获权回查，不能把回跳或授权完成当作业务成功。沿用上文两种环境的可信上游和公开错误边界。
- UI → Service → Gateway 对 JSON、上传、下载和 SSE 保留 SDK 实际发送的 X-Make-Agent-Capabilities。正式 0.4.10 不发送该头，支持完整运行流的候选应声明 control-gate-v1、plugin-package-v1、external-authorization-v1。允许 SDK 按合同覆盖，未带该头时代理不补发。校验单值头及列表格式，拒绝重复头。响应保留实际返回的能力头、Retry-After、X-Request-ID、Content-Type、Content-Disposition、Cache-Control 和 WWW-Authenticate。清单的 headers 是需专项核验的透传项，认证和追踪仍走共享 helper。
- N24 使用 sessionId、可选 taskId、size 和 cursor。逐页保留 data.segments 与 nextCursor。按 taskId、generation、runId 区分分段，保留 afterGateId、anchorMessageId 和 steps。切会话或改变筛选时重新分页。cursor 为不透明值，不能作 SSE 序号。重复游标、缺页或失败须可见，不能把未取完的记录当完整结果。
- 断流后由 SDK 从已消费的持久位置续订。按上表分别保留两条流的游标。运行流不能推进会话位置。保留未知扩展帧供 SDK 跳过，心跳、临时 delta、授权回跳及步骤分页都不得推进持久位置。保留 Retry-After，已开始 SSE 的响应断开时关闭流并取消上游。宿主不得二次重连或重放未知结果的写入。

隔离验收分别抓取本地预览与已发布 Beta 的真实请求。对照 36 项清单逐项核验同版 SDK 支持与拒绝的组合。所有版本均须验证未授权用户与跨 App 拒绝、缺能力头的旧客户端、两标签独立协商、断流续订、未知事件、超出安全整数的持久位置、429、错误返回和同名多件逐个 multipart 上传下载。完整候选还须验证全部 36 项允许组合、控制卡决定与回跳、N24 多页和运行流。记录版本、请求 ID 和断言结果，禁止记录授权材料。
