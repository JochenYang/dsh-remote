<div align="center">

# dsh-remote — 手机远程连接（桌面 host 端）

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](./LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/JochenYang/dsh-remote/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/JochenYang/dsh-remote/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white&style=flat-square)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/node-%E2%89%A522-339933?logo=node.js&logoColor=white&style=flat-square)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-11.7-F69220?logo=pnpm&logoColor=white&style=flat-square)](https://pnpm.io/)
[![Protocol](https://img.shields.io/badge/tunnel_protocol-v1-4c6ef5?style=flat-square)](../docs/PROTOCOL.md)
[![Version](https://img.shields.io/github/v/release/JochenYang/dsh-remote?style=flat-square&label=version)](https://github.com/JochenYang/dsh-remote/releases)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-2ea44f?style=flat-square)](../README.md)

简体中文 | [English](README.en.md)

</div>

> 让手机浏览器像桌面端一样操作 DeepSeek Harness：
> 通过自托管 `relay-server` 中转（HTTP 反向代理 + WebSocket 帧桥接），
> 无需改 dsh 内核与前端，并自动为手机注入移动适配层。

## 架构

```
手机浏览器 ──HTTPS──> relay-server ──WS 帧──> dsh-remote（本插件）──HTTP/WS──> 本地 dsh web server
    │                    │  └──────── 下行事件流透传 ────────┘        (127.0.0.1:<port>)
    └── 配对：6 位配对码 + 挑战-响应 ──┘
```

## 功能特性

- **完整隧道**：手机对 `/d/<deviceId>/*` 的全部请求反代到本地 dsh web server，
  SSE / blob 流式响应逐帧保序回传；dsh 前端的事件流（当前版本为
  `/api/remote.mux` WebSocket）双向桥接。
- **信任头剥离**：转发前剥离 `origin` / `sec-fetch-*` / `referer` 等浏览器信任头，
  让隧道流量通过 dsh 的 `/api` Host 防线（否则所有 API 调用 403）。
- **settings 解锁**：dsh 前端用 `connection.isLoopback` 判定设置面可用性，其优先读
  `window.__DSH_TRANSPORT__.ownsHost`，而隧道会话的 hostname 永远不满足。插件在隧道
  HTML 里声明 `ownsHost: true`（该页面确实由 dsh 宿主机提供），恢复模型目录、插件配置
  等全部设置面；设置数据本身仍由 dsh 脱敏，密钥材料从不上线。
- **移动适配层**：向隧道 HTML 注入 viewport 提示与聊天宽度变量（≤768px 聊天与
  输入卡片全宽）——侧栏抽屉、设置面板全屏与导航横滑、下拉钳制由 dsh 0.2.2 起
  自带，插件不再覆盖；桌面与 GUI 流量不经过插件，零影响。
- **配对体验**：6 位配对码 + 二维码扫码直达；刷新配对码等待中继回包后即返回新码；
  复制带成功/失败反馈；过期码红字提示。
- **会话管控**：一键吊销全部手机会话（relay 侧作废令牌并断开在线手机）。

## 前置要求

- [DSH（DeepSeek Harness）](https://github.com/deepseek-ai/deepseek-harness) 桌面端，
  含 `web` profile（本插件挂载其 webServer）。
- Node.js ≥ 22（relay 上行使用原生全局 `WebSocket`；本地事件流拨号用 `ws`，已打包进插件）。
- 一个已部署的自托管 relay（见 [relay-server](../relay-server/README.md)）。

## 安装

从 [Releases](https://github.com/JochenYang/dsh-remote/releases) 下载 `dsh-remote-<ver>.tgz`，然后：

```sh
# 装入 dsh 的 web profile 并重启 DSH
dsh plugin --profile web add ./dsh-remote-<ver>.tgz
```

或从源码构建（在本包目录内）：

```sh
pnpm install
pnpm build            # host 端 esbuild 产物
pnpm build:client     # 设置页 client bundle
pnpm pack             # 产出 dsh-remote-<ver>.tgz
dsh plugin --profile web add ./dsh-remote-<ver>.tgz
```

## 配置

打开 **设置 → 手机连接**：

| 配置项 | 说明 |
|---|---|
| 中继地址 | relay 的 HTTPS 地址（如 `https://relay.example.com`） |
| 中继令牌 | relay 部署时配置的 `HOST_TOKEN`（自托管信任边界） |
| 启动时自动连接 | DSH 启动后自动注册到 relay |

配置持久化于 `<dshHome>/storages/dsh-remote/config.json`。连接成功后面板展示
6 位配对码（10 分钟有效）与二维码，手机扫码或访问 `<relay>/pair` 输码即完成配对。

## 工作原理

- **上行**：手机对 `/d/<deviceId>/*` 的 HTTP 请求 → relay → host（本插件）
  → 本地 dsh web server，响应按帧流式回传（帧序即流序）。
- **下行**：dsh 前端的事件流（当前版本为 `/api/remote.mux` WebSocket），
  relay 透传 `ws-open/ws-frame/ws-close` 帧，本插件在本地建立等价 WS 双向搬运。
- **保活**：host 每 10s `ping`（relay 回 `pong`），relay 每 15s `ping`；45s 静默判死。
  断线指数退避重连（1s→60s），只有稳定存活 ≥30s 的连接才重置退避——否则链路抖动时
  会每秒重连一次，把中继和 CDN 一起打死。

协议帧格式、握手流程与安全参数见 [docs/PROTOCOL.md](../docs/PROTOCOL.md)
（独立发布时请随仓库携带该文件）。

## 开发

```sh
pnpm build            # host 端构建（esbuild，不做类型检查）
pnpm typecheck        # host 端类型门
pnpm typecheck:client # 设置页 client 类型门
pnpm test             # 上游认证桥接单元测试
pnpm pack             # 打包 tgz
```

> tsconfig 的 `@deepseek-ai/*` 类型映射指向本机 `D:\codes\deepseek-harness`
> 检出（`../../deepseek-harness`）；CI 只做构建与 `node --check`。

## 安全

- 本插件不做二次鉴权：`HOST_TOKEN` 与手机会话认证都属于 relay，插件把隧道流量当作
  回环客户端转发，令牌只存本机，日志不打印 code/challenge/token。
- dsh 的页面/API 认证由插件在进程内桥接：0.3.0 起在 `connection.authentication`
  注册只认插件随机生成请求头（`x-dsh-remote-peer`）的认证 provider，并持有一个
  owner Peer——请求头只附在插件发往本机 dsh 的流量上，不落盘、不下发手机。老版
  dsh 仍走 Connection browserAuth 的启动令牌换 cookie 路径；没有认证服务的构建
  自动透传。事件流路径以当前 dsh 为准（旧 `/events/*` 已改为 `/api/remote.mux`）。

完整信任模型见 [SECURITY.md](../SECURITY.md)；协议帧格式与握手参数见
[docs/PROTOCOL.md](../docs/PROTOCOL.md)。

## License

[MIT](./LICENSE) © 2026 JochenYang
