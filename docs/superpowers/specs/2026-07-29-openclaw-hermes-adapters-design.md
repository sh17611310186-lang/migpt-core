# OpenClaw 与 Hermes 双适配器设计

## 1. 背景

`migpt-claw` 当前既包含小米账号认证、MiNA/MIoT 设备控制和消息轮询，也包含 OpenClaw Channel 注册、配置解析、消息上下文构造和回复分发。小米能力本身与 OpenClaw 无关，但框架逻辑和设备逻辑在 `src/channel.ts`、全局 `MiService`、`MiMessage`、`MiSpeaker` 单例中交织，导致以下问题：

- 无法直接接入 Hermes Agent 或其他 Agent 宿主。
- 多账户、多设备共享可变单例，初始化状态、目标设备和消息游标可能互相覆盖。
- OpenClaw 配置结构向下渗透到发送、轮询和设备控制层。
- 音量 skill、主动发送和会话入站使用不同的调用路径，难以保证行为一致。
- 默认音箱提示词可能声称内容已发送到其他渠道，即使实际没有执行发送动作。

本设计将项目改造成共享 TypeScript 小米核心，并在同一仓库、同一发布物中提供 OpenClaw 与 Hermes 两个原生适配器。

## 2. 目标

1. 保留现有 OpenClaw Channel 的安装和使用方式，已有配置无需强制迁移。
2. 增加 Hermes 原生 Gateway 平台插件，让小爱音箱获得 Hermes 的会话持久化、skills、工具、命令和审批能力。
3. 小米认证、设备轮询、消息去重、TTS 和音量控制只保留一份 TypeScript 实现。
4. 每个账户和设备使用独立运行实例，支持并发运行且状态互不污染。
5. 用稳定接口隔离宿主框架，使后续增加其他 Agent adapter 不需要修改小米核心。
6. 为核心行为、适配器映射和 Hermes Worker 协议增加自动化测试。

## 3. 非目标

- 不重写小米协议为 Python。
- 不在本阶段支持 OpenClaw 与 Hermes 同时消费同一台音箱；同一设备一次只允许一个宿主持有。
- 不自建聊天历史或 Agent memory；会话历史由 OpenClaw 或 Hermes 管理。
- 不实现通用 Web 管理界面。
- 不保证所有小爱音箱型号的 MiNA/MIoT 兼容性。
- 不自动修改用户的 `~/.openclaw` 或 `~/.hermes` 配置。

## 4. 架构决策

采用“TypeScript 核心 + OpenClaw TypeScript adapter + Hermes Python platform plugin + Node Worker”的结构。

```mermaid
flowchart LR
  Speaker["小爱音箱"] <--> Core["MiGPT Core"]
  Core <--> OpenClaw["OpenClaw Adapter"]
  Core <--> Worker["Hermes Node Worker"]
  Worker <--> Plugin["Hermes Python Plugin"]
  Plugin <--> Gateway["Hermes Gateway / AIAgent"]
```

Hermes 的 Gateway adapter 是 Python 接口，而现有小米实现是 TypeScript。Hermes plugin 启动发布物中的 Node Worker，通过标准输入输出上的 NDJSON 协议通信。这样既保留 Hermes 原生平台能力，又避免复制小米协议实现或开放本地网络端口。

不采用 TypeScript 直接调用 Hermes OpenAI-compatible API 的方案，因为它会绕过部分 Gateway 平台语义，降低命令、审批、主动投递和平台级会话能力。不采用 Python 重写方案，因为双实现会放大认证和设备兼容风险。

## 5. 组件边界

### 5.1 小米核心

核心不导入 `openclaw/plugin-sdk`，也不导入 Hermes 模块。核心由以下组件组成：

- `MiDeviceSession`：持有单个账户、单台设备的 MiNA/MIoT 服务和生命周期。
- `MiMessagePoller`：轮询对话、维护游标、生成稳定消息 ID，并负责去重。
- `MiSpeakerController`：串行化 TTS、音频 URL 和音量操作。
- `MiGateway`：管理多个 `MiDeviceSession`，提供启动、停止、发送和状态查询。
- `SpeechPolicy`：构造音箱场景提示、清理不适合 TTS 的格式并进行自然分块。
- `RetryPolicy`：对可恢复网络错误执行可取消的指数退避和抖动。

核心公开稳定契约：

```ts
export interface MiInboundMessage {
  id: string;
  accountId: string;
  deviceId: string;
  deviceName: string;
  text: string;
  timestamp: number;
}

export interface MiHostAdapter {
  deliverInbound(message: MiInboundMessage): Promise<void>;
}

export interface MiDeviceHandle {
  start(signal: AbortSignal): Promise<void>;
  playText(text: string): Promise<void>;
  playAudio(url: string): Promise<void>;
  getVolume(): Promise<number | undefined>;
  setVolume(volume: number): Promise<void>;
  getStatus(): MiDeviceStatus;
}
```

宿主 adapter 接收入站事件并负责调用自己的 Agent。Agent 返回结果后，由 adapter 调用对应 `MiDeviceHandle`。核心不保存 Agent 对话历史。

### 5.2 OpenClaw adapter

OpenClaw adapter 负责：

- 注册 Channel、onboarding、outbound 和状态接口。
- 把 `channels.migpt` 配置映射为宿主无关的 `MiGPTConfig`。
- 把 `MiInboundMessage` 转换成 OpenClaw inbound context。
- 把 OpenClaw 回复交给对应设备的 `MiSpeakerController`。
- 注册或保留 OpenClaw 音量工具，但工具调用共享核心设备句柄。

OpenClaw adapter 不直接访问 MiNA、MIoT 或全局设备单例。原来的公共导出保留兼容别名；新增核心 API 通过 `index.ts` 集中导出。

### 5.3 Hermes plugin

Hermes 侧提供一个可安装的 Python plugin，使用官方 plugin API 注册：

- `migpt` Gateway platform。
- `migpt_set_volume` 和 `migpt_get_volume` 工具。
- `migpt:speaker-guidelines` skill。
- `/migpt-status` 状态命令。

Platform adapter 的 `connect()` 启动 Node Worker；`disconnect()` 发送关闭指令并等待子进程退出；`send()` 将 Hermes 回复发给指定设备。Worker 发来的入站消息转换为 Hermes `MessageEvent`，再调用平台基类的 `handle_message()`，由 Hermes Gateway 处理鉴权、会话和 Agent 生命周期。

入站 `MessageEvent` 设置只对本轮生效的 `channel_prompt`，提供设备身份和简短播报规则；提示不写入会话 transcript，避免长会话不断累积相同规范。更完整的 `migpt:speaker-guidelines` skill 保持按需加载。

插件进程内保存活动 adapter 的弱引用，音量工具通过活动 adapter 向 Worker 发控制请求。工具参数允许指定设备；只有一个活动设备时可以省略，多设备时必须显式指定。没有活动 Gateway 或目标设备不明确时，工具返回结构化错误，不隐式初始化另一套小米会话。

### 5.4 Hermes Node Worker

Worker 是无交互的长驻 Node 进程，职责仅限于：

- 从 Hermes plugin 接收已验证的配置。
- 创建和关闭 `MiGateway`。
- 向 Python plugin 推送入站消息和状态事件。
- 执行播放、音量和状态查询命令。
- 将日志写到标准错误，确保标准输出只包含协议消息。

## 6. Hermes Worker 协议

协议采用逐行 JSON。每条消息都包含 `version`、`type` 和 `requestId`；异步事件使用 `eventId`。首版协议版本为 `1`。

Python 到 Worker：

- `initialize`：传入规范化后的账户和设备配置。
- `start`：开始设备轮询。
- `play_text`：向指定账户和设备播报文本。
- `play_audio`：播放音频 URL。
- `get_volume`、`set_volume`：查询或设置音量。
- `get_status`：查询设备状态。
- `shutdown`：停止轮询并释放资源。

Worker 到 Python：

- `ready`：初始化成功并包含协议能力。
- `inbound_message`：规范化后的用户消息。
- `status_changed`：设备连接状态变化。
- `response`：与 `requestId` 对应的成功结果。
- `error`：包含稳定错误码、可读信息和 `retryable` 标志。

未知协议版本或消息类型必须返回错误，不能静默忽略。所有请求有超时；进程退出时，未完成请求统一失败。密码、passToken、serviceToken 和原始登录响应不得出现在协议错误或日志中。

## 7. 配置模型

核心定义 `MiGPTConfig`、`MiAccountConfig` 和 `MiDeviceConfig`。OpenClaw 和 Hermes 各自从原生配置格式映射到该模型，字段语义保持一致：

- 账号：`userId`、`password`、`passToken`。
- 设备：名称、可选 ID、控制方式。
- 轮询：heartbeat、请求超时、重试上限。
- 播报：启动提示、接收提示、音量、文本分块上限。
- 行为：debug、systemPrompt、allowFrom。

配置验证在启动网络请求之前完成，返回字段路径明确的错误。OpenClaw 继续接受现有默认账户和 `accounts` 结构；Hermes 使用 plugin platform config。文档给出两套配置示例，但不复制真实凭证。

## 8. 消息和会话数据流

### 8.1 入站

1. 每个 `MiDeviceSession` 独立轮询小米对话记录。
2. Poller 依据小米记录字段构造稳定 ID；缺少服务端 ID 时使用账户、设备、时间和查询文本的哈希。
3. 首次启动只建立游标，不回复历史消息；运行中按时间顺序投递新消息。
4. Adapter 使用 `accountId + deviceId` 生成稳定宿主会话键。
5. OpenClaw 或 Hermes 处理完整会话上下文。
6. 最终可播报文本进入设备专属播放队列。

### 8.2 出站

1. 宿主通过稳定设备目标查找 `MiDeviceHandle`。
2. `SpeechPolicy` 清理 Markdown 控制符、不可播报 URL 和代码块。
3. 文本按照中文标点、换行、英文单词边界依次分块，最后才硬切分。
4. 同一设备串行播放，不同设备允许并发。
5. 任何失败都返回给宿主；不伪造 message ID 或宣称未发生的跨渠道动作。

### 8.3 长会话与 skills

OpenClaw 和 Hermes 分别管理自己的历史、压缩和 memory。MiGPT 只提供稳定会话键和音箱场景的短期元数据，不能把完整历史重复拼接到每条用户消息中。

默认音箱提示通过宿主的临时上下文注入，只要求回复简短、口语化和适合播报，不持久化为聊天历史。对无法播报的内容，Agent 只能说明“当前不适合通过音箱完整播报”；只有宿主工具实际完成其他渠道发送后，才可说明已发送。

Hermes skill 由 Hermes 按需加载，不在每轮强制注入。音量属于有副作用的设备能力，使用注册 tool 实现；skill 只描述何时调用工具、参数范围和失败处理。OpenClaw skill 调用同一核心方法。

## 9. 并发、生命周期和恢复

- `MiGateway` 以 `accountId:deviceId` 为键保存 session，禁止重复占用。
- Session 启动前在用户缓存目录原子创建包含宿主、进程 ID 和启动时间的设备所有权锁。同一设备被另一进程持有时启动失败；进程不存在的陈旧锁可在验证后回收。
- 每个 session 拥有独立 AbortController、Poller、播放队列和重试状态。
- 临时网络错误使用带抖动的指数退避，等待过程响应取消信号。
- 凭证无效、验证码要求和设备不存在属于终止错误，停止该设备并给出可操作状态。
- 单设备失败不停止同账户其他设备。
- Worker 异常退出时，Hermes adapter 将平台标记为断开；可执行有限次数重启，连续失败后停止自动重启。
- 正常关闭顺序为：停止接收入站、取消轮询、等待当前播放的短超时、关闭小米会话、退出 Worker。

## 10. 安全和日志

- 日志只记录账户别名、设备名称、错误码和必要状态，不记录 userId、密码、passToken、serviceToken 或完整响应。
- 小米登录缓存继续位于用户目录并使用仅用户可读写权限；仓库和发布包不包含缓存。
- Worker 使用 stdio，不监听 TCP 端口。
- Hermes 的用户鉴权和 allowlist 由 Gateway 处理；核心不会绕过宿主鉴权主动执行用户消息。
- URL 播放沿用 MiNA 能力，但对协议、长度和空值做验证。

## 11. 包结构和发布

预期结构如下，具体文件拆分可在实施计划中细化：

```text
src/
  core/
  adapters/openclaw/
  workers/hermes.ts
hermes-plugin/
  plugin.yaml
  __init__.py
  adapter.py
  protocol.py
  skills/speaker-guidelines/SKILL.md
skills/
  migpt-volume/
index.ts
```

`tsup` 同时构建插件入口和 Hermes Worker。`npm pack` 必须包含 Worker、Hermes plugin、skills、声明文件和元数据。README 分别说明 OpenClaw 安装和 Hermes plugin 安装，不在安装脚本中隐式改写宿主配置。

## 12. 兼容和迁移

- 保持 `migpt` Channel ID、目标格式和 `channels.migpt` 配置路径。
- 保留 `MiService`、`MiMessage`、`MiSpeaker` 公共导出一版，内部改成只服务旧 API 的单设备兼容门面并标记废弃；OpenClaw、Hermes 和新增代码均不得使用该门面。
- 旧配置映射到默认账户和设备 session，不要求用户立即改配置。
- 行为变化会记录在 README：多设备隔离、稳定消息 ID、真实的长内容提示和更安全日志。

## 13. 测试策略

TypeScript 测试覆盖：

- OpenClaw 配置到核心配置的兼容映射。
- 两账户、两设备状态隔离。
- 首次游标、新消息顺序、重复消息和重启场景。
- TTS 分块、Markdown 清理和设备播放队列。
- 可取消退避、终止错误和临时错误。
- 跨进程设备锁的获取、冲突、释放和陈旧锁恢复。
- Hermes Worker 请求、响应、超时、未知消息和异常退出。

Python 测试覆盖：

- Hermes `MessageEvent` 映射和稳定 session source。
- 临时 `channel_prompt` 不进入持久化历史。
- Worker 启动、ready 握手、请求关联和关闭。
- 音量工具在单设备默认、多设备显式目标、目标不明确和无 Gateway 时的结果。
- 子进程错误、协议错误和有限重启。

集成测试使用假 MiNA/MIoT 和假宿主，不访问真实小米账号。最终验证包含 TypeScript 构建、全部自动化测试和 `npm pack` 内容检查。真实设备测试作为人工验证步骤，不进入默认 CI。

## 14. 验收标准

1. 现有 OpenClaw 示例配置可以构建并启动迁移后的 Channel。
2. Hermes 能发现 `migpt` 平台，接收模拟音箱消息并在同一 Hermes session 中连续对话。
3. Hermes 能通过工具读取和设置当前音箱音量。
4. 两台模拟设备并发运行时，消息游标、播放目标和状态互不串线。
5. Worker 或单设备失败不会导致其他设备停止。
6. 日志和协议输出中不出现配置的凭证值。
7. 构建、测试和打包命令全部通过，发布包同时包含 OpenClaw 和 Hermes 适配器。
