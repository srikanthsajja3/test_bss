import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, TextInput, StyleSheet, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { OneBssApi } from '../../services/oneBssApi';
import { Btn, Note } from '../internet/shared';
import { RadiusKeyImportModal } from './RadiusKeyImportModal';

// the lists in the panels keep a fixed height and scroll inside (the page itself stays put)
const LIST_MAX = Platform.OS === 'web' ? 'calc(100vh - 320px)' : 520;
// desktop: the operations list keeps the window's height and scrolls inside
const NAV_MAX = Platform.OS === 'web' ? 'calc(100vh - 190px)' : 560;

// ---------------------------------------------------------------------------------------------
// Partners › Bulk operations: every sync / import / setting that works on many partners at once,
// on one page. Pick a card; its activity (progress, results, the settings table) shows right
// below the cards — no pop-up windows.
// ---------------------------------------------------------------------------------------------

// runs over the operators one by one on the server (partners_bulk_sync.php)
const RUNS = {
  internet: { title: 'Sync Internet customers', icon: 'wifi', color: '#3f8f6b', noun: 'customers',
    about: 'Every enabled operator\'s internet customers from RADIUS, one operator after another — the same as each partner\'s own "Sync Internet Users".' },
  iptv: { title: 'Sync IPTV customers', icon: 'tv', color: '#6b5fa8', noun: 'customers',
    about: 'Every customer mobile of every enabled operator is checked with Pioneer, one operator after another. This can take a long time on a big network.' },
  ott: { title: 'Sync OTT customers', icon: 'play-circle', color: '#3d7f99', noun: 'customers',
    about: 'OTTAggre has no customer list, so every customer mobile of every OTT-enabled operator is looked up one by one, one operator after another — the same as each partner\'s own "Sync OTT Users". Operators without an OTTAggre franchise id are skipped.' },
  branches: { title: 'Sync Partner branches', icon: 'git-branch', color: '#4f5b93', sa: true,
    about: 'Each operator\'s RADIUS branches brought in line with RADIUS: new branches of its RADIUS partner are added, branches RADIUS no longer lists are removed (one always stays). A new branch of a RADIUS partner shared by several operators is only reported.' },
  plans: { title: 'Sync Internet plans', icon: 'list', color: '#b7774a', sa: true,
    about: 'Each operator\'s RADIUS packages into the plan catalog, one operator after another. Sync only — no plan is assigned to any operator; assign them in the partner\'s Internet Plans as before.' },
};
// the same catalog for every operator: one call
const SINGLES = {
  iptv_plans: { title: 'Sync IPTV plans', icon: 'tv', color: '#a35d7a', call: () => OneBssApi.syncAllIptvPlans(),
    about: 'Pioneer\'s packs and their channels into the IPTV catalog (the same for every operator). Sync only — nothing is assigned.' },
  ott_plans: { title: 'Sync OTT plans', icon: 'play-circle', color: '#3d8597', call: () => OneBssApi.syncAllOttPlans(),
    about: 'OTTAggre\'s packages into the OTT catalog (the same for every operator). Sync only — nothing is assigned.' },
};

const STATE = {
  pending: { icon: 'clock', color: '#94a3b8', text: 'Waiting' },
  running: { icon: 'loader', color: '#2563eb', text: 'Running' },
  done: { icon: 'check-circle', color: '#16a34a', text: 'Done' },
  failed: { icon: 'x-circle', color: '#dc2626', text: 'Failed' },
  skipped: { icon: 'slash', color: '#b45309', text: 'Skipped' },
};
const finishedCount = (c) => (c ? c.done + c.failed + c.skipped : 0);

// ---------------------------------------------------------------------------------------------
// one run's activity: progress + every operator's result, Start / Stop / Continue
// ---------------------------------------------------------------------------------------------
// the numbers of one operator's finished run, as small tags
const Tag = ({ text, color, strong }) => (
  <Text style={[s.tag, { color, borderColor: `${color}55` }, strong && { backgroundColor: `${color}14`, fontWeight: '800' }]}>{text}</Text>
);
const ItemDetail = ({ type, it }) => {
  const [open, setOpen] = useState(false);
  const sm = it.summary;
  if (!sm || it.state === 'running') return null;
  if (type === 'iptv') {
    if (!sm.customers_found) return <Text style={s.small}>{it.message || 'No customers with a mobile number'}</Text>;
    return (
      <View style={s.tagRow}>
        <Tag text={`${sm.customers_found || 0} checked`} color="#475569" />
        <Tag text={`${sm.synced_ok || 0} in IPTV`} color="#16a34a" strong={sm.synced_ok > 0} />
        <Tag text={`${sm.not_on_iptv || 0} not in IPTV`} color="#64748b" />
        {sm.failed ? <Tag text={`${sm.failed} failed`} color="#dc2626" strong /> : null}
        {sm.stbs_added ? <Tag text={`${sm.stbs_added} STB(s) added`} color="#7c3aed" /> : null}
        {sm.customers_created ? <Tag text={`${sm.customers_created} new customer(s)`} color="#0284c7" /> : null}
      </View>
    );
  }
  if (type === 'ott') {
    if (!sm.customers_found) return <Text style={s.small}>{it.message || 'No customers with a mobile number'}</Text>;
    return (
      <View style={s.tagRow}>
        <Tag text={`${sm.customers_found || 0} checked`} color="#475569" />
        <Tag text={`${sm.synced_ok || 0} in OTT`} color="#16a34a" strong={sm.synced_ok > 0} />
        <Tag text={`${sm.not_on_ott || 0} not in OTT`} color="#64748b" />
        {sm.failed ? <Tag text={`${sm.failed} failed`} color="#dc2626" strong /> : null}
        {sm.created ? <Tag text={`${sm.created} new OTT account(s)`} color="#0284c7" /> : null}
      </View>
    );
  }
  if (type !== 'internet') return null;
  const rows = sm.failed_rows || [];
  const notSaved = (sm.rows_failed || 0) + (sm.accounts_update_failed || 0);
  return (
    <View>
      <View style={s.tagRow}>
        {sm.radius_rows != null ? <Tag text={`${sm.radius_rows} in RADIUS`} color="#475569" /> : null}
        <Tag text={`${sm.accounts_added || 0} added`} color="#16a34a" strong={sm.accounts_added > 0} />
        <Tag text={`${sm.accounts_updated || 0} updated`} color="#0284c7" />
        {sm.customers_created ? <Tag text={`${sm.customers_created} new customer(s)`} color="#7c3aed" /> : null}
        {sm.rows_skipped_no_mobile ? <Tag text={`${sm.rows_skipped_no_mobile} without mobile`} color="#d97706" /> : null}
        {notSaved ? <Tag text={`${notSaved} not saved`} color="#dc2626" strong /> : null}
        {rows.length ? (
          <TouchableOpacity onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
            <Text style={[s.small, { color: '#1d4ed8', fontWeight: '700' }]}>{open ? 'Hide' : 'Show'} accounts ({rows.length})</Text>
            <Feather name={open ? 'chevron-up' : 'chevron-down'} size={13} color="#1d4ed8" />
          </TouchableOpacity>
        ) : null}
      </View>
      {open ? (
        <View style={s.failList}>
          {rows.map((f, i) => (
            <Text key={`${f.acc_id}-${i}`} style={s.failRow} numberOfLines={3}>
              <Text style={{ fontWeight: '700', color: '#0f172a' }}>{f.username || '—'}</Text>
              <Text style={{ color: '#64748b' }}>{`  acc ${f.acc_id || '—'}  ·  `}</Text>
              <Text style={{ color: f.error === 'No mobile number in RADIUS' ? '#b45309' : '#b91c1c' }}>{f.error}</Text>
            </Text>
          ))}
          {notSaved + (sm.rows_skipped_no_mobile || 0) > rows.length ? <Text style={[s.small, { marginTop: 4 }]}>First {rows.length} shown — the rest are in internet_customer_sync.log</Text> : null}
        </View>
      ) : null}
    </View>
  );
};

const RunActivity = ({ type, st, busy, onAct, scopeLabel, compact }) => {
  const meta = RUNS[type];
  const counts = st?.counts;
  const total = counts?.total || 0;
  const finished = finishedCount(counts);
  const pct = total ? Math.round((finished / total) * 100) : 0;
  const leftover = counts ? counts.pending + counts.running : 0;
  const [filter, setFilter] = useState('');
  // "No customer in IPTV / OTT": every customer of the operator checked, none has the service
  const svc = type === 'ott' ? 'OTT' : 'IPTV';
  const isNoIptv = (it) => it.state === 'done' && ((type === 'iptv' && !!it.summary?.no_iptv) || (type === 'ott' && !!it.summary?.no_ott));
  const noIptvCount = (st?.items || []).filter(isNoIptv).length;
  const items = (st?.items || []).filter((it) => !filter || (filter === 'noiptv' ? isNoIptv(it) : it.state === filter));
  return (
    <View>
      {st?.interrupted ? <View style={{ marginBottom: 4 }}><Note tone="warn" text="The server stopped this run before it finished. Continue goes on with the operators that are left." /></View> : null}
      {counts ? (
        <View>
          <View style={s.rowBetween}>
            <Text style={s.big}>{st.running ? 'Running' : st.stopped ? 'Stopped' : st.interrupted ? 'Interrupted' : 'Last run'} · {finished}/{total} operators</Text>
            <Text style={s.small}>{st.running ? `started ${st.started_at || ''}` : st.finished_at ? `finished ${st.finished_at}` : ''}{st.started_by ? ` · by ${st.started_by}` : ''}</Text>
          </View>
          <View style={s.bar}><View style={[s.barFill, { width: `${pct}%`, backgroundColor: meta.color }]} /></View>
          <View style={s.chips}>
            {['done', 'failed', 'skipped', 'pending'].map((k) => (counts[k] ? (
              <TouchableOpacity key={k} onPress={() => setFilter(filter === k ? '' : k)} style={[s.chip, { borderColor: STATE[k].color }, filter === k && { backgroundColor: `${STATE[k].color}18` }]}>
                <Feather name={STATE[k].icon} size={11} color={STATE[k].color} />
                <Text style={[s.chipText, { color: STATE[k].color }]}>{counts[k]} {STATE[k].text.toLowerCase()}</Text>
              </TouchableOpacity>
            ) : null))}
            {noIptvCount ? (
              <TouchableOpacity onPress={() => setFilter(filter === 'noiptv' ? '' : 'noiptv')} style={[s.chip, { borderColor: '#d97706' }, filter === 'noiptv' && { backgroundColor: '#d9770618' }]}>
                <Feather name={type === 'ott' ? 'play-circle' : 'tv'} size={11} color="#d97706" />
                <Text style={[s.chipText, { color: '#d97706' }]}>{noIptvCount} {noIptvCount === 1 ? 'operator' : 'operators'} with no {svc} customers</Text>
              </TouchableOpacity>
            ) : null}
            {filter ? <Text style={s.small}>· showing only these (tap again for all)</Text> : null}
          </View>
          <ScrollView style={[s.list, { maxHeight: LIST_MAX, minHeight: Math.min(items.length, 4) * 56 }]} nestedScrollEnabled showsVerticalScrollIndicator>
            {items.map((it) => {
              const sm = STATE[it.state] || STATE.pending;
              return (
                <View key={it.partner_id} style={s.item}>
                  {it.state === 'running' ? <ActivityIndicator size="small" color={sm.color} /> : <Feather name={sm.icon} size={15} color={sm.color} />}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Text style={s.itemName} numberOfLines={1}>{it.name} <Text style={s.small}>#{it.partner_id}</Text></Text>
                      {isNoIptv(it) ? <Text style={s.noIptv}>No {svc} customers</Text> : null}
                    </View>
                    {it.state === 'running' && it.progress ? (
                      <Text style={s.small}>{it.progress.done}/{it.progress.total} {meta.noun || 'items'}…</Text>
                    ) : it.summary && (type === 'iptv' || type === 'ott' || type === 'internet') ? (
                      <>
                        <ItemDetail type={type} it={it} />
                        {it.summary.failures?.length ? <Text style={[s.small, { color: '#b91c1c', marginTop: 3 }]} numberOfLines={2}>{it.summary.failures[0].mobile}: {it.summary.failures[0].message}</Text> : null}
                      </>
                    ) : it.message ? (
                      <Text style={[s.small, it.state === 'failed' && { color: '#b91c1c' }]} numberOfLines={3}>{it.message}</Text>
                    ) : null}
                  </View>
                  <Text style={[s.stateText, { color: sm.color }]}>{sm.text}</Text>
                </View>
              );
            })}
          </ScrollView>
        </View>
      ) : (
        <Text style={s.small}>Not run yet.</Text>
      )}
    </View>
  );
};

// ---------------------------------------------------------------------------------------------
// one-call catalog syncs (IPTV / OTT plans)
// ---------------------------------------------------------------------------------------------
// IPTV: the channel lists of every pack are read on the server after the reply
const ChannelRun = ({ ch }) => {
  if (!ch) return null;
  const running = ch.state === 'running';
  const pct = ch.packs_total ? Math.min(100, Math.round(((ch.packs_synced + ch.packs_failed) / ch.packs_total) * 100)) : 0;
  const when = (t) => (t ? new Date(t * 1000).toLocaleString() : '');
  return (
    <View style={[s.resultBox, { borderColor: running ? '#ddd6fe' : ch.state === 'failed' ? '#fecaca' : '#e2e8f0' }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {running ? <ActivityIndicator size="small" color="#7c3aed" /> : <Feather name={ch.state === 'failed' ? 'x-circle' : 'check-circle'} size={14} color={ch.state === 'failed' ? '#dc2626' : '#16a34a'} />}
        <Text style={[s.big, { fontSize: 13 }]}>
          Channel lists · {running ? `reading… ${ch.packs_synced + ch.packs_failed}/${ch.packs_total || '?'} pack(s)` : ch.state === 'failed' ? 'failed' : 'done'}
        </Text>
      </View>
      {running ? <View style={{ height: 6, borderRadius: 3, backgroundColor: '#ede9fe', marginTop: 8 }}><View style={{ width: `${pct}%`, height: 6, borderRadius: 3, backgroundColor: '#7c3aed' }} /></View> : null}
      <Text style={[s.small, { marginTop: 6 }]}>
        {ch.packs_synced || 0} pack(s) read · {ch.channels || 0} channel(s){ch.packs_failed ? ` · ${ch.packs_failed} failed (see iptv_plan_sync.log)` : ''}
        {ch.error ? ` · ${ch.error}` : ''}
        {` · started ${when(ch.started)}${ch.by ? ` by ${ch.by}` : ''}${ch.finished ? ` · finished ${when(ch.finished)}` : ''}`}
      </Text>
    </View>
  );
};

const SingleActivity = ({ id, last, onRun, busy, channels, compact }) => {
  const meta = SINGLES[id];
  return (
    <View>
      {!busy && !last && !(id === 'iptv_plans' && channels) ? <Text style={s.small}>Not synced in this session yet.</Text> : null}
      {busy ? (
        <View style={[s.resultBox, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
          <ActivityIndicator size="small" color={meta.color} />
          <Text style={s.small}>Syncing… this can take a minute.</Text>
        </View>
      ) : last ? (
        <View style={[s.resultBox, { borderColor: last.ok ? '#bbf7d0' : '#fecaca', backgroundColor: last.ok ? '#f0fdf4' : '#fef2f2' }]}>
          <Text style={[s.big, { color: last.ok ? '#166534' : '#991b1b', fontSize: 13 }]}>{last.ok ? 'Done' : 'Failed'} · {last.at}</Text>
          <Text style={[s.small, { marginTop: 4, color: '#334155' }]}>{last.message}</Text>
        </View>
      ) : null}
      {id === 'iptv_plans' ? <ChannelRun ch={channels} /> : null}
    </View>
  );
};

// ---------------------------------------------------------------------------------------------
// Partner settings: every partner's switches in one table (partner_bulk_settings.php)
// ---------------------------------------------------------------------------------------------
const KYC_LABEL = { digilocker: 'DigiLocker', scoreme: 'ScoreMe', quickekyc: 'QuickeKYC', manual: 'Manual' };
const LEVELS = [['', 'All'], ['operator', 'Operators'], ['admin', 'Distributors']];
const PAGE = 50;

const Toggle = ({ on, partial, onPress, disabled, color = '#16a34a' }) => (
  <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityRole="switch" accessibilityState={{ checked: !!on }}
    style={{ width: 34, height: 20, borderRadius: 10, padding: 2, backgroundColor: on ? color : partial ? '#fcd34d' : '#cbd5e1', alignItems: on ? 'flex-end' : partial ? 'center' : 'flex-start', opacity: disabled ? 0.45 : 1 }}>
    <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: '#ffffff' }} />
  </TouchableOpacity>
);

// the four settings, each its own card / table
const SETTINGS = {
  set_kyc: { key: 'kyc', title: 'KYC methods', icon: 'shield', color: '#8a5a9e', opsOnly: true,
    about: 'Which Aadhaar verification methods each operator can use. Click a method on a row to add / remove it, or tick operators and add / remove a method for all of them.' },
  set_pg: { key: 'pg', title: 'Payment gateways', icon: 'credit-card', color: '#46689c', opsOnly: true,
    about: 'Gateway account per wallet, and for customer online recharge.' },
  set_aadhaar: { key: 'aadhaar', title: 'Aadhaar for recharge', icon: 'user-check', color: '#4c8a5a', opsOnly: true,
    about: 'Whether an operator\'s customers must be Aadhaar verified before a recharge.' },
  set_profile: { key: 'profile', title: 'One-time details edit', icon: 'edit-3', color: '#3e7c78', opsOnly: false,
    about: 'Open a one-time edit for a partner: on next login they can update their name, company, mobile, email and region once; saving closes it again.' },
};
const WALLET_LABEL = { Single: 'Wallet', Internet: 'Internet', IPTV: 'IPTV', OTT: 'OTT' };
const WALLET_COLOR = { Single: '#475569', Internet: '#059669', IPTV: '#7c3aed', OTT: '#0284c7' };

const PartnerSettings = ({ isMobile, mode }) => {
  const meta = SETTINGS[mode];
  const kind = meta.key;
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [level, setLevel] = useState(meta.opsOnly ? 'operator' : '');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(PAGE);
  const [sel, setSel] = useState({});
  const [busyKey, setBusyKey] = useState('');
  const [bulk, setBulk] = useState({ kycWhat: 'kyc_add', kyc: 'quickekyc', purpose: 'topup_all', account: '0', flag: '1' });

  const load = useCallback(async () => {
    const res = await OneBssApi.getPartnerBulkSettings();
    if (res.ok && res.data?.success) { setData(res.data); setErr(''); } else setErr(res.data?.message || 'Could not load the partners');
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setSel({}); setLevel(meta.opsOnly ? 'operator' : ''); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    const all = data?.partners || [];
    const t = q.trim().toLowerCase();
    return all.filter((p) => (meta.opsOnly ? p.role === 'operator' : (!level || p.role === level))
      && (!t || [p.partner_name, p.company_name, p.username, String(p.partner_id)].some((v) => String(v || '').toLowerCase().includes(t))));
  }, [data, q, level, meta.opsOnly]);
  useEffect(() => setPage(1), [q, level, mode, perPage]);
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const view = rows.slice((page - 1) * perPage, page * perPage);
  const selIds = Object.keys(sel).filter((k) => sel[k]).map(Number);
  // every partner that matches the search / level, on all pages
  const allMatching = rows.length > 0 && rows.every((p) => sel[p.partner_id]);
  const tickAllMatching = () => setSel((cur) => { const n = { ...cur }; rows.forEach((p) => { n[p.partner_id] = true; }); return n; });

  const save = async (action, ids, extra, key) => {
    setBusyKey(key || action);
    const res = await OneBssApi.savePartnerBulkSettings(action, ids, extra);
    setBusyKey('');
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not save'); return false; }
    const fresh = {};
    (res.data.partners || []).forEach((p) => { fresh[p.partner_id] = p; });
    setData((d) => (d ? { ...d, partners: d.partners.map((p) => fresh[p.partner_id] || p) } : d));
    toast.success(res.data.message || 'Saved');
    return true;
  };

  const applyBulk = async () => {
    if (!selIds.length) return;
    let ok = false;
    if (kind === 'kyc') ok = await save(bulk.kycWhat, selIds, { providers: [bulk.kyc] }, 'bulk');
    else if (kind === 'pg') ok = await save('pg_account', selIds, { purpose: bulk.purpose, pg_account_id: Number(bulk.account) || 0 }, 'bulk');
    else if (kind === 'aadhaar') ok = await save('aadhaar_recharge', selIds, { required: bulk.flag === '1' }, 'bulk');
    else ok = await save('profile_edit', selIds, { allow: bulk.flag === '1' }, 'bulk');
    if (ok) setSel({});
  };

  if (err) return <Note tone="error" text={err} />;
  if (!data) return <View style={{ padding: 24, alignItems: 'center' }}><ActivityIndicator color={meta.color} /></View>;
  const pgAccs = (data.pg_accounts || []).filter((a) => a.is_active);
  // an operator can get its own Super Distributor's accounts or the super admin's
  const accsFor = (p) => pgAccs.filter((a) => a.owner_id === 0 || a.owner_id === p.top_id);
  const accLabel = (a) => `${a.name} · ${a.gateway_label}${a.owner_id === 0 ? ' · super admin' : ''}`;
  const webSelect = (value, onChange, options, width) => (Platform.OS === 'web' && typeof document !== 'undefined' ? (
    <select value={value} onChange={(e) => onChange(e.target.value)} style={{ height: 34, padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12.5, fontWeight: 600, color: '#0f172a', width }}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  ) : null);
  const setB = (k) => (v) => setBulk((b) => ({ ...b, [k]: v }));
  const allOnPage = view.length > 0 && view.every((p) => sel[p.partner_id]);
  const notReady = (kind === 'pg' && !data.ready?.gateways) ? 'Gateway accounts need migrations/2026_11_28_pg_accounts.sql on the server.'
    : (kind === 'pg' && !pgAccs.length) ? 'There is no active gateway account yet — add one on the Payment Gateways page first.'
    : (kind === 'aadhaar' && !data.ready?.aadhaar_recharge) ? 'The Aadhaar-for-recharge column is not on this server yet.'
      : (kind === 'profile' && !data.ready?.profile_edit) ? 'Run migrations/partner_profile_edit.sql on the server first.' : '';

  const cell = (p) => {
    const id = p.partner_id;
    if (kind === 'kyc') {
      return (
        <View style={s.chipCell}>
          {(data.kyc_providers || []).map((k) => {
            const on = (p.kyc || []).includes(k);
            const key = `kyc-${id}-${k}`;
            return (
              <TouchableOpacity key={k} disabled={!!busyKey} onPress={() => save(on ? 'kyc_remove' : 'kyc_add', [id], { providers: [k] }, key)} style={[s.opt, on && s.optOn]}>
                {busyKey === key ? <ActivityIndicator size="small" color="#7c3aed" /> : <Feather name={on ? 'check' : 'plus'} size={11} color={on ? '#6d28d9' : '#94a3b8'} />}
                <Text style={[s.optText, on && { color: '#6d28d9' }]}>{KYC_LABEL[k] || k}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      );
    }
    if (kind === 'pg') {
      return (
        <View style={{ gap: 6 }}>
          {Object.keys(p.pg || {}).map((pp) => {
            const w = pp === 'customer' ? null : pp.slice(6);
            const key = `pg-${id}-${pp}`;
            return (
              <View key={pp} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text style={[s.walletTag, { color: w ? WALLET_COLOR[w] : '#0f766e', borderColor: `${w ? WALLET_COLOR[w] : '#0f766e'}55` }]}>{w ? (WALLET_LABEL[w] || w) : 'Customers'}</Text>
                {webSelect(String(p.pg[pp] || 0), (v) => save('pg_account', [id], { purpose: pp, pg_account_id: Number(v) || 0 }, key),
                  [['0', 'No gateway'], ...accsFor(p).map((a) => [String(a.id), accLabel(a)])], 260)}
                {busyKey === key ? <ActivityIndicator size="small" color="#0284c7" /> : null}
              </View>
            );
          })}
        </View>
      );
    }
    if (kind === 'aadhaar') {
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Toggle on={!!p.aadhaar_required_for_recharge} disabled={!!busyKey} onPress={() => save('aadhaar_recharge', [id], { required: !p.aadhaar_required_for_recharge }, `aad-${id}`)} />
          <Text style={s.small}>{busyKey === `aad-${id}` ? 'Saving…' : p.aadhaar_required_for_recharge ? 'Required' : 'Not required'}</Text>
        </View>
      );
    }
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Toggle on={!!p.profile_edit_allowed} color="#0f766e" disabled={!!busyKey} onPress={() => save('profile_edit', [id], { allow: !p.profile_edit_allowed }, `pe-${id}`)} />
        <Text style={s.small} numberOfLines={2}>{busyKey === `pe-${id}` ? 'Saving…' : p.profile_edit_allowed ? 'Open — partner can edit once' : p.profile_updated_at ? `Closed · last updated ${String(p.profile_updated_at).slice(0, 10)}` : 'Closed'}</Text>
      </View>
    );
  };

  const colLabel = kind === 'kyc' ? 'KYC methods' : kind === 'pg' ? 'Gateway account (per wallet · customers)' : kind === 'aadhaar' ? 'Aadhaar for recharge' : 'One-time details edit';

  return (
    <View>
      {notReady ? <View style={{ marginTop: 8 }}><Note tone="warn" text={notReady} /></View> : null}

      <View style={[s.toolbar, isMobile && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={[s.search, isMobile ? null : { flex: 1 }]}>
          <Feather name="search" size={14} color="#94a3b8" />
          <TextInput value={q} onChangeText={setQ} placeholder={meta.opsOnly ? 'Search operator, company, username or ID' : 'Search partner, company, username or ID'} placeholderTextColor="#94a3b8" style={s.searchInput} />
        </View>
        {!meta.opsOnly ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {LEVELS.map(([v, l]) => (
              <TouchableOpacity key={v} onPress={() => setLevel(v)} style={[s.seg, level === v && s.segOn]}>
                <Text style={[s.segText, level === v && { color: '#ffffff' }]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>

      {selIds.length ? (
        <View style={[s.bulkBar, isMobile && { flexDirection: 'column', alignItems: 'stretch' }]}>
          <Text style={[s.big, { fontSize: 13 }]}>{selIds.length} ticked</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', flex: 1 }}>
            {kind === 'kyc' ? (
              <>
                {webSelect(bulk.kycWhat, setB('kycWhat'), [['kyc_add', 'Add'], ['kyc_remove', 'Remove']], 110)}
                {webSelect(bulk.kyc, setB('kyc'), (data.kyc_providers || []).map((k) => [k, KYC_LABEL[k] || k]), 140)}
              </>
            ) : kind === 'pg' ? (
              <>
                <Text style={s.small}>Give</Text>
                {webSelect(bulk.account, setB('account'), [['0', 'No gateway (remove)'], ...pgAccs.map((a) => [String(a.id), accLabel(a)])], 260)}
                <Text style={s.small}>for</Text>
                {webSelect(bulk.purpose, setB('purpose'), [['topup_all', 'Top-up of every wallet'], ['topup_Single', 'Single wallet (one-wallet operators)'], ['topup_Internet', 'Internet wallet'], ['topup_IPTV', 'IPTV wallet'], ['topup_OTT', 'OTT wallet'], ['customer', 'Customer online recharge']], 240)}
              </>
            ) : kind === 'aadhaar' ? (
              webSelect(bulk.flag, setB('flag'), [['1', 'Required'], ['0', 'Not required']], 150)
            ) : (
              webSelect(bulk.flag, setB('flag'), [['1', 'Open the one-time edit'], ['0', 'Close it']], 190)
            )}
            <Btn label="Apply to ticked" icon="check" onPress={applyBulk} loading={busyKey === 'bulk'} />
            <Btn label="Clear" kind="ghost" onPress={() => setSel({})} />
          </View>
        </View>
      ) : null}

      {/* select across pages */}
      {rows.length ? (
        <View style={s.selBar}>
          {allMatching ? (
            <>
              <Feather name="check-circle" size={13} color="#1d4ed8" />
              <Text style={s.selBarText}>All {rows.length} {meta.opsOnly ? 'operators' : 'partners'}{q.trim() || (level && !meta.opsOnly) ? ' matching the filter' : ''} are ticked.</Text>
              <TouchableOpacity onPress={() => setSel({})}><Text style={s.selBarLink}>Clear</Text></TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={s.selBarText}>{selIds.length ? `${selIds.length} ticked.` : 'Tick partners on this page, or'}</Text>
              <TouchableOpacity onPress={tickAllMatching}>
                <Text style={s.selBarLink}>Tick all {rows.length} {meta.opsOnly ? 'operators' : 'partners'}{q.trim() || (level && !meta.opsOnly) ? ' matching the filter' : ''}{pages > 1 ? ` (all ${pages} pages)` : ''}</Text>
              </TouchableOpacity>
              {selIds.length ? <TouchableOpacity onPress={() => setSel({})}><Text style={[s.selBarLink, { color: '#64748b' }]}>Clear</Text></TouchableOpacity> : null}
            </>
          )}
        </View>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator scrollEnabled={!isMobile} contentContainerStyle={{ minWidth: isMobile ? 0 : kind === 'pg' ? 900 : 700, width: '100%' }}>
        <View style={{ width: '100%' }}>
          <View style={[s.tr, s.thRow]}>
            <TouchableOpacity style={s.cCheck} onPress={() => setSel((cur) => { const n = { ...cur }; view.forEach((p) => { if (allOnPage) delete n[p.partner_id]; else n[p.partner_id] = true; }); return n; })}>
              <Feather name={allOnPage ? 'check-square' : 'square'} size={16} color="#1d4ed8" />
            </TouchableOpacity>
            <View style={[s.cPartner, isMobile && { flexBasis: 0, flexGrow: 1 }]}><Text style={s.th}>{meta.opsOnly ? 'Operator' : 'Partner'}{isMobile ? ` · ${colLabel}` : ''}</Text></View>
            {!isMobile ? <View style={s.cSetting}><Text style={s.th}>{colLabel}</Text></View> : null}
          </View>
          <ScrollView style={{ maxHeight: LIST_MAX }} nestedScrollEnabled showsVerticalScrollIndicator>
          {view.map((p) => {
            const id = p.partner_id;
            return (
              <View key={id} style={[s.tr, sel[id] && { backgroundColor: '#eff6ff' }]}>
                <TouchableOpacity style={s.cCheck} onPress={() => setSel((cur) => ({ ...cur, [id]: !cur[id] }))}>
                  <Feather name={sel[id] ? 'check-square' : 'square'} size={16} color={sel[id] ? '#1d4ed8' : '#94a3b8'} />
                </TouchableOpacity>
                <View style={[s.cPartner, isMobile && { flexBasis: 0, flexGrow: 1 }]}>
                  <Text style={s.itemName} numberOfLines={1}>{p.company_name || p.partner_name}</Text>
                  <Text style={s.small} numberOfLines={1}>#{id} · {p.username}{!meta.opsOnly ? ` · ${p.role === 'operator' ? 'Operator' : 'Distributor'}` : ''}{p.status && p.status !== 'enabled' ? ` · ${p.status}` : ''}{kind === 'pg' && p.wallet_mode === 'split' ? ' · split wallets' : ''}</Text>
                  {isMobile ? <View style={{ marginTop: 8 }}>{notReady ? <Text style={s.small}>—</Text> : cell(p)}</View> : null}
                </View>
                {!isMobile ? <View style={s.cSetting}>{notReady ? <Text style={s.small}>—</Text> : cell(p)}</View> : null}
              </View>
            );
          })}
          {!view.length ? <Text style={[s.small, { padding: 16 }]}>No partners match.</Text> : null}
          </ScrollView>
        </View>
      </ScrollView>
      <View style={[s.rowBetween, { marginTop: 10 }]}>
        <Text style={s.small}>{rows.length} {meta.opsOnly ? 'operator(s)' : 'partner(s)'}{selIds.length ? ` · ${selIds.length} ticked` : ''}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {webSelect(String(perPage), (v) => setPerPage(Number(v)), [['25', '25 / page'], ['50', '50 / page'], ['100', '100 / page'], ['200', '200 / page'], ['500', '500 / page']], 110)}
          <TouchableOpacity style={[s.pg, page <= 1 && { opacity: 0.4 }]} disabled={page <= 1} onPress={() => setPage(page - 1)}><Feather name="chevron-left" size={15} color="#0f172a" /></TouchableOpacity>
          <Text style={[s.small, { fontWeight: '700', color: '#0f172a' }]}>{page} / {pages}</Text>
          <TouchableOpacity style={[s.pg, page >= pages && { opacity: 0.4 }]} disabled={page >= pages} onPress={() => setPage(page + 1)}><Feather name="chevron-right" size={15} color="#0f172a" /></TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

// ---------------------------------------------------------------------------------------------
// the page
// ---------------------------------------------------------------------------------------------
// allowed(cardId): staff see only the buttons their role has (Staff roles › Partner Bulk Operations)
export const PartnersBulkPage = ({ isMobile, isSuperAdmin, allowed = () => true, onBack }) => {
  const runTypes = Object.keys(RUNS).filter((t) => (!RUNS[t].sa || isSuperAdmin) && allowed(t));
  const firstAllowed = ['internet', 'iptv', 'ott', 'branches', 'plans', 'iptv_plans', 'ott_plans', 'set_kyc', 'set_pg', 'set_aadhaar', 'set_profile', 'keys']
    .find((id) => (RUNS[id] ? runTypes.includes(id) : isSuperAdmin && allowed(id)));
  const [active, setActive] = useState(firstAllowed);
  const [status, setStatus] = useState({});
  const [busy, setBusy] = useState(false);
  const [single, setSingle] = useState({}); // id -> { ok, message, at }
  const [singleBusy, setSingleBusy] = useState('');
  const timer = useRef(null);
  const panelRef = useRef(null);
  // a card picked: bring its activity into view (on a phone it is below all the cards)
  const pick = (id) => {
    setActive(id);
    setTimeout(() => {
      const el = panelRef.current;
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const load = useCallback(async (type) => {
    const res = await OneBssApi.partnersBulkSyncStatus(type);
    if (res.ok && res.data?.success) setStatus((x) => ({ ...x, [type]: res.data }));
  }, []);
  useEffect(() => { runTypes.forEach((t) => load(t)); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  // refresh every 4 s: the open run, and any other run that is going
  const anyRunning = runTypes.some((t) => status[t]?.running);
  const activeIsRun = !!RUNS[active];
  useEffect(() => {
    if (!anyRunning && !activeIsRun) return undefined;
    timer.current = setInterval(() => {
      runTypes.forEach((t) => { if (t === active || status[t]?.running) load(t); });
    }, 4000);
    return () => clearInterval(timer.current);
  }, [anyRunning, active, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (type, action) => {
    setBusy(true);
    // the run is on the server within a moment: show it even while the reply is still on its way
    const early = action !== 'stop' ? setTimeout(() => load(type), 2500) : null;
    const res = await OneBssApi.partnersBulkSync(type, action);
    if (early) clearTimeout(early);
    setBusy(false);
    if (res.data && res.data.items) setStatus((x) => ({ ...x, [type]: res.data }));
    load(type); // show the run right away (also when the reply said nothing useful)
    if (res.data?.already_running) { toast.info(res.data.message || 'This sync is already running.'); return; }
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not start'); return; }
    toast.success(res.data?.message || 'Done');
    setTimeout(() => load(type), 1500);
  };

  // IPTV channel-list run (after the reply): read on opening the card, then every 4 s while it runs
  const [iptvChannels, setIptvChannels] = useState(null);
  const pollChannels = useCallback(async () => {
    const res = await OneBssApi.getIptvPlanSyncStatus();
    if (res.ok && res.data?.success) setIptvChannels(res.data.channels || null);
  }, []);
  useEffect(() => { if (active === 'iptv_plans') pollChannels(); }, [active, pollChannels]);
  useEffect(() => {
    if (active !== 'iptv_plans' || iptvChannels?.state !== 'running') return undefined;
    const t = setTimeout(pollChannels, 4000);
    return () => clearTimeout(t);
  }, [active, iptvChannels, pollChannels]);

  const runSingle = async (id) => {
    setSingleBusy(id);
    const res = await SINGLES[id].call();
    setSingleBusy('');
    if (id === 'iptv_plans' && res.data?.channels) setIptvChannels(res.data.channels);
    if (id === 'iptv_plans') setTimeout(pollChannels, 1500);
    const ok = res.ok && res.data?.success !== false;
    const d = res.data || {};
    const msg = d.message || (ok ? 'Synced' : 'Sync failed');
    const extra = d.summary ? ` · ${Object.entries(d.summary).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(', ')}` : '';
    setSingle((x) => ({ ...x, [id]: { ok, message: msg + extra, at: new Date().toLocaleTimeString() } }));
    if (ok) toast.success(msg); else toast.error(msg);
  };

  const cards = [
    { group: 'Sync customers & setup', items: runTypes.map((t) => ({ id: t, ...RUNS[t] })) },
    ...(isSuperAdmin ? [
      { group: 'Partner settings', items: Object.entries(SETTINGS).filter(([id]) => allowed(id)).map(([id, m]) => ({ id, ...m })) },
      { group: 'Imports', items: allowed('keys') ? [
        { id: 'keys', title: 'Import RADIUS keys', icon: 'key', color: '#9a7344', about: 'CSV / Excel: Internet Partner ID + API Key.' },
      ] : [] },
    ] : []),
  ].filter((g) => g.items.length);
  // plan syncs are on the Packages page now (Sync from RADIUS / Sync IPTV / Sync OTT)
  cards.forEach((g) => { if (g.group === 'Sync customers & setup') g.items = g.items.filter((c) => c.id !== 'plans'); });
  const shown = cards.filter((g) => g.items.length);

  // "2026-11-22 23:07:58" -> "22 Nov, 23:07"
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtWhen = (t) => {
    const m = String(t || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    return m ? `${Number(m[3])} ${MON[Number(m[2]) - 1]}, ${m[4]}:${m[5]}` : String(t || '');
  };
  // the status line of an operation: tone = running | warn | ok | bad | idle
  const statusOf = (id) => {
    if (RUNS[id]) {
      const st = status[id];
      if (st?.running) {
        const total = st.counts?.total || 0;
        const done = finishedCount(st.counts);
        return { tone: 'running', text: `Running · ${done}/${total}`, pct: total ? Math.round((done / total) * 100) : 0 };
      }
      if (st?.interrupted) return { tone: 'warn', text: 'Interrupted' };
      if (st?.finished_at) return { tone: st.counts?.failed ? 'warn' : 'ok', text: `Last run ${fmtWhen(st.finished_at)}${st.counts?.failed ? ` · ${st.counts.failed} failed` : ''}` };
      return { tone: 'idle', text: 'Not run yet' };
    }
    if (singleBusy === id) return { tone: 'running', text: 'Syncing…' };
    if (single[id]) return { tone: single[id].ok ? 'ok' : 'bad', text: `${single[id].ok ? 'Synced' : 'Failed'} at ${single[id].at}` };
    if (SINGLES[id]) return { tone: 'idle', text: 'Sync on demand' };
    return { tone: 'idle', text: id === 'keys' ? 'CSV / Excel import' : 'Settings for all partners' };
  };
  const TONE = { running: '#2563eb', warn: '#b45309', ok: '#15803d', bad: '#b91c1c', idle: '#64748b' };

  const visibleIds = shown.flatMap((g) => g.items.map((c) => c.id));
  const meta = visibleIds.includes(active) ? (RUNS[active] || SINGLES[active] || shown.flatMap((g) => g.items).find((c) => c.id === active)) : null;
  const runningCount = runTypes.filter((t) => status[t]?.running).length + (singleBusy ? 1 : 0);
  // phones: the list first; an operation opens on its own screen
  const [mobileOpen, setMobileOpen] = useState(false);
  const open = (id) => {
    if (isMobile) {
      setActive(id);
      setMobileOpen(true);
      if (typeof window !== 'undefined' && window.scrollTo) setTimeout(() => window.scrollTo(0, 0), 0);
    } else setActive(id);
  };
  const showList = !isMobile || !mobileOpen;
  const showDetail = !!meta && (!isMobile || mobileOpen);

  const Status = ({ id, inline }) => {
    const st = statusOf(id);
    const c = TONE[st.tone];
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: inline ? 0 : 2 }}>
        {st.tone === 'running' ? <ActivityIndicator size="small" color={c} style={{ transform: [{ scale: 0.6 }], width: 12, height: 12 }} />
          : <View style={[s.dot, { backgroundColor: st.tone === 'idle' ? '#cbd5e1' : c }]} />}
        <Text style={[s.statusText, { color: c }, st.tone !== 'idle' && { fontWeight: '600' }]} numberOfLines={1}>{st.text}</Text>
      </View>
    );
  };

  const nav = (
    <View style={[s.nav, !isMobile && s.navDesk]}>
      <ScrollView style={!isMobile ? { maxHeight: NAV_MAX } : null} contentContainerStyle={{ paddingVertical: 10, paddingHorizontal: 8 }} showsVerticalScrollIndicator nestedScrollEnabled>
      {shown.map((g, gi) => (
        <View key={g.group} style={gi ? s.navGroupGap : null}>
          <Text style={s.group}>{g.group}</Text>
          {g.items.map((c) => {
            const on = !isMobile && active === c.id;
            const st = statusOf(c.id);
            return (
              <TouchableOpacity key={c.id} onPress={() => open(c.id)} style={[s.navItem, on && s.navItemOn]} accessibilityRole="button">
                {on ? <View style={[s.navAccent, { backgroundColor: c.color }]} /> : null}
                <View style={[s.navIcon, { backgroundColor: `${c.color}14` }]}><Feather name={c.icon} size={15} color={c.color} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[s.navTitle, on && { color: '#0f172a' }]} numberOfLines={1}>{c.title}</Text>
                  <Status id={c.id} />
                  {st.tone === 'running' && st.pct != null ? (
                    <View style={s.navBar}><View style={[s.navBarFill, { width: `${st.pct}%`, backgroundColor: c.color }]} /></View>
                  ) : null}
                </View>
                <Feather name="chevron-right" size={15} color={on ? c.color : '#cbd5e1'} />
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
      </ScrollView>
    </View>
  );

  // Start / Stop / Sync beside the panel title
  const runSt = RUNS[active] ? status[active] : null;
  const leftover = runSt?.counts ? runSt.counts.pending + runSt.counts.running : 0;
  const headerActions = RUNS[active] ? (
    <View style={s.headActions}>
      {runSt?.running ? (
        <Btn label="Stop" icon="square" kind="danger" onPress={() => act(active, 'stop')} loading={busy} />
      ) : (
        <>
          {leftover > 0 ? <Btn label={isMobile ? `Continue (${leftover})` : `Continue (${leftover} left)`} icon="play" kind="ghost" onPress={() => act(active, 'resume')} loading={busy} /> : null}
          <Btn label={runSt?.items?.length ? (isMobile ? 'Run again' : 'Run again from the start') : 'Start'} icon="refresh-cw" onPress={() => act(active, 'start')} loading={busy} />
        </>
      )}
    </View>
  ) : SINGLES[active] ? (
    <View style={s.headActions}>
      <Btn label={single[active] ? 'Sync again' : 'Sync now'} icon="refresh-cw" onPress={() => runSingle(active)} loading={singleBusy === active} />
    </View>
  ) : null;

  const detail = meta ? (
    <View ref={panelRef} style={[s.panel, !isMobile && { flex: 1, minWidth: 0 }, isMobile && { padding: 14 }]}>
      <View style={s.panelHead}>
        <View style={[s.panelIcon, { backgroundColor: `${meta.color}14` }]}><Feather name={meta.icon} size={18} color={meta.color} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.panelTitle} numberOfLines={isMobile ? 2 : 1}>{meta.title}</Text>
          <Status id={active} />
        </View>
        {headerActions}
      </View>
      <View style={s.panelBody}>
        {RUNS[active] ? (
          <RunActivity key={active} type={active} st={status[active]} busy={busy} onAct={(a) => act(active, a)} scopeLabel={isSuperAdmin ? '' : 'operators under you'} compact={isMobile} />
        ) : SINGLES[active] ? (
          <SingleActivity id={active} last={single[active]} busy={singleBusy === active} onRun={() => runSingle(active)} channels={iptvChannels} compact={isMobile} />
        ) : active === 'keys' ? (
          <RadiusKeyImportModal visible inline compact onClose={() => {}} />
        ) : SETTINGS[active] ? (
          <PartnerSettings key={active} isMobile={isMobile} mode={active} />
        ) : null}
      </View>
    </View>
  ) : null;

  return (
    <View style={{ gap: 16 }}>
      <View style={s.head}>
        {isMobile && mobileOpen ? (
          <TouchableOpacity onPress={() => setMobileOpen(false)} style={s.back} accessibilityLabel="All operations">
            <Feather name="arrow-left" size={16} color="#0f172a" />
          </TouchableOpacity>
        ) : onBack ? (
          <TouchableOpacity onPress={onBack} style={s.back} accessibilityLabel="Back to partners">
            <Feather name="arrow-left" size={16} color="#0f172a" />
            {!isMobile ? <Text style={s.backText}>Partners</Text> : null}
          </TouchableOpacity>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={1}>Bulk operations</Text>
          {!isMobile ? <Text style={s.subtitle} numberOfLines={1}>Syncs, imports and settings for {isSuperAdmin ? 'all partners' : 'all partners under you'}</Text> : null}
        </View>
        {runningCount ? (
          <View style={s.runPill}>
            <ActivityIndicator size="small" color="#2563eb" style={{ transform: [{ scale: 0.6 }], width: 12, height: 12 }} />
            <Text style={s.runPillText}>{runningCount} running</Text>
          </View>
        ) : null}
      </View>

      {!shown.length ? <Note tone="info" text="Your staff role has no Bulk Operations buttons. Ask your admin (Staff & Roles › Partner Bulk Operations)." /> : (
        <View style={[!isMobile && { flexDirection: 'row', alignItems: 'flex-start', gap: 16 }]}>
          {showList ? nav : null}
          {showDetail ? detail : null}
        </View>
      )}
    </View>
  );
};

const s = StyleSheet.create({
  selBar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#dbeafe', marginBottom: 8 },
  selBarText: { fontSize: 12.5, color: '#1e3a8a' },
  selBarLink: { fontSize: 12.5, fontWeight: '700', color: '#1d4ed8', textDecorationLine: 'underline' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  backText: { fontSize: 12.5, fontWeight: '700', color: '#0f172a' },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  subtitle: { fontSize: 12, color: '#64748b', marginTop: 1 },
  runPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe' },
  runPillText: { fontSize: 11.5, fontWeight: '700', color: '#1d4ed8' },
  nav: { backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden' },
  navDesk: { width: 300, flexShrink: 0, ...(Platform.OS === 'web' ? { position: 'sticky', top: 0 } : null) },
  navGroupGap: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  group: { fontSize: 10.5, fontWeight: '800', color: '#94a3b8', letterSpacing: 0.6, textTransform: 'uppercase', paddingHorizontal: 8, marginBottom: 4, marginTop: 2 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 9, borderRadius: 8, position: 'relative' },
  navItemOn: { backgroundColor: '#f1f5f9' },
  navAccent: { position: 'absolute', left: 0, top: 8, bottom: 8, width: 3, borderRadius: 2 },
  navIcon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  navTitle: { fontSize: 13, fontWeight: '700', color: '#1e293b' },
  navBar: { height: 3, borderRadius: 2, backgroundColor: '#e2e8f0', marginTop: 5, overflow: 'hidden' },
  navBarFill: { height: 3, borderRadius: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11.5, color: '#64748b' },
  panel: { backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 18 },
  headActions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0, marginLeft: 'auto' },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, paddingBottom: 14, marginBottom: 14, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  panelIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  panelTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  panelBody: {},
  about: { fontSize: 12.5, color: '#475569', lineHeight: 18 },
  actRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  resultBox: { marginTop: 12, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, padding: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  big: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  small: { fontSize: 11.5, color: '#64748b' },
  bar: { height: 8, borderRadius: 4, backgroundColor: '#e2e8f0', overflow: 'hidden', marginTop: 8 },
  barFill: { height: 8, borderRadius: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3 },
  chipText: { fontSize: 11, fontWeight: '700' },
  list: { marginTop: 10, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  itemName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  stateText: { fontSize: 11, fontWeight: '700' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, marginBottom: 10 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 10, backgroundColor: '#ffffff' },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 13, color: '#0f172a' },
  seg: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  segOn: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  segText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  bulkBar: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 10, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', marginBottom: 10 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  thRow: { backgroundColor: '#f8fafc', borderBottomColor: '#e2e8f0', borderBottomWidth: 2 },
  th: { fontSize: 10.5, fontWeight: '800', color: '#64748b', textTransform: 'uppercase' },
  cCheck: { width: 36, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  cPartner: { flexBasis: 230, flexGrow: 1.4, flexShrink: 0, minWidth: 0, paddingRight: 12 },
  cKyc: { flexBasis: 300, flexGrow: 1.4, flexShrink: 0, minWidth: 0, paddingRight: 12 },
  cPg: { flexBasis: 280, flexGrow: 1.2, flexShrink: 0, minWidth: 0, paddingRight: 12 },
  cSw: { flexBasis: 150, flexGrow: 0.6, flexShrink: 0, minWidth: 0, paddingRight: 12 },
  cSetting: { flexBasis: 420, flexGrow: 3, flexShrink: 0, minWidth: 0, paddingRight: 12 },
  tag: { fontSize: 10.5, fontWeight: '700', borderWidth: 1, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, marginTop: 5 },
  noIptv: { fontSize: 10.5, fontWeight: '800', color: '#b45309', backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  failList: { marginTop: 6, padding: 8, borderRadius: 8, backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fee2e2', gap: 3 },
  failRow: { fontSize: 11.5 },
  walletTag: { width: 80, textAlign: 'center', fontSize: 10.5, fontWeight: '800', borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3, letterSpacing: 0.3 },
  chipCell: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  optOn: { borderColor: '#c4b5fd', backgroundColor: '#f5f3ff' },
  optOnBlue: { borderColor: '#7dd3fc', backgroundColor: '#f0f9ff' },
  optSome: { borderColor: '#fcd34d', backgroundColor: '#fffbeb' },
  optText: { fontSize: 11.5, fontWeight: '700', color: '#64748b' },
  pg: { width: 30, height: 30, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
});
