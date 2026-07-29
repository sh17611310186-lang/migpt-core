# migpt-claw

把小米小爱音箱接入 OpenClaw 或 Hermes Agent。一个 npm 发布包同时提供两个宿主适配器，并共享同一套 TypeScript 小米认证、消息轮询、TTS、音量和设备生命周期实现。

## 架构

```text
小爱音箱 <-> MiGPT Core <-> OpenClaw Channel
                       <-> Hermes Node Worker <-> Hermes Python Platform Plugin
```

- OpenClaw 直接加载 TypeScript Channel。
- Hermes 原生加载 Python Gateway platform，由它通过 stdio 启动 Node Worker；Worker 不监听网络端口。
- 每个账户、设备拥有独立的轮询游标、播放队列和状态，设备之间可以并发工作。
- OpenClaw/Hermes 保存各自的会话历史。MiGPT 只传递稳定会话标识和当轮音箱提示，不重复拼接长对话。

## 构建发布包

需要 Node.js 18 或更高版本：

```bash
npm install
npm run check
npm pack
```

以下示例假设生成的包为 `migpt-claw-1.0.0.tgz`。所有账号、密码和 token 都必须替换为自己的值，不要提交到仓库。

## OpenClaw

### 安装

```bash
openclaw plugins install ./migpt-claw-1.0.0.tgz
```

在 `~/.openclaw/openclaw.json` 中配置 Channel：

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

设备名称必须与米家 App 完全一致，包括空格和大小写。`password` 用于登录或在 PassToken 失效后重新认证；有效的 `passToken` 可以复用登录态，建议两者同时配置。

多账户配置会继承顶层的公共选项：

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

完成配置后重启：

```bash
openclaw gateway restart
```

## Hermes Agent

### 安装 platform plugin

先安装 npm 包，再把包内的 platform plugin 链接到 Hermes 的用户插件目录。使用符号链接可以让插件自动找到同一发布包中的 Worker：

```bash
npm install --global ./migpt-claw-1.0.0.tgz
MIGPT_PACKAGE_ROOT="$(npm root --global)/migpt-claw"
mkdir -p ~/.hermes/plugins/platforms
ln -s "$MIGPT_PACKAGE_ROOT/hermes-plugin" ~/.hermes/plugins/platforms/migpt
hermes plugins enable migpt
```

如果不使用符号链接，而是复制 `hermes-plugin/`，必须在下面的 `extra.worker_path` 中填写 `dist/hermes-worker.js` 的绝对路径。也可通过 `MIGPT_WORKER_PATH` 指定。`extra.node_binary` 可覆盖默认的 `node` 命令。

### 配置

把敏感值放在 `~/.hermes/.env`：

```dotenv
MIGPT_XIAOMI_USER_ID=123456789
MIGPT_XIAOMI_PASSWORD=replace-with-password
MIGPT_XIAOMI_PASS_TOKEN=replace-with-pass-token
```

在 `~/.hermes/config.yaml` 中启用 platform。MiGPT 专用字段必须放在 `extra` 下：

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

Hermes 多账户使用 `extra.accounts`：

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

前台排障可使用 `hermes gateway run`。插件还提供 `/migpt-status` 查看设备状态。

## 配置字段

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `userId` | 无 | 小米账号 ID |
| `password` | 无 | 小米账号密码 |
| `passToken` | 无 | 登录态凭证，建议与密码一起配置 |
| `devices` | `[]` | 米家中的设备名称，至少一个 |
| `speakerControl` | `mina` | `mina` 或 `miot` |
| `heartbeat` | `1000` | 轮询间隔，250-60000 毫秒 |
| `timeout` | `5000` | API 超时，1000-120000 毫秒 |
| `streaming` | `true` | 是否分块播报长文本 |
| `textChunkLimit` | `200` | 单个语音分块的最大字符数 |
| `volume` | 未设置 | 启动时音量，6-100 |
| `systemPrompt` | 未设置 | 当前音箱轮次的附加提示 |
| `announceOnStart` | `false` | 是否播报上线文案 |
| `acknowledgeOnReceive` | `false` | 是否先播报接收确认 |

部分型号需要 `speakerControl: miot`，例如 LX04、X10A、L05B/L05C。兼容性取决于设备固件，默认 `mina` 无法播报时再尝试 `miot`。

## 设备目标、工具与 skills

OpenClaw 注册 `get_volume`、`set_volume`；Hermes 注册 `migpt_get_volume`、`migpt_set_volume`。音量必须是 6-100 的整数。

只有一个活动设备时可以省略目标。多设备时同时指定：

- `accountId`：配置中的账户 ID，例如 `home` 或 `default`。
- `device`：设备名称或设备 ID，例如 `客厅音箱`。

目标不明确会返回 `TARGET_REQUIRED`，Agent 应询问用户，不能猜测。两个宿主分别携带一个按需 skill，指导 Agent 简短播报、压缩长内容，并禁止在没有真实工具成功结果时声称“已发送到微信/邮箱”。

## 一台设备只能由一个宿主持有

OpenClaw 与 Hermes 可以同时运行，但同一台实体音箱在同一时刻只能交给其中一个宿主。启动时会建立原子设备锁；第二个宿主会得到 `DEVICE_IN_USE`，防止同一条语音被重复消费和回复。

要同时使用两个宿主，应分配不同设备，例如 OpenClaw 使用“客厅音箱”，Hermes 使用“卧室音箱”。停止原宿主并确认进程退出后，才能把设备切换给另一个宿主。

## 安全与缓存

- 小米登录缓存和设备锁位于用户数据目录的 `.migpt/`，目录权限为 `0700`，文件权限为 `0600`。
- 缓存文件按账户和设备哈希隔离，不进入 npm 发布包。
- 日志和 Worker 错误会清理 `password`、`passToken`、`serviceToken`、`ssecurity` 等字段。
- Worker 仅使用 stdin/stdout NDJSON 通信，不开放本地 TCP 端口。
- 不要提交真实的 OpenClaw/Hermes 配置、`.env`、`.mi*.json` 或 `.migpt/`。

## 从旧版迁移

原有 OpenClaw `channels.migpt` 路径、`migpt` Channel ID 和默认账户仍可使用。`MiService`、`MiMessage`、`MiSpeaker` 继续作为兼容导出保留，但新适配器使用隔离的实例 API。

行为上的主要变化：

- 首次启动只建立消息游标，不回复历史语音。
- 消息 ID 和宿主会话键稳定，多账户、多设备状态互不覆盖。
- 长内容只会被真实播报或如实缩短，不会伪造跨渠道发送结果。
- 同一实体设备增加跨进程所有权保护。

## 开发与验证

```bash
npm run dev
npm run test
npm run test:python
npm run build
npm run check
npm pack --dry-run --json
```

默认测试使用假的 MiNA/MIoT 和宿主，不访问真实小米账号。真实设备和具体固件仍需人工验证。

## 相关项目

- [MiGPT Next](https://github.com/idootop/migpt-next)
- [MiService](https://github.com/yihong0618/MiService)
- [Hermes Agent](https://github.com/NousResearch/hermes-agent)

## 许可证与免责声明

[MIT License](./LICENSE)。本项目仅供学习和研究，与小米公司无关。使用者应遵守当地法律和小米服务条款，并自行承担非官方接口、账号风控及设备兼容风险。
