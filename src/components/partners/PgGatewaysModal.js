import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Btn, Note } from '../internet/shared';
import { OperatorSplitModal } from './EasebuzzSplit';

/**
 * Partner page › Payment Gateways (pg/pg_accounts.php): which GATEWAY ACCOUNT this operator uses
 *   - to add money, per wallet: one wallet = "Wallet"; separate wallets = Internet / IPTV / OTT
 *   - for its customers' online recharge
 * The accounts are made on the Payment Gateways page (the Super Distributor's, or the super admin's).
 * No account for a wallet = no online top-up for it (the operator is told to contact the admin).
 */
const KIND = {
  Single: { label: 'Wallet', sub: 'One wallet for Internet, IPTV and OTT', icon: 'credit-card', fg: '#059669' },
  Internet: { label: 'Internet wallet', sub: 'Pays Internet recharges and the Internet part of combos', icon: 'wifi', fg: '#2563eb' },
  IPTV: { label: 'IPTV wallet', sub: 'Pays IPTV recharges and the IPTV part of combos', icon: 'tv', fg: '#7c3aed' },
  OTT: { label: 'OTT wallet', sub: 'Pays OTT recharges', icon: 'play-circle', fg: '#0891b2' },
  customer: { label: 'Customer online recharge', sub: 'Customers of this operator pay with this account from their login', icon: 'smartphone', fg: '#0f766e' },
};
const GW_FG = { payu: '#16a34a', razorpay: '#2563eb', hdfc: '#b91c1c', easebuzz: '#7c3aed' };

/** Tile hint on the partner page. */
export const pgGatewaysHint = (p) => (p?.wallet_mode === 'split' ? 'Gateway account per wallet' : 'Gateway account for top-up');

export const PgGatewaysModal = ({ visible, partner, onClose, readOnly = false, stepLabel = null }) => {
  const pid = partner?.partner_id || partner?.id;
  const [data, setData] = useState(null);
  const [pick, setPick] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [split, setSplit] = useState(null); // Easebuzz split of this operator { account, operator, after }
  const { width } = useWindowDimensions();
  const cols = width >= 640 ? 3 : width >= 420 ? 2 : 1; // gateway boxes: equal width

  useEffect(() => {
    if (!visible || !pid) return;
    setData(null); setError('');
    OneBssApi.getPgAssignmentsFor(pid).then((res) => {
      if (!res.ok || res.data?.success === false) { setError(res.data?.message || 'Could not load the payment gateways'); return; }
      const op = (res.data.data.operators || [])[0];
      if (!op) { setError('This operator was not found.'); return; }
      setData({ ...res.data.data, op });
      setPick({ ...(op.assigned || {}) });
    });
  }, [visible, pid]);

  const op = data?.op;
  const purposes = op ? [...op.wallets.map((w) => `topup_${w}`), 'customer'] : [];
  const accounts = (data?.accounts || []).filter((a) => a.is_active);
  const changed = purposes.filter((pp) => Number(pick[pp] || 0) !== Number(op?.assigned?.[pp] || 0));
  const noTopup = op ? op.wallets.filter((w) => !Number(pick[`topup_${w}`] || 0)) : [];

  const save = async () => {
    setSaving(true);
    for (const pp of changed) {
      // eslint-disable-next-line no-await-in-loop
      const res = await OneBssApi.assignPgAccount(pid, pp, Number(pick[pp] || 0));
      if (!res.ok || res.data?.success === false) { setSaving(false); toast.error(res.data?.message || 'Could not save'); return; }
    }
    setSaving(false);
    toast.success(`Payment gateways saved for ${partner?.partner_name || 'the operator'}`);
    // a wallet top-up newly on an Easebuzz account: ask which split accounts and what % now
    const eb = changed.filter((pp) => pp.startsWith('topup_')).map((pp) => accounts.find((a) => a.id === Number(pick[pp] || 0))).find((a) => a && a.gateway === 'easebuzz');
    if (eb && !readOnly) { setSplit({ account: eb, operator: { partner_id: pid, partner_name: partner?.partner_name }, after: true }); return; }
    onClose();
  };
  const ebFor = (pp) => {
    const a = pp.startsWith('topup_') ? accounts.find((x) => x.id === Number(pick[pp] || 0)) : null;
    return a && a.gateway === 'easebuzz' && Number(op?.assigned?.[pp] || 0) === a.id ? a : null;
  };

  const section = (pp) => {
    const info = KIND[pp === 'customer' ? 'customer' : pp.slice(6)] || KIND.Single;
    const cur = Number(pick[pp] || 0);
    return (
      <View key={pp} style={s.card}>
        <View style={s.head}>
          <View style={[s.icon, { backgroundColor: `${info.fg}18` }]}><Feather name={info.icon} size={15} color={info.fg} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{info.label}</Text>
            <Text style={s.sub}>{info.sub}</Text>
          </View>
        </View>
        <View style={s.gwRow}>
          {accounts.map((a) => {
            const on = cur === a.id;
            return (
              <TouchableOpacity key={a.id} disabled={readOnly} onPress={() => setPick((o) => ({ ...o, [pp]: on ? 0 : a.id }))}
                style={[s.gw, { width: cols === 3 ? '32%' : cols === 2 ? '48.8%' : '100%' }, on && { borderColor: info.fg, backgroundColor: `${info.fg}0d` }]}>
                <Feather name={on ? 'check-circle' : 'circle'} size={17} color={on ? info.fg : '#94a3b8'} />
                <View style={{ flexShrink: 1 }}>
                  <Text style={s.gwName} numberOfLines={1}>{a.name}</Text>
                  <Text style={[s.gwSub, { color: GW_FG[a.gateway] || '#64748b' }]} numberOfLines={1}>{a.gateway_label}{a.owner_name === 'Super admin' ? ' · super admin' : ''}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
        {!cur ? <Text style={s.none}>No gateway — {pp === 'customer' ? 'customers can\'t pay online' : 'no online top-up for this wallet'}</Text> : null}
        {ebFor(pp) ? (
          <TouchableOpacity style={s.splitBtn} onPress={() => setSplit({ account: ebFor(pp), operator: { partner_id: pid, partner_name: partner?.partner_name } })}>
            <Feather name="git-branch" size={13} color="#7c3aed" />
            <Text style={s.splitBtnText}>{readOnly ? 'View Easebuzz split' : 'Easebuzz split — accounts & %'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <ModalShell
      visible={visible}
      title={`${stepLabel ? `${stepLabel} · ` : ''}Payment Gateways · ${partner?.partner_name || ''}`}
      icon="credit-card"
      iconColor="#0284c7"
      onClose={onClose}
      maxWidth={640}
      busy={saving}
      footer={(
        <>
          <Btn label={readOnly ? 'Close' : stepLabel ? 'Skip' : 'Cancel'} kind="ghost" onPress={onClose} disabled={saving} />
          {!readOnly ? <Btn label={stepLabel ? 'Save & next' : 'Save gateways'} icon="check" onPress={save} loading={saving} disabled={!data || !changed.length} /> : null}
        </>
      )}
    >
      {error ? <Note tone="error" text={error} /> : null}
      {!data && !error ? <ActivityIndicator color="#0284c7" style={{ marginVertical: 24 }} /> : null}
      {data ? (
        <View style={{ gap: 12 }}>
          {!accounts.length ? <Note tone="warn" text="There is no active gateway account yet. Add one on the Payment Gateways page first." /> : null}
          {purposes.map(section)}
          {noTopup.length && accounts.length ? (
            <Note tone="warn" text={`No gateway for the ${noTopup.map((k) => (KIND[k] || KIND.Single).label).join(', ')}: the operator can't add money to it online and is told to contact the admin.`} />
          ) : null}
        </View>
      ) : null}
      <OperatorSplitModal target={split} canEdit={!readOnly} onClose={() => { const after = split?.after; setSplit(null); if (after) onClose(); }} />
    </ModalShell>
  );
};

const s = StyleSheet.create({
  card: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, padding: 12, gap: 10, backgroundColor: '#ffffff' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 11.5, color: '#64748b', marginTop: 1 },
  gwRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  splitBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, height: 30, borderRadius: 8, borderWidth: 1, borderColor: '#ddd6fe', backgroundColor: '#f5f3ff' },
  splitBtnText: { fontSize: 12, fontWeight: '700', color: '#7c3aed' },
  gw: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  gwName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  gwSub: { fontSize: 11, color: '#64748b', marginTop: 1, fontWeight: '700' },
  none: { fontSize: 11.5, color: '#b45309' },
});
