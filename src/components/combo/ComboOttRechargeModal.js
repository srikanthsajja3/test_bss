// Internet + OTT combo recharge (combo_ott_recharge.php): renews one internet account and one
// OTT account of the same customer with an Internet + OTT combo of the operator.
// When the customer has several accounts of a kind the operator picks one; with one it is chosen.
//
// Props: visible, onClose, customer (internet_accounts / ott_accounts), onConfirm({ internet, ott, combo }) -> Promise<boolean>
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Btn, Note, aadhaarBlocksRecharge, SearchSelect, planTags, NewExpiryRow, addDays } from '../internet/shared';
import { NoCancelNote } from '../BilingualNote';
import { groupCombos, comboPlanKey, comboDurationLabel } from './comboGroups';
import { parseApiDate, formatApiDate } from '../CustomerAccountsOverview';
import { confirmDialog } from '../confirm/confirmDialog';

const ACCENT = '#0ea5e9';
const money = (v) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? '—' : `₹${Number(v).toFixed(2)}`);
const active = (d) => {
  const dt = parseApiDate(d);
  return !!(dt && dt.getTime() > Date.now());
};

const Pick = ({ on, title, sub, isActive, onPress }) => (
  <TouchableOpacity style={[s.acc, on && s.accOn]} onPress={onPress}>
    <View style={[s.radio, on && { borderColor: ACCENT }]}>{on ? <View style={s.radioDot} /> : null}</View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={s.accTitle} numberOfLines={1}>{title}</Text>
      <Text style={s.accSub} numberOfLines={1}>{sub}</Text>
    </View>
    <Text style={[s.pill, { backgroundColor: isActive ? '#dcfce7' : '#fee2e2', color: isActive ? '#15803d' : '#b91c1c' }]}>{isActive ? 'ACTIVE' : 'EXPIRED'}</Text>
  </TouchableOpacity>
);

export const ComboOttRechargeModal = ({ visible, inline = false, onClose, customer, onConfirm }) => {
  const internetAccounts = customer?.internet_accounts || [];
  const ottAccounts = customer?.ott_accounts || [];
  const [internetId, setInternetId] = useState(null);
  const [ottId, setOttId] = useState(null);
  const [opts, setOpts] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [comboId, setComboId] = useState(null);
  const [planKey, setPlanKey] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setInternetId(internetAccounts.length === 1 ? internetAccounts[0].internet_id : null);
    setOttId(ottAccounts.length === 1 ? ottAccounts[0].id : null);
    setOpts(null);
    setErr('');
    setComboId(null);
  }, [visible, customer?.cust_id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!visible || !internetId || !ottId) return;
    setLoading(true);
    setErr('');
    OneBssApi.getComboOttOptions(internetId, ottId).then((res) => {
      setLoading(false);
      if (!res.ok || res.data?.success === false) { setErr(res.data?.message || 'Could not load the combos'); setOpts(null); return; }
      const d = res.data.data;
      setOpts(d);
      // only one combo can be taken: pick it; otherwise the Plan and Sub plan are chosen
      const ok = (d.combos || []).filter((c) => c.allowed);
      setComboId(ok.length === 1 ? ok[0].combo_id : null);
      setPlanKey(null);
    });
  }, [visible, internetId, ottId]);

  const internetAcc = internetAccounts.find((a) => String(a.internet_id) === String(internetId)) || null;
  const ottAcc = ottAccounts.find((a) => String(a.id) === String(ottId)) || null;
  const combo = useMemo(() => (opts?.combos || []).find((c) => c.combo_id === comboId) || null, [opts, comboId]);
  const aadhaarBlocked = internetAcc ? aadhaarBlocksRecharge(internetAcc) : false;

  const confirm = async () => {
    if (!combo || !internetAcc || !ottAcc || busy) return;
    const ok0 = await confirmDialog({
      title: 'Recharge this combo?',
      description: 'The amount is debited from the wallet as soon as you continue. Internet is renewed first, then OTT.',
      lines: [['Internet', internetAcc.username || `Internet #${internetAcc.internet_id}`], ['Combo', combo.combo_name || combo.name || '—'], ['Amount', money(combo.price)]],
      confirmLabel: 'Yes, recharge',
    });
    if (!ok0) return;
    setBusy(true);
    const ok = await onConfirm({ internet: internetAcc, ott: ottAcc, combo });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <ModalShell inline={inline}
      visible={visible}
      title="Internet + OTT combo"
      icon="layers"
      iconColor={ACCENT}
      onClose={onClose}
      maxWidth={560}
      busy={busy}
      footer={(
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={busy} />
          <Btn label={combo ? `Recharge ${money(combo.price)}` : 'Recharge'} icon="check" onPress={confirm} loading={busy} disabled={!combo || !combo.allowed || aadhaarBlocked || busy} />
        </>
      )}
    >
      <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 12 }}>
        {internetAccounts.length > 1 ? (
          <View style={{ gap: 6 }}>
            <Text style={s.label}>Internet account</Text>
            {internetAccounts.map((a) => (
              <Pick key={a.internet_id} on={String(internetId) === String(a.internet_id)} title={a.username || `Internet #${a.internet_id}`}
                sub={`${a.plan_name || a.plan || ''}${a.expiration ? ` · till ${formatApiDate(a.expiration)}` : ''}`} isActive={active(a.expiration)} onPress={() => setInternetId(a.internet_id)} />
            ))}
          </View>
        ) : null}
        {ottAccounts.length > 1 ? (
          <View style={{ gap: 6 }}>
            <Text style={s.label}>OTT account</Text>
            {ottAccounts.map((a) => (
              <Pick key={a.id} on={String(ottId) === String(a.id)} title={a.subscriber_id ? `OTT ${a.subscriber_id}` : `OTT #${a.id}`}
                sub={`${a.package_name || 'No package yet'}${a.expiration ? ` · till ${formatApiDate(a.expiration)}` : ''}`} isActive={active(a.expiration)} onPress={() => setOttId(a.id)} />
            ))}
          </View>
        ) : null}

        {internetAcc && ottAcc ? (
          <View style={s.pair}>
            <View style={s.pairCol}>
              <Feather name="wifi" size={14} color="#0284c7" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.pairTitle} numberOfLines={1}>{internetAcc.username || `Internet #${internetAcc.internet_id}`}</Text>
                <Text style={s.pairSub}>{opts?.internet?.expiration ? `${opts.internet.is_active ? 'Active till' : 'Expired'} ${formatApiDate(opts.internet.expiration)}` : '—'}</Text>
              </View>
            </View>
            <View style={s.pairCol}>
              <Feather name="play-circle" size={14} color={ACCENT} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.pairTitle} numberOfLines={1}>{ottAcc.subscriber_id ? `OTT ${ottAcc.subscriber_id}` : `OTT #${ottAcc.id}`}</Text>
                <Text style={s.pairSub}>{opts?.ott?.expiration ? `${opts.ott.is_active ? 'Active till' : 'Expired'} ${formatApiDate(opts.ott.expiration)}` : (opts?.ott?.package_name || 'No package yet')}</Text>
              </View>
            </View>
          </View>
        ) : (
          <Text style={s.muted}>Choose the internet account and the OTT account to renew together.</Text>
        )}

        {aadhaarBlocked ? <Note text="Aadhaar is not verified for this internet account, so it can't be recharged yet." /> : null}
        {err ? <Note text={err} /> : null}
        {loading ? <ActivityIndicator color={ACCENT} style={{ margin: 20 }} /> : null}

        {opts && !loading ? (
          (opts.combos || []).length ? (
            <View style={{ gap: 6 }}>
              {(() => {
                // Plan, then Sub plan (duration)
                const groups = groupCombos(opts.combos);
                const pk = planKey || (combo ? comboPlanKey(combo) : (groups.length === 1 ? groups[0].key : null));
                const g = groups.find((x) => x.key === pk) || null;
                return (
                  <>
                    <Text style={s.label}>Plan ({groups.length})</Text>
                    <SearchSelect value={pk} accent={ACCENT} placeholder="Choose a plan…" searchPlaceholder="Search plan…" emptyText="No plan matches"
                      options={groups.map((x) => ({ value: x.key, label: x.name, tags: planTags('combo', 'ott') }))}
                      onChange={(k) => {
                        setPlanKey(k);
                        const ok = (groups.find((x) => x.key === k)?.combos || []).filter((c) => c.allowed);
                        setComboId(ok.length === 1 ? ok[0].combo_id : null);
                      }} />
                    <Text style={[s.label, { marginTop: 6 }]}>Sub plan{g ? ` (${g.combos.length})` : ''}</Text>
                    <SearchSelect value={comboId} accent={ACCENT} disabled={!g} placeholder={g ? 'Choose a sub plan…' : 'Choose a plan first'} searchPlaceholder="Search duration…" emptyText="No sub plan matches"
                      options={(g?.combos || []).map((c) => ({ value: c.combo_id, label: `${comboDurationLabel(c)} · ${money(c.price)}`, sub: c.allowed ? c.combo_name : (c.blocked_reason || 'Not available'), disabled: !c.allowed }))}
                      onChange={(id) => setComboId(Number(id))} />
                    {combo ? (
                      <Text style={s.comboSub} numberOfLines={2}>
                        {combo.internet.plan_name}{combo.internet.sub_plan_name ? ` · ${combo.internet.sub_plan_name}` : ''} + {combo.ott.plan_name} · {combo.ott.duration}
                      </Text>
                    ) : null}
                    {combo && Number(combo.internet?.validity) > 0 ? <NewExpiryRow value={addDays(null, combo.internet.validity)} note="Starts today" /> : null}
                  </>
                );
              })()}
            </View>
          ) : (
            <Note text="This operator has no Internet + OTT combos yet." />
          )
        ) : null}

        {combo ? (
          <View style={s.total}>
          </View>
        ) : null}
      </ScrollView>
      <NoCancelNote />
    </ModalShell>
  );
};

const s = StyleSheet.create({
  label: { fontSize: 11.5, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  muted: { fontSize: 12.5, color: '#64748b' },
  acc: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  accOn: { borderColor: ACCENT, backgroundColor: '#f0f9ff' },
  accTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  accSub: { fontSize: 11.5, color: '#64748b', marginTop: 2 },
  pill: { fontSize: 10, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: ACCENT },
  pair: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  pairCol: { flex: 1, minWidth: 200, flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 10, padding: 10 },
  pairTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  pairSub: { fontSize: 11.5, color: '#64748b', marginTop: 2 },
  combo: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  comboOn: { borderColor: ACCENT, backgroundColor: '#f0f9ff' },
  comboName: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  comboSub: { fontSize: 11.5, color: '#64748b', marginTop: 2 },
  blocked: { fontSize: 11.5, color: '#b45309', marginTop: 3 },
  price: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  save: { fontSize: 10.5, fontWeight: '700', color: '#10b981', marginTop: 2 },
  total: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, gap: 3 },
  totalLine: { fontSize: 12, color: '#475569' },
});
