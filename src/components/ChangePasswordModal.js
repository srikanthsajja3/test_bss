// Change your own login password (change_password.php). Partners and staff start with the
// default password; this is the optional change, offered quietly from the profile area.
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Modal, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from './toast/toast';
import { OneBssApi } from '../services/oneBssApi';

export const ChangePasswordModal = ({ visible, onClose }) => {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState({ field: '', message: '' });
  useEffect(() => { if (visible) { setCur(''); setNext(''); setAgain(''); setErr({ field: '', message: '' }); } }, [visible]);

  const submit = async () => {
    if (!cur) return setErr({ field: 'current_password', message: 'Enter your current password' });
    if (next.length < 8 || !/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) return setErr({ field: 'new_password', message: 'At least 8 characters with letters and numbers' });
    if (next !== again) return setErr({ field: 'again', message: 'The two new passwords are different' });
    setBusy(true);
    const res = await OneBssApi.changeMyPassword(cur, next);
    setBusy(false);
    if (!res.ok) return setErr({ field: res.data?.field || '', message: res.data?.message || 'Could not change the password' });
    toast.success('Your password is changed');
    onClose && onClose();
  };

  const box = (label, value, set, field) => (
    <View style={{ marginTop: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput style={[s.input, err.field === field && { borderColor: '#f87171' }]} value={value} onChangeText={(v) => { set(v); setErr({ field: '', message: '' }); }}
        secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} onSubmitEditing={submit} />
      {err.field === field ? <Text style={s.err}>{err.message}</Text> : null}
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={s.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={s.icon}><Feather name="key" size={16} color="#0f766e" /></View>
            <Text style={s.title}>Change password</Text>
          </View>
          {box('Current password', cur, setCur, 'current_password')}
          {box('New password', next, setNext, 'new_password')}
          {box('New password again', again, setAgain, 'again')}
          {err.message && !['current_password', 'new_password', 'again'].includes(err.field) ? <Text style={[s.err, { marginTop: 10 }]}>{err.message}</Text> : null}
          <TouchableOpacity onPress={() => setShow((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
            <Feather name={show ? 'eye-off' : 'eye'} size={13} color="#64748b" />
            <Text style={{ fontSize: 12, color: '#64748b' }}>{show ? 'Hide' : 'Show'} passwords</Text>
          </TouchableOpacity>
          <View style={s.actions}>
            <TouchableOpacity style={s.ghost} onPress={onClose}><Text style={s.ghostText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity style={[s.btn, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
              {busy ? <ActivityIndicator size="small" color="#fff" /> : null}
              <Text style={s.btnText}>Change password</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: 400, maxWidth: '100%', backgroundColor: '#fff', borderRadius: 16, padding: 20, boxShadow: '0px 20px 50px rgba(15,23,42,0.25)' },
  icon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#f0fdfa', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 5 },
  input: { height: 40, borderWidth: 1, borderColor: '#dbe2ea', borderRadius: 9, paddingHorizontal: 11, fontSize: 14, color: '#0f172a' },
  err: { color: '#dc2626', fontSize: 12, marginTop: 4 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 18 },
  ghost: { paddingHorizontal: 14, height: 36, borderRadius: 9, justifyContent: 'center', backgroundColor: '#f1f5f9' },
  ghostText: { color: '#334155', fontWeight: '700', fontSize: 13 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#10b981', paddingHorizontal: 16, height: 36, borderRadius: 9 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
});
