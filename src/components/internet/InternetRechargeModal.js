import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { COLORS } from '../../constants/theme';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Btn, KV, Note, SearchSelect } from './shared';
import { formatApiDate } from '../CustomerAccountsOverview';
import { confirmDialog } from '../confirm/confirmDialog';

const money = (v) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || isNaN(n) ? '—' : `₹${n.toFixed(2)}`;
};

// Keep only sub-plans with is_mapped === true, and drop plans left with none.
export const filterMappedPlans = (plans) =>
  (Array.isArray(plans) ? plans : [])
    .map((p) => ({
      ...p,
      subplans: (Array.isArray(p.subplans) ? p.subplans : []).filter((sp) => sp.is_mapped === true || sp.is_mapped === 1 || sp.is_mapped === '1'),
    }))
    .filter((p) => p.subplans.length > 0);

/**
 * Recharge / Renewal modal for one internet account.
 * Plans come from internet_plan_mapping.php?partner_id=<account's operator>, filtered to mapped
 * sub-plans. The account's current package / sub-plan (from customer_lookup) is pre-selected
 * when it is mapped; the user can pick any other mapped package + sub-plan.
 *
 * Props:
 *  visible, onClose
 *  account      raw internet_accounts[i] (internet_id, partner_id, package_id, subplan_id, username, expiration…)
 *  advance      true = Renewal (plan still running), false = Recharge
 *  onConfirm(packageId, subPlanId) -> Promise<boolean>   performs the recharge; true closes the modal
 *  onChangePlan(account)  Renewal of a running account on another package (or one not in our BSS):
 *               nothing is booked for the expiry any more — it moves with Change plan instead
 */
export const InternetRechargeModal = ({ visible, inline = false, onClose, account, advance, onConfirm, renewalOnly = false, onChangePlan = null }) => {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [planId, setPlanId] = useState(null);
  const [subPlanId, setSubPlanId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [currentNotMapped, setCurrentNotMapped] = useState(false);

  useEffect(() => {
    if (!visible || !account) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError('');
      setPlans([]);
      setPlanId(null);
      setSubPlanId(null);
      setCurrentNotMapped(false);
      try {
        const res = await OneBssApi.getInternetPlans(account.partner_id);
        if (cancelled) return;
        const body = res.data || {};
        if (!res.ok || body.success === false) {
          setLoadError(body.message || `Could not load plans (HTTP ${res.status}).`);
          return;
        }
        let mapped = filterMappedPlans(Array.isArray(body.data) ? body.data : body.data?.data);
        if (advance && renewalOnly) {
          // Renewal: the current package only (another plan = Change plan)
          const cp = mapped.find((p) => String(p.plan_id) === String(account.package_id));
          const cs = cp?.subplans.find((sp) => String(sp.sub_plan_id) === String(account.subplan_id));
          // current package not in the plan list: it can't be renewed — Change plan moves it now
          if (cp && cs) mapped = [{ ...cp, subplans: [cs] }];
        }
        setPlans(mapped);
        if (mapped.length === 0) return;

        // Pre-select the account's current package / sub-plan if it is mapped
        const curPlan = mapped.find((p) => String(p.plan_id) === String(account.package_id));
        const curSub = curPlan?.subplans.find((sp) => String(sp.sub_plan_id) === String(account.subplan_id));
        if (curPlan && curSub) {
          setPlanId(curPlan.plan_id);
          setSubPlanId(curSub.sub_plan_id);
        } else if (advance) {
          // current package not in the plan list: Change plan (nothing is booked any more)
          setCurrentNotMapped(true);
        } else {
          setCurrentNotMapped(true);
          const p = curPlan || mapped[0];
          setPlanId(p.plan_id);
          setSubPlanId(p.subplans[0].sub_plan_id);
        }
      } catch (e) {
        if (!cancelled) setLoadError('Could not load plans.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, account?.internet_id, account?.partner_id]);

  const selectedPlan = useMemo(() => plans.find((p) => p.plan_id === planId) || null, [plans, planId]);
  const selectedSub = useMemo(() => selectedPlan?.subplans.find((sp) => sp.sub_plan_id === subPlanId) || null, [selectedPlan, subPlanId]);
  const isChange = selectedPlan && (String(selectedPlan.plan_id) !== String(account?.package_id) || String(selectedSub?.sub_plan_id) !== String(account?.subplan_id));

  const choosePlan = (p) => {
    if (submitting) return;
    setPlanId(p.plan_id);
    // keep the same duration if the new plan has one, else first sub-plan
    const sameValidity = p.subplans.find((sp) => selectedSub && sp.plan_validity === selectedSub.plan_validity);
    setSubPlanId((sameValidity || p.subplans[0]).sub_plan_id);
  };

  const confirm = async () => {
    if (!selectedPlan || !selectedSub || submitting) return;
    const ok0 = await confirmDialog({
      title: advance && !isChange ? 'Renew this internet account?' : 'Recharge this internet account?',
      description: 'The amount is debited from the wallet as soon as you continue.',
      lines: [['Account', account.username || `Internet #${account.internet_id}`], ['Plan', `${selectedPlan.plan_name} · ${selectedSub.sub_plan_name}`],
              ['Amount', money(selectedSub.mapped_price ?? selectedSub.base_price)]],
      confirmLabel: advance && !isChange ? 'Yes, renew' : 'Yes, recharge',
    });
    if (!ok0) return;
    setSubmitting(true);
    try {
      const ok = await onConfirm(selectedPlan.plan_id, selectedSub.sub_plan_id);
      if (ok) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  if (!account) return null;
  // a running account can only renew its own package; another one (or a package not in our BSS) = Change plan
  const needsChange = !!advance && (currentNotMapped || !!isChange);
  const title = advance ? 'Renewal' : 'Recharge';
  const currentPlanText = [account.package_name || (account.package_id ? `Package #${account.package_id}` : ''), account.subplan_name || (account.subplan_id ? `Sub plan #${account.subplan_id}` : '')].filter(Boolean).join(' · ');

  return (
    <ModalShell inline={inline}
      visible={visible}
      title={`${title} — ${account.username || `Internet #${account.internet_id}`}`}
      icon={advance ? 'fast-forward' : 'refresh-cw'}
      iconColor="#f97316"
      onClose={onClose}
      maxWidth={560}
      busy={submitting}
      footer={
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={submitting} />
          <Btn
            label={advance ? 'Confirm Renewal' : 'Confirm Recharge'}
            kind="orange"
            onPress={confirm}
            loading={submitting}
            disabled={!selectedSub || loading || needsChange}
          />
        </>
      }
    >
      <View style={styles.summary}>
        <KV label="Current plan" value={currentPlanText} />
        <KV label="Current expiry" value={formatApiDate(account.expiration)} />
      </View>

      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={COLORS.primary} />
          <Text style={styles.muted}>Loading plans…</Text>
        </View>
      ) : loadError ? (
        <Note tone="error" text={loadError} />
      ) : plans.length === 0 ? (
        <Note text="No internet plans are mapped to this operator yet. Ask your admin to map plans before recharging." />
      ) : (
        <>
          {needsChange ? (
            <View style={styles.changeBox}>
              <Text style={styles.changeText}>
                {currentNotMapped
                  ? `The current package is not in this operator's plan list, so it can't be renewed. Use Change plan to move the account to one of your plans now (active till ${formatApiDate(account.expiration)}).`
                  : `This account is active till ${formatApiDate(account.expiration)}. Renewal keeps the current package — use Change plan to move it to another plan now.`}
              </Text>
              {onChangePlan ? <Btn label="Change plan" icon="repeat" kind="orange" onPress={() => onChangePlan(account)} disabled={submitting} /> : null}
            </View>
          ) : currentNotMapped ? (
            <Note tone="info" text="The account's current plan is not mapped for this operator, so another plan has been pre-selected. Please confirm the package and sub plan." />
          ) : null}

          {advance && currentNotMapped ? null : (<>
          <Text style={styles.sectionLabel}>PACKAGE ({plans.length})</Text>
          <SearchSelect
            value={planId}
            disabled={submitting}
            placeholder="Choose a package…"
            searchPlaceholder="Search package or speed…"
            emptyText="No package matches"
            options={plans.map((p) => ({
              value: p.plan_id,
              label: `${p.plan_name}${String(p.plan_id) === String(account.package_id) ? '  (current)' : ''}`,
              tags: ['internet'],
              sub: p.data || '',
              search: p.subplans.map((sp) => `${sp.sub_plan_name} ${sp.plan_validity} days`).join(' '),
            }))}
            onChange={(id) => {
              const p = plans.find((x) => String(x.plan_id) === String(id));
              if (p) choosePlan(p);
            }}
          />

          {selectedPlan ? (
            <>
              <Text style={styles.sectionLabel}>SUB PLAN ({selectedPlan.subplans.length})</Text>
              <SearchSelect
                value={subPlanId}
                disabled={submitting}
                placeholder="Choose a sub plan…"
                searchPlaceholder="Search sub plan or days…"
                emptyText="No sub plan matches"
                options={selectedPlan.subplans.map((sp) => ({
                  value: sp.sub_plan_id,
                  label: `${sp.sub_plan_name}${String(selectedPlan.plan_id) === String(account.package_id) && String(sp.sub_plan_id) === String(account.subplan_id) ? '  (current)' : ''}`,
                  sub: `${sp.plan_validity} days · ${money(sp.mapped_price ?? sp.base_price)}`,
                }))}
                onChange={(id) => {
                  const sp = selectedPlan.subplans.find((x) => String(x.sub_plan_id) === String(id));
                  if (sp) setSubPlanId(sp.sub_plan_id);
                }}
              />
            </>
          ) : null}

          {selectedSub ? (
            <View style={[styles.summary, { marginTop: 16 }]}>
              <KV label={advance && !isChange ? 'Renewing' : 'New plan'} value={`${selectedPlan.plan_name} · ${selectedSub.sub_plan_name}`} bold />
              <KV label="Validity" value={`${selectedSub.plan_validity} days`} />
              <KV label="Price" value={money(selectedSub.mapped_price ?? selectedSub.base_price)} bold />

            </View>
          ) : null}

          </>)}
        </>
      )}
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  summary: { padding: 12, borderRadius: 10, backgroundColor: COLORS.bgSecondary, borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 20, justifyContent: 'center' },
  muted: { fontSize: 11, color: '#64748b', marginTop: 2 },
  changeBox: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 12, padding: 12, borderRadius: 10, backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa' },
  changeText: { flex: 1, minWidth: 220, fontSize: 13, color: '#9a3412', fontWeight: '600' },
  sectionLabel: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginTop: 16, marginBottom: 8 },
});
