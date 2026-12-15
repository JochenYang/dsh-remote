/**
 * Upstream authentication bridge for the tunnel (dsh host web server).
 *
 * The plugin proxies phone traffic as a plain loopback client, so it must
 * prove that identity to the local dsh web server when the harness guards its
 * pages and /api routes:
 *
 * - Current dsh (Connection auth providers, 0.3.0+): Connection no longer
 *   exposes a BrowserAuth instance. Plugins register credential verifiers on
 *   `connection.authentication` and return a Peer created by
 *   `connection.createPeer()`. The plugin generates a random per-process
 *   secret, attaches it to its own upstream requests only (as a private
 *   header), and registers a verifier that maps that header back to a
 *   plugin-owned owner Peer. Neither the secret nor the Peer ever reaches the
 *   phone.
 *
 * - Older dsh builds exposed `connection.browserAuth` with `authenticatedUrl`
 *   and `authorizeIndex`. That path stays as a fallback: mint the loopback
 *   browser cookie in-process from the launch token, which never leaves the
 *   desktop.
 *
 * On harness builds with neither surface (very old dsh) every accessor returns
 * undefined and tunneled traffic stays a pass-through, unchanged behavior.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'

/** Private header carrying the tunnel's per-process upstream credential. */
export const TUNNEL_AUTH_HEADER = 'x-dsh-remote-peer'

/** Structural view of a verified dsh Peer (the tunnel only forwards it). */
export interface ConnectionPeer {
  readonly id: string
  readonly signal?: AbortSignal
}

/** Structural view of the request facts a Connection auth provider receives. */
export interface ConnectionTrustRequest {
  readonly headers:
    | Headers
    | Readonly<Record<string, string | readonly string[] | undefined>>
}

/** Structural view of the dsh Connection authentication registry. */
export interface ConnectionAuthenticationRegistry {
  register(provider: {
    authenticate(request: ConnectionTrustRequest): ConnectionPeer | undefined
  }): (() => void | Promise<void>) | void
}

/** Structural view of Connection browser-auth surface on older harnesses. */
export interface BrowserConnectionAuthorizer {
  /** Add the process launch token to an ordinary Web origin. */
  authenticatedUrl?(baseUrl: string): string
  /** Authenticate a frontend index request; a token exchange writes the cookie. */
  authorizeIndex?(
    request: {
      method?: string | undefined
      url?: string | undefined
      headers: Readonly<Record<string, string | readonly string[] | undefined>> | Headers
    },
    response: {
      writeHead(status: number, headers?: Readonly<Record<string, string>>): unknown
      end(body?: string): unknown
    },
  ): boolean
}

/** Structural view of the Connection service across harness generations. */
export interface ConnectionService {
  authentication?: ConnectionAuthenticationRegistry
  createPeer?(options: { principal: { kind: 'owner' } }): ConnectionPeer
  browserAuth?: BrowserConnectionAuthorizer
}

/** Upstream credentials attached by the tunnel's HTTP and WebSocket planes. */
export interface UpstreamAuth {
  /** Headers the host adds to every upstream HTTP request and WS upgrade. */
  headers(): Record<string, string> | undefined
  /** Re-mint legacy credentials after an upstream 401. */
  refresh(): void
  /**
   * Install the Connection auth-provider bridge from an injected context.
   * @param service - the Connection service, read where `connection.authentication` is injected.
   * @returns disposer clearing the provider credential when that context unloads.
   */
  bindProvider(service: ConnectionService): () => void
}

export interface UpstreamCookieAuth {
  /** The current upstream browser cookie, or undefined when none applies. */
  cookie(): string | undefined
  /** Re-mint the cookie (used after an upstream 401). */
  refresh(): void
}

/**
 * Create the legacy upstream cookie owner for a loopback origin.
 * @param origin - resolves the local dsh web origin, e.g. `http://127.0.0.1:5173`.
 * @param connection - resolves the legacy BrowserAuth owner, absent on new harnesses.
 * @returns the cookie accessor/refresher (a no-op pass-through when unauthenticated).
 */
export function createUpstreamCookieAuth(
  origin: () => string,
  connection: () => BrowserConnectionAuthorizer | undefined,
): UpstreamCookieAuth {
  let cached: string | undefined

  const mint = (): string | undefined => {
    try {
      const auth = connection()
      if (auth === undefined) return undefined
      const tokenUrl = auth.authenticatedUrl?.(origin())
      if (typeof tokenUrl !== 'string') return undefined

      let url: URL
      try {
        url = new URL(tokenUrl)
      } catch {
        return undefined
      }

      let cookie: string | undefined
      // Call as a method (receiver-bound): a cordis-traced service method loses
      // `this` (and its `browserAuth`/`launchToken` reads) when detached —
      // the detach itself was the original 502 failure.
      auth.authorizeIndex?.(
        { method: 'GET', url: url.pathname + url.search, headers: { host: url.host } },
        {
          writeHead(_status, headers) {
            const value = headers?.['set-cookie']
            // Keep only the `name=value` pair: Set-Cookie attributes (Path,
            // HttpOnly, SameSite, ...) are not valid Cookie-header parts.
            if (typeof value === 'string' && value !== '') {
              const pair = value.split(';', 1)[0].trim()
              if (pair !== '') cookie = pair
            }
          },
          end() {
            // token exchange handled by writeHead; nothing to drain
          },
        },
      )
      return cookie
    } catch {
      // Mint failure degrades to pass-through (upstream answers 401 itself);
      // never let the proxy die with an http-err just because auth is absent.
      return undefined
    }
  }

  return {
    cookie(): string | undefined {
      // Retry until minted: the Connection service may race the first proxied
      // request during plugin activation.
      if (cached === undefined) cached = mint()
      return cached
    },
    refresh(): void {
      cached = mint()
    },
  }
}

/** Read one header from either a Fetch Headers object or a Node header record. */
function headerValue(headers: ConnectionTrustRequest['headers'], name: string): string | undefined {
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(name) ?? undefined
  }
  const value = (headers as Readonly<Record<string, string | readonly string[] | undefined>>)[name]
  return typeof value === 'string' ? value : undefined
}

/**
 * Create the upstream auth owner for a loopback origin, preferring the modern
 * Connection auth-provider bridge over legacy cookie minting.
 * @param origin - resolves the local dsh web origin, e.g. `http://127.0.0.1:5173`.
 * @param connection - resolves Connection for the legacy browser-auth fallback.
 * @param log - optional warning sink for provider setup failures (no secrets).
 */
export function createUpstreamAuth(
  origin: () => string,
  connection: () => ConnectionService | undefined,
  log?: (message: string) => void,
): UpstreamAuth {
  let tunnelHeaders: Record<string, string> | undefined
  let legacy: UpstreamCookieAuth | undefined

  const bindProvider = (service: ConnectionService): (() => void) => {
    try {
      const registry = service.authentication
      if (registry === undefined || typeof registry.register !== 'function' || typeof service.createPeer !== 'function') {
        log?.('dsh-remote: Connection auth provider surface is incomplete; tunnel traffic has no upstream credentials')
        return () => {}
      }

      const secret = randomBytes(32).toString('base64url')
      const expected = Buffer.from(secret, 'utf8')
      const peer = service.createPeer({ principal: { kind: 'owner' } })
      const dispose = registry.register({
        authenticate(request) {
          const value = headerValue(request.headers, TUNNEL_AUTH_HEADER)
          if (value === undefined) return undefined
          const actual = Buffer.from(value, 'utf8')
          return actual.length === expected.length && timingSafeEqual(actual, expected) ? peer : undefined
        },
      })
      const headers = { [TUNNEL_AUTH_HEADER]: secret }
      tunnelHeaders = headers
      return () => {
        if (tunnelHeaders === headers) tunnelHeaders = undefined
        if (typeof dispose === 'function') void Promise.resolve(dispose()).catch(() => {})
      }
    } catch (error) {
      // Verification setup failure degrades to the legacy path/pass-through;
      // the proxy must not answer http-err just because auth is unavailable.
      log?.(`dsh-remote: upstream auth provider setup failed: ${(error as Error).message}`)
      return () => {}
    }
  }

  const legacyAuth = (): UpstreamCookieAuth => {
    legacy ??= createUpstreamCookieAuth(origin, () => {
      const service = connection()
      if (service === undefined) return undefined
      // Legacy BrowserAuth is a plain object on the raw service; the traced
      // proxy loses its receiver when methods are detached.
      const raw = (service as unknown as { [key: symbol]: ConnectionService | undefined })[Symbol.for('cordis.original')] ?? service
      return raw.browserAuth
    })
    return legacy
  }

  return {
    headers(): Record<string, string> | undefined {
      if (tunnelHeaders !== undefined) return tunnelHeaders
      const cookie = legacyAuth().cookie()
      return cookie === undefined ? undefined : { cookie }
    },
    refresh(): void {
      if (tunnelHeaders !== undefined) return
      legacyAuth().refresh()
    },
    bindProvider,
  }
}
