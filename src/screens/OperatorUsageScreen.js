import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Modal, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../constants/theme';
import { OneBssApi } from '../services/oneBssApi';
import { parseApiDate, formatApiDate } from '../components/CustomerAccountsOverview';
import { can } from '../services/staffAccess';

/**
 * Operator Usage (super admin / admins): the onboarded operators (packages assigned) and whether
 * they really use BSS — logins, recharges today / 30 days, wallet. Click one for its last 14 days,
 * recharges, logins and wallet transactions (operator_usage.php).
 * "Below RADIUS price" (super admin / Super Distributor): recharges whose internet part was sold
 * for less than RADIUS charges (price_alerts.php).
 */
const ACC = '#0f766e';
const USAGE = {
  active: { label: 'ACTIVE', fg: '#047857', bg: '#dcfce7', icon: 'zap' },
  login_only: { label: 'LOGS IN ONLY', fg: '#b45309', bg: '#fef3c7', icon: 'log-in' },
  idle: { label: 'IDLE', fg: '#b91c1c', bg: '#fee2e2', icon: 'moon' },
  never: { label: 'NEVER USED', fg: '#64748b', bg: '#f1f5f9', icon: 'slash' },
};
const FILTERS = [
  { id: '', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'login_only', label: 'Logs in only' },
  { id: 'idle', label: 'Idle 7 days' },
  { id: 'never', label: 'Never used' },
];
const fmt = (d) => (parseApiDate(d) ? formatApiDate(d) : '—');
const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ago = (d) => {
  const t = parseApiDate(d);
  if (!t) return 'never';
  const m = Math.max(0, Math.round((Date.now() - t.getTime()) / 60000));
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};

const Pill = ({ conf }) => (
  <View style={[s.pill, { backgroundColor: conf.bg }]}>
    <Feather name={conf.icon} size={11} color={conf.fg} />
    <Text style={[s.pillText, { color: conf.fg }]}>{conf.label}</Text>
  </View>
);

const Search = ({ value, onChange, onSubmit, placeholder, isMobile }) => (
  <View style={[s.search, isMobile && { width: '100%', maxWidth: '100%' }]}>
    <Feather name="search" size={14} color="#94a3b8" />
    <TextInput style={s.searchInput} value={value} onChangeText={onChange} onSubmitEditing={onSubmit} placeholder={placeholder} placeholderTextColor="#94a3b8" />
    {value ? <TouchableOpacity onPress={() => { onChange(''); onSubmit(''); }}><Feather name="x" size={14} color="#94a3b8" /></TouchableOpacity> : null}
  </View>
);

/* ---------------- one operator ---------------- */
const OperatorPanel = ({ partnerId, onClose, isMobile }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('recharges');
  useEffect(() => {
    (async () => {
      const res = await OneBssApi.getOperatorUsage({ partner_id: partnerId });
      if (!res.ok || res.data?.success === false) setError(res.data?.message || `Could not load (HTTP ${res.status}).`);
      else setData(res.data);
    })();
  }, [partnerId]);
  const op = data?.operator;
  const days = data?.days || [];
  const maxR = Math.max(1, ...days.map((d) => d.recharges));
  const maxL = Math.max(1, ...days.map((d) => d.logins));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[s.backdrop, !isMobile && { alignItems: 'flex-end', padding: 0 }]}>
        <View style={[s.panel, isMobile ? s.panelMobile : s.panelSide]}>
          <View style={s.panelHead}>
            <View style={s.avatar}><Feather name="briefcase" size={18} color={ACC} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.panelTitle} numberOfLines={2}>{op?.company_name || op?.partner_name || `Operator #${partnerId}`}</Text>
              <Text style={s.sub} numberOfLines={1}>{op ? [op.username ? `@${op.username}` : null, op.under ? `under ${op.under}` : null].filter(Boolean).join(' · ') : ''}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={s.iconBtn}><Feather name="x" size={16} color="#334155" /></TouchableOpacity>
          </View>
          {!data && !error ? <ActivityIndicator size="large" color={ACC} style={{ marginVertical: 40 }} /> : null}
          {error ? <Text style={[s.error, { padding: 16 }]}>{error}</Text> : null}
          {op ? (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
              <View style={s.facts}>
                {[
                  ['Status', <Pill key="u" conf={USAGE[op.usage] || USAGE.never} />],
                  ['Last login', `${ago(op.last_login)}`],
                  ['Logins today / 7 days', `${op.logins_today} / ${op.logins_7d}`],
                  ['Recharges today', `${op.recharges_today} · ${money(op.amount_today)}`],
                  ['Recharges 30 days', `${op.recharges_30d} · ${money(op.amount_30d)}`],
                  ['Last recharge', ago(op.last_recharge_at)],
                  ['Customers', String(op.customers)],
                  ['Wallet', money(op.wallet)],
                  ['Packages', `Internet ${op.packages.internet} · IPTV ${op.packages.iptv} · OTT ${op.packages.ott}`],
                ].map(([k, v]) => (
                  <View key={k} style={s.fact}>
                    <Text style={s.factLabel}>{k}</Text>
                    {typeof v === 'string' ? <Text style={s.factValue}>{v}</Text> : <View style={{ marginTop: 6 }}>{v}</View>}
                  </View>
                ))}
              </View>

              <View style={s.group}>
                <Text style={s.groupTitle}>Last 14 days</Text>
                <View style={s.chart}>
                  {days.map((d) => (
                    <View key={d.day} style={s.chartCol}>
                      <View style={s.bars}>
                        <View style={[s.bar, { height: `${(d.logins / maxL) * 100}%`, backgroundColor: '#93c5fd' }]} />
                        <View style={[s.bar, { height: `${(d.recharges / maxR) * 100}%`, backgroundColor: ACC }]} />
                      </View>
                      <Text style={s.chartLabel}>{d.day.slice(8)}</Text>
                    </View>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', gap: 14 }}>
                  <View style={s.legend}><View style={[s.dot, { backgroundColor: '#93c5fd' }]} /><Text style={s.sub}>Logins</Text></View>
                  <View style={s.legend}><View style={[s.dot, { backgroundColor: ACC }]} /><Text style={s.sub}>Recharges</Text></View>
                </View>
              </View>

              <View style={s.switchRow}>
                {[['recharges', 'Recharges'], ['logins', 'Logins'], ['transactions', 'Wallet']].map(([id, l]) => (
                  <TouchableOpacity key={id} style={[s.switchBtn, tab === id && s.switchOn]} onPress={() => setTab(id)}>
                    <Text style={[s.switchText, tab === id && { color: '#ffffff' }]}>{l}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={s.group}>
                {tab === 'recharges' ? (data.recharges || []).map((r) => (
                  <View key={r.log_id} style={s.line}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.td} numberOfLines={1}>{r.username || '—'} · {r.kind}{r.renewal_type === 'advance' ? ' (renewal)' : ''}</Text>
                      <Text style={s.sub}>{fmt(r.created_at)}{r.created_by ? ` · by ${r.created_by}` : ''}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[s.td, { fontWeight: '700' }]}>{money(r.amount)}</Text>
                      <Text style={[s.sub, { color: r.status === 'success' ? '#047857' : r.status === 'cancelled' ? '#64748b' : '#b45309' }]}>{r.status}</Text>
                    </View>
                  </View>
                )) : tab === 'logins' ? (data.logins || []).map((l, i) => (
                  <View key={i} style={s.line}>
                    <Feather name={l.action === 'login' ? 'log-in' : 'alert-triangle'} size={14} color={l.action === 'login' ? ACC : '#b91c1c'} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.td}>{l.action === 'login' ? 'Logged in' : 'Login failed'} · {l.username || ''}</Text>
                      <Text style={s.sub} numberOfLines={1}>{fmt(l.created_at)}{l.ip_address ? ` · ${l.ip_address}` : ''}</Text>
                    </View>
                  </View>
                )) : (data.transactions || []).map((t) => (
                  <View key={t.ledger_id} style={s.line}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.td} numberOfLines={2}>{t.Remark || '—'}</Text>
                      <Text style={s.sub}>{fmt(t.txn_timestamp)}{t.wallet_type && t.wallet_type !== 'Single' ? ` · ${t.wallet_type} wallet` : ''}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[s.td, { fontWeight: '700', color: t.txn_type === 'credit' ? '#047857' : '#b91c1c' }]}>{t.txn_type === 'credit' ? '+' : '−'}{money(t.txn_amount)}</Text>
                      <Text style={s.sub}>bal {money(t.balance_after_txn)}</Text>
                    </View>
                  </View>
                ))}
                {!((tab === 'recharges' ? data.recharges : tab === 'logins' ? data.logins : data.transactions) || []).length ? (
                  <Text style={[s.sub, { padding: 14 }]}>Nothing yet.</Text>
                ) : null}
              </View>
            </ScrollView>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};

/* ---------------- below RADIUS price ---------------- */
const PriceAlerts = ({ isMobile, refreshSignal }) => {
  const [days, setDays] = useState(30);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const load = useCallback(async () => {
    setLoading(true);
    const res = await OneBssApi.getPriceAlerts({ days, q: query, page, limit: 50 });
    setLoading(false);
    if (!res.ok || res.data?.success === false) { setError(res.data?.message || `Could not load (HTTP ${res.status}).`); return; }
    setError('');
    setData(res.data);
  }, [days, query, page]);
  useEffect(() => { load(); }, [load, refreshSignal]);
  const sum = data?.summary || {};
  const rows = data?.data || [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  return (
    <>
      <View style={s.alertNote}>
        <Feather name="alert-triangle" size={14} color="#b91c1c" />
        <Text style={[s.noteText, { color: '#991b1b' }]}>Recharges whose internet part was sold for less than RADIUS charges for that plan — the difference is lost on every one. Fix the plan prices / combo discounts of these operators.</Text>
      </View>
      <View style={s.tiles}>
        {[['Recharges below price', sum.count ?? '…', '#b91c1c'], ['Total loss', sum.loss !== undefined ? money(sum.loss) : '…', '#b91c1c'], ['Operators', sum.operators ?? '…', '#475569']].map(([l, v, c]) => (
          <View key={l} style={[s.tile, isMobile && { minWidth: '46%' }]}>
            <Text style={[s.tileLabel, { color: c }]}>{l}</Text>
            <Text style={[s.tileValue, { color: c }]}>{v}</Text>
          </View>
        ))}
      </View>
      <View style={[s.toolbar, isMobile && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {[1, 7, 30, 90].map((d) => (
            <TouchableOpacity key={d} style={[s.chip, days === d && s.chipOn]} onPress={() => { setDays(d); setPage(1); }}>
              <Text style={[s.chipText, days === d && { color: '#ffffff' }]}>{d === 1 ? 'Today' : `${d} days`}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <Search value={search} onChange={setSearch} onSubmit={(v) => { setQuery(typeof v === 'string' ? v : search.trim()); setPage(1); }} placeholder="Operator, username, plan…" isMobile={isMobile} />
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}
      {loading && !data ? <ActivityIndicator size="large" color={ACC} style={{ marginVertical: 30 }} /> : (
        <View style={s.card}>
          {rows.map((r) => (
            <View key={r.log_id} style={[s.line, { paddingHorizontal: 14 }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.td, { fontWeight: '700' }]} numberOfLines={1}>{r.operator || `#${r.partner_id}`} · {r.username || '—'}</Text>
                <Text style={s.sub} numberOfLines={2}>{r.combo_name ? `Combo ${r.combo_name} · ` : ''}{r.plan} · {fmt(r.created_at)}{r.created_by ? ` · by ${r.created_by}` : ''}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.sub}>RADIUS {money(r.radius_price)} · charged {money(r.charged)}</Text>
                <Text style={[s.td, { fontWeight: '800', color: '#b91c1c' }]}>−{money(r.loss)}</Text>
              </View>
            </View>
          ))}
          {!rows.length ? <Text style={[s.sub, { padding: 24, textAlign: 'center' }]}>No recharge below the RADIUS price in this period.</Text> : null}
        </View>
      )}
      {data && data.total > data.limit ? (
        <View style={s.pager}>
          <TouchableOpacity disabled={page <= 1} onPress={() => setPage((p) => p - 1)} style={[s.pageBtn, page <= 1 && { opacity: 0.4 }]}><Feather name="chevron-left" size={14} color="#334155" /></TouchableOpacity>
          <Text style={s.sub}>Page {page} of {pages}</Text>
          <TouchableOpacity disabled={page >= pages} onPress={() => setPage((p) => p + 1)} style={[s.pageBtn, page >= pages && { opacity: 0.4 }]}><Feather name="chevron-right" size={14} color="#334155" /></TouchableOpacity>
        </View>
      ) : null}
    </>
  );
};

/* ---------------- screen ---------------- */
export const OperatorUsageScreen = ({ user, refreshSignal }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const role = String(user?.role || '').toLowerCase().replace(/[\s_-]+/g, '');
  const canAlerts = (role === 'superadmin' || (role === 'admin' && !!user?.is_top)) && can(user, 'partners.price_alerts', 'allow');
  const [view, setView] = useState('operators');
  const [usage, setUsage] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await OneBssApi.getOperatorUsage({ usage, q: query, page, limit: 50 });
    setLoading(false);
    if (!res.ok || res.data?.success === false) { setError(res.data?.message || `Could not load (HTTP ${res.status}).`); return; }
    setError('');
    setData(res.data);
  }, [usage, query, page]);
  useEffect(() => { if (view === 'operators') load(); }, [load, refreshSignal, view]);

  const sum = data?.summary || {};
  const rows = data?.data || [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const tiles = [
    { label: 'Onboarded', value: sum.operators, color: '#334155', icon: 'users', f: '' },
    { label: 'Active (7 days)', value: sum.active, color: '#047857', icon: 'zap', f: 'active' },
    { label: 'Logs in only', value: sum.login_only, color: '#b45309', icon: 'log-in', f: 'login_only' },
    { label: 'Idle / never', value: (sum.idle ?? 0) + (sum.never ?? 0), color: '#b91c1c', icon: 'moon', f: 'idle' },
    { label: 'Recharges today', value: sum.recharges_today !== undefined ? `${sum.recharges_today} · ${money(sum.amount_today)}` : undefined, color: ACC, icon: 'trending-up' },
    { label: 'Logins today', value: sum.logins_today, color: '#1d4ed8', icon: 'log-in' },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
      <ScrollView contentContainerStyle={{ padding: isMobile ? 12 : 24, gap: 14 }}>
        {canAlerts ? (
          <View style={s.switchRow}>
            {[['operators', 'Operators', 'users'], ['alerts', 'Below RADIUS price', 'alert-triangle']].map(([id, l, icon]) => (
              <TouchableOpacity key={id} style={[s.switchBtn, view === id && s.switchOn]} onPress={() => setView(id)}>
                <Feather name={icon} size={13} color={view === id ? '#ffffff' : '#475569'} />
                <Text style={[s.switchText, view === id && { color: '#ffffff' }]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        {view === 'alerts' ? <PriceAlerts isMobile={isMobile} refreshSignal={refreshSignal} /> : (
          <>
            {error ? <Text style={s.error}>{error}</Text> : null}
            <View style={s.tiles}>
              {tiles.map((t) => (
                <TouchableOpacity key={t.label} style={[s.tile, isMobile && { minWidth: '46%' }]} disabled={t.f === undefined} onPress={() => { setUsage(t.f); setPage(1); }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Feather name={t.icon} size={13} color={t.color} />
                    <Text style={[s.tileLabel, { color: t.color }]}>{t.label}</Text>
                  </View>
                  <Text style={[s.tileValue, { color: t.color }, typeof t.value === 'string' && { fontSize: 17 }]}>{t.value ?? (loading ? '…' : 0)}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={[s.toolbar, isMobile && { flexDirection: 'column', alignItems: 'stretch' }]}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {FILTERS.map((f) => (
                  <TouchableOpacity key={f.id || 'all'} style={[s.chip, usage === f.id && s.chipOn]} onPress={() => { setUsage(f.id); setPage(1); }}>
                    <Text style={[s.chipText, usage === f.id && { color: '#ffffff' }]}>{f.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <Search value={search} onChange={setSearch} onSubmit={(v) => { setQuery(typeof v === 'string' ? v : search.trim()); setPage(1); }} placeholder="Company, username, distributor…" isMobile={isMobile} />
            </View>

            {loading && !data ? <ActivityIndicator size="large" color={ACC} style={{ marginVertical: 30 }} /> : isMobile ? (
              <View style={{ gap: 10 }}>
                {rows.map((r) => (
                  <TouchableOpacity key={r.partner_id} style={s.mCard} onPress={() => setSelected(r.partner_id)}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[s.td, { fontWeight: '700' }]} numberOfLines={2}>{r.company_name || r.partner_name}</Text>
                        <Text style={s.sub} numberOfLines={1}>{r.username ? `@${r.username}` : ''}{r.under ? ` · ${r.under}` : ''}</Text>
                      </View>
                      <Pill conf={USAGE[r.usage] || USAGE.never} />
                    </View>
                    <Text style={s.sub}>Today: {r.recharges_today} recharges · {money(r.amount_today)} · {r.logins_today} logins</Text>
                    <Text style={s.sub}>Last login {ago(r.last_login)} · last recharge {ago(r.last_recharge_at)}</Text>
                  </TouchableOpacity>
                ))}
                {!rows.length ? <Text style={[s.sub, { padding: 24, textAlign: 'center' }]}>No operators here.</Text> : null}
              </View>
            ) : (
              <View style={s.card}>
                <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: '100%', flexGrow: 1 }}>
                  <View style={{ minWidth: 1180, flexGrow: 1 }}>
                    <View style={[s.tr, s.thRow]}>
                      <Text style={[s.th, { width: 230 }]}>Operator</Text>
                      <Text style={[s.th, { width: 130 }]}>Usage</Text>
                      <Text style={[s.th, { width: 140 }]}>Last login</Text>
                      <Text style={[s.th, { width: 110, textAlign: 'center' }]}>Logins today</Text>
                      <Text style={[s.th, { width: 160 }]}>Recharges today</Text>
                      <Text style={[s.th, { width: 150 }]}>30 days</Text>
                      <Text style={[s.th, { width: 120, textAlign: 'right' }]}>Customers</Text>
                      <Text style={[s.th, { flex: 1, minWidth: 120, textAlign: 'right' }]}>Wallet</Text>
                      <View style={{ width: 24 }} />
                    </View>
                    {rows.map((r) => (
                      <TouchableOpacity key={r.partner_id} style={s.tr} onPress={() => setSelected(r.partner_id)} activeOpacity={0.7}>
                        <View style={{ width: 230, paddingRight: 8 }}>
                          <Text style={[s.td, { fontWeight: '700' }]} numberOfLines={2}>{r.company_name || r.partner_name}</Text>
                          <Text style={s.sub} numberOfLines={1}>{r.username ? `@${r.username}` : ''}{r.under ? ` · ${r.under}` : ''}</Text>
                        </View>
                        <View style={{ width: 130 }}><Pill conf={USAGE[r.usage] || USAGE.never} /></View>
                        <View style={{ width: 140 }}>
                          <Text style={s.td}>{ago(r.last_login)}</Text>
                          <Text style={s.sub}>{r.logins_7d} in 7 days</Text>
                        </View>
                        <Text style={[s.td, { width: 110, textAlign: 'center', fontWeight: r.logins_today ? '700' : '400' }]}>{r.logins_today}</Text>
                        <View style={{ width: 160 }}>
                          <Text style={[s.td, { fontWeight: r.recharges_today ? '700' : '400' }]}>{r.recharges_today} · {money(r.amount_today)}</Text>
                          <Text style={s.sub}>last {ago(r.last_recharge_at)}</Text>
                        </View>
                        <Text style={[s.td, { width: 150 }]}>{r.recharges_30d} · {money(r.amount_30d)}</Text>
                        <Text style={[s.td, { width: 120, textAlign: 'right' }]}>{r.customers}</Text>
                        <Text style={[s.td, { flex: 1, minWidth: 120, textAlign: 'right' }]}>{money(r.wallet)}</Text>
                        <Feather name="chevron-right" size={16} color="#94a3b8" style={{ width: 24, textAlign: 'right' }} />
                      </TouchableOpacity>
                    ))}
                    {!rows.length ? <Text style={[s.sub, { padding: 24, textAlign: 'center' }]}>No operators here.</Text> : null}
                  </View>
                </ScrollView>
              </View>
            )}
            {data && data.total > data.limit ? (
              <View style={s.pager}>
                <TouchableOpacity disabled={page <= 1} onPress={() => setPage((p) => p - 1)} style={[s.pageBtn, page <= 1 && { opacity: 0.4 }]}><Feather name="chevron-left" size={14} color="#334155" /></TouchableOpacity>
                <Text style={s.sub}>Page {page} of {pages} · {data.total} operators</Text>
                <TouchableOpacity disabled={page >= pages} onPress={() => setPage((p) => p + 1)} style={[s.pageBtn, page >= pages && { opacity: 0.4 }]}><Feather name="chevron-right" size={14} color="#334155" /></TouchableOpacity>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
      {selected ? <OperatorPanel partnerId={selected} isMobile={isMobile} onClose={() => setSelected(null)} /> : null}
    </View>
  );
};

const s = StyleSheet.create({
  error: { fontSize: 13, color: '#b91c1c' },
  alertNote: { flexDirection: 'row', gap: 8, padding: 12, borderRadius: 10, backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca' },
  noteText: { flex: 1, fontSize: 12.5, lineHeight: 18 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, minWidth: 150, padding: 14, borderRadius: 12, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', gap: 6 },
  tileLabel: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  tileValue: { fontSize: 24, fontWeight: '800' },
  switchRow: { flexDirection: 'row', gap: 6, alignSelf: 'flex-start', padding: 4, borderRadius: 10, backgroundColor: '#f1f5f9', flexWrap: 'wrap' },
  switchBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  switchOn: { backgroundColor: ACC },
  switchText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  chipOn: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, minWidth: 240, maxWidth: 340, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  searchInput: { flex: 1, minWidth: 0, fontSize: 13, color: COLORS.textMain, outlineStyle: 'none' },
  card: { backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  thRow: { backgroundColor: '#f8fafc', paddingVertical: 9 },
  th: { fontSize: 11, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { fontSize: 13, color: COLORS.textMain },
  sub: { fontSize: 11.5, color: '#64748b', marginTop: 1 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 10.5, fontWeight: '800' },
  mCard: { backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 12, gap: 6 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10 },
  pageBtn: { width: 30, height: 30, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
  iconBtn: { width: 32, height: 32, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  panel: { backgroundColor: '#f8fafc', overflow: 'hidden' },
  panelSide: { width: 640, maxWidth: '100%', height: '100%', boxShadow: '-12px 0 30px rgba(15,23,42,0.18)' },
  panelMobile: { width: '100%', maxHeight: '94%', marginTop: 'auto', borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16, backgroundColor: '#ffffff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  avatar: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#ccfbf1', alignItems: 'center', justifyContent: 'center' },
  panelTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  fact: { flexGrow: 1, flexBasis: 160, minWidth: 140, padding: 12, borderRadius: 10, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0' },
  factLabel: { fontSize: 11, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.3 },
  factValue: { fontSize: 13.5, fontWeight: '800', color: '#0f172a', marginTop: 4 },
  group: { backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 12, gap: 8 },
  groupTitle: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 110 },
  chartCol: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  bars: { flex: 1, width: '100%', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 2 },
  bar: { width: '40%', minHeight: 2, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  chartLabel: { fontSize: 10, color: '#94a3b8' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 9, height: 9, borderRadius: 3 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
});
