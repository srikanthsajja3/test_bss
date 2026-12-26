import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { toast } from '../toast/toast';
import { confirmDialog } from '../confirm/confirmDialog';
import { BcToggle, bcOrdinal } from '../partners/BillCycleTile';

// Internet account page > Settings: the account's own bill cycle (bill cycle is per internet
// account, not per customer / mobile). Saved on RADIUS (Update Customer) and here - bill_cycle.php.
export const InternetSettingsPanel = ({ internetId, username, canEdit = true, onChanged }) => {
  const [st, setSt] = useState(null); // { bill_cycle, operator } | { error }
  const [on, setOn] = useState(false);
  const [day, setDay] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await OneBssApi.getAccountBillCycle(internetId);
    if (!res.ok || !res.data?.success) { setSt({ error: res.data?.message || 'Could not load the bill cycle' }); return; }
    setSt(res.data);
    setOn(!!res.data.bill_cycle?.enabled);
    setDay(res.data.bill_cycle?.day || null);
  };
  useEffect(() => { setSt(null); if (internetId) load(); }, [internetId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!st) return <View style={{ padding: 30, alignItems: 'center' }}><ActivityIndicator color="#2563eb" /></View>;
  if (st.error) return <Text style={{ padding: 20, color: '#b91c1c' }}>{st.error}</Text>;

  const op = st.operator || {};
  const cur = st.bill_cycle || {};
  const days = op.days || [];
  const changed = on !== !!cur.enabled || (on && Number(day) !== Number(cur.day));
  const editable = canEdit && (op.enabled || cur.enabled); // operator off: can still be turned off

  const save = async () => {
    if (on && !day) { toast.warn('Choose the bill cycle date.'); return; }
    const ok = await confirmDialog({
      title: on ? 'Set the bill cycle?' : 'Turn the bill cycle off?',
      description: 'This is changed on RADIUS for this internet account only.',
      lines: [['Account', username || `Internet #${internetId}`], ['Bill cycle', on ? `${bcOrdinal(day)} of every month` : 'Off']],
      confirmLabel: 'Yes, save',
    });
    if (!ok) return;
    setBusy(true);
    const res = await OneBssApi.setAccountBillCycle(internetId, on, on ? Number(day) : null);
    setBusy(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not change the bill cycle.'); return; }
    toast.success(res.data.message || 'Saved');
    await load();
    if (onChanged) onChanged();
  };

  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', padding: 20, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: '#2563eb18', alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="calendar" size={17} color="#2563eb" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a' }}>Bill Cycle</Text>
          <Text style={{ fontSize: 12, color: '#64748b' }}>
            Now: {cur.enabled ? `${bcOrdinal(cur.day)} of every month` : 'Off'} · this internet account only
          </Text>
        </View>
        <BcToggle value={on} onChange={setOn} disabled={!editable || busy || (!op.enabled && !cur.enabled)} />
      </View>

      {!op.enabled ? (
        <Text style={{ fontSize: 12, color: '#b45309' }}>
          Bill cycle is off for this account's operator (Partner page › Plans & Setup › Bill Cycle).{cur.enabled ? ' It can only be turned off here.' : ''}
        </Text>
      ) : null}

      {on && op.enabled ? (
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>Date (the operator's dates)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {days.map((d) => {
              const sel = Number(day) === Number(d);
              return (
                <TouchableOpacity key={d} disabled={!editable || busy} onPress={() => setDay(d)}
                  style={{ width: 56, paddingVertical: 7, borderRadius: 8, alignItems: 'center', borderWidth: 1, borderColor: sel ? '#2563eb' : '#cbd5e1', backgroundColor: sel ? '#2563eb' : '#fff' }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: sel ? '#fff' : '#334155' }}>{bcOrdinal(d)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : null}

      {editable ? (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <TouchableOpacity onPress={save} disabled={!changed || busy}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18, height: 38, borderRadius: 9, backgroundColor: '#2563eb', opacity: !changed || busy ? 0.5 : 1 }}>
            {busy ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={14} color="#fff" />}
            <Text style={{ color: '#fff', fontWeight: '800' }}>Save</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
};
