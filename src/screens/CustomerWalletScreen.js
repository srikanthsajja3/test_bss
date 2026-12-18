import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Modal, StyleSheet, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../components/toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { can } from '../services/staffAccess';
import { formatApiDate } from '../components/CustomerAccountsOverview';

// Customer Wallet — SUPER ADMIN ONLY. What every recharge left after the margins, per customer:
// Internet / IPTV / OTT (money not yet sent to the provider) and Unused (IPTV days that passed
// before the STB was added). Only the super admin (and its staff with the permission) sees it.

const BUCKETS = [
  { key: 'internet', label: 'Internet', color: '#2563eb' },
  { key: 'iptv', label: 'IPTV (held)', color: '#7c3aed' },
  { key: 'ott', label: 'OTT', color: '#0891b2' },
  { key: 'unused', label: 'Unused', color: '#b45309' },
];
const rs = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const KIND = { credit: 'Credit', sent: 'Sent to provider', refunded: 'Refunded to operator', unused: 'Unused days', adjust: 'Adjusted' };

/** One customer's wallet: balances, IPTV holds, history, adjust. Used on the page and on the customer page. */
export const CustomerWalletPanel = ({ custId, user, compact = false }) => {
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(true);
  const [adj, setAdj] = useState({ bucket: 'unused', amount: '', reason: '' });
  const [saving, setSaving] = useState(false);
  // the Adjust card is hidden for now (to be discussed with the client); set to true to bring it back
  const ADJUST_ON = false;
  const canAdjust = ADJUST_ON && can(user, 'customer_wallet.adjust');

  const load = async () => {
    setLoading(true);
    const res = await OneBssApi.getCustomerWallet({ custId });
    setLoading(false);
    if (res.ok) setD(res.data);
    else toast.error(res.data?.message || 'Could not load the customer wallet');
  };
  useEffect(() => { if (custId) load(); }, [custId]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const amount = Number(adj.amount);
    if (!amount) { toast.warning('Enter an amount (minus to take money out)'); return; }
    if (adj.reason.trim().length < 3) { toast.warning('Enter a reason'); return; }
    setSaving(true);
    const res = await OneBssApi.adjustCustomerWallet({ custId, bucket: adj.bucket, amount, reason: adj.reason.trim() });
    setSaving(false);
    if (res.ok) { toast.success('Adjusted'); setD((x) => ({ ...x, ...res.data })); setAdj({ bucket: adj.bucket, amount: '', reason: '' }); }
    else toast.error(res.data?.message || 'Could not adjust');
  };

  if (loading && !d) return <ActivityIndicator style={{ margin: 20 }} color="#7c3aed" />;
  if (!d) return null;
  return (
    <View style={{ gap: 12 }}>
      <View style={st.cards}>
        {BUCKETS.map((b) => (
          <View key={b.key} style={[st.card, { borderTopColor: b.color }]}>
            <Text style={st.cardLabel}>{b.label.toUpperCase()}</Text>
            <Text style={[st.cardValue, { color: b.color }]}>{rs(d.balances?.[b.key])}</Text>
          </View>
        ))}
        <View style={[st.card, { borderTopColor: '#0f172a' }]}>
          <Text style={st.cardLabel}>TOTAL</Text>
          <Text style={st.cardValue}>{rs(d.total)}</Text>
        </View>
      </View>

      {d.holds?.length ? (
        <View style={st.box}>
          <Text style={st.boxTitle}>IPTV periods (no STB when paid)</Text>
          <ScrollView horizontal contentContainerStyle={{ minWidth: '100%' }}>
          <View style={{ minWidth: 760, flex: 1 }}>
          {d.holds.map((h) => (
            <View key={h.id} style={st.row}>
              <Text style={[st.cell, { flex: 1.2, fontWeight: '700' }]}>{h.stb_box || `IPTV #${h.iptv_id}`}</Text>
              <Text style={[st.cell, { flex: 2 }]}>{formatApiDate(h.period_start)} → {formatApiDate(h.period_end)} · {h.days} days</Text>
              <Text style={[st.cell, { flex: 1 }]}>{rs(h.amount)}</Text>
              <Text style={[st.cell, { flex: 2.2 }]}>
                {h.status === 'held' ? 'Held — waiting for Refresh / Retrack'
                  : h.status === 'sent' ? `Sent ${h.sent_days} days (${rs(h.sent_amount)}) · unused ${rs(h.unused_amount)}`
                    : h.status === 'lapsed' ? `Ended before the STB — unused ${rs(h.unused_amount)}` : 'Cancelled (refunded)'}
              </Text>
            </View>
          ))}
          </View>
          </ScrollView>
        </View>
      ) : null}

      {canAdjust ? (
        <View style={st.box}>
          <Text style={st.boxTitle}>Adjust</Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {BUCKETS.map((b) => (
              <TouchableOpacity key={b.key} onPress={() => setAdj((a) => ({ ...a, bucket: b.key }))}
                style={[st.chip, adj.bucket === b.key && { backgroundColor: b.color, borderColor: b.color }]}>
                <Text style={[st.chipText, adj.bucket === b.key && { color: '#fff' }]}>{b.label}</Text>
              </TouchableOpacity>
            ))}
            <TextInput value={adj.amount} onChangeText={(v) => setAdj((a) => ({ ...a, amount: v.replace(/[^0-9.-]/g, '') }))}
              placeholder="Amount (−120 takes out)" style={[st.input, { width: 170 }]} keyboardType="numbers-and-punctuation" />
            <TextInput value={adj.reason} onChangeText={(v) => setAdj((a) => ({ ...a, reason: v }))} placeholder="Reason" style={[st.input, { flex: 1, minWidth: 180 }]} />
            <TouchableOpacity onPress={save} disabled={saving} style={st.btn}>
              {saving ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={14} color="#fff" />}
              <Text style={st.btnText}>Save</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <View style={st.box}>
        <Text style={st.boxTitle}>History</Text>
        <ScrollView horizontal contentContainerStyle={{ minWidth: '100%' }}>
        <View style={{ minWidth: 920, flex: 1 }}>
        <View style={[st.row, { backgroundColor: '#f8fafc' }]}>
          {[['DATE', 1.3], ['BUCKET', 1], ['ACCOUNT', 1.3], ['WHAT', 1.2], ['AMOUNT', 0.9], ['BALANCE', 0.9], ['NOTE', 3]].map(([h, f]) => <Text key={h} style={[st.th, { flex: f }]}>{h}</Text>)}
        </View>
        {(d.ledger || []).length ? (d.ledger || []).slice(0, compact ? 15 : 200).map((l) => (
          <View key={l.id} style={st.row}>
            <Text style={[st.cell, { flex: 1.3 }]}>{formatApiDate(l.created_at)}</Text>
            <Text style={[st.cell, { flex: 1 }]}>{(BUCKETS.find((b) => b.key === l.bucket) || {}).label || l.bucket}</Text>
            <Text style={[st.cell, { flex: 1.3, fontWeight: '700' }]} numberOfLines={1}>
              {l.account_label || (l.account_id ? `${l.account_type === 'internet' ? 'Internet' : l.account_type === 'iptv' ? 'IPTV' : 'OTT'} #${l.account_id}` : '—')}
            </Text>
            <Text style={[st.cell, { flex: 1.2 }]}>{KIND[l.kind] || l.kind}</Text>
            <Text style={[st.cell, { flex: 0.9, fontWeight: '800', color: Number(l.amount) < 0 ? '#b91c1c' : '#15803d' }]}>{Number(l.amount) < 0 ? '−' : '+'}{rs(Math.abs(l.amount))}</Text>
            <Text style={[st.cell, { flex: 0.9 }]}>{rs(l.balance_after)}</Text>
            <Text style={[st.cell, { flex: 3, color: '#64748b' }]} numberOfLines={2}>{l.note}{l.log_id ? ` · #${l.log_id}` : ''}</Text>
          </View>
        )) : <Text style={st.muted}>Nothing yet.</Text>}
        </View>
        </ScrollView>
      </View>
    </View>
  );
};

/** IPTV grace days of a super distributor (default 5, at least 3). partnerId: the super admin sets one. */
export const IptvGraceDaysCard = ({ partnerId = null, title = 'IPTV grace days' }) => {
  const [d, setD] = useState(null);
  const [val, setVal] = useState('');
  const [saving, setSaving] = useState(false);
  const load = async () => {
    const res = await OneBssApi.getIptvGraceDays(partnerId);
    if (res.ok) { setD(res.data); setVal(String(res.data.grace_days)); } else setD({ error: res.data?.message });
  };
  useEffect(() => { load(); }, [partnerId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null;
  if (d.error) return <Text style={st.muted}>{d.error}</Text>;
  const save = async () => {
    const n = parseInt(val, 10);
    if (!(n >= (d.min || 3))) { toast.warning(`At least ${d.min || 3} days`); return; }
    setSaving(true);
    const res = await OneBssApi.saveIptvGraceDays(n, partnerId);
    setSaving(false);
    if (res.ok) { toast.success(res.data?.message || 'Saved'); load(); } else toast.error(res.data?.message || 'Could not save');
  };
  return (
    <View style={st.box}>
      <Text style={st.boxTitle}>{title}</Text>
      <Text style={st.muted}>
        IPTV paid before the STB was added is sent when the operator presses Refresh / Retrack. When fewer days than this are left of the paid
        period, it is not sent alone: the next month must be renewed first, then both go together (e.g. 4 + 30 = 34 days). Default {d.default}, at least {d.min}.
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 8 }}>
        <TextInput value={val} onChangeText={(v) => setVal(v.replace(/[^0-9]/g, ''))} style={[st.input, { width: 90 }]} keyboardType="number-pad" />
        <Text style={st.cell}>days{d.is_default ? ' (default)' : ''}</Text>
        <TouchableOpacity onPress={save} disabled={saving} style={st.btn}>
          {saving ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={14} color="#fff" />}
          <Text style={st.btnText}>Save</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

/** The page (super admin): totals, money held for IPTV, customers with a balance. */
export const CustomerWalletScreen = ({ user, refreshSignal }) => {
  const { width } = useWindowDimensions();
  const [d, setD] = useState(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null); // one customer's wallet, shown as its own page

  const load = async (p = page, q = search) => {
    const res = await OneBssApi.getCustomerWallet({ page: p, search: q });
    if (res.ok) setD(res.data); else toast.error(res.data?.message || 'Could not load the customer wallets');
  };
  useEffect(() => { load(1, search); setPage(1); }, [refreshSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = (c) => `${c.cust_first_name || ''} ${c.cust_last_name || ''}`.trim() || `Customer #${c.cust_id}`;
  if (open) {
    return (
      <ScrollView contentContainerStyle={{ padding: width < 760 ? 12 : 24, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <TouchableOpacity onPress={() => { setOpen(null); load(); }} style={[st.chip, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
            <Feather name="arrow-left" size={14} color="#334155" />
            <Text style={st.chipText}>All customers</Text>
          </TouchableOpacity>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: '#0f172a' }}>{name(open)}</Text>
            <Text style={st.muted}>{open.cust_mobileno || ''} · A/C {open.cust_id}</Text>
          </View>
        </View>
        <CustomerWalletPanel custId={open.cust_id} user={user} />
      </ScrollView>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ padding: width < 760 ? 12 : 24, gap: 14 }}>
      <View style={st.note}>
        <Feather name="lock" size={14} color="#7c3aed" />
        <Text style={[st.cell, { flex: 1, color: '#5b21b6' }]}>Only the super admin sees this. What each recharge left after the margins, until it is sent to the provider.</Text>
      </View>
      {d ? (
        <View style={st.cards}>
          {BUCKETS.map((b) => (
            <View key={b.key} style={[st.card, { borderTopColor: b.color }]}>
              <Text style={st.cardLabel}>{b.label.toUpperCase()}</Text>
              <Text style={[st.cardValue, { color: b.color }]}>{rs(d.totals?.[b.key])}</Text>
            </View>
          ))}
          <View style={[st.card, { borderTopColor: '#7c3aed' }]}>
            <Text style={st.cardLabel}>IPTV WAITING FOR STB</Text>
            <Text style={st.cardValue}>{d.iptv_held?.count || 0} · {rs(d.iptv_held?.amount)}</Text>
          </View>
        </View>
      ) : <ActivityIndicator color="#7c3aed" />}

      <View style={st.box}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 }}>
          <TextInput value={search} onChangeText={setSearch} onSubmitEditing={() => { setPage(1); load(1, search); }} placeholder="Search name, mobile or customer id" style={[st.input, { flex: 1 }]} />
          <TouchableOpacity style={st.btn} onPress={() => { setPage(1); load(1, search); }}><Feather name="search" size={14} color="#fff" /><Text style={st.btnText}>Search</Text></TouchableOpacity>
        </View>
        <ScrollView horizontal contentContainerStyle={{ minWidth: '100%' }}>
        <View style={{ minWidth: 680, flex: 1 }}>
        <View style={[st.row, { backgroundColor: '#f8fafc' }]}>
          {['CUSTOMER', 'INTERNET', 'IPTV', 'OTT', 'UNUSED', 'TOTAL'].map((h, i) => <Text key={h} style={[st.th, { flex: i === 0 ? 2 : 1 }]}>{h}</Text>)}
        </View>
        {(d?.customers || []).map((c) => (
          <TouchableOpacity key={c.cust_id} style={st.row} onPress={() => setOpen(c)}>
            <View style={{ flex: 2 }}>
              <Text style={[st.cell, { fontWeight: '700' }]}>{name(c)}</Text>
              <Text style={st.muted}>{c.cust_mobileno || ''} · #{c.cust_id}</Text>
            </View>
            {['internet', 'iptv', 'ott', 'unused', 'total'].map((k) => <Text key={k} style={[st.cell, { flex: 1 }]}>{rs(c[k])}</Text>)}
          </TouchableOpacity>
        ))}
        {d && !(d.customers || []).length ? <Text style={st.muted}>No customer has a balance.</Text> : null}
        </View>
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
          <TouchableOpacity disabled={page <= 1} onPress={() => { const p = page - 1; setPage(p); load(p); }} style={[st.chip, page <= 1 && { opacity: 0.4 }]}><Text style={st.chipText}>Previous</Text></TouchableOpacity>
          <Text style={st.cell}>Page {page}</Text>
          <TouchableOpacity disabled={!d?.has_more} onPress={() => { const p = page + 1; setPage(p); load(p); }} style={[st.chip, !d?.has_more && { opacity: 0.4 }]}><Text style={st.chipText}>Next</Text></TouchableOpacity>
        </View>
      </View>

    </ScrollView>
  );
};

const st = StyleSheet.create({
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { flexGrow: 1, minWidth: 150, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', borderTopWidth: 3, padding: 12 },
  cardLabel: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5 },
  cardValue: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginTop: 4 },
  box: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 12, gap: 4 },
  boxTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a', marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  th: { fontSize: 11, fontWeight: '800', color: '#64748b' },
  cell: { fontSize: 12.5, color: '#0f172a' },
  muted: { fontSize: 12, color: '#64748b' },
  input: { height: 36, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 10, fontSize: 13, backgroundColor: '#fff' },
  chip: { paddingHorizontal: 10, height: 32, borderRadius: 16, borderWidth: 1, borderColor: '#cbd5e1', justifyContent: 'center' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 8, backgroundColor: '#7c3aed' },
  btnText: { color: '#fff', fontSize: 12.5, fontWeight: '800' },
  note: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 10, borderRadius: 10, backgroundColor: '#f5f3ff', borderWidth: 1, borderColor: '#ddd6fe' },
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 12 },
  modal: { backgroundColor: '#f8fafc', borderRadius: 14, padding: 16 },
});
