# MiGPT Core 独立项目设计

## 1. 背景

`migpt-claw` 已经实现共享的 TypeScript 小米设备核心、OpenClaw Channel 和 Hermes Gateway 插件，但项目名称、默认入口、目录结构和发布说明仍以 OpenClaw 为中心。核心代码因此存在以下结构问题：

- 包根入口同时承担 OpenClaw 插件注册和公共库导出，宿主边界不明确。
- `src/mi`、`src/hermes` 和顶层 OpenClaw 兼容文件按历史演进分布，无法从目录直接判断依赖方向。
- Python Hermes 插件、两个宿主的 skills 和构建入口没有统一归入适配器边界。
- 兼容门面与新实例化核心并列，容易被新代码误用。
- 包名 `migpt-claw` 暗示只支持 OpenClaw，与双适配器能力不符。

本设计把当前 `main` 中已完成的双适配器成果复制为独立项目 `migpt-core`，并在新项目中完成面向端口与适配器的目录重构。原 `migpt-claw` 项目不承担新架构的运行代码修改。

## 2. 目标

1. 在 `/Users/gg-bang/Documents/workspace/shihang/migpt-core` 创建独立 Git 项目。
2. 保留当前 `migpt-claw/main` 的提交历史和全部已验证功能，但移除指向源项目的 Git remote。
3. 将 npm 包、文档和构建产物统一命名为 `migpt-core`。
4. 让包根入口只公开宿主无关核心 API，OpenClaw、Hermes 和 Xiaomi 高级接口使用明确子入口。
5. 让核心层不依赖 OpenClaw SDK、Hermes Worker 或 Python 插件。
6. 保留 OpenClaw `migpt` Channel ID 和现有配置路径，避免无收益的用户配置迁移。
7. 保留旧 `MiService`、`MiMessage`、`MiSpeaker` API 作为显式兼容入口，但禁止新代码依赖。
8. 更新测试、构建、打包和文档，使新目录可以独立开发和发布。

## 3. 非目标

- 不改变小米登录、MiNA、MIoT 或音箱固件兼容策略。
- 不重写 Hermes Python 插件为 TypeScript。
- 不拆成多个 npm 包，也不引入 workspace、Turborepo 或新的运行时依赖。
- 不修改用户的 OpenClaw、Hermes 或小米配置文件。
- 不推送远端仓库，不执行联网依赖安装或 `npm audit`。
- 不删除或重写原 `migpt-claw` 项目。

## 4. 方案选择

采用“单 npm 包、多稳定入口”的方案。

简单复制改名无法解决默认入口和目录耦合；多包 monorepo 虽然边界更强，但会为当前规模引入版本同步、跨包构建和 Python 插件定位成本。单包多入口可以保持一个发布物，同时让每个宿主只加载自己的适配器。

## 5. 目标目录结构

```text
migpt-core/
├── entries/
│   ├── openclaw.ts
│   └── hermes-worker.ts
├── src/
│   ├── index.ts
│   ├── core/
│   ├── integrations/
│   │   └── xiaomi/
│   ├── adapters/
│   │   ├── openclaw/
│   │   └── hermes/
│   ├── compatibility/
│   │   └── openclaw-v1/
│   └── shared/
├── plugins/
│   └── hermes/
│       ├── plugin.yaml
│       ├── __init__.py
│       ├── adapter.py
│       ├── protocol.py
│       ├── skills/
│       └── tests/
├── skills/
│   └── openclaw/
│       └── migpt-volume/
├── tests/
│   ├── architecture/
│   ├── core/
│   ├── integrations/
│   ├── adapters/
│   ├── integration/
│   ├── security/
│   └── smoke/
├── openclaw.plugin.json
├── package.json
└── README.md
```

## 6. 组件边界

### 6.1 Core

`src/core` 保留配置规范化、设备锁、设备会话、消息轮询、重试、播报策略、服务控制和多设备 Gateway。它只依赖 Node 标准库、`src/shared` 和通过构造参数传入的接口。

核心不导入以下路径：

- `openclaw/plugin-sdk`
- `src/adapters/openclaw`
- `src/adapters/hermes`
- `plugins/hermes`
- `src/compatibility`

`MiGateway`、`MiDeviceSession`、`MiMessagePoller`、核心配置类型和宿主端口是根入口的主要公共 API。

### 6.2 Xiaomi integration

`src/integrations/xiaomi` 承担小米 Passport、MiNA、MIoT、签名、HTTP 和小米响应解析。它实现核心的设备服务工厂，但不了解 OpenClaw 或 Hermes。

原 `src/mi` 全部迁入该目录。只服务小米协议的 `codec`、`debug`、`http` 和 `parse` 同时迁入；跨领域使用的哈希和文件系统工具迁入 `src/shared`。

### 6.3 OpenClaw adapter

`src/adapters/openclaw` 包含：

- 插件配置映射与 onboarding。
- OpenClaw runtime 引用。
- Channel 生命周期、入站上下文和 outbound。
- 多账户 Gateway manager。
- 音量工具注册。

`entries/openclaw.ts` 是唯一执行 OpenClaw 插件注册的入口。包根 `src/index.ts` 不导入该入口，因此把 `migpt-core` 当普通库加载时不会要求存在 OpenClaw SDK。

OpenClaw 插件 ID 改为 `migpt-core`，Channel ID 和 `channels.migpt` 配置路径继续使用 `migpt`。

### 6.4 Hermes adapter

`src/adapters/hermes` 包含版本化 NDJSON 协议、Worker runtime 和 stdio runner。`entries/hermes-worker.ts` 只负责启动 runner，并构建为可执行文件。

Python 插件整体迁入 `plugins/hermes`。插件继续通过 stdio 管理 Node Worker，不监听网络端口；Worker 路径解析必须以新包目录和新构建入口为准。

### 6.5 Compatibility

原 `MiService`、`MiMessage`、`MiSpeaker` 及相关旧类型迁入 `src/compatibility/openclaw-v1`。兼容实现可以依赖核心和 Xiaomi integration，但核心、两个适配器和新入口不得反向依赖兼容目录。

兼容 API 只通过 `migpt-core/compatibility` 子路径导出，不再污染包根入口。

## 7. 公共入口与发布契约

`package.json` 使用以下逻辑入口：

| 导入路径 | 职责 |
| --- | --- |
| `migpt-core` | 稳定、宿主无关的核心 API |
| `migpt-core/xiaomi` | MiNA、MIoT 和小米高级接口 |
| `migpt-core/openclaw` | OpenClaw 插件及适配器 API |
| `migpt-core/hermes` | Hermes Worker 协议类型和 runner API |
| `migpt-core/compatibility` | 旧版 OpenClaw 门面 |

OpenClaw 的 `extensions` 指向构建后的 `dist/entries/openclaw.js`。命令行 `migpt-hermes-worker` 指向 `dist/entries/hermes-worker.js`。

发布包必须包含：

- `dist/`
- `plugins/hermes/*.py`
- `plugins/hermes/plugin.yaml`
- `plugins/hermes/skills/`
- `skills/openclaw/`
- `openclaw.plugin.json`
- `README.md` 和 `LICENSE`

发布包不得包含测试、缓存、`.env`、`.migpt`、`.mi*.json`、`node_modules` 或 Python bytecode。

## 8. 迁移映射

| 原路径 | 新路径 |
| --- | --- |
| `index.ts` | `entries/openclaw.ts` 与 `src/index.ts` |
| `hermes-worker.ts` | `entries/hermes-worker.ts` |
| `src/core/*` | `src/core/*` |
| `src/mi/*` | `src/integrations/xiaomi/*` |
| `src/hermes/*` | `src/adapters/hermes/*` |
| `src/config.ts` | `src/adapters/openclaw/config.ts` |
| `src/runtime.ts` | `src/adapters/openclaw/runtime.ts` |
| `src/onboarding.ts` | `src/adapters/openclaw/onboarding.ts` |
| `src/channel.ts`、`src/outbound.ts` | 删除包装层，改用 OpenClaw 子入口 |
| `src/service.ts`、`src/message.ts`、`src/speaker.ts` | `src/compatibility/openclaw-v1/*` |
| `src/types.ts` | 按核心、OpenClaw 和兼容入口拆分 |
| `src/utils/*` | 按 Xiaomi 专用或 shared 职责迁移 |
| `hermes-plugin/*` | `plugins/hermes/*` |
| `skills/migpt-volume/*` | `skills/openclaw/migpt-volume/*` |

测试目录同步镜像新的所有权边界，测试语义不因移动而改变。

## 9. 数据流和运行行为

运行行为保持不变：

1. 宿主适配器把自身配置映射为 `MiAccountConfig`。
2. `MiGateway` 为每个账户和设备创建独立 session。
3. Xiaomi integration 登录并创建 MiNA/MIoT 客户端。
4. Poller 生成稳定入站消息并通过 `MiHostAdapter` 投递给宿主。
5. 宿主处理对话历史、skills 和 Agent 调用。
6. 回复通过同一设备 session 的串行播放队列播报。
7. OpenClaw 与 Hermes 继续使用跨进程设备锁，禁止同时消费同一台音箱。

目录重构不得改变协议版本、配置默认值、会话键、消息 ID、设备目标或错误码。

## 10. 错误、安全和长对话策略

- 继续使用稳定公开错误码，不把原始异常、HTTP 响应或凭据发送给宿主。
- 密码、PassToken、serviceToken、ssecurity、userId、Cookie 和授权头继续递归脱敏。
- 缓存目录权限保持 `0700`，文件权限保持 `0600`。
- Hermes Worker 标准输出只允许 NDJSON 协议；日志只写标准错误。
- 核心不保存 Agent 历史，只发送稳定会话标识和当前设备元数据。
- 音箱规则通过宿主临时上下文和按需 skill 提供，不在长对话中重复累积。

## 11. 测试策略

迁移前先增加会失败的架构契约测试，约束以下行为：

1. `package.json` 的名称、exports、OpenClaw extension 和 Worker bin 使用 `migpt-core` 新入口。
2. `src/core` 不导入宿主适配器、兼容层或 OpenClaw SDK。
3. 包根入口不导入 OpenClaw SDK，不执行宿主注册。
4. 打包结果包含两个适配器及 skills，不包含测试和敏感缓存。
5. Python Hermes 插件能解析新 Worker 路径并完成协议握手。

随后迁移现有测试并保持以下验证全部通过：

- TypeScript 单元、集成、安全和打包测试。
- Python Hermes plugin 测试。
- ESM 构建和 TypeScript 声明构建。
- Hermes Worker 真实子进程初始化与关闭烟测。
- `npm pack --dry-run --json --ignore-scripts`。
- `git diff --check` 和干净工作树检查。

测试使用现有本地依赖，不访问真实小米账号或外部网络。

## 12. 完成标准

- 目标目录是独立 Git 仓库，当前分支为 `main`，没有指向源项目的 remote。
- `package.json.name`、README 标题、安装命令和 tarball 名称均为 `migpt-core`。
- 新目录结构符合第 5 节，旧的 `src/mi`、`src/hermes`、`hermes-plugin` 和顶层混合入口不存在。
- 五个公共入口均能通过构建产物解析。
- OpenClaw 和 Hermes 继续共享同一核心实现，不复制小米业务逻辑。
- 所有本地测试、构建、Worker 烟测和打包检查通过。
- 原 `migpt-claw` 的用户未跟踪文件保持不变。
