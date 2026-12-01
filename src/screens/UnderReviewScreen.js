// A new operator logs in before the super admin / Super Distributor approved it: this page only.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../components/toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { ChangePasswordModal } from '../components/ChangePasswordModal';

export const UnderReviewScreen = ({ user, onApproved, onLogout }) => {
  const [checking, setChecking] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);

  const check = async () => {
    setChecking(true);
    const res = await OneBssApi.myReviewStatus();
    setChecking(false);
    if (res.ok && res.data.review_status !== 'pending') {
      toast.success('Your account is approved');
      onApproved && onApproved();
    } else if (res.ok) {
      toast.info('Still under review');
    } else {
      toast.error(res.data?.message || 'Could not check');
    }
  };

  return (
    <View style={s.page}>
      <View style={s.card}>
        <View style={s.iconWrap}><Feather name="clock" size={30} color="#b45309" /></View>
        <Text style={s.title}>Your account is under review</Text>
        <Text style={s.body}>
          {user?.partner_name ? `${user.partner_name}, your` : 'Your'} operator account was created and is waiting for approval from the super admin or your Super Distributor.
          You can use OneBSS as soon as it is approved.
        </Text>
        <View style={s.steps}>
          {[['check', 'Account created in RADIUS and OneBSS', true], ['user-check', 'Review and RADIUS API token', false], ['play', 'Start adding customers', false]].map(([ic, t, ok], i) => (
            <View key={i} style={s.step}>
              <View style={[s.stepDot, ok ? s.stepOk : s.stepWait]}><Feather name={ic} size={12} color={ok ? '#fff' : '#94a3b8'} /></View>
              <Text style={[s.stepText, ok && { color: '#0f172a' }]}>{t}</Text>
            </View>
          ))}
        </View>
        <TouchableOpacity style={s.btn} onPress={check} disabled={checking}>
          {checking ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="refresh-cw" size={15} color="#fff" />}
          <Text style={s.btnText}>Check status</Text>
        </TouchableOpacity>
        <View style={s.links}>
          <TouchableOpacity onPress={() => setPwOpen(true)}><Text style={s.link}>Change password</Text></TouchableOpacity>
          <Text style={{ color: '#cbd5e1' }}>·</Text>
          <TouchableOpacity onPress={onLogout}><Text style={[s.link, { color: '#dc2626' }]}>Log out</Text></TouchableOpacity>
        </View>
      </View>
      <ChangePasswordModal visible={pwOpen} onClose={() => setPwOpen(false)} />
    </View>
  );
};

const s = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: '#f8fafc' },
  card: { width: 460, maxWidth: '100%', backgroundColor: '#fff', borderRadius: 18, padding: 28, alignItems: 'center', borderWidth: 1, borderColor: '#eef2f7', boxShadow: '0px 12px 36px rgba(15,23,42,0.08)' },
  iconWrap: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#fef3c7', alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  title: { fontSize: 20, fontWeight: '800', color: '#0f172a', textAlign: 'center' },
  body: { fontSize: 13.5, color: '#475569', textAlign: 'center', marginTop: 8, lineHeight: 20 },
  steps: { alignSelf: 'stretch', marginTop: 20, gap: 10, backgroundColor: '#f8fafc', borderRadius: 12, padding: 14 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  stepOk: { backgroundColor: '#10b981' },
  stepWait: { backgroundColor: '#e2e8f0' },
  stepText: { fontSize: 13, color: '#64748b', fontWeight: '600' },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#10b981', paddingHorizontal: 20, height: 42, borderRadius: 10, marginTop: 22 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  links: { flexDirection: 'row', gap: 10, marginTop: 16, alignItems: 'center' },
  link: { fontSize: 13, color: '#0f766e', fontWeight: '700' },
});
