/**
 * RemoteSection: the "手机连接" page inside DSH Settings (settings.section slot).
 * Shows the live tunnel status and the pairing code, and edits relay settings
 * through the HTTP-backed source (routes.ts). UI copy is zh-CN.
 *
 * The config source is owned here (created once per mount) and read through
 * useSyncExternalStore, so the component does not depend on slot hook
 * injection semantics. An external source can still be passed via remote
 * (e.g. for tests or a shared instance).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactElement } from 'react'
import { createRemoteConfigSource } from './config-source'
import type { RemoteConfigSource, RemoteStatusClient } from './config-source'

export interface RemoteSectionProps {
  remote?: RemoteConfigSource
  close?: () => void
}

const STYLES = `
.dsr-page {
  box-sizing: border-box;
  --dr-text: var(--dsw-alias-label-primary, #0f1115);
  --dr-text-2: var(--dsw-alias-label-secondary, #61666b);
  --dr-text-3: var(--dsw-alias-label-tertiary, #5f6b7a);
  --dr-border: var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  --dr-border-strong: var(--dsw-alias-border-l4, rgba(0, 0, 0, .16));
  --dr-surface: var(--dsw-alias-bg-layer-1, #ffffff);
  --dr-surface-2: var(--dsw-alias-bg-layer-3, #f5f6f8);
  --dr-module: var(--dsw-alias-bg-module-platform, #f3f5f8);
  --dr-accent: var(--dsw-alias-state-business-primary, #2f4ec4);
  --dr-accent-fill: var(--dsw-alias-button-primary-fill, #2f4ec4);
  --dr-accent-hover: var(--dsw-alias-button-primary-hover, #2646b8);
  --dr-accent-fg: var(--dsw-alias-label-primary-foreground, #ffffff);
  --dr-link: var(--dsw-alias-link, #2f4ec4);
  --dr-ok: var(--dsw-alias-state-success-primary, #18794e);
  --dr-warn: var(--dsw-alias-state-warn-primary, #8a4b00);
  --dr-bad: var(--dsw-alias-state-error-primary, #b42318);
  --dr-radius: var(--dsw-radius-md, 12px);
  --dr-radius-lg: var(--dsw-radius-lg, 16px);
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 2px 0 28px;
  color: var(--dr-text);
  font-size: 13px;
  line-height: 1.5;
}
.dsr-head { display: flex; flex-direction: column; gap: 4px; }
.dsr-title { margin: 0; font-size: 18px; line-height: 1.35; font-weight: 600; letter-spacing: -.01em; }
.dsr-desc { margin: 0; color: var(--dr-text-2); font-size: 12px; line-height: 1.65; }
.dsr-h3 { margin: 0; font-size: 14px; line-height: 1.45; font-weight: 600; }
.dsr-hint { margin: 0; color: var(--dr-text-3); font-size: 11.5px; line-height: 1.6; }
.dsr-hero {
  display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
  padding: 14px 16px; border: 1px solid var(--dr-border); border-radius: var(--dr-radius-lg);
  background: var(--dr-module);
}
.dsr-hero-main { display: flex; align-items: center; gap: 12px; min-width: 0; }
.dsr-orb { position: relative; flex: none; width: 32px; height: 32px; display: grid; place-items: center; border-radius: 50%; color: var(--dr-text-3); background: color-mix(in srgb, currentColor 12%, transparent); }
.dsr-orb::after { content: ""; width: 9px; height: 9px; border-radius: 50%; background: currentColor; }
.dsr-tone-ok .dsr-orb { color: var(--dr-ok); }
.dsr-tone-warn .dsr-orb { color: var(--dr-warn); }
.dsr-tone-error .dsr-orb { color: var(--dr-bad); }
.dsr-state { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsr-state-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-state-text { font-size: 15px; line-height: 1.4; font-weight: 600; }
.dsr-tone-ok .dsr-state-text { color: var(--dr-ok); }
.dsr-tone-warn .dsr-state-text { color: var(--dr-warn); }
.dsr-tone-error .dsr-state-text { color: var(--dr-bad); }
.dsr-chip { display: inline-flex; align-items: center; max-width: 100%; padding: 2px 8px; border: 1px solid var(--dr-border); border-radius: 999px; color: var(--dr-text-2); font-size: 11px; line-height: 1.55; overflow-wrap: anywhere; }
.dsr-state-sub { color: var(--dr-text-3); font-size: 11.5px; line-height: 1.55; overflow-wrap: anywhere; }
.dsr-hero-side { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-peer { display: inline-flex; align-items: center; gap: 5px; color: var(--dr-text-3); font-size: 11.5px; white-space: nowrap; }
.dsr-peer::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.dsr-peer.is-on { color: var(--dr-ok); }
.dsr-idline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: -6px; color: var(--dr-text-3); font-size: 11px; }
.dsr-idline code { padding: 1px 5px; border-radius: 5px; background: var(--dr-surface-2); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; overflow-wrap: anywhere; }
.dsr-card { padding: 16px; border: 1px solid var(--dr-border); border-radius: var(--dr-radius-lg); background: var(--dr-surface); }
.dsr-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.dsr-save-hint { color: var(--dr-text-3); font-size: 11px; white-space: nowrap; }
.dsr-field { display: flex; flex-direction: column; gap: 6px; }
.dsr-field + .dsr-field { margin-top: 12px; }
.dsr-label { color: var(--dr-text-2); font-size: 12px; font-weight: 550; }
.dsr-input-wrap { position: relative; }
.dsr-input { width: 100%; height: 40px; padding: 0 11px; border: 1px solid var(--dr-border-strong); border-radius: var(--dr-radius); background: var(--dr-surface-2); color: var(--dr-text); font: inherit; font-size: 13px; outline: none; transition: border-color .15s ease, box-shadow .15s ease; }
.dsr-input.has-action { padding-right: 48px; }
.dsr-input::placeholder { color: var(--dr-text-3); }
.dsr-input:hover:not(:disabled) { border-color: var(--dr-accent); }
.dsr-input:focus { border-color: var(--dr-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dr-accent) 16%, transparent); }
.dsr-input:disabled { opacity: .55; cursor: not-allowed; }
.dsr-inline-btn { position: absolute; top: 50%; right: 5px; transform: translateY(-50%); min-height: 34px; padding: 0 10px; border: 0; border-radius: 7px; background: transparent; color: var(--dr-text-3); font: inherit; font-size: 11px; cursor: pointer; }
.dsr-inline-btn:hover { color: var(--dr-text); background: var(--dr-surface); }
.dsr-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--dr-border); cursor: pointer; }
.dsr-switch-copy { display: flex; flex-direction: column; gap: 2px; }
.dsr-switch { appearance: none; flex: none; width: 38px; height: 22px; border: 1px solid var(--dr-border-strong); border-radius: 999px; background: var(--dr-border-strong); position: relative; cursor: pointer; transition: background .15s ease, border-color .15s ease; }
.dsr-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, .25); transition: transform .15s ease; }
.dsr-switch:checked { border-color: var(--dr-accent); background: var(--dr-accent); }
.dsr-switch:checked::after { transform: translateX(16px); }
.dsr-pair { padding: 16px; border: 1px solid color-mix(in srgb, var(--dr-accent) 26%, var(--dr-border)); border-radius: var(--dr-radius-lg); background: color-mix(in srgb, var(--dr-accent) 5%, var(--dr-surface)); }
.dsr-pair.is-expired { border-color: color-mix(in srgb, var(--dr-warn) 34%, var(--dr-border)); background: color-mix(in srgb, var(--dr-warn) 5%, var(--dr-surface)); }
.dsr-pair-body { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; margin-top: 12px; }
.dsr-qr-box { flex: none; width: 148px; height: 148px; padding: 6px; border-radius: 14px; background: #fff; border: 1px solid rgba(0, 0, 0, .08); box-shadow: 0 4px 18px rgba(0, 0, 0, .12); }
.dsr-qr-box img { display: block; width: 100%; height: 100%; }
.dsr-qr-placeholder { width: 100%; height: 100%; border-radius: 8px; background: #f2f4f7; }
.dsr-qr-expired { display: flex; width: 100%; height: 100%; align-items: center; justify-content: center; padding: 10px; border-radius: 8px; background: #f3f5f8; color: #5f6b7a; font-size: 12px; line-height: 1.6; text-align: center; }
.dsr-pair-main { display: flex; flex: 1; flex-direction: column; gap: 7px; min-width: 190px; }
.dsr-pair-code-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-pair-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 27px; line-height: 1.2; font-weight: 650; letter-spacing: .1em; font-variant-numeric: tabular-nums; }
.dsr-expired-chip { padding: 1px 7px; border-radius: 999px; color: var(--dr-warn); background: color-mix(in srgb, var(--dr-warn) 13%, transparent); font-size: 11px; font-weight: 600; }
.dsr-pair-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-top: 1px; }
.dsr-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 36px; padding: 0 11px; border: 1px solid var(--dr-border-strong); border-radius: 9px; background: var(--dr-surface); color: var(--dr-text); font: inherit; font-size: 12px; font-weight: 550; cursor: pointer; white-space: nowrap; transition: background .15s ease, border-color .15s ease, color .15s ease; }
.dsr-btn:hover:not(:disabled) { background: var(--dr-surface-2); }
.dsr-btn:disabled { opacity: .5; cursor: default; }
.dsr-btn-primary { border-color: transparent; background: var(--dr-accent-fill); color: var(--dr-accent-fg); }
.dsr-btn-primary:hover:not(:disabled) { background: var(--dr-accent-hover); }
.dsr-btn-danger { border-color: color-mix(in srgb, var(--dr-bad) 34%, transparent); color: var(--dr-bad); background: transparent; }
.dsr-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dr-bad) 8%, transparent); }
.dsr-link { display: inline-flex; align-items: center; min-height: 36px; padding: 0 4px; border-radius: 6px; color: var(--dr-link); font-size: 12px; text-decoration: none; }
.dsr-link:hover { text-decoration: underline; }
.dsr-notice { padding: 9px 11px; border: 1px solid var(--dr-border); border-radius: 10px; font-size: 12px; line-height: 1.5; }
.dsr-notice.ok { color: var(--dr-ok); border-color: color-mix(in srgb, var(--dr-ok) 30%, var(--dr-border)); }
.dsr-notice.err { color: var(--dr-bad); border-color: color-mix(in srgb, var(--dr-bad) 30%, var(--dr-border)); }
.dsr-danger { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 4px; }
.dsr-danger-copy { display: flex; flex-direction: column; gap: 2px; }
.dsr-empty { padding: 16px; border: 1px dashed var(--dr-border-strong); border-radius: var(--dr-radius-lg); }
.dsr-skeleton { display: flex; flex-direction: column; gap: 10px; }
.dsr-skel-line { height: 54px; border-radius: var(--dr-radius); background: var(--dr-surface-2); position: relative; overflow: hidden; }
.dsr-skel-line::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--dr-text) 5%, transparent), transparent); animation: dsr-shimmer 1.4s infinite; }
@keyframes dsr-shimmer { 0% { transform: translateX(-100%); } 100% { transform: translateX(100%); } }
.dsr-error-card { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px; border: 1px solid color-mix(in srgb, var(--dr-bad) 30%, var(--dr-border)); border-radius: var(--dr-radius-lg); color: var(--dr-bad); font-size: 12px; line-height: 1.6; }
.dsr-error-card strong { font-size: 13px; }
.dsr-page button:focus-visible, .dsr-page input:focus-visible, .dsr-page a:focus-visible { outline: 2px solid var(--dr-accent); outline-offset: 2px; }
.dsr-page *, .dsr-page *::before, .dsr-page *::after { box-sizing: border-box; }
@media (max-width: 520px) {
  .dsr-btn, .dsr-link { min-height: 44px; }
  .dsr-input { height: 48px; }
  .dsr-input.has-action { padding-right: 62px; }
  .dsr-inline-btn { min-height: 44px; width: 56px; right: 2px; }
  .dsr-pair-body { align-items: flex-start; }
  .dsr-qr-box { margin: 0 auto; }
  .dsr-pair-main { flex-basis: 100%; }
  .dsr-hero-side { width: 100%; }
  .dsr-hero-side .dsr-btn { flex: 1; }
  .dsr-danger .dsr-btn { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .dsr-page *, .dsr-page *::before, .dsr-page *::after { transition: none !important; animation: none !important; }
}
`

function labelOf(state: RemoteStatusClient['state']): { text: string; tone: string } {
  switch (state) {
    case 'online': return { text: '已连接', tone: 'ok' }
    case 'connecting': return { text: '连接中…', tone: 'warn' }
    case 'error': return { text: '连接异常', tone: 'error' }
    default: return { text: '未连接', tone: 'idle' }
  }
}

function formatTime(ms: number | null): string {
  if (ms === null) return '—'
  return new Date(ms).toLocaleTimeString('zh-CN', { hour12: false })
}

function formatCode(code: string): string {
  return code.length === 6 ? code.slice(0, 3) + ' ' + code.slice(3) : code
}

function relayRoot(relayUrl: string): string {
  const trimmed = relayUrl.trim()
  if (trimmed === '') return ''
  return trimmed.replace(/^wss?:\/\//, (m) => (m.startsWith('wss') ? 'https://' : 'http://'))
}

function relayHost(relayUrl: string): string {
  const root = relayRoot(relayUrl)
  if (root === '') return '未配置中继'
  try {
    const url = new URL(root)
    return url.host + (url.pathname && url.pathname !== '/' ? url.pathname.replace(/\/$/, '') : '')
  } catch {
    return root
  }
}

export function RemoteSection(props: RemoteSectionProps): ReactElement {
  const sourceRef = useRef<RemoteConfigSource | undefined>(undefined)
  if (sourceRef.current === undefined) {
    sourceRef.current = props.remote ?? createRemoteConfigSource()
  }
  const source = sourceRef.current
  const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot)

  const settings = snapshot.status === 'ready' ? snapshot.settings : undefined
  const remote = snapshot.status === 'ready' ? snapshot.remote : undefined
  const state = remote?.state ?? 'idle'
  const badge = labelOf(state)

  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [showToken, setShowToken] = useState(false)
  // Re-render every 10s while a pairing code is on screen so the expired
  // hint flips without waiting for an unrelated update.
  const [, setTick] = useState(0)
  const pairCode = remote?.pair?.code
  useEffect(() => {
    if (pairCode === undefined) return
    const timer = setInterval(() => setTick((t) => t + 1), 10_000)
    return () => clearInterval(timer)
  }, [pairCode])

  /**
   * Run an action with a pending state and a visible outcome. fn resolves
   * true on success, false on failure, and null when the user aborted (no
   * notice then).
   */
  const act = async (
    fn: () => Promise<boolean | null>,
    okText: string,
    failText = '操作失败，请检查网络或中继地址',
  ): Promise<void> => {
    if (refreshing) return
    setRefreshing(true)
    setNotice(null)
    try {
      const result = await fn()
      if (result === null) return
      setNotice(result ? { ok: true, text: okText } : { ok: false, text: failText })
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : failText
      setNotice({ ok: false, text: message })
    } finally {
      setRefreshing(false)
    }
  }

  if (snapshot.status === 'loading') {
    return (
      <div className="dsr-page">
        <style>{STYLES}</style>
        <header className="dsr-head">
          <h2 className="dsr-title">手机连接</h2>
          <p className="dsr-desc">正在读取中继连接状态…</p>
        </header>
        <div className="dsr-skeleton" aria-busy="true" aria-label="正在加载中继连接状态">
          <div className="dsr-skel-line" />
          <div className="dsr-skel-line" />
          <div className="dsr-skel-line" />
        </div>
      </div>
    )
  }

  if (snapshot.status === 'error') {
    return (
      <div className="dsr-page">
        <style>{STYLES}</style>
        <header className="dsr-head">
          <h2 className="dsr-title">手机连接</h2>
          <p className="dsr-desc">通过自托管中继把手机浏览器接入桌面 DSH。</p>
        </header>
        <div className="dsr-error-card" role="alert">
          <strong>无法读取手机连接状态</strong>
          <span>请确认 DSH 的 web server 正常后重试。</span>
          <button type="button" className="dsr-btn" onClick={() => { void source.refresh() }}>重试</button>
        </div>
      </div>
    )
  }

  const pairExpired = remote?.pair !== undefined && remote.pair !== null && remote.pair.expiresAt <= Date.now()
  const relayUrl = settings?.relayUrl ?? ''
  const relay = relayRoot(relayUrl)
  const pairUrl = relay !== '' && remote?.pair ? relay + '/pair?code=' + remote.pair.code : ''
  const relayLabel = relayHost(relayUrl)
  const heroSub = state === 'online'
    ? '中继已连接，可以从手机访问本机 DSH。'
    : state === 'connecting' ? '正在连接中继…'
      : state === 'error' ? (remote?.lastError ?? '连接失败，请检查地址与令牌。')
        : '尚未连接中继，填写下方配置后会自动连接。'

  return (
    <div className="dsr-page">
      <style>{STYLES}</style>
      <header className="dsr-head">
        <h2 className="dsr-title">手机连接</h2>
        <p className="dsr-desc">通过自托管中继把手机浏览器接入桌面 DSH：手机打开配对页输码，即可像桌面端一样使用。</p>
      </header>

      <section className={'dsr-hero dsr-tone-' + badge.tone} aria-label="中继连接状态">
        <div className="dsr-hero-main">
          <span className="dsr-orb" aria-hidden="true" />
          <div className="dsr-state">
            <div className="dsr-state-line">
              <span className="dsr-state-text">{badge.text}</span>
              <span className="dsr-chip">{relayLabel}</span>
            </div>
            <span className="dsr-state-sub">{heroSub}</span>
          </div>
        </div>
        <div className="dsr-hero-side">
          <span className={'dsr-peer' + (remote?.peer?.online === true ? ' is-on' : '')}>{remote?.peer?.online === true ? '手机在线' : '手机离线'}</span>
          <button type="button" className="dsr-btn" disabled={refreshing} onClick={() => { void act(() => source.refresh(), '状态已刷新') }}>{refreshing ? '刷新中…' : '刷新状态'}</button>
        </div>
      </section>
      <div className="dsr-idline"><span>设备编号</span><code>{remote?.deviceId || '—'}</code></div>

      <section className="dsr-card" aria-labelledby="dsr-config-title">
        <div className="dsr-card-head">
          <div>
            <h3 id="dsr-config-title" className="dsr-h3">中继配置</h3>
            <p className="dsr-hint">修改后失焦即保存，并重新连接中继。</p>
          </div>
          <span className="dsr-save-hint">{busy ? '正在保存…' : ''}</span>
        </div>
        <div className="dsr-field">
          <label className="dsr-label" htmlFor="dsr-relay-url">中继地址</label>
          <input
            id="dsr-relay-url"
            className="dsr-input"
            placeholder="https://relay.example.com"
            autoComplete="url"
            inputMode="url"
            spellCheck={false}
            disabled={busy}
            defaultValue={settings?.relayUrl ?? ''}
            key={'relay-' + (settings?.relayUrl ?? '')}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
            onBlur={(e) => {
              setBusy(true)
              void source.set('relayUrl', e.target.value.trim()).finally(() => setBusy(false))
            }}
          />
        </div>
        <div className="dsr-field">
          <label className="dsr-label" htmlFor="dsr-host-token">中继令牌</label>
          <div className="dsr-input-wrap">
            <input
              id="dsr-host-token"
              className="dsr-input has-action"
              type={showToken ? 'text' : 'password'}
              placeholder="部署 relay 时配置的 host token"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              defaultValue={settings?.hostToken ?? ''}
              key={'token-' + (settings?.hostToken ?? '')}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              onBlur={(e) => {
                setBusy(true)
                void source.set('hostToken', e.target.value.trim()).finally(() => setBusy(false))
              }}
            />
            <button type="button" className="dsr-inline-btn" aria-label={showToken ? '隐藏中继令牌' : '显示中继令牌'} onClick={() => setShowToken((v) => !v)}>{showToken ? '隐藏' : '显示'}</button>
          </div>
        </div>
        <label className="dsr-switch-row">
          <span className="dsr-switch-copy">
            <span className="dsr-label">启动时自动连接</span>
            <span className="dsr-hint">DSH 启动后自动连接中继</span>
          </span>
          <input
            className="dsr-switch"
            type="checkbox"
            checked={settings?.autoConnect ?? true}
            aria-label="启动时自动连接"
            onChange={(e) => { void source.set('autoConnect', e.target.checked) }}
          />
        </label>
      </section>

      {remote?.pair ? (
        <section className={'dsr-pair' + (pairExpired ? ' is-expired' : '')} aria-labelledby="dsr-pair-title">
          <div className="dsr-card-head">
            <div>
              <h3 id="dsr-pair-title" className="dsr-h3">{pairExpired ? '配对码已过期' : '扫码连接手机'}</h3>
              <p className="dsr-hint">{pairExpired ? '旧码已失效——点击「刷新新码」后重新扫描。' : '用手机相机扫描二维码，或在手机打开配对页后输入下方 6 位配对码。'}</p>
            </div>
          </div>
          <div className="dsr-pair-body">
            <div className="dsr-qr-box">{pairExpired || pairUrl === '' ? <div className="dsr-qr-expired">二维码已过期<br />请刷新配对码</div> : <PairQr text={pairUrl} />}</div>
            <div className="dsr-pair-main">
              <div className="dsr-pair-code-line">
                <span className="dsr-pair-code" aria-label={'配对码 ' + remote.pair.code}>{formatCode(remote.pair.code)}</span>
                {pairExpired ? <span className="dsr-expired-chip">已过期</span> : null}
              </div>
              <p className="dsr-hint">
                {pairExpired ? '已于 ' + formatTime(remote.pair.expiresAt) + ' 过期' : '有效期至 ' + formatTime(remote.pair.expiresAt) + ' · 剩余约 ' + Math.max(1, Math.ceil((remote.pair.expiresAt - Date.now()) / 60000)) + ' 分钟'}
              </p>
              <div className="dsr-pair-actions">
                <button type="button" className="dsr-btn dsr-btn-primary" disabled={refreshing} onClick={() => { void act(() => source.refreshPair(), '配对码已刷新') }}>{refreshing ? '刷新中…' : pairExpired ? '刷新新码' : '刷新配对码'}</button>
                <button type="button" className="dsr-btn" disabled={refreshing} onClick={() => { void act(() => copyText(remote.pair?.code ?? ''), '配对码已复制', '复制失败，请手动选择复制') }}>复制配对码</button>
                <a className="dsr-link" href={pairUrl} target="_blank" rel="noreferrer">打开配对页 ↗</a>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="dsr-empty">
          <p className="dsr-hint">
            {state === 'error' ? '中继连接失败，请检查上方配置。'
              : state === 'connecting' ? '正在建立中继连接，稍后会显示配对码。'
                : '已连接中继后，这里会显示配对二维码和 6 位配对码。'}
          </p>
        </section>
      )}

      {notice ? <div className={'dsr-notice ' + (notice.ok ? 'ok' : 'err')} role="status" aria-live="polite">{notice.text}</div> : null}

      <div className="dsr-danger">
        <div className="dsr-danger-copy">
          <h3 className="dsr-h3">吊销全部手机会话</h3>
          <p className="dsr-hint">立即作废所有已配对令牌并断开在线手机，手机需要重新扫码。</p>
        </div>
        <button type="button" className="dsr-btn dsr-btn-danger" disabled={refreshing} onClick={() => { void act(() => revokeHooked(source), '已吊销全部已配对会话') }}>吊销全部手机会话</button>
      </div>
    </div>
  )
}

function revokeHooked(source: RemoteConfigSource): Promise<boolean | null> {
  if (!window.confirm('吊销后所有已配对手机需重新输码。继续？')) return Promise.resolve(null)
  return source.revoke()
}

/**
 * Copy with a visible outcome. The async clipboard API needs a focused,
 * permission-granted context — dsh's settings webview can refuse it — so a
 * hidden-textarea execCommand fallback keeps the copy working there.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the execCommand path used by older webviews.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

/**
 * QR code for the pairing URL, generated lazily with qrcode-generator
 * (bundled into the client). Renders an empty placeholder slot while the
 * module loads, so layout does not jump.
 */
interface QrFactory {
  (typeNumber: number, errorCorrectionLevel: string): {
    addData(data: string): void
    make(): void
    createDataURL(cellSize: number, margin: number): string
  }
}

function PairQr(props: { text: string }): ReactElement | null {
  const [dataUrl, setDataUrl] = useState('')
  useEffect(() => {
    setDataUrl('')
    let alive = true
    void import('qrcode-generator').then((mod) => {
      if (!alive) return
      try {
        const factory = (mod.default ?? mod) as unknown as QrFactory
        const qr = factory(0, 'M')
        qr.addData(props.text)
        qr.make()
        const url = qr.createDataURL(6, 10)
        if (alive) setDataUrl(url)
      } catch {
        /* QR generation failure stays silent: manual code entry still works */
      }
    })
    return () => {
      alive = false
    }
  }, [props.text])

  if (props.text === '') return null
  if (dataUrl === '') return <div className="dsr-qr-placeholder" />
  return (
    <img
      src={dataUrl}
      alt="配对二维码，手机扫码进入配对页"
      width={136}
      height={136}
    />
  )
}