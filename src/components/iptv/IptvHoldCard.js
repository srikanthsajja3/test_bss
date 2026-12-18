import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { OneBssApi, newClientRef } from '../../services/oneBssApi';
import { formatApiDate } from '../CustomerAccountsOverview';

/**
 * IPTV paid while the STB was not added yet (kept in the customer wallet, nothing sent to IPTV).
 * Refresh / Retrack reads the STB from IPTV again and sends the days left of the paid period
 * (iptv_retrack.php). Shows nothing when nothing is waiting.
 */
export const IptvHoldCard = ({ iptvId, readOnly = false, onDone, onState }) => {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const { width } = useWindowDimensions();
  const narrow = width < 640; // phones: the button goes under the text, full width

  const load = async () => {
    if (!iptvId) return;
    const res = await OneBssApi.getIptvRetrack(iptvId);
    const w = res.ok && res.data?.waiting ? res.data : null;
    setInfo(w);
    if (onState) onState(!!w);
  };
  useEffect(() => { load(); }, [iptvId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!info?.plan) return null;
  const p = info.plan;
  const go = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await OneBssApi.iptvRetrack(iptvId, newClientRef());
      const d = res.data || {};
      if (res.ok && d.success !== false) toast.success(d.message || 'Sent to IPTV');
      else if (d.recheck) toast.warning(d.message || 'IPTV did not confirm it — use Recheck');
      else toast.error(d.message || 'Refresh / Retrack failed');
      await load();
      if (onDone) onDone(d);
    } finally {
      setBusy(false);
    }
  };
  const tone = p.can_send ? { bg: '#eff6ff', bd: '#bfdbfe', fg: '#1e40af', ic: '#dbeafe' } : { bg: '#fffbeb', bd: '#fde68a', fg: '#92400e', ic: '#fef3c7' };
  return (
    <View style={{ flexDirection: narrow ? 'column' : 'row', alignItems: narrow ? 'stretch' : 'center', gap: narrow ? 10 : 12,
      padding: narrow ? 12 : 14, borderRadius: 12, borderWidth: 1, backgroundColor: tone.bg, borderColor: tone.bd, marginTop: 10 }}>
      {/* phones: no flex here - in a column "flex: 0" collapses this row and the button covers the text */}
      <View style={[{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }, narrow ? { alignSelf: 'stretch' } : { flex: 1, minWidth: 0 }]}>
        <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: tone.ic, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name={p.can_send ? 'inbox' : 'alert-circle'} size={16} color={tone.fg} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: narrow ? 13 : 14, fontWeight: '800', color: tone.fg }}>Paid till {formatApiDate(p.paid_till)}</Text>
          <Text style={{ fontSize: 12.5, color: tone.fg, marginTop: 2, lineHeight: 18 }}>
            {p.can_send ? 'Waiting for the STB. Once it is added at IPTV, press Refresh / Retrack.' : p.reason}
          </Text>
        </View>
      </View>
      {!readOnly ? (
        <TouchableOpacity onPress={go} disabled={busy}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 16, height: 38, borderRadius: 10,
            backgroundColor: '#7c3aed', opacity: busy ? 0.7 : 1, alignSelf: narrow ? 'stretch' : 'center' }}>
          {busy ? <ActivityIndicator size="small" color="#ffffff" /> : <Feather name="refresh-cw" size={14} color="#ffffff" />}
          <Text style={{ color: '#ffffff', fontSize: 13, fontWeight: '800' }}>Refresh / Retrack</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};
