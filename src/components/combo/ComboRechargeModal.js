import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../../constants/theme';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Btn, KV, Note, NewExpiryRow, addDays, isAadhaarVerified, aadhaarBlocksRecharge, isRadiusVerified, SearchSelect, planTags, SearchBox, matchesSearch, iptvLabel } from '../internet/shared';
import { NoCancelNote, ComboChangeNote, ChangePlanNote } from '../BilingualNote';
import { toast } from '../toast/toast';
import { groupCombos, comboPlanKey, comboDurationLabel } from './comboGroups';
import { parseApiDate, formatApiDate } from '../CustomerAccountsOverview';
import { FtaIncluded } from '../iptv/FtaIncluded';
import { IptvChannelsModal } from '../iptv/IptvChannelsModal';
import { pickFta, ownedChannels, overlapReason, selectedConflicts } from '../iptv/packRules';
import { confirmDialog } from '../confirm/confirmDialog';

const COMBO = '#ec4899';
const IPTV = '#8b5cf6';
const OTT = '#0284c7';
const money = (v) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || isNaN(n) ? '—' : `₹${n.toFixed(2)}`;
};
const isActiveDate = (d) => {
  const dt = parseApiDate(d);
  return !!(dt && dt.getTime() > Date.now());
};
const internetLabel = (a) => a?.username || `Internet #${a?.internet_id}`;
const stbLabel = (a) => iptvLabel(a);
const ottLabel = (a) => (a?.subscriber_id ? `OTT ${a.subscriber_id}` : `OTT #${a?.id}`);

// One selectable account row (used only when the customer has more than one of a kind)
const AccountOption = ({ on, title, sub, active, onPress, disabled }) => (
  <TouchableOpacity style={[styles.accRow, on && styles.accRowOn]} onPress={onPress} disabled={disabled}>
    <View style={[styles.radio, on && { borderColor: COMBO }]}>{on ? <View style={[styles.radioDot, { backgroundColor: COMBO }]} /> : null}</View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={[styles.accTitle, on && { color: '#9d174d' }]} numberOfLines={1}>{title}</Text>
      <Text style={styles.accSub} numberOfLines={1}>{sub}</Text>
    </View>
    <View style={[styles.statusPill, { backgroundColor: active ? '#dcfce7' : '#fee2e2' }]}>
      <Text style={[styles.statusPillText, { color: active ? '#15803d' : '#b91c1c' }]}>{active ? 'ACTIVE' : 'EXPIRED'}</Text>
    </View>
  </TouchableOpacity>
);

export const AddonList = ({ packs, selected, onToggle, disabled, emptyText, blockReason, conflictOf, searchLabel = 'packs' }) => {
  const [q, setQ] = useState('');
  const shown = useMemo(() => packs.filter((p) => matchesSearch(q, p.plan_name)), [packs, q]);
  if (packs.length === 0) return <Text style={[styles.muted, { padding: 12, textAlign: 'center' }]}>{emptyText}</Text>;
  return (
    <>
    {packs.length > 1 ? <SearchBox value={q} onChange={setQ} placeholder={`Search ${searchLabel}…`} count={shown.length} /> : null}
    <ScrollView style={styles.addonList} nestedScrollEnabled>
      {shown.length === 0 ? <Text style={[styles.muted, { padding: 12, textAlign: 'center' }]}>No package matches “{q.trim()}”.</Text> : null}
      {shown.map((p) => {
        const on = selected.has(p.sub_plan_id);
        // not selectable: one of its channels is already in the DPO / FTA / another add-on
        const blocked = !on && blockReason ? blockReason(p) : null;
        const clash = on && conflictOf ? conflictOf(p) : null;
        return (
          <TouchableOpacity
            key={p.sub_plan_id}
            style={[styles.addonRow, on && { backgroundColor: '#f5f3ff' }, blocked && { backgroundColor: '#f8fafc' }, clash && { backgroundColor: '#fef2f2' }]}
            onPress={() => !disabled && !blocked && onToggle(p.sub_plan_id)}
            disabled={disabled || !!blocked}
          >
            <View style={[styles.checkbox, on && { backgroundColor: IPTV, borderColor: IPTV }]}>{on ? <Feather name="check" size={12} color="#ffffff" /> : null}</View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.addonName, on && { color: '#5b21b6', fontWeight: '700' }, blocked && { color: '#94a3b8' }]} numberOfLines={1}>{p.plan_name}</Text>
              {blocked ? <Text style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }} numberOfLines={2}>{blocked}</Text> : null}
              {clash ? <Text style={{ fontSize: 11, color: '#b91c1c', fontWeight: '600', marginTop: 2 }} numberOfLines={2}>{clash} — remove it</Text> : null}
            </View>
            <Text style={[styles.addonPrice, blocked && { color: '#94a3b8' }]}>{money(p.price)}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
    </>
  );
};

/**
 * Combo Recharge: renews one internet account and one STB of this customer with an operator
 * combo (internet plan + IPTV DPO), plus optional IPTV Broadcaster / A-la-carte add-ons.
 * When the customer has several internet accounts or STBs, the operator picks one of each;
 * with a single one it is selected automatically.
 *
 * Props: visible, onClose, customer (customer_lookup record with internet_accounts / iptv_accounts),
 *        onConfirm({ internet, iptv, ott, combo, addonIds, total }) -> Promise<boolean>
 *        withOtt: Internet + IPTV + OTT combos (an OTT account is picked too); otherwise Internet + IPTV combos
 */
// embedded: shown inside the Renewal page (the combo was chosen there): no window, no account /
// plan pickers - the add-ons, the summary and the pay button only; presetComboId follows Renewal.
export const ComboRechargeModal = ({ visible, inline = false, onClose, customer, onConfirm, withOtt = false, onChangePlan = null, embedded = false, presetComboId = null }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const internetAccounts = customer?.internet_accounts || [];
  const iptvAccounts = customer?.iptv_accounts || [];
  const ottAccounts = withOtt ? customer?.ott_accounts || [] : [];

  const [internetId, setInternetId] = useState(null);
  const [iptvId, setIptvId] = useState(null);
  const [ottId, setOttId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [opts, setOpts] = useState(null);
  const [comboId, setComboId] = useState(null);
  const [addons, setAddons] = useState(new Set());
  const [tab, setTab] = useState('A-la-carte');
  const [planKey, setPlanKey] = useState(null); // the chosen combo Plan (its Sub plans = durations)
  const [channelsOf, setChannelsOf] = useState(null); // the combo's DPO whose channels (+ FTA) are shown
  const [submitting, setSubmitting] = useState(false);

  // open: auto-select when there is only one account of a kind
  useEffect(() => {
    if (!visible) return;
    setInternetId(internetAccounts.length === 1 ? internetAccounts[0].internet_id : null);
    setIptvId(iptvAccounts.length === 1 ? iptvAccounts[0].id : null);
    setOttId(ottAccounts.length === 1 ? ottAccounts[0].id : null);
    setOpts(null);
    setLoadError('');
    setComboId(null);
    setAddons(new Set());
    setTab('A-la-carte');
    setPlanKey(null);
  }, [visible, customer?.cust_id, withOtt]);

  const internetAcc = internetAccounts.find((a) => String(a.internet_id) === String(internetId)) || null;
  const iptvAcc = iptvAccounts.find((a) => String(a.id) === String(iptvId)) || null;
  const ottAcc = withOtt ? ottAccounts.find((a) => String(a.id) === String(ottId)) || null : null;
  const verified = internetAcc ? !aadhaarBlocksRecharge(internetAcc) : true; // ok to recharge as far as Aadhaar goes
  const custVerified = internetAcc ? isRadiusVerified(internetAcc) : true; // RADIUS "Verify Customer" done

  // load combos / add-ons for the chosen pair
  useEffect(() => {
    if (!visible || !internetId || !iptvId || (withOtt && !ottId)) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError('');
      setOpts(null);
      setComboId(null);
      setPlanKey(null);
      setAddons(new Set());
      const res = await OneBssApi.getComboRechargeOptions(internetId, iptvId, withOtt ? ottId : null);
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) {
        setLoadError(res.data?.message || `Could not load combo plans (HTTP ${res.status}).`);
        return;
      }
      const d = res.data?.data || {};
      // this window shows one kind: Internet + IPTV combos, or Internet + IPTV + OTT combos
      d.combos = (d.combos || []).filter((c) => (withOtt ? c.combo_type === 'iptv_ott' : c.combo_type !== 'iptv_ott'));
      setOpts(d);
      const allowed = (d.combos || []).filter((c) => c.allowed);
      const preset = customer?.preset_combo_id ? (d.combos || []).find((c) => String(c.combo_id) === String(customer.preset_combo_id)) : null;
      // a combo chosen in Recharge (renewal as a combo): that one
      if (preset) {
        setComboId(preset.combo_id);
        setPlanKey(comboPlanKey(preset));
      } else if (allowed.length === 1) {
        // renewal: preselect the only combo that matches, and the current add-ons (locked)
        setComboId(allowed[0].combo_id);
        setPlanKey(comboPlanKey(allowed[0]));
      } else {
        // one Plan only: open it (its Sub plan is still chosen)
        const g = groupCombos(d.combos || []);
        if (g.length === 1) setPlanKey(g[0].key);
      }
      if (d.iptv?.is_active) setAddons(new Set((d.locked_addon_ids || []).map(Number)));
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, internetId, iptvId, ottId, withOtt]);

  // embedded: the combo chosen in Renewal (changes there follow here without reloading)
  useEffect(() => {
    if (!embedded || !opts || !presetComboId) return;
    const c = (opts.combos || []).find((x) => String(x.combo_id) === String(presetComboId));
    if (c && c.combo_id !== comboId) {
      setComboId(c.combo_id);
      setPlanKey(comboPlanKey(c));
    }
  }, [embedded, opts, presetComboId]); // eslint-disable-line react-hooks/exhaustive-deps

  const combos = opts?.combos || [];
  const combo = combos.find((c) => c.combo_id === comboId) || null;
  const addonPacks = useMemo(() => [...(opts?.addons?.['A-la-carte'] || []), ...(opts?.addons?.Broadcaster || [])], [opts]);
  const chosenAddons = addonPacks.filter((p) => addons.has(p.sub_plan_id));
  // IPTV months = the combo's internet months (3 / 6 / 12-month combos); FTA and add-ons are
  // monthly prices, so they are charged x months. IPTV: first part now, the rest automatically.
  const months = combo ? Math.max(1, Number(combo.months || 1)) : 1;
  // IPTV ends with the internet: when one is still running, IPTV gets only the days in between
  // and its part of the price is for those days (combo.iptv_period / price_now from the server)
  const tvPeriod = combo?.iptv_period || null;
  const aligned = !!tvPeriod?.aligned;
  const monthFactor = aligned ? Number(tvPeriod.month_factor || 0) : months;
  const xMonths = (v) => Math.round(Number(v || 0) * monthFactor * 100) / 100;
  const xLabel = aligned ? ` × ${tvPeriod.days} days` : months > 1 ? ` × ${months}` : '';
  const comboNow = combo ? Number(combo.price_now ?? combo.price) : 0;
  const addonTotal = chosenAddons.reduce((s, p) => s + xMonths(p.price), 0);
  // FTA base pack: goes with the combo's DPO. Its price is INSIDE the combo price
  // (combo.fta_included); only an old, not-migrated combo charges it on top.
  const ftaPack = pickFta(opts?.fta);
  const ftaPrice = ftaPack ? xMonths(ftaPack.price) : 0;
  const ftaOnTop = !!combo && combo.fta_included === false && !ftaPack?.included;
  // what this combo does here (server): renew | iptv_only (IPTV only, matched to the internet) |
  // switch (another combo now, the expiry kept) - the last two have one fixed amount, no add-ons
  const mode = combo?.mode || 'renew';
  const restart = mode === 'restart';
  const fixedAmount = mode === 'iptv_only' || mode === 'switch' || restart;
  // restart (Internet + IPTV + OTT, internet running, OTT not): the amount is Change plan's -
  // the combo price less the internet's (and a lone STB's) unused value
  const [cpR, setCpR] = useState(null); // { option, days_left } | { missing: true }
  useEffect(() => {
    let live = true;
    setCpR(null);
    if (!restart || !combo || !internetAcc) return undefined;
    OneBssApi.getChangePlanOptions(internetAcc.internet_id).then((res) => {
      if (!live) return;
      const d = res.ok && res.data?.success !== false ? res.data.data || {} : {};
      const o = (d.options || []).find((x) => x.type === 'combo' && Number(x.id) === Number(combo.combo_id));
      setCpR(o ? { option: o, days_left: d.current?.days_left, why: null } : { missing: true, why: d.reason || 'This combo costs no more than the unused value of the internet now.' });
    });
    return () => { live = false; };
  }, [restart, combo?.combo_id, internetAcc?.internet_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = !combo ? 0 : restart ? Number(cpR?.option?.charge || 0) : fixedAmount ? Number(combo.price_now || 0) : comboNow + (ftaOnTop ? ftaPrice : 0) + addonTotal;
  const restartBlocked = restart && (!cpR || cpR.missing);
  const whatLine = combo && combo.what ? (
    <View style={styles.whatBox}>
      <Feather name={combo.allowed ? 'info' : 'alert-circle'} size={14} color={combo.allowed ? '#15803d' : '#b45309'} />
      <Text style={[styles.whatText, !combo.allowed && { color: '#92400e' }]}>{combo.what}</Text>
    </View>
  ) : null;
  const payLabel = mode === 'switch' ? 'Change combo' : mode === 'iptv_only' ? 'Renew IPTV' : restart ? 'Start all three today' : null;
  const iptvParts = combo?.iptv_period?.parts || [];
  const pendingMonths = (opts?.pending_schedule || []).filter((r) => r.status === 'waiting');
  // add-ons repeating a channel of the DPO / FTA / another add-on can't be taken
  const comboDpo = combo ? { plan_name: combo.iptv.plan_name, channel_ids: combo.iptv.channel_ids } : null;
  const basePacks = [comboDpo, ftaPack].filter(Boolean);
  const owned = ownedChannels([...basePacks, ...chosenAddons]);
  const conflicts = selectedConflicts(basePacks, chosenAddons);
  const addonsLocked = false; // an active STB keeps its packs till expiry; the new ones start after
  const wallet = opts?.wallet_balance;
  const shortWallet = combo && wallet !== undefined && wallet !== null && Number(wallet) < total;

  const toggle = (id) =>
    setAddons((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const confirm = async () => {
    if (!combo || !internetAcc || !iptvAcc || (withOtt && !ottAcc) || submitting) return;
    // the button stays on when the wallet is short: the toast says why (the note stays too)
    if (shortWallet) {
      toast.error(`Insufficient balance — the wallet has ${money(wallet)}, this needs ${money(total)}.`, { autoClose: 8000 });
      return;
    }
    const ok0 = await confirmDialog({
      title: mode === 'switch' ? 'Change to this combo now?' : mode === 'iptv_only' ? 'Renew the IPTV with this combo?' : restart ? 'Start Internet, IPTV and OTT today?' : 'Recharge this combo?',
      description: restart ? 'Internet, IPTV and OTT start today. The amount is debited from the wallet as soon as you continue.'
        : mode === 'switch' ? 'The expiry stays the same. The amount is debited from the wallet as soon as you continue.'
        : mode === 'iptv_only' ? 'Only the IPTV is renewed, up to the internet\'s expiry. The amount is debited from the wallet as soon as you continue.'
        : 'The amount is debited from the wallet as soon as you continue. Internet is renewed first, then IPTV' + (withOtt ? ' and OTT.' : '.'),
      lines: [['Internet', internetAcc.username || `Internet #${internetAcc.internet_id}`], ['STB', iptvLabel(iptvAcc)], ['Combo', combo.combo_name],
              ['Amount', money(total)]],
      confirmLabel: 'Yes, recharge',
    });
    if (!ok0) return;
    setSubmitting(true);
    try {
      const ok = await onConfirm({ internet: internetAcc, iptv: iptvAcc, ott: ottAcc, combo, addonIds: chosenAddons.map((p) => p.sub_plan_id), total });
      if (ok) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  if (!customer) return null;

  // one plain line about the dates (no boxes); a red note only when the pair can't take a combo
  const shortDate = (d) => formatApiDate(d).replace(/,.*$/, '');
  const dateBits = [
    opts?.internet?.is_active ? `Internet till ${shortDate(opts.internet.expiration)}` : null,
    opts?.iptv_paid_till || opts?.iptv?.is_active ? `STB till ${shortDate(opts.iptv_paid_till || opts.iptv.expiration)}` : null,
  ].filter(Boolean);
  const pairLine = dateBits.length
    ? `${dateBits.join(' · ')} — the combo starts after ${dateBits.length > 1 ? 'these dates' : 'that'} and both end together.${opts?.hidden_short > 0 ? ' Shorter combos are hidden.' : ''}`
    : null;

  // ---------- combo: Plan, then Sub plan (duration) ----------
  const groups = groupCombos(combos);
  const group = groups.find((g) => g.key === planKey) || null;
  const choosePlan = (k) => {
    if (submitting) return;
    setPlanKey(k);
    const g = groups.find((x) => x.key === k);
    const ok = g ? g.combos.filter((c) => c.allowed) : [];
    setComboId(ok.length === 1 ? ok[0].combo_id : null);
  };
  const comboTable = combos.length === 0 ? (
    <Text style={[styles.muted, { padding: 14 }]}>{opts?.hidden_short > 0
      ? `No combo is long enough — the STB is paid till ${formatApiDate(opts.iptv_paid_till)}. Recharge the internet alone, or ask your admin for a longer combo.`
      : `${withOtt ? 'No Internet + IPTV + OTT combo plans are set up for this operator yet.' : 'No combo plans are set up for this operator yet.'} Ask your admin to create them under Partners › Combo Plans.`}</Text>
  ) : (
    <View style={{ padding: 12, gap: 4 }}>
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 12 }}>
        <View style={{ flex: 1.4, minWidth: 0 }}>
          <Text style={styles.pickLabel}>PLAN ({groups.length})</Text>
          <SearchSelect
            value={planKey}
            disabled={submitting}
            accent={COMBO}
            placeholder="Choose a plan…"
            searchPlaceholder="Search plan, internet or DPO…"
            emptyText="No plan matches"
            options={groups.map((g) => ({
              value: g.key,
              label: g.name,
              tags: planTags('combo', g.combos[0]?.combo_type || (withOtt ? 'iptv_ott' : 'iptv')),
              sub: g.allowed ? '' : 'Not available now',
              search: g.combos.map((c) => `${c.combo_name} ${c.internet?.plan_name || ''} ${c.iptv?.plan_name || ''} ${c.ott?.plan_name || ''}`).join(' '),
            }))}
            onChange={choosePlan}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.pickLabel}>SUB PLAN{group ? ` (${group.combos.length})` : ''}</Text>
          <SearchSelect
            value={comboId}
            disabled={submitting || !group}
            accent={COMBO}
            placeholder={group ? 'Choose a sub plan…' : 'Choose a plan first'}
            searchPlaceholder="Search duration…"
            emptyText="No sub plan matches"
            options={(group?.combos || []).map((c) => ({
              value: c.combo_id,
              label: `${comboDurationLabel(c)} · ${money(c.price_now ?? c.price)}`,
              sub: !c.allowed ? (c.use_change_plan ? 'Internet is on another plan — use Change plan' : c.blocked_reason || 'Not available') : c.combo_name,
              disabled: !c.allowed,
            }))}
            onChange={(id) => !submitting && setComboId(Number(id))}
          />
        </View>
      </View>
      {combo ? (
        <View style={styles.pickCard}>
          <View style={styles.pickRow}>
            <Feather name="wifi" size={14} color="#0284c7" />
            <Text style={styles.td} numberOfLines={1}>{combo.internet.plan_name}{combo.internet.sub_plan_name ? ` · ${combo.internet.sub_plan_name}` : ''}</Text>
          </View>
          <View style={styles.pickRow}>
            <Feather name="tv" size={14} color="#7c3aed" />
            <Text style={[styles.td, { flexShrink: 1 }]} numberOfLines={1}>{combo.iptv.plan_name}</Text>
            <TouchableOpacity onPress={() => setChannelsOf({ sub_plan_id: combo.iptv.sub_plan_id, name: combo.iptv.plan_name })}>
              <Text style={styles.chanLink}>Channels</Text>
            </TouchableOpacity>
            {!ftaPack ? null : combo.fta_included === false && !ftaPack.included ? (
              <Text style={styles.tdSub}>+ FTA {money(Number(ftaPack.price) * Math.max(1, Number(combo.months || 1)))}</Text>
            ) : (
              <Text style={[styles.tdSub, { color: '#6d28d9', fontWeight: '700' }]}>FTA included</Text>
            )}
          </View>
          {!ftaPack ? <FtaIncluded compact fta={null} /> : null}
          {combo.ott ? (
            <View style={styles.pickRow}>
              <Feather name="play-circle" size={14} color={OTT} />
              <Text style={styles.td} numberOfLines={1}>{combo.ott.plan_name} · {combo.ott.duration}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  // ---------- add-ons ----------
  const addonTabs = [
    { key: 'A-la-carte', label: 'A-la-carte' },
    { key: 'Broadcaster', label: 'Broadcasters' },
  ];
  const addonPanel = (
    <View style={{ marginTop: 16 }}>
      <Text style={styles.sectionTitle}>IPTV add-ons <Text style={styles.sectionHint}>(optional)</Text></Text>
      <View style={styles.tabBar}>
        {addonTabs.map((t) => {
          const active = tab === t.key;
          const count = (opts?.addons?.[t.key] || []).filter((p) => addons.has(p.sub_plan_id)).length;
          return (
            <TouchableOpacity key={t.key} style={[styles.tab, active && styles.tabActive]} onPress={() => setTab(t.key)}>
              <Text style={[styles.tabText, active && { color: '#ffffff' }]}>{t.label}</Text>
              <View style={[styles.tabBadge, active && { backgroundColor: '#ffffff' }]}>
                <Text style={[styles.tabBadgeText, active && { color: IPTV }]}>{count}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
      <AddonList
        key={tab}
        packs={opts?.addons?.[tab] || []}
        selected={addons}
        onToggle={toggle}
        disabled={addonsLocked || submitting}
        blockReason={combo ? (p) => overlapReason(p, owned) : null}
        conflictOf={(p) => conflicts.get(p.sub_plan_id) || null}
        searchLabel={tab === 'Broadcaster' ? 'broadcasters' : 'channels'}
        emptyText={`No ${tab === 'Broadcaster' ? 'broadcaster packs' : 'a-la-carte channels'} are assigned to this operator.`}
      />
      {addonsLocked ? <Text style={[styles.muted, { marginTop: 6 }]}>Locked to the STB's current add-ons (renewal).</Text> : null}
    </View>
  );

  // ---------- summary ----------
  // the discount on each part (given by the Super Distributor): "₹550 - ₹50 = ₹500"
  const disc = combo ? (combo.discount_now || combo.discount || null) : null;
  const summary = (
    <View style={[styles.summaryBox, wide ? { width: 300, marginLeft: 16 } : { marginTop: 16 }]}>
      <Text style={styles.sectionTitle}>Summary</Text>
      {!combo ? (
        <Text style={styles.muted}>Choose a combo plan.</Text>
      ) : fixedAmount ? (
        <>
          <Text style={[styles.billName, { fontWeight: '700' }]} numberOfLines={2}>{combo.combo_name}</Text>
          {restart ? (
            !cpR ? <Text style={styles.muted}>Working out the amount…</Text> : cpR.missing ? <Note tone="error" text={cpR.why} /> : (
              <>
                <View style={styles.billRow}>
                  <Text style={styles.billName}>Combo price</Text>
                  <Text style={styles.billPrice}>{money(cpR.option.price)}</Text>
                </View>
                <View style={styles.billRow}>
                  <Text style={styles.billName}>Unused internet{cpR.days_left !== undefined ? ` (${cpR.days_left} days)` : ''}</Text>
                  <Text style={[styles.billPrice, { color: '#0f766e' }]}>- {money(Number(cpR.option.credit || 0) - Number(cpR.option.iptv_credit || 0))}</Text>
                </View>
                {Number(cpR.option.iptv_credit) > 0 ? (
                  <View style={styles.billRow}>
                    <Text style={styles.billName}>Unused IPTV</Text>
                    <Text style={[styles.billPrice, { color: '#0f766e' }]}>- {money(cpR.option.iptv_credit)}</Text>
                  </View>
                ) : null}
              </>
            )
          ) : mode === 'switch' ? (combo.switch?.lines || []).map((l, i) => (
            <View key={i} style={styles.billRow}>
              <Text style={styles.billName}>{l.label}</Text>
              <Text style={[styles.billPrice, l.amount < 0 && { color: '#0f766e' }]}>{l.amount < 0 ? `- ${money(-l.amount)}` : money(l.amount)}</Text>
            </View>
          )) : (
            <>
              <View style={styles.billRow}>
                <Text style={styles.billName}>IPTV · {combo.iptv_only?.days} days</Text>
                <Text style={styles.billPrice}>{money(combo.price_now)}</Text>
              </View>
            </>
          )}
          {restartBlocked ? null : (
          <View style={[styles.billRow, styles.billTotal]}>
            <Text style={[styles.billName, { fontWeight: '800' }]}>{mode === 'switch' || restart ? 'To pay' : 'Total'}</Text>
            <Text style={[styles.billPrice, { fontSize: 16, fontWeight: '800' }]}>{money(total)}</Text>
          </View>
          )}
          {restartBlocked ? null : <NewExpiryRow value={combo.new_expiry} note={mode === 'switch' || mode === 'iptv_only' ? 'The expiry stays the same' : restart ? 'All three start today' : undefined} />}
        </>
      ) : (
        <>
          <View style={styles.billRow}>
            <Text style={[styles.billName, { fontWeight: '700' }]} numberOfLines={2}>{combo.combo_name}</Text>
            {aligned ? null : <Text style={styles.billPrice}>{money(comboNow)}</Text>}
          </View>
          {aligned ? (
            // IPTV made to end with the internet: how its part of the price is worked out
            <View style={styles.calcBox}>
              <View style={styles.billRow}>
                <Text style={styles.billName}>Internet · {combo.internet?.sub_plan_name || `${combo.internet?.validity || ''} days`}</Text>
                <Text style={styles.billPrice}>{money(combo.split?.internet)}</Text>
              </View>
              <View style={styles.billRow}>
                <Text style={styles.billName}>IPTV · {tvPeriod.days} days</Text>
                <Text style={styles.billPrice}>{money(combo.iptv_price_now)}</Text>
              </View>
              <Text style={styles.calcLine}>
                {money(combo.split?.iptv)} for {tvPeriod.full_days} days ÷ {tvPeriod.full_days} × {tvPeriod.days} days = {money(combo.iptv_price_now)}
              </Text>
              <Text style={styles.calcLine}>
                {tvPeriod.days > tvPeriod.full_days
                  ? `${tvPeriod.days - tvPeriod.full_days} extra days so the IPTV ends with the internet`
                  : `${tvPeriod.full_days - tvPeriod.days} days fewer: the STB is already paid till ${formatApiDate(opts?.iptv_paid_till)}`}
                {tvPeriod.from ? `, from ${formatApiDate(tvPeriod.from)}` : ', from today'}.
              </Text>
              {combo.split?.ott ? (
                <View style={styles.billRow}>
                  <Text style={styles.billName}>OTT</Text>
                  <Text style={styles.billPrice}>{money(combo.split.ott)}</Text>
                </View>
              ) : null}
              <View style={[styles.billRow, { borderTopWidth: 1, borderTopColor: 'rgba(0,0,0,0.08)', marginTop: 4, paddingTop: 6 }]}>
                <Text style={[styles.billName, { fontWeight: '700' }]}>Combo now</Text>
                <Text style={styles.billPrice}>{money(comboNow)}</Text>
              </View>
              {Number(combo.price) !== comboNow ? <Text style={styles.calcLine}>(combo price for {tvPeriod.full_days} days: {money(combo.price)})</Text> : null}
            </View>
          ) : months > 1 ? <Text style={styles.billSub}>{months} months</Text> : null}
          {combo.iptv?.sub_plan_id ? (
            <TouchableOpacity onPress={() => setChannelsOf({ sub_plan_id: combo.iptv.sub_plan_id, name: combo.iptv.plan_name })}>
              <Text style={styles.chanLink}>Channels (with FTA)</Text>
            </TouchableOpacity>
          ) : null}
          {aligned ? <Text style={[styles.billSub, { color: '#9d174d', fontWeight: '700' }]}>Internet and IPTV both end on {formatApiDate(tvPeriod.ends)}</Text> : null}
          {ftaPack && ftaOnTop ? (
            <View style={[styles.billRow, { marginTop: 6 }]}>
              <Text style={styles.billName} numberOfLines={1}>FTA: {ftaPack.plan_name}{xLabel}</Text>
              <Text style={styles.billPrice}>{money(ftaPrice)}</Text>
            </View>
          ) : ftaPack ? null : (
            <View style={{ marginTop: 8 }}>
              <FtaIncluded fta={null} />
            </View>
          )}
          {chosenAddons.length ? <Text style={styles.groupLabel}>Add-ons ({chosenAddons.length})</Text> : null}
          {chosenAddons.map((p) => (
            <View key={p.sub_plan_id} style={styles.billRow}>
              <Text style={styles.billName} numberOfLines={1}>{p.plan_name}{xLabel}</Text>
              <Text style={styles.billPrice}>{money(xMonths(p.price))}</Text>
            </View>
          ))}
          <View style={[styles.billRow, styles.billTotal]}>
            <Text style={[styles.billName, { fontWeight: '800' }]}>Total</Text>
            <Text style={[styles.billPrice, { fontSize: 16, fontWeight: '800' }]}>{money(total)}</Text>
          </View>
          <NewExpiryRow value={combo.new_expiry} note={mode === 'switch' || mode === 'iptv_only' ? 'The expiry stays the same' : restart ? 'All three start today' : undefined} />
        </>
      )}
    </View>
  );

  const ready = !!(internetAcc && iptvAcc && (!withOtt || ottAcc));
  const payDisabled = !combo || !ready || !verified || !custVerified || loading || !ftaPack || conflicts.size > 0 || restartBlocked;

  if (embedded) {
    if (!visible) return null;
    const selNeedsChange = combo && combo.use_change_plan;
    return (
      <View style={{ gap: 10 }}>
        {!custVerified ? <Note tone="error" text={`${internetLabel(internetAcc)} is not verified yet — use Verify Customer on the customer page before recharging.`} /> : null}
        {!verified ? <Note tone="error" text={`Aadhaar is not verified for ${internetLabel(internetAcc)} — verify it from the customer page before recharging.`} /> : null}
        {loading || (!opts && !loadError) ? (
          <View style={styles.loadingRow}><ActivityIndicator size="small" color={COMBO} /><Text style={styles.muted}>Working out the combo…</Text></View>
        ) : loadError ? <Note tone="error" text={loadError} /> : (
          <>
            {opts.pair_blocked ? <Note tone="error" text={opts.pair_blocked} /> : pairLine && !fixedAmount ? <Text style={styles.pairLine}>{pairLine}</Text> : null}
            {whatLine}
            {!combo ? <Note tone="error" text="This combo can't be taken for this customer now." /> : !combo.allowed ? (
              <View style={styles.changeBox}>
                <Text style={styles.changeText}>{combo.blocked_reason || 'This combo is not available now.'}</Text>
                {selNeedsChange && onChangePlan && internetAcc ? <Btn label="Change plan" icon="repeat" kind="orange" onPress={() => onChangePlan(internetAcc)} disabled={submitting} /> : null}
              </View>
            ) : null}
            <View style={{ flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'flex-start' : 'stretch' }}>
              <View style={wide ? { flex: 1, minWidth: 0 } : null}>
                <View style={styles.fixedAcc}>
                  <Feather name="tv" size={14} color={IPTV} />
                  <Text style={styles.accTitle} numberOfLines={1}>{iptvAcc ? stbLabel(iptvAcc) : 'IPTV'}</Text>
                  <Text style={styles.accSub}>· {iptvAcc && isActiveDate(iptvAcc.expriration || iptvAcc.expiration) ? `active till ${formatApiDate(iptvAcc.expriration || iptvAcc.expiration)}` : 'expired / new'}</Text>
                </View>
                {combo && combo.allowed && !fixedAmount ? addonPanel : null}
              </View>
              {summary}
            </View>
            {shortWallet ? <Note tone="error" text={`Wallet balance ${money(wallet)} is less than the total ${money(total)}.`} /> : null}
            {conflicts.size > 0 ? <Note tone="error" text="Some selected add-ons repeat channels the customer already gets from the DPO / FTA / another add-on (marked in red). Remove them to continue." /> : null}
            {mode === 'switch' ? <ComboChangeNote /> : restart ? <ChangePlanNote /> : null}
<NoCancelNote />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <Btn label={`${payLabel || 'Renew combo'}${combo ? ` · ${money(total)}` : ''}`} kind="orange" icon="check" onPress={confirm} loading={submitting} disabled={payDisabled || !combo?.allowed} />
            </View>
          </>
        )}
        {channelsOf ? <IptvChannelsModal pack={channelsOf} onClose={() => setChannelsOf(null)} /> : null}
      </View>
    );
  }

  return (
    <ModalShell inline={inline}
      visible={visible}
      title={withOtt ? 'Combo Recharge · Internet + IPTV + OTT' : 'Combo Recharge'}
      icon="layers"
      iconColor={COMBO}
      onClose={onClose}
      maxWidth={wide ? 1040 : 680}
      busy={submitting}
      footer={
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={submitting} />
          <Btn
            label={`${payLabel || 'Confirm Combo Recharge'}${combo ? ` · ${money(total)}` : ''}`}
            kind="orange"
            onPress={confirm}
            loading={submitting}
            disabled={!combo || !ready || !verified || !custVerified || loading || !ftaPack || conflicts.size > 0 || restartBlocked}
          />
        </>
      }
    >
      {/* ACCOUNTS */}
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 12 }}>
        <View style={wide ? { flex: 1 } : null}>
          <Text style={styles.sectionTitle}>Internet account</Text>
          {internetAccounts.length === 0 ? (
            <Note tone="error" text="This customer has no internet account." />
          ) : internetAccounts.length === 1 ? (
            <View style={styles.fixedAcc}>
              <Feather name="wifi" size={14} color={COLORS.primary} />
              <Text style={styles.accTitle} numberOfLines={1}>{internetLabel(internetAccounts[0])}</Text>
              <Text style={styles.accSub}>· {isActiveDate(internetAccounts[0].expiration) ? `active till ${formatApiDate(internetAccounts[0].expiration)}` : 'expired'}</Text>
            </View>
          ) : (
            internetAccounts.map((a) => (
              <AccountOption
                key={a.internet_id}
                on={String(a.internet_id) === String(internetId)}
                title={internetLabel(a)}
                sub={[a.package_name || a.plan_name, a.expiration ? `exp ${formatApiDate(a.expiration)}` : null].filter(Boolean).join(' · ')}
                active={isActiveDate(a.expiration)}
                onPress={() => setInternetId(a.internet_id)}
                disabled={submitting}
              />
            ))
          )}
        </View>
        <View style={wide ? { flex: 1 } : null}>
          <Text style={styles.sectionTitle}>IPTV set-top box</Text>
          {iptvAccounts.length === 0 ? (
            <Note tone="error" text="This customer has no IPTV account." />
          ) : iptvAccounts.length === 1 ? (
            <View style={styles.fixedAcc}>
              <Feather name="tv" size={14} color={IPTV} />
              <Text style={styles.accTitle} numberOfLines={1}>{stbLabel(iptvAccounts[0])}</Text>
              <Text style={styles.accSub}>· {isActiveDate(iptvAccounts[0].expriration || iptvAccounts[0].expiration) ? `active till ${formatApiDate(iptvAccounts[0].expriration || iptvAccounts[0].expiration)}` : 'expired'}</Text>
            </View>
          ) : (
            iptvAccounts.map((a) => (
              <AccountOption
                key={a.id}
                on={String(a.id) === String(iptvId)}
                title={stbLabel(a)}
                sub={[a.plan_name, (a.expriration || a.expiration) ? `exp ${formatApiDate(a.expriration || a.expiration)}` : null].filter(Boolean).join(' · ')}
                active={isActiveDate(a.expriration || a.expiration)}
                onPress={() => setIptvId(a.id)}
                disabled={submitting}
              />
            ))
          )}
        </View>
        {withOtt ? (
          <View style={wide ? { flex: 1 } : null}>
            <Text style={styles.sectionTitle}>OTT account</Text>
            {ottAccounts.length === 0 ? (
              <Note tone="error" text="This customer has no OTT account." />
            ) : ottAccounts.length === 1 ? (
              <View style={styles.fixedAcc}>
                <Feather name="play-circle" size={14} color={OTT} />
                <Text style={styles.accTitle} numberOfLines={1}>{ottLabel(ottAccounts[0])}</Text>
                <Text style={styles.accSub}>· {isActiveDate(ottAccounts[0].expiration) ? `active till ${formatApiDate(ottAccounts[0].expiration)}` : 'expired'}</Text>
              </View>
            ) : (
              ottAccounts.map((a) => (
                <AccountOption
                  key={a.id}
                  on={String(a.id) === String(ottId)}
                  title={ottLabel(a)}
                  sub={[a.package_name || a.mobile, a.expiration ? `exp ${formatApiDate(a.expiration)}` : null].filter(Boolean).join(' · ')}
                  active={isActiveDate(a.expiration)}
                  onPress={() => setOttId(a.id)}
                  disabled={submitting}
                />
              ))
            )}
          </View>
        ) : null}
      </View>

      {!custVerified ? <Note tone="error" text={`${internetLabel(internetAcc)} is not verified yet — use Verify Customer on the customer page before recharging.`} /> : null}
      {!verified ? <Note tone="error" text={`Aadhaar is not verified for ${internetLabel(internetAcc)} — verify it from the customer page before recharging.`} /> : null}

      {!ready ? (
        internetAccounts.length && iptvAccounts.length && (!withOtt || ottAccounts.length) ? <Note tone="info" text={withOtt ? 'Choose the internet account, the set-top box and the OTT account to renew together.' : 'Choose the internet account and the set-top box to renew together.'} /> : null
      ) : loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={COMBO} />
          <Text style={styles.muted}>Loading combo plans…</Text>
        </View>
      ) : loadError ? (
        <Note tone="error" text={loadError} />
      ) : opts ? (
        <>
          {opts.pair_blocked ? <Note tone="error" text={opts.pair_blocked} /> : pairLine ? <Text style={styles.pairLine}>{pairLine}</Text> : null}
          {opts.change_plan_hint && !opts.pair_blocked ? (
            <View style={styles.changeBox}>
              <Text style={styles.changeText}>{opts.change_plan_hint}</Text>
              {onChangePlan && internetAcc ? <Btn label="Change plan" icon="repeat" kind="orange" onPress={() => onChangePlan(internetAcc)} disabled={submitting} /> : null}
            </View>
          ) : null}
          <View style={{ flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'flex-start' : 'stretch', marginTop: 14 }}>
            <View style={wide ? { flex: 1, minWidth: 0 } : null}>
              <Text style={styles.sectionTitle}>Combo plan</Text>
              <View style={styles.tableBox}>{comboTable}</View>
              {combo && !fixedAmount ? addonPanel : null}
              {whatLine}
            </View>
            {summary}
          </View>
          {shortWallet ? <Note tone="error" text={`Wallet balance ${money(wallet)} is less than the total ${money(total)}.`} /> : null}
          {opts?.combo_lock ? (
            <Note
              tone="info"
              text={`This customer is on the combo "${opts.combo_lock.combo_name}". Only this combo can be renewed now (same package); internet and IPTV can be recharged on their own after both have expired.`}
            />
          ) : null}
          {conflicts.size > 0 ? <Note tone="error" text="Some selected add-ons repeat channels the customer already gets from the DPO / FTA / another add-on (marked in red). Remove them to continue." /> : null}
        </>
      ) : null}
      {channelsOf ? <IptvChannelsModal pack={channelsOf} onClose={() => setChannelsOf(null)} /> : null}
      {mode === 'switch' ? <ComboChangeNote /> : restart ? <ChangePlanNote /> : null}
<NoCancelNote />
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  chanLink: { fontSize: 11.5, fontWeight: '700', color: '#7c3aed', textDecorationLine: 'underline', marginTop: 2 },
  muted: { fontSize: 12, color: '#64748b' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 20, justifyContent: 'center' },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: COLORS.textMain, marginBottom: 8 },
  sectionHint: { fontSize: 12, fontWeight: '500', color: '#64748b' },

  fixedAcc: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 10, borderRadius: 10, backgroundColor: COLORS.bgSecondary, borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)', flexWrap: 'wrap' },
  accRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', marginBottom: 6, backgroundColor: '#ffffff' },
  accRowOn: { borderColor: COMBO, backgroundColor: '#fdf2f8' },
  accTitle: { fontSize: 13, fontWeight: '700', color: COLORS.textMain, flexShrink: 1 },
  accSub: { fontSize: 11, color: '#64748b', marginTop: 1 },
  statusPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  statusPillText: { fontSize: 9, fontWeight: '800' },

  tableBox: { borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', borderRadius: 10, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: '#ffffff' },
  thRow: { backgroundColor: '#f8fafc', paddingVertical: 8 },
  trOn: { backgroundColor: '#fdf2f8' },
  th: { fontSize: 10, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { fontSize: 12, color: COLORS.textMain },
  tdSub: { fontSize: 11, color: '#64748b', marginTop: 1 },
  blocked: { fontSize: 10, color: '#b45309', marginTop: 2 },
  pairLine: { fontSize: 12.5, color: '#64748b', marginTop: 4 },
  save: { fontSize: 10, fontWeight: '700', color: '#15803d', marginTop: 1 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#94a3b8', alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4 },

  tabBar: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: 10, backgroundColor: '#f1f5f9', marginBottom: 8 },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, borderRadius: 8 },
  tabActive: { backgroundColor: IPTV },
  tabText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  tabBadge: { minWidth: 20, paddingHorizontal: 5, height: 18, borderRadius: 9, backgroundColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  tabBadgeText: { fontSize: 11, fontWeight: '800', color: '#475569' },
  addonList: { maxHeight: 240, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', borderRadius: 10 },
  addonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  addonName: { flex: 1, fontSize: 13, color: COLORS.textMain },
  addonPrice: { fontSize: 13, fontWeight: '700', color: COLORS.textMain },
  checkbox: { width: 18, height: 18, borderRadius: 4, borderWidth: 2, borderColor: '#94a3b8', alignItems: 'center', justifyContent: 'center' },

  whatBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#f0fdf4', borderWidth: 1, borderColor: '#bbf7d0', marginTop: 8 },
  whatText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#166534', lineHeight: 18 },
  summaryBox: { alignSelf: 'stretch', padding: 12, borderRadius: 10, backgroundColor: COLORS.bgSecondary, borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)' },
  groupLabel: { fontSize: 10, fontWeight: '800', color: IPTV, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 4, marginBottom: 2 },
  billRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  billName: { flex: 1, fontSize: 12, color: COLORS.textMain },
  billSub: { fontSize: 11, color: '#64748b' },
  billPrice: { fontSize: 12, fontWeight: '700', color: COLORS.textMain },
  calcBox: { marginTop: 4, padding: 8, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#fbcfe8', gap: 2 },
  calcLine: { fontSize: 11, color: '#9d174d', lineHeight: 16 },
  billTotal: { borderTopWidth: 1, borderTopColor: 'rgba(0,0,0,0.1)', marginTop: 6, paddingTop: 8, marginBottom: 4 },
  changeBox: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 10, padding: 12, borderRadius: 10, backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa' },
  changeText: { flex: 1, minWidth: 220, fontSize: 13, color: '#9a3412', fontWeight: '600' },
  pickLabel: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginBottom: 6 },
  pickCard: { marginTop: 10, padding: 12, borderRadius: 10, backgroundColor: '#fdf2f8', borderWidth: 1, borderColor: '#fbcfe8', gap: 8 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
});
