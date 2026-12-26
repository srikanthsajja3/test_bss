import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { toast } from '../toast/toast';

// Operator > Plans & Setup > Bill Cycle (bill_cycle.php). The client sets the same on RADIUS
// (OneBSS can't read or change RADIUS partners); here it decides:
//   - whether Add Customer offers a bill cycle, and which dates
//   - how an EXPIRED bill-cycle customer is charged: the entire month (default) or pro-rated
const ordinal = (d) => {
  const n = Number(d);
  const t = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return `${n}${t}`;
};
const ACCENT = '#2563eb';
// 1st-28th only: every month has them (29th-31st would move in February)
export const BC_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
export { ordinal as bcOrdinal };

/** On / off switch. */
export const BcToggle = ({ value, onChange, disabled, color = ACCENT }) => (
  <TouchableOpacity disabled={disabled} onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: !!value }}
    style={[s.switch, { backgroundColor: value ? color : '#cbd5e1', alignItems: value ? 'flex-end' : 'flex-start', opacity: disabled ? 0.5 : 1 }]}>
    <View style={s.knob} />
  </TouchableOpacity>
);

/**
 * The operator's bill cycle fields: on / off, dates (1st-28th), entire month / pro-rated.
 * value = { enabled, days: [..], mode }; onChange(next). Used by the tile below and the Add Operator forms.
 */
export const BillCycleForm = ({ value, onChange, disabled = false }) => {
  const v = value || { enabled: false, days: [], mode: 'entire' };
  const set = (patch) => onChange({ ...v, ...patch });
  const toggleDay = (d) => set({ days: v.days.includes(d) ? v.days.filter((x) => x !== d) : [...v.days, d].sort((a, b) => a - b) });
  return (
    <View style={{ gap: 14 }}>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>Bill cycle for this operator</Text>
          <Text style={s.help}>Add Customer offers a bill cycle date only when this is on.</Text>
        </View>
        <BcToggle value={!!v.enabled} disabled={disabled} onChange={(on) => set({ enabled: on })} />
      </View>
      {v.enabled ? (
        <>
          <View>
            <Text style={s.label}>Dates ({v.days.length} chosen)</Text>
            <View style={s.days}>
              {BC_DAYS.map((d) => {
                const on = v.days.includes(d);
                return (
                  <TouchableOpacity key={d} disabled={disabled} onPress={() => toggleDay(d)} style={[s.day, on && s.dayOn]}>
                    <Text style={[s.dayText, on && { color: '#fff' }]}>{ordinal(d)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <View>
            <Text style={s.label}>Expired customers are charged</Text>
            <View style={s.modeRow}>
              {[['entire', 'Entire month', 'The full plan price, up to the cycle date'], ['prorated', 'Pro-rated', 'Price ÷ 30 × days to the cycle date']].map(([k, l, h]) => {
                const on = v.mode === k;
                return (
                  <TouchableOpacity key={k} disabled={disabled} onPress={() => set({ mode: k })} style={[s.mode, on && s.modeOn]}>
                    <Feather name={on ? 'check-circle' : 'circle'} size={15} color={on ? ACCENT : '#94a3b8'} />
                    <View style={{ flex: 1 }}>
                      <Text style={[s.modeTitle, on && { color: ACCENT }]}>{l}</Text>
                      <Text style={s.help}>{h}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <View style={s.warn}>
            <Feather name="alert-triangle" size={14} color="#b45309" />
            <Text style={s.warnText}>Make the same settings on RADIUS for this partner. OneBSS can't read or change RADIUS partners, and the charge here must match RADIUS's invoice.</Text>
          </View>
        </>
      ) : null}
    </View>
  );
};

export const BillCycleTile = ({ partner, tileStyle, iconStyle, labelStyle, hintStyle }) => {
  const pid = partner?.partner_id || partner?.id;
  const [st, setSt] = useState(null); // server answer | { error }
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ enabled: false, days: [], mode: 'entire' });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await OneBssApi.getBillCycle(pid);
    if (res.ok && res.data?.success) setSt(res.data);
    else setSt({ error: res.data?.message || 'Not available' });
  };
  useEffect(() => { setSt(null); if (pid) load(); }, [pid]); // eslint-disable-line react-hooks/exhaustive-deps

  const openForm = () => {
    if (!st || st.error) return;
    setForm({ enabled: !!st.enabled, days: (st.days || []).map(Number).filter((d) => d <= 28), mode: st.mode === 'prorated' ? 'prorated' : 'entire' });
    setOpen(true);
  };
  const save = async () => {
    if (form.enabled && !form.days.length) { toast.warn('Choose at least one bill cycle date.'); return; }
    setBusy(true);
    const res = await OneBssApi.saveBillCycle(pid, form.enabled, form.days, form.mode);
    setBusy(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not save the bill cycle.'); return; }
    setSt(res.data);
    setOpen(false);
    toast.success(res.data.message || 'Saved');
  };

  const hint = !st ? 'Loading…' : st.error ? st.error : !st.ready ? 'Run the bill cycle migration'
    : st.enabled ? `On · ${(st.days || []).map(ordinal).join(', ')} · ${st.mode === 'prorated' ? 'Pro-rated' : 'Entire month'}` : 'Off';
  const canEdit = !!st?.can_edit && !!st?.ready;

  return (
    <>
      <TouchableOpacity style={tileStyle} onPress={openForm} disabled={!st || !!st.error}>
        <View style={[iconStyle, { backgroundColor: `${ACCENT}18` }]}><Feather name="calendar" size={16} color={ACCENT} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={labelStyle}>Bill Cycle</Text>
          <Text style={hintStyle} numberOfLines={1}>{hint}</Text>
        </View>
        {!st ? <ActivityIndicator size="small" color={ACCENT} /> : <Feather name="chevron-right" size={16} color="#94a3b8" />}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => !busy && setOpen(false)}>
        <View style={s.backdrop}>
          <View style={s.card}>
            <View style={s.head}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={s.headIcon}><Feather name="calendar" size={18} color={ACCENT} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.title}>Bill Cycle</Text>
                  <Text style={s.sub} numberOfLines={1}>{partner?.partner_name || partner?.company_name} (#{pid})</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => !busy && setOpen(false)}><Feather name="x" size={20} color="#64748b" /></TouchableOpacity>
            </View>
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 14 }}>
              <BillCycleForm value={form} onChange={setForm} disabled={!canEdit} />
              {st?.updated_at ? <Text style={s.help}>Last changed {String(st.updated_at).slice(0, 16)}{st.updated_by ? ` by ${st.updated_by}` : ''}</Text> : null}
            </ScrollView>
            <View style={s.foot}>
              <TouchableOpacity onPress={() => setOpen(false)} disabled={busy} style={s.btnGhost}><Text style={s.btnGhostText}>{canEdit ? 'Cancel' : 'Close'}</Text></TouchableOpacity>
              {canEdit ? (
                <TouchableOpacity onPress={save} disabled={busy} style={[s.btn, busy && { opacity: 0.6 }]}>
                  {busy ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={14} color="#fff" />}
                  <Text style={s.btnText}>Save</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 560, maxHeight: '100%', flexShrink: 1, backgroundColor: '#fff', borderRadius: 16, padding: 20, gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: `${ACCENT}18`, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { fontSize: 13, fontWeight: '700', color: '#0f172a', marginBottom: 6 },
  help: { fontSize: 11.5, color: '#64748b', marginTop: 4, lineHeight: 16 },
  switch: { width: 42, height: 24, borderRadius: 12, padding: 2 },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  day: { width: 52, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1', alignItems: 'center', backgroundColor: '#fff' },
  dayOn: { backgroundColor: ACCENT, borderColor: ACCENT },
  dayText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  modeRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  mode: { flex: 1, minWidth: 200, flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  modeOn: { borderColor: ACCENT, backgroundColor: `${ACCENT}0d` },
  modeTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  warn: { flexDirection: 'row', gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a' },
  warnText: { flex: 1, fontSize: 12, color: '#92400e', lineHeight: 17 },
  foot: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  btnGhost: { paddingHorizontal: 16, height: 38, borderRadius: 9, backgroundColor: '#f1f5f9', justifyContent: 'center' },
  btnGhostText: { fontWeight: '700', color: '#334155' },
  btn: { paddingHorizontal: 18, height: 38, borderRadius: 9, backgroundColor: ACCENT, flexDirection: 'row', gap: 6, alignItems: 'center' },
  btnText: { fontWeight: '800', color: '#fff' },
});
