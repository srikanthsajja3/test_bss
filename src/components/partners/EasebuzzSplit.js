// Easebuzz Slices (pg/easebuzz_splits.php), shared by the Payment Gateways page and the partner page.
//   SplitAccountsSummary   on an Easebuzz account card: "Split accounts: 2 · Show all"
//   SplitAccountsModal     the split accounts of a gateway account: add / edit / remove
//   OperatorSplitModal     one operator's split: which split accounts, what % (must total 100),
//                          with what the operator spent on successful Internet / IPTV / OTT recharges
// An operator without its own split uses the split accounts' default %. Each payment sends rupee
// amounts that add up to the payment; paisa from rounding go to the biggest share.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Btn, Note } from '../internet/shared';

const PURPLE = '#7c3aed';
const inr = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pctClean = (v) => v.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{2})\d+/, '$1');
const r2 = (n) => Math.round(n * 100) / 100;

// ------------------------------------------------------------------ add / edit one split account
const SplitAccountForm = ({ target, onClose }) => {
  const [label, setLabel] = useState('');
  const [pct, setPct] = useState('');
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!target) return;
    setLabel(target.row?.label || '');
    setPct(target.row ? String(Number(target.row.default_percent)) : '');
    setActive(target.row ? !!target.row.is_active : true);
    setErr('');
  }, [target]);
  const save = async () => {
    setBusy(true);
    const res = await OneBssApi.saveEbSplitAccount(target.account.id, { id: target.row?.id || 0, label: label.trim(), default_percent: pct === '' ? 0 : Number(pct), is_active: active });
    setBusy(false);
    if (!res.ok || res.data?.success === false) { setErr(res.data?.message || 'Could not save.'); return; }
    toast.success('Split account saved.');
    onClose(true);
  };
  return (
    <ModalShell visible={!!target} title={target?.row ? 'Edit split account' : 'Add split account'} icon="git-branch" iconColor={PURPLE} onClose={() => onClose(false)} maxWidth={480} busy={busy}
      footer={(
        <>
          <Btn label="Cancel" kind="ghost" onPress={() => onClose(false)} disabled={busy} />
          <Btn label={busy ? 'Saving…' : 'Save'} icon="check" onPress={save} loading={busy} disabled={!label.trim() || busy} />
        </>
      )}>
      <View style={{ gap: 12 }}>
        <Text style={st.sub}>{target?.account?.name}</Text>
        <View>
          <Text style={st.label}>Account label *</Text>
          <TextInput style={st.input} value={label} onChangeText={(v) => { setErr(''); setLabel(v); }} placeholder="e.g. Stremfi Digital Pvt Ltd" placeholderTextColor="#94a3b8" maxLength={120} editable={!busy} />
          <Text style={st.hint}>Exactly as in Easebuzz › Split Bank Details › Account Label.</Text>
        </View>
        <View>
          <Text style={st.label}>Split percentage (default)</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput style={[st.input, { width: 110, textAlign: 'right' }]} value={pct} onChangeText={(v) => { setErr(''); setPct(pctClean(v)); }} keyboardType="decimal-pad" inputMode="decimal" placeholder="0" placeholderTextColor="#94a3b8" editable={!busy} />
            <Text style={st.sub}>%</Text>
          </View>
          <Text style={st.hint}>Used for operators without their own split.</Text>
        </View>
        <TouchableOpacity style={st.activeRow} onPress={() => setActive((v) => !v)} disabled={busy}>
          <Feather name={active ? 'toggle-right' : 'toggle-left'} size={22} color={active ? PURPLE : '#94a3b8'} />
          <Text style={st.sub}>{active ? 'Active' : 'Off — not used for new payments'}</Text>
        </TouchableOpacity>
        {err ? <Note tone="error" text={err} /> : null}
      </View>
    </ModalShell>
  );
};

// ------------------------------------------------------------------ all split accounts of a gateway account
export const SplitAccountsModal = ({ account, onClose, canEdit }) => {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [form, setForm] = useState(null);
  const load = useCallback(async () => {
    if (!account) return;
    const res = await OneBssApi.getEbSplits(account.id);
    if (!res.ok || res.data?.success === false) { setErr(res.data?.message || 'Could not load the split accounts.'); setRows([]); return; }
    setErr('');
    setRows(res.data.accounts || []);
  }, [account]);
  useEffect(() => { setRows(null); load(); }, [load]);
  const del = async (r) => {
    const res = await OneBssApi.deleteEbSplitAccount(account.id, r.id);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not remove.'); return; }
    toast.success('Split account removed.');
    load();
  };
  const total = r2((rows || []).filter((r) => r.is_active).reduce((t, r) => t + Number(r.default_percent || 0), 0));
  return (
    <ModalShell visible={!!account} title="Split accounts" icon="git-branch" iconColor={PURPLE} onClose={() => onClose(true)} maxWidth={560}
      footer={(
        <>
          <Btn label="Close" kind="ghost" onPress={() => onClose(true)} />
          {canEdit ? <Btn label="Add Split Account" icon="plus" onPress={() => setForm({ account, row: null })} /> : null}
        </>
      )}>
      <View style={{ gap: 8 }}>
        <Text style={st.sub}>{account?.name}</Text>
        {err ? <Note tone="error" text={err} /> : null}
        {rows === null ? <ActivityIndicator color={PURPLE} /> : null}
        {rows && !rows.length && !err ? <Note text="No split accounts yet — the full payment goes to this Easebuzz account. Add the accounts from Easebuzz › Split Bank Details." /> : null}
        {rows && rows.length ? (
          <View style={st.table}>
            <View style={[st.tr, st.thRow]}>
              <Text style={[st.th, { flex: 1 }]}>Account label</Text>
              <Text style={[st.th, { width: 80, textAlign: 'right' }]}>Default %</Text>
              <Text style={[st.th, { width: 80, textAlign: 'right' }]}>Operators</Text>
              {canEdit ? <View style={{ width: 62 }} /> : null}
            </View>
            {rows.map((r) => (
              <View key={r.id} style={[st.tr, !r.is_active && { opacity: 0.5 }]}>
                <Text style={[st.td, { flex: 1, fontWeight: '700' }]} numberOfLines={2}>{r.label}{!r.is_active ? ' (off)' : ''}</Text>
                <Text style={[st.td, { width: 80, textAlign: 'right', fontWeight: '700' }]}>{Number(r.default_percent)} %</Text>
                <Text style={[st.td, { width: 80, textAlign: 'right' }]}>{r.used_by || 0}</Text>
                {canEdit ? (
                  <View style={{ width: 62, flexDirection: 'row', gap: 6, justifyContent: 'flex-end' }}>
                    <TouchableOpacity style={st.iconBtnSm} onPress={() => setForm({ account, row: r })} accessibilityLabel="Edit split account"><Feather name="edit-2" size={12} color={PURPLE} /></TouchableOpacity>
                    {!r.used_by ? <TouchableOpacity style={[st.iconBtnSm, { borderColor: '#fecaca' }]} onPress={() => del(r)} accessibilityLabel="Remove split account"><Feather name="trash-2" size={12} color="#dc2626" /></TouchableOpacity> : null}
                  </View>
                ) : null}
              </View>
            ))}
            <View style={[st.tr, { backgroundColor: '#f8fafc' }]}>
              <Text style={[st.td, { flex: 1, color: '#64748b' }]}>Default total (active)</Text>
              <Text style={[st.td, { width: 80, textAlign: 'right', fontWeight: '800', color: total === 100 ? '#047857' : '#b45309' }]}>{total} %</Text>
              <View style={{ width: 80 }} />
              {canEdit ? <View style={{ width: 62 }} /> : null}
            </View>
          </View>
        ) : null}
        {rows && rows.length && total !== 100 ? <Text style={[st.sub, { color: '#b45309' }]}>The defaults should add up to 100 %, or every operator needs its own split — otherwise its top-ups are refused.</Text> : null}
      </View>
      <SplitAccountForm target={form} onClose={(saved) => { setForm(null); if (saved) load(); }} />
    </ModalShell>
  );
};

// ------------------------------------------------------------------ on the account card
export const SplitAccountsSummary = ({ account, canEdit, version }) => {
  const [n, setN] = useState(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    const res = await OneBssApi.getEbSplits(account.id);
    setN(res.ok && res.data?.success !== false ? (res.data.accounts || []).filter((a) => a.is_active).length : null);
  }, [account.id]);
  useEffect(() => { load(); }, [load, version]);
  return (
    <View style={st.summary}>
      <Feather name="git-branch" size={13} color={PURPLE} />
      <Text style={st.summaryText}>Split accounts: {n === null ? '—' : n}</Text>
      <TouchableOpacity onPress={() => setOpen(true)} accessibilityLabel="Show all split accounts">
        <Text style={st.link}>{n ? 'Show all' : canEdit ? 'Add' : 'Show'}</Text>
      </TouchableOpacity>
      <SplitAccountsModal account={open ? account : null} canEdit={canEdit} onClose={() => { setOpen(false); load(); }} />
    </View>
  );
};

// ------------------------------------------------------------------ one operator's split
const SVC = [['internet', 'Internet'], ['iptv', 'IPTV'], ['ott', 'OTT']];

const SpendBox = ({ spend }) => {
  if (!spend) return null;
  const cols = [['d30', 'Last 30 days'], ['d90', 'Last 90 days']];
  const share = (k, svc) => (spend[k].total > 0 ? `${Math.round((spend[k][svc].amount / spend[k].total) * 100)}%` : '');
  return (
    <View style={st.spend}>
      <Text style={st.spendHead}>What this operator spent — successful recharges only</Text>
      <View style={st.table}>
        <View style={[st.tr, st.thRow]}>
          <Text style={[st.th, { flex: 1 }]}>Service</Text>
          {cols.map(([k, l]) => <Text key={k} style={[st.th, { width: 150, textAlign: 'right' }]}>{l}</Text>)}
        </View>
        {SVC.map(([svc, label]) => (
          <View key={svc} style={st.tr}>
            <Text style={[st.td, { flex: 1, fontWeight: '700' }]}>{label}</Text>
            {cols.map(([k]) => (
              <Text key={k} style={[st.td, { width: 150, textAlign: 'right' }]}>
                {inr(spend[k][svc].amount)} <Text style={st.muted}>· {spend[k][svc].count}{share(k, svc) ? ` · ${share(k, svc)}` : ''}</Text>
              </Text>
            ))}
          </View>
        ))}
        <View style={[st.tr, { backgroundColor: '#f8fafc' }]}>
          <Text style={[st.td, { flex: 1, fontWeight: '800' }]}>Total</Text>
          {cols.map(([k]) => <Text key={k} style={[st.td, { width: 150, textAlign: 'right', fontWeight: '800' }]}>{inr(spend[k].total)}</Text>)}
        </View>
      </View>
      <Text style={st.muted}>Amount · recharges · share of the total. A combo's Internet, IPTV and OTT parts are counted under each service.</Text>
    </View>
  );
};

export const OperatorSplitModal = ({ target, onClose, canEdit }) => {
  const { width } = useWindowDimensions();
  const [info, setInfo] = useState(null);
  const [on, setOn] = useState({});
  const [vals, setVals] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const accId = target?.account?.id;
  const opId = target?.operator?.partner_id || target?.operator?.id;
  useEffect(() => {
    if (!target) return;
    setInfo(null); setErr('');
    OneBssApi.getEbSplits(accId, opId).then((res) => {
      if (!res.ok || res.data?.success === false) { setErr(res.data?.message || 'Could not load the split.'); return; }
      setInfo(res.data);
      const o = {}; const v = {};
      (res.data.split?.shares || []).forEach((sh) => { o[sh.split_account_id] = true; v[sh.split_account_id] = String(Number(sh.percent)); });
      setOn(o); setVals(v);
    });
  }, [target, accId, opId]);
  const listed = (info?.accounts || []).filter((a) => a.is_active || on[a.id]);
  const chosen = listed.filter((a) => on[a.id]);
  const total = r2(chosen.reduce((t, a) => t + (Number(vals[a.id]) || 0), 0));
  const offChosen = chosen.some((a) => !a.is_active);
  const ok = chosen.length > 0 && Math.abs(total - 100) < 0.001 && chosen.every((a) => Number(vals[a.id]) > 0) && !offChosen;
  const ex = 1000;
  const save = async () => {
    setBusy(true);
    const res = await OneBssApi.saveEbOperatorSplit(accId, opId, chosen.map((a) => ({ split_account_id: a.id, percent: Number(vals[a.id]) })));
    setBusy(false);
    if (!res.ok || res.data?.success === false) { setErr(res.data?.message || 'Could not save the split.'); return; }
    toast.success('Split saved.');
    onClose(true);
  };
  const useDefault = async () => {
    setBusy(true);
    const res = await OneBssApi.clearEbOperatorSplit(accId, opId);
    setBusy(false);
    if (!res.ok || res.data?.success === false) { setErr(res.data?.message || 'Could not reset.'); return; }
    toast.success('This operator now uses the default %.');
    onClose(true);
  };
  const name = target?.operator?.company_name || target?.operator?.partner_name || '';
  return (
    <ModalShell visible={!!target} title="Easebuzz split for this operator" icon="git-branch" iconColor={PURPLE} onClose={() => onClose(false)} maxWidth={620} busy={busy}
      footer={(
        <>
          {info?.split?.source === 'operator' && canEdit ? <Btn label="Use default %" kind="ghost" onPress={useDefault} disabled={busy} /> : null}
          <Btn label="Close" kind="ghost" onPress={() => onClose(false)} disabled={busy} />
          {canEdit ? <Btn label={busy ? 'Saving…' : 'Save split'} icon="check" onPress={save} loading={busy} disabled={!ok || busy} /> : null}
        </>
      )}>
      <View style={{ gap: 10 }}>
        <Text style={st.sub}>{target?.account?.name}{name ? ` · ${name}` : ''}</Text>
        {err ? <Note tone="error" text={err} /> : null}
        {!info && !err ? <ActivityIndicator color={PURPLE} /> : null}
        {info ? <SpendBox spend={info.spend} /> : null}
        {info && !info.accounts?.length ? <Note text="This gateway account has no split accounts yet. Add them on Payment Gateways › the Easebuzz card › Split accounts." /> : null}
        {info && info.accounts?.length ? (
          <>
            <Text style={[st.sub, { color: info.split?.source === 'operator' ? PURPLE : '#64748b' }]}>
              {info.split?.source === 'operator' ? 'This operator has its own split.' : 'No split set for this operator — the default % applies. Choose the accounts and % and save to give it its own.'}
            </Text>
            {listed.map((a) => {
              const sel = !!on[a.id];
              return (
                <View key={a.id} style={[st.splitRow, sel && { borderColor: '#c4b5fd', backgroundColor: '#faf5ff' }]}>
                  <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }} disabled={!canEdit || busy}
                    onPress={() => { setErr(''); setOn((c) => ({ ...c, [a.id]: !c[a.id] })); if (!sel && !vals[a.id]) setVals((c) => ({ ...c, [a.id]: String(Number(a.default_percent) || '') })); }}>
                    <Feather name={sel ? 'check-square' : 'square'} size={17} color={sel ? PURPLE : '#94a3b8'} />
                    <View style={{ flexShrink: 1 }}>
                      <Text style={st.name} numberOfLines={2}>{a.label}{!a.is_active ? ' (off)' : ''}</Text>
                      <Text style={st.muted}>Default {Number(a.default_percent)} %</Text>
                    </View>
                  </TouchableOpacity>
                  <TextInput style={[st.splitInput, !sel && { opacity: 0.4 }]} value={sel ? (vals[a.id] ?? '') : ''} editable={sel && canEdit && !busy} keyboardType="decimal-pad" inputMode="decimal" placeholder="0"
                    onChangeText={(v) => { setErr(''); setVals((c) => ({ ...c, [a.id]: pctClean(v) })); }} accessibilityLabel={`${a.label} percent`} />
                  <Text style={st.sub}>%</Text>
                  {width >= 520 ? <Text style={[st.sub, { width: 84, textAlign: 'right' }]}>{sel ? inr(Math.floor(ex * (Number(vals[a.id]) || 0)) / 100) : '—'}</Text> : null}
                </View>
              );
            })}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={[st.name, { color: Math.abs(total - 100) < 0.001 ? '#047857' : '#b45309' }]}>Total {total} %{Math.abs(total - 100) < 0.001 ? '' : ' — must be 100 %'}</Text>
              <Text style={st.sub}>on a {inr(ex)} top-up</Text>
            </View>
            {offChosen ? <Note tone="error" text="A switched-off split account is ticked. Untick it or switch it on." /> : null}
            <Text style={st.muted}>Each payment sends these as rupee amounts that add up to the payment. The operator's wallet is credited the full amount, and operators never see this split.</Text>
          </>
        ) : null}
      </View>
    </ModalShell>
  );
};

const st = StyleSheet.create({
  sub: { fontSize: 12, color: '#64748b' },
  muted: { fontSize: 11, color: '#94a3b8', fontWeight: '500' },
  name: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  label: { fontSize: 12, fontWeight: '800', color: '#334155', marginBottom: 6 },
  hint: { fontSize: 11.5, color: '#64748b', marginTop: 4 },
  input: { height: 42, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', fontSize: 14, color: '#0f172a', backgroundColor: '#ffffff', outlineStyle: 'none' },
  activeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBtnSm: { width: 26, height: 26, borderRadius: 7, borderWidth: 1, borderColor: '#ddd6fe', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: '#ede9fe', backgroundColor: '#fdfcff' },
  summaryText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#334155' },
  link: { fontSize: 12.5, fontWeight: '800', color: PURPLE },
  table: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  thRow: { backgroundColor: '#f8fafc', borderTopWidth: 0 },
  th: { fontSize: 10.5, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { fontSize: 12.5, color: '#0f172a' },
  spend: { gap: 6, padding: 10, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
  spendHead: { fontSize: 12, fontWeight: '800', color: '#334155' },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  splitInput: { width: 70, height: 36, paddingHorizontal: 8, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1', textAlign: 'right', fontSize: 14, fontWeight: '700', color: '#0f172a', outlineStyle: 'none' },
});
