import React, { useCallback, useEffect, useState } from 'react';
import { X, ShieldAlert, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../services/cashierApi';

/**
 * Staff finance console (role-gated server-side: SUPPORT read-only, FINANCE redemptions/KYC/crypto/refunds/catalog,
 * ADMIN adjustments/account status). The UI is a convenience only - every action is re-authorised by the API,
 * sensitive actions require a fresh password step-up, and everything lands in the immutable audit trail.
 */
const CSS = `
.ad-overlay{position:fixed;inset:0;z-index:9500;background:rgba(3,3,8,.92);display:flex;align-items:stretch;justify-content:center;padding:max(8px,env(safe-area-inset-top)) 8px max(8px,env(safe-area-inset-bottom))}
.ad-panel{width:min(1260px,100%);background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:12px;display:flex;flex-direction:column;overflow:hidden;font-family:system-ui,-apple-system,sans-serif}
.ad-head{display:flex;justify-content:space-between;align-items:center;padding:10px 16px;border-bottom:1px solid #30363d}
.ad-tabs{display:flex;gap:4px;padding:8px 12px;flex-wrap:wrap;border-bottom:1px solid #30363d}
.ad-tab{min-height:48px;padding:0 14px;border-radius:8px;border:1px solid #30363d;background:#161b22;color:#c9d1d9;cursor:pointer}
.ad-tab.on{background:#1f6feb;border-color:#1f6feb;color:#fff}
.ad-body{padding:14px 16px;overflow:auto;flex:1}
.ad-table{width:100%;border-collapse:collapse;font-size:.8rem}
.ad-table th,.ad-table td{padding:6px;border-bottom:1px solid #21262d;text-align:left;vertical-align:top}
.ad-btn{min-height:40px;padding:0 12px;border-radius:8px;border:1px solid #30363d;background:#238636;color:#fff;cursor:pointer}
.ad-btn.red{background:#b62324}.ad-btn.gray{background:#21262d}.ad-btn.blue{background:#1f6feb}
.ad-in{min-height:40px;padding:0 10px;border-radius:8px;border:1px solid #30363d;background:#0d1117;color:#e6edf3;min-width:0}
.ad-err{background:#3b1219;border:1px solid #f85149;color:#ffaba8;padding:8px 10px;border-radius:8px;margin:8px 0}
.ad-ok{background:#12261e;border:1px solid #2ea043;color:#7ee2a8;padding:8px 10px;border-radius:8px;margin:8px 0}
.ad-flag{display:inline-block;margin:1px 3px 1px 0;padding:1px 6px;border-radius:999px;background:#5a3e00;color:#ffd33d;font-size:.7rem}
.ad-badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.72rem;font-weight:700}
.ad-badge.ok{background:#12261e;color:#7ee2a8;border:1px solid #2ea043}
.ad-badge.off{background:#21262d;color:#8b949e;border:1px solid #30363d}
.ad-badge.warn{background:#3b2b00;color:#ffd33d;border:1px solid #9e6a03}
.ad-kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-bottom:16px}
.ad-kpi{background:#161b22;border:1px solid #30363d;border-radius:10px;padding:10px 12px}
.ad-kpi small{display:block;color:#8b949e;font-size:.72rem;text-transform:uppercase;letter-spacing:.04em}
.ad-kpi strong{font-size:1.25rem;color:#e6edf3}
.ad-mono{font-family:ui-monospace,Menlo,monospace;font-size:.72rem;word-break:break-all}
.ad-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}
`;
const usd = (c) => `$${(Number(c || 0) / 100).toFixed(2)}`;
const errText = (e) => (e instanceof ApiError ? `${e.message}${e.code ? ` (${e.code})` : ''}` : 'Request failed.');
function triggerCsvDownload(filename, csv) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function AdminFinanceConsole({ isOpen, onClose }) {
  const [me, setMe] = useState(null);
  const [tab, setTab] = useState('overview');
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState({ t: '', s: '' });
  const [login, setLogin] = useState({ email: '', password: '' });
  const [playerId, setPlayerId] = useState('');
  const [purchaseQuery, setPurchaseQuery] = useState('');
  const [purchaseStatus, setPurchaseStatus] = useState('');
  const flash = (t, s) => setMsg({ t, s });

  const load = useCallback(async (which = tab, opts = {}) => {
    if (which === 'player') return;
    try {
      if (which === 'overview') {
        const [sum, prov, errs] = await Promise.all([
          api.admin.get('payments/summary'),
          api.admin.get('providers/status'),
          api.admin.get('webhook-errors'),
        ]);
        setData({ summary: sum.summary, providers: prov.providers, webhooks: errs });
        return;
      }
      if (which === 'purchases') {
        const q = opts.q !== undefined ? opts.q : purchaseQuery;
        const st = opts.status !== undefined ? opts.status : purchaseStatus;
        const qs = new URLSearchParams();
        if (q.trim()) qs.set('q', q.trim());
        if (st) qs.set('status', st);
        setData(await api.admin.get(`purchases${qs.toString() ? `?${qs.toString()}` : ''}`));
        return;
      }
      if (which === 'embedded') {
        const [w, onr, off] = await Promise.all([
          api.admin.get('crypto-wallets'),
          api.admin.get('onramp-orders'),
          api.admin.get('offramp-orders'),
        ]);
        setData({ wallets: w.wallets || [], onramps: onr.orders || [], offramps: off.orders || [] });
        return;
      }
      if (which === 'retention') {
        setData(await api.admin.get('analytics/retention'));
        return;
      }
      if (which === 'events_promos') {
        const [ev, pr] = await Promise.all([api.admin.get('events'), api.admin.get('promos')]);
        setData({ events: ev.events || [], promos: pr.promos || [] });
        return;
      }
      if (which === 'config_mod') {
        const [cfg, flg] = await Promise.all([api.admin.get('config'), api.admin.get('community/flagged')]);
        setData({ ...cfg, flagged: flg.messages || [] });
        return;
      }
      const paths = { redemptions: 'redemptions', mail_payouts: 'mail-payouts', failed: 'failed-payments', crypto: 'crypto-transfers', jackpots: 'jackpots/health', reconciliation: 'reconciliation', audit: 'audit' };
      setData(await api.admin.get(paths[which]));
    } catch (e) { flash('err', errText(e)); }
  }, [tab, purchaseQuery, purchaseStatus]);

  useEffect(() => {
    if (!isOpen || !api.hasSession()) return;
    api.me().then((d) => (['SUPPORT', 'FINANCE', 'ADMIN'].includes(d.user.role) ? setMe(d.user) : setMe(null))).catch(() => setMe(null));
  }, [isOpen]);
  useEffect(() => { if (me) { setData(null); load(tab); } }, [me, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Runs a sensitive action; if the API asks for step-up, prompts for the password once and retries. */
  const act = async (fn, okText) => {
    try {
      try { await fn(); } catch (e) {
        if (e instanceof ApiError && e.code === 'STEP_UP_REQUIRED') {
          const pw = window.prompt('Re-enter your password to authorise this action:');
          if (!pw) return;
          await api.stepUp(pw);
          await fn();
        } else throw e;
      }
      flash('ok', okText || 'Done.');
      load();
    } catch (e) { flash('err', errText(e)); }
  };

  if (!isOpen) return null;
  if (!me) {
    return (
      <div className="ad-overlay"><style>{CSS}</style>
        <div className="ad-panel" style={{ maxWidth: 420, margin: 'auto', height: 'auto' }}>
          <div className="ad-head"><b><ShieldAlert size={16} /> Staff sign-in</b><button className="ad-btn gray" onClick={onClose}><X size={16} /></button></div>
          <form className="ad-body" onSubmit={async (e) => { e.preventDefault(); try { const d = await api.login(login); if (!['SUPPORT', 'FINANCE', 'ADMIN'].includes(d.user.role)) { await api.logout(); throw new ApiError(403, 'FORBIDDEN', 'Not a staff account.'); } setMe(d.user); flash('', ''); } catch (er) { flash('err', errText(er)); } }}>
            {msg.s && <div className="ad-err">{msg.s}</div>}
            <p><input className="ad-in" style={{ width: '100%' }} type="email" placeholder="Staff email" value={login.email} onChange={(e) => setLogin({ ...login, email: e.target.value })} /></p>
            <p><input className="ad-in" style={{ width: '100%' }} type="password" placeholder="Password" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} /></p>
            <button className="ad-btn">Sign in</button>
          </form>
        </div>
      </div>
    );
  }

  const canFinance = ['FINANCE', 'ADMIN'].includes(me.role);
  const canAdmin = me.role === 'ADMIN';
  const tabs = [
    ['overview', 'Overview & Providers'],
    ['retention', 'Retention & Satisfaction'],
    ['events_promos', 'Events & Promos'],
    ['config_mod', 'Config & Moderation'],
    ['embedded', 'Embedded Wallets & Ramps'],
    ['purchases', 'Purchases'],
    ['mail_payouts', 'Mail Payouts'],
    ['redemptions', 'Redemptions'],
    ['failed', 'Failed / Disputed'],
    ['crypto', 'On-Chain Transfers'],
    ['jackpots', 'Jackpot Reserves'],
    ['player', 'Player'],
    ['reconciliation', 'Reconciliation'],
    ['audit', 'Audit Trail'],
  ];

  return (
    <div className="ad-overlay"><style>{CSS}</style>
      <div className="ad-panel">
        <div className="ad-head"><b>Finance console · {me.email} · {me.role}</b>
          <span><button className="ad-btn gray" onClick={() => load()}><RefreshCw size={14} /></button> <button className="ad-btn gray" onClick={async () => { await api.logout(); setMe(null); }}>Sign out</button> <button className="ad-btn gray" onClick={onClose}><X size={16} /></button></span>
        </div>
        <div className="ad-tabs">{tabs.map(([k, l]) => <button key={k} className={`ad-tab ${tab === k ? 'on' : ''}`} onClick={() => { setTab(k); flash('', ''); }}>{l}</button>)}</div>
        <div className="ad-body">
          {msg.s && <div className={msg.t === 'ok' ? 'ad-ok' : 'ad-err'}>{msg.s}</div>}
          {tab === 'overview' && data?.summary && <Overview data={data} act={act} canFinance={canFinance} />}
          {tab === 'retention' && data?.analytics && <RetentionAnalyticsTab analytics={data.analytics} />}
          {tab === 'events_promos' && data?.events && <EventsPromosTab data={data} act={act} canAdmin={canAdmin} />}
          {tab === 'config_mod' && data?.config && <ConfigModerationTab data={data} act={act} canFinance={canFinance} canAdmin={canAdmin} />}
          {tab === 'embedded' && data?.wallets && <EmbeddedWalletsTab data={data} act={act} canFinance={canFinance} />}
          {tab === 'purchases' && data?.purchases && (
            <Purchases
              rows={data.purchases}
              q={purchaseQuery}
              setQ={setPurchaseQuery}
              status={purchaseStatus}
              setStatus={setPurchaseStatus}
              onSearch={(nextQ, nextSt) => load('purchases', { q: nextQ, status: nextSt })}
              act={act}
              canFinance={canFinance}
            />
          )}
          {tab === 'mail_payouts' && data?.mailPayouts && <MailPayouts rows={data.mailPayouts} act={act} canFinance={canFinance} />}
          {tab === 'redemptions' && data?.redemptions && <Redemptions rows={data.redemptions} act={act} canFinance={canFinance} />}
          {tab === 'failed' && data?.payments && <Simple rows={data.payments} cols={['id', 'user_id', 'provider', 'method', 'amount_usd_cents', 'status', 'failure_reason', 'updated_at']} money={['amount_usd_cents']} />}
          {tab === 'crypto' && data?.transfers && <CryptoTransfers rows={data.transfers} act={act} canFinance={canFinance} />}
          {tab === 'jackpots' && data?.jackpots && <JackpotHealthTab health={data.jackpots} />}
          {tab === 'reconciliation' && data?.report && <Recon r={data.report} />}
          {tab === 'audit' && data?.audit && <Simple rows={data.audit} cols={['seq', 'created_at', 'actor_id', 'actor_role', 'action', 'target_type', 'target_id', 'details']} />}
          {tab === 'player' && <Player me={me} act={act} flash={flash} playerId={playerId} setPlayerId={setPlayerId} />}
        </div>
      </div>
    </div>
  );
}

function Simple({ rows, cols, money = [] }) {
  if (!rows.length) return <p>No records.</p>;
  return (
    <table className="ad-table"><thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>
      {rows.map((r, i) => <tr key={r.id || r.seq || i}>{cols.map((c) => <td key={c} className={String(r[c] ?? '').length > 24 ? 'ad-mono' : ''}>{money.includes(c) ? usd(r[c]) : String(r[c] ?? '')}</td>)}</tr>)}
    </tbody></table>
  );
}

function Overview({ data, act, canFinance }) {
  const { summary: s, providers: p, webhooks } = data;
  const [npBal, setNpBal] = useState(null);
  const [npBalErr, setNpBalErr] = useState('');
  const fetchNpBalance = async () => {
    setNpBalErr('');
    try {
      const res = await api.admin.get('nowpayments/balance');
      setNpBal(res.balances || {});
    } catch (e) {
      setNpBalErr(errText(e));
    }
  };
  return (
    <div>
      <div className="ad-kpis">
        <div className="ad-kpi"><small>Net Sales</small><strong>{usd(s.sales.netUsdCents)}</strong></div>
        <div className="ad-kpi"><small>Gross Sales</small><strong>{usd(s.sales.grossUsdCents)}</strong></div>
        <div className="ad-kpi"><small>Succeeded</small><strong>{s.counts.succeeded}</strong></div>
        <div className="ad-kpi"><small>Pending</small><strong>{s.counts.pending}</strong></div>
        <div className="ad-kpi"><small>Failed / Expired</small><strong>{s.counts.failed + s.counts.expired}</strong></div>
        <div className="ad-kpi"><small>In Review</small><strong>{s.counts.review}</strong></div>
        <div className="ad-kpi"><small>Refunded</small><strong>{s.counts.refunded} ({usd(s.sales.refundedUsdCents)})</strong></div>
        <div className="ad-kpi"><small>Webhook Errors</small><strong>{s.webhookErrorCount}</strong></div>
      </div>

      <div className="ad-row" style={{ justifyContent: 'space-between' }}>
        <h4 style={{ margin: 0 }}>Provider Configuration Status (secrets never shown)</h4>
        <span className={`ad-badge ${p.entertainmentOnly ? 'ok' : 'warn'}`}>
          STORE MODE: {p.entertainmentOnly ? 'GC ONLY (ENTERTAINMENT)' : 'SWEEPSTAKES'}
        </span>
      </div>
      <table className="ad-table">
        <thead><tr><th>Provider</th><th>Env</th><th>Status</th><th>Details</th></tr></thead>
        <tbody>
          {p.stripe && (
            <tr>
              <td><b>Stripe</b></td>
              <td>{p.stripe.mode} ({p.stripe.apiVersion})</td>
              <td><span className={`ad-badge ${p.stripe.configured && p.stripe.enabled ? 'ok' : p.stripe.enabled ? 'warn' : 'off'}`}>{p.stripe.configured && p.stripe.enabled ? 'READY' : p.stripe.enabled ? 'INCOMPLETE' : 'OFF'}</span></td>
              <td>Methods: {(p.stripe.methods || []).join(', ') || 'none'} · PubKey:{p.stripe.hasPublishableKey ? '✓' : '✗'} · SecretKey:{p.stripe.hasSecretKey ? '✓' : '✗'} · Webhook:{p.stripe.hasWebhookSecret ? '✓' : '✗'}</td>
            </tr>
          )}
          <tr>
            <td><b>NOWPayments (Deposits)</b></td>
            <td>{p.nowpayments.environment}</td>
            <td><span className={`ad-badge ${p.nowpayments.configured && p.nowpayments.enabled ? 'ok' : p.nowpayments.enabled ? 'warn' : 'off'}`}>{p.nowpayments.configured && p.nowpayments.enabled ? 'READY' : p.nowpayments.enabled ? 'INCOMPLETE' : 'OFF'}</span></td>
            <td>Coins: {p.nowpayments.payCurrencies.join(', ') || 'none'} · Key:{p.nowpayments.hasApiKey ? '✓' : '✗'} · IPN:{p.nowpayments.hasIpnSecret && p.nowpayments.ipnUrlConfigured ? '✓' : '✗'}</td>
          </tr>
          <tr>
            <td><b>NOWPayments (Payouts)</b></td>
            <td>{p.nowpayments.environment}</td>
            <td><span className={`ad-badge ${p.nowpayments.payoutsEnabled && p.nowpayments.payoutsMethodEnabled ? 'ok' : p.nowpayments.payoutsMethodEnabled ? 'warn' : 'off'}`}>{p.nowpayments.payoutsEnabled && p.nowpayments.payoutsMethodEnabled ? 'ARMED' : p.nowpayments.payoutsMethodEnabled ? 'NEEDS CREDS' : 'OFF'}</span></td>
            <td>Coins: {p.nowpayments.payoutCurrencies.join(', ') || 'none'} · Auth Creds:{p.nowpayments.hasPayoutCredentials ? '✓' : '✗'} · Payout IPN:{p.nowpayments.payoutIpnUrlConfigured ? '✓' : '✗'}</td>
          </tr>
          <tr>
            <td><b>Self-Hosted Crypto</b></td>
            <td>{p.environment}</td>
            <td><span className={`ad-badge ${p.selfHostedCrypto.enabled ? 'ok' : 'off'}`}>{p.selfHostedCrypto.enabled ? 'ON' : 'OFF'}</span></td>
            <td>Networks: {p.selfHostedCrypto.networks.join(', ') || 'none'} · Treasury:{p.selfHostedCrypto.hasTreasuryAddress ? '✓' : '✗'}</td>
          </tr>
          {p.embeddedWallet && (
            <tr>
              <td><b>Embedded Wallet</b></td>
              <td>{p.environment}</td>
              <td><span className={`ad-badge ${p.embeddedWallet.enabled ? 'ok' : 'off'}`}>{p.embeddedWallet.enabled ? (p.embeddedWallet.provider || 'ON').toUpperCase() : 'OFF'}</span></td>
              <td>Default: {p.embeddedWallet.defaultAsset} · Turnkey:{p.embeddedWallet.turnkeyConfigured ? '✓' : '✗'} · Privy:{p.embeddedWallet.privyConfigured ? '✓' : '✗'}</td>
            </tr>
          )}
          {p.onOffRamp && (
            <tr>
              <td><b>On-Ramp / Off-Ramp</b></td>
              <td>{p.environment}</td>
              <td><span className={`ad-badge ${p.onOffRamp.onRampEnabled || p.onOffRamp.offRampEnabled ? 'ok' : 'off'}`}>{p.onOffRamp.onRampEnabled || p.onOffRamp.offRampEnabled ? 'ACTIVE' : 'OFF'}</span></td>
              <td>Buy: {p.onOffRamp.buyProviders.join(', ') || 'none'} · Sell: {p.onOffRamp.sellProviders.join(', ') || 'none'} · Coinbase:{p.onOffRamp.coinbaseConfigured ? '✓' : '✗'} · MoonPay:{p.onOffRamp.moonpayConfigured ? '✓' : '✗'}</td>
            </tr>
          )}
          {(p.payoutAdapters || []).map((a) => (
            <tr key={a.id}>
              <td><b>Payout Adapter: {a.id}</b></td>
              <td>{p.environment}</td>
              <td><span className={`ad-badge ${a.enabled ? 'ok' : a.configured ? 'warn' : 'off'}`}>{a.enabled ? 'ENABLED' : a.configured ? 'CONFIGURED' : 'UNCONFIGURED'}</span></td>
              <td>{a.label}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4 style={{ marginTop: 16 }}>Payment Method Breakdown</h4>
      <Simple rows={s.methodBreakdown || []} cols={['provider', 'method', 'count', 'succeeded_count', 'succeeded_usd_cents']} money={['succeeded_usd_cents']} />

      <h4 style={{ marginTop: 16 }}>Cryptocurrency Payment Statuses</h4>
      <Simple rows={s.cryptoPayments || []} cols={['provider', 'method', 'status', 'count', 'usd_cents']} money={['usd_cents']} />

      {canFinance && p.nowpayments.configured && (
        <div style={{ marginTop: 16 }}>
          <div className="ad-row" style={{ justifyContent: 'space-between' }}>
            <h4 style={{ margin: 0 }}>NOWPayments Merchant Custody Balance</h4>
            <button type="button" className="ad-btn blue" onClick={fetchNpBalance}>↻ Refresh NOWPayments Balance</button>
          </div>
          {npBalErr && <div className="ad-err">{npBalErr}</div>}
          {npBal && <pre className="ad-mono" style={{ background: '#161b22', padding: 10, borderRadius: 8 }}>{JSON.stringify(npBal, null, 2)}</pre>}
        </div>
      )}

      <h4 style={{ marginTop: 16 }}>Recent Webhook &amp; Verification Issues</h4>
      <Simple rows={[...(webhooks?.paymentEvents || []), ...(webhooks?.payoutEvents || [])]} cols={['received_at', 'provider', 'event_id', 'intent_id', 'redemption_id', 'type', 'status', 'outcome']} />
      {(webhooks?.rejected || []).length > 0 && (
        <>
          <h5>Rejected / Flagged Audit Events</h5>
          <Simple rows={webhooks.rejected} cols={['created_at', 'action', 'provider', 'details']} />
        </>
      )}
    </div>
  );
}

function Purchases({ rows, q, setQ, status, setStatus, onSearch, act, canFinance }) {
  return (
    <div>
      <form className="ad-row" onSubmit={(e) => { e.preventDefault(); onSearch(q, status); }}>
        <input className="ad-in" style={{ flex: '1 1 240px' }} placeholder="Search intent ID, player ID, provider ref, or package…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="ad-in" value={status} onChange={(e) => { setStatus(e.target.value); onSearch(q, e.target.value); }}>
          <option value="">All statuses</option>
          {['pending', 'succeeded', 'failed', 'expired', 'review', 'refunded', 'disputed'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button type="submit" className="ad-btn blue">Search</button>
        {canFinance && (
          <button
            type="button"
            className="ad-btn gray"
            onClick={() => {
              const qs = new URLSearchParams({ type: 'purchases' });
              if (q.trim()) qs.set('q', q.trim());
              if (status) qs.set('status', status);
              act(async () => {
                const res = await api.admin.get(`export/transactions?${qs.toString()}`);
                triggerCsvDownload(res.filename || 'purchases.csv', res.csv || '');
              }, 'Purchases CSV exported.');
            }}
          >
            Export CSV
          </button>
        )}
      </form>
      {!rows.length ? <p>No matching purchases.</p> : (
        <table className="ad-table">
          <thead><tr><th>Intent</th><th>Player</th><th>Provider / Method</th><th>Amount</th><th>Coins</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="ad-mono">{r.id}{r.provider_ref && <div>ref: {r.provider_ref}</div>}</td>
                <td className="ad-mono">{r.user_id}</td>
                <td>{r.provider} / {r.method}<div>{r.package_id}</div></td>
                <td>{usd(r.amount_usd_cents)}</td>
                <td>{Number(r.gc || 0).toLocaleString()} GC{Number(r.sc_bonus_cents || 0) > 0 ? ` + ${usd(r.sc_bonus_cents)} SC` : ''}</td>
                <td>{r.status}{r.failure_reason && <div className="ad-flag">{r.failure_reason}</div>}</td>
                <td>{new Date(r.created_at).toLocaleString()}</td>
                <td>
                  {canFinance && r.status === 'succeeded' && (r.provider === 'stripe' || r.provider === 'square') && r.provider_ref && (
                    <button
                      className="ad-btn red"
                      onClick={() => {
                        const label = r.provider === 'stripe' ? 'Stripe' : 'Square';
                        const reason = window.prompt(`Refund reason (recorded in ${label} & audit log):`);
                        if (reason) act(() => api.admin.post(`payments/${r.id}/refund`, { reason }), `Refund initiated with ${label}.`);
                      }}
                    >
                      Refund
                    </button>
                  )}
                  {canFinance && r.provider === 'stripe' && r.provider_ref && ['pending', 'expired', 'review'].includes(r.status) && (
                    <button
                      className="ad-btn blue"
                      onClick={() => act(() => api.admin.post(`payments/${r.id}/stripe/sync`, {}), 'Stripe payment status synced.')}
                    >
                      ↻ Sync Stripe
                    </button>
                  )}
                  {canFinance && r.provider === 'nowpayments' && r.provider_ref && ['pending', 'expired', 'review'].includes(r.status) && (
                    <button
                      className="ad-btn blue"
                      onClick={() => act(() => api.admin.post(`payments/${r.id}/nowpayments/sync`, {}), 'NOWPayments deposit status synced.')}
                    >
                      ↻ Sync NOWPayments
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function MailPayouts({ rows, act, canFinance }) {
  const [carrier, setCarrier] = useState({});
  const [tracking, setTracking] = useState({});
  const post = (id, a, body, label) => act(() => api.admin.post(`mail-payouts/${id}/${a}`, body), label || `Mail payout ${a} recorded.`);
  const reason = (label) => window.prompt(`${label} — enter reason (5+ chars):`);
  return (
    <div>
      {canFinance && (
        <div className="ad-row" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="ad-btn gray"
            onClick={() => act(async () => {
              const res = await api.admin.get('export/transactions?type=mail_payouts');
              triggerCsvDownload(res.filename || 'mail_payouts.csv', res.csv || '');
            }, 'Mail payouts CSV exported.')}
          >
            Export Mail Payouts CSV
          </button>
        </div>
      )}
      {!rows.length ? <p>No mailed payout requests yet.</p> : (
        <table className="ad-table">
          <thead>
            <tr>
              <th>Created</th>
              <th>Player / KYC</th>
              <th>Amount</th>
              <th>Payee &amp; Mailing Address</th>
              <th>Status / Dispatch</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  {new Date(r.created_at).toLocaleString()}
                  <div className="ad-mono">{r.id}</div>
                </td>
                <td>
                  {r.account_email || r.email}
                  <div className="ad-mono">{r.user_id}</div>
                  <span className="ad-flag">KYC: {r.kyc_status || 'none'}</span>
                </td>
                <td><b>{usd(r.amount_sc_cents)}</b></td>
                <td>
                  <div><b>{r.full_name}</b></div>
                  <div>{r.address_line1}{r.address_line2 ? `, ${r.address_line2}` : ''}</div>
                  <div>{r.city}, {r.state} {r.postal_code}</div>
                  <div style={{ fontSize: '.78rem', opacity: 0.85 }}>{r.email}{r.phone ? ` · ${r.phone}` : ''}</div>
                  {r.delivery_notes && <div className="ad-flag">Note: {r.delivery_notes}</div>}
                </td>
                <td>
                  <b>{r.status}</b>
                  {r.carrier && <div>{r.carrier}{r.tracking_number ? `: ${r.tracking_number}` : ''}</div>}
                  {r.mailed_at && <div style={{ fontSize: '.74rem' }}>Mailed: {new Date(r.mailed_at).toLocaleDateString()}</div>}
                  {r.reason && <div className="ad-flag">{r.reason}</div>}
                </td>
                <td>
                  {canFinance && (
                    <>
                      {r.status === 'pending_review' && (
                        <button className="ad-btn" onClick={() => post(r.id, 'approve', {}, 'Mail payout approved.')}>Approve</button>
                      )}{' '}
                      {['pending_review', 'approved'].includes(r.status) && (
                        <div className="ad-row" style={{ marginTop: 4 }}>
                          <input
                            className="ad-in"
                            style={{ width: 90 }}
                            placeholder="Carrier"
                            value={carrier[r.id] ?? 'USPS'}
                            onChange={(e) => setCarrier({ ...carrier, [r.id]: e.target.value })}
                          />
                          <input
                            className="ad-in"
                            style={{ width: 150 }}
                            placeholder="Tracking # (optional)"
                            value={tracking[r.id] || ''}
                            onChange={(e) => setTracking({ ...tracking, [r.id]: e.target.value })}
                          />
                          <button
                            className="ad-btn blue"
                            onClick={() => post(r.id, 'mailed', { carrier: carrier[r.id] || 'USPS', trackingNumber: tracking[r.id] || '' }, 'Marked as mailed.')}
                          >
                            Mark Mailed
                          </button>
                        </div>
                      )}
                      {['approved', 'mailed'].includes(r.status) && (
                        <button className="ad-btn" style={{ marginTop: 4 }} onClick={() => post(r.id, 'complete', {}, 'Mail payout marked completed and ledger settled.')}>
                          Mark Completed
                        </button>
                      )}{' '}
                      {['pending_review', 'approved'].includes(r.status) && (
                        <button className="ad-btn red" style={{ marginTop: 4 }} onClick={() => { const x = reason('Reject mail payout'); if (x) post(r.id, 'reject', { reason: x }, 'Mail payout rejected & SC returned.'); }}>
                          Reject
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Redemptions({ rows, act, canFinance }) {
  const [tx, setTx] = useState({});
  const [otp, setOtp] = useState({});
  if (!rows.length) return <p>No redemption requests.</p>;
  const post = (id, a, body, label) => act(() => api.admin.post(`redemptions/${id}/${a}`, body), label || `Redemption ${a} recorded.`);
  const reason = (label) => window.prompt(`${label} — enter reason (5+ chars):`);
  return (
    <div>
      {canFinance && (
        <div className="ad-row" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="ad-btn gray"
            onClick={() => act(async () => {
              const res = await api.admin.get('export/transactions?type=redemptions');
              triggerCsvDownload(res.filename || 'redemptions.csv', res.csv || '');
            }, 'Redemptions CSV exported.')}
          >
            Export Redemptions CSV
          </button>
        </div>
      )}
      <table className="ad-table"><thead><tr><th>Created</th><th>Player</th><th>Amount / Rail</th><th>Destination</th><th>Risk</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      {rows.map((r) => {
        const flags = Array.isArray(r.risk_flags) ? r.risk_flags : JSON.parse(r.risk_flags || '[]');
        const isNp = r.method === 'nowpayments';
        return (
          <tr key={r.id}>
            <td>{new Date(r.created_at).toLocaleString()}</td>
            <td>{r.email || r.user_id}<div className="ad-mono">{r.user_id}</div></td>
            <td>
              {usd(r.amount_sc_cents)}
              <div>{r.token} / {r.network} ({r.method})</div>
              {r.np_crypto_amount && <div className="ad-mono">{r.np_crypto_amount} {r.token}</div>}
            </td>
            <td className="ad-mono">
              {r.destination_address}
              {r.tx_hash && <div>tx {r.tx_hash}</div>}
              {r.np_withdrawal_id && <div>NP withdrawal: {r.np_withdrawal_id} (batch {r.np_batch_id})</div>}
            </td>
            <td>{flags.map((f) => <span key={f} className="ad-flag">{f}</span>)}{r.first_approver && <span className="ad-flag">1st approval done</span>}</td>
            <td>
              {r.status}
              {r.np_status && <div className="ad-flag">NP: {r.np_status}</div>}
              {r.np_verified_at && <div className="ad-badge ok">2FA OK</div>}
            </td>
            <td>{canFinance && (
              <>
                {['pending', 'under_review'].includes(r.status) && <button className="ad-btn" onClick={() => post(r.id, 'approve')}>Approve</button>}{' '}
                {['pending', 'under_review', 'approved'].includes(r.status) && <button className="ad-btn red" onClick={() => { const x = reason('Reject'); if (x) post(r.id, 'reject', { reason: x }); }}>Reject</button>}
                {r.status === 'approved' && isNp && (
                  <div className="ad-row">
                    <button className="ad-btn blue" onClick={() => post(r.id, 'nowpayments/dispatch', {}, 'Dispatched via NOWPayments. Enter 2FA code if required.')}>⚡ Dispatch NOWPayments</button>
                  </div>
                )}
                {r.status === 'approved' && r.method === 'embedded_wallet' && (
                  <div className="ad-row">
                    <button className="ad-btn blue" onClick={() => post(r.id, 'embedded/settle', {}, 'Prize settled directly to player embedded wallet.')}>⚡ Settle to Casino Wallet</button>
                  </div>
                )}
                {r.status === 'approved' && !isNp && r.method !== 'embedded_wallet' && (
                  <div className="ad-row">
                    <input className="ad-in" placeholder="payout tx hash (0x…)" value={tx[r.id] || ''} onChange={(e) => setTx({ ...tx, [r.id]: e.target.value })} />
                    <button className="ad-btn" onClick={() => post(r.id, 'processing', { txHash: tx[r.id] })}>Mark processing</button>
                  </div>
                )}
                {r.status === 'processing' && isNp && (
                  <>
                    {!r.np_verified_at && (
                      <div className="ad-row">
                        <input className="ad-in" style={{ width: 120 }} placeholder="2FA code" value={otp[r.id] || ''} onChange={(e) => setOtp({ ...otp, [r.id]: e.target.value })} />
                        <button className="ad-btn blue" onClick={() => post(r.id, 'nowpayments/verify-2fa', { verificationCode: otp[r.id] }, 'NOWPayments 2FA verified.')}>Verify 2FA</button>
                      </div>
                    )}
                    <button className="ad-btn" onClick={() => post(r.id, 'nowpayments/sync', {}, 'NOWPayments status synced.')}>↻ Sync Status</button>{' '}
                  </>
                )}
                {r.status === 'processing' && !isNp && <button className="ad-btn" onClick={() => post(r.id, 'verify')}>Verify on-chain</button>}{' '}
                {['approved', 'processing'].includes(r.status) && <button className="ad-btn red" onClick={() => { const x = reason('Fail payout'); if (x) post(r.id, 'fail', { reason: x }); }}>Fail &amp; release</button>}
              </>
            )}</td>
          </tr>
        );
      })}
    </tbody></table>
    </div>
  );
}

function CryptoTransfers({ rows, act, canFinance }) {
  if (!rows.length) return <p>No on-chain transfers recorded.</p>;
  return (
    <table className="ad-table"><thead><tr><th>Seen</th><th>Tx hash</th><th>Amount (atomic)</th><th>From</th><th>Status</th><th>Note</th><th /></tr></thead><tbody>
      {rows.map((t) => (
        <tr key={t.id}><td>{t.created_at}</td><td className="ad-mono">{t.tx_hash}#{t.log_index}</td><td>{t.amount_atomic}</td><td className="ad-mono">{t.from_address}</td><td>{t.status}</td><td>{t.note}</td>
          <td>{canFinance && t.status === 'unmatched' && (<>
            <button className="ad-btn" onClick={() => { const id = window.prompt('Credit to which payment intent id?'); if (id) act(() => api.admin.post(`crypto-transfers/${t.id}/resolve`, { intentId: id, note: window.prompt('Note') || 'manual' }), 'Transfer resolved.'); }}>Link &amp; credit</button>{' '}
            <button className="ad-btn red" onClick={() => act(() => api.admin.post(`crypto-transfers/${t.id}/resolve`, { reject: true, note: window.prompt('Reason') || 'rejected' }), 'Transfer rejected.')}>Reject</button></>)}</td></tr>
      ))}
    </tbody></table>
  );
}

function Recon({ r }) {
  return (
    <div>
      <h3>{r.ok ? '✅ All checks pass' : '❌ Discrepancies found'}</h3>
      <ul>
        <li>Ledger hash chain: {r.ledgerChain.valid ? 'valid' : `BROKEN at ${r.ledgerChain.brokenAt}`}</li>
        <li>Wallet ↔ ledger reconciliation: {r.wallets.ok ? 'balanced' : `${r.wallets.problems.length} problem(s)`}</li>
        <li>Audit chain: {r.auditChain.valid ? 'valid' : 'BROKEN'}</li>
        <li>Purchases ↔ ledger: {r.payments.consistent ? 'consistent' : 'MISMATCH'} ({r.payments.creditedIntents} credited intents)</li>
        {r.cryptoLedgerChain && <li>Embedded crypto ledger chain: {r.cryptoLedgerChain.valid ? 'valid' : `BROKEN at ${r.cryptoLedgerChain.brokenAt}`}</li>}
        {r.cryptoWallets && <li>Embedded wallet ↔ crypto ledger: {r.cryptoWallets.ok ? 'balanced' : `${r.cryptoWallets.problems.length} problem(s)`}</li>}
        <li>Unmatched crypto transfers: {r.unmatchedCryptoTransfers}</li>
        <li>SC liability: {r.scLiabilityUsd.toFixed(2)} USD · GC outstanding: {r.gcOutstanding.toLocaleString()}</li>
        <li>Stale/pending payments: {r.payments.stale.length} · in review: {r.payments.review.length}</li>
      </ul>
      {!r.wallets.ok && <pre className="ad-mono">{JSON.stringify(r.wallets.problems, null, 2)}</pre>}
    </div>
  );
}

function EmbeddedWalletsTab({ data, act, canFinance }) {
  const { wallets, onramps, offramps } = data;
  return (
    <div>
      <h4>Provisioned Embedded Wallets ({wallets.length})</h4>
      {!wallets.length ? <p>No embedded wallets provisioned yet.</p> : (
        <table className="ad-table">
          <thead><tr><th>Player</th><th>Provider</th><th>EVM Address</th><th>Preferred</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {wallets.map((w) => (
              <tr key={w.id}>
                <td>{w.email || w.user_id}<div className="ad-mono">{w.user_id}</div></td>
                <td>{w.provider}</td>
                <td className="ad-mono">{w.evm_address}</td>
                <td>{w.preferred_asset}</td>
                <td><span className={`ad-badge ${w.status === 'active' ? 'ok' : 'warn'}`}>{w.status}</span>{w.freeze_reason && <div className="ad-flag">{w.freeze_reason}</div>}</td>
                <td>
                  {canFinance && (
                    w.status === 'active' ? (
                      <button className="ad-btn red" onClick={() => {
                        const r = window.prompt('Freeze wallet reason (5+ chars):');
                        if (r) act(() => api.admin.post(`crypto-wallets/${w.user_id}/status`, { status: 'frozen', reason: r }), 'Embedded wallet frozen.');
                      }}>Freeze Wallet</button>
                    ) : (
                      <button className="ad-btn" onClick={() => {
                        const r = window.prompt('Unfreeze wallet reason (5+ chars):');
                        if (r) act(() => api.admin.post(`crypto-wallets/${w.user_id}/status`, { status: 'active', reason: r }), 'Embedded wallet reactivated.');
                      }}>Unfreeze</button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h4 style={{ marginTop: 18 }}>On-Ramp Orders (Buy Crypto) ({onramps.length})</h4>
      <Simple rows={onramps} cols={['created_at', 'id', 'email', 'provider', 'asset', 'fiat_usd_cents', 'fee_usd_cents', 'payment_method', 'status', 'target_package_id']} money={['fiat_usd_cents', 'fee_usd_cents']} />

      <h4 style={{ marginTop: 18 }}>Off-Ramp Orders (Cash Out to Bank/Card) ({offramps.length})</h4>
      <Simple rows={offramps} cols={['created_at', 'id', 'email', 'provider', 'asset', 'fiat_usd_cents', 'fee_usd_cents', 'payout_method', 'status', 'tx_hash']} money={['fiat_usd_cents', 'fee_usd_cents']} />
    </div>
  );
}

function Player({ me, act, flash, playerId, setPlayerId }) {
  const [d, setD] = useState(null);
  const [led, setLed] = useState([]);
  const lookup = async () => {
    try { setD(await api.admin.get(`players/${encodeURIComponent(playerId)}`)); setLed((await api.admin.get(`players/${encodeURIComponent(playerId)}/ledger`)).ledger); flash('', ''); } catch (e) { flash('err', errText(e)); }
  };
  return (
    <div>
      <p><input className="ad-in" placeholder="Player id (usr_…)" value={playerId} onChange={(e) => setPlayerId(e.target.value.trim())} /> <button className="ad-btn" onClick={lookup}>Look up</button></p>
      {d && (
        <>
          <p><b>{d.user.email}</b> · {d.user.state} · KYC {d.user.kycStatus} · {d.user.status} · GC {d.balance.gc.toLocaleString()} · SC {d.balance.sc.toFixed(2)} (hold {d.balance.scOnHold.toFixed(2)})</p>
          {['FINANCE', 'ADMIN'].includes(me.role) && (
            <p>
              <button className="ad-btn" onClick={() => act(() => api.admin.post(`players/${playerId}/kyc`, { status: 'verified', note: window.prompt('Verification reference/note') || '' }), 'KYC set.')}>Mark KYC verified</button>{' '}
              <button className="ad-btn gray" onClick={() => act(() => api.admin.post(`players/${playerId}/kyc`, { status: 'rejected', note: window.prompt('Reason') || '' }), 'KYC rejected.')}>Reject KYC</button>
            </p>
          )}
          {me.role === 'ADMIN' && (
            <p>
              <button className="ad-btn red" onClick={() => { const r = window.prompt('Freeze reason'); if (r) act(() => api.admin.post(`players/${playerId}/status`, { status: 'frozen', reason: r }), 'Account frozen.'); }}>Freeze</button>{' '}
              <button className="ad-btn gray" onClick={() => { const r = window.prompt('Unfreeze reason'); if (r) act(() => api.admin.post(`players/${playerId}/status`, { status: 'active', reason: r }), 'Account reactivated.'); }}>Unfreeze</button>{' '}
              <button className="ad-btn gray" onClick={() => { const c = window.prompt('Currency (GC or SC)'); const a = window.prompt('Signed amount, e.g. 5.00 or -5.00'); const r = window.prompt('Detailed reason (10+ chars)'); if (c && a && r) act(() => api.admin.post(`players/${playerId}/adjust`, { currency: c.toUpperCase(), amount: a, reason: r }), 'Adjustment posted as a new ledger entry.'); }}>Ledger adjustment…</button>
            </p>
          )}
          <h4>Ledger (append-only) {['FINANCE', 'ADMIN'].includes(me.role) && (
            <button
              type="button"
              className="ad-btn gray"
              style={{ marginLeft: 8 }}
              onClick={() => act(async () => {
                const res = await api.admin.get(`export/transactions?type=ledger&q=${encodeURIComponent(playerId)}`);
                triggerCsvDownload(res.filename || `ledger_${playerId}.csv`, res.csv || '');
              }, 'Player ledger CSV exported.')}
            >
              Export Ledger CSV
            </button>
          )}</h4>
          <Simple rows={led} cols={['created_at', 'type', 'currency', 'bucket', 'amount', 'balance_before', 'balance_after', 'ref_id']} />
        </>
      )}
    </div>
  );
}

function JackpotHealthTab({ health }) {
  const sc = health?.currencies?.SC;
  const gc = health?.currencies?.GC;
  const fmtCur = (val, cur) =>
    cur === 'SC'
      ? `$${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} SC`
      : `${Math.round(Number(val || 0)).toLocaleString('en-US')} GC`;

  return (
    <div>
      <div className="ad-kpis">
        <div className="ad-kpi"><small>Config Version</small><strong style={{ fontSize: '0.95rem' }}>{health?.version}</strong></div>
        <div className="ad-kpi"><small>SC Accrued Prog. Liability</small><strong>{fmtCur(sc?.totalAccruedProgressiveLiability, 'SC')}</strong></div>
        <div className="ad-kpi"><small>SC Recommended Launch Reserve</small><strong>{fmtCur(sc?.totalRecommendedLaunchReserve, 'SC')}</strong></div>
        <div className="ad-kpi"><small>GC Accrued Prog. Liability</small><strong>{fmtCur(gc?.totalAccruedProgressiveLiability, 'GC')}</strong></div>
      </div>

      {['SC', 'GC'].map((cur) => {
        const block = health?.currencies?.[cur];
        if (!block) return null;
        return (
          <div key={cur} style={{ marginBottom: 18 }}>
            <h4>{cur === 'SC' ? 'Sweeps Coins (SC — Redeemable Liability)' : 'Gold Coins (GC — Social Economy)'}</h4>
            <table className="ad-table">
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Type</th>
                  <th>Live Pool</th>
                  <th>Seed</th>
                  <th>Accrued Liability</th>
                  <th>Overflow Reservoir</th>
                  <th>Reserve Accrual Net</th>
                  <th>Rec. Launch Reserve</th>
                  <th>Total Wagered</th>
                  <th>Total Paid</th>
                  <th>Hits</th>
                  <th>Realized / Th. RTP</th>
                </tr>
              </thead>
              <tbody>
                {(block.tiers || []).map((t) => (
                  <tr key={`${cur}-${t.tierId}`}>
                    <td><strong>{String(t.tierId || '').toUpperCase()}</strong></td>
                    <td>{t.type}</td>
                    <td>{fmtCur(t.currentPool, cur)}</td>
                    <td>{fmtCur(t.seed, cur)}</td>
                    <td>{fmtCur(t.accruedProgressiveLiability, cur)}</td>
                    <td>{fmtCur(t.overflowReservoir, cur)}</td>
                    <td>{fmtCur(t.reserveAccrualNet, cur)}</td>
                    <td>{fmtCur(t.recommendedLaunchReserve, cur)}</td>
                    <td>{fmtCur(t.totalWagered, cur)}</td>
                    <td>{fmtCur(t.totalPaid, cur)}</td>
                    <td>{t.hitCount}</td>
                    <td>{t.realizedRtpPct.toFixed(3)}% / {t.theoreticalRtpPct.toFixed(3)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}

      <h4>Recent Verified Jackpot Awards ({(health?.recentWinners || []).length})</h4>
      <Simple
        rows={health?.recentWinners || []}
        cols={['createdAt', 'confirmationCode', 'winnerAlias', 'currency', 'tierLabel', 'type', 'payout', 'seedAmount', 'progressiveAmount']}
      />
    </div>
  );
}

function RetentionAnalyticsTab({ analytics }) {
  const t = analytics?.totals || {};
  const r = analytics?.retention || {};
  const f = analytics?.featureAdoption || {};
  const m = analytics?.monetizationHealth || {};
  const s = analytics?.satisfaction || {};

  return (
    <div>
      <p style={{ color: '#8b949e', fontSize: '.82rem', marginTop: 0 }}>{analytics?.methodologyNote}</p>
      <div className="ad-kpis">
        <div className="ad-kpi"><small>Registered Players</small><strong>{t.registeredPlayers || 0}</strong></div>
        <div className="ad-kpi"><small>Tutorial Completion</small><strong>{t.tutorialCompletionRatePct || 0}%</strong></div>
        <div className="ad-kpi"><small>Game Launches</small><strong>{t.gameLaunches || 0}</strong></div>
        <div className="ad-kpi"><small>D1 Retention</small><strong>{r.d1?.ratePct || 0}%</strong></div>
        <div className="ad-kpi"><small>D7 Retention</small><strong>{r.d7?.ratePct || 0}%</strong></div>
        <div className="ad-kpi"><small>D30 Retention</small><strong>{r.d30?.ratePct || 0}%</strong></div>
        <div className="ad-kpi"><small>Purchase Conversion</small><strong>{m.purchaseConversionRatePct || 0}%</strong></div>
        <div className="ad-kpi"><small>Refund / Dispute Rate</small><strong>{m.refundDisputeRatePct || 0}%</strong></div>
        <div className="ad-kpi"><small>Satisfaction Avg (1–5)</small><strong>{s.averageRating ?? 'N/A'} ({s.responses || 0})</strong></div>
      </div>

      <h4>Feature Adoption</h4>
      <div className="ad-kpis">
        <div className="ad-kpi"><small>Achievements Completed</small><strong>{f.achievementsCompleted || 0}</strong></div>
        <div className="ad-kpi"><small>Relics Collected</small><strong>{f.collectionItemsEarned || 0}</strong></div>
        <div className="ad-kpi"><small>Collection Sets Done</small><strong>{f.collectionSetsCompleted || 0}</strong></div>
        <div className="ad-kpi"><small>Event Participants</small><strong>{f.eventParticipants || 0}</strong></div>
        <div className="ad-kpi"><small>Accepted Friendships</small><strong>{f.activeFriendships || 0}</strong></div>
        <div className="ad-kpi"><small>Cosmetic Gifts Sent</small><strong>{f.cosmeticGiftsSent || 0}</strong></div>
        <div className="ad-kpi"><small>RG Limits Configured</small><strong>{f.rgLimitsConfigured || 0}</strong></div>
      </div>

      <h4>Recent Player Satisfaction Feedback ({(s.recentFeedback || []).length})</h4>
      <Simple
        rows={s.recentFeedback || []}
        cols={['created_at', 'alias', 'rating', 'category', 'lifecycle_stage', 'comment']}
      />
    </div>
  );
}

function EventsPromosTab({ data, act, canAdmin }) {
  const [evForm, setEvForm] = useState({ type: 'weekend', title: '', subtitle: '', description: '', communityGoal: 0, status: 'active' });
  const [prForm, setPrForm] = useState({ code: '', title: '', description: '', gcAmount: 1000, xpAmount: 100, maxRedemptions: 500 });

  return (
    <div>
      <h4>Live &amp; Scheduled Modular Events ({data.events.length})</h4>
      {canAdmin && (
        <div className="ad-row" style={{ background: '#161b22', padding: 10, borderRadius: 8 }}>
          <select className="ad-in" value={evForm.type} onChange={(e) => setEvForm({ ...evForm, type: e.target.value })}>
            {['weekend', 'seasonal', 'themed_machine', 'collection', 'achievement_challenge', 'community', 'tournament'].map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <input className="ad-in" placeholder="Event title" value={evForm.title} onChange={(e) => setEvForm({ ...evForm, title: e.target.value })} />
          <input className="ad-in" placeholder="Subtitle" value={evForm.subtitle} onChange={(e) => setEvForm({ ...evForm, subtitle: e.target.value })} />
          <input className="ad-in" type="number" placeholder="Community Goal (0 if n/a)" value={evForm.communityGoal} onChange={(e) => setEvForm({ ...evForm, communityGoal: Number(e.target.value) })} />
          <button
            className="ad-btn blue"
            onClick={() => act(() => api.admin.post('events', evForm), 'Event saved & audited.')}
          >
            Save Event
          </button>
        </div>
      )}
      <Simple rows={data.events} cols={['id', 'type', 'title', 'status', 'participantsCount', 'community_progress', 'community_goal']} />

      <h4 style={{ marginTop: 18 }}>Promotional Campaigns ({data.promos.length})</h4>
      {canAdmin && (
        <div className="ad-row" style={{ background: '#161b22', padding: 10, borderRadius: 8 }}>
          <input className="ad-in" placeholder="CODE (e.g. SPRING26)" value={prForm.code} onChange={(e) => setPrForm({ ...prForm, code: e.target.value.toUpperCase() })} />
          <input className="ad-in" placeholder="Campaign Title" value={prForm.title} onChange={(e) => setPrForm({ ...prForm, title: e.target.value })} />
          <input className="ad-in" type="number" placeholder="GC Amount" value={prForm.gcAmount} onChange={(e) => setPrForm({ ...prForm, gcAmount: Number(e.target.value) })} />
          <input className="ad-in" type="number" placeholder="XP Amount" value={prForm.xpAmount} onChange={(e) => setPrForm({ ...prForm, xpAmount: Number(e.target.value) })} />
          <button
            className="ad-btn"
            onClick={() => act(() => api.admin.post('promos', prForm), 'Promo code saved & audited.')}
          >
            Save Promo
          </button>
        </div>
      )}
      <Simple rows={data.promos} cols={['code', 'title', 'gc_amount', 'xp_amount', 'redemption_count', 'max_redemptions', 'active']} />
    </div>
  );
}

function ConfigModerationTab({ data, act, canFinance, canAdmin }) {
  const [cfgKey, setCfgKey] = useState('rewards.daily');
  const [cfgCat, setCfgCat] = useState('rewards');
  const [cfgJson, setCfgJson] = useState('{"baseGc": 750, "baseXp": 60, "baseShards": 25}');

  return (
    <div>
      <h4>Non-RNG Game, Reward, Cosmetic &amp; Achievement Configuration</h4>
      <p style={{ color: '#8b949e', fontSize: '.8rem', marginTop: 0 }}>
        Authoritative RNG, RTP, and payout odds are immutable and rejected if targeted here.
      </p>
      {canAdmin && (
        <div className="ad-row" style={{ background: '#161b22', padding: 10, borderRadius: 8 }}>
          <input className="ad-in" value={cfgKey} onChange={(e) => setCfgKey(e.target.value)} placeholder="Config key" />
          <select className="ad-in" value={cfgCat} onChange={(e) => setCfgCat(e.target.value)}>
            {['game', 'rewards', 'cosmetics', 'achievements', 'social', 'promo'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input className="ad-in" style={{ flex: 1, minWidth: 220 }} value={cfgJson} onChange={(e) => setCfgJson(e.target.value)} placeholder="JSON object" />
          <button
            className="ad-btn blue"
            onClick={() => act(() => api.admin.post('config', { key: cfgKey, category: cfgCat, value: JSON.parse(cfgJson) }), 'Configuration updated & logged.')}
          >
            Save Config
          </button>
        </div>
      )}
      <Simple
        rows={(data.config || []).map((c) => ({ ...c, value: JSON.stringify(c.value) }))}
        cols={['key', 'category', 'value', 'updatedBy', 'updatedAt']}
      />

      <h4 style={{ marginTop: 18 }}>Community Moderation Queue ({(data.flagged || []).length})</h4>
      {(data.flagged || []).length === 0 ? (
        <p style={{ color: '#8b949e' }}>No reported or flagged community messages.</p>
      ) : (
        <table className="ad-table">
          <thead><tr><th>Alias</th><th>Message</th><th>Reports</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {data.flagged.map((m) => (
              <tr key={m.id}>
                <td>{m.author_alias}</td>
                <td>{m.body}</td>
                <td>{m.reports_count}</td>
                <td>{m.moderation_status}</td>
                <td>
                  {canFinance && (
                    <div className="ad-row" style={{ margin: 0 }}>
                      <button className="ad-btn" onClick={() => act(() => api.admin.post(`community/${m.id}/moderate`, { status: 'approved' }), 'Message approved.')}>Approve</button>
                      <button className="ad-btn red" onClick={() => act(() => api.admin.post(`community/${m.id}/moderate`, { status: 'removed' }), 'Message removed.')}>Remove</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
