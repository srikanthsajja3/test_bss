import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from './toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { ModalShell, Btn, Note, sharedStyles } from './internet/shared';

const fmt = (d) => {
  if (!d) return '';
  const t = new Date(String(d).replace(' ', 'T'));
  return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/**
 * A removed STB (replaced / deleted at IPTV) whose paid months are still waiting: move them,
 * with the internet binding and plan, to one of the customer's current STBs (iptv_replace_stb.php).
 */
export const IptvMoveStbModal = ({ account, onClose, onDone }) => {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    OneBssApi.getIptvReplaceStb(account.id).then((res) => {
      if (!live) return;
      if (!res.ok || !res.data?.success) { setErr(res.data?.message || 'Could not load the STBs'); return; }
      setD(res.data);
      if (res.data.stbs?.length === 1) setPick(res.data.stbs[0].id);
    });
    return () => { live = false; };
  }, [account.id]);

  const save = async () => {
    setSaving(true);
    const res = await OneBssApi.moveIptvToStb(account.id, pick);
    setSaving(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not move it'); return; }
    toast.success(res.data.message || 'Moved');
    onDone && onDone(res.data);
  };

  return (
    <ModalShell visible title="Move to another STB" icon="repeat" iconColor="#7c3aed" onClose={onClose} maxWidth={480} busy={saving}
      footer={(
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={saving} />
          <Btn label="Move" icon="check" onPress={save} loading={saving} disabled={!pick} />
        </>
      )}
    >
      {err ? <Note tone="error" text={err} /> : !d ? (
        <View style={{ paddingVertical: 18, alignItems: 'center' }}><ActivityIndicator color="#7c3aed" /></View>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 13, color: '#475569', lineHeight: 19 }}>
            STB <Text style={{ fontWeight: '800', color: '#0f172a' }}>{account.stb_box}</Text> is no longer at IPTV.
            {d.waiting_months ? ` ${d.waiting_months} paid month(s) are waiting to be renewed.` : ''} Move them to the customer's new STB:
          </Text>
          {!d.stbs.length ? <Note tone="warn" text="This customer has no other STB yet. Sync the IPTV account after the new STB is added at IPTV." /> : (
            <View style={{ gap: 6 }}>
              {d.stbs.map((b) => {
                const sel = pick === b.id;
                return (
                  <TouchableOpacity key={b.id} onPress={() => setPick(b.id)} disabled={saving}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: sel ? '#a78bfa' : '#e2e8f0', backgroundColor: sel ? '#f5f3ff' : '#fff' }}>
                    <Feather name={sel ? 'check-circle' : 'circle'} size={15} color={sel ? '#7c3aed' : '#94a3b8'} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a' }}>{b.device_name ? `${b.device_name} · ` : ''}STB {b.stb_box}</Text>
                      {b.expiry ? <Text style={{ fontSize: 11.5, color: '#64748b' }}>IPTV expiry {fmt(b.expiry)}</Text> : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
          <Note tone="info" text="Nothing is charged. The months are renewed on the new STB by the hourly IPTV renewal." />
          <Text style={[sharedStyles.label, { marginTop: 2 }]}>The old STB's recharges and transactions stay in its history.</Text>
        </View>
      )}
    </ModalShell>
  );
};

export default IptvMoveStbModal;
