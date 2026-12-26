// The customer's login password: the portal password the internet account already has in RADIUS, or a
// new one. Used when online recharge is turned on (OnlineRechargeSetupModal) and in Settings (CustomerAppLoginPanel).
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../services/oneBssApi';
import { SafeSelect } from './SafeSelect';

export const makePassword = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  const rnd = typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto.getRandomValues(new Uint32Array(8)) : Array.from({ length: 8 }, () => Math.floor(Math.random() * 1e9));
  for (let i = 0; i < 8; i += 1) out += chars[rnd[i] % chars.length];
  return out;
};

/** value: { mode: 'portal' | 'new', internetId, password } */
export const passwordChoiceReady = (v) => (v?.mode === 'portal' ? !!v.internetId : (v?.password || '').length >= 6);
export const savePasswordChoice = (custId, v) => (v.mode === 'portal' ? OneBssApi.setCustomerPortalPassword(custId, v.internetId) : OneBssApi.setCustomerLoginPassword(custId, v.password));

export const CustomerPasswordChoice = ({ value, onChange, accounts = [], canView = true }) => {
  const [seen, setSeen] = useState({ id: null, text: '' });
  const [reading, setReading] = useState(false);
  const show = async () => {
    setReading(true);
    const res = await OneBssApi.viewInternetPassword(value.internetId);
    setReading(false);
    const p = res.data?.results?.password ?? res.data?.password;
    setSeen({ id: value.internetId, text: res.ok && p ? String(p) : (res.data?.message || 'RADIUS did not give the password.') });
  };
  const options = [
    ...(accounts.length ? [{ id: 'portal', title: 'Use the existing portal password', sub: 'The customer already has it. Nothing changes in RADIUS.' }] : []),
    { id: 'new', title: 'Set a new password', sub: 'Only for this login. The router (PPPoE) password stays the same.' },
  ];
  return (
    <View style={{ gap: 8 }}>
      {options.map((op) => {
        const on = value.mode === op.id;
        return (
          <View key={op.id} style={[s.opt, on && s.optOn]}>
            <TouchableOpacity style={s.optHead} onPress={() => onChange({ ...value, mode: op.id })} accessibilityRole="radio" accessibilityState={{ checked: on }}>
              <View style={[s.radio, on && { borderColor: '#10b981' }]}>{on ? <View style={s.dot} /> : null}</View>
              <View style={{ flex: 1 }}>
                <Text style={s.title}>{op.title}</Text>
                <Text style={s.sub}>{op.sub}</Text>
              </View>
            </TouchableOpacity>
            {on && op.id === 'portal' ? (
              <View style={s.more}>
                {accounts.length > 1 ? (
                  <SafeSelect value={value.internetId ? String(value.internetId) : ''} title="Internet account" placeholder="Choose the account"
                    options={accounts.map((a) => ({ value: String(a.internet_id), label: a.username }))} onChange={(v) => onChange({ ...value, internetId: Number(v) || null })} />
                ) : null}
                {canView && value.internetId ? (
                  seen.id === value.internetId ? <Text style={s.seen} selectable>{seen.text}</Text> : (
                    <TouchableOpacity style={s.link} onPress={show} disabled={reading}>
                      <Feather name="eye" size={13} color="#0f766e" />
                      <Text style={s.linkText}>{reading ? 'Reading from RADIUS…' : 'Show the password'}</Text>
                    </TouchableOpacity>
                  )
                ) : null}
              </View>
            ) : null}
            {on && op.id === 'new' ? (
              <View style={[s.more, { flexDirection: 'row', alignItems: 'center' }]}>
                <TextInput style={s.input} value={value.password} onChangeText={(t) => onChange({ ...value, password: t })} autoCapitalize="none" autoCorrect={false}
                  placeholder="At least 6 characters" placeholderTextColor="#94a3b8" />
                <TouchableOpacity style={s.btn} onPress={() => onChange({ ...value, password: makePassword() })}>
                  <Feather name="refresh-cw" size={13} color="#0f766e" />
                  <Text style={s.linkText}>Suggest</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const s = StyleSheet.create({
  opt: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, backgroundColor: '#fff' },
  optOn: { borderColor: '#10b981', backgroundColor: '#f0fdf4' },
  optHead: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10b981' },
  title: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 11.5, color: '#64748b', marginTop: 1 },
  more: { paddingHorizontal: 11, paddingBottom: 11, paddingLeft: 39, gap: 8 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  linkText: { fontSize: 12.5, fontWeight: '700', color: '#0f766e' },
  seen: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  input: { flex: 1, minWidth: 0, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 9, height: 40, paddingHorizontal: 12, fontSize: 14.5, fontWeight: '700', color: '#0f172a', backgroundColor: '#fff', outlineStyle: 'none' },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: '#99f6e4', borderRadius: 9, paddingHorizontal: 12, height: 40, backgroundColor: '#fff' },
});
