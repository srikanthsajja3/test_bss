import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../services/oneBssApi';
import { ListPager } from './ListPager';
import { formatApiDate } from './CustomerAccountsOverview';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const SERVICE = {
  internet: { label: 'Internet', icon: 'wifi', color: '#0284c7', soft: '#e0f2fe' },
  iptv: { label: 'IPTV', icon: 'tv', color: '#7c3aed', soft: '#ede9fe' },
  ott: { label: 'OTT', icon: 'play-circle', color: '#db2777', soft: '#fce7f3' },
  combo: { label: 'Combo', icon: 'layers', color: '#ea580c', soft: '#ffedd5' },
};
const STATUS = {
  success: { label: 'Done', color: '#047857', bg: '#d1fae5' },
  pending: { label: 'Pending', color: '#b45309', bg: '#fef3c7' },
  failed: { label: 'Recheck', color: '#b45309', bg: '#fef3c7' },
  cancelled: { label: 'Refunded', color: '#be123c', bg: '#ffe4e6' },
};

/**
 * Internet details › Renewal History: every recharge of this customer at the account's operator
 * (customer_transactions.php), newest first. A combo / several packs = one line, its parts on tap.
 */
export const CustomerTransactionsPanel = ({ internetId }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState({});

  useEffect(() => { setPage(1); }, [internetId]);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    OneBssApi.getCustomerTransactions(internetId, page, size).then((res) => {
      if (!alive) return;
      setLoading(false);
      if (!res.ok || res.data?.success === false) setError(res.data?.message || `Could not load the transactions (HTTP ${res.status}).`);
      else setData(res.data);
    });
    return () => { alive = false; };
  }, [internetId, page, size]);

  const rows = data?.data || [];
  const t = data?.totals;
  return (
    <View style={s.card}>
      <View style={s.head}>
        <View style={s.headIcon}><Feather name="repeat" size={16} color="#0f766e" /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title}>Renewal History</Text>
          <Text style={s.sub} numberOfLines={1}>{data?.customer?.name ? `${data.customer.name} · ` : ''}every recharge and renewal of this customer</Text>
        </View>
        {loading ? <ActivityIndicator size="small" color="#0f766e" /> : null}
      </View>

      {t ? (
        <View style={s.stats}>
          {[['Recharges', String(data.total)], ['Paid', money(t.paid)], ...(t.discount > 0 ? [['Discount given', money(t.discount)]] : []), ...(t.refunded > 0 ? [['Refunded', money(t.refunded)]] : [])].map(([k, v]) => (
            <View key={k} style={s.stat}>
              <Text style={s.statKey}>{k}</Text>
              <Text style={s.statVal}>{v}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {error ? <Text style={s.err}>{error}</Text> : null}
      {data && !rows.length && !loading ? (
        <View style={s.empty}>
          <Feather name="inbox" size={22} color="#94a3b8" />
          <Text style={s.muted}>No recharges yet.</Text>
        </View>
      ) : null}

      {rows.map((r) => {
        const sv = SERVICE[r.service] || SERVICE.internet;
        const st = r.status ? STATUS[r.status] : null;
        const isOpen = !!open[r.id];
        const acc = [r.accounts?.internet, r.accounts?.iptv, r.accounts?.ott].filter(Boolean).join(' · ');
        return (
          <View key={r.id} style={s.row}>
            <TouchableOpacity activeOpacity={r.parts.length ? 0.7 : 1} disabled={!r.parts.length} onPress={() => setOpen((o) => ({ ...o, [r.id]: !o[r.id] }))} style={s.rowMain}>
              <View style={[s.svcIcon, { backgroundColor: sv.soft }]}><Feather name={sv.icon} size={15} color={sv.color} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.rowTitle} numberOfLines={wide ? 1 : 2}>{r.title || sv.label}</Text>
                <Text style={s.rowSub} numberOfLines={1}>
                  {formatApiDate(r.ts)} · {sv.label}{acc ? ` · ${acc}` : ''}{r.by ? ` · by ${r.by}` : ''}
                </Text>
                {(r.provider || []).map((pv) => (
                  // the provider's invoice / reference number and its message
                  <Text key={pv.part} style={s.provLine} numberOfLines={2}>
                    {pv.part}: Ref {pv.ref}{pv.message ? ` · ${pv.message}` : ''}
                  </Text>
                ))}
                {r.parts.length ? (
                  <View style={s.partsBtn}>
                    <Text style={s.partsBtnText}>{r.parts.length} parts</Text>
                    <Feather name={isOpen ? 'chevron-up' : 'chevron-down'} size={12} color="#0f766e" />
                  </View>
                ) : null}
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={[s.amt, r.status === 'cancelled' && s.strike]}>{money(r.amount)}</Text>
                {st ? <Text style={[s.pill, { color: st.color, backgroundColor: st.bg }]}>{st.label}</Text> : null}
                {r.discount ? <Text style={s.disc}>Discount {money(r.discount)}</Text> : null}
                {r.refunded && r.status !== 'cancelled' ? <Text style={s.refund}>Refunded {money(r.refunded)}</Text> : null}
              </View>
            </TouchableOpacity>
            {isOpen ? (
              <View style={s.parts}>
                {r.parts.map((p, i) => (
                  <View key={i} style={s.partRow}>
                    <Text style={s.partName} numberOfLines={2}>{p.name}</Text>
                    <Text style={s.partAmt}>{money(p.amount)}{p.discount ? `  (−${money(p.discount)})` : ''}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}

      {data && data.total > 0 ? (
        <View style={{ marginTop: 12 }}>
          <ListPager isMobile={!wide} loading={loading} total={data.total} shown={rows.length} page={page} pages={Math.max(1, data.total_pages)}
            pageSize={size} sizes={[25, 50, 100]} onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1); }} noun="recharges" />
        </View>
      ) : null}
    </View>
  );
};

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', padding: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  headIcon: { width: 34, height: 34, borderRadius: 9, backgroundColor: '#ccfbf1', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  provLine: { fontSize: 11.5, color: '#475569', marginTop: 2 },
  sub: { fontSize: 12, color: '#64748b', marginTop: 1 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, marginBottom: 4 },
  stat: { flexGrow: 1, minWidth: 120, padding: 10, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#eef2f7' },
  statKey: { fontSize: 11, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.3 },
  statVal: { fontSize: 15, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  row: { borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  rowMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 12 },
  svcIcon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 13.5, fontWeight: '700', color: '#0f172a' },
  rowSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  amt: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  strike: { textDecorationLine: 'line-through', color: '#94a3b8' },
  pill: { fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  disc: { fontSize: 11, color: '#047857', fontWeight: '700' },
  refund: { fontSize: 11, color: '#be123c', fontWeight: '700' },
  partsBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#99f6e4' },
  partsBtnText: { fontSize: 11, fontWeight: '700', color: '#0f766e' },
  parts: { marginLeft: 42, marginBottom: 12, padding: 10, borderRadius: 10, backgroundColor: '#f8fafc', gap: 6 },
  partRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  partName: { flex: 1, fontSize: 12.5, color: '#334155' },
  partAmt: { fontSize: 12.5, fontWeight: '700', color: '#0f172a' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 28 },
  muted: { fontSize: 13, color: '#64748b' },
  err: { color: '#dc2626', fontSize: 13, marginTop: 10 },
});
