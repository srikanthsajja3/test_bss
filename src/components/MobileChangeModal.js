import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from './toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { ModalShell, Btn, Note, sharedStyles } from './internet/shared';

const on = (v) => v === true || v === 1 || v === '1';

/** May this internet / IPTV account change its mobile: the operator allows it. An account on a
 *  running combo (combo_lock from customer_lookup.php) changes together with its combo partner
 *  (kind 'combo': IPTV and internet both). */
export const mobileChangeOk = (acc) => !!acc && on(acc.mobile_change_allowed);

/** Which pop-up the account's Edit opens: 'combo' while it is on a running combo. */
export const mobileChangeKind = (acc, own) => (acc?.combo_lock ? 'combo' : own);

/** Internet accounts of a customer that may change their mobile. */
export const mobileChangeAccounts = (customer) => {
  const list = customer?.internet_accounts || (customer?.internet_id ? [customer] : []);
  return list.filter((a) => a && a.internet_id && mobileChangeOk(a));
};

/** IPTV accounts of a customer that may change their mobile. */
export const mobileChangeIptv = (customer) => (customer?.iptv_accounts || []).filter(mobileChangeOk);

/** Any internet or IPTV account of the customer that may change its mobile. */
export const mobileChangeEnabled = (customer) => mobileChangeAccounts(customer).length > 0 || mobileChangeIptv(customer).length > 0;

const fmt = (d) => {
  if (!d) return '';
  const t = new Date(String(d).replace(' ', 'T'));
  return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/**
 * Change the mobile number of one or several internet accounts, OR of one or several IPTV
 * customers (kind) - separately: RADIUS allows one mobile on many accounts, Pioneer does not, so
 * each provider decides (customer_mobile_change.php). RADIUS / Pioneer first, then OneBSS.
 * initialInternetId / initialIptvId: the account the user was on (ticked first).
 */
export const MobileChangeModal = ({ customer, kind: kindProp = null, initialInternetId = null, initialIptvId = null, onClose, onDone }) => {
  const [kind, setKind] = useState(kindProp || (initialIptvId && !initialInternetId ? 'iptv' : 'internet'));
  const [combo, setCombo] = useState(null); // combo key picked (kind 'combo')
  const [d, setD] = useState(null); // GET result
  const [err, setErr] = useState('');
  const [net, setNet] = useState([]); // internet ids ticked
  const [tv, setTv] = useState([]); // IPTV keys ticked
  const [mobile, setMobile] = useState('');
  const [step, setStep] = useState('form');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    OneBssApi.checkMobileChange({ cust_id: customer?.cust_id, internet_id: initialInternetId, iptv_id: initialIptvId }).then((res) => {
      if (!live) return;
      if (!res.ok || !res.data?.success) { setErr(res.data?.message || 'Could not load the accounts'); return; }
      const data = res.data;
      setD(data);
      if (kind === 'combo') {
        const list = (data.combos || []);
        const start = list.find((c) => (initialInternetId && (c.internet_ids || []).map(String).includes(String(initialInternetId)))
          || (initialIptvId && String(c.iptv_id) === String(initialIptvId))) || list.find((c) => c.allowed);
        if (start && start.allowed) setCombo(start.key);
        else if (start && initialInternetId && (data.internet || []).some((a) => String(a.id) === String(initialInternetId) && a.iptv_kept)) {
          // the combo's IPTV has no STB: only the internet account changes (the IPTV keeps its number)
          setD(null); setKind('internet'); return;
        }
        return;
      }
      // only combo accounts of this kind: go straight to the combo change
      const own = (kind === 'iptv' ? (data.iptv || []) : (data.internet || [])).filter((x) => !x.on_combo || x.iptv_kept);
      if (!own.length && (data.combos || []).some((c) => c.allowed)) { setD(null); setKind('combo'); return; }
      const okNet = kind === 'internet' ? (data.internet || []).filter((a) => a.allowed) : [];
      const okTv = kind === 'iptv' ? (data.iptv || []).filter((g) => g.allowed) : [];
      const startNet = initialInternetId ? okNet.filter((a) => String(a.id) === String(initialInternetId)) : [];
      const startTv = initialIptvId ? okTv.filter((g) => g.ids.map(String).includes(String(initialIptvId))) : [];
      if (startNet.length || startTv.length) {
        setNet(startNet.map((a) => a.id));
        setTv(startTv.map((g) => g.key));
      } else if (okNet[0]) setNet([okNet[0].id]);
      else if (okTv[0]) setTv([okTv[0].key]);
    });
    return () => { live = false; };
  }, [customer?.cust_id, initialInternetId, initialIptvId, kind]);
  const switchKind = (k) => { setD(null); setNet([]); setTv([]); setCombo(null); setStep('form'); setKind(k); };
  const combos = d?.combos || [];
  const pickedCombo = combos.find((c) => c.key === combo) || null;

  const blockers = [];
  const picked = kind === 'combo' ? (pickedCombo ? 1 : 0) : net.length + tv.length;
  const valid = /^[6-9]\d{9}$/.test(mobile);
  const allCount = (d?.internet?.length || 0) + (d?.iptv?.length || 0) + (d?.ott?.length || 0);
  // every other account stays on the old number
  const leftBehind = d && kind === 'combo' ? (pickedCombo ? [
    ...(d.internet || []).filter((a) => !(pickedCombo.internet_ids || []).includes(a.id)).map((a) => a.label),
    ...(d.iptv || []).filter((g) => g.key !== pickedCombo.iptv_key).map((g) => g.label),
    ...(d.ott || []).map((o) => o.label),
  ] : []) : d ? [
    ...(d.internet || []).filter((a) => !net.includes(a.id)).map((a) => a.label),
    ...(d.iptv || []).filter((g) => !tv.includes(g.key)).map((g) => g.label),
    ...(d.ott || []).map((o) => o.label),
  ] : [];
  // other internet accounts stay on the old number: two numbers = two customers
  const leftInternet = !d || kind === 'iptv' ? [] : (d.internet || []).filter((a) => (kind === 'combo' ? !(pickedCombo?.internet_ids || []).includes(a.id) : !net.includes(a.id)));
  const newNo = valid ? mobile : 'The new number';
  const leftText = !leftBehind.length ? ''
    : leftInternet.length ? `${newNo} will be a separate customer with the accounts ticked here (their IPTV / OTT, combo and recharges go along). ${leftBehind.join(', ')} stay with the customer on ${d?.current_mobile}.`
      : kind === 'iptv' && (d?.internet || []).length ? `Only the IPTV number changes. The customer stays on ${d?.current_mobile} (its internet number).`
        : `${leftBehind.join(', ')} keep their number at the provider and stay with this customer.`;
  // accounts on a running combo are not listed (they change after the combo expires)
  // (an internet account whose combo IPTV has no STB is listed: it changes alone)
  const items = (kind === 'iptv' ? (d?.iptv || []) : (d?.internet || [])).filter((a) => !a.on_combo || a.iptv_kept);
  const toggle = (setter, val) => setter((l) => (l.includes(val) ? l.filter((x) => x !== val) : [...l, val]));

  const next = () => {
    if (!picked) { toast.error('Tick at least one account'); return; }
    if (blockers.length) { toast.error(blockers[0]); return; }
    if (!valid) { toast.error('Enter a valid 10-digit mobile number'); return; }
    if (d?.current_mobile && mobile === String(d.current_mobile)) { toast.error('That is already the customer\'s number'); return; }
    setStep('confirm');
  };
  const save = async () => {
    setSaving(true);
    const res = await OneBssApi.changeCustomerMobile(kind === 'combo'
      ? { cust_id: d.cust_id, combo_key: combo, mobile }
      : { cust_id: d.cust_id, internet_ids: net, iptv_keys: tv, mobile });
    setSaving(false);
    if (!res.ok || res.data?.success === false) {
      toast.error(res.data?.message || 'Could not change the mobile number');
      setStep('form');
      return;
    }
    if (res.data.failed?.length) toast.warning(res.data.message);
    else toast.success(res.data.message || 'Mobile number changed');
    onDone && onDone(res.data);
  };

  const Row = ({ checked, disabled, icon, color, label, sub, onPress }) => (
    <TouchableOpacity onPress={onPress} disabled={disabled || saving}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: checked ? '#6ee7b7' : '#e2e8f0', backgroundColor: checked ? '#ecfdf5' : disabled ? '#f8fafc' : '#fff', opacity: disabled ? 0.65 : 1 }}>
      <Feather name={checked ? 'check-square' : 'square'} size={16} color={checked ? '#059669' : '#94a3b8'} />
      <Feather name={icon} size={14} color={color} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a' }} numberOfLines={1}>{label}</Text>
        {sub ? <Text style={{ fontSize: 11.5, color: disabled ? '#b45309' : '#64748b' }} numberOfLines={2}>{sub}</Text> : null}
      </View>
    </TouchableOpacity>
  );
  const untilText = (a) => (a.until ? `${a.active ? 'Running till' : 'Expired'} ${fmt(a.until)}` : 'Not activated');

  return (
    <ModalShell
      visible
      title="Change Mobile Number"
      icon="smartphone"
      onClose={onClose}
      maxWidth={520}
      busy={saving}
      footer={(
        <>
          <Btn label={step === 'confirm' ? 'Back' : 'Cancel'} kind="ghost" onPress={step === 'confirm' ? () => setStep('form') : onClose} disabled={saving} />
          {step === 'form'
            ? <Btn label="Continue" icon="arrow-right" onPress={next} disabled={!d || !picked || !valid || blockers.length > 0} />
            : <Btn label="Yes, change" icon="check" onPress={save} loading={saving} />}
        </>
      )}
    >
      {err ? <Note tone="error" text={err} /> : !d ? (
        <View style={{ paddingVertical: 18, alignItems: 'center' }}><ActivityIndicator color="#059669" /></View>
      ) : step === 'form' && kind === 'combo' ? (
        <View style={{ gap: 12 }}>
          <View>
            <Text style={sharedStyles.label}>COMBO TO CHANGE (IPTV + INTERNET)</Text>
            <View style={{ gap: 6 }}>
              {combos.map((c) => (
                <Row key={`c${c.key}`} checked={combo === c.key} disabled={!c.allowed} icon="layers" color="#ea580c"
                  label={`${(c.internet_labels || []).join(', ')} + ${c.iptv_label}`}
                  sub={c.allowed ? `Combo ${c.combo_name || ''} · till ${fmt(c.until)}` : c.reason} onPress={() => setCombo(c.key)} />
              ))}
              {!combos.length ? <Note tone="warn" text="This customer has no running combo." /> : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={sharedStyles.label}>CURRENT</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#334155', paddingVertical: 10 }}>{d.current_mobile || '—'}</Text>
            </View>
            <View style={{ flex: 1.4 }}>
              <Text style={sharedStyles.label}>NEW MOBILE</Text>
              <TextInput style={sharedStyles.input} value={mobile} onChangeText={(v) => setMobile(v.replace(/\D/g, '').slice(-10))}
                placeholder="10-digit mobile" placeholderTextColor="#94a3b8" keyboardType="phone-pad" maxLength={10} />
            </View>
          </View>
          {pickedCombo ? (
            <Note tone="warn" text={`This is a combo: the number will change in both IPTV and Internet.${pickedCombo.iptv_stbs > 1 ? ` All ${pickedCombo.iptv_stbs} STBs of this IPTV customer get the new number.` : ''}`} />
          ) : null}
          {pickedCombo && leftBehind.length ? <Note tone="info" text={leftText} /> : null}
        </View>
      ) : step === 'form' ? (
        <View style={{ gap: 12 }}>
          {combos.some((c) => c.allowed) ? (
            <TouchableOpacity onPress={() => switchKind('combo')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Feather name="layers" size={13} color="#ea580c" />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#ea580c' }}>Accounts on a running combo: change IPTV + Internet together →</Text>
            </TouchableOpacity>
          ) : null}
          <View>
            <Text style={sharedStyles.label}>{kind === 'iptv' ? 'IPTV ACCOUNTS TO CHANGE' : 'INTERNET ACCOUNTS TO CHANGE'}</Text>
            <View style={{ gap: 6 }}>
              {kind === 'internet' ? items.map((a) => (
                <Row key={`n${a.id}`} checked={net.includes(a.id)} disabled={!a.allowed} icon="wifi" color="#059669"
                  label={a.label} sub={a.allowed ? `Internet · ${untilText(a)}` : a.reason} onPress={() => toggle(setNet, a.id)} />
              )) : items.map((g) => (
                <Row key={`t${g.key}`} checked={tv.includes(g.key)} disabled={!g.allowed} icon="tv" color="#7c3aed"
                  label={g.label} sub={g.allowed ? `IPTV · ${untilText(g)}${g.ids.length > 1 ? ' · all its STBs' : ''}` : g.reason} onPress={() => toggle(setTv, g.key)} />
              ))}
              {!items.length ? <Note tone="warn" text={`This customer has no ${kind === 'iptv' ? 'IPTV' : 'internet'} account to change.`} /> : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={sharedStyles.label}>CURRENT</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#334155', paddingVertical: 10 }}>{d.current_mobile || '—'}</Text>
            </View>
            <View style={{ flex: 1.4 }}>
              <Text style={sharedStyles.label}>NEW MOBILE</Text>
              <TextInput style={sharedStyles.input} value={mobile} onChangeText={(v) => setMobile(v.replace(/\D/g, '').slice(-10))}
                placeholder="10-digit mobile" placeholderTextColor="#94a3b8" keyboardType="phone-pad" maxLength={10} />
            </View>
          </View>
          {blockers.length ? blockers.map((b) => <Note key={b} tone="error" text={b} />)
            : picked && leftBehind.length && allCount > 1 ? <Note tone="info" text={leftText} />
            : picked ? <Note tone="info" text={`The new number is saved in ${kind === 'iptv' ? 'IPTV' : 'RADIUS'} first, then in OneBSS.`} /> : null}
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 14, color: '#0f172a', lineHeight: 20 }}>
            Change from <Text style={{ fontWeight: '800' }}>{d.current_mobile}</Text> to <Text style={{ fontWeight: '800', color: '#047857' }}>{mobile}</Text> for:
          </Text>
          {(kind === 'combo' && pickedCombo
            ? [{ label: `IPTV: ${pickedCombo.iptv_label}` }, ...(pickedCombo.internet_labels || []).map((l) => ({ label: `Internet: ${l}` }))]
            : [...(d.internet || []).filter((a) => net.includes(a.id)), ...(d.iptv || []).filter((g) => tv.includes(g.key))]).map((a) => (
            <Text key={a.label} style={{ fontSize: 13, color: '#0f172a' }}>• {a.label}</Text>
          ))}
          {kind === 'combo' ? <Note tone="warn" text="The number changes in both IPTV and Internet." /> : null}
          {leftText ? <Note tone={leftInternet.length ? 'warn' : 'info'} text={leftText} /> : null}
        </View>
      )}
    </ModalShell>
  );
};

export default MobileChangeModal;
