import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../components/toast/toast';
import { COLORS } from '../constants/theme';
import { OneBssApi } from '../services/oneBssApi';
import { parseApiDate, formatApiDate } from '../components/CustomerAccountsOverview';
import { confirmDialog } from '../components/confirm/confirmDialog';

/**
 * Internet Auto-Renewals: internet packages paid now and booked for the account's current expiry
 * (a Renewal with another package). RADIUS renews them at the expiry second (schedule-renewal);
 * a cron job checks every minute right after and renews it itself when RADIUS did not
 * (internet_renewals.php, cron/internet_scheduled_renewals.php).
 */
const INT = '#ea580c';

const STATE = {
  upcoming: { label: 'BOOKED', fg: '#1d4ed8', bg: '#dbeafe', icon: 'calendar' },
  due: { label: 'DUE NOW', fg: '#b45309', bg: '#fef3c7', icon: 'clock' },
  retrying: { label: 'RETRYING', fg: '#b45309', bg: '#fef3c7', icon: 'rotate-cw' },
  done: { label: 'RENEWED', fg: '#047857', bg: '#dcfce7', icon: 'check-circle' },
  failed: { label: 'FAILED', fg: '#b91c1c', bg: '#fee2e2', icon: 'x-circle' },
  cancelled: { label: 'CANCELLED', fg: '#64748b', bg: '#f1f5f9', icon: 'slash' },
};
const FILTERS = [
  { id: '', label: 'All' },
  { id: 'upcoming', label: 'Booked' },
  { id: 'due', label: 'Due / retrying' },
  { id: 'failed', label: 'Failed' },
  { id: 'done', label: 'Renewed' },
  { id: 'cancelled', label: 'Cancelled' },
];
const fmt = (d) => (parseApiDate(d) ? formatApiDate(d) : '—');
const money = (v) => (v === null || v === undefined ? '—' : `₹${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

const Pill = ({ conf }) => (
  <View style={[s.pill, { backgroundColor: conf.bg }]}>
    <Feather name={conf.icon} size={11} color={conf.fg} />
    <Text style={[s.pillText, { color: conf.fg }]}>{conf.label}</Text>
  </View>
);

export const InternetRenewalsScreen = ({ refreshSignal, user }) => {
  // a scheduled renewal can't be cancelled - only the Super Admin can (to put a mistake right);
  // a failed one can still be cancelled & refunded
  const isSuper = String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') === 'superadmin';
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await OneBssApi.getInternetRenewals({ status: filter, q: query, page, limit: 50 });
    setLoading(false);
    if (!res.ok || res.data?.success === false) {
      setError(res.data?.message || `Could not load (HTTP ${res.status}).`);
      return;
    }
    setError('');
    setData(res.data);
  }, [filter, query, page]);

  useEffect(() => { load(); }, [load, refreshSignal]);
  useEffect(() => {
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  const retry = async (r) => {
    setBusy(r.id);
    const res = await OneBssApi.internetRenewalAction('retry', r.id);
    setBusy(null);
    const d = res.data || {};
    if (res.ok && d.success !== false) toast.success(d.message || 'Checked with RADIUS.');
    else toast.error(d.message || `Could not retry (HTTP ${res.status}).`);
    load();
  };

  const cancel = async (r) => {
    let radiusRemoved = false;
    if (r.radius_scheduled) {
      const ok = await confirmDialog({
        title: 'Removed from RADIUS?',
        description: 'RADIUS holds this scheduled renewal and renews it at the expiry by itself. Remove the schedule in RADIUS first — otherwise the customer is renewed and the money is refunded too.',
        confirmLabel: 'Yes, removed in RADIUS',
      });
      if (!ok) return;
      radiusRemoved = true;
    }
    const ok = await confirmDialog({
      title: 'Cancel this booked renewal?',
      description: 'The booking is cancelled and its amount goes back to the wallet.',
      lines: [['Account', r.username || `Internet #${r.internet_id}`], ['Package', r.package || '—'], ['Refund', money(r.amount)]],
      confirmLabel: 'Cancel & refund',
    });
    if (!ok) return;
    setBusy(r.id);
    const res = await OneBssApi.internetRenewalAction('cancel', r.id, { radius_removed: radiusRemoved });
    setBusy(null);
    const d = res.data || {};
    if (res.ok && d.success !== false) {
      toast.success(d.message || 'Cancelled and refunded.');
      try { window.dispatchEvent(new Event('onebss:wallet-changed')); } catch (e) {}
    } else toast.error(d.message || `Could not cancel (HTTP ${res.status}).`);
    load();
  };

  const sum = data?.summary || {};
  const tiles = [
    { label: 'Booked', value: sum.waiting, color: '#1d4ed8', icon: 'calendar', f: 'upcoming' },
    { label: 'Due in 24 h', value: sum.due_24h, color: INT, icon: 'clock', f: 'upcoming' },
    { label: 'At RADIUS', value: sum.radius_scheduled, color: '#0f766e', icon: 'server' },
    { label: 'Renewed today', value: sum.done_today, color: '#047857', icon: 'check-circle', f: 'done' },
    { label: 'Failed', value: sum.failed, color: '#b91c1c', icon: 'x-circle', f: 'failed' },
  ];
  const rows = data?.data || [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  const actions = (r) => (
    <View style={s.actions}>
      {['due', 'retrying', 'failed'].includes(r.state) ? (
        <TouchableOpacity style={[s.btn, { borderColor: '#c7d2fe' }]} onPress={() => retry(r)} disabled={busy === r.id}>
          {busy === r.id ? <ActivityIndicator size="small" color="#4338ca" /> : <Feather name="rotate-cw" size={12} color="#4338ca" />}
          <Text style={[s.btnText, { color: '#4338ca' }]}>Retry now</Text>
        </TouchableOpacity>
      ) : null}
      {(isSuper ? ['upcoming', 'due', 'retrying', 'failed'] : ['failed']).includes(r.state) ? (
        <TouchableOpacity style={[s.btn, { borderColor: '#fecaca' }]} onPress={() => cancel(r)} disabled={busy === r.id}>
          <Feather name="slash" size={12} color="#b91c1c" />
          <Text style={[s.btnText, { color: '#b91c1c' }]}>Cancel</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  const row = (r) => {
    const conf = STATE[r.state] || STATE.upcoming;
    const info = (
      <>
        <Text style={[s.td, { fontWeight: '700' }]} numberOfLines={1}>{r.username || `Internet #${r.internet_id}`}</Text>
        <Text style={s.sub} numberOfLines={1}>{[r.customer, r.mobile].filter(Boolean).join(' · ') || '—'}</Text>
      </>
    );
    if (isMobile) {
      return (
        <View key={r.id} style={s.mCard}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>{info}</View>
            <Pill conf={conf} />
          </View>
          <Text style={s.td} numberOfLines={2}>{r.package || '—'} · {money(r.amount)}</Text>
          <Text style={s.sub}>Starts {fmt(r.starts_at)}{r.new_expiry ? ` · till ${fmt(r.new_expiry)}` : ''}{r.radius_scheduled ? ' · at RADIUS' : ''}</Text>
          <Text style={s.sub} numberOfLines={1}>{r.operator || `#${r.partner_id}`}</Text>
          {r.message ? <Text style={[s.msg, r.state === 'failed' && { color: '#b91c1c' }]} numberOfLines={3}>{r.message}</Text> : null}
          {actions(r)}
        </View>
      );
    }
    return (
      <View key={r.id} style={s.tr}>
        <View style={{ width: 200, paddingRight: 8 }}>{info}</View>
        <Text style={[s.td, { width: 150, paddingRight: 8 }]} numberOfLines={2}>{r.operator || `#${r.partner_id}`}</Text>
        <View style={{ width: 200, paddingRight: 8 }}>
          <Text style={s.td} numberOfLines={2}>{r.package || '—'}</Text>
          <Text style={s.sub}>{money(r.amount)}{r.validity_days ? ` · ${r.validity_days} days` : ''}</Text>
        </View>
        <View style={{ width: 160 }}>
          <Text style={s.td}>{fmt(r.starts_at)}</Text>
          {r.new_expiry ? <Text style={[s.sub, { color: '#047857' }]}>till {fmt(r.new_expiry)}</Text> : r.radius_scheduled ? <Text style={[s.sub, { color: '#0f766e' }]}>scheduled at RADIUS</Text> : <Text style={s.sub}>BSS renews it</Text>}
        </View>
        <View style={{ width: 120 }}><Pill conf={conf} /></View>
        <Text style={[s.msg, { flex: 1, minWidth: 180 }, r.state === 'failed' && { color: '#b91c1c' }]} numberOfLines={3}>
          {r.message || '—'}{r.tries ? `  (${r.tries} ${r.tries === 1 ? 'try' : 'tries'})` : ''}
        </Text>
        <View style={{ width: 190, alignItems: 'flex-end' }}>{actions(r)}</View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
      <ScrollView contentContainerStyle={{ padding: isMobile ? 12 : 24, gap: 14 }}>
        <View style={s.note}>
          <Feather name="info" size={14} color="#9a3412" />
          <Text style={s.noteText}>
            A Renewal with another package while the account is active is booked here. RADIUS renews it the moment the current package expires; BSS checks a minute later and renews it itself if RADIUS did not.
          </Text>
        </View>
        {error ? <Text style={s.error}>{error}</Text> : null}

        <View style={s.tiles}>
          {tiles.map((t) => (
            <TouchableOpacity key={t.label} style={[s.tile, isMobile && { minWidth: '46%' }]} disabled={!t.f} onPress={() => { setFilter(t.f); setPage(1); }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Feather name={t.icon} size={13} color={t.color} />
                <Text style={[s.tileLabel, { color: t.color }]}>{t.label}</Text>
              </View>
              <Text style={[s.tileValue, { color: t.color }]}>{t.value ?? (loading ? '…' : 0)}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={[s.toolbar, isMobile && { flexDirection: 'column', alignItems: 'stretch' }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {FILTERS.map((f) => (
              <TouchableOpacity key={f.id || 'all'} style={[s.chip, filter === f.id && s.chipOn]} onPress={() => { setFilter(f.id); setPage(1); }}>
                <Text style={[s.chipText, filter === f.id && { color: '#ffffff' }]}>{f.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <View style={[s.search, isMobile && { flex: 1, maxWidth: '100%', minWidth: 0 }]}>
              <Feather name="search" size={14} color="#94a3b8" />
              <TextInput
                style={s.searchInput}
                value={search}
                onChangeText={setSearch}
                onSubmitEditing={() => { setQuery(search.trim()); setPage(1); }}
                placeholder="Username, customer, mobile, operator…"
                placeholderTextColor="#94a3b8"
              />
              {search ? <TouchableOpacity onPress={() => { setSearch(''); setQuery(''); setPage(1); }}><Feather name="x" size={14} color="#94a3b8" /></TouchableOpacity> : null}
            </View>
            <TouchableOpacity onPress={load} style={s.iconBtn} accessibilityLabel="Refresh">
              {loading ? <ActivityIndicator size="small" color={INT} /> : <Feather name="refresh-cw" size={14} color={INT} />}
            </TouchableOpacity>
          </View>
        </View>

        {loading && !data ? (
          <ActivityIndicator size="large" color={INT} style={{ marginVertical: 30 }} />
        ) : isMobile ? (
          <View style={{ gap: 10 }}>
            {rows.map(row)}
            {!rows.length ? <Text style={[s.sub, { padding: 24, textAlign: 'center' }]}>Nothing booked here.</Text> : null}
          </View>
        ) : (
          <View style={s.card}>
            <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: '100%', flexGrow: 1 }}>
              <View style={{ minWidth: 1220, flexGrow: 1 }}>
                <View style={[s.tr, s.thRow]}>
                  <Text style={[s.th, { width: 200 }]}>Account</Text>
                  <Text style={[s.th, { width: 150 }]}>Operator</Text>
                  <Text style={[s.th, { width: 200 }]}>Booked package</Text>
                  <Text style={[s.th, { width: 160 }]}>Starts</Text>
                  <Text style={[s.th, { width: 120 }]}>Status</Text>
                  <Text style={[s.th, { flex: 1, minWidth: 180 }]}>Last message</Text>
                  <View style={{ width: 190 }} />
                </View>
                {rows.map(row)}
                {!rows.length ? <Text style={[s.sub, { padding: 24, textAlign: 'center' }]}>Nothing booked here.</Text> : null}
              </View>
            </ScrollView>
          </View>
        )}

        {data && data.total > data.limit ? (
          <View style={s.pager}>
            <TouchableOpacity disabled={page <= 1} onPress={() => setPage((p) => p - 1)} style={[s.pageBtn, page <= 1 && { opacity: 0.4 }]}><Feather name="chevron-left" size={14} color="#334155" /></TouchableOpacity>
            <Text style={s.sub}>Page {page} of {pages} · {data.total} bookings</Text>
            <TouchableOpacity disabled={page >= pages} onPress={() => setPage((p) => p + 1)} style={[s.pageBtn, page >= pages && { opacity: 0.4 }]}><Feather name="chevron-right" size={14} color="#334155" /></TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
};

const s = StyleSheet.create({
  note: { flexDirection: 'row', gap: 8, padding: 12, borderRadius: 10, backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa' },
  noteText: { flex: 1, fontSize: 12.5, color: '#9a3412', lineHeight: 18 },
  error: { fontSize: 13, color: '#b91c1c' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, minWidth: 150, padding: 14, borderRadius: 12, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', gap: 6 },
  tileLabel: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  tileValue: { fontSize: 24, fontWeight: '800' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  chipOn: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, minWidth: 240, maxWidth: 340, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  searchInput: { flex: 1, minWidth: 0, fontSize: 13, color: COLORS.textMain, outlineStyle: 'none' },
  iconBtn: { width: 38, height: 38, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  thRow: { backgroundColor: '#f8fafc', paddingVertical: 9 },
  th: { fontSize: 11, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { fontSize: 13, color: COLORS.textMain },
  sub: { fontSize: 11.5, color: '#64748b', marginTop: 1 },
  msg: { fontSize: 12, color: '#475569' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 10.5, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, height: 30, borderRadius: 8, borderWidth: 1, backgroundColor: '#ffffff' },
  btnText: { fontSize: 12, fontWeight: '700' },
  mCard: { backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 12, gap: 6 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10 },
  pageBtn: { width: 30, height: 30, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
});
