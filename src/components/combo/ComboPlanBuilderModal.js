import React, { useEffect, useMemo, useState } from 'react';
import { Modal, View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SearchSelect, TagPills } from '../internet/shared';
import { OneBssApi } from '../../services/oneBssApi';
import { toast } from '../toast/toast';

// New combo Plan with all its Sub plans in one form.
//   1. Type, Internet package (its 1 / 3 / 6 / 12 month packages become the Sub plans), the IPTV
//      pack and / or the OTT package.
//   2. Every Sub plan is a row: ticked or not, its price worked out from its parts (Internet +
//      IPTV x months + OTT of the same length) - the price can be changed.
//   3. Save creates the Plan and every ticked Sub plan (one combo each, the usual names).
// Props: visible, partner, options (combo_plan_options.php data), loading, hasAdmins,
//        onClose, onSaved(), onSingle() (the one-Sub-plan form instead)

const TYPES = [
  { id: 'iptv', label: 'Internet + IPTV', tags: ['internet', 'iptv'] },
  { id: 'ott', label: 'Internet + OTT', tags: ['internet', 'ott'] },
  { id: 'iptv_ott', label: 'Internet + IPTV + OTT', tags: ['internet', 'iptv', 'ott'] },
];
const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const money = (v) => `₹${r2(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monthsOf = (days) => Math.max(1, Math.round(Number(days || 30) / 30));
const durLabel = (days) => {
  const m = monthsOf(days);
  return Number(days) % 30 === 0 || Math.abs(Number(days) - m * 30) <= 5 ? `${m} Month${m === 1 ? '' : 's'}` : `${days} days`;
};

export const ComboPlanBuilderModal = ({ visible, partner, options, loading, hasAdmins = false, onClose, onSaved, onSingle }) => {
  const { width } = useWindowDimensions();
  const phone = width < 640;
  const [type, setType] = useState('iptv');
  const [inetPlan, setInetPlan] = useState('');
  const [dpo, setDpo] = useState('');
  const [ottPlan, setOttPlan] = useState('');
  const [planName, setPlanName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [rows, setRows] = useState({}); // sub_plan_id -> { on, price (typed) }
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!visible) return;
    setType('iptv'); setInetPlan(''); setDpo(''); setOttPlan(''); setPlanName(''); setNameTouched(false);
    setRows({}); setActive(true); setSaving(false); setResult(null);
  }, [visible]);

  const internet = Array.isArray(options?.internet) ? options.internet : [];
  const iptv = Array.isArray(options?.iptv) ? options.iptv : [];
  const ott = Array.isArray(options?.ott) ? options.ott : [];
  const needIptv = type !== 'ott';
  const needOtt = type !== 'iptv';

  const inetOpts = internet.map((p) => ({ value: String(p.plan_id), label: p.plan_name, sub: `${(p.subplans || []).length} package${(p.subplans || []).length === 1 ? '' : 's'}` }));
  // a DPO by its 30-day package (the combo's IPTV is that pack x months)
  const dpoOpts = useMemo(() => iptv.map((p) => {
    const s = (p.subplans || []).find((x) => Number(x.validity_days || x.validity || 30) <= 31) || (p.subplans || [])[0];
    if (!s) return null;
    const withFta = s.price_with_fta !== undefined && s.price_with_fta !== null ? Number(s.price_with_fta) : Number(s.price || 0) + Number(s.fta_price || 0);
    return { value: String(s.sub_plan_id), label: p.plan_name, sub: `${money(withFta)} / month${s.fta_price || options?.fta_in_dpo_price ? ' · with FTA' : ''}`, price: withFta, name: p.plan_name };
  }).filter(Boolean), [iptv, options]);
  const ottOpts = ott.map((p) => ({ value: String(p.plan_id ?? p.plan_name), label: p.plan_name, sub: (p.subplans || []).map((s) => s.duration).filter(Boolean).join(' · ') }));

  const selInet = internet.find((p) => String(p.plan_id) === String(inetPlan));
  const selDpo = dpoOpts.find((o) => o.value === String(dpo));
  const selOtt = ott.find((p) => String(p.plan_id ?? p.plan_name) === String(ottPlan));

  // Plan name: "<Internet> + <IPTV>" / "+ <OTT>" until typed
  useEffect(() => {
    if (nameTouched) return;
    const parts = [selInet?.plan_name, needIptv ? selDpo?.name : null, needOtt ? selOtt?.plan_name : null].filter(Boolean);
    setPlanName(parts.length >= 2 ? parts.join(' + ') : '');
  }, [selInet, selDpo, selOtt, needIptv, needOtt, nameTouched]);

  // one row per package of the chosen internet plan, shortest first
  const subRows = useMemo(() => {
    if (!selInet) return [];
    return (selInet.subplans || []).slice().sort((a, b) => Number(a.validity || 0) - Number(b.validity || 0)).map((s) => {
      const days = Number(s.validity || s.validity_days || 30);
      const months = monthsOf(days);
      const ottSub = needOtt && selOtt ? (selOtt.subplans || []).find((o) => monthsOf(o.validity_days) === months) : null;
      const parts = [{ k: 'Internet', v: Number(s.price || 0) }];
      if (needIptv && selDpo) parts.push({ k: months > 1 ? `IPTV (${months} × ${money(selDpo.price)})` : 'IPTV', v: selDpo.price * months });
      if (needOtt && ottSub) parts.push({ k: 'OTT', v: Number(ottSub.price || 0) });
      const missing = (needIptv && !selDpo) ? 'Choose the IPTV pack' : (needOtt && !selOtt) ? 'Choose the OTT package' : (needOtt && !ottSub) ? `No ${durLabel(days)} OTT package` : null;
      const used = Array.isArray(s.combo_ids) && s.combo_ids.length > 0;
      return { id: String(s.sub_plan_id), days, months, label: durLabel(days), internetName: s.sub_plan_name, parts, total: r2(parts.reduce((a, p) => a + p.v, 0)), ottSub, missing, used };
    });
  }, [selInet, selDpo, selOtt, needIptv, needOtt]);

  const rowState = (r) => rows[r.id] || { on: !r.missing, price: '' };
  const setRow = (r, patch) => setRows((o) => ({ ...o, [r.id]: { ...rowState(r), ...patch } }));
  const priceOf = (r) => {
    const t = rowState(r).price;
    return t === '' || Number.isNaN(Number(t)) ? r.total : r2(t);
  };
  const chosen = subRows.filter((r) => !r.missing && rowState(r).on);

  const save = async () => {
    if (!planName.trim()) { toast.error('Enter the Plan name.'); return; }
    if (!chosen.length) { toast.error('Tick at least one Sub plan.'); return; }
    const bad = chosen.find((r) => !(priceOf(r) > 0));
    if (bad) { toast.error(`Enter a price for ${bad.label}.`); return; }
    setSaving(true);
    const done = [];
    const failed = [];
    for (const r of chosen) {
      const price = priceOf(r);
      const payload = {
        partner_id: Number(partner?.partner_id || partner?.id),
        plan_name: planName.trim(),
        combo_name: `${planName.trim()}-${r.label}`,
        isub_plan_id: Number(r.id),
        ...(type === 'ott'
          ? { combo_type: 'ott', ottsub_plan_id: Number(r.ottSub?.sub_plan_id) }
          : type === 'iptv_ott'
            ? { combo_type: 'iptv_ott', iptvsub_plan_id: Number(dpo), ottsub_plan_id: Number(r.ottSub?.sub_plan_id) }
            : { iptvsub_plan_id: Number(dpo) }),
        price,
        is_active: active ? 1 : 0,
        ...(hasAdmins ? { sa_price: price, margins: {} } : {}),
      };
      // eslint-disable-next-line no-await-in-loop
      const res = await OneBssApi.createComboPlan(payload);
      if (res.ok !== false && res.data?.success !== false) done.push(r.label);
      else failed.push({ label: r.label, message: res.data?.message || 'Could not save' });
    }
    setSaving(false);
    if (!failed.length) {
      toast.success(`${planName.trim()}: ${done.length} sub plan${done.length === 1 ? '' : 's'} created.`);
      onSaved && onSaved();
      onClose && onClose();
    } else {
      setResult({ done, failed });
      if (done.length) onSaved && onSaved();
    }
  };

  if (!visible) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => !saving && onClose && onClose()}>
      <View style={st.overlay}>
        <View style={[st.card, phone && st.cardPhone]}>
          <View style={st.head}>
            <View style={st.headIcon}><Feather name="layers" size={18} color="#db2777" /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.title}>New Combo Plan</Text>
              <Text style={st.subtitle} numberOfLines={1}>The Plan and all its Sub plans in one go · {partner?.partner_name || ''}</Text>
            </View>
            <TouchableOpacity onPress={() => !saving && onClose && onClose()} accessibilityLabel="Close"><Feather name="x" size={20} color="#64748b" /></TouchableOpacity>
          </View>

          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingBottom: 6 }} keyboardShouldPersistTaps="handled">
            {loading ? (
              <View style={{ padding: 30, alignItems: 'center' }}><ActivityIndicator color="#db2777" /></View>
            ) : (
              <>
                <Text style={st.lbl}>TYPE</Text>
                <View style={st.typeRow}>
                  {TYPES.map((t) => (
                    <TouchableOpacity key={t.id} style={[st.typeBtn, type === t.id && st.typeOn]} onPress={() => { setType(t.id); setRows({}); }}>
                      <Text style={[st.typeText, type === t.id && { color: '#9d174d' }]}>{t.label}</Text>
                      <TagPills tags={t.tags} />
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={[st.grid, phone && { flexDirection: 'column' }]}>
                  <View style={st.cell}>
                    <Text style={st.lbl}>INTERNET PACKAGE</Text>
                    <SearchSelect value={inetPlan} options={inetOpts} onChange={(v) => { setInetPlan(String(v)); setRows({}); }} placeholder={internet.length ? 'Choose the internet package…' : 'No internet packages mapped'} accent="#db2777" />
                  </View>
                  {needIptv ? (
                    <View style={st.cell}>
                      <Text style={st.lbl}>IPTV PACK (DPO)</Text>
                      <SearchSelect value={dpo} options={dpoOpts} onChange={(v) => setDpo(String(v))} placeholder={dpoOpts.length ? 'Choose the IPTV pack…' : 'No IPTV packs mapped'} accent="#db2777" />
                    </View>
                  ) : null}
                  {needOtt ? (
                    <View style={st.cell}>
                      <Text style={st.lbl}>OTT PACKAGE</Text>
                      <SearchSelect value={ottPlan} options={ottOpts} onChange={(v) => { setOttPlan(String(v)); setRows({}); }} placeholder={ottOpts.length ? 'Choose the OTT package…' : 'No OTT packages mapped'} accent="#db2777" />
                    </View>
                  ) : null}
                </View>

                <Text style={st.lbl}>PLAN NAME</Text>
                <TextInput
                  style={st.input}
                  value={planName}
                  onChangeText={(v) => { setPlanName(v); setNameTouched(true); }}
                  placeholder="e.g. POL_HomeFi-30M + TELUGU SD"
                  placeholderTextColor="#94a3b8"
                />

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }}>
                  <Text style={[st.lbl, { marginTop: 0 }]}>SUB PLANS {subRows.length ? `(${chosen.length} of ${subRows.length})` : ''}</Text>
                  <TouchableOpacity style={st.activeBtn} onPress={() => setActive((v) => !v)}>
                    <Feather name={active ? 'toggle-right' : 'toggle-left'} size={18} color={active ? '#059669' : '#94a3b8'} />
                    <Text style={[st.small, { color: active ? '#059669' : '#64748b', fontWeight: '700' }]}>{active ? 'Plan on' : 'Plan off'}</Text>
                  </TouchableOpacity>
                </View>
                {!selInet ? (
                  <View style={st.emptyRows}><Text style={st.small}>Choose the internet package: each of its packages (1, 3, 6, 12 months…) becomes a Sub plan.</Text></View>
                ) : subRows.map((r) => {
                  const s = rowState(r);
                  const on = s.on && !r.missing;
                  return (
                    <View key={r.id} style={[st.row, !on && st.rowOff]}>
                      <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }} disabled={!!r.missing} onPress={() => setRow(r, { on: !s.on })}>
                        <Feather name={on ? 'check-square' : 'square'} size={18} color={r.missing ? '#cbd5e1' : on ? '#db2777' : '#94a3b8'} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={st.rowTitle}>{r.label} <Text style={st.small}>· {r.days} days</Text></Text>
                          <Text style={st.small} numberOfLines={2}>
                            {r.missing || r.parts.map((p) => `${p.k} ${money(p.v)}`).join(' + ')}
                            {r.used ? '  · this internet package is already in a combo' : ''}
                          </Text>
                        </View>
                      </TouchableOpacity>
                      {r.missing ? null : (
                        <View style={{ alignItems: 'flex-end' }}>
                          <View style={[st.priceBox, !on && { opacity: 0.5 }]}>
                            <Text style={st.rupee}>₹</Text>
                            <TextInput
                              style={st.priceInput}
                              value={s.price === '' ? r.total.toFixed(2) : s.price}
                              onChangeText={(v) => setRow(r, { price: v.replace(/[^\d.]/g, '') })}
                              keyboardType="decimal-pad"
                              editable={on}
                              selectTextOnFocus
                            />
                          </View>
                          {s.price !== '' && r2(s.price) !== r.total ? <Text style={[st.small, { color: '#b45309' }]}>parts {money(r.total)}</Text> : null}
                        </View>
                      )}
                    </View>
                  );
                })}
                {hasAdmins ? <Text style={[st.small, { marginTop: 8 }]}>Margins for the levels above are set on Packages › Combo.</Text> : null}

                {result ? (
                  <View style={st.result}>
                    {result.done.length ? <Text style={[st.small, { color: '#047857', fontWeight: '700' }]}>Created: {result.done.join(', ')}</Text> : null}
                    {result.failed.map((f) => <Text key={f.label} style={[st.small, { color: '#b91c1c' }]}>{f.label}: {f.message}</Text>)}
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>

          <View style={[st.footer, phone && { flexDirection: 'column-reverse', alignItems: 'stretch' }]}>
            {onSingle ? (
              <TouchableOpacity onPress={onSingle} disabled={saving} style={{ marginRight: 'auto', paddingVertical: 8 }}>
                <Text style={[st.small, { color: '#db2777', fontWeight: '700' }]}>One Sub plan with discounts…</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={[st.btn, st.btnGhost]} onPress={() => onClose && onClose()} disabled={saving}><Text style={st.btnGhostText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity style={[st.btn, st.btnMain, (!chosen.length || saving) && { opacity: 0.55 }]} onPress={save} disabled={!chosen.length || saving}>
              {saving ? <ActivityIndicator size="small" color="#ffffff" /> : <Feather name="check" size={15} color="#ffffff" />}
              <Text style={st.btnMainText}>{chosen.length ? `Create Plan + ${chosen.length} sub plan${chosen.length === 1 ? '' : 's'}` : 'Create Plan'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const st = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 720, maxHeight: '92%', backgroundColor: '#ffffff', borderRadius: 16, padding: 22, borderWidth: 1, borderColor: '#e2e8f0' },
  cardPhone: { padding: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  headIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: '#fce7f3', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  subtitle: { fontSize: 12, color: '#64748b' },
  lbl: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginTop: 14, marginBottom: 6 },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeBtn: { flexGrow: 1, minWidth: 180, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 12, gap: 5 },
  typeOn: { borderColor: '#f9a8d4', backgroundColor: '#fdf2f8' },
  typeText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  grid: { flexDirection: 'row', gap: 12 },
  cell: { flex: 1, minWidth: 0 },
  input: { height: 42, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 12, fontSize: 14, color: '#0f172a', outlineStyle: 'none' },
  emptyRows: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#e2e8f0', borderRadius: 10, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#fbcfe8', backgroundColor: '#fffafd', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8 },
  rowOff: { borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  rowTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, color: '#64748b' },
  priceBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, paddingHorizontal: 8, height: 36, width: 120, backgroundColor: '#ffffff' },
  rupee: { fontSize: 13, color: '#64748b', marginRight: 4 },
  priceInput: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '700', color: '#0f172a', textAlign: 'right', outlineStyle: 'none' },
  activeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  result: { marginTop: 10, padding: 10, borderRadius: 8, backgroundColor: '#f8fafc', gap: 4 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 14, borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingTop: 14 },
  btn: { height: 40, paddingHorizontal: 16, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnGhost: { borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  btnGhostText: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  btnMain: { backgroundColor: '#db2777' },
  btnMainText: { fontSize: 14, fontWeight: '700', color: '#ffffff' },
});

export default ComboPlanBuilderModal;
