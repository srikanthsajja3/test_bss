// Customer mode: what a customer sees after logging in with their internet username or Customer
// ID. Their accounts, the online recharges their operator turned on (price set by the operator),
// paying for one through the operator's gateway, and their payments.
//
// Paying: pg/customer_pay.php starts the order -> PayU / HDFC page (the browser comes back to
// #cpay=<gateway>:<txnid>) or the Razorpay popup -> the server checks the payment, credits the
// operator's wallet and recharges from it. This page only asks for the result.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, TextInput, useWindowDimensions } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { toast } from '../components/toast/toast';
import { CustomerApi, saveCustomerSession, getCustomerSession } from '../services/customerApi';
import { redirectToPayU } from '../services/payuService';
import { openRazorpayCheckout } from '../services/razorpayService';
import { redirectToHdfc } from '../services/hdfcService';
import { ModalShell, Btn, Note } from '../components/internet/shared';

const PENDING_KEY = 'onebss_customer_pending_pay';
const KIND = {
  internet: { label: 'Internet', icon: 'wifi', color: '#0f766e', bg: '#ccfbf1' },
  iptv: { label: 'IPTV', icon: 'tv', color: '#7c3aed', bg: '#ede9fe' },
  ott: { label: 'OTT', icon: 'film', color: '#0369a1', bg: '#e0f2fe' },
};
const STATE_TONE = {
  recharged: ['#047857', '#d1fae5'],
  recharge_pending: ['#b45309', '#fef3c7'],
  recharging: ['#b45309', '#fef3c7'],
  paid: ['#b45309', '#fef3c7'],
  recharge_failed: ['#b91c1c', '#fee2e2'],
  failed: ['#64748b', '#f1f5f9'],
  expired: ['#64748b', '#f1f5f9'],
  initiated: ['#64748b', '#f1f5f9'],
  review: ['#b45309', '#fef3c7'],
  recharge_cancelled: ['#64748b', '#f1f5f9'],
};
const FINAL = ['recharged', 'recharge_failed', 'recharge_cancelled', 'failed', 'expired', 'review'];

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const dateText = (d) => {
  if (!d) return '—';
  const t = new Date(String(d).replace(' ', 'T'));
  return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};
const remember = (v) => { try { if (v) localStorage.setItem(PENDING_KEY, v); else localStorage.removeItem(PENDING_KEY); } catch (e) {} };
const pendingRef = () => { try { return localStorage.getItem(PENDING_KEY) || ''; } catch (e) { return ''; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const Pill = ({ state, label }) => {
  const [c, bg] = STATE_TONE[state] || STATE_TONE.initiated;
  return <Text style={[st.pill, { color: c, backgroundColor: bg }]}>{label}</Text>;
};

const AccountChips = ({ accounts }) => (
  <View style={st.chips}>
    {(accounts || []).map((a) => {
      const k = KIND[a.kind] || KIND.internet;
      return (
        <View key={`${a.kind}${a.id}`} style={[st.chip, { backgroundColor: k.bg }]}>
          <Feather name={k.icon} size={11} color={k.color} />
          <Text style={[st.chipText, { color: k.color }]} numberOfLines={1}>{a.label}</Text>
        </View>
      );
    })}
  </View>
);

const Section = ({ title, icon, children, right }) => (
  <View style={st.section}>
    <View style={st.sectionHead}>
      <Feather name={icon} size={15} color="#0f766e" />
      <Text style={st.sectionTitle}>{title}</Text>
      <View style={{ flex: 1 }} />
      {right}
    </View>
    {children}
  </View>
);

const PasswordModal = ({ visible, onClose, forced }) => {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (visible) { setCur(''); setNext(''); setAgain(''); setErr(''); } }, [visible]);
  const save = async () => {
    if (next.length < 6) { setErr('The new password must have at least 6 characters.'); return; }
    if (next !== again) { setErr('The two new passwords are not the same.'); return; }
    setBusy(true);
    const res = await CustomerApi.changePassword(cur, next);
    setBusy(false);
    if (!res.ok) { setErr(res.data.message || 'Could not change the password.'); return; }
    const s = getCustomerSession();
    saveCustomerSession({ ...(s || {}), token: res.data.token, customer: { ...(s?.customer || {}), must_change: false } });
    toast.success('Password changed.');
    onClose(true);
  };
  const field = (label, value, set, auto) => (
    <View style={{ gap: 5, marginBottom: 12 }}>
      <Text style={st.label}>{label}</Text>
      <TextInput style={st.input} value={value} onChangeText={set} secureTextEntry autoComplete={auto} placeholderTextColor="#94a3b8" />
    </View>
  );
  return (
    <ModalShell visible={visible} title="Change password" icon="lock" onClose={() => onClose(false)} busy={busy} maxWidth={400}
      footer={<><Btn label={forced ? 'Later' : 'Cancel'} kind="ghost" onPress={() => onClose(false)} disabled={busy} /><Btn label="Save" icon="check" onPress={save} loading={busy} /></>}>
      {forced ? <View style={{ marginBottom: 12 }}><Note tone="info" text="Your operator set this password for you. Choose your own now." /></View> : null}
      {err ? <View style={{ marginBottom: 12 }}><Note tone="error" text={err} /></View> : null}
      {field('Current password', cur, setCur, 'current-password')}
      {field('New password', next, setNext, 'new-password')}
      {field('New password again', again, setAgain, 'new-password')}
    </ModalShell>
  );
};

export const CustomerPortalScreen = ({ onLogout }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 820;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(null); // the recharge being paid
  const [starting, setStarting] = useState(false);
  const [result, setResult] = useState(null); // { ref, payment, checking }
  const [retrying, setRetrying] = useState(0);
  const [pwOpen, setPwOpen] = useState(false);
  const askedPw = useRef(false);

  const load = useCallback(async () => {
    const res = await CustomerApi.portal();
    setLoading(false);
    if (!res.ok) { setErr(res.data.message || 'Could not load your page.'); return; }
    setErr('');
    setData(res.data.data);
    if (res.data.data.customer.must_change && !askedPw.current) { askedPw.current = true; setPwOpen(true); }
  }, []);

  // ask the server for one payment's result, a few times while the gateway settles it
  const check = useCallback(async (ref, payData = null) => {
    setResult({ ref, payment: null, checking: true });
    let last = null;
    for (let i = 0; i < 20; i += 1) {
      if (i > 0) await sleep(3500);
      const res = await CustomerApi.paymentStatus(ref, i === 0 ? payData : null);
      if (!res.ok) { last = { error: res.data.message }; if (res.status === 404 || res.status === 401) break; continue; }
      last = { payment: res.data.payment };
      setResult({ ref, payment: res.data.payment, checking: true });
      if (FINAL.includes(res.data.payment.state) || (res.data.payment.state === 'initiated' && i >= 4)) break;
    }
    remember('');
    setResult({ ref, payment: last?.payment || null, error: last?.error || null, checking: false });
    load();
  }, [load]);

  useEffect(() => {
    // back from PayU / HDFC (#cpay=<gateway>:<txnid>), or the page reloaded right after leaving
    let ref = '';
    try {
      const m = String(window.location.hash || '').match(/cpay=([^&]+)/);
      if (m) {
        ref = decodeURIComponent(m[1]);
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#customer`);
      }
    } catch (e) {}
    if (!ref) ref = pendingRef();
    if (ref) askedPw.current = true; // the payment result first; the password can wait
    load();
    if (ref) check(ref);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pay = async () => {
    if (!confirm) return;
    setStarting(true);
    const res = await CustomerApi.pay(confirm.id, confirm.price);
    if (!res.ok) {
      setStarting(false);
      toast.error(res.data.message || 'Could not start the payment.');
      if (res.data.price_changed) setConfirm((x) => (x ? { ...x, price: res.data.amount } : x));
      else setConfirm(null);
      load();
      return;
    }
    const d = res.data;
    remember(d.ref);
    if (d.gateway === 'payu') { redirectToPayU(d.payment_url, d.fields); return; }
    if (d.gateway === 'hdfc') { redirectToHdfc(d.payment_url); return; }
    if (d.gateway === 'easebuzz') { window.location.assign(d.payment_url); return; }
    // Razorpay: a popup on this page
    setStarting(false);
    setConfirm(null);
    const opened = await openRazorpayCheckout({ ...d, prefill: d.prefill }, {
      onSuccess: (resp) => check(d.ref, resp),
      onDismiss: () => check(d.ref),
      onFailure: () => check(d.ref),
    });
    if (!opened) { toast.error('Could not open the payment window. Try again.'); remember(''); }
  };

  const retry = async (p) => {
    setRetrying(p.id);
    const res = await CustomerApi.retry(p.id);
    setRetrying(0);
    if (res.ok) toast.success('Recharge done.');
    else toast.error(res.data.payment?.message || res.data.message || 'The recharge could not be done yet.');
    load();
  };

  const logout = () => { saveCustomerSession(null); onLogout && onLogout(); };

  const c = data?.customer;
  return (
    <View style={st.page}>
      <View style={st.topBar}>
        <View style={st.brand}>
          <MaterialCommunityIcons name="shield-check" size={20} color="#10b981" />
          <Text style={st.brandText}>OneBSS</Text>
        </View>
        <View style={{ flex: 1 }} />
        <TouchableOpacity style={st.topBtn} onPress={() => setPwOpen(true)}>
          <Feather name="lock" size={14} color="#cbd5e1" />
          {wide ? <Text style={st.topBtnText}>Password</Text> : null}
        </TouchableOpacity>
        <TouchableOpacity style={st.topBtn} onPress={logout}>
          <Feather name="log-out" size={14} color="#cbd5e1" />
          {wide ? <Text style={st.topBtnText}>Log out</Text> : null}
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={[st.body, wide && { paddingHorizontal: 28 }]}>
        <View style={st.hello}>
          <View style={st.avatar}><Text style={st.avatarText}>{(c?.name || 'C').trim().charAt(0).toUpperCase()}</Text></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={st.helloName} numberOfLines={1}>{c ? (c.name || `Customer #${c.cust_id}`) : ' '}</Text>
            <Text style={st.helloSub} numberOfLines={1}>{c ? `Customer ID ${c.cust_id}${c.mobile ? ` · ${c.mobile}` : ''}` : ' '}</Text>
          </View>
        </View>

        {loading ? <ActivityIndicator color="#0f766e" style={{ marginTop: 40 }} /> : null}
        {err ? <Note tone="error" text={err} /> : null}

        {data ? (
          <View style={[wide && { flexDirection: 'row', gap: 20, alignItems: 'flex-start' }]}>
            <View style={[wide && { flex: 3 }]}>
              <Section title="Recharge online" icon="zap">
                {!data.recharges.length ? (
                  <View style={st.empty}>
                    <Feather name="zap-off" size={22} color="#94a3b8" />
                    <Text style={st.emptyText}>Online recharge is not turned on for your accounts yet. Ask your operator to turn it on.</Text>
                  </View>
                ) : data.recharges.map((r) => (
                  <View key={r.id} style={[st.offer, !r.available && { opacity: 0.75 }]}>
                    <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                      <Text style={st.offerType}>{r.type_label}</Text>
                      <Text style={st.offerPlan} numberOfLines={2}>{r.plan}</Text>
                      {r.sub ? <Text style={st.offerSub} numberOfLines={2}>{r.sub}</Text> : null}
                      <AccountChips accounts={r.accounts} />
                      {r.available && r.note ? <Text style={st.offerSub}>{r.note}{r.full_price ? ` · full price ${money(r.full_price)}` : ''}</Text> : null}
                      {!r.available ? <Text style={st.reason}>{r.reason}</Text> : null}
                    </View>
                    <View style={st.offerRight}>
                      <Text style={st.price}>{money(r.price)}</Text>
                      <Text style={st.days}>{r.ends ? `till ${dateText(r.ends)}` : r.validity_days ? `${r.validity_days} days` : ''}</Text>
                      <TouchableOpacity style={[st.payBtn, !r.available && st.payBtnOff]} disabled={!r.available} onPress={() => setConfirm(r)}>
                        <Feather name="credit-card" size={14} color="#fff" />
                        <Text style={st.payBtnText}>Pay now</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </Section>

              <Section title="Payments" icon="clock">
                {!data.payments.length ? <Text style={st.muted}>No online payments yet.</Text> : data.payments.map((p) => (
                  <View key={p.id} style={st.payRow}>
                    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                      <Text style={st.payName} numberOfLines={1}>{p.package_name}</Text>
                      <Text style={st.paySub} numberOfLines={1}>
                        {dateText(p.paid_at || p.created_at)} · {(p.accounts || []).map((a) => a.label).join(' + ')}{p.bank_ref ? ` · Ref ${p.bank_ref}` : ''}
                      </Text>
                      {p.message ? <Text style={st.payMsg}>{p.message}</Text> : null}
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 6 }}>
                      <Text style={st.payAmt}>{money(p.amount)}</Text>
                      <Pill state={p.state} label={p.state_label} />
                      {p.can_retry ? (
                        <TouchableOpacity style={st.retry} onPress={() => retry(p)} disabled={retrying === p.id}>
                          {retrying === p.id ? <ActivityIndicator size="small" color="#0f766e" /> : <Feather name="refresh-cw" size={12} color="#0f766e" />}
                          <Text style={st.retryText}>Try again</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                ))}
              </Section>
            </View>

            <View style={[wide && { flex: 2 }]}>
              <Section title="My accounts" icon="layers">
                {!data.accounts.length ? <Text style={st.muted}>No accounts.</Text> : data.accounts.map((a) => {
                  const k = KIND[a.kind] || KIND.internet;
                  return (
                    <View key={`${a.kind}${a.id}`} style={st.accRow}>
                      <View style={[st.accIcon, { backgroundColor: k.bg }]}><Feather name={k.icon} size={15} color={k.color} /></View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={st.accName} numberOfLines={1}>{a.label}</Text>
                        <Text style={st.accSub} numberOfLines={1}>{[k.label, a.package].filter(Boolean).join(' · ')}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 3 }}>
                        <Text style={[st.status, { color: a.active ? '#047857' : '#b91c1c' }]}>{a.expiry ? (a.active ? 'Active' : 'Expired') : '—'}</Text>
                        <Text style={st.accSub}>{a.expiry ? `till ${dateText(a.expiry)}` : ''}</Text>
                      </View>
                    </View>
                  );
                })}
              </Section>
              {data.operators.length ? (
                <View style={st.opBox}>
                  <Feather name="phone" size={14} color="#475569" />
                  <Text style={st.opText}>
                    Your operator: {data.operators.map((o) => `${o.name}${o.mobile ? ` (${o.mobile})` : ''}`).join(', ')}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <ModalShell visible={!!confirm} title="Pay and recharge" icon="credit-card" onClose={() => !starting && setConfirm(null)} busy={starting} maxWidth={420}
        footer={<><Btn label="Cancel" kind="ghost" onPress={() => setConfirm(null)} disabled={starting} /><Btn label={confirm ? `Pay ${money(confirm.price)}` : 'Pay'} icon="lock" onPress={pay} loading={starting} /></>}>
        {confirm ? (
          <View style={{ gap: 10 }}>
            <Text style={st.offerType}>{confirm.type_label}</Text>
            <Text style={st.offerPlan}>{confirm.plan}</Text>
            {confirm.sub ? <Text style={st.offerSub}>{confirm.sub}</Text> : null}
            {confirm.note ? <Text style={st.offerSub}>{confirm.note}</Text> : null}
            <AccountChips accounts={confirm.accounts} />
            <View style={st.totalRow}><Text style={st.totalLbl}>Amount</Text><Text style={st.price}>{money(confirm.price)}</Text></View>
            {(() => {
              // still running: say that this comes after it, so nobody pays twice by mistake
              const till = confirm.accounts.map((a) => data.accounts.find((x) => x.kind === a.kind && x.id === a.id)).filter((x) => x && x.active).map((x) => x.expiry).sort()[0];
              return till ? <Note tone="warn" text={`You are already recharged till ${dateText(till)}. This payment is for the days after that.`} /> : null;
            })()}
            <Text style={st.muted}>You pay securely on the payment page. Your account is recharged as soon as the payment is confirmed.</Text>
          </View>
        ) : null}
      </ModalShell>

      <ModalShell visible={!!result} title="Payment" icon="credit-card" onClose={() => !result?.checking && setResult(null)} busy={!!result?.checking} maxWidth={420}
        footer={<Btn label={result?.checking ? 'Checking…' : 'Done'} onPress={() => setResult(null)} disabled={!!result?.checking} />}>
        {result ? (
          <View style={{ alignItems: 'center', gap: 10, paddingVertical: 6 }}>
            {result.checking && !(result.payment && FINAL.includes(result.payment.state)) ? (
              <>
                <ActivityIndicator color="#0f766e" size="large" />
                <Text style={st.resultTitle}>{result.payment?.state === 'paid' || result.payment?.state === 'recharging' ? 'Payment received — recharging…' : 'Checking your payment…'}</Text>
              </>
            ) : result.payment ? (
              <>
                <Feather
                  name={result.payment.state === 'recharged' ? 'check-circle' : ['recharge_failed', 'recharge_pending', 'review'].includes(result.payment.state) ? 'alert-circle' : 'x-circle'}
                  size={42}
                  color={result.payment.state === 'recharged' ? '#10b981' : ['recharge_failed', 'recharge_pending', 'review'].includes(result.payment.state) ? '#d97706' : '#94a3b8'}
                />
                <Text style={st.resultTitle}>{result.payment.state === 'recharged' ? 'Recharge successful' : result.payment.state_label}</Text>
                <Text style={st.resultSub}>{result.payment.package_name} · {money(result.payment.amount)}</Text>
                {result.payment.message ? <Text style={[st.resultSub, { color: '#92400e' }]}>{result.payment.message}</Text> : null}
                {['initiated', 'failed', 'expired'].includes(result.payment.state) ? <Text style={st.resultSub}>No money was taken for this. You can pay again.</Text> : null}
              </>
            ) : (
              <Text style={st.resultSub}>{result.error || 'Could not check the payment. It is shown under Payments once it is confirmed.'}</Text>
            )}
          </View>
        ) : null}
      </ModalShell>

      <PasswordModal visible={pwOpen} forced={!!c?.must_change} onClose={(changed) => { setPwOpen(false); if (changed) load(); }} />
    </View>
  );
};

const st = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f1f5f9' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#0f172a', paddingHorizontal: 16, height: 54 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandText: { color: '#fff', fontSize: 16, fontWeight: '800', letterSpacing: 0.3 },
  topBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 34, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.08)' },
  topBtnText: { color: '#e2e8f0', fontSize: 12.5, fontWeight: '700' },
  body: { padding: 16, paddingBottom: 48, maxWidth: 1160, width: '100%', alignSelf: 'center' },
  hello: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#0f766e', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 19, fontWeight: '800' },
  helloName: { fontSize: 19, fontWeight: '800', color: '#0f172a' },
  helloSub: { fontSize: 12.5, color: '#64748b', marginTop: 2 },
  section: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, marginBottom: 16, gap: 10 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  sectionTitle: { fontSize: 14.5, fontWeight: '800', color: '#0f172a' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 18, paddingHorizontal: 10 },
  emptyText: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 19 },
  offer: { flexDirection: 'row', gap: 12, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, padding: 14, backgroundColor: '#fcfdfd' },
  offerType: { fontSize: 11, fontWeight: '800', color: '#0f766e', textTransform: 'uppercase', letterSpacing: 0.4 },
  offerPlan: { fontSize: 15.5, fontWeight: '800', color: '#0f172a' },
  offerSub: { fontSize: 12.5, color: '#475569' },
  offerRight: { alignItems: 'flex-end', justifyContent: 'space-between', gap: 6 },
  price: { fontSize: 21, fontWeight: '800', color: '#0f172a' },
  days: { fontSize: 11.5, color: '#64748b', fontWeight: '600' },
  payBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#10b981', paddingHorizontal: 14, height: 38, borderRadius: 10 },
  payBtnOff: { backgroundColor: '#94a3b8' },
  payBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  reason: { fontSize: 12, color: '#b45309', fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, maxWidth: '100%' },
  chipText: { fontSize: 11.5, fontWeight: '700' },
  payRow: { flexDirection: 'row', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  payName: { fontSize: 13.5, fontWeight: '700', color: '#0f172a' },
  paySub: { fontSize: 11.5, color: '#64748b' },
  payMsg: { fontSize: 12, color: '#92400e', lineHeight: 17 },
  payAmt: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  pill: { fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: '#99f6e4', borderRadius: 8, paddingHorizontal: 9, height: 28 },
  retryText: { fontSize: 12, fontWeight: '700', color: '#0f766e' },
  accRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  accIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  accName: { fontSize: 13.5, fontWeight: '700', color: '#0f172a' },
  accSub: { fontSize: 11.5, color: '#64748b' },
  status: { fontSize: 12, fontWeight: '800' },
  opBox: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 4, marginBottom: 16 },
  opText: { fontSize: 12.5, color: '#475569', flex: 1 },
  muted: { fontSize: 12.5, color: '#64748b', lineHeight: 18 },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 10, marginTop: 4 },
  totalLbl: { fontSize: 13, fontWeight: '700', color: '#475569' },
  resultTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', textAlign: 'center' },
  resultSub: { fontSize: 13, color: '#475569', textAlign: 'center', lineHeight: 19 },
  label: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.3 },
  input: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, height: 40, paddingHorizontal: 12, fontSize: 14, color: '#0f172a', outlineStyle: 'none' },
});
