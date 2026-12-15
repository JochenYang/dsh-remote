import test from 'node:test'
import assert from 'node:assert/strict'
import { createUpstreamAuth, TUNNEL_AUTH_HEADER } from '../src/upstream-auth.ts'

function modernService() {
  const providers = []
  const peer = { id: 'peer-1', signal: new AbortController().signal }
  const service = {
    authentication: {
      register(provider) {
        providers.push(provider)
        return () => { const index = providers.indexOf(provider); if (index !== -1) providers.splice(index, 1) }
      },
    },
    createPeer(options) {
      assert.deepEqual(options, { principal: { kind: 'owner' } })
      return peer
    },
  }
  return { service, providers, peer }
}

test('modern Connection auth provider accepts only the tunnel header and returns its owner Peer', () => {
  const { service, providers, peer } = modernService()
  const auth = createUpstreamAuth(() => 'http://127.0.0.1:5173', () => undefined)
  const dispose = auth.bindProvider(service)

  assert.equal(providers.length, 1)
  const headers = auth.headers()
  assert.ok(headers)
  assert.deepEqual(Object.keys(headers), [TUNNEL_AUTH_HEADER])
  assert.match(headers[TUNNEL_AUTH_HEADER], /^[A-Za-z0-9_-]+$/)

  assert.equal(providers[0].authenticate({ headers }), peer)
  assert.equal(providers[0].authenticate({ headers: new Headers(headers) }), peer)
  assert.equal(providers[0].authenticate({ headers: { [TUNNEL_AUTH_HEADER]: 'not-the-secret' } }), undefined)
  const secret = headers[TUNNEL_AUTH_HEADER]
  const wrongSameLength = (secret[0] === 'A' ? 'B' : 'A') + secret.slice(1)
  assert.equal(providers[0].authenticate({ headers: { [TUNNEL_AUTH_HEADER]: wrongSameLength } }), undefined)
  assert.equal(providers[0].authenticate({ headers: {} }), undefined)

  dispose()
  assert.equal(auth.headers(), undefined)
  assert.equal(providers.length, 0)
})

test('bindProvider logs an incomplete provider surface instead of failing silently', () => {
  const logs = []
  const auth = createUpstreamAuth(() => 'http://127.0.0.1:5173', () => undefined, (message) => logs.push(message))
  auth.bindProvider({})
  assert.equal(logs.length, 1)
  assert.match(logs[0], /provider surface is incomplete/)
  assert.equal(auth.headers(), undefined)
})

test('legacy BrowserAuth cookie fallback still works when no provider surface exists', () => {
  const browserAuth = {
    authenticatedUrl(origin) { return origin + '/?token=launch-token' },
    authorizeIndex(_request, response) {
      response.writeHead(303, { 'set-cookie': 'dsh-auth-fixture=cookie-value; Path=/; HttpOnly' })
      response.end()
      return false
    },
  }
  const auth = createUpstreamAuth(() => 'http://127.0.0.1:5173', () => ({ browserAuth }))
  assert.deepEqual(auth.headers(), { cookie: 'dsh-auth-fixture=cookie-value' })
})

test('no auth surface stays a pass-through', () => {
  const auth = createUpstreamAuth(() => 'http://127.0.0.1:5173', () => ({}))
  assert.equal(auth.headers(), undefined)
})
