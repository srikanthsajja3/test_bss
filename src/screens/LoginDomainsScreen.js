import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, TextInput, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../components/toast/toast';
import { COLORS } from '../constants/theme';
import { OneBssApi } from '../services/oneBssApi';
import { ModalShell, Btn, Note, SearchSelect } from '../components/internet/shared';

/**
 * Settings > Login domains (super admin): who may log in on which website the app is opened from.
 *   Everyone            - no restriction (same as no rule)
 *   Only these partners - the listed partners (and, if ticked, everyone under them)
 *   Everyone except     - all but the listed partners (and those under them)
 * login_domains.php · checked at login and every token renewal (login_domain_lib.php).
 */
const ACCENT = '#0f766e';
const MODES = [
  ['only', 'Only these partners', 'lock'],
  ['except', 'Everyone except these', 'slash'],
  ['all', 'Everyone', 'globe'],
];
const roleLabel = (r) => {
  const x = String(r || '').toLowerCase();
  return x === 'operator' ? 'Operator' : x === 'admin' ? 'Partner' : x === 'superadmin' ? 'Super admin' : r || '';
};
// "Company · username · Partner · #1135" (company / username left out when not set)
const partnerSub = (p) => [p.company && p.company !== p.name ? p.company : null, p.username ? `@${p.username}` : null, roleLabel(p.role), `#${p.partner_id}`].filter(Boolean).join(' · ');
const empty = () => ({ id: null, domain: '', mode: 'only', allow_superadmin: true, note: '', is_active: true, partners: [] });

export const LoginDomainsScreen = () => {
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await OneBssApi.getLoginDomains();
    setLoading(false);
    if (!res.ok || res.data?.success === false) {
      toast.error(res.data?.message || 'Could not load the login rules');
      return;
    }
    setData(res.data);
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    const res = await OneBssApi.saveLoginDomain({
      ...edit,
      partners: edit.partners.map((p) => ({ partner_id: p.partner_id, include_below: p.include_below })),
    });
    setSaving(false);
    if (!res.ok || res.data?.success === false) {
      toast.error(res.data?.message || 'Could not save the rule');
      return;
    }
    toast.success(res.data?.message || 'Saved');
    setEdit(null);
    load();
  };
  const remove = async (r) => {
    if (typeof window !== 'undefined' && !window.confirm(`Delete the login rule for ${r.domain}? Everyone will be able to log in there again.`)) return;
    const res = await OneBssApi.deleteLoginDomain(r.id);
    if (!res.ok || res.data?.success === false) toast.error(res.data?.message || 'Could not delete');
    else { toast.success(res.data?.message || 'Deleted'); load(); }
  };

  const rows = data?.data || [];
  const partners = data?.partners || [];
  const modeOf = (m) => MODES.find((x) => x[0] === m) || MODES[2];

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.page, !wide && { padding: 12 }]}>
      <View style={s.head}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Text style={s.title}>Login domains</Text>
          <Text style={s.sub}>Choose who can log in on each website address that opens OneBSS.</Text>
        </View>
        <Btn label="Add website" icon="plus" onPress={() => setEdit(empty())} disabled={!data?.ready} />
      </View>

      {data && !data.ready ? <Note tone="error" text={data.message || 'Run migrations/2026_12_15_login_domains.sql first.'} /> : null}
      {data?.current_domain ? (
        <View style={s.current}>
          <Feather name="map-pin" size={13} color={ACCENT} />
          <Text style={s.currentText}>You are on <Text style={{ fontWeight: '800' }}>{data.current_domain}</Text></Text>
        </View>
      ) : null}
      {(data?.base_domains || []).some((d) => !rows.some((r) => r.domain === d)) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <Text style={s.hint}>Main websites (open to everyone):</Text>
          {data.base_domains.filter((d) => !rows.some((r) => r.domain === d)).map((d) => (
            <View key={d} style={s.baseChip}><Text style={s.baseChipText}>{d}</Text></View>
          ))}
        </View>
      ) : null}
      <Text style={s.hint}>Any other website is blocked - add it here to open it. Partners under "Only these partners" log in only on that website.</Text>

      {loading && !data ? <ActivityIndicator color={ACCENT} style={{ marginTop: 30 }} /> : null}
      {data?.ready && !rows.length && !loading ? (
        <View style={s.empty}>
          <Feather name="globe" size={26} color="#94a3b8" />
          <Text style={s.emptyText}>No rules yet - every website lets everyone log in.</Text>
        </View>
      ) : null}

      <View style={{ gap: 12, marginTop: 6 }}>
        {rows.map((r) => {
          const m = modeOf(r.mode);
          return (
            <View key={r.id} style={[s.card, !r.is_active && { opacity: 0.6 }]}>
              <View style={s.cardTop}>
                <View style={s.globe}><Feather name="globe" size={16} color={ACCENT} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.domain} numberOfLines={1}>{r.domain}</Text>
                  <View style={s.modeRow}>
                    <View style={[s.modePill, r.mode === 'only' ? s.pillOnly : r.mode === 'except' ? s.pillExcept : s.pillAll]}>
                      <Feather name={m[2]} size={11} color={r.mode === 'only' ? '#0369a1' : r.mode === 'except' ? '#b45309' : '#047857'} />
                      <Text style={[s.modePillText, { color: r.mode === 'only' ? '#0369a1' : r.mode === 'except' ? '#b45309' : '#047857' }]}>{m[1]}</Text>
                    </View>
                    {r.allow_superadmin ? <Text style={s.small}>Super admin allowed</Text> : <Text style={[s.small, { color: '#b91c1c' }]}>Super admin blocked</Text>}
                    {!r.is_active ? <Text style={[s.small, { color: '#b91c1c' }]}>Rule off</Text> : null}
                  </View>
                </View>
                <TouchableOpacity onPress={() => setEdit({ ...r, partners: r.partners.map((p) => ({ ...p })) })} style={s.iconBtn}><Feather name="edit-2" size={15} color={COLORS.textMain} /></TouchableOpacity>
                <TouchableOpacity onPress={() => remove(r)} style={s.iconBtn}><Feather name="trash-2" size={15} color="#ef4444" /></TouchableOpacity>
              </View>
              {r.mode !== 'all' ? (
                <View style={s.chips}>
                  {r.partners.length ? r.partners.map((p) => (
                    <View key={p.partner_id} style={s.chip}>
                      <Text style={s.chipText} numberOfLines={1}>{p.name}</Text>
                      <Text style={s.chipSub}>{roleLabel(p.role)}{p.include_below ? ' + under' : ''}</Text>
                    </View>
                  )) : <Text style={s.small}>No partners listed</Text>}
                </View>
              ) : null}
              {r.note ? <Text style={s.note}>{r.note}</Text> : null}
            </View>
          );
        })}
      </View>

      {edit ? (
        <ModalShell visible title={edit.id ? `Edit ${edit.domain}` : 'Add website'} icon="globe" iconColor={ACCENT} onClose={() => !saving && setEdit(null)} maxWidth={620} busy={saving}
          footer={(
            <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>
              <Btn label="Cancel" kind="ghost" onPress={() => setEdit(null)} disabled={saving} />
              <Btn label={saving ? 'Saving…' : 'Save rule'} icon="check" onPress={save} disabled={saving || !edit.domain.trim()} />
            </View>
          )}>
          <View style={{ gap: 14 }}>
            <View>
              <Text style={s.label}>WEBSITE ADDRESS</Text>
              <TextInput style={s.input} value={edit.domain} onChangeText={(t) => setEdit((e) => ({ ...e, domain: t }))} placeholder="bss.yourpartner.in" placeholderTextColor="#94a3b8" autoCapitalize="none" autoCorrect={false} />
              <Text style={s.help}>Without https:// - "www." is ignored.</Text>
            </View>
            <View>
              <Text style={s.label}>WHO CAN LOG IN THERE</Text>
              <View style={s.modeChoices}>
                {MODES.map(([k, l, ic]) => (
                  <TouchableOpacity key={k} onPress={() => setEdit((e) => ({ ...e, mode: k }))} style={[s.choice, edit.mode === k && s.choiceOn]}>
                    <Feather name={ic} size={14} color={edit.mode === k ? '#fff' : COLORS.textMuted} />
                    <Text style={[s.choiceText, edit.mode === k && { color: '#fff' }]}>{l}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            {edit.mode !== 'all' ? (
              <View>
                <Text style={s.label}>{edit.mode === 'only' ? 'ALLOWED PARTNERS' : 'BLOCKED PARTNERS'} ({edit.partners.length})</Text>
                <SearchSelect
                  value={null}
                  accent={ACCENT}
                  placeholder="Add a partner…"
                  searchPlaceholder="Search partner…"
                  emptyText="No partner matches"
                  options={partners.filter((p) => !edit.partners.some((x) => x.partner_id === p.partner_id)).map((p) => ({ value: p.partner_id, label: p.name || `#${p.partner_id}`, sub: partnerSub(p) }))}
                  onChange={(id) => {
                    const p = partners.find((x) => String(x.partner_id) === String(id));
                    if (p) setEdit((e) => ({ ...e, partners: [...e.partners, { ...p, include_below: true }] }));
                  }}
                />
                <View style={{ gap: 6, marginTop: 8 }}>
                  {edit.partners.map((p) => (
                    <View key={p.partner_id} style={s.pRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.pName} numberOfLines={1}>{p.name}</Text>
                        <Text style={s.small} numberOfLines={1}>{partnerSub(p)}</Text>
                      </View>
                      <TouchableOpacity onPress={() => setEdit((e) => ({ ...e, partners: e.partners.map((x) => (x.partner_id === p.partner_id ? { ...x, include_below: !x.include_below } : x)) }))} style={[s.toggle, p.include_below && s.toggleOn]}>
                        <Feather name={p.include_below ? 'check-square' : 'square'} size={14} color={p.include_below ? ACCENT : COLORS.textMuted} />
                        <Text style={[s.toggleText, p.include_below && { color: ACCENT }]}>and everyone under</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setEdit((e) => ({ ...e, partners: e.partners.filter((x) => x.partner_id !== p.partner_id) }))} style={s.iconBtn}>
                        <Feather name="x" size={15} color="#ef4444" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
                <Text style={s.help}>"and everyone under" also covers the partners, operators and staff below them.{edit.mode === 'only' ? ' Partners listed here can log in only on this website - not on the main one.' : ''}</Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <TouchableOpacity onPress={() => setEdit((e) => ({ ...e, allow_superadmin: !e.allow_superadmin }))} style={[s.toggle, edit.allow_superadmin && s.toggleOn]}>
                <Feather name={edit.allow_superadmin ? 'check-square' : 'square'} size={14} color={edit.allow_superadmin ? ACCENT : COLORS.textMuted} />
                <Text style={[s.toggleText, edit.allow_superadmin && { color: ACCENT }]}>Super admin can always log in</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setEdit((e) => ({ ...e, is_active: !e.is_active }))} style={[s.toggle, edit.is_active && s.toggleOn]}>
                <Feather name={edit.is_active ? 'check-square' : 'square'} size={14} color={edit.is_active ? ACCENT : COLORS.textMuted} />
                <Text style={[s.toggleText, edit.is_active && { color: ACCENT }]}>Rule on</Text>
              </TouchableOpacity>
            </View>
            <View>
              <Text style={s.label}>NOTE (optional)</Text>
              <TextInput style={s.input} value={edit.note || ''} onChangeText={(t) => setEdit((e) => ({ ...e, note: t }))} placeholder="e.g. KARTHIKEYA's own website" placeholderTextColor="#94a3b8" />
            </View>
            <Text style={s.help}>People already logged in there are signed out at their next token renewal (within about 10 minutes).</Text>
          </View>
        </ModalShell>
      ) : null}
    </ScrollView>
  );
};

const s = StyleSheet.create({
  page: { padding: 20, gap: 10, maxWidth: 980, width: '100%', alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 13, color: '#64748b', marginTop: 2 },
  current: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#99f6e4' },
  currentText: { fontSize: 12.5, color: '#115e59' },
  baseChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0' },
  baseChipText: { fontSize: 11.5, fontWeight: '700', color: '#334155' },
  hint: { fontSize: 12, color: '#94a3b8' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
  emptyText: { color: '#64748b', fontSize: 13 },
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', padding: 14, gap: 10 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  globe: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#f0fdfa', alignItems: 'center', justifyContent: 'center' },
  domain: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  modeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 3 },
  modePill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  pillOnly: { backgroundColor: '#e0f2fe' },
  pillExcept: { backgroundColor: '#fef3c7' },
  pillAll: { backgroundColor: '#d1fae5' },
  modePillText: { fontSize: 11.5, fontWeight: '700' },
  small: { fontSize: 11.5, color: '#64748b' },
  iconBtn: { width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', maxWidth: 260 },
  chipText: { fontSize: 12.5, fontWeight: '700', color: '#0f172a' },
  chipSub: { fontSize: 10.5, color: '#64748b' },
  note: { fontSize: 12, color: '#64748b', fontStyle: 'italic' },
  label: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginBottom: 6 },
  input: { height: 42, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 12, fontSize: 14, color: '#0f172a', backgroundColor: '#fff', outlineStyle: 'none' },
  help: { fontSize: 11.5, color: '#94a3b8', marginTop: 5 },
  modeChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 9, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  choiceOn: { backgroundColor: ACCENT, borderColor: ACCENT },
  choiceText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  pRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: '#eef2f7', backgroundColor: '#f8fafc', flexWrap: 'wrap' },
  pName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 32, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  toggleOn: { borderColor: '#99f6e4', backgroundColor: '#f0fdfa' },
  toggleText: { fontSize: 12, fontWeight: '600', color: '#475569' },
});

export default LoginDomainsScreen;
