# migpt-core

`migpt-core` 是小米小爱音箱的宿主无关 TypeScript 核心。它统一处理小米认证、MiNA/MIoT、消息轮询、设备生命周期、TTS、音频和音量控制，并在同一个发布包中提供 OpenClaw 与 Hermes 两个可选适配器。

## 架构

```text
OpenClaw adapter ----\
                     -> MiGPT Core -> Xiaomi integration -> MiNA / MIoT
Hermes adapter ------/
Compatibility API ---/
```

- `src/core/`：配置、设备锁、消息轮询、重试、设备 session 和多设备 Gateway。
- `src/integrations/xiaomi/`：小米 Passport、MiNA、MIoT、签名和 HTTP。
- `src/adapters/openclaw/`：OpenClaw Channel、配置映射、onboarding 和工具。
- `src/adapters/hermes/`：Hermes NDJSON 协议和 Node Worker。
- `plugins/hermes/`：Hermes Python platform plugin。
- `src/compatibility/openclaw-v1/`：旧单例 API，仅供迁移使用。

核心不会保存或重复拼接 Agent 的聊天历史。OpenClaw 和 Hermes 负责各自的会话、memory 与压缩；MiGPT 只传递稳定会话 ID、当前消息和当轮音箱提示，适合长对话持续运行。

更完整的依赖规则见 [docs/architecture.md](./docs/architecture.md)。

## 公共入口

```ts
import { MiGateway, MiDeviceSession } from 'migpt-core';
import { MiNA, MIoT, getMiService } from 'migpt-core/xiaomi';
import openClawPlugin from 'migpt-core/openclaw';
import { runHermesWorker } from 'migpt-core/hermes';
import { MiService, MiMessage, MiSpeaker } from 'migpt-core/compatibility';
```

| 导入路径 | 用途 |
| --- | --- |
| `migpt-core` | 稳定、宿主无关的核心 API |
| `migpt-core/xiaomi` | 小米协议高级接口 |
| `migpt-core/openclaw` | OpenClaw 插件和适配器 API |
| `migpt-core/hermes` | Hermes Worker 协议和 runner |
| `migpt-core/compatibility` | 旧版单例门面 |

新代码应使用根入口和 adapter 子路径，不应依赖 compatibility API。

## 构建发布包

需要 Node.js 18 或更高版本：

```bash
npm install
npm run check
npm pack
```

下面假设生成 `migpt-core-1.0.0.tgz`。所有账号、密码和 token 都必须替换为自己的值，不能提交到仓库。

## OpenClaw Adapter

### 安装

```bash
openclaw plugins install ./migpt-core-1.0.0.tgz
```

`migpt-core` 是插件包 ID；现有 Channel ID 和配置路径继续使用 `migpt`。在 `~/.openclaw/openclaw.json` 中配置：

```json
{
  "channels": {
    "migpt": {
      "enabled": true,
      "userId": "123456789",
      "password": "replace-with-password",
      "passToken": "replace-with-pass-token",
      "devices": ["客厅音箱"],
      "speakerControl": "mina",
      "heartbeat": 1000,
      "announceOnStart": false
    }
  }
}
```

设备名称必须与米家 App 完全一致，包括空格和大小写。有效 `passToken` 可以复用登录态；`password` 用于首次登录或 token 失效后的重新认证，建议同时配置。

多账户配置继承顶层公共选项：

```json
{
  "channels": {
    "migpt": {
      "enabled": true,
      "heartbeat": 1000,
      "accounts": {
        "home": {
          "enabled": true,
          "userId": "123456789",
          "password": "replace-with-password",
          "devices": ["客厅音箱", "卧室音箱"]
        }
      }
    }
  }
}
```

完成后重启：

```bash
openclaw gateway restart
```

OpenClaw adapter 注册 `get_volume` 和 `set_volume` 工具，并附带 `skills/openclaw/migpt-volume`。Skill 指导 Agent 对代码、链接、表格和长文做口语化摘要，不会把整段历史重复塞入每轮提示。

## Hermes Adapter

### 安装 platform plugin

先全局安装发布包，再把 Python plugin 链接到 Hermes 用户插件目录：

```bash
npm install --global ./migpt-core-1.0.0.tgz
MIGPT_PACKAGE_ROOT="$(npm root --global)/migpt-core"
mkdir -p ~/.hermes/plugins/platforms
ln -s "$MIGPT_PACKAGE_ROOT/plugins/hermes" ~/.hermes/plugins/platforms/migpt
hermes plugins enable migpt
```

符号链接会让 Python plugin 自动定位同一包中的 `dist/entries/hermes-worker.js`。如果复制 plugin 目录，需通过 `extra.worker_path` 或 `MIGPT_WORKER_PATH` 指定 Worker 绝对路径；`extra.node_binary` 或 `MIGPT_NODE_BINARY` 可覆盖默认 `node`。

### 配置

把敏感值放在 `~/.hermes/.env`：

```dotenv
MIGPT_XIAOMI_USER_ID=123456789
MIGPT_XIAOMI_PASSWORD=replace-with-password
MIGPT_XIAOMI_PASS_TOKEN=replace-with-pass-token
```

在 `~/.hermes/config.yaml` 中启用 platform：

```yaml
plugins:
  enabled:
    - migpt

platforms:
  migpt:
    enabled: true
    extra:
      userId: ${MIGPT_XIAOMI_USER_ID}
      password: ${MIGPT_XIAOMI_PASSWORD}
      passToken: ${MIGPT_XIAOMI_PASS_TOKEN}
      devices:
        - 客厅音箱
      speakerControl: mina
      heartbeat: 1000
      announceOnStart: false
```

多账户使用 `extra.accounts`：

```yaml
platforms:
  migpt:
    enabled: true
    extra:
      heartbeat: 1000
      accounts:
        home:
          enabled: true
          userId: ${MIGPT_XIAOMI_USER_ID}
          password: ${MIGPT_XIAOMI_PASSWORD}
          passToken: ${MIGPT_XIAOMI_PASS_TOKEN}
          devices: [客厅音箱, 卧室音箱]
```

启动或重启 Gateway：

```bash
hermes gateway restart
hermes gateway status
```

插件注册 `migpt_get_volume`、`migpt_set_volume`、`/migpt-status` 和按需加载的 `speaker-guidelines` skill。Hermes plugin 与 Node Worker 只通过 stdin/stdout NDJSON 通信，不开放网络端口。

## 配置字段

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `userId` | 无 | 小米账号 ID |
| `password` | 无 | 登录或 token 失效后重新认证 |
| `passToken` | 无 | 可复用的登录态凭证 |
| `devices` | `[]` | 米家中的设备名称，至少一个 |
| `speakerControl` | `mina` | `mina` 或 `miot` |
| `heartbeat` | `1000` | 轮询间隔，250-60000 毫秒 |
| `timeout` | `5000` | API 超时，1000-120000 毫秒 |
| `streaming` | `true` | 是否分块播报长文本 |
| `textChunkLimit` | `200` | 单个语音分块最大字符数 |
| `volume` | 未设置 | 启动音量，6-100 |
| `systemPrompt` | 未设置 | 当前音箱轮次的附加提示 |
| `announceOnStart` | `false` | 是否播报上线文案 |
| `acknowledgeOnReceive` | `false` | 是否先播报接收确认 |

部分型号需要 `speakerControl: miot`，例如 LX04、X10A、L05B/L05C。具体兼容性取决于设备固件，默认 `mina` 无法播报时再尝试 `miot`。

## 多设备与目标选择

每个账户、设备拥有独立轮询游标、播放队列、AbortController 和状态。不同设备可以并行，同一设备的播放严格串行。

只有一个活动设备时可以省略目标；多设备时需要同时给出：

- `accountId`：配置中的账户 ID，例如 `home` 或 `default`。
- `device`：设备名称或 ID，例如 `客厅音箱`。

目标不明确返回 `TARGET_REQUIRED`，Agent 应询问用户，不能猜测。

## 设备所有权

OpenClaw 与 Hermes 可以同时运行，但同一台实体音箱同一时刻只能由一个宿主持有。核心会建立跨进程设备锁；第二个宿主得到 `DEVICE_IN_USE`，避免同一条语音被重复消费和回复。

要同时使用两个宿主，应分配不同设备。停止原宿主并确认进程退出后，才能把设备切换给另一个宿主。

## 安全

- 登录缓存和设备锁位于用户数据目录的 `.migpt/`，目录权限为 `0700`，文件权限为 `0600`。
- 缓存按账户和设备哈希隔离，不进入 npm 发布包。
- 日志和 Worker 错误会清理密码、token、Cookie、授权头和 userId。
- Worker 协议限制标识、文本、URL、提示和凭据长度。
- 不要提交真实配置、`.env`、`.mi*.json` 或 `.migpt/`。

## 从 migpt-claw 迁移

- npm 包名和 tarball 改为 `migpt-core`。
- OpenClaw 插件 ID 改为 `migpt-core`，Channel ID 仍为 `migpt`。
- `channels.migpt`、账户字段和设备目标保持不变。
- `MiService`、`MiMessage`、`MiSpeaker` 改从 `migpt-core/compatibility` 导入。
- 核心 API 从 `migpt-core` 导入；直接小米接口从 `migpt-core/xiaomi` 导入。
- Hermes plugin 目录从 `hermes-plugin` 改为 `plugins/hermes`。

## 开发与验证

```bash
npm run dev
npm run test
npm run test:python
npm run build
npm run check
npm pack --dry-run --json --ignore-scripts
```

默认测试使用假的 MiNA/MIoT 和宿主，不访问真实小米账号。真实设备、账号风控和具体固件仍需人工验证。

## 许可证与免责声明

[MIT License](./LICENSE)。本项目仅供学习和研究，与小米公司无关。使用者应遵守当地法律和小米服务条款，并自行承担非官方接口、账号风控及设备兼容风险。
