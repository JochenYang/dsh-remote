/**
 * dsh-remote — 手机远程连接插件（主机端）。
 *
 * 自托管中继的桌面端 agent（契约见 ../docs/PROTOCOL.md）：持有稳定的
 * deviceId 注册到 relay，把手机浏览器经由 relay 转发的 HTTP 反向代理帧与
 * WebSocket 透传帧桥接到本地 dsh web server（127.0.0.1:<webServer.port>），
 * 使手机端像桌面端一样操作（dsh 前端以 location.origin 为 API base，零改写）。
 *
 * 运行时配置（设置 → 手机连接）持久化于
 * `<dshHome>/storages/dsh-remote/config.json`，覆盖 cordis.patch.yml 默认值。
 */

import { hostname } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { RelayAgent, type Frame } from './agent.js'
import { RemoteSettingsSchema, loadSettings, saveSettings, type RemoteSettings } from './config.js'
import { T } from './frames.js'
import { HttpPlane } from './http-plane.js'
import { loadIdentity } from './identity.js'
import { registerRemoteRoutes } from './routes.js'
import { createUpstreamAuth, type ConnectionService } from './upstream-auth.js'
import { WsPlane } from './ws-plane.js'

/** Cordis plugin name. */
export const name = 'dsh-remote'

/** Schemastery configuration (defaults, mirror of cordis.patch.yml). */
export const Config = RemoteSettingsSchema

/** Services the fiber waits for before apply. */
export const inject = ['webServer']

/**
 * Assemble the host agent: identity + settings from disk, the relay client,
 * the two data planes, and the settings/status routes.
 */
export async function apply(ctx: Context, config: RemoteSettings): Promise<void> {
  const log = ctx.logger(name)
  const dir = join(resolveDshHome(), 'storages', 'dsh-remote')

  const identity = await loadIdentity(dir)
  const settings = await loadSettings(dir, {
    relayUrl: config.relayUrl,
    hostToken: config.hostToken,
    autoConnect: config.autoConnect,
  })

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => {
      const origin = (): string => `http://127.0.0.1:${webCtx.webServer.port}`
      const logWarn = (message: string): void => log.warn(message)

      // Modern dsh guards its pages and API behind Connection-authenticated
      // credentials (see src/upstream-auth.ts). Register a private auth
      // provider + owner Peer for the tunnel's upstream requests, falling back
      // to the legacy BrowserAuth cookie mint on older harness builds.
      const auth = createUpstreamAuth(origin, () => {
        const service = webCtx.get('connection')
        if (service === undefined || service === null) return undefined
        return service as unknown as ConnectionService
      }, logWarn)
      // Connection auth providers are a nested service: inject the exact key
      // so the provider registration and its owner Peer are owned by this
      // plugin's context (and unload with it). The callback never runs on
      // harness builds that predate the provider surface.
      webCtx.inject(['connection', 'connection.authentication'], (authCtx) => {
        const service = authCtx.get('connection')
        if (service === undefined || service === null) return
        authCtx.effect(() => auth.bindProvider(service as unknown as ConnectionService), 'dsh-remote: upstream auth provider')
      })

      const agent = new RelayAgent({
        deviceId: identity.deviceId,
        relayUrl: settings.relayUrl,
        hostToken: settings.hostToken,
        hostName: hostname(),
        log: (message) => log.info(message),
      })

      const httpPlane = new HttpPlane({ origin, log: logWarn, send: (frame) => agent.sendFrame(frame), auth })
      const wsPlane = new WsPlane({ origin, log: logWarn, send: (frame) => agent.sendFrame(frame), auth })

      // Route data-plane frames to the matching plane (control plane lives in
      // the agent; unknown types are ignored there and surface here).
      agent.setFrameSink((frame: Frame) => {
        switch (frame.t) {
          case T.HTTP_REQ:
          case T.HTTP_BODY:
          case T.HTTP_BODY_END:
          case T.HTTP_ABORT:
            httpPlane.handle(frame)
            break
          case T.WS_OPEN:
          case T.WS_FRAME:
          case T.WS_CLOSE:
            wsPlane.handle(frame)
            break
          default:
            log.warn(`unhandled relay frame: ${String(frame.t)}`)
        }
      })

      const disposeRoutes = registerRemoteRoutes(webCtx.webServer, {
        agent,
        settings,
        save: (next) => saveSettings(dir, next),
      })

      if (settings.autoConnect && settings.relayUrl.trim() !== '') agent.start()

      return () => {
        disposeRoutes()
        agent.dispose()
      }
    }, 'dsh-remote: host agent')
  })
}
