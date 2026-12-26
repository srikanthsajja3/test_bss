// Add Operator page (hierarchy onboarding): RADIUS partner -> RADIUS branch -> OneBSS partner,
// which then waits for the super admin / Super Distributor review (operator_create.php).
// The username is always "pol_" + what is typed; the password is the default partner password
// from the server (onebss-secrets.php). It is shown read-only so it can be told to the operator.
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { OneBssApi } from '../../services/oneBssApi';
import { SafeSelect } from '../SafeSelect';
import { BillCycleForm } from './BillCycleTile';

const EMPTY = {
  company_name: '', first_name: '', last_name: '', username: '', code: '',
  mobile: '', email: '', region: '', address: '', branch_name: '',
};

export const AddOperatorPage = ({ onClose, onCreated, initialParentId = null }) => {
  const visible = true;
  const { width } = useWindowDimensions();
  const twoCol = width >= 720;
  const [ctx, setCtx] = useState(null);
  const [ctxErr, setCtxErr] = useState('');
  const [parentId, setParentId] = useState('');
  const [roles, setRoles] = useState([]);
  const [rolesState, setRolesState] = useState('idle'); // idle | loading | error
  const [rolesErr, setRolesErr] = useState('');
  const [roleId, setRoleId] = useState('');
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState({ field: '', message: '' });
  // RADIUS ids already created by an earlier attempt (a retry must not create them again)
  const [done, setDone] = useState({ radius_partner_id: 0, radius_branch_id: 0 });
  // bill cycle of the new operator (bill_cycle_lib.php; the same is set on RADIUS by the client)
  const [bc, setBc] = useState({ enabled: false, days: [], mode: 'entire' });

  useEffect(() => {
    if (!visible) return;
    setF(EMPTY); setErr({ field: '', message: '' }); setDone({ radius_partner_id: 0, radius_branch_id: 0 });
    setCtx(null); setCtxErr(''); setRoleId('');
    OneBssApi.operatorCreateContext().then((res) => {
      if (!res.ok) { setCtxErr(res.data?.message || 'Could not load'); return; }
      setCtx(res.data);
      const wanted = initialParentId && (res.data.parents || []).some((p) => String(p.partner_id) === String(initialParentId)) ? initialParentId : null;
      setParentId(String(wanted || res.data.default_parent || (res.data.parents?.[0]?.partner_id ?? '')));
    });
  }, [visible, initialParentId]);

  const parent = useMemo(() => (ctx?.parents || []).find((p) => String(p.partner_id) === String(parentId)), [ctx, parentId]);

  useEffect(() => {
    if (!visible || !parentId || !parent) return;
    setRoles([]); setRoleId(''); setRolesErr('');
    if (!parent.radius_ready) { setRolesState('error'); setRolesErr('No RADIUS account is set up for this partner or above it.'); return; }
    setRolesState('loading');
    OneBssApi.operatorRadiusRoles(parentId).then((res) => {
      if (!res.ok) { setRolesState('error'); setRolesErr(res.data?.message || 'Could not read the RADIUS roles'); return; }
      const list = res.data.roles || [];
      setRoles(list);
      setRolesState('idle');
      if (list.length === 1) setRoleId(String(list[0].id));
    });
  }, [visible, parentId, parent]);

  const set = (k) => (v) => {
    setF((o) => ({ ...o, [k]: v }));
    if (err.field === k) setErr({ field: '', message: '' });
  };

  const submit = async () => {
    const need = [['company_name', 'Company name'], ['first_name', 'First name'], ['last_name', 'Last name'], ['username', 'Username'],
      ['code', 'Partner code'], ['mobile', 'Mobile'], ['email', 'Email'], ['region', 'Region / city'], ['address', 'Address']];
    for (const [k, label] of need) {
      if (!String(f[k] || '').trim()) { setErr({ field: k, message: `${label} is required` }); return; }
    }
    if (String(f.mobile).replace(/\D/g, '').length < 10) { setErr({ field: 'mobile', message: 'Enter a 10-digit mobile number' }); return; }
    if (!roleId) { setErr({ field: 'role_id', message: 'Choose the RADIUS role' }); return; }
    if (bc.enabled && !bc.days.length) { setErr({ field: '', message: 'Bill cycle: choose at least one date, or turn it off' }); return; }
    setBusy(true);
    const res = await OneBssApi.createOperator({
      ...f, parent_id: Number(parentId), role_id: Number(roleId),
      ...(bc.enabled ? { bill_cycle: bc } : {}),
      ...(done.radius_partner_id ? { radius_partner_id: done.radius_partner_id } : {}),
      ...(done.radius_branch_id ? { radius_branch_id: done.radius_branch_id } : {}),
    });
    setBusy(false);
    const d = res.data || {};
    if (d.radius_partner_id || d.radius_branch_id) {
      setDone((o) => ({ radius_partner_id: d.radius_partner_id || o.radius_partner_id, radius_branch_id: d.radius_branch_id || o.radius_branch_id }));
    }
    if (!res.ok) { setErr({ field: d.field || '', message: d.message || 'Could not create the operator' }); return; }
    toast.success(`${f.company_name} created — waiting for review`);
    onCreated && onCreated(d);
    onClose && onClose();
  };

  const field = (k, label, props = {}) => (
    <View style={[s.field, twoCol && !props.full && { width: '48.5%' }]} key={k}>
      <Text style={s.label}>{label}{props.optional ? <Text style={s.opt}>  optional</Text> : null}</Text>
      {props.prefix ? (
        <View style={[s.inputWrap, err.field === k && s.inputErr]}>
          <Text style={s.prefix}>{props.prefix}</Text>
          <TextInput style={[s.input, s.inputBare]} value={f[k]} onChangeText={set(k)} placeholder={props.placeholder} placeholderTextColor="#94a3b8" autoCapitalize="none" />
        </View>
      ) : (
        <TextInput
          style={[s.input, props.multiline && { height: 68, textAlignVertical: 'top', paddingTop: 9 }, err.field === k && s.inputErr]}
          value={f[k]} onChangeText={set(k)} placeholder={props.placeholder} placeholderTextColor="#94a3b8"
          multiline={!!props.multiline} keyboardType={props.keyboardType} autoCapitalize={props.autoCapitalize}
        />
      )}
      {err.field === k ? <Text style={s.errText}>{err.message}</Text> : null}
    </View>
  );

  return (
    <View style={s.page}>
      <View style={s.head}>
        <TouchableOpacity onPress={onClose} style={s.back}>
          <Feather name="arrow-left" size={17} color="#0f172a" />
          <Text style={s.backText}>Back</Text>
        </TouchableOpacity>
        <View style={s.headIcon}><Feather name="user-plus" size={18} color="#047857" /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Add Operator</Text>
          <Text style={s.sub}>Created in RADIUS (partner + branch), then here — active after review</Text>
        </View>
      </View>
      <View style={[s.card, { width: twoCol ? 900 : '100%' }]}>

          {ctxErr ? <Text style={[s.banner, s.bannerErr]}>{ctxErr}</Text> : null}
          {!ctx && !ctxErr ? <ActivityIndicator style={{ margin: 30 }} color="#10b981" /> : null}
          {ctx ? (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 18, paddingTop: 4 }}>
              {!ctx.password_ready ? (
                <Text style={[s.banner, s.bannerErr]}>The default partner password is not set up on the server yet. Ask the super admin.</Text>
              ) : null}
              {done.radius_partner_id ? (
                <Text style={[s.banner, s.bannerWarn]}>
                  RADIUS partner #{done.radius_partner_id}{done.radius_branch_id ? ` and branch #${done.radius_branch_id}` : ''} already created — Create again continues from there.
                </Text>
              ) : null}

              <Text style={s.section}>Placement</Text>
              <View style={s.grid}>
                <View style={[s.field, twoCol && { width: '48.5%' }]}>
                  <Text style={s.label}>Create under</Text>
                  <SafeSelect
                    value={parentId}
                    onChange={(v) => setParentId(String(v))}
                    disabled={!!done.radius_partner_id}
                    title="Create under"
                    options={(ctx.parents || []).map((p) => ({ value: String(p.partner_id), label: `${p.partner_name} · ${p.label}` }))}
                  />
                </View>
                <View style={[s.field, twoCol && { width: '48.5%' }]}>
                  <Text style={s.label}>RADIUS role</Text>
                  {rolesState === 'loading' ? (
                    <View style={[s.input, { justifyContent: 'center' }]}><ActivityIndicator size="small" color="#10b981" /></View>
                  ) : (
                    <SafeSelect
                      value={roleId}
                      onChange={(v) => { setRoleId(String(v)); if (err.field === 'role_id') setErr({ field: '', message: '' }); }}
                      disabled={rolesState === 'error' || !!done.radius_partner_id}
                      placeholder={rolesState === 'error' ? 'Unavailable' : 'Choose role'}
                      title="RADIUS role"
                      options={roles.map((r) => ({ value: String(r.id), label: r.name }))}
                    />
                  )}
                  {rolesErr ? <Text style={s.errText}>{rolesErr}</Text> : null}
                  {err.field === 'role_id' ? <Text style={s.errText}>{err.message}</Text> : null}
                </View>
              </View>

              <Text style={s.section}>Business</Text>
              <View style={s.grid}>
                {field('company_name', 'Company name', { placeholder: 'e.g. Sri Sai Networks' })}
                {field('code', 'Partner code', { placeholder: 'e.g. SSN01', autoCapitalize: 'characters' })}
                {field('region', 'Region / city', { placeholder: 'e.g. Kakinada' })}
                {field('branch_name', 'RADIUS branch name', { optional: true, placeholder: 'Same as company name' })}
                {field('address', 'Address', { full: true, multiline: true, placeholder: 'Door no, street, area, city, PIN' })}
              </View>

              <Text style={s.section}>Contact & login</Text>
              <View style={s.grid}>
                {field('first_name', 'First name')}
                {field('last_name', 'Last name')}
                {field('mobile', 'Mobile', { keyboardType: 'phone-pad', placeholder: '10 digits' })}
                {field('email', 'Email', { keyboardType: 'email-address', autoCapitalize: 'none' })}
                {field('username', 'Username', { prefix: ctx.prefix || 'pol_', placeholder: 'name' })}
                <View style={[s.field, twoCol && { width: '48.5%' }]}>
                  <Text style={s.label}>Password <Text style={s.opt}>  default · can't be changed here</Text></Text>
                  <View style={[s.inputWrap, s.inputRo]}>
                    <Feather name="lock" size={13} color="#94a3b8" style={{ marginLeft: 11 }} />
                    <TextInput style={[s.input, s.inputBare, s.inputRoText]} value={ctx.default_password || ''} editable={false} selectTextOnFocus placeholder="Not set up" placeholderTextColor="#94a3b8" />
                  </View>
                  <Text style={s.hint}>Tell this to the operator. They can change it from the menu after the first login.</Text>
                </View>
              </View>
              <View style={{ marginTop: 16, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#dbeafe', backgroundColor: '#f8fbff' }}>
                <BillCycleForm value={bc} onChange={setBc} />
              </View>
              {err.message && !err.field ? <Text style={[s.banner, s.bannerErr, { marginTop: 10 }]}>{err.message}</Text> : null}
            </ScrollView>
          ) : null}

          <View style={s.foot}>
            <Text style={s.footHint} numberOfLines={2}>The levels above are notified. The super admin or Super Distributor approves it with the RADIUS API token.</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={s.btnGhost} onPress={onClose}><Text style={s.btnGhostText}>Cancel</Text></TouchableOpacity>
              <TouchableOpacity style={[s.btn, (busy || !ctx || !ctx.password_ready) && { opacity: 0.6 }]} disabled={busy || !ctx || !ctx.password_ready} onPress={submit}>
                {busy ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={15} color="#fff" />}
                <Text style={s.btnText}>{busy ? 'Creating…' : done.radius_partner_id ? 'Create again' : 'Create operator'}</Text>
              </TouchableOpacity>
            </View>
          </View>
      </View>
    </View>
  );
};

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8fafc', alignItems: 'center', paddingBottom: 16 },
  card: { flex: 1, backgroundColor: '#fff', borderRadius: 14, overflow: 'hidden', maxWidth: '100%', borderWidth: 1, borderColor: '#e2e8f0', marginTop: 16 },
  head: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 20, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#eef2f7' },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 9, borderWidth: 1, borderColor: '#e2e8f0', marginRight: 4 },
  backText: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  inputRo: { backgroundColor: '#f1f5f9' },
  inputRoText: { color: '#334155', fontWeight: '700' },
  hint: { fontSize: 11.5, color: '#64748b', marginTop: 4 },
  headIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: '#ecfdf5', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  section: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 14, marginBottom: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  field: { width: '100%', marginBottom: 12 },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 5 },
  opt: { fontWeight: '500', color: '#94a3b8' },
  input: { height: 40, borderWidth: 1, borderColor: '#dbe2ea', borderRadius: 9, paddingHorizontal: 11, fontSize: 14, color: '#0f172a', backgroundColor: '#fff' },
  inputWrap: { flexDirection: 'row', alignItems: 'center', height: 40, borderWidth: 1, borderColor: '#dbe2ea', borderRadius: 9, overflow: 'hidden', backgroundColor: '#fff' },
  inputBare: { flex: 1, borderWidth: 0, height: 38 },
  prefix: { paddingHorizontal: 10, height: '100%', lineHeight: 38, backgroundColor: '#f1f5f9', color: '#0f766e', fontWeight: '800', fontSize: 13, borderRightWidth: 1, borderRightColor: '#dbe2ea' },
  inputErr: { borderColor: '#f87171' },
  errText: { color: '#dc2626', fontSize: 11.5, marginTop: 4 },
  pwNote: { flexDirection: 'row', gap: 7, alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 9, padding: 10, borderWidth: 1, borderColor: '#eef2f7' },
  pwNoteText: { flex: 1, fontSize: 12, color: '#475569' },
  banner: { fontSize: 12.5, padding: 10, borderRadius: 9, marginTop: 12, marginHorizontal: 0 },
  bannerErr: { backgroundColor: '#fef2f2', color: '#b91c1c' },
  bannerWarn: { backgroundColor: '#fffbeb', color: '#92400e' },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 14, paddingHorizontal: 18, borderTopWidth: 1, borderTopColor: '#eef2f7', backgroundColor: '#fbfcfd', flexWrap: 'wrap' },
  footHint: { flex: 1, minWidth: 200, fontSize: 11.5, color: '#64748b' },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#10b981', paddingHorizontal: 16, height: 38, borderRadius: 9 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 13.5 },
  btnGhost: { paddingHorizontal: 14, height: 38, borderRadius: 9, justifyContent: 'center', backgroundColor: '#f1f5f9' },
  btnGhostText: { color: '#334155', fontWeight: '700', fontSize: 13.5 },
});
