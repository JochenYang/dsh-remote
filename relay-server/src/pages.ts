/**
 * Phone-facing pages served by the relay (PROTOCOL §8). Both are zero-edit,
 * self-contained HTML — no framework, no build step. The `/pair` page posts
 * the pairing code, receives a `dsh-relay` session cookie in the response,
 * then redirects into `/d/<deviceId>/`, which the reverse proxy serves as a
 * transparent mirror of the desktop web UI.
 */

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    min-height: 100vh; display: flex; align-items: center; justify-content: center;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    background: #0f1115; color: #e8eaed;
  }
  .card {
    width: min(92vw, 380px); padding: 28px 24px; border-radius: 16px;
    background: #1a1d24; border: 1px solid #2a2f3a;
  }
  h1 { font-size: 20px; margin-bottom: 6px; }
  .sub { color: #9aa3b2; font-size: 13px; margin-bottom: 18px; }
  label { display: block; font-size: 13px; color: #9aa3b2; margin-bottom: 6px; }
  input {
    width: 100%; padding: 12px 14px; border-radius: 10px; border: 1px solid #333a48;
    background: #13161c; color: #e8eaed; font-size: 18px; letter-spacing: 6px; text-align: center;
  }
  button {
    width: 100%; margin-top: 14px; padding: 12px; border: none; border-radius: 10px;
    background: #4c6ef5; color: #fff; font-size: 15px; cursor: pointer;
  }
  button:disabled { opacity: 0.5; cursor: default; }
  .err { color: #ff6b6b; font-size: 13px; margin-top: 10px; min-height: 18px; }
  a.link { display: inline-block; margin-top: 16px; color: #7d9bff; font-size: 13px; text-decoration: none; }
</style>
</head>
<body>
  <div class="card">${body}</div>
</body>
</html>`
}

export function indexHtml(): string {
  return layout('DSH App — 配对', `
    <h1>DSH App</h1>
    <div class="sub">在手机上像桌面端一样操作 DeepSeek Harness</div>
    <a class="link" href="/pair">前往配对 →</a>
  `)
}

/**
 * Static PWA manifest for phone sessions. Chrome fetches `<link rel=manifest>`
 * with credentials omitted, so this request can never carry the pairing
 * cookie and cannot ride the /d/<id> proxy or the cookie fallback — it must
 * be answerable without auth. Only inert metadata lives here; no device or
 * session facts.
 */
export function manifestJson(): string {
  return JSON.stringify({
    name: 'DSH App',
    short_name: 'DSH',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#0f1115',
    theme_color: '#0f1115',
  })
}

export function pairHtml(): string {
  return layout('DSH App — 配对', `
    <h1>手机配对</h1>
    <div class="sub">输入桌面端「设置 → 手机连接」显示的 6 位配对码</div>
    <form id="pairForm">
      <label for="code">配对码</label>
      <input id="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required>
      <button type="submit" id="submitBtn">配对并进入</button>
      <div class="err" id="err"></div>
    </form>
    <script>
      (function () {
        var form = document.getElementById('pairForm');
        var input = document.getElementById('code');
        var btn = document.getElementById('submitBtn');
        var err = document.getElementById('err');
        form.addEventListener('submit', async function (event) {
          event.preventDefault();
          btn.disabled = true;
          err.textContent = '';
          try {
            var pairRes = await fetch('/pair', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code: input.value.trim() }),
            });
            var pair = await pairRes.json();
            if (!pairRes.ok || !pair.ok) {
              err.textContent = pair.error && pair.error.message ? pair.error.message : '配对失败，请重试';
              btn.disabled = false;
              return;
            }
            // Step 1 done: keep the long-lived token, then claim a browser
            // session cookie (HttpOnly) so the /d/* proxy knows who we are.
            localStorage.setItem('dsh-relay-token', pair.token);
            localStorage.setItem('dsh-relay-device', pair.deviceId);
            var claimRes = await fetch('/d/' + encodeURIComponent(pair.deviceId) + '/__claim', {
              headers: { 'x-dsh-relay-token': pair.token },
            });
            if (claimRes.status !== 200) {
              err.textContent = '会话建立失败，请重试';
              btn.disabled = false;
              return;
            }
            location.href = '/d/' + encodeURIComponent(pair.deviceId) + '/';
          } catch (error) {
            err.textContent = '网络错误，请重试';
            btn.disabled = false;
          }
        });
        // Scan flow: a ?code= query prefills the pairing code and submits.
        function continueWithQuery() {
          var params = new URLSearchParams(window.location.search);
          var pre = params.get('code');
          if (pre) {
            input.value = pre;
            btn.disabled = true;
            form.dispatchEvent(new Event('submit'));
          }
        }
        function savedSession() {
          try {
            var token = localStorage.getItem('dsh-relay-token');
            var device = localStorage.getItem('dsh-relay-device');
            return token && device && /^[a-f0-9]{32}$/.test(device) ? { token: token, deviceId: device } : null;
          } catch (e) { return null; }
        }
        var saved = savedSession();
        if (saved) {
          // The relay cookie is memory-only and SameSite=Strict (a cross-site
          // click may not send it), but the long-lived token survives both.
          // Re-claim a session instead of asking for a pairing code again.
          fetch('/d/' + encodeURIComponent(saved.deviceId) + '/__claim', { headers: { 'x-dsh-relay-token': saved.token } })
            .then(function (res) { if (res.status === 200) location.replace('/d/' + encodeURIComponent(saved.deviceId) + '/'); else continueWithQuery(); })
            .catch(continueWithQuery);
        } else {
          continueWithQuery();
        }
      })();
    </script>
  `)
}

const ADMIN_BRAND_MARK = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="2.2" stroke="currentColor" stroke-width="1.7"/><rect x="13.5" y="13.5" width="7" height="7" rx="2.2" stroke="currentColor" stroke-width="1.7"/><path d="M10.5 7h3a4 4 0 0 1 4 4v2.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`

export function adminHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>DSH Relay · 管理台</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #080b12;
    --panel: #111826;
    --panel-2: #172133;
    --line: rgba(148, 163, 184, .14);
    --line-2: rgba(148, 163, 184, .24);
    --text: #edf2fb;
    --text-2: #a8b4c8;
    --text-3: #7b8aa2;
    --brand: #86a1ff;
    --brand-soft: rgba(98, 132, 244, .12);
    --ok: #5adca2;
    --ok-bg: rgba(90, 220, 162, .1);
    --warn: #f1c069;
    --warn-bg: rgba(241, 192, 105, .1);
    --bad: #ff8592;
    --bad-bg: rgba(255, 133, 146, .09);
    --mono: ui-monospace, SFMono-Regular, "Cascadia Code", Menlo, Consolas, monospace;
    --sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    --radius: 16px;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  [hidden] { display: none !important; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    min-height: 100vh; color: var(--text); font-family: var(--sans); font-size: 13.5px; line-height: 1.5;
    background:
      radial-gradient(1050px 500px at 50% -160px, rgba(98, 132, 244, .2), transparent 66%),
      radial-gradient(640px 420px at 94% 6%, rgba(56, 189, 248, .07), transparent 64%),
      var(--bg);
    -webkit-font-smoothing: antialiased;
  }
  button, input { font: inherit; }
  button { color: inherit; }
  a { color: inherit; }
  .wrap { width: min(1120px, 100% - 48px); margin: 0 auto; padding: 34px 0 76px; }
  .topbar { display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; margin-bottom: 28px; }
  .brand { display: flex; align-items: center; gap: 13px; min-width: 0; }
  .brand-mark { flex: none; width: 42px; height: 42px; display: grid; place-items: center; border-radius: 13px; color: #c8d5ff; border: 1px solid rgba(134, 161, 255, .34); background: linear-gradient(150deg, #263764, #131d35); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .08), 0 12px 30px rgba(0, 0, 0, .3); }
  .brand-kicker { font-size: 10.5px; font-weight: 650; letter-spacing: .16em; text-transform: uppercase; color: var(--brand); margin-bottom: 2px; }
  h1 { margin: 0; font-size: 21px; line-height: 1.25; font-weight: 650; letter-spacing: -.01em; }
  .top-actions { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
  .sync-pill { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 11px; border-radius: 999px; border: 1px solid var(--line); background: rgba(13, 19, 31, .66); color: var(--text-3); font-size: 11.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .sync-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 3px rgba(90, 220, 162, .14); }
  .sync-pill.is-error { color: var(--bad); border-color: rgba(255, 133, 146, .26); }
  .sync-pill.is-error .sync-dot { background: var(--bad); box-shadow: 0 0 0 3px rgba(255, 133, 146, .14); }
  .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 0 13px; border-radius: 10px; border: 1px solid var(--line); background: rgba(17, 24, 38, .86); color: var(--text); font-size: 12.5px; font-weight: 550; cursor: pointer; white-space: nowrap; transition: background .16s ease, border-color .16s ease, color .16s ease, transform .1s ease; }
  .btn:hover:not(:disabled) { background: var(--panel-2); border-color: var(--line-2); }
  .btn:active:not(:disabled) { transform: translateY(1px); }
  .btn:disabled { opacity: .5; cursor: default; }
  .btn svg { flex: none; }
  .btn-ghost { background: rgba(17, 24, 38, .55); color: var(--text-2); }
  .btn-ghost:hover:not(:disabled) { color: var(--text); }
  .btn-danger { color: var(--bad); border-color: rgba(255, 133, 146, .26); background: var(--bad-bg); }
  .btn-danger:hover:not(:disabled) { background: rgba(255, 133, 146, .16); border-color: rgba(255, 133, 146, .44); }
  .btn-danger-solid { color: #fff; border-color: rgba(255, 255, 255, .12); background: #b42318; }
  .btn-danger-solid:hover:not(:disabled) { background: #c53030; border-color: rgba(255, 255, 255, .2); }
  .btn-primary { color: #fff; border-color: rgba(255, 255, 255, .12); background: linear-gradient(180deg, #3a5dd9, #2f4ec4); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .18), 0 10px 24px rgba(42, 67, 170, .26); }
  .btn-primary:hover:not(:disabled) { background: linear-gradient(180deg, #4165e3, #3556c9); }
  button:focus-visible, input:focus-visible, summary:focus-visible, a:focus-visible { outline: 2px solid #a9bcff; outline-offset: 2px; }
  .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 28px; }
  .stat { position: relative; overflow: hidden; padding: 15px 17px 14px; border-radius: 14px; border: 1px solid var(--line); background: linear-gradient(180deg, rgba(19, 27, 43, .9), rgba(14, 21, 34, .92)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .028); }
  .stat-top { display: flex; align-items: center; gap: 7px; color: var(--text-2); font-size: 11.5px; }
  .stat-mark { width: 6px; height: 6px; border-radius: 2px; background: var(--text-3); }
  .stat:hover .stat-mark { background: var(--brand); }
  .stat-value { margin-top: 7px; font-size: 27px; line-height: 1.1; font-weight: 650; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
  .stat-hint { margin-top: 5px; color: var(--text-3); font-size: 11px; }
  .stat.is-ok .stat-mark { background: var(--ok); }
  .stat.is-brand .stat-mark { background: var(--brand); }
  .stat.is-warn .stat-mark { background: var(--warn); }
  .section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; flex-wrap: wrap; margin-bottom: 14px; }
  .section-head h2 { margin: 0 0 3px; font-size: 14.5px; font-weight: 600; letter-spacing: .01em; }
  .sub { margin: 0; color: var(--text-3); font-size: 12px; min-height: 18px; }
  .filters { display: inline-flex; align-items: center; gap: 3px; padding: 3px; border-radius: 12px; border: 1px solid var(--line); background: rgba(11, 17, 28, .68); }
  .filter-tab { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 11px; border: 0; border-radius: 9px; background: transparent; color: var(--text-2); font-size: 12px; cursor: pointer; white-space: nowrap; transition: background .16s ease, color .16s ease; }
  .filter-tab:hover { color: var(--text); background: rgba(255, 255, 255, .045); }
  .filter-tab.active { color: var(--text); background: #1b2740; box-shadow: inset 0 0 0 1px rgba(134, 161, 255, .28); }
  .filter-tab .count { min-width: 18px; padding: 1px 5px; border-radius: 999px; background: rgba(148, 163, 184, .12); color: var(--text-3); font-size: 10.5px; line-height: 1.4; font-variant-numeric: tabular-nums; }
  .filter-tab.active .count { background: rgba(134, 161, 255, .16); color: #c7d4ff; }
  .err-bar { margin-bottom: 12px; padding: 10px 12px; border-radius: 11px; border: 1px solid rgba(255, 133, 146, .28); background: var(--bad-bg); color: var(--bad); font-size: 12px; line-height: 1.6; }
  .err-bar:empty { display: none; }
  .device-card { position: relative; padding: 18px 20px 16px; border-radius: var(--radius); border: 1px solid var(--line); background: linear-gradient(180deg, rgba(19, 27, 43, .92), rgba(13, 20, 33, .95)); box-shadow: 0 18px 48px rgba(0, 0, 0, .24), inset 0 1px 0 rgba(255, 255, 255, .032); }
  .device-card + .device-card { margin-top: 12px; }
  .device-card[data-online="true"]::before { content: ""; position: absolute; left: -1px; top: 24px; bottom: 24px; width: 2px; border-radius: 0 2px 2px 0; background: linear-gradient(180deg, var(--ok), rgba(90, 220, 162, 0)); }
  .device-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
  .device-identity { min-width: 0; flex: 1 1 340px; }
  .device-title { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
  .device-title h3 { margin: 0; font-size: 16px; line-height: 1.35; font-weight: 600; letter-spacing: -.005em; overflow-wrap: anywhere; }
  .status-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 10.5px; line-height: 1.5; font-weight: 600; white-space: nowrap; border: 1px solid transparent; }
  .status-pill::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
  .status-online { color: var(--ok); background: var(--ok-bg); border-color: rgba(90, 220, 162, .2); }
  .status-offline { color: var(--warn); background: var(--warn-bg); border-color: rgba(241, 192, 105, .2); }
  .status-unlinked { color: var(--bad); background: var(--bad-bg); border-color: rgba(255, 133, 146, .22); }
  .id-row { display: flex; align-items: center; gap: 5px; margin-top: 5px; flex-wrap: wrap; }
  .id-label { color: var(--text-3); font-size: 11px; }
  .id-chip { padding: 1px 6px; border-radius: 6px; border: 1px solid rgba(148, 163, 184, .1); background: rgba(148, 163, 184, .06); color: #9eafc9; font-family: var(--mono); font-size: 10.5px; letter-spacing: .01em; overflow-wrap: anywhere; }
  .icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 0; border-radius: 6px; background: transparent; color: var(--text-3); cursor: pointer; transition: background .15s ease, color .15s ease; }
  .icon-btn:hover { background: rgba(148, 163, 184, .12); color: var(--text); }
  .device-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .facts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 18px; margin-top: 15px; padding-top: 13px; border-top: 1px solid var(--line); }
  .fact { min-width: 0; }
  .fact-label { display: block; margin-bottom: 2px; color: var(--text-3); font-size: 10.5px; letter-spacing: .015em; }
  .fact-value { display: block; color: var(--text-2); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
  .fact-value strong { color: var(--text); font-weight: 600; }
  .pair-panel { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 13px; padding: 11px 13px; border-radius: 12px; border: 1px solid rgba(134, 161, 255, .18); background: linear-gradient(135deg, rgba(98, 132, 244, .09), rgba(98, 132, 244, .025)); }
  .pair-panel.is-muted { border-color: var(--line); background: rgba(148, 163, 184, .03); }
  .pair-label { display: block; margin-bottom: 1px; color: var(--text-3); font-size: 10.5px; }
  .pair-code { display: inline-block; color: #dbe5ff; font-family: var(--mono); font-size: 22px; line-height: 1.3; font-weight: 650; letter-spacing: .13em; font-variant-numeric: tabular-nums; }
  .pair-code.is-muted { color: var(--text-3); font-size: 16px; letter-spacing: .05em; }
  .pair-meta { margin-top: 1px; color: var(--text-3); font-size: 11px; }
  .pair-meta.is-expired { color: var(--warn); }
  .pair-side { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .pair-link { display: inline-flex; align-items: center; gap: 4px; padding: 4px 6px; border-radius: 7px; color: #c4d2ff; font-size: 11.5px; text-decoration: none; white-space: nowrap; }
  .pair-link:hover { background: rgba(134, 161, 255, .1); }
  .tokens { margin-top: 12px; padding-top: 11px; border-top: 1px solid var(--line); }
  .tokens summary { display: flex; align-items: center; justify-content: space-between; gap: 10px; cursor: pointer; list-style: none; user-select: none; border-radius: 6px; }
  .tokens summary::-webkit-details-marker { display: none; }
  .tokens-summary-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .tokens-title { color: var(--text-2); font-size: 11.5px; font-weight: 550; }
  .token-counts { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
  .token-badge { padding: 1px 7px; border-radius: 999px; background: rgba(148, 163, 184, .09); color: var(--text-3); font-size: 10.5px; line-height: 1.5; }
  .token-badge.is-ok { color: var(--ok); background: var(--ok-bg); }
  .tokens-chevron { display: inline-flex; color: var(--text-3); transition: transform .16s ease; }
  .tokens[open] .tokens-chevron { transform: rotate(180deg); }
  .token-table-wrap { margin-top: 9px; border: 1px solid var(--line); border-radius: 11px; overflow-x: auto; background: rgba(7, 11, 19, .42); }
  table { width: 100%; min-width: 500px; border-collapse: collapse; font-size: 11.5px; }
  th { padding: 8px 12px; text-align: left; color: var(--text-3); font-size: 10.5px; font-weight: 500; white-space: nowrap; background: rgba(148, 163, 184, .035); border-bottom: 1px solid var(--line); }
  td { padding: 8px 12px; border-bottom: 1px solid var(--line); color: var(--text-2); white-space: nowrap; }
  tr:last-child td { border-bottom: 0; }
  td.mono { color: #9eb0cc; font-family: var(--mono); font-size: 11px; letter-spacing: .02em; }
  .token-state { display: inline-flex; align-items: center; gap: 5px; font-size: 10.5px; }
  .token-state::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
  .token-state.is-active { color: var(--ok); }
  .token-state.is-revoked { color: var(--warn); }
  .token-note { padding: 8px 12px; color: var(--text-3); font-size: 10.5px; border-top: 1px solid var(--line); }
  .token-empty { padding: 12px; color: var(--text-3); font-size: 11.5px; }
  .empty-state { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; padding: 48px 24px; border-radius: var(--radius); border: 1px dashed var(--line-2); background: rgba(13, 19, 31, .5); }
  .empty-icon { display: grid; place-items: center; width: 46px; height: 46px; margin-bottom: 4px; border-radius: 14px; color: var(--brand); background: var(--brand-soft); border: 1px solid rgba(134, 161, 255, .18); }
  .empty-state h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--text); }
  .empty-state p { margin: 0; max-width: 420px; color: var(--text-3); font-size: 12px; line-height: 1.7; }
  .center-wrap { min-height: calc(100vh - 110px); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 16px 0 48px; }
  .center-brand { display: flex; align-items: center; gap: 10px; margin-bottom: 22px; color: #dce5ff; font-weight: 600; font-size: 14px; }
  .boot-card { display: flex; align-items: center; gap: 10px; padding: 13px 16px; border-radius: 12px; border: 1px solid var(--line); background: rgba(17, 24, 38, .75); color: var(--text-2); font-size: 12px; }
  .spinner { width: 14px; height: 14px; border: 2px solid rgba(148, 163, 184, .25); border-top-color: var(--brand); border-radius: 50%; animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .login-card { width: min(100%, 390px); padding: 27px 25px 24px; border-radius: 20px; border: 1px solid var(--line); background: linear-gradient(180deg, rgba(20, 28, 45, .95), rgba(12, 18, 30, .98)); box-shadow: 0 30px 80px rgba(0, 0, 0, .44), inset 0 1px 0 rgba(255, 255, 255, .05); }
  .login-kicker { color: var(--brand); font-size: 10.5px; font-weight: 650; letter-spacing: .15em; text-transform: uppercase; margin-bottom: 7px; }
  .login-card h2 { margin: 0 0 7px; font-size: 20px; font-weight: 650; letter-spacing: -.01em; }
  .login-sub { margin: 0 0 21px; color: var(--text-2); font-size: 12.5px; line-height: 1.65; }
  .field-label { display: block; margin-bottom: 7px; color: var(--text-2); font-size: 12px; font-weight: 550; }
  .input-wrap { position: relative; }
  .text-input { width: 100%; height: 42px; padding: 0 12px; border-radius: 11px; border: 1px solid rgba(148, 163, 184, .22); background: rgba(7, 11, 19, .64); color: var(--text); font-size: 14px; outline: none; transition: border-color .16s ease, box-shadow .16s ease; }
  .text-input::placeholder { color: #66758b; }
  .text-input:focus { border-color: rgba(134, 161, 255, .7); box-shadow: 0 0 0 4px rgba(98, 132, 244, .13); }
  .input-wrap .text-input { padding-right: 58px; }
  .pw-toggle { position: absolute; top: 50%; right: 6px; transform: translateY(-50%); min-height: 34px; padding: 0 10px; border: 0; border-radius: 7px; background: transparent; color: var(--text-3); font-size: 11px; cursor: pointer; }
  .pw-toggle:hover { color: var(--text); background: rgba(148, 163, 184, .1); }
  .login-btn { width: 100%; height: 42px; margin-top: 14px; }
  .login-error { margin-top: 10px; color: var(--bad); font-size: 12px; line-height: 1.5; min-height: 18px; }
  .login-note { margin-top: 17px; padding-top: 14px; border-top: 1px solid var(--line); color: var(--text-3); font-size: 11px; line-height: 1.65; }
  .confirm-dialog { border: 0; padding: 0; margin: auto; background: transparent; color: var(--text); width: min(420px, calc(100vw - 32px)); }
  .confirm-dialog::backdrop { background: rgba(3, 6, 12, .68); backdrop-filter: blur(4px); }
  .confirm-card { display: flex; flex-direction: column; gap: 14px; padding: 22px; border-radius: 18px; border: 1px solid var(--line-2); background: #131b2b; box-shadow: 0 30px 80px rgba(0, 0, 0, .55); }
  .confirm-head { display: flex; gap: 12px; align-items: flex-start; }
  .confirm-icon { flex: none; width: 32px; height: 32px; display: grid; place-items: center; border-radius: 10px; color: var(--bad); background: var(--bad-bg); border: 1px solid rgba(255, 133, 146, .24); font-weight: 700; }
  .confirm-head h2 { margin: 1px 0 5px; font-size: 15px; font-weight: 600; }
  .confirm-head p { margin: 0; color: var(--text-2); font-size: 12.5px; line-height: 1.7; }
  .confirm-actions { display: flex; justify-content: flex-end; gap: 8px; }
  .toast { position: fixed; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom)); z-index: 30; max-width: calc(100vw - 32px); transform: translate(-50%, 10px); opacity: 0; pointer-events: none; padding: 10px 15px; border-radius: 11px; border: 1px solid var(--line-2); background: #182235; color: var(--text); font-size: 12px; box-shadow: 0 18px 45px rgba(0, 0, 0, .42); transition: opacity .18s ease, transform .18s ease; }
  .toast.show { opacity: 1; transform: translate(-50%, 0); }
  @media (max-width: 860px) { .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 600px) {
    .wrap { width: calc(100% - 28px); padding: 20px 0 52px; }
    .topbar { gap: 12px; margin-bottom: 20px; align-items: flex-start; }
    .brand-mark { width: 38px; height: 38px; border-radius: 12px; }
    h1 { font-size: 18px; }
    .top-actions { width: 100%; }
    .sync-pill { flex: 1; justify-content: center; }
    .stats { gap: 9px; margin-bottom: 22px; }
    .stat { padding: 12px 13px; }
    .stat-value { font-size: 23px; }
    .section-head { align-items: flex-start; }
    .filters { width: 100%; }
    .filter-tab { flex: 1; justify-content: center; }
    .device-card { padding: 15px 14px 13px; }
    .device-actions { width: 100%; }
    .device-actions .btn { flex: 1; }
    .facts { gap: 9px 12px; }
    .pair-code { font-size: 20px; }
    .login-card { padding: 23px 19px 20px; }
    .confirm-actions .btn { flex: 1; }
    .btn { min-height: 44px; }
    .filter-tab { min-height: 44px; }
    .icon-btn { width: 44px; height: 44px; margin: -8px -6px -8px 0; }
    .pw-toggle { min-height: 44px; padding: 0 12px; }
    .input-wrap .text-input { height: 48px; }
  }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; animation: none !important; } }
</style>
</head>
<body>
  <div class="wrap">
    <div class="center-wrap" id="bootView" role="status" aria-live="polite">
      <div class="center-brand"><span class="brand-mark">${ADMIN_BRAND_MARK}</span><span>DSH Relay</span></div>
      <div class="boot-card"><span class="spinner" aria-hidden="true"></span><span>正在载入中继状态…</span></div>
    </div>

    <div class="center-wrap" id="loginView" hidden>
      <div class="center-brand"><span class="brand-mark">${ADMIN_BRAND_MARK}</span><span>DSH Relay</span></div>
      <form class="login-card" id="loginForm" novalidate>
        <div class="login-kicker">Admin console</div>
        <h2>登录管理台</h2>
        <p class="login-sub">输入服务器上配置的管理口令（<code>--admin-token</code>、<code>ADMIN_TOKEN</code>），查看并管理已连接的中继设备。</p>
        <label class="field-label" for="pw">管理口令</label>
        <div class="input-wrap">
          <input class="text-input" type="password" id="pw" autocomplete="current-password" placeholder="输入管理口令" aria-describedby="loginErr">
          <button type="button" class="pw-toggle" id="pwToggle" aria-label="显示口令">显示</button>
        </div>
        <button class="btn btn-primary login-btn" id="loginBtn" type="submit">登录</button>
        <div class="login-error" id="loginErr" role="alert" aria-live="assertive"></div>
        <div class="login-note">口令只用于换取本次浏览器的短期 HttpOnly 会话，不会保存在页面或本地存储中。</div>
      </form>
    </div>

    <div id="app" hidden>
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark">${ADMIN_BRAND_MARK}</span>
          <div>
            <div class="brand-kicker">DSH Remote</div>
            <h1>中继管理台</h1>
          </div>
        </div>
        <div class="top-actions">
          <span class="sync-pill" id="syncPill"><span class="sync-dot" aria-hidden="true"></span><span id="syncText">正在同步</span></span>
          <button class="btn btn-ghost" id="refreshBtn" type="button" title="立即刷新">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            刷新
          </button>
          <button class="btn btn-ghost" id="logoutBtn" type="button">退出</button>
        </div>
      </header>

      <section class="stats" aria-label="中继概览">
        <div class="stat">
          <div class="stat-top"><span class="stat-mark" aria-hidden="true"></span>已注册设备</div>
          <div class="stat-value" id="statTotal">—</div>
          <div class="stat-hint">连接过本中继的桌面端</div>
        </div>
        <div class="stat is-ok">
          <div class="stat-top"><span class="stat-mark" aria-hidden="true"></span>主机在线</div>
          <div class="stat-value" id="statOnline">—</div>
          <div class="stat-hint">当前可接受手机连接</div>
        </div>
        <div class="stat is-brand">
          <div class="stat-top"><span class="stat-mark" aria-hidden="true"></span>手机会话</div>
          <div class="stat-value" id="statPhones">—</div>
          <div class="stat-hint">正在使用中的移动端会话</div>
        </div>
        <div class="stat is-warn">
          <div class="stat-top"><span class="stat-mark" aria-hidden="true"></span>可用配对码</div>
          <div class="stat-value" id="statPairs">—</div>
          <div class="stat-hint">10 分钟内有效的配对码</div>
        </div>
      </section>

      <section aria-labelledby="devicesTitle">
        <div class="section-head">
          <div>
            <h2 id="devicesTitle">设备</h2>
            <p class="sub" id="subline">等待加载设备状态</p>
          </div>
          <div class="filters" id="tabs" role="group" aria-label="筛选设备" style="display:none"></div>
        </div>
        <div class="err-bar" id="err" role="alert" aria-live="assertive"></div>
        <div id="panel"></div>
      </section>
    </div>
  </div>

  <dialog class="confirm-dialog" id="confirmDialog" aria-labelledby="confirmTitle" aria-describedby="confirmText">
    <form method="dialog" class="confirm-card">
      <div class="confirm-head">
        <div class="confirm-icon" aria-hidden="true">!</div>
        <div>
          <h2 id="confirmTitle">确认操作</h2>
          <p id="confirmText"></p>
        </div>
      </div>
      <div class="confirm-actions">
        <button class="btn btn-ghost" value="cancel" type="submit">取消</button>
        <button class="btn btn-danger-solid" value="confirm" id="confirmOk" type="submit">确认</button>
      </div>
    </form>
  </dialog>

  <div class="toast" id="toast" role="status" aria-live="polite"></div>

<script>
(function () {
  var bootView = document.getElementById('bootView');
  var loginView = document.getElementById('loginView');
  var app = document.getElementById('app');
  var errEl = document.getElementById('err');
  var panelEl = document.getElementById('panel');
  var tabsEl = document.getElementById('tabs');
  var sub = document.getElementById('subline');
  var toastEl = document.getElementById('toast');
  var syncPill = document.getElementById('syncPill');
  var syncText = document.getElementById('syncText');
  var refreshBtn = document.getElementById('refreshBtn');
  var logoutBtn = document.getElementById('logoutBtn');
  var loginForm = document.getElementById('loginForm');
  var pwInput = document.getElementById('pw');
  var loginBtn = document.getElementById('loginBtn');
  var loginErr = document.getElementById('loginErr');
  var pwToggle = document.getElementById('pwToggle');
  var confirmDialog = document.getElementById('confirmDialog');
  var confirmTitle = document.getElementById('confirmTitle');
  var confirmText = document.getElementById('confirmText');
  var confirmOk = document.getElementById('confirmOk');
  var timer = null;
  var loadSeq = 0;
  var toastTimer = null;
  var lastState = null;
  var filter = 'all';
  var pendingConfirm = null;
  var view = 'boot';

  var COPY_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M5 15V6a2 2 0 0 1 2-2h9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  var CHEVRON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ARROW = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var EMPTY_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="2.2" stroke="currentColor" stroke-width="1.7"/><rect x="13.5" y="13.5" width="7" height="7" rx="2.2" stroke="currentColor" stroke-width="1.7"/><path d="M10.5 7h3a4 4 0 0 1 4 4v2.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

  function setView(next) {
    view = next;
    bootView.hidden = next !== 'boot';
    loginView.hidden = next !== 'login';
    app.hidden = next !== 'app';
    if (next === 'login' && lastState) {
      lastState = null;
      tabsEl.innerHTML = '';
      tabsEl.style.display = 'none';
      panelEl.innerHTML = '';
      sub.textContent = '请先登录';
    }
    if (next === 'login' && document.activeElement !== pwInput) setTimeout(function () { pwInput.focus(); }, 30);
  }
  function showToast(text) { toastEl.textContent = text; toastEl.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2400); }
  function setError(text) { errEl.textContent = text || ''; }
  function setLoginError(text) { loginErr.textContent = text || ''; }
  function fmtTime(ms) { if (!ms) return '—'; var d = new Date(ms); function p(n) { return n < 10 ? '0' + n : '' + n; } return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function fmtClock(ms) { var d = new Date(ms); function p(n) { return n < 10 ? '0' + n : '' + n; } return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
  function since(ms) { if (!ms) return '—'; var s = Math.max(1, Math.floor((Date.now() - ms) / 1000)); if (s < 60) return s + ' 秒前'; if (s < 3600) return Math.floor(s / 60) + ' 分钟前'; if (s < 86400) return Math.floor(s / 3600) + ' 小时前'; return Math.floor(s / 86400) + ' 天前'; }
  function esc(value) { return String(value).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function formatCode(code) { var c = String(code || ''); return c.length === 6 ? c.slice(0, 3) + ' ' + c.slice(3) : c; }
  function fallbackCopy(text) {
    try {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      var ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch (e) { return false; }
  }
  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function renderStats(devices) { var online = 0, phones = 0, pairs = 0; devices.forEach(function (d) { if (d.online) online++; phones += d.phoneSessions || 0; if (d.pairActive) pairs++; }); document.getElementById('statTotal').textContent = String(devices.length); document.getElementById('statOnline').textContent = String(online); document.getElementById('statPhones').textContent = String(phones); document.getElementById('statPairs').textContent = String(pairs); }
  function renderTabs(devices) {
    var online = devices.filter(function (d) { return d.online; }).length;
    var offline = devices.length - online;
    var defs = [['all', '全部', devices.length], ['online', '在线', online], ['offline', '离线', offline]];
    if (devices.length === 0) { tabsEl.style.display = 'none'; tabsEl.innerHTML = ''; return; }
    tabsEl.style.display = 'inline-flex';
    var hadFocus = tabsEl.contains(document.activeElement);
    var html = defs.map(function (d) {
      var active = filter === d[0];
      return '<button type="button" class="filter-tab' + (active ? ' active' : '') + '" data-filter="' + d[0] + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + d[1] + '<span class="count">' + d[2] + '</span></button>';
    }).join('');
    if (tabsEl.innerHTML !== html) {
      tabsEl.innerHTML = html;
      var buttons = tabsEl.querySelectorAll('button');
      for (var i = 0; i < buttons.length; i++) buttons[i].addEventListener('click', function () { filter = this.getAttribute('data-filter'); if (lastState) renderState(lastState); });
    }
    if (hadFocus) { var activeTab = tabsEl.querySelector('[data-filter="' + filter + '"]'); if (activeTab) activeTab.focus(); }
  }
  function tokenSection(d) { var activeCount = d.tokenActive || 0; var total = d.tokenTotal || 0; var tokens = d.tokens || []; var hidden = total - tokens.length; var head = '<summary data-focus-key="tokens-' + esc(d.deviceId) + '"><span class="tokens-summary-left"><span class="tokens-title">访问令牌</span><span class="token-counts"><span class="token-badge is-ok">' + activeCount + ' 活跃</span><span class="token-badge">共 ' + total + ' 条</span></span></span><span class="tokens-chevron">' + CHEVRON + '</span></summary>'; if (tokens.length === 0) return '<details class="tokens" data-token-device="' + esc(d.deviceId) + '">' + head + '<div class="token-empty">无令牌记录</div></details>'; var rows = '<div class="token-table-wrap"><table><thead><tr><th scope="col">令牌指纹（sha256 前缀）</th><th scope="col">签发时间</th><th scope="col">状态</th></tr></thead><tbody>'; for (var j = 0; j < tokens.length; j++) { var t = tokens[j]; var state = t.revokedAt ? '<span class="token-state is-revoked">已吊销 · ' + esc(since(t.revokedAt)) + '</span>' : '<span class="token-state is-active">有效</span>'; rows += '<tr><td class="mono">' + esc(t.sha) + '</td><td>' + esc(fmtTime(t.createdAt)) + '</td><td>' + state + '</td></tr>'; } rows += '</tbody></table></div>'; if (hidden > 0) rows += '<div class="token-note">已折叠 ' + hidden + ' 条更早的已吊销记录（30 天后自动清理）</div>'; return '<details class="tokens" data-token-device="' + esc(d.deviceId) + '">' + head + rows + '</details>'; }
  function fact(label, valueHtml) { return '<div class="fact"><span class="fact-label">' + label + '</span><span class="fact-value">' + valueHtml + '</span></div>'; }

  function deviceHtml(d) {
    var status = d.online ? '<span class="status-pill status-online">在线</span>' : (d.hostName ? '<span class="status-pill status-offline">离线</span>' : '<span class="status-pill status-unlinked">未连接</span>');
    var idShort = d.deviceId.slice(0, 10) + '…' + d.deviceId.slice(-4);
    var actions = d.online
      ? '<button type="button" class="btn btn-ghost" data-action="disconnect" data-focus-key="disconnect-' + esc(d.deviceId) + '" data-device="' + esc(d.deviceId) + '">断开手机</button>' + '<button type="button" class="btn btn-danger" data-action="revoke" data-focus-key="revoke-' + esc(d.deviceId) + '" data-device="' + esc(d.deviceId) + '">吊销设备</button>'
      : '<button type="button" class="btn btn-danger" data-action="remove" data-focus-key="remove-' + esc(d.deviceId) + '" data-device="' + esc(d.deviceId) + '">删除设备</button>';
    var pair;
    if (d.pairActive && d.pairCode) { var remaining = Math.max(1, Math.ceil((d.pairExpiresAt - Date.now()) / 60000)); pair = '<div class="pair-panel"><div><span class="pair-label">当前配对码</span><span class="pair-code">' + esc(formatCode(d.pairCode)) + '</span><div class="pair-meta">有效期至 ' + esc(fmtTime(d.pairExpiresAt)) + ' · 剩余约 ' + remaining + ' 分钟</div></div><div class="pair-side"><a class="pair-link" data-focus-key="pair-' + esc(d.deviceId) + '" href="/pair" target="_blank" rel="noreferrer">打开配对页 ' + ARROW + '</a></div></div>'; }
    else if (d.online) { pair = '<div class="pair-panel is-muted"><div><span class="pair-label">配对码</span><span class="pair-code is-muted">暂无可用配对码</span><div class="pair-meta">在桌面端「设置 → 手机连接」点击刷新生成新的配对码。</div></div></div>'; }
    else { pair = '<div class="pair-panel is-muted"><div><span class="pair-label">配对码</span><span class="pair-code is-muted">设备离线</span><div class="pair-meta">桌面端重新连接中继后会生成新的配对码。</div></div></div>'; }
    var phones = d.phoneSessions > 0 ? '<strong>' + d.phoneSessions + '</strong> 个在线' : '无在线会话';
    var connected = d.online && d.connectedAt ? since(d.connectedAt) + '接入' : '—';
    return '<article class="device-card" data-online="' + (d.online ? 'true' : 'false') + '"><div class="device-head"><div class="device-identity"><div class="device-title"><h3>' + esc(d.hostName || '未命名主机') + '</h3>' + status + '</div><div class="id-row"><span class="id-label">设备 ID</span><code class="id-chip" title="' + esc(d.deviceId) + '">' + esc(idShort) + '</code><button type="button" class="icon-btn" data-copy="' + esc(d.deviceId) + '" data-focus-key="copy-' + esc(d.deviceId) + '" aria-label="复制完整设备 ID" title="复制完整设备 ID">' + COPY_ICON + '</button></div></div><div class="device-actions">' + actions + '</div></div><div class="facts">' + fact('注册时间', esc(fmtTime(d.createdAt))) + fact('最后心跳', d.lastSeen ? esc(since(d.lastSeen)) : '—') + fact('手机会话', phones) + fact('本次连接', esc(connected)) + '</div>' + pair + tokenSection(d) + '</article>';
  }

  function renderState(state) {
    lastState = state;
    var devices = state.devices || [];
    var online = devices.filter(function (d) { return d.online; }).length;
    sub.textContent = devices.length ? '共 ' + devices.length + ' 台设备 · ' + online + ' 台主机在线' : '等待桌面端连接中继';
    syncText.textContent = state.now ? '更新于 ' + fmtClock(state.now) : '已同步';
    syncPill.classList.remove('is-error');
    var activeEl = document.activeElement;
    var activeKey = activeEl && panelEl.contains(activeEl) ? activeEl.getAttribute('data-focus-key') : null;
    var openTokens = {};
    var openDetails = panelEl.querySelectorAll('details.tokens[open]');
    for (var oi = 0; oi < openDetails.length; oi++) openTokens[openDetails[oi].getAttribute('data-token-device')] = true;
    renderStats(devices);
    renderTabs(devices);
    if (devices.length === 0) {
      panelEl.innerHTML = '<div class="empty-state"><div class="empty-icon">' + EMPTY_ICON + '</div><h3>还没有设备连接</h3><p>在桌面端 DSH 打开「设置 → 手机连接」，填写中继地址与令牌并连接。桌面端注册后，会出现在这里。</p></div>';
      return;
    }
    var shown = devices.filter(function (d) { if (filter === 'online') return d.online; if (filter === 'offline') return !d.online; return true; });
    if (shown.length === 0) {
      panelEl.innerHTML = '<div class="empty-state"><div class="empty-icon">' + EMPTY_ICON + '</div><h3>没有匹配的设备</h3><p>当前筛选条件下暂无设备，试试切换到「全部」。</p></div>';
      return;
    }
    panelEl.innerHTML = shown.map(deviceHtml).join('');
    var details = panelEl.querySelectorAll('details.tokens');
    for (var di = 0; di < details.length; di++) { if (openTokens[details[di].getAttribute('data-token-device')]) details[di].open = true; }
    attachActions();
    if (activeKey) {
      var candidates = panelEl.querySelectorAll('[data-focus-key]');
      for (var fi = 0; fi < candidates.length; fi++) { if (candidates[fi].getAttribute('data-focus-key') === activeKey) { candidates[fi].focus(); break; } }
    }
  }
  function attachActions() {
    var copyButtons = panelEl.querySelectorAll('button[data-copy]');
    for (var c = 0; c < copyButtons.length; c++) copyButtons[c].addEventListener('click', function () { var value = this.getAttribute('data-copy'); copyText(value).then(function (ok) { showToast(ok ? '设备 ID 已复制' : '复制失败，请手动选择'); }); });
    var buttons = panelEl.querySelectorAll('button[data-action]');
    for (var i = 0; i < buttons.length; i++) buttons[i].addEventListener('click', function () {
      var btn = this; var device = btn.getAttribute('data-device'); var action = btn.getAttribute('data-action'); var label = device.slice(0, 8) + '…';
      var meta = action === 'revoke' ? { title: '吊销设备', okText: '吊销设备', verb: '吊销', text: '将作废 ' + label + ' 的全部令牌并断开所有手机，桌面端需要刷新生成新的配对码。' } : action === 'remove' ? { title: '删除设备', okText: '删除设备', verb: '删除', text: '将清除 ' + label + ' 的注册信息、全部令牌与配对记录，不可恢复。若桌面端仍在中继上连接，它会以新设备身份重新注册。' } : { title: '断开会话', okText: '断开手机', verb: '断开', text: '将断开 ' + label + ' 当前所有手机连接，桌面端保持在线。' };
      askConfirm(meta, function () { runAction(action, device, btn, meta); });
    });
  }

  function askConfirm(meta, onConfirm) { if (typeof confirmDialog.showModal !== 'function') { if (window.confirm(meta.text)) onConfirm(); return; } confirmTitle.textContent = meta.title; confirmText.textContent = meta.text; confirmOk.textContent = meta.okText; pendingConfirm = onConfirm; confirmDialog.returnValue = ''; confirmDialog.showModal(); }
  if (confirmDialog) confirmDialog.addEventListener('close', function () { var cb = pendingConfirm; pendingConfirm = null; if (confirmDialog.returnValue === 'confirm' && cb) cb(); });
  function runAction(action, device, btn, meta) { var oldLabel = btn.textContent; btn.disabled = true; btn.textContent = '处理中…'; doAction(action, device).then(function (res) { if (!res.ok) throw new Error(res.error && res.error.message || '操作失败'); setError(''); showToast(meta.verb + '成功'); void loadState(); }).catch(function (e) { btn.disabled = false; btn.textContent = oldLabel; var message = e.message || '操作失败'; setError(message); showToast(message); }); }
  function doAction(action, device) { return fetch('/admin/api/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deviceId: device }) }).then(function (r) { return r.json(); }); }

  function loadState() {
    if (timer) { clearTimeout(timer); timer = null; }
    var seq = ++loadSeq;
    refreshBtn.disabled = true;
    return fetch('/admin/api/state', { headers: { 'Accept': 'application/json' } }).then(function (r) {
      if (r.status === 401) throw { code: 'UNAUTHORIZED' };
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (state) {
      if (seq !== loadSeq) return;
      setError('');
      setView('app');
      renderState(state);
      timer = setTimeout(loadState, 8000);
    }).catch(function (e) {
      if (seq !== loadSeq) return;
      if (e && e.code === 'UNAUTHORIZED') { if (view !== 'login') setView('login'); return; }
      if (view === 'app') {
        setError('无法加载中继状态：' + (e.message || e));
        syncPill.classList.add('is-error');
        syncText.textContent = '同步失败';
        timer = setTimeout(loadState, 8000);
      } else if (view === 'boot') {
        setView('login');
        setLoginError('无法连接中继服务，请稍后重试');
      }
    }).finally(function () { if (seq === loadSeq) refreshBtn.disabled = false; });
  }
  function login() {
    var password = pwInput.value; if (!password) { setLoginError('请输入管理口令'); pwInput.focus(); return; }
    loginBtn.disabled = true; loginBtn.textContent = '登录中…'; setLoginError('');
    fetch('/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: password }) }).then(function (r) { return r.json().then(function (j) { return { r: r, j: j }; }); }).then(function (x) { if (!x.r.ok || !x.j.ok) { setLoginError((x.j && x.j.error && x.j.error.message) || '口令错误，请重试'); pwInput.select(); return; } pwInput.value = ''; setLoginError(''); setView('boot'); void loadState(); }).catch(function () { setLoginError('网络错误，请检查中继服务是否在线'); }).finally(function () { loginBtn.disabled = false; loginBtn.textContent = '登录'; });
  }
  loginForm.addEventListener('submit', function (event) { event.preventDefault(); login(); });
  pwToggle.addEventListener('click', function () { var show = pwInput.type === 'password'; pwInput.type = show ? 'text' : 'password'; pwToggle.textContent = show ? '隐藏' : '显示'; pwToggle.setAttribute('aria-label', show ? '隐藏口令' : '显示口令'); pwInput.focus(); });
  refreshBtn.addEventListener('click', function () { void loadState(); });
  logoutBtn.addEventListener('click', function () {
    logoutBtn.disabled = true;
    if (timer) { clearTimeout(timer); timer = null; }
    var seq = ++loadSeq;
    fetch('/admin/logout', { method: 'POST' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); }).then(function () {
      if (seq !== loadSeq) return;
      refreshBtn.disabled = false;
      logoutBtn.disabled = false;
      pwInput.value = '';
      setLoginError('');
      setError('');
      setView('login');
    }).catch(function (e) {
      if (seq !== loadSeq) return;
      logoutBtn.disabled = false;
      refreshBtn.disabled = false;
      setError('退出失败：' + (e.message || e));
      showToast('退出失败，请重试');
      if (view === 'app') timer = setTimeout(loadState, 8000);
    });
  });
  void loadState();
})();
</script>
</body>
</html>`;
}