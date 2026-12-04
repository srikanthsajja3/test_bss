import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from './toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { ModalShell, Btn, Note, sharedStyles } from './internet/shared';

/**
 * Move an IPTV customer to another of its operator's IPTV branches (iptv_branch_change.php).
 * The branch belongs to the Pioneer customer, so every STB of that customer moves.
 */
export const IptvBranchModal = ({ account, onClose, onDone }) => {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    OneBssApi.getIptvBranchChange(account.id).then((res) => {
      if (!live) return;
      if (!res.ok || !res.data?.success) { setErr(res.data?.message || 'Could not load the branches'); return; }
      setD(res.data);
      setPick(res.data.current?.branch_code || '');
    });
    return () => { live = false; };
  }, [account.id]);

  const current = d?.current?.branch_code || '';
  const save = async () => {
    setSaving(true);
    const res = await OneBssApi.changeIptvBranch(account.id, pick);
    setSaving(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not change the branch'); return; }
    toast.success(res.data.message || 'Branch changed');
    onDone && onDone(res.data);
  };

  return (
    <ModalShell
      visible
      title="Change IPTV Branch"
      icon="git-branch"
      iconColor="#7c3aed"
      onClose={onClose}
      maxWidth={460}
      busy={saving}
      footer={(
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={saving} />
          <Btn label="Change branch" icon="check" onPress={save} loading={saving} disabled={!d?.can_change || !pick || pick === current} />
        </>
      )}
    >
      {err ? <Note tone="error" text={err} /> : !d ? (
        <View style={{ paddingVertical: 18, alignItems: 'center' }}><ActivityIndicator color="#7c3aed" /></View>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 13, color: '#475569' }}>
            Current branch: <Text style={{ fontWeight: '800', color: '#0f172a' }}>{d.current?.branch_name || '—'}</Text>
          </Text>
          {!d.can_change ? <Note tone="warn" text={d.reason} /> : (
            <>
              <Text style={sharedStyles.label}>MOVE TO</Text>
              <View style={{ gap: 6 }}>
                {d.branches.map((b) => {
                  const sel = pick === b.branch_code;
                  return (
                    <TouchableOpacity key={b.branch_code} onPress={() => setPick(b.branch_code)} disabled={saving}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: sel ? '#a78bfa' : '#e2e8f0', backgroundColor: sel ? '#f5f3ff' : '#fff' }}>
                      <Feather name={sel ? 'check-circle' : 'circle'} size={15} color={sel ? '#7c3aed' : '#94a3b8'} />
                      <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: '#0f172a' }}>{b.branch_name}</Text>
                      {b.branch_code === current ? <Text style={{ fontSize: 11, color: '#64748b' }}>current</Text> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Note tone="info" text="Every STB of this IPTV customer moves to the new branch." />
            </>
          )}
        </View>
      )}
    </ModalShell>
  );
};

export default IptvBranchModal;
