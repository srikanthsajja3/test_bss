// Transactions page (transactions.php): every wallet entry and every recharge of this login and of
// every partner below it — All (both, newest first) / Wallet / Recharges.
//   super admin: everyone · Super Distributor / Distributor / Sub Distributor: itself + below
//   operator: its own
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, useWindowDimensions, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../services/oneBssApi';
import { SearchSelect } from '../components/internet/shared';
import { ListPager } from '../components/ListPager';
import { StatementView, RenewalsView, MarginsView } from '../components/reports/FinanceReports';

const VIEWS = [
  { id: 'all', label: 'All', icon: 'layers' },
  { id: 'wallet', label: 'Wallet', icon: 'credit-card' },
  { id: 'recharge', label: 'Recharges', icon: 'refresh-cw' },
];
const SERVICE = {
  internet: { label: 'Internet', color: '#0284c7', bg: '#e0f2fe' },
  iptv: { label: 'IPTV', color: '#7c3aed', bg: '#ede9fe' },
  ott: { label: 'OTT', color: '#0891b2', bg: '#cffafe' },
  combo: { label: 'Combo', color: '#db2777', bg: '#fce7f3' },
};
const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (ts) => {
  if (!ts) return '';
  const d = new Date(String(ts).replace(' ', 'T'));
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// a date box: the browser's date picker on the web
const DateBox = ({ value, onChange, label }) => {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    return (
      <View style={s.dateWrap}>
        <Text style={s.dateLbl}>{label}</Text>
        <input type="date" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}
          style={{ height: 36, padding: '0 8px', borderRadius: 9, border: '1px solid #e2e8f0', background: '#fff', fontSize: 13, color: '#0f172a' }} />
      </View>
    );
  }
  return (
    <View style={s.dateWrap}>
      <Text style={s.dateLbl}>{label}</Text>
      <TextInput style={s.dateIn} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" placeholderTextColor="#94a3b8" />
    </View>
  );
};

// the list of every wallet entry and recharge (the "Transactions" tab of the reports)
export const TransactionsList = ({ user, refreshSignal }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const isOperator = user?.role === 'operator';
  const [view, setView] = useState('all');
  const [partner, setPartner] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [qLive, setQLive] = useState('');
  const [dir, setDir] = useState('');
  const [service, setService] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(50);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState({}); // recharges opened to show their parts

  // typing: search after a short pause
  useEffect(() => {
    const t = setTimeout(() => setQ(qLive.trim()), 400);
    return () => clearTimeout(t);
  }, [qLive]);
  useEffect(() => { setPage(1); }, [view, partner, from, to, q, dir, service, size]);

  const load = useCallback(() => {
    setLoading(true);
    OneBssApi.getTransactions({
      view, partner_id: partner, from, to, q, page, limit: size,
      dir: view !== 'recharge' ? dir : '', service: view !== 'wallet' ? service : '',
    }).then((res) => {
      setLoading(false);
      if (!res.ok || res.data?.success === false) { setError(res.data?.message || 'Could not load the transactions'); return; }
      setError('');
      setData(res.data);
    });
  }, [view, partner, from, to, q, page, size, dir, service]);
  useEffect(() => { load(); }, [load, refreshSignal]);

  const rows = data?.data || [];
  const totals = data?.totals || {};
  const partnerOpts = useMemo(() => [{ value: '', label: 'All partners' }, ...(data?.partners || []).map((p) => ({ value: String(p.partner_id), label: `${p.name} · ${p.label}` }))], [data?.partners]);

  const cards = [
    view !== 'recharge' ? { k: 'credit', label: 'Credits', value: totals.credit, color: '#047857', icon: 'arrow-down-left' } : null,
    view !== 'recharge' ? { k: 'debit', label: view === 'all' ? 'Other debits' : 'Debits', value: totals.debit, color: '#b91c1c', icon: 'arrow-up-right' } : null,
    view !== 'wallet' ? { k: 'rch', label: 'Recharges', value: totals.recharges, color: '#0f766e', icon: 'refresh-cw' } : null,
    view !== 'wallet' ? { k: 'disc', label: 'Discount given', value: totals.discount, color: '#db2777', icon: 'tag' } : null,
  ].filter(Boolean);

  const chip = (on, label, onPress, color = '#0f766e') => (
    <TouchableOpacity key={label} style={[s.chip, on && { backgroundColor: color, borderColor: color }]} onPress={onPress}>
      <Text style={[s.chipText, on && { color: '#fff' }]}>{label}</Text>
    </TouchableOpacity>
  );

  const kindTag = (r) => {
    if (r.kind === 'recharge') {
      const sv = SERVICE[r.plan_type] || SERVICE.internet;
      return <Text style={[s.tag, { color: sv.color, backgroundColor: sv.bg }]}>{sv.label} recharge</Text>;
    }
    const credit = r.direction === 'credit';
    return <Text style={[s.tag, { color: credit ? '#047857' : '#b91c1c', backgroundColor: credit ? '#dcfce7' : '#fee2e2' }]}>{credit ? 'Wallet credit' : 'Wallet debit'}{r.wallet_type && r.wallet_type !== 'Single' ? ` · ${r.wallet_type}` : ''}</Text>;
  };
  const amountText = (r) => (r.direction === 'credit' ? `+ ${money(r.amount)}` : `- ${money(r.amount)}`);
  const amountColor = (r) => (r.direction === 'credit' ? '#047857' : '#0f172a');
  const keyOf = (r) => `${r.kind}-${r.id}`;
  const toggle = (r) => setOpen((o) => ({ ...o, [keyOf(r)]: !o[keyOf(r)] }));
  // a recharge's parts (Internet / IPTV / OTT of a combo, a DPO's packs), under its line
  const partsOf = (r) => (open[keyOf(r)] && (r.parts || []).length ? (
    <View style={[s.parts, !wide && { marginLeft: 0, marginRight: 0, marginTop: 6 }]}>
      {r.parts.map((pt) => (
        <View key={pt.id} style={s.partRow}>
          <Feather name="corner-down-right" size={12} color="#94a3b8" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.partText} numberOfLines={2}>{pt.details}</Text>
            {pt.discount ? <Text style={s.disc}>Discount given {money(pt.discount)}</Text> : null}
          </View>
          {pt.wallet_type && pt.wallet_type !== 'Single' ? <Text style={s.partWallet}>{pt.wallet_type}</Text> : null}
          <Text style={s.partAmt}>{money(pt.amount)}</Text>
        </View>
      ))}
    </View>
  ) : null);
  const details = (r, withCustomer = true) => (
    <View style={{ minWidth: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={[s.det, { flexShrink: 1 }]} numberOfLines={2}>{r.details || '—'}</Text>
        {(r.parts || []).length ? (
          <TouchableOpacity style={s.partsBtn} onPress={() => toggle(r)}>
            <Text style={s.partsBtnText}>{r.parts.length} parts</Text>
            <Feather name={open[keyOf(r)] ? 'chevron-up' : 'chevron-down'} size={12} color="#0f766e" />
          </TouchableOpacity>
        ) : null}
      </View>
      {withCustomer && (r.customer || r.mobile || r.username) ? <Text style={s.sub} numberOfLines={1}>{[r.customer, r.mobile, r.username].filter(Boolean).join(' · ')}</Text> : null}
      {r.discount ? <Text style={s.disc}>Discount given {money(r.discount)}</Text> : null}
    </View>
  );

  return (
    <View style={s.page}>
      <View style={[s.bar, !wide && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={s.seg}>
          {VIEWS.map((v) => {
            const on = view === v.id;
            return (
              <TouchableOpacity key={v.id} style={[s.segBtn, on && s.segOn]} onPress={() => setView(v.id)}>
                <Feather name={v.icon} size={14} color={on ? '#0f766e' : '#64748b'} />
                <Text style={[s.segText, on && { color: '#0f172a' }]}>{v.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={[s.filters, !wide && { justifyContent: 'flex-start' }]}>
          {!isOperator && (data?.partners || []).length ? (
            <View style={{ minWidth: 220, flex: wide ? 0 : 1 }}>
              <SearchSelect value={partner} onChange={(v) => setPartner(String(v))} options={partnerOpts} placeholder="All partners" searchPlaceholder="Search partner…" emptyText="No partner matches" accent="#0f766e" />
            </View>
          ) : null}
          <DateBox label="From" value={from} onChange={setFrom} />
          <DateBox label="To" value={to} onChange={setTo} />
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={s.cards}>
          {cards.map((c) => (
            <View key={c.k} style={[s.card, { minWidth: wide ? 180 : '46%' }]}>
              <View style={[s.cardIcon, { backgroundColor: `${c.color}18` }]}><Feather name={c.icon} size={15} color={c.color} /></View>
              <View>
                <Text style={s.cardLbl}>{c.label}</Text>
                <Text style={[s.cardVal, { color: c.color }]}>{loading && !data ? '…' : money(c.value)}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={s.tableCard}>
          <View style={[s.tools, !wide && { flexDirection: 'column', alignItems: 'stretch' }]}>
            <View style={s.search}>
              <Feather name="search" size={14} color="#94a3b8" />
              <TextInput style={s.searchIn} value={qLive} onChangeText={setQLive} placeholder="Search remark, plan, customer, mobile or id" placeholderTextColor="#94a3b8" />
              {qLive ? <TouchableOpacity onPress={() => setQLive('')}><Feather name="x" size={14} color="#94a3b8" /></TouchableOpacity> : null}
            </View>
            <View style={s.chips}>
              {view !== 'recharge' ? [['', 'All'], ['credit', 'Credits'], ['debit', 'Debits']].map(([k, l]) => chip(dir === k, l, () => setDir(k))) : null}
              {view === 'recharge' ? [['', 'All'], ...Object.entries(SERVICE).map(([k, v]) => [k, v.label])].map(([k, l]) => chip(service === k, l, () => setService(k), k ? SERVICE[k].color : '#0f766e')) : null}
            </View>
          </View>

          {/* wide: the table scrolls sideways, so no column has to cut its text */}
          <ScrollView horizontal={wide} contentContainerStyle={wide ? { flexGrow: 1 } : undefined}>
          <View style={wide ? { flex: 1, minWidth: 1560 } : { flex: 1 }}>
          {wide ? (
            <View style={[s.tr, s.th]}>
              <Text style={[s.thText, { width: 150 }]}>Date</Text>
              {!isOperator ? <Text style={[s.thText, { flex: 1.2 }]}>Partner</Text> : null}
              <Text style={[s.thText, { width: 150 }]}>Type</Text>
              <Text style={[s.thText, { flex: 1.3 }]}>Customer</Text>
              <Text style={[s.thText, { width: 112 }]}>Mobile</Text>
              <Text style={[s.thText, { width: 260 }]}>Username / account</Text>
              <Text style={[s.thText, { flex: 2.6 }]}>Details</Text>
              <Text style={[s.thText, { width: 120, textAlign: 'right' }]}>Amount</Text>
              <Text style={[s.thText, { width: 120, textAlign: 'right' }]}>Balance after</Text>
            </View>
          ) : null}
          {error ? <Text style={s.err}>{error}</Text> : null}
          {loading && !data ? <ActivityIndicator style={{ margin: 30 }} color="#0f766e" /> : null}
          {data && !rows.length ? <Text style={s.empty}>No transactions{q || from || to || partner ? ' match these filters' : ' yet'}.</Text> : null}
          {rows.map((r) => (wide ? (
            <View key={`${r.kind}-${r.id}`}>
            <View style={s.tr}>
              <Text style={[s.td, { width: 150 }]}>{when(r.ts)}</Text>
              {!isOperator ? <Text style={[s.td, { flex: 1.2, fontWeight: '600' }]} numberOfLines={2}>{r.partner_name}</Text> : null}
              <View style={{ width: 150 }}>{kindTag(r)}{r.by ? <Text style={s.sub} numberOfLines={1}>by {r.by}</Text> : null}</View>
              <Text style={[s.td, { flex: 1.3, fontWeight: '600' }]} numberOfLines={2}>{r.customer || '—'}</Text>
              <Text style={[s.td, { width: 112 }]} numberOfLines={1}>{r.mobile || '—'}</Text>
              <Text style={[s.td, { width: 260, paddingRight: 10 }]}>{r.username || '—'}</Text>
              <View style={{ flex: 2.6, minWidth: 0 }}>{details(r, false)}</View>
              <Text style={[s.td, { width: 120, textAlign: 'right', fontWeight: '800', color: amountColor(r) }]}>{amountText(r)}</Text>
              <Text style={[s.td, { width: 120, textAlign: 'right', color: '#64748b' }]}>{r.balance_after !== null ? money(r.balance_after) : '—'}</Text>
            </View>
            {partsOf(r)}
            </View>
          ) : (
            <View key={`${r.kind}-${r.id}`} style={s.mRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                {kindTag(r)}
                <Text style={{ fontSize: 14, fontWeight: '800', color: amountColor(r) }}>{amountText(r)}</Text>
              </View>
              <View style={{ marginTop: 6 }}>{details(r)}</View>
              <Text style={[s.sub, { marginTop: 4 }]}>{[when(r.ts), !isOperator ? r.partner_name : null, r.by ? `by ${r.by}` : null, r.balance_after !== null ? `balance ${money(r.balance_after)}` : null].filter(Boolean).join(' · ')}</Text>
              {partsOf(r)}
            </View>
          )))}
          </View>
          </ScrollView>
          {data && data.total > 0 ? (
            <ListPager isMobile={!wide} loading={loading} total={data.total} shown={rows.length} page={page} pages={Math.max(1, data.total_pages)}
              pageSize={size} sizes={[25, 50, 100, 200]} onPage={setPage} onPageSize={setSize} noun="entries" />
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
};

const s = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 20, paddingTop: 16, backgroundColor: '#f8fafc' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14, flexWrap: 'wrap' },
  seg: { flexDirection: 'row', backgroundColor: '#e2e8f0', borderRadius: 10, padding: 3, alignSelf: 'flex-start' },
  segBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34, borderRadius: 8 },
  segOn: { backgroundColor: '#fff', boxShadow: '0px 1px 3px rgba(15,23,42,0.12)' },
  segText: { fontSize: 13, fontWeight: '700', color: '#64748b' },
  filters: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' },
  dateWrap: { gap: 2 },
  dateLbl: { fontSize: 10.5, fontWeight: '800', color: '#64748b', letterSpacing: 0.4, textTransform: 'uppercase' },
  dateIn: { height: 36, width: 120, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 8, fontSize: 13, backgroundColor: '#fff', color: '#0f172a' },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  card: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0' },
  cardIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  cardLbl: { fontSize: 11.5, color: '#64748b', fontWeight: '700' },
  cardVal: { fontSize: 17, fontWeight: '800', marginTop: 1 },
  tableCard: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden' },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', flexWrap: 'wrap' },
  search: { flex: 1, minWidth: 220, flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, paddingHorizontal: 10, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, backgroundColor: '#fff' },
  searchIn: { flex: 1, fontSize: 13, color: '#0f172a', outlineStyle: 'none' },
  chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 12, height: 32, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  th: { backgroundColor: '#f8fafc' },
  thText: { fontSize: 12, fontWeight: '800', color: '#334155' },
  td: { fontSize: 13, color: '#0f172a' },
  det: { fontSize: 13, color: '#0f172a' },
  sub: { fontSize: 11.5, color: '#64748b', marginTop: 2 },
  parts: { marginLeft: 150, marginRight: 14, marginBottom: 8, paddingVertical: 4, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#eef2f7' },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  partText: { fontSize: 12, color: '#334155' },
  partWallet: { fontSize: 10.5, fontWeight: '700', color: '#64748b', backgroundColor: '#e2e8f0', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, overflow: 'hidden' },
  partAmt: { width: 100, textAlign: 'right', fontSize: 12.5, fontWeight: '700', color: '#0f172a' },
  partsBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: '#ccfbf1' },
  partsBtnText: { fontSize: 11, fontWeight: '800', color: '#0f766e' },
  disc: { fontSize: 11.5, color: '#db2777', fontWeight: '700', marginTop: 2 },
  tag: { alignSelf: 'flex-start', fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  mRow: { padding: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  err: { color: '#dc2626', padding: 14 },
  empty: { color: '#64748b', padding: 24, textAlign: 'center' },
});

// ---------------------------------------------------------------- the Transactions pages
// Sidebar > Transactions: Renewals · Margins (admin levels) · All transactions · Partner statements
// (operator: Wallet statement). Statements, renewals and margins read the frozen records
// (customer / STB / package as they were when the money moved).
export const TransactionsScreen = ({ user, refreshSignal, page = 'renewals' }) => {
  const role = user?.role === 'superadmin' ? 'superadmin' : user?.role === 'operator' ? 'operator' : 'admin';
  if (page === 'all') return <TransactionsList user={user} refreshSignal={refreshSignal} />;
  return (
    <View style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 }}>
        {page === 'statement' ? (
          <StatementView key="st" refreshSignal={refreshSignal} pickPartner={role !== 'operator'} defaultMe={role === 'admin'}
            title={role === 'operator' ? 'Wallet statement' : 'Statement'} />
        ) : null}
        {page === 'renewals' ? <RenewalsView key="rn" refreshSignal={refreshSignal} showOperator={role !== 'operator'} pickPartner={role !== 'operator'} /> : null}
        {page === 'margins' && role !== 'operator' ? <MarginsView key="mg" refreshSignal={refreshSignal} pickPartner={role === 'superadmin'} /> : null}
      </ScrollView>
    </View>
  );
};
