import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from './toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { confirmDialog } from './confirm/confirmDialog';

/**
 * "Bound to internet <username>" on an IPTV / OTT page. A bound account is recharged from its
 * internet account; the super admin / Super Distributor (and their staff with "accounts.unbind")
 * can unbind it (account.can_unbind from customer_lookup.php), so it can be recharged on its own.
 */
export const UnbindLine = ({ kind, account, customer, onDone, readOnly = false }) => {
  const [busy, setBusy] = useState(false);
  if (!account?.internet_id) return null;
  const net = (customer?.internet_accounts || []).find((a) => String(a.internet_id) === String(account.internet_id));
  const name = net?.username || `#${account.internet_id}`;
  const what = kind === 'ott' ? 'OTT account' : 'STB';
  const unbind = async () => {
    const ok = await confirmDialog({
      title: `Unbind this ${what}?`,
      description: `It no longer follows the internet account ${name}: it can then be recharged on its own (IPTV: 1 / 3 / 6 / 12 months). It is bound again if it is recharged from an internet account.`,
      confirmLabel: 'Yes, unbind',
    });
    if (!ok) return;
    setBusy(true);
    const res = await OneBssApi.unbindAccount(kind, account.id);
    setBusy(false);
    if (!res.ok || res.data?.success === false) {
      toast.error(res.data?.message || 'Could not unbind.');
      return;
    }
    toast.success(res.data?.message || 'Unbound.');
    if (onDone) onDone();
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, padding: 8, borderRadius: 8, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' }}>
      <Feather name="link" size={13} color="#475569" />
      <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '600', color: '#334155' }}>Bound to internet {name}</Text>
      {account.can_unbind ? ( // the server decides (admins are otherwise view-only here)
        <TouchableOpacity onPress={unbind} disabled={busy} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: '#fecaca', backgroundColor: '#fff1f2' }}>
          {busy ? <ActivityIndicator size="small" color="#b91c1c" /> : <Feather name="scissors" size={11} color="#b91c1c" />}
          <Text style={{ fontSize: 11, fontWeight: '800', color: '#b91c1c' }}>Unbind</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

export default UnbindLine;
