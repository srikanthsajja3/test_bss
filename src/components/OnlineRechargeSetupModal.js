// Turn on / change a customer's online recharge (customer_online_plans.php).
// The operator chooses: type -> account(s) -> package -> the price the customer pays.
// Online recharge is set per account; a customer with several accounts gets one setting per account.
//
// The package the account has now is chosen by itself. The first time, the customer's login password is
// asked too (the portal password, or a new one).
//
// Props: visible, onClose, custId, state ({ accounts, plans } from getOnlinePlans), editing (a plan or null),
//        onSaved(newState)
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../services/oneBssApi';
import { ModalShell, Btn, Note } from './internet/shared';
import { SafeSelect } from './SafeSelect';
import { toast } from './toast/toast';
import { CustomerPasswordChoice, passwordChoiceReady, savePasswordChoice } from './CustomerPasswordChoice';

const ACCENT = '#10b981';
export const ONLINE_TYPES = [
  { id: 'internet', label: 'Internet', icon: 'wifi', needs: ['internet'] },
  { id: 'iptv', label: 'IPTV', icon: 'tv', needs: ['iptv'] },
  { id: 'ott', label: 'OTT', icon: 'play-circle', needs: ['ott'] },
  { id: 'internet_iptv', label: 'Internet + IPTV', icon: 'layers', needs: ['internet', 'iptv'] },
  { id: 'internet_ott', label: 'Internet + OTT', icon: 'layers', needs: ['internet', 'ott'] },
  { id: 'internet_iptv_ott', label: 'Internet + IPTV + OTT', icon: 'layers', needs: ['internet', 'iptv', 'ott'] },
];
// the accounts a combo needs besides the internet
const comboOthers = (comboType) => (comboType === 'internet_ott' ? ['ott'] : comboType === 'internet_iptv_ott' ? ['iptv', 'ott'] : ['iptv']);
// a numbered step (defined outside the modal so inputs inside keep their focus)
const Field = ({ n, label, done, children }) => (
  <View style={s.step}>
    <View style={s.stepHead}>
      <View style={[s.stepNum, done && { backgroundColor: ACCENT, borderColor: ACCENT }]}>
        {done ? <Feather name="check" size={12} color="#fff" /> : <Text style={s.stepNumText}>{n}</Text>}
      </View>
      <Text style={s.stepTitle}>{label}</Text>
    </View>
    <View style={{ paddingLeft: 32 }}>{children}</View>
  </View>
);
const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const OnlineRechargeSetupModal = ({ visible, onClose, custId, state, editing, onSaved, internetId = null, askLogin = false }) => {
  const accounts = state?.accounts || { internet: [], iptv: [], ott: [] };
  const [kind, setKind] = useState(''); // internet | iptv | ott | combo
  const [picked, setPicked] = useState({});
  const [packages, setPackages] = useState(null);
  const [loading, setLoading] = useState(false);
  const [plan, setPlan] = useState('');
  const [refId, setRefId] = useState(null);
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [login, setLogin] = useState(null); // the customer's login (customer_login_admin.php)
  const [choice, setChoice] = useState({ mode: 'portal', internetId: null, password: '' });

  const opOf = (k, id) => (accounts[k] || []).find((a) => String(a.id) === String(id))?.partner_id;
  // a combo: with an IPTV / OTT account that is free, or already with this internet account
  const fits = (o, net) => o.partner_id === net.partner_id && (!o.with_internet_id || o.with_internet_id === net.id);
  const sameOp = (k) => (accounts.internet || []).some((a) => (accounts[k] || []).some((b) => fits(b, a)));
  const free = (k) => (accounts[k] || []).filter((a) => !a.with_internet_id);
  const KINDS = [
    { value: 'internet', label: 'Internet', ok: (accounts.internet || []).length > 0 },
    { value: 'iptv', label: 'IPTV', ok: free('iptv').length > 0 },
    { value: 'ott', label: 'OTT', ok: free('ott').length > 0 },
    { value: 'combo', label: 'Combo (Internet + IPTV / OTT / IPTV + OTT)', ok: sameOp('iptv') || sameOp('ott') },
  ];
  const isCombo = kind === 'combo';
  const mainKind = isCombo ? 'internet' : kind;
  const mainList = mainKind === 'internet' ? (accounts.internet || []) : mainKind ? (editing ? accounts[mainKind] || [] : free(mainKind)) : [];

  useEffect(() => {
    if (!visible) return;
    if (editing) {
      setKind(editing.type.startsWith('internet_') ? 'combo' : editing.type);
      setPicked({ internet: editing.internet_id, iptv: editing.iptv_id, ott: editing.ott_id });
      setRefId(editing.ref_id);
      setPrice(String(editing.customer_price));
    } else {
      const first = KINDS.find((k) => k.ok);
      setKind(first ? first.value : '');
      setPicked({});
      setRefId(null);
      setPlan('');
      setPrice('');
    }
  }, [visible, editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // no login yet: the password is asked here
  useEffect(() => {
    setLogin(null);
    if (!visible || editing || !askLogin || !custId) return undefined;
    let alive = true;
    OneBssApi.getCustomerLogin(custId).then((res) => {
      if (!alive || !res.ok || !res.data?.data) return;
      const d = res.data.data;
      setLogin(d);
      const first = (d.portal_accounts || []).find((a) => a.internet_id === Number(internetId)) || (d.portal_accounts || [])[0];
      setChoice({ mode: first ? 'portal' : 'new', internetId: first?.internet_id || null, password: '' });
    });
    return () => { alive = false; };
  }, [visible, editing?.id, custId, askLogin]); // eslint-disable-line react-hooks/exhaustive-deps

  // one account of the kind: pick it
  useEffect(() => {
    if (!mainKind || editing) return;
    // the only one, or the internet account whose page is open
    const open = mainKind === 'internet' ? mainList.find((a) => a.id === Number(internetId)) : null;
    setPicked((o) => (mainList.some((a) => a.id === o[mainKind]) ? o : { [mainKind]: open?.id || (mainList.length === 1 ? mainList[0].id : null) }));
  }, [kind, visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const operatorId = mainKind ? opOf(mainKind, picked[mainKind]) : null;

  useEffect(() => {
    if (!visible || !kind || !operatorId) { setPackages(null); return; }
    setLoading(true);
    OneBssApi.getOnlinePlanOptions(operatorId, kind).then((res) => {
      setLoading(false);
      if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not load the packages'); setPackages([]); return; }
      let list = res.data.data?.packages || [];
      // combos only when the customer has the other account with this operator
      if (kind === 'combo') {
        list = list.filter((p) => comboOthers(p.combo_type).every((k) => (accounts[k] || []).some((a) => a.partner_id === operatorId)));
      }
      setPackages(list);
    });
  }, [visible, kind, operatorId]); // eslint-disable-line react-hooks/exhaustive-deps

  // the account's package: its online setting when it has one, else the package it has now
  const mainAcc = mainList.find((a) => a.id === picked[mainKind]) || null;
  const already = !editing && mainAcc ? (state?.plans || []).find((p) => p[`${mainKind}_id`] === mainAcc.id && p.type.startsWith('internet_') === isCombo) : null;
  const nowRef = mainAcc ? (isCombo ? mainAcc.combo_ref : mainAcc.current_ref) : 0;
  const nowName = mainAcc ? (isCombo ? mainAcc.combo_name : mainAcc.current_name) : '';
  useEffect(() => {
    if (!packages || !mainAcc) return;
    const want = editing ? editing.ref_id : already?.ref_id || nowRef;
    const cur = packages.find((p) => p.ref_id === want);
    setRefId(cur ? cur.ref_id : null);
    setPlan(cur ? cur.plan : '');
    if (!editing) setPrice(already && cur ? String(already.customer_price) : '');
  }, [packages, mainAcc?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pkg = useMemo(() => (packages || []).find((p) => p.ref_id === refId) || null, [packages, refId]);
  const plans = useMemo(() => [...new Set((packages || []).map((p) => p.plan))], [packages]);
  const subs = useMemo(() => (packages || []).filter((p) => p.plan === plan), [packages, plan]);
  // the other account(s) of the combo: IPTV, OTT, or both (Internet + IPTV + OTT)
  const otherKinds = isCombo && pkg ? comboOthers(pkg.combo_type) : [];
  const otherListOf = (k) => (mainAcc ? (accounts[k] || []).filter((a) => fits(a, mainAcc)) : []);
  useEffect(() => {
    if (!otherKinds.length) return;
    setPicked((o) => {
      const next = { internet: o.internet };
      otherKinds.forEach((k) => {
        const list = otherListOf(k);
        const mine = list.find((a) => a.with_internet_id === o.internet); // the one bound to this internet
        next[k] = list.some((a) => a.id === o[k]) ? o[k] : mine ? mine.id : list.length === 1 ? list[0].id : null;
      });
      return next;
    });
  }, [otherKinds.join(','), refId, mainAcc?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = !!pkg && !!mainAcc && otherKinds.every((k) => otherListOf(k).some((a) => a.id === picked[k]));
  const needLogin = !!login && !login.login?.exists && login.can_edit;
  const priceNum = Number(price);
  const priceBad = price !== '' && pkg && !(priceNum > pkg.operator_price);
  const type = isCombo ? pkg?.combo_type : kind;

  const save = async () => {
    if (!ready || priceBad || price === '') return;
    if (needLogin && !passwordChoiceReady(choice)) return;
    setSaving(true);
    if (needLogin) { // first the login: when it can't be saved nothing is turned on
      const r = await savePasswordChoice(custId, choice);
      if (!r.ok || r.data?.success === false) { setSaving(false); toast.error(r.data?.message || 'Could not save the customer password'); return; }
      setLogin(r.data.data);
    }
    const res = await OneBssApi.saveOnlinePlan({
      cust_id: custId, type, ref_id: refId, customer_price: priceNum,
      internet_id: picked.internet || null, iptv_id: picked.iptv || null, ott_id: picked.ott || null,
    });
    setSaving(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not save'); return; }
    toast.success(res.data?.message || 'Online recharge turned on');
    onSaved && onSaved(res.data.data);
    onClose();
  };

  const accOptions = (k, list) => (list || accounts[k] || []).map((a) => {
    const busy = (state?.plans || []).find((p) => p[`${k}_id`] === a.id && (!editing || p.id !== editing.id));
    return { value: String(a.id), label: `${a.label} · ${a.partner_name}${busy ? ' (replaces its online setting)' : ''}` };
  });
  const ACC_LABEL = { internet: 'Internet account', iptv: 'IPTV account (STB)', ott: 'OTT account' };
  // why no STB / OTT account can be chosen for this internet account
  const otherNote = (k) => {
    const what = k === 'ott' ? 'OTT account' : 'STB';
    const taken = (accounts[k] || []).find((a) => a.partner_id === operatorId);
    const net = taken ? (accounts.internet || []).find((a) => a.id === taken.with_internet_id) : null;
    return taken ? `${taken.label} is with internet ${net ? net.label : `#${taken.with_internet_id}`}. Choose that internet account, or unbind the ${what} first.` : `The customer has no ${k === 'ott' ? 'OTT' : 'IPTV'} account with this operator.`;
  };
  let n = 1;

  return (
    <ModalShell
      visible={visible}
      title={editing ? 'Change online recharge' : 'Turn on online recharge'}
      icon="smartphone"
      iconColor={ACCENT}
      onClose={onClose}
      maxWidth={560}
      busy={saving}
      footer={(
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={saving} />
          <Btn label={saving ? 'Saving…' : editing ? 'Save' : 'Turn on'} icon="check" onPress={save} loading={saving} disabled={!ready || price === '' || priceBad || saving || (needLogin && !passwordChoiceReady(choice))} />
        </>
      )}
    >
      <View style={{ gap: 16, paddingBottom: 4 }}>
        <Field n={n++} label="What can the customer recharge online?" done={!!kind}>
          <SafeSelect value={kind} title="Recharge type" placeholder="Choose the type" disabled={!!editing}
            options={KINDS.filter((k) => k.ok).map(({ value, label }) => ({ value, label }))}
            onChange={(v) => { setKind(String(v)); setRefId(null); setPlan(''); setPicked({}); }} />
          {!KINDS.some((k) => k.ok) ? <Note text="This customer has no account that can be recharged online." /> : null}
        </Field>

        {mainKind ? (
          <Field n={n++} label={ACC_LABEL[mainKind]} done={!!picked[mainKind]}>
            <SafeSelect value={picked[mainKind] ? String(picked[mainKind]) : ''} title={ACC_LABEL[mainKind]} placeholder="Choose the account" disabled={!!editing}
              options={accOptions(mainKind, mainList)} onChange={(v) => { setPicked({ [mainKind]: Number(v) }); }} />
            {mainAcc && nowName ? <Text style={s.now}>{isCombo ? 'Last combo' : 'Package now'}: <Text style={{ fontWeight: '800', color: '#0f172a' }}>{nowName}</Text></Text> : null}
            {mainAcc && packages && packages.length && nowRef && !packages.some((p) => p.ref_id === nowRef) ? <Text style={[s.now, { color: '#b45309' }]}>This {isCombo ? 'combo' : 'package'} is not in the operator's list now. Choose another one.</Text> : null}
          </Field>
        ) : null}

        {operatorId ? (
          isCombo ? (
            <Field n={n++} label="Combo" done={!!pkg}>
              {loading ? <ActivityIndicator color={ACCENT} style={{ alignSelf: 'flex-start' }} /> : null}
              {packages && !packages.length ? <Note text="This operator has no combo for this customer's accounts." /> : null}
              {packages && packages.length ? (
                <SafeSelect value={refId ? String(refId) : ''} title="Combo" placeholder="Choose the combo"
                  options={packages.map((p) => ({ value: String(p.ref_id), label: `${p.name} — ${p.detail} (${p.validity_days} days)` }))}
                  onChange={(v) => setRefId(Number(v))} />
              ) : null}
            </Field>
          ) : (
            <Field n={n++} label="Package" done={!!pkg}>
              {loading ? <ActivityIndicator color={ACCENT} style={{ alignSelf: 'flex-start' }} /> : null}
              {packages && !packages.length ? <Note text="This operator has no packages of this type." /> : null}
              {packages && packages.length ? (
                <View style={{ gap: 10 }}>
                  <View>
                    <Text style={s.label}>Plan</Text>
                    <SafeSelect value={plan} title="Plan" placeholder="Choose the plan" options={plans.map((x) => ({ value: x, label: x }))}
                      onChange={(v) => { setPlan(String(v)); const only = (packages || []).filter((p) => p.plan === String(v)); setRefId(only.length === 1 ? only[0].ref_id : null); }} />
                  </View>
                  {plan ? (
                    <View>
                      <Text style={s.label}>Sub plan</Text>
                      <SafeSelect value={refId ? String(refId) : ''} title="Sub plan" placeholder="Choose the sub plan"
                        options={subs.map((p) => ({ value: String(p.ref_id), label: `${p.sub || p.detail} — operator price ${money(p.operator_price)}` }))}
                        onChange={(v) => setRefId(Number(v))} />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </Field>
          )
        ) : null}

        {otherKinds.map((otherKind) => {
          const otherList = otherListOf(otherKind);
          return (
            <Field key={otherKind} n={n++} label={ACC_LABEL[otherKind]} done={!!picked[otherKind]}>
              {otherList.length ? (
                <SafeSelect value={picked[otherKind] ? String(picked[otherKind]) : ''} title={ACC_LABEL[otherKind]} placeholder="Choose the account"
                  options={accOptions(otherKind, otherList)} onChange={(v) => setPicked((o) => ({ ...o, [otherKind]: Number(v) }))} />
              ) : <Note tone="warn" text={otherNote(otherKind)} />}
            </Field>
          );
        })}

        {pkg ? (
          <View style={s.summary}>
            <Text style={s.sumName}>{pkg.name}</Text>
            <Text style={s.sumSub}>{[pkg.detail, pkg.validity_days && !new RegExp(`\\b${pkg.validity_days} days`, 'i').test(pkg.detail || '') ? `${pkg.validity_days} days` : null].filter(Boolean).join(' · ')}</Text>
            <Text style={s.sumOp}>Operator price <Text style={{ fontWeight: '800', color: '#0f172a' }}>{money(pkg.operator_price)}</Text></Text>
          </View>
        ) : null}

        {ready && needLogin ? (
          <Field n={n++} label="Password for the customer's login" done={passwordChoiceReady(choice)}>
            <CustomerPasswordChoice value={choice} onChange={setChoice} accounts={login.portal_accounts || []} />
            <Text style={s.hint}>The customer logs in with the mobile number or internet username. You can change this later in Settings.</Text>
          </Field>
        ) : null}
        {ready && login && !login.login?.exists && !login.can_edit ? <Note text="This customer has accounts with another operator too. The super admin gives the login." /> : null}

        {ready ? (
          <Field n={n++} label="Customer price" done={price !== '' && !priceBad}>
            <View style={[s.priceBox, priceBad && { borderColor: '#ef4444' }]}>
              <Text style={s.rupee}>₹</Text>
              <TextInput style={s.priceIn} value={price} onChangeText={(v) => setPrice(v.replace(/[^0-9.]/g, ''))}
                placeholder={String(Math.ceil(pkg.operator_price + 1))} placeholderTextColor="#94a3b8" keyboardType="decimal-pad" />
            </View>
            <Text style={[s.hint, priceBad && { color: '#dc2626' }]}>
              {priceBad ? `Must be more than the operator price ${money(pkg.operator_price)}.`
                : price !== '' ? `The customer pays ${money(priceNum)} online; your wallet pays ${money(pkg.operator_price)} — you keep ${money(priceNum - pkg.operator_price)}.`
                  : `More than the operator price ${money(pkg.operator_price)}.`}
            </Text>
          </Field>
        ) : null}

      </View>
    </ModalShell>
  );
};

const s = StyleSheet.create({
  step: { gap: 8 },
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepNum: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center' },
  stepNumText: { fontSize: 11, fontWeight: '800', color: '#64748b' },
  stepTitle: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  label: { fontSize: 11, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, height: 36, borderRadius: 9, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  chipOn: { borderColor: ACCENT, backgroundColor: '#ecfdf5' },
  chipText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  acc: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: '#e2e8f0', minWidth: 160, maxWidth: 260 },
  accTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  accSub: { fontSize: 11.5, color: '#64748b', marginTop: 2 },
  pkg: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: ACCENT },
  opLbl: { fontSize: 10, color: '#94a3b8', fontWeight: '700' },
  opPrice: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  priceBox: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingHorizontal: 12, height: 44, maxWidth: 220, backgroundColor: '#fff' },
  rupee: { fontSize: 16, fontWeight: '800', color: '#475569' },
  priceIn: { flex: 1, fontSize: 16, fontWeight: '800', color: '#0f172a', outlineStyle: 'none' },
  now: { fontSize: 12, color: '#64748b', marginTop: 6 },
  hint: { fontSize: 12, color: '#64748b', marginTop: 6 },
  summary: { marginLeft: 32, padding: 12, borderRadius: 10, backgroundColor: '#f0fdf4', borderWidth: 1, borderColor: '#bbf7d0' },
  sumName: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  sumSub: { fontSize: 12, color: '#475569', marginTop: 2 },
  sumOp: { fontSize: 12, color: '#475569', marginTop: 6 },
});
