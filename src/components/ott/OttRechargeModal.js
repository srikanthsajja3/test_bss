import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../../constants/theme';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Btn, KV, Note, SearchSelect, NewExpiryRow, addDays } from '../internet/shared';
import { NoCancelNote } from '../BilingualNote';
import { formatApiDate } from '../CustomerAccountsOverview';
import { confirmDialog } from '../confirm/confirmDialog';

export const OTT = '#0ea5e9';
const money = (v) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || isNaN(n) ? '—' : `₹${n.toFixed(2)}`;
};

/**
 * OTT Recharge / Renewal. Packages come from ott_recharge_plans.php at the operator's
 * price. While the current package is running only that package + duration can be renewed.
 *
 * Props: visible, onClose, account (raw ott_accounts[i]), onConfirm(subPlanId, plan) -> Promise<boolean>
 */
export const OttRechargeModal = ({ visible, inline = false, onClose, account, onConfirm }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [plans, setPlans] = useState([]);
  const [acc, setAcc] = useState(null);
  const [selected, setSelected] = useState(null);
  const [planKey, setPlanKey] = useState(null); // the package opened (its durations shown)
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible || !account) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      setSelected(null);
      setPlanKey(null);
      const res = await OneBssApi.getOttRechargePlans(account.id);
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) {
        setError(res.data?.message || `Could not load OTT packages (HTTP ${res.status}).`);
        return;
      }
      const d = res.data?.data || {};
      setPlans(d.plans || []);
      setAcc(d.account || null);
      // renewal: preselect the current package
      if (d.account?.is_active && d.account?.sub_plan_id) setSelected(d.account.sub_plan_id);
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, account?.id]);

  const isAdvance = !!acc?.is_active;
  const plan = plans.find((p) => selected != null && String(p.sub_plan_id) === String(selected)) || null;

  const confirm = async () => {
    if (!plan || submitting) return;
    const ok0 = await confirmDialog({
      title: isAdvance ? 'Renew this OTT account?' : 'Recharge this OTT account?',
      description: 'The amount is debited from the wallet as soon as you continue.',
      lines: [['OTT', account.subscriber_id || `#${account.id}`], ['Plan', plan.plan_name || plan.name || plan.duration || '—'], ['Amount', money(plan.price)]],
      confirmLabel: isAdvance ? 'Yes, renew' : 'Yes, recharge',
    });
    if (!ok0) return;
    setSubmitting(true);
    try {
      const ok = await onConfirm(plan.sub_plan_id, plan);
      if (ok) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  if (!account) return null;

  // packages (plans) first, then their durations (sub plans)
  const groups = [];
  plans.forEach((p) => {
    const key = String(p.plan_id ?? p.plan_name);
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, name: p.plan_name, providers: p.providers_list, subs: [] };
      groups.push(g);
    }
    g.subs.push(p);
  });
  groups.forEach((g) => g.subs.sort((x, y) => Number(x.validity_days || 0) - Number(y.validity_days || 0) || Number(x.price) - Number(y.price)));
  const openKey = planKey ?? (plan ? String(plan.plan_id ?? plan.plan_name) : null);
  const group = groups.find((g) => g.key === openKey) || null;

  // like the internet Recharge: a package drop-down (with search), then its durations
  const table = groups.length === 0 ? (
    <Text style={[styles.muted, { padding: 14 }]}>No OTT packages are assigned to this operator yet. Ask your admin to map them under Partners › OTT Plans.</Text>
  ) : (
    <View>
      <Text style={styles.sectionLabel}>PACKAGE ({groups.length})</Text>
      <SearchSelect
        value={openKey}
        disabled={submitting}
        accent={OTT}
        placeholder="Choose a package…"
        searchPlaceholder="Search package or app (e.g. Zee5)…"
        emptyText="No package matches"
        options={groups
          .filter((g) => !isAdvance || g.subs.some((p) => p.sub_plan_id === acc?.sub_plan_id))
          .map((g) => ({
            value: g.key,
            label: `${g.name}${g.subs.some((p) => p.sub_plan_id === acc?.sub_plan_id) ? '  (current)' : ''}`,
            sub: g.providers ? String(g.providers) : `from ${money(Math.min(...g.subs.map((p) => Number(p.price) || 0)))}`,
            search: `${g.providers || ''} ${g.subs.map((p) => p.duration).join(' ')}`,
          }))}
        onChange={(k) => {
          const g = groups.find((x) => x.key === String(k));
          if (!g) return;
          setPlanKey(g.key);
          setSelected(g.subs.length === 1 ? g.subs[0].sub_plan_id : null);
        }}
      />
      {group ? (
        <>
          <Text style={styles.sectionLabel}>DURATION ({group.subs.length})</Text>
          <SearchSelect
            value={selected}
            disabled={submitting}
            accent={OTT}
            placeholder="Choose a duration…"
            searchPlaceholder="Search duration…"
            emptyText="No duration matches"
            options={group.subs
              .filter((p) => !isAdvance || p.sub_plan_id === acc?.sub_plan_id)
              .map((p) => ({
                value: p.sub_plan_id,
                label: `${p.duration}${p.sub_plan_id === acc?.sub_plan_id ? '  (current)' : ''}`,
                sub: `${p.screens ? `${p.screens} screen${Number(p.screens) > 1 ? 's' : ''} · ` : ''}${money(p.price)}`,
              }))}
            onChange={(id) => setSelected(id)}
          />
        </>
      ) : null}
      {plan ? (
        <View style={styles.summary}>
          <KV label={isAdvance ? 'Renewing' : 'Package'} value={`${plan.plan_name} · ${plan.duration}`} bold />
          {plan.screens ? <KV label="Screens" value={String(plan.screens)} /> : null}
          <KV label="Price" value={money(plan.price)} bold />
          {Number(plan.validity_days) > 0 ? (
            <NewExpiryRow value={addDays(isAdvance ? acc?.expiration : null, plan.validity_days)} note={isAdvance ? `After ${formatApiDate(acc.expiration)}` : 'Starts today'} />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <ModalShell inline={inline}
      visible={visible}
      title={`${isAdvance ? 'Renewal' : 'Recharge'} — OTT ${account.subscriber_id || `#${account.id}`}`}
      icon={isAdvance ? 'fast-forward' : 'play-circle'}
      iconColor={OTT}
      onClose={onClose}
      maxWidth={wide ? 760 : 640}
      busy={submitting}
      footer={
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={submitting} />
          <Btn
            label={`${isAdvance ? 'Confirm Renewal' : 'Confirm Recharge'}${plan ? ` · ${money(plan.price)}` : ''}`}
            kind="orange"
            onPress={confirm}
            loading={submitting}
            disabled={!plan || loading}
          />
        </>
      }
    >
      <View style={styles.headerStrip}>
        <KV label="Current package" value={acc?.package_name ? `${acc.package_name} · ${acc.duration || ''}` : 'None yet'} />
        <KV label="Current expiry" value={acc?.expiration ? formatApiDate(acc.expiration) : 'Not active'} />
      </View>
      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={OTT} />
          <Text style={styles.muted}>Loading OTT packages…</Text>
        </View>
      ) : error ? (
        <Note tone="error" text={error} />
      ) : (
        <>
          <View style={styles.tableBox}>
            {table}
          </View>
        </>
      )}
      <NoCancelNote />
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  muted: { fontSize: 12, color: '#64748b' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 20, justifyContent: 'center' },
  headerStrip: { padding: 12, borderRadius: 10, backgroundColor: COLORS.bgSecondary, borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)', marginBottom: 10 },
  tableBox: { marginTop: 4 },
  sectionLabel: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.4, marginTop: 12, marginBottom: 6 },
  apps: { fontSize: 11.5, color: '#475569', marginTop: 6, lineHeight: 16 },
  summary: { marginTop: 16, padding: 12, borderRadius: 10, backgroundColor: COLORS.bgSecondary, borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)' },
  group: { borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', borderRadius: 10, backgroundColor: '#ffffff', overflow: 'hidden' },
  groupOn: { borderColor: OTT, backgroundColor: '#f8fcff' },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  subs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingBottom: 12, paddingLeft: 40 },
  sub: { padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  subOn: { borderColor: OTT, backgroundColor: '#e0f2fe' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: '#ffffff' },
  thRow: { backgroundColor: '#f8fafc', paddingVertical: 8 },
  trOn: { backgroundColor: '#f0f9ff' },
  th: { fontSize: 10, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { fontSize: 12, color: COLORS.textMain },
  tdSub: { fontSize: 11, color: '#64748b', marginTop: 1 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#94a3b8', alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: OTT },
});
