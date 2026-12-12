import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Note, Btn, SearchSelect, planTags } from '../internet/shared';
import { confirmDialog } from '../confirm/confirmDialog';
import { BilingualNote, NoCancelNote } from '../BilingualNote';
import { formatApiDate } from '../CustomerAccountsOverview';
import { IptvSetupForm, IptvStbPicker } from './IptvSetupForm';

/**
 * Recharge — opened from an INTERNET account only. Lists what the operator was given:
 * Internet, Internet + IPTV, Internet + OTT, Internet + IPTV + OTT, IPTV, OTT.
 * The IPTV / OTT account used is the one bound to this internet account; a customer without one
 * gets it made here (IPTV without an STB: Pioneer renews by mobile, the STB takes the package on
 * its first login; OTT through the usual OTT registration).
 * While the internet is active it shows Renewal of the current package only, plus Change plan.
 *
 * Props: visible, onClose, account (raw internet account),
 *        onPick({ kind, mode, iptvId, ottId, created }) — kind: internet | iptv_combo | ott_combo | tri_combo | iptv | ott
 *        onNeedOtt(callback)  — no OTT account: open the OTT registration, then callback()
 *        onChangePlan()        — open Change plan
 */
const KINDS = {
  internet:   { label: 'Internet', sub: 'Internet plan only', icon: 'wifi', color: '#ea580c', count: 'internet' },
  iptv_combo: { label: 'Internet + IPTV', sub: 'Combo', icon: 'tv', color: '#db2777', count: 'iptv_combo', iptv: true },
  ott_combo:  { label: 'Internet + OTT', sub: 'Combo', icon: 'play-circle', color: '#0284c7', count: 'ott_combo', ott: true },
  tri_combo:  { label: 'Internet + IPTV + OTT', sub: 'Combo', icon: 'layers', color: '#7c3aed', count: 'tri_combo', iptv: true, ott: true },
  iptv:       { label: 'IPTV', sub: 'IPTV packs only', icon: 'tv', color: '#8b5cf6', count: 'iptv', iptv: true },
  ott:        { label: 'OTT', sub: 'OTT package only', icon: 'play-circle', color: '#0891b2', count: 'ott', ott: true },
};
const COMBO_KIND = { iptv: 'iptv_combo', ott: 'ott_combo', iptv_ott: 'tri_combo' };

// Renewal is one page (like Change plan): an internet package is renewed from here
// (onRenewInternet(planId, subPlanId)), a combo shows its add-ons and summary right here
// (renderCombo({ iptvId, comboId, onClose })); onAccountsChanged() after an IPTV account was made.
export const RechargeHubModal = ({ visible, inline = false, onClose, account, onPick, onNeedOtt, onChangePlan, canChangePlan = true, allowed = null,
  onRenewInternet = null, renderCombo = null, onAccountsChanged = null, canChangePlanHere = false, startKind = null }) => {
  // startKind ('iptv'): opened from the "Customer Registered" IPTV card - go straight to that
  // kind (the IPTV account is made / its questions asked here), no Renewal page
  // staff roles: only the kinds they may recharge (internet / combo / iptv / ott)
  const may = (kind) => !allowed || !!allowed[kind === 'internet' ? 'internet' : kind.endsWith('_combo') ? 'combo' : kind];
  const { width } = useWindowDimensions();
  const grid = inline && width >= 1000; // in the page: two tiles per row
  const wideView = width >= 900; // Renewal: choice and summary side by side
  const [menu, setMenu] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [chooseStb, setChooseStb] = useState(null); // { kind, list }
  const [chooseOtt, setChooseOtt] = useState(null);
  const [branches, setBranches] = useState(null); // new IPTV account: { kind, then, setup }

  const load = async () => {
    if (!account?.internet_id) return null;
    setLoading(true);
    setError('');
    const res = await OneBssApi.getRechargeMenu(account.internet_id);
    setLoading(false);
    if (!res.ok || res.data?.success === false) {
      setError(res.data?.message || `Could not load the recharge options (HTTP ${res.status}).`);
      return null;
    }
    setMenu(res.data.data);
    return res.data.data;
  };

  useEffect(() => {
    if (!visible) return;
    setMenu(null);
    setChooseStb(null);
    setChooseOtt(null);
    setBranches(null);
    setBusy('');
    load();
  }, [visible, account?.internet_id]);

  const autoRef = React.useRef(false);
  const [typeFilter, setTypeFilter] = useState('all'); // Renewal: type chips
  const [selKey, setSelKey] = useState('cur'); // Renewal: the sub plan chosen (the current package first)
  const [renewPlanKey, setRenewPlanKey] = useState(null); // Renewal: the plan chosen
  const presetRef = React.useRef(null); // a combo chosen here (renewal as a combo)
  const subRef = React.useRef(null); // the internet sub plan chosen here (renewal of the package)
  const planRef = React.useRef(null); // ... and its package (another package when the current one is not in the plan list)
  const finish = (kind, iptvId, ottId, created = false) => {
    onPick && onPick({
      kind, mode: menu?.mode || 'recharge', iptvId: iptvId || null, ottId: ottId || null, created, comboId: presetRef.current, subPlanId: subRef.current, planId: planRef.current,
      auto: autoRef.current, // Renewal went straight on (no choice shown)
      renewalAvailable: menu?.renewal ? menu.renewal.available !== false : true,
    });
  };

  // the IPTV account for this internet account (bound / the only free one / pick / create)
  const withIptv = async (kind, then, answers = null) => {
    const tv = menu.iptv;
    if (tv.account) return then(tv.account.id, false);
    if (tv.free.length > 1) {
      setChooseStb({ kind, list: tv.free, then });
      return null;
    }
    if (!tv.can_create) {
      setError('IPTV is not set up for this operator, so an IPTV account cannot be made for this customer.');
      return null;
    }
    setBusy(kind);
    if (!account?.internet_id) return null;
    const res = await OneBssApi.createPendingIptv(account.internet_id, answers || {});
    setBusy('');
    const d = res.data || {};
    if (d.needs_setup || d.choose_branch) {
      // branch / "has an IPTV box?" / STB first (an STB not available is shown in the form)
      setBranches({ kind, then, setup: { ...d, ask_branch: d.ask_branch ?? !!d.choose_branch, ask_box: d.ask_box ?? true } });
      return null;
    }
    setBranches(null);
    if (d.choose_account && (d.accounts || []).length) {
      setChooseStb({ kind, list: d.accounts, then });
      return null;
    }
    if (!res.ok || d.success === false) {
      setError(d.message || 'Could not make the IPTV account.');
      return null;
    }
    return then(d.iptv_id, true);
  };

  const withOtt = (kind, then) => {
    const o = menu.ott;
    if (o.account) return then(o.account.id, false);
    if (o.free.length > 1) {
      setChooseOtt({ kind, list: o.free, then });
      return null;
    }
    if (!o.can_create) {
      setError('OTT is not set up for this operator, so an OTT account cannot be made for this customer.');
      return null;
    }
    // registration needs the customer's details: the usual OTT form, then back here
    onNeedOtt && onNeedOtt(async () => {
      const m = await load();
      if (m?.ott?.account) then(m.ott.account.id, true);
    });
    return null;
  };

  const pick = (kind, comboId = null, subPlanId = null, planId = null) => {
    if (!menu || busy) return;
    setError('');
    presetRef.current = comboId;
    subRef.current = subPlanId;
    planRef.current = planId;
    const k = KINDS[kind];
    const afterTv = (iptvId, tvCreated) => {
      if (k.ott) return withOtt(kind, (ottId, ottCreated) => finish(kind, iptvId, ottId, tvCreated || ottCreated));
      return finish(kind, iptvId, null, tvCreated);
    };
    if (k.iptv) return withIptv(kind, afterTv);
    if (k.ott) return withOtt(kind, (ottId, created) => finish(kind, null, ottId, created));
    return finish(kind, null, null);
  };

  const net = menu?.internet;
  const renewal = menu?.mode === 'renewal' ? menu.renewal : null;
  const renewalKind = renewal ? (renewal.kind === 'combo' ? COMBO_KIND[renewal.combo_type] || 'iptv_combo' : 'internet') : null;
  // on a combo the IPTV / OTT go with it; otherwise they can be recharged on their own too
  // (Renewal: no OTT - its expiry can't be matched to the internet; Change plan does that)
  const extras = menu ? (renewal && renewal.kind === 'combo' ? [] : (renewal ? ['iptv'] : ['iptv', 'ott']).filter((x) => menu.counts[x] > 0 && may(x))) : [];
  const list = menu ? (renewal ? extras : Object.keys(KINDS).filter((x) => menu.counts[KINDS[x].count] > 0 && may(x))) : [];
  const ottOnCombo = renewal?.kind === 'combo' && (renewal.combo_type === 'ott' || renewal.combo_type === 'iptv_ott');

  // renewal of an internet package: the combos with this same internet package
  // Renewal: Internet + IPTV combos only (no OTT combos - use Change plan for those)
  const renewCombos = renewal && renewal.kind === 'internet' && may('iptv_combo') ? (menu?.renewal_combos || []).filter((c) => (c.combo_type || 'iptv') === 'iptv') : [];

  // a new menu (another account / reopened): start from the current package again
  useEffect(() => { setSelKey('cur'); setRenewPlanKey(null); setTypeFilter('all'); }, [menu]);

  // Renewal with nothing else to choose: straight to the current package's renewal
  const startRef = React.useRef(null);
  useEffect(() => {
    if (!startKind || !menu || startRef.current === menu) return;
    startRef.current = menu;
    if (!may(startKind)) { setError('You are not allowed to recharge this.'); return; }
    pick(startKind);
  }, [menu, startKind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    autoRef.current = false;
    if (startKind) return;
    if (!menu || menu.mode !== 'renewal' || !renewal || renewal.available === false || extras.length || renewCombos.length || !may(renewalKind)) return;
    autoRef.current = true;
    pick(renewalKind);
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoGoing = !startKind && !!menu && menu.mode === 'renewal' && !!renewal && renewal.available !== false && !extras.length && !renewCombos.length && may(renewalKind);

  const tile = (kind, opts = {}) => {
    const k = KINDS[kind];
    const n = menu.counts[k.count];
    const needsNew = (k.iptv && !menu.iptv.account && !menu.iptv.free.length) || (k.ott && !menu.ott.account && !menu.ott.free.length);
    return (
      <TouchableOpacity key={kind + (opts.big ? '-r' : '')} style={[st.tile, opts.big && st.tileBig, { borderColor: `${k.color}55` }, opts.off && { opacity: 0.55 }]} onPress={() => !opts.off && pick(kind)} disabled={!!busy || !!opts.off} activeOpacity={0.7}>
        <View style={[st.tileIcon, { backgroundColor: `${k.color}18` }]}>
          {busy === kind ? <ActivityIndicator size="small" color={k.color} /> : <Feather name={opts.big ? 'fast-forward' : k.icon} size={18} color={k.color} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.tileTitle} numberOfLines={1}>{opts.title || k.label}</Text>
          <Text style={st.tileSub} numberOfLines={2}>
            {opts.sub || `${n} plan${n === 1 ? '' : 's'}${needsNew ? ` · a new ${k.iptv && !menu.iptv.account ? 'IPTV' : 'OTT'} account will be made` : ''}`}
          </Text>
        </View>
        <Feather name="chevron-right" size={18} color="#94a3b8" />
      </TouchableOpacity>
    );
  };

  // ---- Renewal: laid out like Change plan (what it is on now, type chips, Plan + Sub plan
  // dropdowns, a summary) - the same choices as before
  const needsNewOf = (kind) => {
    const k = KINDS[kind];
    if (!menu) return '';
    if (k.iptv && !menu.iptv.account && !menu.iptv.free.length) return 'IPTV';
    if (k.ott && !menu.ott.account && !menu.ott.free.length) return 'OTT';
    return '';
  };
  const renewOpts = !renewal || !menu ? [] : [
    // the current package NOT in the plan list: every package of the operator (booked for the expiry)
    ...(may('internet') && renewal.kind === 'internet' && renewal.available === false ? (menu.renewal_packages || []).map((sp) => ({
      key: `p${sp.sub_plan_id}`, kind: 'internet', comboId: null, planId: sp.plan_id, subPlanId: sp.sub_plan_id, type: 'internet',
      plan: sp.plan_name, sub: sp.name || `${sp.validity} days`, price: sp.price === null ? undefined : sp.price,
      note: `${sp.validity} days · starts at the expiry (scheduled)`,
    })) : []),
    // the current package: every sub plan (duration) of it the operator has (current one first)
    ...(renewal.available === false ? [] : may(renewalKind) ? (renewal.kind === 'internet' && (menu.renewal_subs || []).length
      ? [...menu.renewal_subs].sort((a, b) => (b.current ? 1 : 0) - (a.current ? 1 : 0)).map((sp) => ({
        key: sp.current ? 'cur' : `s${sp.sub_plan_id}`, kind: 'internet', comboId: null, subPlanId: sp.sub_plan_id, type: 'internet', current: true,
        plan: net.package_name || renewal.name || 'Current package', sub: sp.name || `${sp.validity} days`, price: sp.price === null ? undefined : sp.price,
        note: sp.current ? 'Current sub plan' : `${sp.validity} days · booked for the expiry`, isCurSub: !!sp.current,
      }))
      : [{
        key: 'cur', kind: renewalKind, comboId: renewal.kind === 'combo' ? renewal.combo_id : null, type: renewalKind, current: true, isCurSub: true,
        plan: renewal.kind === 'combo' ? renewal.name : (net.package_name || renewal.name || 'Current package'),
        sub: renewal.kind === 'combo' ? 'Current combo' : (net.sub_plan_name || 'Current sub plan'),
        note: renewal.available === false ? 'Not in the plan list - choose a new package' : null,
      }]) : []),
    ...renewCombos.filter((c) => may(COMBO_KIND[c.combo_type] || 'iptv_combo')).map((c) => ({
      key: `c${c.combo_id}`, kind: COMBO_KIND[c.combo_type] || 'iptv_combo', comboId: c.combo_id, type: COMBO_KIND[c.combo_type] || 'iptv_combo',
      plan: c.plan || c.name, sub: c.sub || c.name, price: c.price, validity: c.validity, viaChangePlan: !!c.change_plan,
      note: c.change_plan ? 'Moves to it now (Change plan)' : undefined,
    })),
  ];
  const typeCounts = {};
  const renewPlans = [];
  renewOpts.forEach((o) => {
    const pk = `${o.type}|${o.plan}`;
    let g = renewPlans.find((x) => x.key === pk);
    if (!g) {
      g = { key: pk, name: o.plan, type: o.type, kind: o.kind, subs: [] };
      renewPlans.push(g);
      typeCounts[o.type] = (typeCounts[o.type] || 0) + 1;
    }
    g.subs.push(o);
  });
  const shownPlans = renewPlans.filter((g) => typeFilter === 'all' || g.type === typeFilter);
  const selOpt = renewOpts.find((o) => o.key === selKey) || null;
  const selPlan = renewPlans.find((g) => g.key === renewPlanKey) || (selOpt ? renewPlans.find((g) => g.subs.includes(selOpt)) : null) || null;
  const choosePlan = (pk) => {
    setRenewPlanKey(pk);
    const g = renewPlans.find((x) => x.key === pk);
    setSelKey(g && g.subs.length === 1 ? g.subs[0].key : null);
  };
  const goRenew = () => {
    if (!selOpt || busy) return;
    // a combo of another internet package: only by moving to it now - Change plan, with it chosen
    if (selOpt.viaChangePlan) {
      if (onChangePlan) onChangePlan({ type: 'combo', id: selOpt.comboId });
      return;
    }
    pick(selOpt.kind, selOpt.comboId, selOpt.subPlanId || null, selOpt.planId || null);
  };
  const isAcct = selOpt && (selOpt.kind === 'iptv' || selOpt.kind === 'ott');

  // ---- one page: an internet package is renewed from here; an Internet + IPTV combo shows its
  // add-ons + summary + pay button right here (the IPTV account is set up first when needed)
  const [embedTv, setEmbedTv] = useState(null);
  useEffect(() => { setEmbedTv(null); }, [menu]);
  const tvId = menu?.iptv?.account ? menu.iptv.account.id : embedTv;
  const comboHere = !!(selOpt && renderCombo && selOpt.kind === 'iptv_combo' && !selOpt.viaChangePlan && selOpt.comboId);
  const setUpTv = () => withIptv('iptv_combo', (id, created) => {
    setEmbedTv(id);
    if (created && onAccountsChanged) onAccountsChanged();
    return null;
  });
  const internetHere = !!(selOpt && onRenewInternet && selOpt.kind === 'internet');
  const scheduledRenewal = internetHere && (renewal?.available === false || !selOpt.isCurSub);
  const renewInternet = async () => {
    if (!internetHere || busy) return;
    const planId = selOpt.planId || net.package_id;
    const subPlanId = selOpt.subPlanId || net.subplan_id;
    const when = formatApiDate(net.expiration);
    const price = selOpt.price !== undefined ? `₹${Number(selOpt.price).toFixed(2)}` : '—';
    const ok = await confirmDialog({
      title: scheduledRenewal ? 'Schedule this renewal?' : 'Renew this internet account?',
      description: scheduledRenewal ? null : 'The amount is debited from the wallet as soon as you continue.',
      lines: [['Account', net.username || `Internet #${net.internet_id}`], ['Plan', `${selOpt.plan} · ${selOpt.sub}`], ['Starts', `after ${when}`], ['Amount', price]],
      notes: null,
      altLabel: null,
      confirmLabel: scheduledRenewal ? 'Schedule renewal' : 'Yes, renew',
    });
    if (ok === 'alt') { onChangePlan(); return; }
    if (!ok) return;
    setBusy('internet');
    try {
      await onRenewInternet(planId, subPlanId);
    } finally {
      setBusy('');
    }
  };
  const renewalView = renewal ? (
    <View style={{ gap: 12, marginTop: 4 }}>
      <View style={st.curCard}>
        <View style={st.curCol}>
          <Text style={st.curLabel}>NOW ON</Text>
          <Text style={st.curValue} numberOfLines={2}>{renewal.kind === 'combo' ? `${KINDS[renewalKind].label} · ` : ''}{renewal.available === false && (!renewal.name || renewal.name === 'Current package') ? 'A package not in the plan list' : (renewal.name || net.plan_name || 'Current package')}</Text>
          {renewal.available === false ? <Text style={st.curSub}>Choose a package for the next period</Text> : null}
        </View>
        <View style={st.curCol}>
          <Text style={st.curLabel}>VALID TILL</Text>
          <Text style={st.curValue}>{formatApiDate(net.expiration)}</Text>
          <Text style={st.curSub}>{net.is_active ? 'Active' : 'Expired'}</Text>
        </View>
        <View style={st.curCol}>
          <Text style={st.curLabel}>NEXT PERIOD</Text>
          <Text style={st.curValue}>Starts after {formatApiDate(net.expiration)}</Text>
        </View>
      </View>
      <View style={{ flexDirection: wideView ? 'row' : 'column', gap: 14, alignItems: 'flex-start' }}>
        <View style={{ flex: wideView ? 1.35 : undefined, width: wideView ? undefined : '100%', minWidth: 0, gap: 10 }}>
          <View style={st.chips}>
            {['all', ...Object.keys(KINDS).filter((k) => typeCounts[k])].map((k) => {
              const on = typeFilter === k;
              const color = k === 'all' ? '#0f766e' : KINDS[k].color;
              return (
                <TouchableOpacity key={k} onPress={() => { setTypeFilter(k); if (selPlan && k !== 'all' && selPlan.type !== k) { setRenewPlanKey(null); setSelKey(null); } }} style={[st.chip, on && { backgroundColor: color, borderColor: color }]}>
                  <Text style={[st.chipText, on && { color: '#ffffff' }]}>{k === 'all' ? 'All' : KINDS[k].label} {k === 'all' ? renewPlans.length : typeCounts[k]}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View>
            <Text style={st.pickLabel}>PLAN ({shownPlans.length})</Text>
            <SearchSelect
              value={selPlan && shownPlans.includes(selPlan) ? selPlan.key : null}
              accent="#ea580c"
              placeholder="Choose a plan…"
              searchPlaceholder="Search plan…"
              emptyText="No plan matches"
              options={shownPlans.map((g) => ({
                value: g.key,
                label: `${g.name}${g.subs.some((o) => o.current) ? '  (current)' : ''}`,
                tags: planTags(g.kind === 'internet' ? 'internet' : 'combo', { iptv_combo: 'iptv', ott_combo: 'ott', tri_combo: 'iptv_ott' }[g.kind]),
                search: g.subs.map((o) => o.sub).join(' '),
              }))}
              onChange={choosePlan}
            />
          </View>
          <View>
            <Text style={st.pickLabel}>SUB PLAN{selPlan ? ` (${selPlan.subs.length})` : ''}</Text>
            <SearchSelect
              value={selOpt && selPlan && selPlan.subs.includes(selOpt) ? selOpt.key : null}
              disabled={!selPlan}
              accent="#ea580c"
              placeholder={selPlan ? 'Choose a sub plan…' : 'Choose a plan first'}
              searchPlaceholder="Search sub plan…"
              emptyText="No sub plan matches"
              options={(selPlan?.subs || []).map((o) => ({ value: o.key, label: `${o.sub}${o.price !== undefined ? ` · ₹${Number(o.price).toFixed(2)}` : ''}${o.isCurSub ? '  (current)' : ''}`, sub: o.note || undefined }))}
              onChange={(v) => setSelKey(v)}
            />
          </View>
          {extras.length && !comboHere ? (
            // IPTV / OTT on their own: open their account page (made first when there is none);
            // hidden while a combo is chosen
            <View style={{ marginTop: 4 }}>
              <Text style={st.pickLabel}>ALSO</Text>
              <View style={{ flexDirection: wideView ? 'row' : 'column', gap: 8 }}>
                {extras.map((kind) => <View key={kind} style={wideView ? { flex: 1 } : null}>{tile(kind)}</View>)}
              </View>
            </View>
          ) : null}
        </View>
        {comboHere ? null : (
        <View style={{ flex: wideView ? 1 : undefined, width: wideView ? undefined : '100%', gap: 10 }}>
          <View style={st.box}>
            <Text style={st.boxTitle}>Summary</Text>
            {!selOpt ? <Text style={st.muted}>Choose a plan and its sub plan.</Text> : (
              <>
                <View style={st.line}><Text style={st.lineLabel}>Plan</Text><Text style={st.lineAmt} numberOfLines={2}>{selOpt.plan}</Text></View>
                <View style={st.line}><Text style={st.lineLabel}>Sub plan</Text><Text style={st.lineAmt}>{selOpt.sub}</Text></View>
                <View style={st.line}><Text style={st.lineLabel}>Type</Text><Text style={st.lineAmt}>{KINDS[selOpt.kind].label}</Text></View>
                {!isAcct ? <View style={st.line}><Text style={st.lineLabel}>Internet</Text><Text style={st.lineAmt}>{selOpt.viaChangePlan ? 'now (Change plan)' : `from ${formatApiDate(net.expiration)}`}</Text></View> : null}
                {KINDS[selOpt.kind].iptv && !isAcct ? <Text style={st.muted}>The IPTV is matched to end with the internet (charged for its days).</Text> : null}
                {needsNewOf(selOpt.kind) ? <Text style={st.muted}>A new {needsNewOf(selOpt.kind)} account will be made.</Text> : null}
                {selOpt.price !== undefined ? (
                  <View style={[st.line, st.totalLine]}><Text style={st.totalLabel}>{selOpt.kind === 'internet' ? 'Price' : 'Combo price'}</Text><Text style={st.totalAmt}>₹{Number(selOpt.price).toFixed(2)}</Text></View>
                ) : null}
                <Text style={st.muted}>{isAcct ? 'Opens its account page, where it is recharged.'
                  : selOpt.viaChangePlan ? 'Another internet package: the account moves to this combo now with Change plan (the unused days of the current package are given back).'
                  : scheduledRenewal ? null
                  : internetHere ? 'Renewed from the current expiry.'
                  : 'The amount to pay is confirmed on the next step.'}</Text>
                {scheduledRenewal ? (
                  <BilingualNote
                    en="Scheduled: it starts when the current package ends - it can't be changed or cancelled after scheduled."
                    te="షెడ్యూల్: ప్రస్తుత ప్యాకేజీ ముగిసినప్పుడు ఇది ప్రారంభమవుతుంది - షెడ్యూల్ చేసిన తర్వాత దీనిని మార్చలేరు లేదా రద్దు చేయలేరు."
                  >
                    {(canChangePlan || canChangePlanHere) && onChangePlan ? (
                      <View style={{ flexDirection: 'row' }}>
                        <Btn label="Change plan" kind="ghost" icon="trending-up" onPress={() => !ottOnCombo && onChangePlan()} disabled={ottOnCombo || !!busy} />
                      </View>
                    ) : null}
                  </BilingualNote>
                ) : internetHere ? <NoCancelNote /> : null}
              </>
            )}
          </View>
        </View>
        )}
      </View>
      {comboHere ? (
        tvId ? renderCombo({ iptvId: tvId, comboId: selOpt.comboId, onClose }) : (
          <View style={[st.box, { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }]}>
            <Feather name="tv" size={16} color="#7c3aed" />
            <Text style={[st.muted, { flex: 1, minWidth: 220 }]}>
              {menu.iptv.free.length > 1 ? 'Choose the set-top box for this combo.' : 'This customer has no IPTV account for this internet account yet - it is made now (it starts when the combo is paid).'}
            </Text>
            <Btn label={menu.iptv.free.length > 1 ? 'Choose STB' : 'Set up IPTV account'} icon="plus" onPress={setUpTv} loading={busy === 'iptv_combo'} disabled={!!busy} />
          </View>
        )
      ) : null}
    </View>
  ) : null;

  // closed (or closing): nothing to show - account is gone, so nothing may read it
  if (!visible || !account) return null;
  // straight to IPTV and its setup questions are up: only that pop-up (no empty window behind it)
  if (startKind && menu && branches && !chooseStb) {
    return (
      <IptvSetupForm setup={branches.setup} internetId={account.internet_id} busy={busy === branches.kind}
        onCancel={onClose}
        onSubmit={(a) => withIptv(branches.kind, branches.then, a)} />
    );
  }

  return (
    <ModalShell inline={inline} visible={visible} title={startKind ? 'IPTV recharge' : renewal ? 'Renewal' : 'Recharge'} icon={!startKind && renewal ? 'fast-forward' : 'refresh-cw'} iconColor="#ea580c" onClose={onClose} maxWidth={renewal ? 1000 : 520}
      footer={startKind ? <Btn label="Back" kind="ghost" onPress={onClose} /> : renewal && menu && !autoGoing ? (
        <>
          <Btn label="Back" kind="ghost" onPress={onClose} />
          {canChangePlan ? <Btn label="Change plan" kind="ghost" icon="trending-up" onPress={() => !ottOnCombo && onChangePlan && onChangePlan()} disabled={ottOnCombo} /> : null}
          {comboHere ? null : internetHere ? (
            <Btn label={`${scheduledRenewal ? 'Schedule renewal' : 'Renew'}${selOpt.price !== undefined ? ` · ₹${Number(selOpt.price).toFixed(2)}` : ''}`} icon="check" onPress={renewInternet} disabled={!!busy} loading={busy === 'internet'} />
          ) : (
            <Btn label={selOpt ? (selOpt.viaChangePlan ? 'Change plan' : 'Continue') : 'Choose'} icon="arrow-right" onPress={goRenew} disabled={!selOpt || !!busy} loading={!!busy} />
          )}
        </>
      ) : inline ? <Btn label="Back" kind="ghost" onPress={onClose} /> : null}>
      {loading && !menu ? (
        <View style={st.center}><ActivityIndicator color="#ea580c" /><Text style={st.muted}>Loading…</Text></View>
      ) : null}
      {error ? <Note tone="error" text={error} /> : null}
      {menu && autoGoing && !error ? (
        <View style={st.center}><ActivityIndicator color="#ea580c" /></View>
      ) : menu && startKind ? (
        // straight to IPTV: only the questions for a new IPTV account / the STB to use
        <View>
          {busy && !branches && !chooseStb ? <View style={st.center}><ActivityIndicator color="#7c3aed" /><Text style={st.muted}>Setting up the IPTV account…</Text></View> : null}
          {chooseStb ? (
            <IptvStbPicker accounts={chooseStb.list} username={net.username} busy={!!busy}
              onCancel={onClose}
              onPick={(id) => { const c = chooseStb; setChooseStb(null); c.then(id, false); }} />
          ) : null}
          {branches ? (
            <IptvSetupForm setup={branches.setup} internetId={account.internet_id} busy={busy === branches.kind}
              onCancel={onClose}
              onSubmit={(a) => withIptv(branches.kind, branches.then, a)} />
          ) : null}
        </View>
      ) : menu ? (
        <ScrollView style={inline ? null : { maxHeight: 560 }}>
          {inline || renewal ? null : (
          <View style={st.head}>
            <Feather name="wifi" size={16} color="#ea580c" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.headTitle} numberOfLines={1}>{net.username}</Text>
              <Text style={st.tileSub} numberOfLines={1}>
                {net.combo ? `Combo ${net.combo.combo_name}` : net.plan_name || 'No package'} · {net.is_active ? `Valid till ${formatApiDate(net.expiration)}` : `Expired ${formatApiDate(net.expiration)}`}
              </Text>
            </View>
            <View style={[st.pill, { backgroundColor: net.is_active ? '#dcfce7' : '#fee2e2' }]}>
              <Text style={[st.pillText, { color: net.is_active ? '#15803d' : '#b91c1c' }]}>{net.is_active ? 'ACTIVE' : 'EXPIRED'}</Text>
            </View>
          </View>
          )}
          {net.combo && !net.is_active ? (
            // internet expired, its combo STB still running: internet alone takes it off the combo
            <Text style={[st.tileSub, { color: '#be185d', marginTop: 8 }]}>
              The internet part of the combo "{net.combo.combo_name}" has ended. Internet + IPTV renews the combo; Internet alone takes it off the combo (the STB is unbound and renews on its own).
            </Text>
          ) : null}

          {chooseStb ? (
            <IptvStbPicker
              accounts={chooseStb.list}
              username={net.username}
              busy={!!busy}
              onCancel={() => setChooseStb(null)}
              onPick={(id) => { const c = chooseStb; setChooseStb(null); c.then(id, false); }}
            />
          ) : null}
          {chooseOtt ? (
            <View style={st.pickBox}>
              <Text style={st.section}>WHICH OTT ACCOUNT GOES WITH {net.username}?</Text>
              {chooseOtt.list.map((a) => (
                <TouchableOpacity key={a.id} style={st.option} onPress={() => { const c = chooseOtt; setChooseOtt(null); c.then(a.id, false); }}>
                  <Feather name="play-circle" size={14} color="#0284c7" />
                  <Text style={st.optionText} numberOfLines={1}>{a.label}</Text>
                  <Text style={st.tileSub}>{a.is_active ? 'Active' : 'Expired'}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          {branches ? (
            <IptvSetupForm
              setup={branches.setup}
              internetId={account.internet_id}
              busy={busy === branches.kind}
              onCancel={() => setBranches(null)}
              onSubmit={(a) => withIptv(branches.kind, branches.then, a)}
            />
          ) : null}

          {renewal ? renewalView : (
            <>
              <Text style={st.section}>CHOOSE WHAT TO RECHARGE</Text>
              <View style={grid ? { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' } : null}>
                {list.map((kind) => <View key={kind} style={grid ? { width: '49.3%' } : null}>{tile(kind)}</View>)}
              </View>
            </>
          )}
          {!renewal && !list.length ? <Note text="No plans are assigned to this operator yet." /> : null}
          {menu.iptv.bound_elsewhere > 0 || menu.ott.bound_elsewhere > 0 ? (
            <Text style={[st.muted, { marginTop: 10 }]}>
              The customer's other {menu.iptv.bound_elsewhere ? 'STBs' : ''}{menu.iptv.bound_elsewhere && menu.ott.bound_elsewhere ? ' / ' : ''}{menu.ott.bound_elsewhere ? 'OTT accounts' : ''} belong to their other internet accounts.
            </Text>
          ) : null}
        </ScrollView>
      ) : null}
    </ModalShell>
  );
};

const st = StyleSheet.create({
  center: { alignItems: 'center', gap: 8, padding: 24 },
  schedNote: { marginTop: 4, padding: 10, borderRadius: 10, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a', gap: 4 },
  schedText: { fontSize: 12.5, color: '#92400e', lineHeight: 19 },
  curCard: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 14, borderRadius: 12, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
  curCol: { flex: 1, minWidth: 180, gap: 2 },
  curLabel: { fontSize: 10.5, fontWeight: '800', color: '#94a3b8', letterSpacing: 0.6 },
  curValue: { fontSize: 14.5, fontWeight: '800', color: '#0f172a' },
  curSub: { fontSize: 12, color: '#64748b' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  pickLabel: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginBottom: 6 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  tag: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  optName: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  box: { width: '100%', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff', gap: 8 },
  boxTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  lineLabel: { fontSize: 13, color: '#64748b' },
  lineAmt: { flexShrink: 1, textAlign: 'right', fontSize: 13, fontWeight: '700', color: '#0f172a' },
  totalLine: { borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, marginTop: 2 },
  totalLabel: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  totalAmt: { fontSize: 18, fontWeight: '900', color: '#0f766e' },
  muted: { fontSize: 12, color: '#64748b' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa', marginBottom: 6 },
  headTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 10, fontWeight: '800' },
  section: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.6, marginTop: 14, marginBottom: 8 },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, backgroundColor: '#ffffff', marginBottom: 8 },
  tileBig: { padding: 14, backgroundColor: '#fffaf5' },
  tileIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tileTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  tileSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  changeBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#99f6e4', backgroundColor: '#f0fdfa', marginBottom: 8 },
  changeTitle: { fontSize: 14, fontWeight: '700', color: '#0f766e' },
  pickBox: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#ddd6fe', backgroundColor: '#faf5ff', marginTop: 10, gap: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e9d5ff' },
  optionText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#0f172a' },
});
