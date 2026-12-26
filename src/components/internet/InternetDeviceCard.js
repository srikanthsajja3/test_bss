import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { toast } from '../toast/toast';

// Internet account page > "Device & TR069" card: MAC and the TR-069 (ONT) details as last
// read from RADIUS (internet_device_info.php). These change all the time, so the time they were
// read is shown above them, with Refresh to read them again now.
const when = (v) => {
  if (!v) return '';
  const d = new Date(String(v).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(v);
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const h = d.getHours() % 12 || 12;
  return `${String(d.getDate()).padStart(2, '0')} ${M[d.getMonth()]} ${d.getFullYear()}, ${h}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
};
const STATUS_COLOR = { success: '#10b981', danger: '#ef4444', warning: '#f59e0b' };

const Row = ({ label, value, color, bold }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
    <Text style={{ fontSize: 12, color: '#64748b' }}>{label}</Text>
    <Text style={{ fontSize: 13, fontWeight: bold ? '700' : '500', color: color || '#000000', flexShrink: 1, textAlign: 'right' }} numberOfLines={2}>{value}</Text>
  </View>
);

export const InternetDeviceCard = ({ internetId, isMobile = false }) => {
  const [st, setSt] = useState(null); // { device } | { error }
  const [busy, setBusy] = useState(false);
  const load = async (refresh = false) => {
    if (!internetId) return;
    if (refresh) setBusy(true);
    const res = await OneBssApi.getInternetDevice(internetId, refresh);
    if (refresh) setBusy(false);
    if (res.ok && res.data?.success) setSt(res.data);
    else {
      if (refresh) toast.error(res.data?.message || 'Could not read the device from RADIUS.');
      setSt((cur) => (res.data?.device !== undefined ? { ...(cur || {}), device: res.data.device } : cur || { error: res.data?.message || 'Not available' }));
    }
  };
  useEffect(() => { setSt(null); load(false); }, [internetId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (st?.error) return null; // older server / not set up: nothing shown
  const d = st?.device || null;
  const tr = d?.tr069 || null;
  const macs = d?.bind_mac_list?.length ? d.bind_mac_list.join(', ') : d?.mac_address || '';
  return (
    <View style={{ flex: 1, flexBasis: isMobile ? 'auto' : 280, minWidth: isMobile ? 0 : 260, backgroundColor: '#ffffff', borderRadius: 14, padding: isMobile ? 14 : 20, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
          <Feather name="hard-drive" size={16} color="#000000" />
          <Text style={{ fontSize: 15, fontWeight: '700', color: '#000000' }}>Device & TR069</Text>
        </View>
        <TouchableOpacity onPress={() => load(true)} disabled={busy} accessibilityLabel="Refresh device details"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 26, borderRadius: 7, borderWidth: 1, borderColor: '#99f6e4', backgroundColor: '#f0fdfa', opacity: busy ? 0.6 : 1 }}>
          {busy ? <ActivityIndicator size="small" color="#0f766e" /> : <Feather name="refresh-cw" size={12} color="#0f766e" />}
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0f766e' }}>Refresh</Text>
        </TouchableOpacity>
      </View>
      <Text style={{ fontSize: 11, color: '#94a3b8', marginTop: -6 }}>
        {!st ? 'Loading…' : d?.synced_at ? `As read from RADIUS on ${when(d.synced_at)}` : 'Not read from RADIUS yet - press Refresh'}
      </Text>
      {d ? (
        <>
          <Row label="MAC" value={macs || '—'} />
          {d.bind_mac !== null && d.bind_mac !== undefined ? <Row label="MAC binding" value={Number(d.bind_mac) ? 'On' : 'Off'} /> : null}
          {tr ? (
            <>
              <Row label="ONT status" value={tr.device_status || '—'} color={STATUS_COLOR[tr.device_status_color] || undefined} bold />
              {tr.manufacturer ? <Row label="Manufacturer" value={tr.manufacturer} /> : null}
              {tr.rx_power !== undefined && tr.rx_power !== null && tr.rx_power !== '' ? (
                <Row label="Rx power" value={`${tr.rx_power} dBm`} color={Number(tr.rx_power) < -27 ? '#ef4444' : Number(tr.rx_power) < -24 ? '#f59e0b' : '#10b981'} bold />
              ) : null}
              {tr.device_connected !== undefined && tr.device_connected !== null ? <Row label="Devices connected" value={String(tr.device_connected)} /> : null}
            </>
          ) : <Row label="TR069" value="No TR069 device reported" color="#64748b" />}
        </>
      ) : null}
    </View>
  );
};
