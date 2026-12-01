// Operators waiting for review (partner_review.php). The super admin and the Super Distributor
// above an operator approve it with the operator's Internet (RADIUS) API token; the others see
// the list only.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Modal, StyleSheet, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { OneBssApi } from '../../services/oneBssApi';

export const PendingReviewPanel = ({ refreshSignal, onChanged }) => {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(true);
  const [target, setTarget] = useState(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    OneBssApi.pendingReviews().then((res) => {
      if (res.ok) setItems(res.data.pending || []);
    });
  }, []);
  useEffect(() => { load(); }, [load, refreshSignal]);

  if (!items.length) return null;

  const approve = async () => {
    if (!token.trim()) { setErr('Enter the Internet API token'); return; }
    setBusy(true);
    const res = await OneBssApi.approvePartner(target.partner_id, token.trim());
    setBusy(false);
    if (!res.ok) { setErr(res.data?.message || 'Could not approve'); return; }
    toast.success(res.data?.message || 'Approved');
    setTarget(null);
    load();
    onChanged && onChanged();
  };

  return (
    <View style={s.wrap}>
      <TouchableOpacity style={s.head} onPress={() => setOpen((v) => !v)} activeOpacity={0.8}>
        <View style={s.dot}><Feather name="clock" size={14} color="#b45309" /></View>
        <Text style={s.headText}>{items.length} operator{items.length > 1 ? 's' : ''} waiting for review</Text>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={16} color="#92400e" />
      </TouchableOpacity>
      {open ? items.map((p) => (
        <View key={p.partner_id} style={s.row}>
          <View style={{ flex: 1, minWidth: 180 }}>
            <Text style={s.name} numberOfLines={1}>{p.company_name}</Text>
            <Text style={s.meta} numberOfLines={1}>{p.partner_name} · {p.username} · {p.mobile}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={s.metaStrong} numberOfLines={1}>Under {p.parent_name} <Text style={s.meta}>({p.parent_label})</Text></Text>
            <Text style={s.meta} numberOfLines={1}>RADIUS partner #{p.radius_partner_id || '—'} · branch #{p.radius_branch_id || '—'}{p.created_by ? ` · by ${p.created_by}` : ''}</Text>
          </View>
          {p.can_review ? (
            <TouchableOpacity style={s.btn} onPress={() => { setTarget(p); setToken(''); setErr(''); }}>
              <Feather name="check-circle" size={14} color="#fff" />
              <Text style={s.btnText}>Review</Text>
            </TouchableOpacity>
          ) : (
            <Text style={s.waiting}>Waiting for approval</Text>
          )}
        </View>
      )) : null}

      <Modal visible={!!target} transparent animationType="fade" onRequestClose={() => setTarget(null)}>
        <View style={s.overlay}>
          <View style={s.card}>
            <Text style={s.title}>Approve {target?.company_name}</Text>
            <Text style={s.sub}>Enter the operator's Internet (RADIUS) API token. The account opens as soon as you approve.</Text>
            <View style={s.facts}>
              <Text style={s.fact}>Username  <Text style={s.factVal}>{target?.username}</Text></Text>
              <Text style={s.fact}>RADIUS partner  <Text style={s.factVal}>#{target?.radius_partner_id}</Text>  ·  branch  <Text style={s.factVal}>#{target?.radius_branch_id}</Text></Text>
            </View>
            <Text style={s.label}>Internet API token</Text>
            <TextInput
              style={[s.input, err && { borderColor: '#f87171' }]}
              value={token}
              onChangeText={(v) => { setToken(v); setErr(''); }}
              placeholder="Paste the RADIUS API token"
              placeholderTextColor="#94a3b8"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />
            {err ? <Text style={s.err}>{err}</Text> : null}
            <View style={s.actions}>
              <TouchableOpacity style={s.ghost} onPress={() => setTarget(null)}><Text style={s.ghostText}>Cancel</Text></TouchableOpacity>
              <TouchableOpacity style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={approve}>
                {busy ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={14} color="#fff" />}
                <Text style={s.btnText}>Approve</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const s = StyleSheet.create({
  wrap: { borderWidth: 1, borderColor: '#fde68a', backgroundColor: '#fffdf5', borderRadius: 12, marginBottom: 14, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 14, paddingVertical: 10 },
  dot: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#fef3c7', alignItems: 'center', justifyContent: 'center' },
  headText: { flex: 1, fontWeight: '800', color: '#92400e', fontSize: 13.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#fef3c7', flexWrap: 'wrap' },
  name: { fontWeight: '800', color: '#0f172a', fontSize: 13.5 },
  meta: { color: '#64748b', fontSize: 12, marginTop: 2, fontWeight: '400' },
  metaStrong: { color: '#334155', fontSize: 12.5, fontWeight: '700' },
  waiting: { color: '#b45309', fontSize: 12, fontWeight: '700' },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#10b981', paddingHorizontal: 14, height: 34, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: 440, maxWidth: '100%', backgroundColor: '#fff', borderRadius: 16, padding: 20, boxShadow: '0px 20px 50px rgba(15,23,42,0.25)' },
  title: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12.5, color: '#64748b', marginTop: 4, lineHeight: 18 },
  facts: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, marginTop: 14, gap: 4 },
  fact: { fontSize: 12, color: '#64748b' },
  factVal: { color: '#0f172a', fontWeight: '700' },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginTop: 14, marginBottom: 5 },
  input: { height: 40, borderWidth: 1, borderColor: '#dbe2ea', borderRadius: 9, paddingHorizontal: 11, fontSize: 14, color: '#0f172a' },
  err: { color: '#dc2626', fontSize: 12, marginTop: 5 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 18 },
  ghost: { paddingHorizontal: 14, height: 34, borderRadius: 8, justifyContent: 'center', backgroundColor: '#f1f5f9' },
  ghostText: { color: '#334155', fontWeight: '700', fontSize: 13 },
});
