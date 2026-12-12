import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Btn, Note, SearchSelect, planTags } from '../internet/shared';
import { NoCancelNote } from '../BilingualNote';
import { comboPlanName } from '../combo/comboGroups';
import { formatApiDate } from '../CustomerAccountsOverview';
import { AddonList } from '../combo/ComboRechargeModal';
import { ownedChannels, overlapReason, selectedConflicts } from '../iptv/packRules';
import { AddOttModal } from '../ott/AddOttModal';
import { IptvSetupForm, IptvStbPicker } from './IptvSetupForm';
import { IptvChannelsModal } from '../iptv/IptvChannelsModal';
import { confirmDialog } from '../confirm/confirmDialog';

const money = (v) => (v === null || v === undefined || isNaN(Number(v)) ? '—' : `₹${Number(v).toFixed(2)}`);
const TYPE = {
  internet: { label: 'Internet', color: '#ea580c' },
  iptv: { label: 'Internet + IPTV', color: '#db2777' },
  ott: { label: 'Internet + OTT', color: '#0284c7' },
  iptv_ott: { label: 'Internet + IPTV + OTT', color: '#7c3aed' },
};
const typeOf = (o) => (o.type === 'internet' ? 'internet' : o.combo_type);
const newRef = () => `cp${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/**
 * Change plan of an active internet account (change_plan.php). Every amount on this screen comes
 * from the server: the plan list carries the server's price and charge, and the summary is a
 * server quote for the chosen plan + add-ons (the same calculation the change itself uses).
 * Props: visible, onClose, account (raw internet account), onDone(), inline
 */
export const ChangePlanModal = ({ visible, inline = false, onClose, account, onDone, preset = null }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sel, setSel] = useState(null);
  const [filter, setFilter] = useState('all');
  const [planKey, setPlanKey] = useState(null); // the Plan chosen (its Sub plans in the second dropdown)
  const [addons, setAddons] = useState(new Set());
  const [addonTab, setAddonTab] = useState('A-la-carte');
  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [branches, setBranches] = useState(null);
  const [stbPick, setStbPick] = useState(null); // several free STBs: which one
  const [channelsOf, setChannelsOf] = useState(null); // a plan's DPO whose channels (+ FTA) are shown
  const [ottStep, setOttStep] = useState(false); // making the customer's OTT account first
  const quoteSeq = useRef(0);

  useEffect(() => {
    if (!visible || !account?.internet_id) return undefined;
    let alive = true;
    setData(null);
    setSel(null);
    setError('');
    setBranches(null);
    setStbPick(null);
    setAddons(new Set());
    setQuote(null);
    setFilter('all');
    setPlanKey(null);
    setLoading(true);
    OneBssApi.getChangePlanOptions(account.internet_id).then((res) => {
      if (!alive) return;
      setLoading(false);
      if (!res.ok || res.data?.success === false) {
        setError(res.data?.message || `Could not load the plans (HTTP ${res.status}).`);
        return;
      }
      setData(res.data.data);
    });
    return () => { alive = false; };
  }, [visible, account?.internet_id]);

  const options = data?.options || [];
  const opt = options.find((o) => `${o.type}:${o.id}` === sel) || null;

  // the server's numbers for the choice (debounced while add-ons are ticked)
  useEffect(() => {
    if (!opt) {
      setQuote(null);
      return undefined;
    }
    const seq = ++quoteSeq.current;
    setQuoting(true);
    const t = setTimeout(async () => {
      const res = await OneBssApi.changePlan({
        action: 'quote',
        internet_id: account.internet_id,
        type: opt.type,
        ...(opt.type === 'combo' ? { combo_id: opt.id } : { sub_plan_id: opt.id }),
        addon_sub_plan_ids: [...addons],
      });
      if (seq !== quoteSeq.current) return;
      setQuoting(false);
      if (!res.ok || res.data?.success === false) {
        setQuote({ error: res.data?.message || 'Could not work out the amount.' });
        return;
      }
      setQuote(res.data.data);
    }, 250);
    return () => clearTimeout(t);
  }, [sel, addons]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const c = { all: options.length };
    options.forEach((o) => { c[typeOf(o)] = (c[typeOf(o)] || 0) + 1; });
    return c;
  }, [options]);
  const shown = options.filter((o) => filter === 'all' || typeOf(o) === filter);
  // Plan > Sub plan: internet plan > its sub plans; combo Plan > its durations
  const plans = useMemo(() => {
    const m = new Map();
    shown.forEach((o) => {
      // Plan name only (never "plan · sub plan"): from the server, else worked out from the name
      const [pn, sn] = String(o.name || '').split(' · ');
      const planName = o.plan_name || (o.type === 'internet' ? pn : comboPlanName({ combo_name: o.name }));
      const k = o.plan_key || `${o.type === 'internet' ? 'i' : `c${o.combo_type}`}|${planName.toLowerCase()}`;
      if (!o.sub_name) {
        const mo = Math.max(1, Math.round(Number(o.validity || 0) / 30));
        o.sub_name = o.type === 'internet' ? (sn || `${o.validity} days`) : (mo > 1 ? `${mo} Months` : Number(o.validity) === 30 ? '1 Month' : `${o.validity} days`);
      }
      if (!m.has(k)) m.set(k, { key: k, name: planName, type: typeOf(o), subs: [] });
      m.get(k).subs.push(o);
    });
    return [...m.values()].map((g) => ({ ...g, subs: g.subs.sort((a, b) => a.validity - b.validity || a.price - b.price) }));
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = plans.find((g) => g.key === planKey) || null;
  // a plan chosen before (Renewal: a combo of another internet package) - chosen here once loaded
  const presetDone = useRef(null);
  useEffect(() => {
    if (!preset || !data || presetDone.current === data) return;
    presetDone.current = data;
    const g = plans.find((x) => x.subs.some((o) => o.type === preset.type && String(o.id) === String(preset.id)));
    const o = g ? g.subs.find((x) => x.type === preset.type && String(x.id) === String(preset.id)) : null;
    if (g) setPlanKey(g.key);
    if (o && !o.blocked_reason) choose(o);
  }, [data, plans]); // eslint-disable-line react-hooks/exhaustive-deps

  // add-ons (IPTV plans only): a pack repeating a channel of the DPO / FTA / another add-on can't be taken
  const addonPacks = useMemo(() => (data?.addons || []).filter((p) => p.type === addonTab), [data, addonTab]);
  const chosen = (data?.addons || []).filter((p) => addons.has(p.sub_plan_id));
  const basePacks = [opt?.dpo, data?.fta].filter(Boolean);
  const owned = ownedChannels([...basePacks, ...chosen]);
  const conflicts = selectedConflicts(basePacks, chosen);
  const toggle = (id) => setAddons((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  const choosePlan = (k) => {
    setPlanKey(k);
    const g = plans.find((x) => x.key === k);
    const ok = g ? g.subs.filter((o) => !o.blocked_reason) : [];
    if (ok.length === 1) choose(ok[0]);
    else { setSel(null); setAddons(new Set()); }
  };

  const choose = (o) => {
    if (!o || o.blocked_reason) return;
    setSel(`${o.type}:${o.id}`);
    setAddons(new Set());
  };

  const submit = async (iptvAnswers = null, ottIdNew = null) => {
    // asked once, on the first press (the IPTV / OTT setup steps call this again)
    if (!iptvAnswers && !ottIdNew && opt && quote && !quote.error) {
      const ok0 = await confirmDialog({
        title: 'Change the plan?',
        description: 'The new plan starts today and the amount is debited from the wallet as soon as you continue.',
        lines: [['Account', account?.username || `Internet #${account?.internet_id}`], ['New plan', opt.name], ['Amount', money(quote.total)]],
        confirmLabel: 'Yes, change plan',
      });
      if (!ok0) return;
    }
    if (!opt || submitting || !quote || quote.error) return;
    const ottId = ottIdNew || data.ott?.id || null;
    if (opt.needs_ott && !ottId) {
      // no OTT account yet: made first (the OTT form asks only for a missing detail), then the change
      setOttStep(true);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      let iptvId = data.iptv?.id || null;
      if (opt.needs_iptv && !iptvId) {
        // no IPTV account yet: made now — branch / "has an IPTV box?" / STB asked first
        const r = await OneBssApi.createPendingIptv(account.internet_id, iptvAnswers || {});
        if (r.data?.needs_setup || r.data?.choose_branch) {
          setBranches({ ...r.data, ask_branch: r.data.ask_branch ?? !!r.data.choose_branch, ask_box: r.data.ask_box ?? true });
          return;
        }
        setBranches(null);
        if (r.data?.choose_account && (r.data.accounts || []).length) {
          setStbPick(r.data.accounts);
          return;
        }
        setStbPick(null);
        if (!r.ok || r.data?.success === false) {
          setError(r.data?.message || 'Could not make the IPTV account.');
          return;
        }
        iptvId = r.data.iptv_id;
      }
      const res = await OneBssApi.changePlan({
        internet_id: account.internet_id,
        type: opt.type,
        ...(opt.type === 'combo' ? { combo_id: opt.id } : { sub_plan_id: opt.id }),
        ...(iptvId && opt.needs_iptv ? { iptv_id: iptvId } : {}),
        ...(ottId && opt.needs_ott ? { ott_id: ottId } : {}),
        addon_sub_plan_ids: [...addons],
        client_ref: newRef(),
      });
      const d = res.data || {};
      if (d.recheck || d.pending) {
        toast.warning(d.message || 'Paid — the provider has not confirmed yet. Use Recheck.', { autoClose: 12000 });
      } else if (!res.ok || d.success === false) {
        // internet goes first: when RADIUS refuses it the change stops there, nothing is debited
        setError(d.internet_failed ? `Change plan failed — ${d.message}` : d.message || `Change plan failed (HTTP ${res.status}).`);
        return;
      } else {
        toast.success(`Plan changed to ${opt.name}.${d.amount !== undefined ? ` ₹${Number(d.amount).toFixed(2)} debited.` : ''}`);
      }
      onDone && onDone();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const cur = data?.current;
  const tv = data?.iptv_credit;

  const currentCard = cur ? (
    <View style={st.curCard}>
      <View style={st.curCol}>
        <Text style={st.curLabel}>NOW ON</Text>
        <Text style={st.curValue} numberOfLines={2}>{cur.kind === 'combo' ? `${TYPE[cur.combo_type]?.label || 'Combo'} · ` : ''}{cur.name}</Text>
      </View>
      <View style={st.curCol}>
        <Text style={st.curLabel}>VALID TILL</Text>
        <Text style={st.curValue}>{formatApiDate(cur.until)}</Text>
        <Text style={st.curSub}>{cur.days_left} days left</Text>
      </View>
      <View style={st.curCol}>
        <Text style={st.curLabel}>UNUSED VALUE</Text>
        <Text style={[st.curValue, { color: '#0f766e' }]}>{money(cur.credit)}</Text>
        {tv ? <Text style={st.curSub}>+ IPTV {money(tv.credit)} ({tv.days_left} days) with IPTV plans</Text> : null}
      </View>
    </View>
  ) : null;

  const list = (
    <View style={{ flex: wide ? 1.35 : undefined, width: wide ? undefined : '100%', minWidth: 0 }}>
      <View style={st.chips}>
        {['all', 'internet', 'iptv', 'ott', 'iptv_ott'].filter((k) => k === 'all' || counts[k]).map((k) => {
          const on = filter === k;
          const color = k === 'all' ? '#0f766e' : TYPE[k].color;
          return (
            <TouchableOpacity key={k} onPress={() => { setFilter(k); setPlanKey(null); setSel(null); setAddons(new Set()); }} style={[st.chip, on && { backgroundColor: color, borderColor: color }]}>
              <Text style={[st.chipText, on && { color: '#ffffff' }]}>{k === 'all' ? 'All' : TYPE[k].label} {counts[k] || 0}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={{ gap: 10 }}>
        <View>
          <Text style={st.pickLabel}>PLAN ({plans.length})</Text>
          <SearchSelect
            value={plan ? plan.key : null}
            accent="#0f766e"
            placeholder="Choose a plan…"
            searchPlaceholder="Search plan…"
            emptyText="No plan matches"
            options={plans.map((g) => ({
              value: g.key,
              label: g.name,
              tags: planTags(g.type === 'internet' ? 'internet' : 'combo', g.type),
              search: g.subs.map((o) => `${o.name} ${o.detail || ''}`).join(' '),
            }))}
            onChange={choosePlan}
          />
        </View>
        <View>
          <Text style={st.pickLabel}>SUB PLAN{plan ? ` (${plan.subs.length})` : ''}</Text>
          <SearchSelect
            value={opt && plan && plan.subs.includes(opt) ? `${opt.type}:${opt.id}` : null}
            disabled={!plan}
            accent="#0f766e"
            placeholder={plan ? 'Choose a sub plan…' : 'Choose a plan first'}
            searchPlaceholder="Search sub plan…"
            emptyText="No sub plan matches"
            options={(plan?.subs || []).map((o) => ({
              value: `${o.type}:${o.id}`,
              label: `${o.sub_name || `${o.validity} days`} · ${money(o.price)}`,
              sub: o.blocked_reason || `pay ${money(o.charge)}`,
              disabled: !!o.blocked_reason,
            }))}
            onChange={(v) => choose(options.find((o) => `${o.type}:${o.id}` === v))}
          />
        </View>
        {opt ? (
          <View style={[st.opt, { borderColor: (TYPE[typeOf(opt)] || TYPE.internet).color, backgroundColor: `${(TYPE[typeOf(opt)] || TYPE.internet).color}0d` }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[st.tag, { color: (TYPE[typeOf(opt)] || TYPE.internet).color }]}>{(TYPE[typeOf(opt)] || TYPE.internet).label.toUpperCase()} · {opt.validity} DAYS{opt.speed_mbps ? ` · ${Number(opt.speed_mbps)} MBPS` : ''}</Text>
              <Text style={st.optName} numberOfLines={1}>{opt.name}</Text>
              <Text style={st.muted} numberOfLines={2}>{opt.detail || ' '}</Text>
              {opt.dpo?.sub_plan_id ? (
                <TouchableOpacity onPress={() => setChannelsOf({ sub_plan_id: opt.dpo.sub_plan_id, name: opt.dpo.plan_name })} style={{ alignSelf: 'flex-start' }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#7c3aed', textDecorationLine: 'underline', marginTop: 2 }}>Channels (with FTA)</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : null}
        {!shown.length ? <Text style={[st.muted, { padding: 14, textAlign: 'center' }]}>No plan to change to.</Text> : null}
      </View>
    </View>
  );

  const addonBox = opt?.needs_iptv && (data?.addons || []).length ? (
    <View style={st.box}>
      <Text style={st.boxTitle}>IPTV add-ons <Text style={st.muted}>(optional)</Text></Text>
      <View style={st.seg}>
        {['A-la-carte', 'Broadcaster'].map((k) => {
          const n = (data.addons || []).filter((p) => p.type === k).length;
          const on = addonTab === k;
          return (
            <TouchableOpacity key={k} style={[st.segBtn, on && st.segOn]} onPress={() => setAddonTab(k)}>
              <Text style={[st.segText, on && { color: '#ffffff' }]}>{k === 'Broadcaster' ? 'Broadcasters' : k} {n}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <AddonList
        packs={addonPacks}
        selected={addons}
        onToggle={toggle}
        disabled={submitting}
        emptyText={`No ${addonTab === 'Broadcaster' ? 'Broadcaster' : 'A-la-carte'} packs for this operator.`}
        blockReason={(p) => overlapReason(p, owned)}
        conflictOf={(p) => conflicts.get(p.sub_plan_id) || null}
        searchLabel="channels"
      />
    </View>
  ) : null;

  const summary = (
    <View style={[st.box, { gap: 8 }]}>
      <Text style={st.boxTitle}>Summary</Text>
      {!opt ? <Text style={st.muted}>Choose a new plan.</Text> : null}
      {opt && quoting && !quote ? <ActivityIndicator color="#0f766e" /> : null}
      {quote?.error ? <Note tone="error" text={quote.error} /> : null}
      {opt && quote && !quote.error ? (
        <>
          {(quote.lines || []).map((l, i) => (
            <View key={i} style={st.line}>
              <Text style={st.lineLabel} numberOfLines={2}>{l.label}</Text>
              <Text style={[st.lineAmt, l.amount < 0 && { color: '#0f766e' }]}>{l.amount < 0 ? `− ${money(-l.amount)}` : money(l.amount)}</Text>
            </View>
          ))}
          <View style={[st.line, st.totalLine]}>
            <Text style={st.totalLabel}>To pay</Text>
            <Text style={st.totalAmt}>{quoting ? '…' : money(quote.total)}</Text>
          </View>
        </>
      ) : null}
    </View>
  );

  return (
    <ModalShell
      visible={visible}
      inline={inline}
      title={`Change plan${account?.username ? ` — ${account.username}` : ''}`}
      icon="trending-up"
      iconColor="#0f766e"
      onClose={onClose}
      maxWidth={1000}
      busy={submitting}
      footer={data?.can_change ? (
        <>
          <Btn label="Back" kind="ghost" onPress={onClose} disabled={submitting} />
          <Btn label={quote && !quote.error && opt ? `Change plan · pay ${money(quote.total)}` : 'Choose a plan'} icon="check" onPress={() => submit()}
            disabled={!opt || !quote || !!quote.error || quoting} loading={submitting} />
        </>
      ) : <Btn label="Back" kind="ghost" onPress={onClose} />}
    >
      {loading ? <View style={st.center}><ActivityIndicator color="#0f766e" /></View> : null}
      {error ? <Note tone="error" text={error} /> : null}
      {currentCard}
      {data && !data.can_change ? <Note text={data.reason} /> : null}
      {ottStep && data ? (
        <AddOttModal
          inline
          visible
          customer={{ cust_id: data.cust_id }}
          partnerId={data.partner_id}
          onClose={() => setOttStep(false)}
          onAdded={(d) => {
            setOttStep(false);
            if (d?.ott_id) {
              setData((x) => ({ ...x, ott: { id: d.ott_id } }));
              submit(null, d.ott_id); // carry on with the change
            }
          }}
        />
      ) : null}
      {channelsOf ? <IptvChannelsModal pack={channelsOf} onClose={() => setChannelsOf(null)} /> : null}
      {stbPick ? (
        <IptvStbPicker
          accounts={stbPick}
          username={account?.username}
          busy={submitting}
          onCancel={() => setStbPick(null)}
          onPick={(id) => submit({ iptv_id: id })}
        />
      ) : null}
      {branches ? (
        <IptvSetupForm
          setup={branches}
          internetId={account.internet_id}
          busy={submitting}
          onCancel={() => setBranches(null)}
          onSubmit={(a) => submit(a)}
        />
      ) : null}
      {data?.can_change ? (
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: 16, alignItems: wide ? 'flex-start' : 'stretch', marginTop: 4, width: '100%' }}>
          {list}
          <View style={{ flex: wide ? 1 : undefined, width: wide ? undefined : '100%', gap: 12, minWidth: 0 }}>
            {addonBox}
            {summary}
          </View>
        </View>
      ) : null}
      <NoCancelNote />
    </ModalShell>
  );
};

const st = StyleSheet.create({
  center: { padding: 24, alignItems: 'center' },
  muted: { fontSize: 12, color: '#64748b' },
  curCard: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 14, borderRadius: 12, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 12 },
  curCol: { flex: 1, minWidth: 180, gap: 2 },
  curLabel: { fontSize: 10.5, fontWeight: '800', color: '#94a3b8', letterSpacing: 0.6 },
  curValue: { fontSize: 14.5, fontWeight: '800', color: '#0f172a' },
  curSub: { fontSize: 12, color: '#64748b' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  pickLabel: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginBottom: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff', marginBottom: 8 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tag: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  optName: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  optPrice: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  optPay: { fontSize: 12, fontWeight: '700', color: '#0f766e' },
  box: { width: '100%', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff', gap: 6 },
  boxTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  seg: { flexDirection: 'row', gap: 6, marginVertical: 4 },
  segBtn: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 8, backgroundColor: '#f1f5f9' },
  segOn: { backgroundColor: '#8b5cf6' },
  segText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  lineLabel: { flex: 1, fontSize: 13, color: '#334155' },
  lineAmt: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  totalLine: { borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, marginTop: 2 },
  totalLabel: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  totalAmt: { fontSize: 18, fontWeight: '900', color: '#0f766e' },
});
