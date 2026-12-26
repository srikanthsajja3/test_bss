import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { toast } from '../toast/toast';
import { NoCancelNote, ScheduleNote, ChangePlanNote, NoStbNote } from '../BilingualNote';
import { ModalShell, Note, Btn, SearchSelect, planTags, NewExpiryRow, addDays } from '../internet/shared';
import { confirmDialog } from '../confirm/confirmDialog';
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
  onRenewInternet = null, renderCombo = null, onAccountsChanged = null, canChangePlanHere = false, startKind = null, onChangePlanDone = null }) => {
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

  // Change plan (another package now): the server's numbers for every plan it can move to -
  // shown right here, paid from here (no second page)
  const [cpOpts, setCpOpts] = useState(null); // { 'internet:<sub>' | 'combo:<id>': option }
  const [cpCur, setCpCur] = useState(null);
  const loadCp = async (m) => {
    setCpOpts(null);
    setCpCur(null);
    if (!m || m.mode !== 'renewal' || m.renewal?.kind !== 'internet' || m.renewal?.expired) return;
    if (!onChangePlan || !canChangePlanHere) { setCpOpts({}); setCpCur({ can_change: false, reason: 'You are not allowed to change plans.' }); return; }
    const res = await OneBssApi.getChangePlanOptions(m.internet.internet_id);
    if (!res.ok || res.data?.success === false) { setCpOpts({}); return; }
    const d = res.data.data || {};
    const map = {};
    (d.options || []).forEach((o) => { map[`${o.type}:${o.id}`] = o; });
    setCpOpts(map);
    setCpCur({ ...(d.current || {}), can_change: d.can_change !== false, reason: d.reason || null, iptv_credit: d.iptv_credit || null });
  };
  useEffect(() => { if (menu) loadCp(menu); }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const [tvWarn, setTvWarn] = useState(false); // an IPTV tile tapped while no STB can be used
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
      setError(tv.no_stb_block || 'IPTV is not set up for this operator, so an IPTV account cannot be made for this customer.');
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
  // bill cycle (expired): the internet runs to its cycle date - combos with OTT are not offered yet
  const bcHide = (x) => !!net?.bill_cycle_renewal && (x === 'ott_combo' || x === 'tri_combo');
  const list = menu ? (renewal ? extras : Object.keys(KINDS).filter((x) => menu.counts[KINDS[x].count] > 0 && may(x) && !bcHide(x))) : [];
  const ottOnCombo = renewal?.kind === 'combo' && (renewal.combo_type === 'ott' || renewal.combo_type === 'iptv_ott');

  // renewal of an internet package: every combo of the operator (Internet + IPTV, + OTT, + IPTV + OTT)
  const renewCombos = renewal && renewal.kind === 'internet' ? (menu?.renewal_combos || [])
    // on a running combo: the other Internet + IPTV combos (changed now, the expiry kept)
    : renewal && renewal.kind === 'combo' ? (menu?.renewal_combos || []).filter((c) => (c.combo_type || 'iptv') === 'iptv') : [];
  // one "IPTV – no STB yet" per customer: it is with another internet account -> no IPTV here
  const tvBlock = menu?.iptv?.no_stb_block || null;

  // a new menu (another account / reopened): start from the current package again
  useEffect(() => { setSelKey('cur'); setRenewPlanKey(null); setTypeFilter('all'); setTvWarn(false); }, [menu]);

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
    if (!menu || menu.mode !== 'renewal' || !renewal || renewal.available === false || extras.length || renewCombos.length || !may(renewalKind)
      || (menu.renewal_packages || []).length || (menu.renewal_subs || []).length > 1) return; // other plans to choose: show the page
    autoRef.current = true;
    pick(renewalKind);
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoGoing = !startKind && !!menu && menu.mode === 'renewal' && !!renewal && renewal.available !== false && !extras.length && !renewCombos.length && may(renewalKind)
    && !(menu.renewal_packages || []).length && !((menu.renewal_subs || []).length > 1);

  // IPTV kinds when the customer's only no-STB IPTV is with another internet account: shown off, with why
  // shown only once an IPTV choice is picked (its tile tapped / its plan chosen), not all the time
  const tvOff = (kind) => (KINDS[kind].iptv && tvBlock && !menu?.iptv?.account ? { blockedTap: true } : {});
  const tvNote = tvWarn && tvBlock && !menu?.iptv?.account ? <NoStbNote withAccount={menu?.iptv?.no_stb_with} stb={menu?.iptv?.no_stb_box} other={menu?.iptv?.no_stb_other} /> : null;
  const tile = (kind, opts = {}) => {
    const k = KINDS[kind];
    const n = menu.counts[k.count];
    const needsNew = (k.iptv && !menu.iptv.account && !menu.iptv.free.length) || (k.ott && !menu.ott.account && !menu.ott.free.length);
    return (
      <TouchableOpacity key={kind + (opts.big ? '-r' : '')} style={[st.tile, opts.big && st.tileBig, { borderColor: `${k.color}55` }, opts.off && { opacity: 0.55 }]} onPress={() => (opts.blockedTap ? setTvWarn(true) : !opts.off && pick(kind))} disabled={!!busy || !!opts.off} activeOpacity={0.7}>
        <View style={[st.tileIcon, { backgroundColor: `${k.color}18` }]}>
          {busy === kind ? <ActivityIndicator size="small" color={k.color} /> : <Feather name={opts.big ? 'fast-forward' : k.icon} size={18} color={k.color} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.tileTitle} numberOfLines={1}>{opts.title || k.label}</Text>
          <Text style={[st.tileSub, opts.off && opts.sub ? { color: '#b91c1c' } : null]} numberOfLines={opts.off ? 4 : 2}>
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
  // the expiry after a renewal of `days` added to the current expiry (date only)
  const expiredPick = !!(renewal && renewal.expired); // expired: its package picked, recharged now from today
  const newExpiryOf = (days) => {
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (net?.bill_cycle_renewal && net?.bill_cycle && days) {
      // bill cycle (as the server, bill_cycle_lib.php): the next cycle date, + the plan's further months
      const day = Number(net.bill_cycle);
      const t = new Date();
      const at = (y, m) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
      let first = at(t.getFullYear(), t.getMonth());
      if (first.getDate() <= t.getDate()) first = at(t.getFullYear(), t.getMonth() + 1);
      const months = Math.max(1, Math.round(Number(days) / 30));
      const e = at(first.getFullYear(), first.getMonth() + months - 1);
      return `${String(e.getDate()).padStart(2, '0')} ${MON[e.getMonth()]} ${e.getFullYear()} (bill cycle)`;
    }
    const d = expiredPick ? new Date() : new Date(String(net?.expiration || '').replace(' ', 'T'));
    if (Number.isNaN(d.getTime()) || !days) return '—';
    d.setDate(d.getDate() + Number(days));
    return `${String(d.getDate()).padStart(2, '0')} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}`;
  };
  const renewOpts = !renewal || !menu ? [] : [
    // every OTHER package of the operator: Schedule (from the expiry) or Change plan (now)
    ...(may('internet') && renewal.kind === 'internet' ? (menu.renewal_packages || []).filter((sp) => !(menu.renewal_subs || []).some((x) => Number(x.sub_plan_id) === Number(sp.sub_plan_id))).map((sp) => ({
      key: `p${sp.sub_plan_id}`, kind: 'internet', comboId: null, planId: sp.plan_id, subPlanId: sp.sub_plan_id, type: 'internet',
      plan: sp.plan_name, sub: sp.name || `${sp.validity} days`, price: sp.price === null ? undefined : sp.price,
      validity: sp.validity, otherPackage: !(renewal && renewal.expired), note: renewal && renewal.expired ? `Starts today · New expiry: ${newExpiryOf(sp.validity)}` : `${sp.validity} days · Schedule or Change plan`,
    })) : []),
    // the current package: every sub plan (duration) of it the operator has (current one first)
    ...(renewal.available === false ? [] : may(renewalKind) ? (renewal.kind === 'internet' && (menu.renewal_subs || []).length
      ? [...menu.renewal_subs].sort((a, b) => (b.current ? 1 : 0) - (a.current ? 1 : 0)).map((sp) => ({
        key: sp.current ? 'cur' : `s${sp.sub_plan_id}`, kind: 'internet', comboId: null, subPlanId: sp.sub_plan_id, type: 'internet', current: true,
        plan: net.package_name || renewal.name || 'Current package', sub: sp.name || `${sp.validity} days`, price: sp.price === null ? undefined : sp.price,
        validity: sp.validity, note: `New expiry: ${newExpiryOf(sp.validity)}`, isCurSub: !!sp.current,
      }))
      : renewal.kind === 'combo' && renewCombos.some((c) => c.current) ? []
      : [{
        key: 'cur', kind: renewalKind, comboId: renewal.kind === 'combo' ? renewal.combo_id : null, type: renewalKind, current: true, isCurSub: true,
        plan: renewal.kind === 'combo' ? renewal.name : (net.package_name || renewal.name || 'Current package'),
        sub: renewal.kind === 'combo' ? 'Current combo' : (net.sub_plan_name || 'Current sub plan'),
        note: renewal.available === false ? 'Not in the plan list - choose a new package' : null,
      }]) : []),
    ...renewCombos.filter((c) => may(COMBO_KIND[c.combo_type] || 'iptv_combo') && !bcHide(COMBO_KIND[c.combo_type] || 'iptv_combo')).map((c) => {
      const kind = COMBO_KIND[c.combo_type] || 'iptv_combo';
      const curCombo = renewCombos.find((x) => x.current);
      const sameFamily = !!(renewal.kind === 'combo' && curCombo && c.plan === curCombo.plan);
      return {
        key: c.current ? 'cur' : `c${c.combo_id}`, kind, comboId: c.combo_id, type: kind,
        current: !!c.current, isCurSub: !!c.current, sameFamily,
        plan: c.plan || c.name, sub: c.sub || c.name, price: c.price, validity: c.validity,
        // Internet + OTT can't start from the expiry (OTT runs its own days): it starts now (Change
        // plan). Expired internet: every combo is just recharged from today.
        viaChangePlan: kind === 'ott_combo' && !expiredPick,
        blocked: KINDS[kind].iptv && tvBlock ? tvBlock : null,
        note: expiredPick ? 'Starts today'
          : kind === 'ott_combo' ? 'Starts now · unused days taken off'
          : renewal.kind === 'combo' ? (c.current || sameFamily ? 'Renews from the expiry' : 'Changes now · expiry kept')
          : kind === 'iptv_combo' ? 'IPTV matched to the internet' : undefined,
      };
    }),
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
  // the server's Change plan numbers for an option (null: it can't be a plan change now)
  const cpOf = (o) => (!o || !cpOpts ? null : cpOpts[o.kind === 'internet' ? `internet:${o.subPlanId}` : `combo:${o.comboId}`] || null);
  const cpWhyNot = cpCur && cpCur.can_change === false && cpCur.reason ? cpCur.reason
    : 'It can\'t be a plan change now: the new plan must cost more than what is left of the current one, with the same or a higher speed and validity.';
  const expiryFromToday = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + Number(days || 0));
    return `${String(d.getDate()).padStart(2, '0')} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}`;
  };
  const changeRef = React.useRef(null);
  // Change plan from here: the IPTV / OTT account set up first when the plan needs one, then paid
  const payChange = async (o) => {
    const cp = cpOf(o);
    if (!o || !cp || busy) return;
    const ok = await confirmDialog({
      title: 'Change the plan now?',
      description: 'The new plan starts today; the unused days of the current plan are taken off. The amount is debited from the wallet as soon as you continue.',
      lines: [['Account', net.username || `Internet #${net.internet_id}`], ['New plan', `${o.plan} · ${o.sub}`],
        ['Unused value', `- ₹${Number(cp.credit || 0).toFixed(2)}`], ['New expiry', expiryFromToday(cp.validity || o.validity)], ['To pay', `₹${Number(cp.charge).toFixed(2)}`]],
      confirmLabel: 'Yes, change plan',
    });
    if (!ok) return;
    changeRef.current = `cp${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const go = async (iptvId, ottId) => {
      setBusy('change');
      setError('');
      let res;
      try {
        res = await OneBssApi.changePlan({
          internet_id: net.internet_id,
          type: o.kind === 'internet' ? 'internet' : 'combo',
          ...(o.kind === 'internet' ? { sub_plan_id: o.subPlanId } : { combo_id: o.comboId }),
          ...(iptvId ? { iptv_id: iptvId } : {}),
          ...(ottId ? { ott_id: ottId } : {}),
          client_ref: changeRef.current,
        });
      } finally {
        setBusy('');
      }
      const d = res?.data || {};
      if (d.recheck || d.pending) {
        toast.warning(d.message || 'Paid — the provider has not confirmed yet. Use Recheck.', { autoClose: 12000 });
      } else if (!res?.ok || d.success === false) {
        setError(d.internet_failed ? `Change plan failed — ${d.message}` : d.message || `Change plan failed (HTTP ${res?.status}).`);
        if (res?.status === 402) toast.error(`Insufficient balance${d.amount_required !== undefined ? ` — needs ₹${Number(d.amount_required).toFixed(2)}, the wallet has ₹${Number(d.wallet_balance || 0).toFixed(2)}` : ''}.`, { autoClose: 8000 });
        return null;
      } else {
        toast.success(`Plan changed to ${o.plan} · ${o.sub}.${d.amount !== undefined ? ` ₹${Number(d.amount).toFixed(2)} debited.` : ''}`);
      }
      if (onChangePlanDone) onChangePlanDone();
      onClose();
      return null;
    };
    const k = KINDS[o.kind];
    if (k.iptv) return withIptv(o.kind, (iptvId) => (k.ott ? withOtt(o.kind, (ottId) => go(iptvId, ottId)) : go(iptvId, null)));
    if (k.ott) return withOtt(o.kind, (ottId) => go(null, ottId));
    return go(null, null);
  };
  const goRenew = () => {
    if (!selOpt || busy || selOpt.blocked) return;
    // Internet + OTT: moves to it now - paid right here
    if (selOpt.viaChangePlan) return payChange(selOpt);
    pick(selOpt.kind, selOpt.comboId, selOpt.subPlanId || null, selOpt.planId || null);
  };
  const isAcct = selOpt && (selOpt.kind === 'iptv' || selOpt.kind === 'ott');

  // ---- one page: an internet package is renewed from here; an Internet + IPTV combo shows its
  // add-ons + summary + pay button right here (the IPTV account is set up first when needed)
  const [embedTv, setEmbedTv] = useState(null);
  useEffect(() => { setEmbedTv(null); }, [menu]);
  const tvId = menu?.iptv?.account ? menu.iptv.account.id : embedTv;
  const comboHere = !!(selOpt && renderCombo && selOpt.kind === 'iptv_combo' && !selOpt.viaChangePlan && selOpt.comboId && !selOpt.blocked);
  const setUpTv = () => withIptv('iptv_combo', (id, created) => {
    setEmbedTv(id);
    if (created && onAccountsChanged) onAccountsChanged();
    return null;
  });
  const internetHere = !!(selOpt && onRenewInternet && selOpt.kind === 'internet');
  // another package: the operator picks Schedule (from the expiry) or Change plan (now)
  const [diffMode, setDiffMode] = useState('schedule');
  useEffect(() => { setDiffMode('schedule'); }, [selKey]);
  const otherPkg = internetHere && (renewal?.available === false || !!selOpt.otherPackage);
  // bill cycle (expired): the server's amount and expiry for this sub plan (bill_cycle.php?quote)
  const [bcQuote, setBcQuote] = useState(null);
  const bcSub = internetHere && expiredPick && net?.bill_cycle_renewal ? (selOpt.subPlanId || net.subplan_id) : null;
  useEffect(() => {
    setBcQuote(null);
    if (!bcSub || !net?.internet_id) return undefined;
    let live = true;
    OneBssApi.getBillCycleQuote(net.internet_id, bcSub).then((r) => { if (live && r?.ok && r.data?.applies) setBcQuote(r.data); }).catch(() => {});
    return () => { live = false; };
  }, [bcSub, net?.internet_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeNow = otherPkg && diffMode === 'change' && !!onChangePlan && canChangePlanHere;
  const scheduledRenewal = otherPkg && !changeNow;
  const cpSel = selOpt && (changeNow || selOpt.viaChangePlan) ? cpOf(selOpt) : null;
  const renewInternet = async () => {
    if (!internetHere || busy) return;
    if (changeNow) { payChange(selOpt); return; }
    const planId = selOpt.planId || net.package_id;
    const subPlanId = selOpt.subPlanId || net.subplan_id;
    const when = formatApiDate(net.expiration);
    const price = bcQuote && bcQuote.amount !== null ? `₹${Number(bcQuote.amount).toFixed(2)}` : selOpt.price !== undefined ? `₹${Number(selOpt.price).toFixed(2)}` : '—';
    const ok = await confirmDialog({
      title: scheduledRenewal ? 'Schedule this renewal?' : 'Renew this internet account?',
      description: scheduledRenewal ? null : 'The amount is debited from the wallet as soon as you continue.',
      lines: [['Account', net.username || `Internet #${net.internet_id}`], ['Plan', `${selOpt.plan} · ${selOpt.sub}`], ['Starts', expiredPick ? 'today' : `after ${when}`],
        ...(bcQuote ? [['Bill cycle', bcQuote.note], ['New expiry', formatApiDate(bcQuote.end)]] : selOpt.validity ? [['New expiry', newExpiryOf(selOpt.validity)]] : []), ['Amount', price]],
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
      {expiredPick && net.combo ? (
        <Text style={[st.tileSub, { color: '#be185d' }]}>
          The internet part of the combo "{net.combo.combo_name}" has ended. Internet + IPTV renews the combo; Internet alone takes it off the combo (the STB is unbound and renews on its own).
        </Text>
      ) : null}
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
          <Text style={st.curValue}>{expiredPick ? 'Starts today' : `Starts after ${formatApiDate(net.expiration)}`}</Text>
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
          {/* IPTV / OTT on their own: only until a plan is picked */}
          {extras.length && !comboHere && !selOpt ? (
            // IPTV / OTT on their own: open their account page (made first when there is none);
            // hidden while a combo is chosen
            <View style={{ marginTop: 4 }}>
              <Text style={st.pickLabel}>ALSO</Text>
              <View style={{ flexDirection: wideView ? 'row' : 'column', gap: 8 }}>
                {extras.map((kind) => <View key={kind} style={wideView ? { flex: 1 } : null}>{tile(kind, tvOff(kind))}</View>)}
              </View>
              {extras.some((k) => KINDS[k].iptv) && !(selOpt && selOpt.blocked) ? tvNote : null}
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
                {needsNewOf(selOpt.kind) && !selOpt.blocked ? <Text style={st.muted}>A new {needsNewOf(selOpt.kind)} account will be made.</Text> : null}
                {selOpt.blocked ? <NoStbNote withAccount={menu?.iptv?.no_stb_with} stb={menu?.iptv?.no_stb_box} other={menu?.iptv?.no_stb_other} /> : null}
                {/* the plan's own price; a plan change shows what is taken off and what is paid */}
                {cpSel ? (
                  <>
                    <View style={st.line}><Text style={st.lineLabel}>Price</Text><Text style={st.lineAmt}>₹{Number(cpSel.price).toFixed(2)}</Text></View>
                    <View style={st.line}><Text style={st.lineLabel}>Unused{cpCur?.days_left !== undefined ? ` (${cpCur.days_left} days)` : ''}</Text><Text style={[st.lineAmt, { color: '#0f766e' }]}>- ₹{Number(cpSel.credit || 0).toFixed(2)}</Text></View>
                    <View style={[st.line, st.totalLine]}><Text style={st.totalLabel}>To pay</Text><Text style={st.totalAmt}>₹{Number(cpSel.charge).toFixed(2)}</Text></View>
                  </>
                ) : bcQuote && !selOpt.blocked ? (
                  <>
                    <View style={st.line}><Text style={st.lineLabel}>Bill cycle</Text><Text style={[st.lineAmt, { color: '#1d4ed8' }]} numberOfLines={3}>{bcQuote.note}</Text></View>
                    {bcQuote.mode === 'prorated' ? <View style={st.line}><Text style={st.lineLabel}>Full price</Text><Text style={st.lineAmt}>₹{Number(bcQuote.full_price).toFixed(2)}</Text></View> : null}
                    <View style={[st.line, st.totalLine]}><Text style={st.totalLabel}>To pay</Text><Text style={st.totalAmt}>₹{Number(bcQuote.amount ?? selOpt.price).toFixed(2)}</Text></View>
                  </>
                ) : selOpt.price !== undefined && !selOpt.blocked ? (
                  <View style={[st.line, st.totalLine]}><Text style={st.totalLabel}>{selOpt.kind === 'internet' ? 'Price' : 'Combo price'}</Text><Text style={st.totalAmt}>₹{Number(selOpt.price).toFixed(2)}</Text></View>
                ) : null}
                {(() => {
                  // the date it runs till after this recharge
                  if (selOpt.blocked || isAcct || !selOpt.validity) return null;
                  if (changeNow || selOpt.viaChangePlan) return cpSel ? <NewExpiryRow value={addDays(null, cpSel.validity || selOpt.validity)} note="Starts today" /> : null;
                  if (internetHere && bcQuote) return <NewExpiryRow value={bcQuote.end} note="Bill cycle date" />;
                  if (internetHere) return <NewExpiryRow value={addDays(expiredPick ? null : net.expiration, selOpt.validity)} note={expiredPick ? 'Starts today' : `After ${formatApiDate(net.expiration)}`} />;
                  return null;
                })()}
                {otherPkg ? (
                  <View style={{ gap: 8, marginTop: 4 }}>
                    <Text style={st.pickLabel}>ANOTHER PACKAGE — HOW?</Text>
                    {[
                      { k: 'schedule', icon: 'calendar', title: 'Schedule', sub: `Starts when the current package ends (${formatApiDate(net.expiration)})` },
                      ...(onChangePlan && canChangePlanHere ? [{ k: 'change', icon: 'trending-up', title: 'Change plan', sub: 'Starts now · the unused days of the current package are taken off' }] : []),
                    ].map((o) => {
                      const on = diffMode === o.k;
                      return (
                        <TouchableOpacity key={o.k} onPress={() => setDiffMode(o.k)} disabled={!!busy}
                          style={[st.modeRow, on && { borderColor: '#ea580c', backgroundColor: '#fff7ed' }]}>
                          <Feather name={on ? 'check-circle' : 'circle'} size={16} color={on ? '#ea580c' : '#94a3b8'} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={st.modeTitle}><Feather name={o.icon} size={12} color="#0f172a" />  {o.title}</Text>
                            <Text style={st.muted}>{o.sub}</Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}
                {/* what happens with this choice - said once, plainly */}
                {(() => {
                  if (selOpt.blocked || isAcct) return isAcct ? <Text style={st.muted}>Opens its account page, where it is recharged.</Text> : null;
                  let what = null;
                  let bad = false;
                  if (internetHere && !otherPkg) what = expiredPick ? 'Recharges now, from today' : 'Renews now, from the current expiry';
                  else if (internetHere && scheduledRenewal) what = `Scheduled: starts after ${formatApiDate(net.expiration)}`;
                  else if (changeNow || selOpt.viaChangePlan) {
                    if (cpOpts === null) what = 'Working out the amount…';
                    else if (!cpSel) { what = cpWhyNot; bad = true; }
                    else what = `Changes now · the unused ₹${Number(cpSel.credit || 0).toFixed(2)} is taken off`;
                  } else if (selOpt.kind === 'iptv_combo') what = null; // the combo below says it
                  else if (expiredPick) what = `Starts today, ${selOpt.validity || ''} days. The amount to pay is confirmed on the next step.`;
                  else what = 'The amount to pay is confirmed on the next step.';
                  return what ? (
                    <View style={[st.whatBox, bad && { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}>
                      <Feather name={bad ? 'alert-circle' : 'info'} size={14} color={bad ? '#b91c1c' : '#15803d'} />
                      <Text style={[st.whatText, bad && { color: '#b91c1c' }]}>{what}</Text>
                    </View>
                  ) : null;
                })()}
                {/* the warnings, in English and Telugu: what is chosen can't be undone */}
                {!selOpt.blocked && !isAcct ? (
                  <>
                    {internetHere && scheduledRenewal ? <ScheduleNote /> : null}
                    {(changeNow || selOpt.viaChangePlan) && cpSel ? <ChangePlanNote /> : null}
                    <NoCancelNote />
                  </>
                ) : null}
              </>
            )}
          </View>
        </View>
        )}
      </View>
      {comboHere ? (
        tvId ? renderCombo({ iptvId: tvId, comboId: selOpt.comboId, onClose }) : tvBlock && !menu.iptv.free.length ? <NoStbNote withAccount={menu.iptv.no_stb_with} stb={menu.iptv.no_stb_box} other={menu.iptv.no_stb_other} /> : (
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
    <ModalShell inline={inline} visible={visible} title={startKind ? 'IPTV recharge' : renewal && !expiredPick ? 'Renewal' : 'Recharge'} icon={!startKind && renewal && !expiredPick ? 'fast-forward' : 'refresh-cw'} iconColor="#ea580c" onClose={onClose} maxWidth={renewal ? 1000 : 520}
      footer={startKind ? <Btn label="Back" kind="ghost" onPress={onClose} /> : renewal && menu && !autoGoing ? (
        <>
          <Btn label="Back" kind="ghost" onPress={onClose} />
          {/* one Renewal button: Change plan is one of its choices (another package), no button of its own */}
          {comboHere ? null : internetHere ? (
            <Btn label={changeNow ? `Change plan${cpSel ? ` · ₹${Number(cpSel.charge).toFixed(2)}` : ''}` : `${scheduledRenewal ? 'Schedule' : expiredPick ? 'Recharge' : 'Renew'}${selOpt.price !== undefined ? ` · ₹${Number(selOpt.price).toFixed(2)}` : ''}`}
              icon={changeNow ? 'trending-up' : 'check'} onPress={renewInternet} disabled={!!busy || (changeNow && !cpSel)} loading={busy === 'internet' || busy === 'change'} />
          ) : (
            <Btn label={selOpt ? (selOpt.viaChangePlan ? `Change plan${cpSel ? ` · ₹${Number(cpSel.charge).toFixed(2)}` : ''}` : 'Continue') : 'Choose'} icon={selOpt?.viaChangePlan ? 'trending-up' : 'arrow-right'} onPress={goRenew}
              disabled={!selOpt || !!busy || !!selOpt?.blocked || (selOpt?.viaChangePlan && !cpSel)} loading={!!busy} />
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
          {net.combo && !net.is_active && !renewal ? (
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
                {list.map((kind) => <View key={kind} style={grid ? { width: '49.3%' } : null}>{tile(kind, tvOff(kind))}</View>)}
              </View>
              {list.some((k) => KINDS[k].iptv) ? tvNote : null}
            </>
          )}
          {!renewal && !list.length ? <Note text="No plans are assigned to this operator yet." /> : null}
          {/* only when the choice needs an STB / OTT account (an IPTV / OTT plan picked) */}
          {(() => {
            const k = renewal ? (selOpt ? KINDS[selOpt.kind] : null) : tvWarn ? { iptv: true } : null;
            const tvO = !!(k && k.iptv && menu.iptv.bound_elsewhere > 0);
            const ottO = !!(k && k.ott && menu.ott.bound_elsewhere > 0);
            return tvO || ottO ? (
              <Text style={[st.muted, { marginTop: 10 }]}>
                The customer's other {tvO ? 'STBs' : ''}{tvO && ottO ? ' / ' : ''}{ottO ? 'OTT accounts' : ''} belong to their other internet accounts.
              </Text>
            ) : null;
          })()}
        </ScrollView>
      ) : null}
    </ModalShell>
  );
};

const st = StyleSheet.create({
  whatBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#f0fdf4', borderWidth: 1, borderColor: '#bbf7d0', marginTop: 4 },
  whatText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#166534', lineHeight: 18 },
  modeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 10, borderRadius: 10, borderWidth: 1.5, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  modeTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a', marginBottom: 2 },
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
