// Finance reports (reports.php) - read from the frozen records (txn_snapshot): a statement shows
// the customer / STB / package as they were when the money moved, not as they are today.
//   StatementView  a wallet statement, like a bank statement (opening, credits, debits, closing,
//                  running balance; a balance that does not follow on is flagged)
//   RenewalsView   the recharges (operator: its own; admins: of the operators below them)
//   MarginsView    the margins an admin's wallet earned, by operator
// Every view: date range (quick ranges), CSV download and a print / PDF copy.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, useWindowDimensions, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { SearchSelect } from '../internet/shared';
import { ListPager } from '../ListPager';

export const SERVICE = {
  internet: { label: 'Internet', color: '#0284c7', bg: '#e0f2fe' },
  iptv: { label: 'IPTV', color: '#7c3aed', bg: '#ede9fe' },
  ott: { label: 'OTT', color: '#0891b2', bg: '#cffafe' },
  combo: { label: 'Combo', color: '#db2777', bg: '#fce7f3' },
};
export const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num2 = (v) => Number(v || 0).toFixed(2);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const when = (ts, withTime = true) => {
  if (!ts) return '';
  const d = new Date(String(ts).replace(' ', 'T'));
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('en-IN', withTime ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: 'short', year: 'numeric' });
};
const RANGES = [
  { id: 'month', label: 'This month', get: () => { const n = new Date(); return [ymd(new Date(n.getFullYear(), n.getMonth(), 1)), ymd(n)]; } },
  { id: 'last', label: 'Last month', get: () => { const n = new Date(); return [ymd(new Date(n.getFullYear(), n.getMonth() - 1, 1)), ymd(new Date(n.getFullYear(), n.getMonth(), 0))]; } },
  { id: '7', label: 'Last 7 days', get: () => { const n = new Date(); return [ymd(new Date(n.getTime() - 6 * 864e5)), ymd(n)]; } },
  { id: 'today', label: 'Today', get: () => { const n = ymd(new Date()); return [n, n]; } },
  { id: 'fy', label: 'This FY', get: () => { const n = new Date(); const y = n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1; return [ymd(new Date(y, 3, 1)), ymd(n)]; } },
];

// ---------------------------------------------------------------- download / print
const csvCell = (v) => {
  const t = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
export const downloadCsv = (name, head, rows) => {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const text = '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** A clean printable copy (the browser's Print -> Save as PDF). */
export const printReport = ({ title, lines = [], summary = [], head, rows, right = [] }) => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const w = window.open('', '_blank');
  if (!w) return;
  const th = head.map((h, i) => `<th style="text-align:${right.includes(i) ? 'right' : 'left'}">${esc(h)}</th>`).join('');
  const tr = rows.map((r) => `<tr>${r.map((c, i) => `<td style="text-align:${right.includes(i) ? 'right' : 'left'}">${esc(c)}</td>`).join('')}</tr>`).join('');
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:28px;font-size:12px}h1{font-size:18px;margin:0 0 4px}
.l{color:#475569;margin:2px 0}.sum{display:flex;gap:10px;margin:16px 0}.sum div{border:1px solid #cbd5e1;border-radius:6px;padding:8px 12px;min-width:120px}
.sum b{display:block;font-size:14px;margin-top:2px}table{width:100%;border-collapse:collapse}th{background:#1e3a5f;color:#fff;padding:7px 6px;font-size:11px}
td{border-bottom:1px solid #e2e8f0;padding:6px;vertical-align:top}tr:nth-child(even) td{background:#f8fafc}.f{margin-top:18px;color:#64748b;font-size:10px}
@media print{body{margin:10mm}}</style></head><body>
<h1>${esc(title)}</h1>${lines.map((l) => `<p class="l">${esc(l)}</p>`).join('')}
${summary.length ? `<div class="sum">${summary.map(([k, v]) => `<div>${esc(k)}<b>${esc(v)}</b></div>`).join('')}</div>` : ''}
<table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>
<p class="f">Computer generated report from OneBSS on ${esc(new Date().toLocaleString('en-IN'))}. Details are as recorded at the time of each transaction.</p>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
  w.document.close();
};

// ---------------------------------------------------------------- small parts
const DateBox = ({ value, onChange, label }) => (Platform.OS === 'web' && typeof document !== 'undefined' ? (
  <View style={s.dateWrap}>
    <Text style={s.lbl}>{label}</Text>
    <input type="date" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}
      style={{ height: 36, padding: '0 8px', borderRadius: 9, border: '1px solid #e2e8f0', background: '#fff', fontSize: 13, color: '#0f172a' }} />
  </View>
) : (
  <View style={s.dateWrap}>
    <Text style={s.lbl}>{label}</Text>
    <TextInput style={s.in} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" placeholderTextColor="#94a3b8" />
  </View>
));

const Period = ({ from, to, setFrom, setTo }) => {
  const [rng, setRng] = useState('month');
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {RANGES.map((r) => (
          <TouchableOpacity key={r.id} style={[s.chip, rng === r.id && s.chipOn]} onPress={() => { const [f, t] = r.get(); setRng(r.id); setFrom(f); setTo(t); }}>
            <Text style={[s.chipText, rng === r.id && { color: '#fff' }]}>{r.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <DateBox label="From" value={from} onChange={(v) => { setRng(''); setFrom(v); }} />
        <DateBox label="To" value={to} onChange={(v) => { setRng(''); setTo(v); }} />
      </View>
    </View>
  );
};

const Tools = ({ onCsv, onPrint, disabled }) => (
  <View style={{ flexDirection: 'row', gap: 8 }}>
    <TouchableOpacity style={[s.tool, disabled && { opacity: 0.5 }]} onPress={onCsv} disabled={disabled}>
      <Feather name="download" size={14} color="#0f766e" /><Text style={s.toolText}>Excel (CSV)</Text>
    </TouchableOpacity>
    <TouchableOpacity style={[s.tool, disabled && { opacity: 0.5 }]} onPress={onPrint} disabled={disabled}>
      <Feather name="printer" size={14} color="#0f766e" /><Text style={s.toolText}>Print / PDF</Text>
    </TouchableOpacity>
  </View>
);

const Sum = ({ items }) => (
  <View style={s.sumRow}>
    {items.map(([k, v, color, icon]) => (
      <View key={k} style={s.sumBox}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {icon ? <Feather name={icon} size={13} color={color || '#64748b'} /> : null}
          <Text style={s.sumLbl}>{k}</Text>
        </View>
        <Text style={[s.sumVal, color && { color }]}>{v}</Text>
      </View>
    ))}
  </View>
);

const usePartners = (enabled) => {
  const [list, setList] = useState([]);
  const [me, setMe] = useState(null);
  useEffect(() => {
    let live = true;
    OneBssApi.getReport({ type: 'partners' }).then((r) => {
      if (!live || !r.ok || r.data?.success === false) return;
      setList(r.data.partners || []);
      setMe(r.data.me || null);
    });
    return () => { live = false; };
  }, [enabled]);
  return [list, me];
};

const Table = ({ cols, rows, renderRow, empty, minWidth = 980 }) => (
  <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
    <View style={{ flex: 1, minWidth }}>
      <View style={s.tHead}>
        {cols.map(([label, flex, right]) => <Text key={label} style={[s.th, { flex }, right && { textAlign: 'right' }]}>{label}</Text>)}
      </View>
      {rows.length ? rows.map(renderRow) : <Text style={s.empty}>{empty}</Text>}
    </View>
  </ScrollView>
);

// ================================================================ wallet statement
export const StatementView = ({ refreshSignal, pickPartner = false, defaultMe = false, title = 'Wallet statement' }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const [partners, me] = usePartners(pickPartner);
  const [partner, setPartner] = useState('');
  const [wallet, setWallet] = useState('');
  const init = RANGES[0].get();
  const [from, setFrom] = useState(init[0]);
  const [to, setTo] = useState(init[1]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const ready = !pickPartner || !!partner;

  const load = useCallback(() => {
    if (!ready) { setData(null); return; }
    setLoading(true);
    OneBssApi.getReport({ type: 'wallet', partner_id: pickPartner ? partner : '', wallet_type: wallet, from, to }).then((r) => {
      setLoading(false);
      if (!r.ok || r.data?.success === false) { setError(r.data?.message || 'Could not load the statement'); return; }
      setError('');
      setData(r.data);
      if (!wallet && r.data.wallet_type) setWallet(r.data.wallet_type);
    });
  }, [ready, pickPartner, partner, wallet, from, to]);
  useEffect(() => { load(); }, [load, refreshSignal]);
  useEffect(() => { setWallet(''); }, [partner]);
  // a distributor opens on its own statement
  useEffect(() => { if (pickPartner && defaultMe && !partner && me?.partner_id) setPartner(String(me.partner_id)); }, [me]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => [...(data?.rows || [])].reverse(), [data]); // newest first
  const partnerOpts = useMemo(() => partners.map((p) => ({ value: String(p.partner_id), label: `${p.name}${p.is_me ? ' (me)' : ''}`, sub: p.label })), [partners]);
  const head = ['Date', 'Ref', 'Type', 'Account / STB', 'Customer', 'Narration', 'Debit', 'Credit', 'Balance'];
  const out = rows.map((r) => [when(r.at), r.ref, r.category, r.account || '', r.customer || '', r.narration + (r.note ? ` (${r.note})` : ''), r.debit ? num2(r.debit) : '', r.credit ? num2(r.credit) : '', num2(r.balance)]);
  const who = data?.partner ? `${data.partner.name} · ${data.partner.level}` : '';
  const period = data ? `${when(data.from, false)} to ${when(data.to, false)}` : '';
  const csv = () => downloadCsv(`statement_${(data?.partner?.name || 'wallet').replace(/\W+/g, '_')}_${data?.wallet_type}_${from}_${to}.csv`, head,
    [['', '', '', 'Closing balance', num2(data?.total_debit), num2(data?.total_credit), num2(data?.closing_balance)], ...out, ['', '', '', 'Opening balance', '', '', num2(data?.opening_balance)]]);
  const print = () => printReport({
    title: `Statement of account - ${data?.wallet_type} wallet`, lines: [who, `Period: ${period}`],
    summary: [['Opening balance', money(data?.opening_balance)], ['Total credits', money(data?.total_credit)], ['Total debits', money(data?.total_debit)], ['Closing balance', money(data?.closing_balance)]],
    head, rows: out, right: [6, 7, 8],
  });

  return (
    <View style={{ gap: 14 }}>
      <View style={s.card}>
        <View style={[s.filterRow, !wide && { flexDirection: 'column', alignItems: 'stretch' }]}>
          {pickPartner ? (
            <View style={{ minWidth: 280, flex: wide ? 0 : undefined, width: wide ? 340 : '100%' }}>
              <Text style={s.lbl}>Partner</Text>
              <SearchSelect value={partner} onChange={(v) => setPartner(String(v))} options={partnerOpts} placeholder="Choose a partner…" searchPlaceholder="Search partner…" emptyText="No partner matches" accent="#0f766e" />
            </View>
          ) : null}
          <Period from={from} to={to} setFrom={setFrom} setTo={setTo} />
          <View style={{ flex: 1 }} />
          <Tools onCsv={csv} onPrint={print} disabled={!data || loading} />
        </View>
        {(data?.wallets || []).length > 1 ? (
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <Text style={s.lbl}>Wallet</Text>
            {data.wallets.map((w) => (
              <TouchableOpacity key={w.wallet_type} style={[s.chip, data.wallet_type === w.wallet_type && s.chipOn]} onPress={() => setWallet(w.wallet_type)}>
                <Text style={[s.chipText, data.wallet_type === w.wallet_type && { color: '#fff' }]}>{w.wallet_type} · {money(w.balance)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>

      {!ready ? <View style={[s.card, s.center]}><Feather name="users" size={22} color="#94a3b8" /><Text style={s.muted}>Choose a partner to see its statement.</Text></View> : null}
      {error ? <Text style={s.err}>{error}</Text> : null}
      {loading && !data ? <ActivityIndicator style={{ marginTop: 30 }} color="#0f766e" /> : null}

      {data && ready ? (
        <View style={s.card}>
          <View style={s.stHead}>
            <View style={{ flex: 1, minWidth: 220 }}>
              <Text style={s.stTitle}>{title}{data.wallet_type ? ` · ${data.wallet_type} wallet` : ''}</Text>
              <Text style={s.muted}>{who}</Text>
              <Text style={s.muted}>Period {period} · generated {when(data.generated_at)}</Text>
            </View>
            {loading ? <ActivityIndicator color="#0f766e" /> : null}
          </View>
          <Sum items={[
            ['Opening balance', money(data.opening_balance), '#0f172a', 'flag'],
            ['Credits', money(data.total_credit), '#047857', 'arrow-down-left'],
            ['Debits', money(data.total_debit), '#b91c1c', 'arrow-up-right'],
            ['Closing balance', money(data.closing_balance), '#0f766e', 'check-circle'],
          ]} />
          {data.breaks ? (
            <View style={s.warn}><Feather name="alert-triangle" size={14} color="#b45309" /><Text style={s.warnText}>{data.breaks} line(s) start from a different balance than the line before them - marked below. Please report these to the super admin.</Text></View>
          ) : null}
          {data.truncated ? <Text style={s.muted}>Only the first 20,000 entries are shown - choose a shorter period.</Text> : null}
          <Text style={[s.muted, { marginBottom: 8 }]}>Newest first.</Text>
          <Table
            minWidth={1200}
            cols={[['DATE', 1.3], ['REF', 0.9], ['ACCOUNT / STB', 1.9], ['NARRATION', 3.4], ['DEBIT', 1, true], ['CREDIT', 1, true], ['BALANCE', 1.1, true]]}
            rows={rows}
            empty="No transactions in this period."
            renderRow={(r, i) => (
              <View key={`${r.ref}-${i}`} style={[s.tr, i % 2 === 1 && s.trAlt, !r.check && s.trBad]}>
                <Text style={[s.td, { flex: 1.3 }]}>{when(r.at)}</Text>
                <Text style={[s.td, s.mono, { flex: 0.9 }]}>{r.ref}</Text>
                <View style={{ flex: 1.9, paddingRight: 8 }}>
                  <Text style={[s.tdStrong, s.mono]} selectable>{r.account || '—'}</Text>
                  {r.customer ? <Text style={s.tdSub} numberOfLines={1}>{r.customer}</Text> : null}
                </View>
                <View style={{ flex: 3.4, paddingRight: 10 }}>
                  <Text style={s.tdStrong} numberOfLines={2}>{r.narration}</Text>
                  <Text style={s.tdSub}>{r.category}{r.by ? ` · by ${r.by}` : ''}{r.note ? ` · ${r.note}` : ''}{!r.check ? ' · ⚠ balance does not follow on' : ''}</Text>
                </View>
                <Text style={[s.td, s.num, { flex: 1, color: '#b91c1c' }]}>{r.debit ? money(r.debit) : ''}</Text>
                <Text style={[s.td, s.num, { flex: 1, color: '#047857' }]}>{r.credit ? money(r.credit) : ''}</Text>
                <Text style={[s.td, s.num, { flex: 1.1, fontWeight: '800' }]}>{money(r.balance)}</Text>
              </View>
            )}
          />
          {rows.length ? (
            <View style={[s.tr, s.tFoot]}>
              <Text style={[s.td, { flex: 7.5, fontWeight: '800' }]}>Opening balance on {when(data.from, false)}</Text>
              <Text style={[s.td, s.num, { flex: 1 }]} />
              <Text style={[s.td, s.num, { flex: 1 }]} />
              <Text style={[s.td, s.num, { flex: 1.1, fontWeight: '800' }]}>{money(data.opening_balance)}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

// ================================================================ renewals
export const RenewalsView = ({ refreshSignal, showOperator = true, pickPartner = true }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const [partners] = usePartners(pickPartner);
  const [partner, setPartner] = useState('');
  const init = RANGES[0].get();
  const [from, setFrom] = useState(init[0]);
  const [to, setTo] = useState(init[1]);
  const [service, setService] = useState('');
  const [qLive, setQLive] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(100);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(qLive.trim()), 400); return () => clearTimeout(t); }, [qLive]);
  useEffect(() => { setPage(1); }, [partner, from, to, service, q, size]);
  const params = { type: 'renewals', partner_id: partner, from, to, service, q };
  const load = useCallback(() => {
    setLoading(true);
    OneBssApi.getReport({ ...params, page, limit: size }).then((r) => {
      setLoading(false);
      if (!r.ok || r.data?.success === false) { setError(r.data?.message || 'Could not load the report'); return; }
      setError('');
      setData(r.data);
    });
  }, [partner, from, to, service, q, page, size]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load, refreshSignal]);

  const rows = data?.rows || [];
  const head = ['Date', 'Ref', ...(showOperator ? ['Operator'] : []), 'Customer', 'Mobile', 'Account', 'Service', 'Plan', 'Days', 'Amount', 'Discount', 'Status'];
  const toLine = (r) => [when(r.at), r.ref, ...(showOperator ? [r.operator] : []), r.customer, r.mobile, r.account, (SERVICE[r.service] || {}).label || r.service, r.plan, r.days || '', num2(r.amount), r.discount ? num2(r.discount) : '', r.status + (r.refunded ? ` (refunded ${num2(r.refunded)})` : '')];
  const fetchAll = async () => {
    const outRows = [];
    for (let p = 1; p <= 20; p += 1) {
      const r = await OneBssApi.getReport({ ...params, page: p, limit: 1000 });
      if (!r.ok || r.data?.success === false) break;
      outRows.push(...(r.data.rows || []));
      if (p >= (r.data.total_pages || 1)) break;
    }
    return outRows;
  };
  const csv = async () => downloadCsv(`renewals_${from}_${to}.csv`, head, (await fetchAll()).map(toLine));
  const print = async () => printReport({
    title: 'Renewal report', lines: [`Period: ${when(from, false)} to ${when(to, false)}`],
    summary: [['Recharges', String(data?.totals?.count || 0)], ['Amount', money(data?.totals?.amount)], ['Discount given', money(data?.totals?.discount)]],
    head, rows: (await fetchAll()).map(toLine), right: [head.indexOf('Amount'), head.indexOf('Discount')],
  });
  const partnerOpts = [{ value: '', label: 'All my operators' }, ...partners.filter((p) => !p.is_me).map((p) => ({ value: String(p.partner_id), label: p.name, sub: p.label }))];
  const statusTag = (r) => {
    const m = { success: ['Done', '#15803d', '#dcfce7'], pending: ['Pending', '#b45309', '#fef3c7'], failed: ['Failed', '#b91c1c', '#fee2e2'], cancelled: ['Refunded', '#475569', '#f1f5f9'] };
    const [t, fg, bg] = m[r.status] || [r.status, '#475569', '#f1f5f9'];
    return <Text style={[s.tag, { color: fg, backgroundColor: bg }]}>{t}</Text>;
  };

  return (
    <View style={{ gap: 14 }}>
      <View style={s.card}>
        <View style={[s.filterRow, !wide && { flexDirection: 'column', alignItems: 'stretch' }]}>
          {pickPartner ? (
            <View style={{ width: wide ? 300 : '100%' }}>
              <Text style={s.lbl}>Operator / partner</Text>
              <SearchSelect value={partner} onChange={(v) => setPartner(String(v))} options={partnerOpts} placeholder="All my operators" searchPlaceholder="Search partner…" emptyText="No partner matches" accent="#0f766e" />
            </View>
          ) : null}
          <Period from={from} to={to} setFrom={setFrom} setTo={setTo} />
          <View style={{ flex: 1 }} />
          <Tools onCsv={csv} onPrint={print} disabled={!data || loading} />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {[['', 'All'], ['internet', 'Internet'], ['iptv', 'IPTV'], ['ott', 'OTT'], ['combo', 'Combo']].map(([k, l]) => (
            <TouchableOpacity key={l} style={[s.chip, service === k && s.chipOn]} onPress={() => setService(k)}><Text style={[s.chipText, service === k && { color: '#fff' }]}>{l}</Text></TouchableOpacity>
          ))}
          <View style={[s.search, { flex: 1, minWidth: 220 }]}>
            <Feather name="search" size={14} color="#94a3b8" />
            <TextInput style={s.searchIn} value={qLive} onChangeText={setQLive} placeholder="Customer, mobile, username, STB, plan or ref" placeholderTextColor="#94a3b8" />
          </View>
        </View>
      </View>
      {error ? <Text style={s.err}>{error}</Text> : null}
      {data?.not_frozen ? <View style={s.warn}><Feather name="info" size={14} color="#b45309" /><Text style={s.warnText}>{data.not_frozen} older recharge(s) are not in the reports yet - run tools/txn_snapshot_backfill.php on the server.</Text></View> : null}
      {data ? (
        <View style={s.card}>
          <Sum items={[
            ['Recharges', String(data.totals.count), '#0f172a', 'refresh-cw'],
            ['Amount', money(data.totals.amount), '#0f766e', 'trending-up'],
            ['Discount given', money(data.totals.discount), '#db2777', 'tag'],
            ...(data.by_service || []).map((b) => [`${(SERVICE[b.service] || {}).label || b.service} (${b.count})`, money(b.amount), (SERVICE[b.service] || {}).color]),
          ]} />
          <Table
            minWidth={showOperator ? 1250 : 1100}
            cols={[['DATE', 1.2], ['REF', 0.8], ...(showOperator ? [['OPERATOR', 1.5]] : []), ['CUSTOMER', 1.6], ['ACCOUNT', 1.5], ['PLAN', 2.2], ['DAYS', 0.5, true], ['AMOUNT', 1, true], ['STATUS', 0.9]]}
            rows={rows}
            empty="No recharges in this period."
            renderRow={(r, i) => {
              const sv = SERVICE[r.service] || SERVICE.internet;
              return (
                <View key={`${r.ref}-${i}`} style={[s.tr, i % 2 === 1 && s.trAlt]}>
                  <Text style={[s.td, { flex: 1.2 }]}>{when(r.at)}</Text>
                  <Text style={[s.td, s.mono, { flex: 0.8 }]}>{r.ref}</Text>
                  {showOperator ? <Text style={[s.td, { flex: 1.5 }]} numberOfLines={2}>{r.operator}</Text> : null}
                  <View style={{ flex: 1.6, paddingRight: 8 }}>
                    <Text style={s.tdStrong} numberOfLines={1}>{r.customer || '—'}</Text>
                    <Text style={s.tdSub}>{r.mobile}{r.acc_no ? ` · A/C ${r.acc_no}` : ''}</Text>
                  </View>
                  <Text style={[s.td, { flex: 1.5 }]} numberOfLines={2}>{r.account || '—'}</Text>
                  <View style={{ flex: 2.2, paddingRight: 8 }}>
                    <Text style={s.tdStrong} numberOfLines={2}>{r.plan}</Text>
                    <Text style={[s.tag, { color: sv.color, backgroundColor: sv.bg, marginTop: 3 }]}>{sv.label}</Text>
                    {(r.provider || []).map((pv) => (
                      <Text key={pv.part} style={s.tdSub} numberOfLines={2}>{pv.part}: Ref {pv.ref}{pv.message ? ` · ${pv.message}` : ''}</Text>
                    ))}
                  </View>
                  <Text style={[s.td, s.num, { flex: 0.5 }]}>{r.days || ''}</Text>
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Text style={[s.td, s.num, { fontWeight: '800' }]}>{money(r.amount)}</Text>
                    {r.discount ? <Text style={[s.tdSub, { color: '#db2777' }]}>disc. {money(r.discount)}</Text> : null}
                  </View>
                  <View style={{ flex: 0.9, paddingLeft: 10 }}>{statusTag(r)}{r.refunded ? <Text style={s.tdSub}>{money(r.refunded)} back</Text> : null}</View>
                </View>
              );
            }}
          />
          <ListPager isMobile={!wide} loading={loading} total={data.total || 0} shown={rows.length} page={page} pages={data.total_pages || 1} pageSize={size} sizes={[50, 100, 250, 500]}
            onPage={setPage} onPageSize={setSize} noun="recharges" />
        </View>
      ) : loading ? <ActivityIndicator style={{ marginTop: 30 }} color="#0f766e" /> : null}
    </View>
  );
};

// ================================================================ margins
export const MarginsView = ({ refreshSignal, pickPartner = false }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const [partners] = usePartners(pickPartner);
  const [partner, setPartner] = useState('');
  const init = RANGES[0].get();
  const [from, setFrom] = useState(init[0]);
  const [to, setTo] = useState(init[1]);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(100);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const ready = !pickPartner || !!partner;
  useEffect(() => { setPage(1); }, [partner, from, to, size]);
  const load = useCallback(() => {
    if (!ready) { setData(null); return; }
    setLoading(true);
    OneBssApi.getReport({ type: 'margins', partner_id: pickPartner ? partner : '', from, to, page, limit: size }).then((r) => {
      setLoading(false);
      if (!r.ok || r.data?.success === false) { setError(r.data?.message || 'Could not load the report'); return; }
      setError('');
      setData(r.data);
    });
  }, [ready, pickPartner, partner, from, to, page, size]);
  useEffect(() => { load(); }, [load, refreshSignal]);
  const rows = data?.rows || [];
  const head = ['Date', 'Ref', 'Type', 'Operator', 'Customer', 'Account', 'Plan', 'Sale price', 'Share'];
  const toLine = (r) => [when(r.at), r.ref, r.kind, r.operator, r.customer, r.account, r.plan, r.sale_price !== null ? num2(r.sale_price) : '', num2(r.margin)];
  const csv = () => downloadCsv(`distributor_shares_${from}_${to}.csv`, head, rows.map(toLine));
  const print = () => printReport({
    title: 'Distributor share report', lines: [data?.partner ? `${data.partner.name} · ${data.partner.level}` : '', `Period: ${when(from, false)} to ${when(to, false)}`],
    summary: [['Earned', money(data?.totals?.earned)], ['Reversed', money(data?.totals?.reversed)], ['Net', money(data?.totals?.net)]],
    head, rows: rows.map(toLine), right: [7, 8],
  });
  const partnerOpts = partners.filter((p) => p.label !== 'Operator').map((p) => ({ value: String(p.partner_id), label: p.name, sub: p.label }));

  return (
    <View style={{ gap: 14 }}>
      <View style={s.card}>
        <View style={[s.filterRow, !wide && { flexDirection: 'column', alignItems: 'stretch' }]}>
          {pickPartner ? (
            <View style={{ width: wide ? 300 : '100%' }}>
              <Text style={s.lbl}>Distributor</Text>
              <SearchSelect value={partner} onChange={(v) => setPartner(String(v))} options={partnerOpts} placeholder="Choose…" searchPlaceholder="Search partner…" emptyText="No partner matches" accent="#0f766e" />
            </View>
          ) : null}
          <Period from={from} to={to} setFrom={setFrom} setTo={setTo} />
          <View style={{ flex: 1 }} />
          <Tools onCsv={csv} onPrint={print} disabled={!data || loading} />
        </View>
      </View>
      {!ready ? <View style={[s.card, s.center]}><Feather name="users" size={22} color="#94a3b8" /><Text style={s.muted}>Choose a distributor to see its shares.</Text></View> : null}
      {error ? <Text style={s.err}>{error}</Text> : null}
      {data ? (
        <>
          <View style={s.card}>
            <Sum items={[
              ['Share earned', money(data.totals.earned), '#047857', 'arrow-down-left'],
              ['Reversed (refunds)', money(data.totals.reversed), '#b91c1c', 'rotate-ccw'],
              ['Net share', money(data.totals.net), '#0f766e', 'check-circle'],
            ]} />
            {(data.by_operator || []).length ? (
              <>
                <Text style={[s.stTitle, { fontSize: 14, marginBottom: 8 }]}>By operator</Text>
                <Table minWidth={600} cols={[['OPERATOR', 3], ['RECHARGES', 1, true], ['NET SHARE', 1.2, true]]} rows={data.by_operator.slice(0, 50)} empty=""
                  renderRow={(o, i) => (
                    <View key={o.operator_id} style={[s.tr, i % 2 === 1 && s.trAlt]}>
                      <Text style={[s.tdStrong, { flex: 3 }]}>{o.operator}</Text>
                      <Text style={[s.td, s.num, { flex: 1 }]}>{o.count}</Text>
                      <Text style={[s.td, s.num, { flex: 1.2, fontWeight: '800', color: '#047857' }]}>{money(o.margin)}</Text>
                    </View>
                  )} />
              </>
            ) : null}
          </View>
          <View style={s.card}>
            <Table
              minWidth={1150}
              cols={[['DATE', 1.2], ['REF', 0.8], ['OPERATOR', 1.6], ['CUSTOMER / ACCOUNT', 1.8], ['PLAN', 2.2], ['SALE PRICE', 1, true], ['SHARE', 1, true]]}
              rows={rows}
              empty="No distributor shares in this period."
              renderRow={(r, i) => (
                <View key={`${r.ref}-${i}`} style={[s.tr, i % 2 === 1 && s.trAlt]}>
                  <Text style={[s.td, { flex: 1.2 }]}>{when(r.at)}</Text>
                  <Text style={[s.td, s.mono, { flex: 0.8 }]}>{r.ref}</Text>
                  <Text style={[s.td, { flex: 1.6 }]} numberOfLines={2}>{r.operator || '—'}</Text>
                  <View style={{ flex: 1.8, paddingRight: 8 }}>
                    <Text style={s.tdStrong} numberOfLines={1}>{r.customer || '—'}</Text>
                    <Text style={s.tdSub} numberOfLines={1}>{r.account}</Text>
                  </View>
                  <View style={{ flex: 2.2, paddingRight: 8 }}>
                    <Text style={s.tdStrong} numberOfLines={2}>{r.plan}</Text>
                    {r.kind !== 'Margin' && r.kind !== 'Share' ? <Text style={[s.tdSub, { color: '#b91c1c' }]}>{r.kind}</Text> : null}
                  </View>
                  <Text style={[s.td, s.num, { flex: 1 }]}>{r.sale_price !== null ? money(r.sale_price) : '—'}</Text>
                  <Text style={[s.td, s.num, { flex: 1, fontWeight: '800', color: r.margin < 0 ? '#b91c1c' : '#047857' }]}>{r.margin < 0 ? '− ' : ''}{money(Math.abs(r.margin))}</Text>
                </View>
              )}
            />
            <ListPager isMobile={!wide} loading={loading} total={data.total || 0} shown={rows.length} page={page} pages={data.total_pages || 1} pageSize={size} sizes={[50, 100, 250, 500]}
              onPage={setPage} onPageSize={setSize} noun="entries" />
          </View>
        </>
      ) : loading ? <ActivityIndicator style={{ marginTop: 30 }} color="#0f766e" /> : null}
    </View>
  );
};

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e6ebf1', borderRadius: 14, padding: 16 },
  center: { alignItems: 'center', gap: 8, paddingVertical: 34 },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, flexWrap: 'wrap' },
  lbl: { fontSize: 11, fontWeight: '800', color: '#64748b', marginBottom: 4, letterSpacing: 0.3 },
  dateWrap: {},
  in: { height: 36, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 9, fontSize: 13, color: '#0f172a', backgroundColor: '#fff' },
  chip: { paddingHorizontal: 11, height: 30, borderRadius: 15, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc', justifyContent: 'center' },
  chipOn: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  chipText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 9, borderWidth: 1, borderColor: '#99f6e4', backgroundColor: '#f0fdfa' },
  toolText: { fontSize: 12.5, fontWeight: '800', color: '#0f766e' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 10, height: 34 },
  searchIn: { flex: 1, fontSize: 13, color: '#0f172a', outlineStyle: 'none' },
  muted: { fontSize: 12, color: '#64748b' },
  err: { color: '#dc2626', fontSize: 13 },
  warn: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a', borderRadius: 10, padding: 10, marginBottom: 10 },
  warnText: { flex: 1, fontSize: 12.5, color: '#92400e', fontWeight: '600' },
  stHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  stTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  sumRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginBottom: 14 },
  sumBox: { flex: 1, minWidth: 150, borderWidth: 1, borderColor: '#eef2f6', backgroundColor: '#f8fafc', borderRadius: 11, paddingVertical: 10, paddingHorizontal: 12 },
  sumLbl: { fontSize: 11.5, fontWeight: '700', color: '#64748b' },
  sumVal: { fontSize: 17, fontWeight: '800', color: '#0f172a', marginTop: 4 },
  tHead: { flexDirection: 'row', backgroundColor: '#1e3a5f', borderRadius: 9, paddingVertical: 10, paddingHorizontal: 12 },
  th: { fontSize: 11, fontWeight: '800', color: '#fff', letterSpacing: 0.3, paddingHorizontal: 5 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  trAlt: { backgroundColor: '#fbfcfe' },
  trBad: { backgroundColor: '#fffbeb' },
  tFoot: { backgroundColor: '#f1f5f9', borderRadius: 9, marginTop: 4 },
  td: { fontSize: 12.5, color: '#334155' },
  tdStrong: { fontSize: 12.5, fontWeight: '700', color: '#0f172a' },
  tdSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  num: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  mono: { fontFamily: Platform.OS === 'web' ? 'ui-monospace, Menlo, monospace' : undefined, fontSize: 12 },
  tag: { alignSelf: 'flex-start', fontSize: 10.5, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  empty: { color: '#64748b', padding: 24, textAlign: 'center' },
});
