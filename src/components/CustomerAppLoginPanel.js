// The customer's login, under Online Recharge in an internet account's Settings: the operator chooses
// the password (the existing portal password or a new one) and turns the login on or off, and sees what the customer paid online — each payment
// with its package as it was when paid, and the recharge it made (Try again when it was not done).
// customer_login_admin.php. Staff: "Customer app login" (view / edit).
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from './toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { ModalShell, Btn, Note } from './internet/shared';
import { CustomerPasswordChoice, passwordChoiceReady, savePasswordChoice } from './CustomerPasswordChoice';

const TONE = {
  recharged: ['#047857', '#d1fae5'], recharge_pending: ['#b45309', '#fef3c7'], recharging: ['#b45309', '#fef3c7'], paid: ['#b45309', '#fef3c7'],
  recharge_failed: ['#b91c1c', '#fee2e2'], recharge_cancelled: ['#64748b', '#f1f5f9'], review: ['#b45309', '#fef3c7'], failed: ['#64748b', '#f1f5f9'], expired: ['#64748b', '#f1f5f9'], initiated: ['#64748b', '#f1f5f9'],
};
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const when = (d) => {
  if (!d) return '';
  const t = new Date(String(d).replace(' ', 'T'));
  return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export const CustomerAppLoginPanel = ({ custId, canEdit = true, internetId = null, refresh = 0, asSetting = false }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const [data, setData] = useState(null);
  const [pwFor, setPwFor] = useState(false);
  const [choice, setChoice] = useState({ mode: 'new', internetId: null, password: '' });
  const [busy, setBusy] = useState('');
  const [shownPw, setShownPw] = useState('');

  const load = useCallback(async () => {
    const res = await OneBssApi.getCustomerLogin(custId);
    if (res.ok && res.data?.data) setData(res.data.data);
  }, [custId]);
  useEffect(() => { if (custId) load(); }, [custId, load, refresh]);

  if (!data) return null;
  const login = data.login || {};
  const editable = canEdit && data.can_edit;
  const ids = [data.login_ids?.mobile ? `Mobile ${data.login_ids.mobile}` : null, ...(data.login_ids?.usernames || []), data.login_ids?.customer_id ? `Customer ID ${data.login_ids.customer_id}` : null].filter(Boolean);

  const portalAccounts = data.portal_accounts || [];
  const portalName = portalAccounts.find((a) => a.internet_id === login.portal_internet_id)?.username;
  const openPw = () => {
    const first = portalAccounts.find((a) => a.internet_id === (login.portal_internet_id || Number(internetId))) || portalAccounts[0];
    setChoice({ mode: login.exists || !first ? 'new' : 'portal', internetId: first?.internet_id || null, password: '' });
    setPwFor(true);
  };
  const savePw = async () => {
    setBusy('pw');
    const res = await savePasswordChoice(custId, choice);
    setBusy('');
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not save the password.'); return; }
    toast.success(res.data.message || 'Saved.');
    setShownPw(choice.mode === 'new' ? choice.password : '');
    setPwFor(false);
    setData(res.data.data);
  };
  const toggle = async () => {
    setBusy('toggle');
    const res = await OneBssApi.setCustomerLoginEnabled(custId, !login.enabled);
    setBusy('');
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not change the login.'); return; }
    toast.success(res.data.message);
    setData(res.data.data);
  };
  const retry = async (p) => {
    setBusy(`r${p.id}`);
    const res = await OneBssApi.retryCustomerPayment(p.id);
    setBusy('');
    if (res.ok && res.data?.success !== false) toast.success(res.data.message || 'Recharge done.');
    else toast.error(res.data?.message || 'The recharge could not be done.');
    if (res.data?.data) setData(res.data.data);
  };

  const status = !login.exists ? ['Not given', '#64748b', '#f1f5f9'] : !login.enabled ? ['Off', '#b91c1c', '#fee2e2'] : login.locked ? ['Locked 15 min', '#b45309', '#fef3c7'] : ['On', '#047857', '#d1fae5'];

  return (
    <View style={[st.box, asSetting && { marginTop: 12 }]}>
      <View style={st.head}>
        <Feather name="user-check" size={15} color="#0f766e" />
        <Text style={st.title}>Customer login</Text>
        <Text style={[st.pill, { color: status[1], backgroundColor: status[2] }]}>{status[0]}</Text>
        <View style={{ flex: 1 }} />
        {editable && !isMobile ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {login.exists ? (
              <TouchableOpacity style={st.btn} onPress={toggle} disabled={busy === 'toggle'}>
                {busy === 'toggle' ? <ActivityIndicator size="small" color="#0f766e" /> : <Feather name="power" size={13} color="#0f766e" />}
                <Text style={st.btnText}>{login.enabled ? 'Turn off' : 'Turn on'}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={[st.btn, st.btnMain]} onPress={openPw}>
              <Feather name="key" size={13} color="#fff" />
              <Text style={[st.btnText, { color: '#fff' }]}>{login.exists ? 'Change password' : 'Give login'}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <View style={st.body}>
        <Text style={st.line}>
          <Text style={st.lbl}>Logs in with  </Text>
          {ids.length ? ids.join(' · ') : '—'}
        </Text>
        {login.exists ? (
          <Text style={st.line}>
            <Text style={st.lbl}>Last login  </Text>
            {login.last_login_at ? when(login.last_login_at) : 'never'}
            {login.must_change ? '  ·  has not changed the password yet' : ''}
          </Text>
        ) : null}
        {login.exists ? <Text style={st.line}><Text style={st.lbl}>Password  </Text>{login.portal_internet_id ? `Portal password${portalName ? ` of ${portalName}` : ''}` : 'Set for this login'}</Text> : null}
        <Text style={st.line}><Text style={st.lbl}>Login page  </Text>{typeof window !== 'undefined' && window.location?.origin ? `${window.location.origin}${window.location.pathname}` : 'the app'} (the same page as yours)</Text>
        {shownPw ? <Note tone="success" text={`New password: ${shownPw} — give it to the customer now; it is not shown again.`} /> : null}
        {editable && isMobile ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <TouchableOpacity style={[st.btn, st.btnMain, { flex: 1, justifyContent: 'center' }]} onPress={openPw}>
              <Feather name="key" size={13} color="#fff" />
              <Text style={[st.btnText, { color: '#fff' }]}>{login.exists ? 'Change password' : 'Give login'}</Text>
            </TouchableOpacity>
            {login.exists ? (
              <TouchableOpacity style={[st.btn, { justifyContent: 'center' }]} onPress={toggle} disabled={busy === 'toggle'}>
                <Feather name="power" size={13} color="#0f766e" />
                <Text style={st.btnText}>{login.enabled ? 'Turn off' : 'Turn on'}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </View>

      {data.payments?.length ? (
        <View>
          <Text style={st.subHead}>Online payments by the customer</Text>
          {data.payments.map((p) => {
            const [c, bg] = TONE[p.state] || TONE.initiated;
            return (
              <View key={p.id} style={[st.payRow, isMobile && { flexDirection: 'column', alignItems: 'stretch', gap: 6 }]}>
                <View style={{ flex: 2, minWidth: 0 }}>
                  <Text style={st.payName} numberOfLines={1}>{p.package_name}</Text>
                  <Text style={st.paySub} numberOfLines={2}>
                    {(p.accounts || []).map((a) => a.label).join(' + ')} · {when(p.paid_at || p.created_at)} · {p.gateway.toUpperCase()} {p.txnid}{p.bank_ref ? ` · Ref ${p.bank_ref}` : ''}
                  </Text>
                  {p.message ? <Text style={st.payMsg}>{p.message}</Text> : null}
                </View>
                <View style={[{ flex: 1, alignItems: isMobile ? 'flex-start' : 'flex-end', gap: 2 }]}>
                  <Text style={st.payAmt}>{money(p.amount)}</Text>
                  <Text style={st.paySub}>operator {money(p.operator_price)}</Text>
                </View>
                <View style={{ width: isMobile ? 'auto' : 190, flexDirection: 'row', alignItems: 'center', justifyContent: isMobile ? 'flex-start' : 'flex-end', gap: 8 }}>
                  <Text style={[st.pill, { color: c, backgroundColor: bg }]}>{p.state_label}</Text>
                  {p.can_retry ? (
                    <TouchableOpacity style={st.btn} onPress={() => retry(p)} disabled={busy === `r${p.id}`}>
                      {busy === `r${p.id}` ? <ActivityIndicator size="small" color="#0f766e" /> : <Feather name="refresh-cw" size={12} color="#0f766e" />}
                      <Text style={st.btnText}>Try again</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      <ModalShell visible={pwFor} title={login.exists ? 'Change customer password' : 'Give customer login'} icon="key" onClose={() => setPwFor(false)} busy={busy === 'pw'} maxWidth={420}
        footer={<><Btn label="Cancel" kind="ghost" onPress={() => setPwFor(false)} disabled={busy === 'pw'} /><Btn label="Save" icon="check" onPress={savePw} loading={busy === 'pw'} disabled={!passwordChoiceReady(choice)} /></>}>
        <Text style={st.line}>The customer logs in with {ids.length > 1 ? `${ids.slice(0, -1).join(', ')} or ${ids[ids.length - 1]}` : (ids[0] || 'their Customer ID')} and this password.</Text>
        {login.exists ? <Note tone="warn" text="The old password stops working and the customer is logged out on every device." /> : null}
        <View style={{ marginTop: 12 }}>{pwFor ? <CustomerPasswordChoice value={choice} onChange={setChoice} accounts={portalAccounts} /> : null}</View>
      </ModalShell>
    </View>
  );
};

const st = StyleSheet.create({
  box: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginTop: 16, marginBottom: 16, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#eef2f6', backgroundColor: '#f8fafc', flexWrap: 'wrap' },
  title: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  pill: { fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  body: { paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  line: { fontSize: 12.5, color: '#0f172a', lineHeight: 19 },
  lbl: { color: '#64748b', fontWeight: '700' },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: '#99f6e4', borderRadius: 8, paddingHorizontal: 10, height: 32, backgroundColor: '#fff' },
  btnMain: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  btnText: { fontSize: 12.5, fontWeight: '700', color: '#0f766e' },
  subHead: { fontSize: 11, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4, borderTopWidth: 1, borderTopColor: '#eef2f6' },
  payRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  payName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  paySub: { fontSize: 11.5, color: '#64748b' },
  payMsg: { fontSize: 11.5, color: '#b45309', marginTop: 2 },
  payAmt: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
});
