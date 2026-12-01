import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SearchSelect, TagPills } from '../internet/shared';
import { OneBssApi } from '../../services/oneBssApi';
import { toast } from '../toast/toast';

// New combo Plan with all its Sub plans - a page (Combo Plans > New Plan).
//   1. Type, the internet package (its 1 / 3 / 6 / 12 month packages become the Sub plans),
//      the IPTV pack and / or the OTT package, the Plan name.
//   2. Sub plans: one row each - ticked or not, each part's price and a discount on each part;
//      price = parts - discounts (the server works it out the same way and splits the wallet by it).
//      "Same discount for every sub plan" fills all rows at once.
//   3. Create: the Plan + every ticked Sub plan (one combo each, the usual names).
// Props: partner, options (combo_plan_options.php data), loading, onBack, onSaved(), onSingle()

const TYPES = [
  { id: 'iptv', label: 'Internet + IPTV', tags: ['internet', 'iptv'] },
  { id: 'ott', label: 'Internet + OTT', tags: ['internet', 'ott'] },
  { id: 'iptv_ott', label: 'Internet + IPTV + OTT', tags: ['internet', 'iptv', 'ott'] },
];
const ACCENT = '#db2777';
const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const money = (v) => `₹${r2(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monthsOf = (days) => Math.max(1, Math.round(Number(days || 30) / 30));
const durLabel = (days) => {
  const m = monthsOf(days);
  return Math.abs(Number(days) - m * 30) <= 5 ? `${m} Month${m === 1 ? '' : 's'}` : `${days} days`;
};
const num = (v) => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? 0 : Number(v));
const clean = (v) => String(v).replace(/[^\d.]/g, '');

export const ComboPlanBuilderPage = ({ partner, options, loading, onBack, onSaved, onSingle }) => {
  const { width } = useWindowDimensions();
  const phone = width < 760;
  const [type, setType] = useState('iptv');
  const [inetPlan, setInetPlan] = useState('');
  const [dpo, setDpo] = useState('');
  const [ottPlan, setOttPlan] = useState('');
  const [planName, setPlanName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [rows, setRows] = useState({}); // sub_plan_id -> { on, d: { internet, iptv, ott } }
  const [allDisc, setAllDisc] = useState({ internet: '', iptv: '', ott: '' });
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);

  const internet = Array.isArray(options?.internet) ? options.internet : [];
  const iptv = Array.isArray(options?.iptv) ? options.iptv : [];
  const ott = Array.isArray(options?.ott) ? options.ott : [];
  const needIptv = type !== 'ott';
  const needOtt = type !== 'iptv';
  const partKeys = ['internet', ...(needIptv ? ['iptv'] : []), ...(needOtt ? ['ott'] : [])];
  const partName = { internet: 'Internet', iptv: 'IPTV', ott: 'OTT' };

  const inetOpts = internet.map((p) => ({ value: String(p.plan_id), label: p.plan_name, sub: `${(p.subplans || []).length} package${(p.subplans || []).length === 1 ? '' : 's'}` }));
  // a DPO by its 30-day package (the combo's IPTV = that pack x months, FTA included)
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
      const parts = { internet: r2(s.price) };
      if (needIptv && selDpo) parts.iptv = r2(selDpo.price * months);
      if (needOtt && ottSub) parts.ott = r2(ottSub.price);
      const missing = (needIptv && !selDpo) ? 'Choose the IPTV pack' : (needOtt && !selOtt) ? 'Choose the OTT package' : (needOtt && !ottSub) ? `No ${durLabel(days)} OTT package` : null;
      const used = Array.isArray(s.combo_ids) && s.combo_ids.length > 0;
      return { id: String(s.sub_plan_id), days, months, label: durLabel(days), parts, ottSub, missing, used };
    });
  }, [selInet, selDpo, selOtt, needIptv, needOtt]);

  const rowState = (r) => rows[r.id] || { on: !r.missing, d: {} };
  const setRow = (r, patch) => setRows((o) => ({ ...o, [r.id]: { ...rowState(r), ...patch } }));
  const setDisc = (r, k, v) => setRow(r, { d: { ...rowState(r).d, [k]: clean(v) } });
  const partsTotal = (r) => r2(partKeys.reduce((a, k) => a + num(r.parts[k]), 0));
  const discTotal = (r) => r2(partKeys.reduce((a, k) => a + num(rowState(r).d[k]), 0));
  const priceOf = (r) => r2(partsTotal(r) - discTotal(r));
  const chosen = subRows.filter((r) => !r.missing && rowState(r).on);
  // the discount is typed for the shortest Sub plan; a longer one gets it x its months / that one's
  // (1 Month 10 -> 3 Months 30, 6 Months 60; typed on 6 Months 60 -> 12 Months 120)
  const baseRow = subRows.find((r) => !r.missing) || subRows[0] || null;
  const applyAll = () => {
    if (!baseRow) return;
    const next = { ...rows };
    subRows.forEach((r) => {
      const cur = rowState(r);
      const d = { ...cur.d };
      partKeys.forEach((k) => {
        if (allDisc[k] === '') return;
        const v = r2(num(allDisc[k]) * (r.months / baseRow.months));
        d[k] = v ? String(v) : '';
      });
      next[r.id] = { ...cur, d };
    });
    setRows(next);
  };

  const save = async () => {
    if (!planName.trim()) { toast.error('Enter the Plan name.'); return; }
    if (!chosen.length) { toast.error('Tick at least one Sub plan.'); return; }
    const over = chosen.find((r) => partKeys.some((k) => num(rowState(r).d[k]) > num(r.parts[k])) || !(priceOf(r) > 0));
    if (over) { toast.error(`${over.label}: a discount is more than its part's price.`); return; }
    setSaving(true);
    const done = [];
    const failed = [];
    for (const r of chosen) {
      const d = rowState(r).d;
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
        price: priceOf(r),
        is_active: active ? 1 : 0,
        // the server makes the price (parts - discounts) and the wallet split from these
        discounts: Object.fromEntries(partKeys.map((k) => [k, num(d[k])])),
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
    } else {
      setResult({ done, failed });
      if (done.length) toast.info(`${done.length} created, ${failed.length} not - see below.`);
    }
  };

  const discInput = (value, onChange, disabled, placeholder = '0') => (
    <View style={[st.discBox, disabled && { opacity: 0.5 }]}>
      <Text style={st.minus}>−₹</Text>
      <TextInput style={st.discInput} value={value} onChangeText={onChange} editable={!disabled} keyboardType="decimal-pad" placeholder={placeholder} placeholderTextColor="#cbd5e1" selectTextOnFocus />
    </View>
  );

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: phone ? 12 : 24, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <View style={st.top}>
        <TouchableOpacity style={st.back} onPress={onBack} disabled={saving}>
          <Feather name="arrow-left" size={16} color="#0f172a" />
          <Text style={st.backText}>Back</Text>
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.title}>New Combo Plan</Text>
          <Text style={st.subtitle} numberOfLines={1}>The Plan and all its Sub plans, with their discounts · {partner?.partner_name || ''}</Text>
        </View>
      </View>

      {loading ? (
        <View style={[st.card, { alignItems: 'center', padding: 40 }]}><ActivityIndicator color={ACCENT} /></View>
      ) : (
        <>
          <View style={st.card}>
            <Text style={st.section}>1. PLAN</Text>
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
              <View style={phone ? st.cellPhone : st.cell}>
                <Text style={st.lbl}>INTERNET PACKAGE</Text>
                <SearchSelect value={inetPlan} options={inetOpts} onChange={(v) => { setInetPlan(String(v)); setRows({}); }} placeholder={internet.length ? 'Choose the internet package…' : 'No internet packages mapped'} accent={ACCENT} />
              </View>
              {needIptv ? (
                <View style={phone ? st.cellPhone : st.cell}>
                  <Text style={st.lbl}>IPTV PACK (DPO)</Text>
                  <SearchSelect value={dpo} options={dpoOpts} onChange={(v) => setDpo(String(v))} placeholder={dpoOpts.length ? 'Choose the IPTV pack…' : 'No IPTV packs mapped'} accent={ACCENT} />
                </View>
              ) : null}
              {needOtt ? (
                <View style={phone ? st.cellPhone : st.cell}>
                  <Text style={st.lbl}>OTT PACKAGE</Text>
                  <SearchSelect value={ottPlan} options={ottOpts} onChange={(v) => { setOttPlan(String(v)); setRows({}); }} placeholder={ottOpts.length ? 'Choose the OTT package…' : 'No OTT packages mapped'} accent={ACCENT} />
                </View>
              ) : null}
            </View>
            <View style={[st.grid, phone && { flexDirection: 'column' }]}>
              <View style={phone ? st.cellPhone : [st.cell, { flex: 2 }]}>
                <Text style={st.lbl}>PLAN NAME</Text>
                <TextInput style={st.input} value={planName} onChangeText={(v) => { setPlanName(v); setNameTouched(true); }} placeholder="e.g. POL_HomeFi-30M + TELUGU SD" placeholderTextColor="#94a3b8" />
              </View>
              <View style={phone ? st.cellPhone : st.cell}>
                <Text style={st.lbl}>STATUS</Text>
                <TouchableOpacity style={[st.input, { flexDirection: 'row', alignItems: 'center', gap: 8 }]} onPress={() => setActive((v) => !v)}>
                  <Feather name={active ? 'toggle-right' : 'toggle-left'} size={20} color={active ? '#059669' : '#94a3b8'} />
                  <Text style={{ fontSize: 14, fontWeight: '700', color: active ? '#059669' : '#64748b' }}>{active ? 'On - operators can sell it' : 'Off'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          <View style={st.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <Text style={st.section}>2. SUB PLANS {subRows.length ? `· ${chosen.length} of ${subRows.length} ticked` : ''}</Text>
            </View>
            {!selInet ? (
              <View style={st.emptyRows}><Text style={st.small}>Choose the internet package: each of its packages (1, 3, 6, 12 months…) becomes a Sub plan.</Text></View>
            ) : (
              <>
                {/* the same discount on every sub plan */}
                <View style={st.allRow}>
                  <View style={{ marginRight: 'auto', flexShrink: 1 }}>
                    <Text style={[st.small, { fontWeight: '700', color: '#334155' }]}>Discount for {baseRow ? baseRow.label : 'the shortest sub plan'}</Text>
                    <Text style={st.tiny}>Longer sub plans get it × their months{baseRow && baseRow.months > 1 ? ` ÷ ${baseRow.months}` : ''}.</Text>
                  </View>
                  {partKeys.map((k) => (
                    <View key={k} style={{ alignItems: 'flex-start' }}>
                      <Text style={st.tiny}>{partName[k]}</Text>
                      {discInput(allDisc[k], (v) => setAllDisc((o) => ({ ...o, [k]: clean(v) })), false, '')}
                    </View>
                  ))}
                  <TouchableOpacity style={st.applyBtn} onPress={applyAll}>
                    <Text style={st.applyText}>Apply to all</Text>
                  </TouchableOpacity>
                </View>

                {!phone ? (
                  <View style={[st.tr, st.thRow]}>
                    <Text style={[st.th, { width: 30 }]} />
                    <Text style={[st.th, { flex: 1.2 }]}>Sub plan</Text>
                    {partKeys.map((k) => <Text key={k} style={[st.th, { flex: 1.5 }]}>{partName[k]} · discount</Text>)}
                    <Text style={[st.th, { flex: 1, textAlign: 'right' }]}>Price</Text>
                  </View>
                ) : null}
                {subRows.map((r) => {
                  const s = rowState(r);
                  const on = s.on && !r.missing;
                  const check = (
                    <TouchableOpacity style={{ width: 30 }} disabled={!!r.missing} onPress={() => setRow(r, { on: !s.on })} accessibilityLabel={`Include ${r.label}`}>
                      <Feather name={on ? 'check-square' : 'square'} size={18} color={r.missing ? '#cbd5e1' : on ? ACCENT : '#94a3b8'} />
                    </TouchableOpacity>
                  );
                  const title = (
                    <View style={{ flex: 1.2, minWidth: 0 }}>
                      <Text style={st.rowTitle}>{r.label}</Text>
                      <Text style={st.small}>{r.days} days{r.used ? ' · already in a combo' : ''}</Text>
                      {r.missing ? <Text style={[st.small, { color: '#b45309' }]}>{r.missing}</Text> : null}
                    </View>
                  );
                  const partCell = (k) => (
                    <View key={k} style={[{ flex: 1.5, gap: 4 }, phone && { flex: undefined }]}>
                      <Text style={st.partPrice}>
                        {phone ? `${partName[k]} ` : ''}{r.parts[k] !== undefined ? money(r.parts[k]) : '—'}
                        {k === 'iptv' && r.months > 1 && selDpo ? <Text style={st.tiny}>  ({r.months} × {money(selDpo.price)})</Text> : null}
                      </Text>
                      {r.parts[k] !== undefined ? discInput(s.d[k] || '', (v) => setDisc(r, k, v), !on) : null}
                    </View>
                  );
                  const priceCell = (
                    <View style={[{ flex: 1, alignItems: 'flex-end' }, phone && { alignItems: 'flex-start' }]}>
                      <Text style={[st.price, !on && { color: '#94a3b8' }]}>{r.missing ? '—' : money(priceOf(r))}</Text>
                      {!r.missing && discTotal(r) > 0 ? <Text style={[st.tiny, { color: '#b45309' }]}>parts {money(partsTotal(r))} − {money(discTotal(r))}</Text> : null}
                    </View>
                  );
                  return phone ? (
                    <View key={r.id} style={[st.mRow, !on && st.rowOff]}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>{check}{title}{priceCell}</View>
                      {!r.missing ? <View style={{ gap: 8, marginTop: 8, paddingLeft: 30 }}>{partKeys.map(partCell)}</View> : null}
                    </View>
                  ) : (
                    <View key={r.id} style={[st.tr, !on && st.rowOff]}>
                      {check}
                      {title}
                      {partKeys.map(partCell)}
                      {priceCell}
                    </View>
                  );
                })}
              </>
            )}
            {result ? (
              <View style={st.result}>
                {result.done.length ? <Text style={[st.small, { color: '#047857', fontWeight: '700' }]}>Created: {result.done.join(', ')}</Text> : null}
                {result.failed.map((f) => <Text key={f.label} style={[st.small, { color: '#b91c1c' }]}>{f.label}: {f.message}</Text>)}
              </View>
            ) : null}
          </View>

          <View style={[st.footer, phone && { flexDirection: 'column-reverse', alignItems: 'stretch' }]}>
            {onSingle ? (
              <TouchableOpacity onPress={onSingle} disabled={saving} style={{ marginRight: 'auto', paddingVertical: 8 }}>
                <Text style={[st.small, { color: ACCENT, fontWeight: '700' }]}>Add one Sub plan by hand…</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={[st.btn, st.btnGhost]} onPress={onBack} disabled={saving}><Text style={st.btnGhostText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity style={[st.btn, st.btnMain, (!chosen.length || saving) && { opacity: 0.55 }]} onPress={save} disabled={!chosen.length || saving}>
              {saving ? <ActivityIndicator size="small" color="#ffffff" /> : <Feather name="check" size={15} color="#ffffff" />}
              <Text style={st.btnMainText}>{chosen.length ? `Create Plan + ${chosen.length} sub plan${chosen.length === 1 ? '' : 's'}` : 'Create Plan'}</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </ScrollView>
  );
};

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 9, backgroundColor: '#f1f5f9' },
  backText: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  title: { fontSize: 22, fontWeight: '800', color: '#0f172a' },
  subtitle: { fontSize: 13, color: '#64748b', marginTop: 2 },
  card: { backgroundColor: '#ffffff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', padding: 18, marginBottom: 14 },
  section: { fontSize: 13, fontWeight: '800', color: ACCENT, letterSpacing: 0.6 },
  lbl: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginTop: 14, marginBottom: 6 },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeBtn: { flexGrow: 1, minWidth: 180, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 12, gap: 5 },
  typeOn: { borderColor: '#f9a8d4', backgroundColor: '#fdf2f8' },
  typeText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  grid: { flexDirection: 'row', gap: 12 },
  cell: { flex: 1, minWidth: 0 },
  cellPhone: { width: '100%' },
  input: { height: 44, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 12, fontSize: 14, color: '#0f172a', outlineStyle: 'none' },
  emptyRows: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#e2e8f0', borderRadius: 10, padding: 14, marginTop: 12 },
  allRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 10, backgroundColor: '#fdf2f8', borderRadius: 10, padding: 12, marginTop: 12, marginBottom: 6 },
  applyBtn: { height: 36, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: '#f9a8d4', backgroundColor: '#ffffff', justifyContent: 'center' },
  applyText: { fontSize: 13, fontWeight: '700', color: '#9d174d' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  thRow: { paddingVertical: 8, borderBottomColor: '#e2e8f0' },
  th: { fontSize: 11, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  mRow: { borderWidth: 1, borderColor: '#fbcfe8', borderRadius: 10, padding: 12, marginTop: 8 },
  rowOff: { backgroundColor: '#f8fafc' },
  rowTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  partPrice: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  price: { fontSize: 16, fontWeight: '800', color: ACCENT },
  small: { fontSize: 12, color: '#64748b' },
  tiny: { fontSize: 11, color: '#64748b', fontWeight: '500' },
  discBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, paddingHorizontal: 8, height: 34, width: 120, backgroundColor: '#ffffff' },
  minus: { fontSize: 12, color: '#b45309', fontWeight: '700', marginRight: 4 },
  discInput: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '700', color: '#0f172a', textAlign: 'right', outlineStyle: 'none' },
  result: { marginTop: 10, padding: 10, borderRadius: 8, backgroundColor: '#f8fafc', gap: 4 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  btn: { height: 42, paddingHorizontal: 18, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnGhost: { borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  btnGhostText: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  btnMain: { backgroundColor: ACCENT },
  btnMainText: { fontSize: 14, fontWeight: '700', color: '#ffffff' },
});

export default ComboPlanBuilderPage;
