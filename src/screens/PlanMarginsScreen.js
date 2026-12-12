// Packages page (plan_level_margins.php): Internet, IPTV, OTT and Combo.
//   Super admin / Super Distributor: pick a partner of the Super Distributor's tree (search by
//   company, name or username), give it packages ("Same as parent" or ticked one by one — never
//   more than its parent has) and, for a Distributor / Sub Distributor, its margin (every package,
//   or per package; the % is worked out from the amount). Operators are given packages only.
//   Distributor / Sub Distributor: sees its own packages, what it pays and its margin (read-only;
//   only the Super Distributor sets margins).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator, useWindowDimensions, Animated, Easing } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../components/toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { can, tabAllowed } from '../services/staffAccess';
import { SafeSelect } from '../components/SafeSelect';
import { IptvChannelsModal } from '../components/iptv/IptvChannelsModal';
import { TagPills } from '../components/internet/shared';
import { BulkAssignView } from '../components/plans/BulkAssignView';

// Combos: a Sub plan's label from the combo name ("..._3 Months" -> "3 Months"), else its days
const comboSubLabel = (p) => {
  const m = String(p.name || '').replace(/\s*\(off\)$/, '').match(/([0-9]+)\s*(month|day|year)s?\s*$/i);
  if (m) return `${m[1]} ${m[2][0].toUpperCase()}${m[2].slice(1).toLowerCase()}${Number(m[1]) === 1 ? '' : 's'}`;
  return p.validity || p.name;
};
const comboTags = (label) => (/OTT/.test(label || '') ? (/IPTV/.test(label || '') ? ['internet', 'iptv', 'ott'] : ['internet', 'ott']) : ['internet', 'iptv']);

const SERVICES = {
  internet: { label: 'Internet', icon: 'wifi', color: '#0284c7' },
  iptv: { label: 'IPTV', icon: 'tv', color: '#7c3aed' },
  ott: { label: 'OTT', icon: 'play-circle', color: '#0ea5e9' },
  combo: { label: 'Combo', icon: 'layers', color: '#db2777' },
};
const LEVEL = {
  'Super Distributor': { color: '#0f766e', bg: '#ccfbf1', short: 'SD' },
  Distributor: { color: '#1d4ed8', bg: '#dbeafe', short: 'D' },
  'Sub Distributor': { color: '#6d28d9', bg: '#ede9fe', short: 'SubD' },
  Operator: { color: '#b45309', bg: '#fef3c7', short: 'Op' },
};
const lv = (label) => LEVEL[label] || LEVEL.Operator;

const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;
const cleanNum = (v) => v.replace(/[^0-9.]/g, '');

/**
 * A margin typed as ₹ or as % — the other one is worked out. Saved as %. ₹ is on `refBuy` (the
 * price the partner buys that package at; for a plan / every package: its 30-day package).
 * `onRs` replaces the ₹ -> % working (every package: each plan gets its own %).
 */
const MarginPair = ({ pct, onPct, refBuy, onRs, rsValue, editable = true, placeholderPct = '', bad = false, dim = false }) => {
  const [rsText, setRsText] = useState(null); // the ₹ as typed, while typing it
  const toRs = (p) => (p !== '' && p !== null && p !== undefined && isFinite(Number(p)) && Number(refBuy) > 0 ? String(r2((Number(p) * Number(refBuy)) / 100)) : '');
  const shownRs = rsText !== null ? rsText : (rsValue !== undefined ? rsValue : toRs(pct));
  const on = pct !== '' || (rsValue !== undefined && rsValue !== '');
  const boxSt = [st.pairBox, on && st.inOn, bad && st.inBad, (!editable || dim) && st.inRo];
  return (
    <View style={st.pair}>
      <View style={boxSt}>
        <Text style={st.pairUnit}>₹</Text>
        <TextInput
          style={st.pairIn}
          value={shownRs}
          editable={editable && !dim}
          selectTextOnFocus
          onFocus={() => setRsText(shownRs)}
          onBlur={() => setRsText(null)}
          placeholder={toRs(placeholderPct) || '0'}
          placeholderTextColor="#94a3b8"
          keyboardType="decimal-pad"
          onChangeText={(v) => {
            const t = cleanNum(v);
            setRsText(t);
            if (onRs) onRs(t);
            else onPct(t === '' ? '' : Number(refBuy) > 0 ? String(r4((Number(t) * 100) / Number(refBuy))) : '');
          }}
        />
      </View>
      <View style={[boxSt, { width: 82 }]}>
        <TextInput
          style={st.pairIn}
          value={pct}
          editable={editable && !dim}
          selectTextOnFocus
          placeholder={placeholderPct !== '' ? String(placeholderPct) : '0'}
          placeholderTextColor="#94a3b8"
          keyboardType="decimal-pad"
          onChangeText={(v) => onPct(cleanNum(v))}
        />
        <Text style={st.pairUnit}>%</Text>
      </View>
    </View>
  );
};
// always to the paisa: ₹190.90, ₹120.36
const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (v) => (v === null || v === undefined || !isFinite(v) ? '—' : `${Number(v).toFixed(Number(v) % 1 ? 2 : 0)}%`);
const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
// a zero shows as the placeholder, so typing 10 gives 10 (not 010 / 100)
const box = (v) => (v === null || v === undefined || Number(v) === 0 ? '' : String(v));
const nameOf = (a) => (a?.company_name || '').trim() || a?.partner_name || '';
const initials = (s) => String(s || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

// ---------------------------------------------------------------- loading placeholder
// A softly glowing bar shown in place of a count while the new service's numbers are fetched.
const Glow = ({ width = 90, height = 22 }) => {
  const v = React.useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
      Animated.timing(v, { toValue: 0, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  const backgroundColor = v.interpolate({ inputRange: [0, 1], outputRange: ['#e2e8f0', '#f1f5f9'] });
  return <Animated.View style={{ width, height, borderRadius: 11, backgroundColor }} />;
};

// ---------------------------------------------------------------- how a price is made
// IPTV DPO: Pioneer's price + GST, the FTA pack + GST (FTA goes with every DPO) = base price.
const PriceParts = ({ pp, saPrice }) => {
  const m2 = (v) => `₹${Number(v || 0).toFixed(2)}`;
  return (
    <View style={st.ppBox}>
      <Text style={st.ppLine} numberOfLines={1}>
        <Text style={st.ppKey}>DPO </Text>{m2(pp.dpo)} + GST {m2(pp.dpo_gst)} = <Text style={st.ppVal}>{m2(pp.dpo_total)}</Text>
      </Text>
      {pp.fta_name ? (
        <Text style={st.ppLine} numberOfLines={1}>
          <Text style={st.ppKey}>FTA </Text>{m2(pp.fta)} + GST {m2(pp.fta_gst)} = <Text style={st.ppVal}>{m2(pp.fta_total)}</Text>
        </Text>
      ) : null}
      <Text style={st.ppLine} numberOfLines={1}>
        <Text style={st.ppKey}>Base price </Text>{m2(pp.dpo_total)}{pp.fta_name ? ` + ${m2(pp.fta_total)}` : ''} = <Text style={st.ppVal}>{m2(pp.total)}</Text>
      </Text>
    </View>
  );
};

// wide table cells: the base price (IPTV: DPO + GST, FTA + GST) and the margins of the levels above
const m2 = (v) => `₹${Number(v || 0).toFixed(2)}`;
const BaseCell = ({ p, off }) => {
  const pp = p.price_parts;
  return (
    <View style={{ alignItems: 'flex-end', opacity: off ? 0.45 : 1 }}>
      {pp ? (
        <>
          <Text style={st.cellSmall}>DPO {m2(pp.dpo)} + GST = <Text style={st.cellSmallB}>{m2(pp.dpo_total)}</Text></Text>
          {pp.fta_name ? <Text style={st.cellSmall}>FTA {m2(pp.fta)} + GST = <Text style={st.cellSmallB}>{m2(pp.fta_total)}</Text></Text> : null}
          <Text style={st.cellMain}>{m2(pp.total)}</Text>
        </>
      ) : (
        <Text style={st.cellMain}>{m2(p.sa_price)}</Text>
      )}
    </View>
  );
};
const AboveCell = ({ p, off }) => (
  <View style={{ alignItems: 'flex-end', gap: 2, opacity: off ? 0.45 : 1 }}>
    {(p.chain || []).length ? (p.chain || []).map((c) => (
      <View key={c.partner_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={[st.lvlTag, { color: lv(c.label).color, backgroundColor: lv(c.label).bg }]} numberOfLines={1}>{lv(c.label).short}</Text>
        <Text style={[st.cellSmall, { maxWidth: 96 }]} numberOfLines={1}>{c.name || ''}</Text>
        <Text style={st.cellSmallB}>+ {m2(c.margin)}</Text>
      </View>
    )) : <Text style={st.ppNote}>—</Text>}
  </View>
);

// Base price + each level's margin above this partner = what it pays
const PriceChain = ({ p, isOp }) => {
  const m2 = (v) => `₹${Number(v || 0).toFixed(2)}`;
  const steps = (p.chain || []);
  return (
    <Text style={st.chainLine} numberOfLines={1}>
      <Text style={st.ppKey}>Base </Text>{m2(p.sa_price)}
      {steps.map((c) => (
        <Text key={c.partner_id}> + {lv(c.label).short} {m2(c.margin)}</Text>
      ))}
      {' = '}<Text style={st.ppVal}>{m2(p.buy_price)}</Text>{isOp ? ' operator pays' : ' pays'}
    </Text>
  );
};

// ---------------------------------------------------------------- all partners, one row each
// The first view of the page: every partner of the tree with its packages, and an
// "Assign Packages" button at the end of the row that opens the assign page for it.
const PartnersTable = ({ admins, filter, setFilter, q, setQ, onAssign, canEdit, wide, svc, totalPackages, loading }) => {
  const byId = useMemo(() => Object.fromEntries(admins.map((a) => [String(a.partner_id), a])), [admins]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return admins.filter((a) => {
      if (filter === 'dist' && a.role !== 'admin') return false;
      if (filter === 'ops' && a.role !== 'operator') return false;
      if (!t) return true;
      return `${a.company_name} ${a.partner_name} ${a.username} ${a.label}`.toLowerCase().includes(t);
    });
  }, [admins, filter, q]);
  const counts = { all: admins.length, dist: admins.filter((a) => a.role === 'admin').length, ops: admins.filter((a) => a.role === 'operator').length };
  const flat = !!q.trim() || filter !== 'all';
  // IPTV counts DPOs only: the Broadcaster / A-la-carte / FTA packs come with any DPO
  const isIptv = svc.label === 'IPTV';
  const unit = (n) => (isIptv ? `${n} DPO${n === 1 ? '' : 's'}` : `${n}`);
  const packagesText = (a) => {
    if (a.is_top) return `${unit(a.packages)} of ${totalPackages}`;
    if (a.follows_parent) return `${unit(a.packages)} · same as parent`;
    return a.packages ? `${unit(a.packages)} given` : 'None given';
  };
  return (
    <View style={[st.card, { padding: 0, overflow: 'hidden' }]}>
      <View style={[st.ptBar, !wide && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={[st.searchBox, { marginBottom: 0 }, wide && { flex: 1, maxWidth: 420 }]}>
          <Feather name="search" size={14} color="#94a3b8" />
          <TextInput style={st.searchIn} value={q} onChangeText={setQ} placeholder="Search company, name, username" placeholderTextColor="#94a3b8" />
          {q ? <TouchableOpacity onPress={() => setQ('')}><Feather name="x" size={14} color="#94a3b8" /></TouchableOpacity> : null}
        </View>
        <View style={[st.chips, { marginBottom: 0 }]}>
          {[['all', 'All'], ['dist', 'Distributors'], ['ops', 'Operators']].map(([k, label]) => (
            <TouchableOpacity key={k} style={[st.chip, filter === k && st.chipOn]} onPress={() => setFilter(k)}>
              <Text style={[st.chipText, filter === k && st.chipTextOn]}>{label} <Text style={{ opacity: 0.7 }}>{counts[k]}</Text></Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      {wide ? (
        <View style={[st.ptRow, st.ptHead]}>
          <Text style={[st.ptTh, { flex: 2.4 }]}>Partner</Text>
          <Text style={[st.ptTh, { flex: 1.2 }]}>Level</Text>
          <Text style={[st.ptTh, { flex: 1.6 }]}>Under</Text>
          <Text style={[st.ptTh, { flex: 1.4 }]}>{isIptv ? 'IPTV DPOs' : `${svc.label} packages`}</Text>
          <Text style={[st.ptTh, { width: 170, textAlign: 'right' }]}>Action</Text>
        </View>
      ) : null}
      {!shown.length ? <Text style={[st.emptySmall, { padding: 20 }]}>No partner matches.</Text> : null}
      {shown.map((a) => {
        const L = lv(a.label);
        const parent = byId[String(a.parent_id)];
        const btn = (
          <TouchableOpacity style={[st.assignBtn, !canEdit && st.assignBtnView]} onPress={() => onAssign(a)}>
            <Feather name={canEdit ? 'package' : 'eye'} size={14} color={canEdit ? '#fff' : '#0f766e'} />
            <Text style={[st.assignText, !canEdit && { color: '#0f766e' }]}>{canEdit ? 'Assign Packages' : 'View Packages'}</Text>
          </TouchableOpacity>
        );
        const pk = loading ? <Glow width={a.is_top ? 110 : 90} /> : (
          <View style={[st.countPill, a.packages ? st.countOn : st.countOff, { alignSelf: 'flex-start' }]}>
            <Text style={[st.countText, { color: a.packages ? '#047857' : '#94a3b8' }]}>{packagesText(a)}</Text>
          </View>
        );
        const who = (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <View style={[st.avatar, { backgroundColor: L.bg }]}><Text style={[st.avatarText, { color: L.color }]}>{initials(nameOf(a))}</Text></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.pName} numberOfLines={1}>{nameOf(a)}</Text>
              <Text style={st.pSub} numberOfLines={1}>{[a.partner_name !== nameOf(a) ? a.partner_name : null, a.username || null].filter(Boolean).join(' · ') || ' '}</Text>
            </View>
          </View>
        );
        if (!wide) {
          return (
            <View key={a.partner_id} style={st.ptCardRow}>
              {who}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                <Text style={[st.levelTag, { color: L.color, backgroundColor: L.bg }]}>{a.label}</Text>
                {pk}
              </View>
              <View style={{ marginTop: 10 }}>{btn}</View>
            </View>
          );
        }
        return (
          <View key={a.partner_id} style={st.ptRow}>
            <View style={{ flex: 2.4, minWidth: 0, paddingLeft: flat ? 0 : Math.min(a.depth, 4) * 18 }}>{who}</View>
            <View style={{ flex: 1.2 }}><Text style={[st.levelTag, { color: L.color, backgroundColor: L.bg, alignSelf: 'flex-start' }]}>{a.label}</Text></View>
            <Text style={[st.ptTd, { flex: 1.6 }]} numberOfLines={1}>{a.is_top ? 'Super admin' : parent ? nameOf(parent) : '—'}</Text>
            <View style={{ flex: 1.4 }}>{pk}</View>
            <View style={{ width: 170, alignItems: 'flex-end' }}>{btn}</View>
          </View>
        );
      })}
    </View>
  );
};

export const PlanMarginsScreen = ({ user, refreshSignal, service = 'internet', onService }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const canEdit = can(user, `packages.${service}`, 'edit'); // staff: the Packages switch of this service
  const svc = SERVICES[service] || SERVICES.internet;
  const focus = useMemo(() => {
    try {
      const f = JSON.parse(localStorage.getItem('onebss_packages_focus') || 'null');
      localStorage.removeItem('onebss_packages_focus');
      return f;
    } catch (e) { return null; }
  }, []);
  const [topId, setTopId] = useState(focus?.top ? String(focus.top) : '');
  const [adminId, setAdminId] = useState(focus?.partner ? String(focus.partner) : '');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pq, setPq] = useState('');
  const [pFilter, setPFilter] = useState('all');
  // list of all partners first; "Assign Packages" opens the assign page of one partner
  const [assigning, setAssigning] = useState(!!focus?.partner);
  const [bulk, setBulk] = useState(false); // Bulk assign: one plan to many partners
  useEffect(() => { setBulk(false); }, [service, topId]);
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all');
  const [def, setDef] = useState('');
  const [per, setPer] = useState({});
  const [grp, setGrp] = useState({});
  const [openGroups, setOpenGroups] = useState({}); // plan cards opened (+) / closed (−) // % for a whole plan (all its sub plans): { plan name: % }
  const [defRs, setDefRs] = useState(''); // ₹ typed for every package (each plan's % worked out from it)
  const [follow, setFollow] = useState(false);
  const [picked, setPicked] = useState({});
  const [dirty, setDirty] = useState(false);
  const [channelsOf, setChannelsOf] = useState(null); // IPTV pack whose channels are shown

  const isSet = data?.mode === 'set';
  const selected = data?.admin;
  const isTop = !!selected?.is_top;
  const isOp = !!selected?.is_operator;
  const opM = isOp && isSet ? data?.op_margins : null; // the partner above, on this operator
  const opMode = !!opM?.ready;
  // margin boxes: only the Super Distributor (and the super admin) sets margins. A Distributor /
  // Sub Distributor sees its packages, what it pays and its margin, read-only.
  const showM = isSet && (!isOp || opMode);
  // IPTV, margins on one operator: no "Operator pays" column
  const showNext = showM && !(opMode && service === 'iptv');
  const choosing = isSet && !isTop && !follow;

  const apply = (raw) => {
    // an operator's page: the margin the partner above keeps on THIS operator. Its rows work like
    // a partner's: "Pays" = what the partner above pays, "Next level pays" = what the operator pays.
    const om = raw.mode === 'set' && raw.admin?.is_operator && raw.op_margins?.ready ? raw.op_margins : null;
    const d = om ? { ...raw, plans: (raw.plans || []).map((p) => ({ ...p, op_pays: p.buy_price, buy_price: p.parent_buy })) } : raw;
    setData(d);
    const a = d.admin;
    if (om) {
      // a saved 0% IS a margin (none on this operator): shown as 0, never as "empty = normal
      // margin" - the page shows exactly what the operator is charged
      const boxOp = (v) => (v === null || v === undefined ? '' : String(Number(v)));
      setDef(boxOp(om.default));
      const o = {};
      (d.plans || []).forEach((p) => { if (p.op_rate !== null && p.op_rate !== undefined) o[p.key] = boxOp(p.op_rate); });
      setPer(o);
      setGrp(Object.fromEntries(Object.entries(om.groups || {}).map(([g, v]) => [g, boxOp(v)])));
      setDefRs('');
      setFollow(!!a?.follows_parent);
      const pk = {};
      (d.plans || []).forEach((p) => { if (p.assigned) pk[p.key] = true; });
      setPicked(pk);
      if (a) setAdminId(String(a.partner_id));
    } else if (d.mode === 'set') {
      // margins saved in ₹ the old way are not shown as %: they are typed again in %
      const oldRupees = a?.unit_ready && a?.unit === 'amount';
      setDef(oldRupees ? '' : box(a?.default));
      const o = {};
      if (!oldRupees) (d.plans || []).forEach((p) => { if (p.margin !== null && p.margin !== undefined) o[p.key] = box(p.margin); });
      setPer(o);
      setGrp(oldRupees ? {} : Object.fromEntries(Object.entries(d.groups && !Array.isArray(d.groups) ? d.groups : {}).map(([g, v]) => [g, box(v)])));
      setDefRs('');
      setFollow(!!a?.follows_parent);
      const pk = {};
      (d.plans || []).forEach((p) => { if (p.assigned) pk[p.key] = true; });
      setPicked(pk);
      if (a) setAdminId(String(a.partner_id));
    } else {
      setDef(a?.default_own === null || a?.default_own === undefined ? '' : String(a.default_own));
      const o = {};
      (d.plans || []).forEach((p) => { if (p.own !== null && p.own !== undefined) o[p.key] = String(p.own); });
      setPer(o);
    }
    setDirty(false);
  };

  const load = useCallback(() => {
    setLoading(true);
    OneBssApi.getLevelMargins(service, topId, adminId).then((res) => {
      setLoading(false);
      if (!res.ok) { toast.error(res.data?.message || 'Could not load the packages'); setData(null); return; }
      apply(res.data);
      if (!topId && res.data.top) setTopId(String(res.data.top.partner_id));
    });
  }, [service, topId, adminId]);
  useEffect(() => { load(); }, [load, refreshSignal]);

  const confirmDiscard = () => !dirty || typeof window === 'undefined' || window.confirm('Discard the changes you have not saved?');
  const openAssign = (a) => { setAdminId(String(a.partner_id)); setAssigning(true); };
  const backToList = () => { if (confirmDiscard()) { if (dirty) apply(data); setAssigning(false); } };

  const has = (p) => (choosing ? !!picked[p.key] : true);
  // % mode: a margin is a % of the price the partner buys the package at (30% on ₹100 = ₹30,
  // on ₹500 = ₹150). Before the migration ran (or a partner lowering margins still given in ₹):
  // the old ₹ way, where the "every package" ₹ is per 30 days and scaled by the package's days.
  const pctMode = isSet ? !!selected?.unit_ready : selected?.unit === 'percent';
  const oldRupees = isSet && !!selected?.unit_ready && selected?.unit === 'amount';
  const factorOf = (p) => (Number(p.days) > 0 ? Number(p.days) / 30 : 1);
  const scaled = (p, m) => (pctMode ? Number(m) || 0 : Math.round((Number(m) || 0) * factorOf(p) * 100) / 100);
  const round2 = (v) => Math.round(v * 100) / 100;
  // the value in the unit (% or ₹) for a package, then the same in ₹
  const rateOf = (p) => {
    const v = per[p.key];
    if (isSet) {
      if (v !== undefined && v !== '') return Number(v) || 0;
      if (pctMode && grp[p.group] !== undefined && grp[p.group] !== '') return Number(grp[p.group]) || 0;
      // operator page, nothing typed: the partner above keeps its normal margin
      if (opMode && def === '') return p.normal_rate !== null && p.normal_rate !== undefined ? Number(p.normal_rate) : (Number(p.buy_price) > 0 ? (Number(p.normal_amount) * 100) / Number(p.buy_price) : 0);
      return scaled(p, def);
    }
    const o = v !== undefined && v !== '' ? Number(v) || 0 : (def !== '' ? scaled(p, def) : p.cap);
    return Math.min(o, p.cap);
  };
  const effOf = (p) => {
    if (isOp && !opMode) return 0;
    // nothing changed yet: the margin the partner above really keeps on this operator today
    // (the same one the operator's saved price - what a recharge debits - is made of)
    if (opMode && !dirty && p.parent_margin !== undefined && p.parent_margin !== null) return Number(p.parent_margin) || 0;
    if (opMode && def === '' && (per[p.key] === undefined || per[p.key] === '') && (grp[p.group] === undefined || grp[p.group] === '')) return Number(p.normal_amount) || 0;
    // still in ₹ (old way) and no % typed yet: what it keeps today
    if (oldRupees && def === '' && (per[p.key] === undefined || per[p.key] === '') && !grp[p.group]) return Number(p.effective) || 0;
    const r = rateOf(p);
    return pctMode ? round2((Number(p.buy_price) || 0) * r / 100) : r;
  };
  const unitText = (v) => (pctMode ? pct(v) : money(v));
  // IPTV DPO whose price doesn't include FTA: the FTA charged with it, for this partner and the next
  // level (the next level follows the margin typed for every package, else the saved one)
  const ftaOf = (p) => {
    const pp = p.price_parts;
    if (!pp || pp.fta_buy === undefined || pp.fta_buy === null) return null;
    const buy = Number(pp.fta_buy) || 0;
    let next = Number(pp.fta_next) || buy;
    if (isSet && pctMode && def !== '' && !opMode) next = round2(buy * (1 + (Number(def) || 0) / 100));
    return { buy, next };
  };

  // a plan's 30-day package (or the one closest to 30 days): the ₹ of a plan's margin is on it
  const refOf = (items) => {
    let best = null;
    (items || []).forEach((p) => {
      const d = Math.abs((Number(p.days) || 30) - 30);
      if (!best || d < best.d || (d === best.d && Number(p.buy_price) < Number(best.p.buy_price))) best = { d, p };
    });
    return best ? best.p : null;
  };
  const planItems = (g) => (data?.plans || []).filter((p) => p.group === g);
  // ₹ for every package: each plan gets the % that makes that ₹ on its 30-day package
  const setDefaultRupees = (t) => {
    setDefRs(t);
    setDirty(true);
    const next = {};
    [...new Set((data?.plans || []).map((p) => p.group))].forEach((g) => {
      const ref = refOf(planItems(g));
      next[g] = t === '' || !ref || !(Number(ref.buy_price) > 0) ? '' : String(r4((Number(t) * 100) / Number(ref.buy_price)));
    });
    setGrp(next);
    setDef('');
  };

  const allPlans = data?.plans || [];
  const plans = useMemo(() => {
    const t = q.trim().toLowerCase();
    return allPlans.filter((p) => {
      if (t && !`${p.name} ${p.group} ${p.validity}`.toLowerCase().includes(t)) return false;
      if (show === 'given' && !has(p)) return false;
      if (show === 'not' && has(p)) return false;
      return true;
    });
  }, [allPlans, q, show, picked, follow, choosing]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => {
    const g = [];
    const idx = {};
    plans.forEach((p) => {
      if (idx[p.group] === undefined) { idx[p.group] = g.length; g.push({ name: p.group, items: [] }); }
      g[idx[p.group]].items.push(p);
    });
    // combos: a Plan's Sub plans shortest first (1, 3, 6, 12 months), like the Combo Plans page
    if (service === 'combo') g.forEach((x) => x.items.sort((a, b) => (Number(a.days) || 0) - (Number(b.days) || 0)));
    return g;
  }, [plans, service]);
  const givenCount = allPlans.filter((p) => has(p)).length;
  const shownOn = plans.filter((p) => has(p)).length;
  const allShownOn = plans.length > 0 && shownOn === plans.length;
  const someShownOn = shownOn > 0;

  const save = async () => {
    setSaving(true);
    const planBody = {};
    Object.entries(per).forEach(([k, v]) => { if (v !== '') planBody[k] = num(v); });
    const body = isSet
      ? { action: 'save', service, top_id: data.top?.partner_id, admin_id: Number(adminId), follow_parent: !isTop && follow,
          packages: Object.keys(picked).filter((k) => picked[k]), default: num(def) || 0, plans: planBody,
          ...(opMode ? { op: { default: def === '' ? null : num(def), plans: planBody, groups: Object.fromEntries(Object.entries(grp).filter(([, v]) => v !== '').map(([g, v]) => [g, num(v)])) } } : {}),
          groups: Object.fromEntries(Object.entries(grp).filter(([, v]) => v !== '').map(([g, v]) => [g, num(v)])) }
      : { action: 'own', service, default: def === '' ? null : num(def), plans: planBody };
    const res = await OneBssApi.saveLevelMargins(body);
    setSaving(false);
    if (!res.ok) { toast.error(res.data?.message || 'Could not save'); return; }
    toast.success(res.data?.message || 'Saved');
    apply(res.data);
  };

  const operatorsFollow = async () => {
    if (!selected || (typeof window !== 'undefined' && !window.confirm(`Give every operator directly under ${nameOf(selected)} the same ${svc.label} packages as it?`))) return;
    const res = await OneBssApi.saveLevelMargins({ action: 'operators_follow', service, top_id: data.top?.partner_id, admin_id: Number(adminId) });
    if (!res.ok) { toast.error(res.data?.message || 'Could not save'); return; }
    toast.success(res.data?.message || 'Saved');
    apply(res.data);
  };

  const sync = async () => {
    if (!data?.top) return;
    setSyncing(true);
    let res;
    if (service === 'internet') res = await OneBssApi.syncInternetPlans(data.top.partner_id);
    else if (service === 'iptv') res = await OneBssApi.syncAllIptvPlans();
    else res = await OneBssApi.syncAllOttPlans();
    setSyncing(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Sync failed'); return; }
    toast.success(res.data?.message || 'Synced');
    load();
  };

  const goTop = (what) => {
    if (!data?.top || typeof window === 'undefined') return;
    const id = data.top.partner_id;
    window.location.hash = `partners?partner_id=${id}${what ? `&${what}=${id}` : ''}`;
  };

  const togglePick = (key) => { setPicked((o) => ({ ...o, [key]: !o[key] })); setDirty(true); };
  const setGroup = (items, on) => { setPicked((o) => { const n = { ...o }; items.forEach((p) => { n[p.key] = on; }); return n; }); setDirty(true); };

  const input = (value, onChange, placeholder, opts = {}) => (
    <TextInput
      style={[st.in, opts.wide && { width: 110 }, opts.on && st.inOn, opts.bad && st.inBad, (!canEdit || opts.disabled) && st.inRo]}
      value={value}
      editable={canEdit && !opts.disabled}
      selectTextOnFocus
      onChangeText={(v) => { onChange(v.replace(/[^0-9.]/g, '')); setDirty(true); }}
      placeholder={placeholder}
      placeholderTextColor="#94a3b8"
      keyboardType="decimal-pad"
    />
  );

  // ------------------------------------------------------------------ header bar
  const topBar = (
    <View style={[st.topBar, !wide && { flexDirection: 'column', alignItems: 'stretch' }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.seg}>
        {Object.entries(SERVICES).filter(([id]) => tabAllowed(user, `packages_${id}`)).map(([id, sv]) => {
          const on = service === id;
          return (
            <TouchableOpacity key={id} style={[st.segBtn, on && { backgroundColor: '#fff', boxShadow: '0px 1px 3px rgba(15,23,42,0.12)' }]}
              onPress={() => { if (!on && onService && confirmDiscard()) onService(id); }}>
              <Feather name={sv.icon} size={14} color={on ? sv.color : '#64748b'} />
              <Text style={[st.segText, on && { color: '#0f172a' }]}>{sv.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {data?.tops?.length ? (
          <View style={{ minWidth: 240, flex: wide ? 0 : 1 }}>
            <SafeSelect
              value={topId}
              title="Super Distributor"
              onChange={(v) => { if (confirmDiscard()) { setTopId(String(v)); setAdminId(''); setAssigning(false); } }}
              options={data.tops.map((t) => ({ value: String(t.partner_id), label: `${t.partner_name} · ${t.label}` }))}
            />
          </View>
        ) : null}
        {data?.mode === 'set' && data?.top && canEdit && !assigning && !bulk ? (
          <TouchableOpacity style={[st.ghostBtn, { backgroundColor: '#0f766e', borderColor: '#0f766e' }]} onPress={() => setBulk(true)}>
            <Feather name="users" size={14} color="#fff" />
            <Text style={[st.ghostText, { color: '#fff' }]}>Bulk assign</Text>
          </TouchableOpacity>
        ) : null}
        {data?.can_sync && data?.top && service !== 'combo' ? (
          <TouchableOpacity style={[st.ghostBtn, syncing && { opacity: 0.6 }]} onPress={sync} disabled={syncing}>
            {syncing ? <ActivityIndicator size="small" color="#0f766e" /> : <Feather name="refresh-cw" size={14} color="#0f766e" />}
            <Text style={st.ghostText}>{service === 'internet' ? 'Sync from RADIUS' : `Sync ${svc.label}`}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );

  if (loading && !data) return <View style={st.page}>{topBar}<ActivityIndicator style={{ marginTop: 60 }} color="#10b981" /></View>;
  if (!data || !data.top) {
    return (
      <View style={st.page}>{topBar}
        <View style={st.emptyBig}>
          <View style={st.emptyIcon}><Feather name="package" size={26} color="#94a3b8" /></View>
          <Text style={st.emptyTitle}>No Super Distributor yet</Text>
          <Text style={st.emptyText}>Packages are given from the partner directly under the super admin.</Text>
        </View>
      </View>
    );
  }

  const admins = data.admins || [];
  const L = lv(selected?.label);

  // ------------------------------------------------------------------ partner card
  // a partner's own view: no "Your packages" header and no counts (an operator: nothing - its
  // packages are listed below; a distributor keeps its own margin box)
  const partnerCard = selected && !(!isSet && isOp) ? (
    <View style={st.card}>
      {!isSet ? null : (
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <View style={[st.bigAvatar, { backgroundColor: L.bg }]}><Text style={[st.bigAvatarText, { color: L.color }]}>{initials(nameOf(selected))}</Text></View>
        <View style={{ flex: 1, minWidth: 200 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text style={st.hName} numberOfLines={1}>{isSet ? nameOf(selected) : 'Your packages'}</Text>
            <Text style={[st.levelTag, { color: L.color, backgroundColor: L.bg }]}>{selected.label}</Text>
          </View>
          <Text style={st.hSub} numberOfLines={2}>
            {[selected.partner_name !== nameOf(selected) ? selected.partner_name : null, selected.username || null,
              isTop ? 'directly under the super admin' : selected.parent_company || selected.parent_name ? `under ${selected.parent_company || selected.parent_name}` : null].filter(Boolean).join(' · ')}
          </Text>
        </View>
        {isSet && isTop && data.can_assign_top ? (
          <TouchableOpacity style={st.ghostBtn} onPress={() => goTop(service === 'combo' ? 'combo' : service === 'ott' ? '' : service)}>
            <Feather name={service === 'combo' ? 'plus' : 'edit-2'} size={14} color="#0f766e" />
            <Text style={st.ghostText}>{service === 'combo' ? 'Make combos' : 'Prices & packages'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      )}

      <View style={[st.stats, !isSet && { marginTop: 0 }]}>
        {isSet ? (
        <View style={st.stat}>
          <Text style={st.statLbl}>{svc.label} packages</Text>
          <Text style={st.statVal}>{givenCount}<Text style={st.statOf}> / {allPlans.length}</Text></Text>
        </View>
        ) : null}
        {showM ? (
          <View style={[st.stat, { minWidth: 230 }]}>
            <Text style={st.statLbl} numberOfLines={2}>
              {opMode ? `${opM.parent_name} margin on this operator` : pctMode
                ? (isSet ? 'Margin on every package' : `Your margin · max ${pct(selected.default)}`)
                : (isSet ? 'Margin per 30 days' : `Your margin per 30 days · max ${money(selected.default)}`)}
            </Text>
            {pctMode ? (
              <View style={{ marginTop: 6 }}>
                <MarginPair
                  pct={def}
                  onPct={(v) => { setDef(v); setDefRs(''); setDirty(true); if (defRs !== '') setGrp({}); }}
                  refBuy={refOf(data?.plans)?.buy_price}
                  onRs={isSet ? setDefaultRupees : undefined}
                  rsValue={isSet && defRs !== '' ? defRs : undefined}
                  editable={canEdit}
                  placeholderPct={isSet ? (defRs !== '' ? 'by plan' : opMode && opM.normal_default !== null ? String(opM.normal_default) : '') : String(selected.default ?? '')}
                  bad={!isSet && def !== '' && Number(def) > Number(selected.default || 0)}
                />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <Text style={st.rupee}>₹</Text>
                {input(def, setDef, isSet ? '0' : String(selected.default ?? 0), { wide: true, bad: !isSet && def !== '' && Number(def) > Number(selected.default || 0) })}
              </View>
            )}
            {isSet && pctMode ? null : <Text style={st.statHint}>
              {pctMode
                ? (() => {
                  const ref = refOf(data?.plans);
                  const eg = isSet && def !== '' && ref && Number(ref.buy_price) > 0
                    ? ` ${pct(Number(def))} = ${money(r2((Number(def) * Number(ref.buy_price)) / 100))} on ${ref.group}${ref.sub ? ` ${ref.sub}` : ''}.`
                    : '';
                  if (opMode) {
                    return `Only for this operator. Empty = ${opM.parent_name}'s normal margin${opM.normal_default !== null ? ` (${pct(opM.normal_default)})` : ''}. Type ₹ or % for every package, a plan, or one package.`;
                  }
                  return isSet
                    ? `Type ₹ (each plan gets it on its 30-day package) or %.${eg} A 180-day package gets 6× the 30-day ₹.`
                    : 'Type ₹ or %, at most what you were given.';
                })()
                : 'Scaled by days: 90 days ×3 · 180 days ×6'}
            </Text>}
          </View>
        ) : !isSet && !isOp ? (
          <View style={st.stat}>
            <Text style={st.statLbl}>Your margin</Text>
            <Text style={[st.statVal, { fontSize: 13, color: '#64748b' }]}>Set by your Super Distributor — per package below</Text>
          </View>
        ) : (
          <View style={st.stat}>
            <Text style={st.statLbl}>Margin</Text>
            <Text style={[st.statVal, { fontSize: 13, color: '#64748b' }]}>Operators sell to customers</Text>
          </View>
        )}
        {!isOp && selected.direct_operators ? (
          <View style={st.stat}>
            <Text style={st.statLbl}>Its operators</Text>
            <Text style={st.statVal}>{selected.direct_operators}</Text>
          </View>
        ) : null}
      </View>

      {isSet && oldRupees && (Number(selected.default) > 0 || (data.plans || []).some((p) => Number(p.margin) > 0)) ? (
        <View style={st.oldBox}>
          <Feather name="alert-circle" size={14} color="#b45309" />
          <Text style={st.oldText}>
            Margins of this partner are still in ₹, saved the old way{Number(selected.default) > 0 ? ` (${money(selected.default)} per 30 days on every package)` : ''}. They keep
            working until you type the % here and press Save.
          </Text>
        </View>
      ) : null}
      {isSet && !isTop ? (
        <View style={st.modeRow}>
          {/* phone: the two choices share the full width, each half; the parent's name is cut */}
          <View style={[st.modeSeg, width < 700 && st.modeSegFull]}>
            {[[true, `Same as ${selected.parent_company || selected.parent_name || 'parent'}`, 'copy'], [false, 'Pick packages', 'check-square']].map(([v, label, icon]) => (
              <TouchableOpacity key={String(v)} disabled={!canEdit} style={[st.modeBtn, width < 700 && st.modeBtnHalf, follow === v && st.modeOn]} onPress={() => { if (follow !== v) { setFollow(v); setDirty(true); } }}>
                <Feather name={icon} size={13} color={follow === v ? '#0f766e' : '#64748b'} />
                <Text style={[st.modeText, { flexShrink: 1 }, follow === v && { color: '#0f766e' }]} numberOfLines={1}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {!isOp && selected.direct_operators && canEdit ? (
            <TouchableOpacity onPress={operatorsFollow} style={{ marginLeft: 'auto' }}>
              <Text style={st.link}>Give the same to its {selected.direct_operators} operator{selected.direct_operators === 1 ? '' : 's'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  ) : null;

  // ------------------------------------------------------------------ packages table
  const emptyText = !isSet
    ? `No ${svc.label} packages are given to you yet.`
    : isTop
      ? service === 'combo'
        ? `${data.top.partner_name} has no combos yet — use "Make combos".`
        : `No ${svc.label} packages on ${data.top.partner_name} yet.${service === 'internet' ? ' Use "Sync from RADIUS".' : ''}`
      : `${selected?.parent_company || selected?.parent_name || 'Its parent'} has no ${svc.label} packages to give yet.`;

  // every plan is a card that opens (+) to its sub plans, like the plan catalogue pages
  const isOpen = (name) => (q.trim() ? true : openGroups[name] !== undefined ? openGroups[name] : groups.length <= 2);
  const setAllOpen = (v) => setOpenGroups(Object.fromEntries(groups.map((g) => [g.name, v])));
  const toolBtn = (label, icon, onPress, opts = {}) => (
    <TouchableOpacity style={[st.toolBtn, opts.primary && st.toolBtnPrimary]} onPress={onPress} disabled={opts.disabled}>
      {icon ? <Feather name={icon} size={13} color={opts.primary ? '#0f766e' : '#334155'} /> : null}
      <Text style={[st.toolBtnText, opts.primary && { color: '#0f766e' }]}>{label}</Text>
    </TouchableOpacity>
  );

  const table = (
    <View>
      <View style={[st.card, st.catBar]}>
        <View style={[st.searchBox, { flex: 1, minWidth: 200, marginBottom: 0 }]}>
          <Feather name="search" size={14} color="#94a3b8" />
          <TextInput style={st.searchIn} value={q} onChangeText={setQ} placeholder={`Search ${svc.label} packages`} placeholderTextColor="#94a3b8" />
        </View>
        <View style={st.toolRow}>
          {toolBtn('Expand all', 'chevrons-down', () => setAllOpen(true), { primary: true })}
          {toolBtn('Collapse all', 'chevrons-up', () => setAllOpen(false))}
          {choosing && canEdit && plans.length ? toolBtn('Select all', 'check-square', () => setGroup(plans, true)) : null}
          {choosing && canEdit && plans.length ? toolBtn('Deselect all', 'square', () => setGroup(plans, false)) : null}
        </View>
        {choosing ? (
          <View style={[st.chips, { marginBottom: 0 }]}>
            {[['all', 'All'], ['given', `Given (${givenCount})`], ['not', 'Not given']].map(([k, label]) => (
              <TouchableOpacity key={k} style={[st.chip, show === k && st.chipOn]} onPress={() => setShow(k)}>
                <Text style={[st.chipText, show === k && st.chipTextOn]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>
      {!allPlans.length ? <View style={[st.card, st.emptyBox]}><Feather name="inbox" size={20} color="#cbd5e1" /><Text style={st.emptyText}>{emptyText}</Text></View> : null}
      {allPlans.length && !plans.length ? <View style={[st.card, st.emptyBox]}><Text style={st.emptyText}>No package matches.</Text></View> : null}

      {groups.map((g) => {
        const gOn = g.items.filter((p) => has(p)).length;
        const open = isOpen(g.name);
        const allOn = gOn === g.items.length;
        const ref = refOf(planItems(g.name));
        const days = g.items.map((p) => Number(p.days) || 0).filter(Boolean);
        const minPay = Math.min(...g.items.map((p) => (Number(p.buy_price) || 0) + ((ftaOf(p) || {}).buy || 0))); // with the FTA charged with a DPO
        const allBtn = (
          <TouchableOpacity style={[st.allBtn, allOn && st.allBtnOn]} onPress={() => setGroup(g.items, !allOn)}>
            <Feather name={allOn ? 'check-square' : gOn ? 'minus-square' : 'square'} size={13} color={allOn ? '#047857' : '#475569'} />
            <Text style={[st.allBtnText, allOn && { color: '#047857' }]}>{allOn ? 'All given' : 'Give all'}</Text>
          </TouchableOpacity>
        );
        const planMargin = isSet && pctMode && showM && gOn ? (
          <View style={[st.groupMargin, !wide && { width: '100%', marginLeft: 0, justifyContent: 'flex-start' }]}>
            <Text style={st.groupMarginLbl} numberOfLines={1}>Plan margin{ref ? ` · ₹ on ${ref.sub || ref.name}` : ''}</Text>
            <MarginPair
              pct={grp[g.name] ?? ''}
              onPct={(v) => { setGrp((o) => ({ ...o, [g.name]: v })); setDefRs(''); setDirty(true); }}
              refBuy={ref?.buy_price}
              editable={canEdit}
              placeholderPct={def}
            />
          </View>
        ) : null;
        return (
          <View key={g.name} style={[st.planCard, open && st.planCardOpen, !gOn && choosing && st.planCardOff]}>
            <View style={st.planHead}>
              <TouchableOpacity style={st.planHeadMain} activeOpacity={0.7} onPress={() => setOpenGroups((o) => ({ ...o, [g.name]: !open }))}>
                <View style={[st.planIcon, { backgroundColor: gOn || !choosing ? '#ccfbf1' : '#f1f5f9' }]}>
                  <Feather name={svc.icon || 'package'} size={16} color={gOn || !choosing ? '#0f766e' : '#94a3b8'} />
                </View>
                <View style={{ flexShrink: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Text style={st.planName} numberOfLines={1}>{g.name}</Text>
                    <Text style={st.badgeBlue}>{g.items.length} {service === 'combo' ? `sub plan${g.items.length === 1 ? '' : 's'}` : `option${g.items.length === 1 ? '' : 's'}`}</Text>
                    {service === 'combo' ? <TagPills tags={comboTags(g.items[0]?.type_label)} /> : null}
                    {choosing ? (gOn ? <Text style={st.badgeGreen}>{gOn} given</Text> : <Text style={st.badgeGrey}>not given</Text>) : null}
                  </View>
                  <Text style={st.planSub} numberOfLines={1}>
                    {[days.length ? (Math.min(...days) === Math.max(...days) ? `${days[0]} days` : `${Math.min(...days)}–${Math.max(...days)} days`) : null,
                      isFinite(minPay) && minPay > 0 ? `${isSet ? 'pays' : 'you pay'} from ${money(minPay)}` : null].filter(Boolean).join(' · ')}
                  </Text>
                </View>
              </TouchableOpacity>
              {wide ? planMargin : null}
              {wide && choosing && canEdit ? allBtn : null}
              <TouchableOpacity style={[st.expBtn, open && st.expBtnOn]} onPress={() => setOpenGroups((o) => ({ ...o, [g.name]: !open }))} accessibilityLabel={open ? 'Close' : 'Open'}>
                <Feather name={open ? 'minus' : 'plus'} size={16} color={open ? '#0f766e' : '#334155'} />
              </TouchableOpacity>
            </View>
            {!wide && ((choosing && canEdit) || planMargin) ? (
              <View style={st.planHeadMore}>
                {choosing && canEdit ? allBtn : null}
                {planMargin}
              </View>
            ) : null}
            {open ? (
              <View style={st.planBody}>
                {wide ? (
                  <View style={[st.tr, st.innerHead]}>
                    {choosing ? <View style={{ width: 26 }} /> : null}
                    <Text style={[st.thText, { flex: 2.2 }]}>Option</Text>
                    {isSet ? <Text style={[st.thText, { width: 190, textAlign: 'right' }]}>Base price</Text> : null}
                    {isSet && !isTop ? <Text style={[st.thText, { width: 190, textAlign: 'right' }]}>+ Margins above</Text> : null}
                    <Text style={[st.thText, st.num]}>{isSet ? (isOp ? (opMode ? `${opM.parent_name} pays` : 'Operator pays') : 'Pays') : 'You pay'}</Text>
                    {!isSet && !isOp ? <Text style={[st.thText, st.num]}>Your margin</Text> : null}
                    {showM ? <Text style={[st.thText, pctMode ? { width: 200, textAlign: 'right' } : st.num]}>{pctMode ? (isSet ? `${opMode ? 'Its' : (selected?.label || '')} margin  ₹ / %` : 'Your margin  ₹ / %') : (isSet ? 'Margin' : 'Your margin')}</Text> : null}
                    {showM && !pctMode ? <Text style={[st.thText, { width: 84, textAlign: 'right' }]}>%</Text> : null}
                    {showNext ? <Text style={[st.thText, st.num]}>{opMode ? 'Operator pays' : 'Next level pays'}</Text> : null}
                  </View>
                ) : null}
            {g.items.map((p) => {
              const on = has(p);
              const v = per[p.key] ?? '';
              const bad = !isSet && v !== '' && Number(v) > p.cap;
              const ph = isSet ? String(scaled(p, def)) : String(def !== '' ? Math.min(scaled(p, def), p.cap) : p.cap);
              const inherited = isSet
                ? (grp[p.group] !== undefined && grp[p.group] !== '' ? grp[p.group] : (def !== '' || !opMode ? def : String(r4(rateOf(p)))))
                : (def !== '' ? def : String(p.cap));
              const pair = (
                <MarginPair
                  pct={v}
                  onPct={(nv) => { setPer((o) => ({ ...o, [p.key]: nv })); setDirty(true); }}
                  refBuy={p.buy_price}
                  editable={canEdit}
                  dim={!on}
                  placeholderPct={inherited}
                  bad={bad}
                />
              );
              const eff = effOf(p);
              const fta = ftaOf(p);
              const cell = input(v, (nv) => setPer((o) => ({ ...o, [p.key]: nv })), ph, { on: v !== '', bad, disabled: !on });
              const percent = on && p.buy_price > 0 ? (eff * 100) / p.buy_price : null;
              const check = choosing ? (
                <TouchableOpacity disabled={!canEdit} onPress={() => togglePick(p.key)} style={{ width: 26 }}>
                  <Feather name={on ? 'check-square' : 'square'} size={17} color={on ? '#0f766e' : '#94a3b8'} />
                </TouchableOpacity>
              ) : null;
              const name = (
                <TouchableOpacity activeOpacity={choosing ? 0.6 : 1} disabled={!choosing || !canEdit} onPress={() => togglePick(p.key)} style={{ flex: wide ? 2.2 : 1, minWidth: 0 }}>
                  <Text style={[st.pkgName, !on && st.off]} numberOfLines={2}>{service === 'combo' ? comboSubLabel(p) : (p.sub || p.name)}</Text>
                  {service === 'combo' ? <Text style={[st.pkgSub, !on && st.off]} numberOfLines={1}>{p.name}</Text> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Text style={st.pkgSub} numberOfLines={1}>{p.validity}</Text>
                    {(service === 'iptv' || service === 'combo') && p.channels ? (
                      <TouchableOpacity onPress={() => setChannelsOf({ sub_plan_id: service === 'combo' ? p.iptv_sub_plan_id : p.key, name: p.name })} accessibilityLabel="Channels">
                        <Text style={st.chanLink}>{p.channels} channels</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  {p.with_combo && !on ? <Text style={[st.pkgSub, { color: '#be185d' }]} numberOfLines={1}>In a combo only — tick to also sell it on its own</Text> : null}
                </TouchableOpacity>
              );
              return wide ? (
                <View key={p.key} style={[st.tr, st.optRow, !on && st.optOff]}>
                  {check}
                  {name}
                  {isSet ? <View style={{ width: 190, alignItems: 'flex-end' }}><BaseCell p={p} off={!on} /></View> : null}
                  {isSet && !isTop ? <View style={{ width: 190, alignItems: 'flex-end' }}><AboveCell p={p} off={!on} /></View> : null}
                  <View style={[st.td, st.num]}>
                    <Text style={[st.price, { textAlign: 'right' }, !on && st.off]}>{money(p.buy_price + (fta ? fta.buy : 0))}</Text>
                    {fta && isSet ? <Text style={[st.cellSmall, { textAlign: 'right' }]}>DPO {money(p.buy_price)} + FTA {money(fta.buy)}</Text> : null}
                  </View>
                  {!isSet && !isOp ? <Text style={[st.td, st.num, { color: '#64748b' }]}>{unitText(p.own !== null && p.own !== undefined ? Math.min(Number(p.own), Number(p.cap)) : p.cap)}</Text> : null}
                  {showM && pctMode ? <View style={[st.td, { width: 200, alignItems: 'flex-end' }]}>{on ? pair : <Text style={st.off}>—</Text>}</View> : null}
                  {showM && !pctMode ? <View style={[st.td, st.num]}>{on ? cell : <Text style={st.off}>—</Text>}</View> : null}
                  {showM && !pctMode ? <Text style={[st.td, st.pct, { width: 84, textAlign: 'right' }]}>{on ? pct(percent) : ''}</Text> : null}
                  {showNext ? (
                    <View style={[st.td, st.num]}>
                      <Text style={[st.price, { textAlign: 'right', color: on ? '#047857' : '#cbd5e1' }]}>{on ? money(p.buy_price + eff + (fta ? fta.next : 0)) : 'not given'}</Text>
                      {on && fta ? <Text style={[st.cellSmall, { textAlign: 'right' }]}>DPO {money(p.buy_price + eff)} + FTA {money(fta.next)}</Text> : null}
                    </View>
                  ) : null}
                </View>
              ) : (
                <View key={p.key} style={[st.mRow, st.optRow, !on && st.optOff]}>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                    {check}
                    {name}
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={st.mLbl}>{isSet ? 'Pays' : 'You pay'}</Text>
                      <Text style={[st.price, !on && st.off]}>{money(p.buy_price + (fta ? fta.buy : 0))}</Text>
                      {fta && isSet ? <Text style={st.cellSmall}>incl. FTA {money(fta.buy)}</Text> : null}
                    </View>
                  </View>
                  {/* how the price is made: full width, one line each */}
                  {(isSet && p.price_parts) || (isSet && !isTop && p.chain) ? (
                    <View style={[st.mCalc, choosing && { marginLeft: 34 }, !on && { opacity: 0.55 }]}>
                      {isSet && p.price_parts ? <PriceParts pp={p.price_parts} saPrice={p.sa_price} /> : null}
                      {isSet && !isTop && p.chain ? <PriceChain p={p} isOp={isOp} /> : null}
                    </View>
                  ) : null}
                  {on && showM ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8, alignItems: 'flex-end', paddingLeft: choosing ? 34 : 0 }}>
                      <View style={pctMode ? { flexGrow: 1 } : { flex: 1 }}><Text style={st.mLbl}>{isSet ? (pctMode ? 'Margin ₹ / %' : 'Margin') : `Margin (max ${unitText(p.cap)})`}</Text>{pctMode ? pair : cell}</View>
                      {!pctMode ? <View style={{ width: 70, alignItems: 'flex-end' }}><Text style={st.mLbl}>%</Text><Text style={st.pct}>{pct(percent)}</Text></View> : null}
                      {showNext ? <View style={{ flexGrow: 1, alignItems: 'flex-end' }}><Text style={st.mLbl}>{opMode ? 'Operator pays' : 'Next pays'}</Text><Text style={[st.price, { color: '#047857' }]}>{money(p.buy_price + eff + (fta ? fta.next : 0))}</Text>{fta ? <Text style={st.cellSmall}>incl. FTA {money(fta.next)}</Text> : null}</View> : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );


  return (
    <View style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      <View style={st.page}>
        {topBar}
        {isSet && bulk ? (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 40 }}>
            <BulkAssignView key={`${service}:${data.top.partner_id}`} service={service} svc={svc} topId={data.top.partner_id} onClose={() => setBulk(false)} onSaved={load} />
          </ScrollView>
        ) : isSet && !assigning ? (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 40 }}>
            <PartnersTable admins={admins} filter={pFilter} setFilter={setPFilter} q={pq} setQ={setPq} canEdit={canEdit} wide={wide} svc={svc}
              totalPackages={data.packages ?? allPlans.length} onAssign={openAssign} loading={loading || data.service !== service} />
          </ScrollView>
        ) : (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 96 }}>
            {isSet ? (
              <TouchableOpacity style={st.backBtn} onPress={backToList}>
                <Feather name="arrow-left" size={15} color="#0f172a" />
                <Text style={st.backText}>All partners</Text>
              </TouchableOpacity>
            ) : null}
            {loading ? <ActivityIndicator style={{ marginBottom: 10 }} color="#10b981" /> : null}
            {partnerCard}
            {table}
          </ScrollView>
        )}
      </View>

      {channelsOf ? <IptvChannelsModal pack={channelsOf} onClose={() => setChannelsOf(null)} /> : null}

      {canEdit && allPlans.length && (dirty || saving) && (assigning || !isSet) ? (
        <View style={st.saveBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
            <View style={st.dot} />
            <Text style={st.saveHint} numberOfLines={2}>
              Unsaved changes for {isSet ? nameOf(selected) : 'you'} — saving updates the {svc.label} prices of everyone below.
            </Text>
          </View>
          <TouchableOpacity style={st.discard} onPress={() => apply(data)} disabled={saving}><Text style={st.discardText}>Discard</Text></TouchableOpacity>
          <TouchableOpacity style={[st.saveBtn, saving && { opacity: 0.6 }]} disabled={saving} onPress={save}>
            {saving ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={15} color="#fff" />}
            <Text style={st.saveText}>{saving ? 'Saving…' : 'Save'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

    </View>
  );
};

const st = StyleSheet.create({
  chanLink: { fontSize: 12, fontWeight: '700', color: '#7c3aed', textDecorationLine: 'underline' },
  ppBox: { gap: 2 },
  mCalc: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(15,118,110,0.12)', gap: 2 },
  ppLine: { fontSize: 11.5, color: '#475569' },
  ppKey: { fontWeight: '700', color: '#334155' },
  ppVal: { fontWeight: '800', color: '#0f172a' },
  ppNote: { fontSize: 11, color: '#94a3b8' },
  chainLine: { fontSize: 11.5, color: '#475569', marginTop: 3 },
  cellSmall: { fontSize: 11.5, color: '#64748b' },
  cellSmallB: { fontSize: 11.5, fontWeight: '700', color: '#334155' },
  cellMain: { fontSize: 14, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  lvlTag: { fontSize: 10, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, overflow: 'hidden' },
  page: { flex: 1, paddingHorizontal: 20, paddingTop: 16 },
  listIntro: { fontSize: 13, color: '#64748b', marginBottom: 12 },
  ptBar: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: '#eef2f6', flexWrap: 'wrap' },
  ptRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  ptHead: { backgroundColor: '#f8fafc', paddingVertical: 10 },
  ptTh: { fontSize: 11, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  ptTd: { fontSize: 13, color: '#334155' },
  ptCardRow: { padding: 14, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  assignBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 36, paddingHorizontal: 14, borderRadius: 9, backgroundColor: '#0f766e' },
  assignBtnView: { backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#99f6e4' },
  assignText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 12, height: 34, borderRadius: 9, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff', marginBottom: 12 },
  backText: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 },
  seg: { flexDirection: 'row', backgroundColor: '#eef2f6', borderRadius: 11, padding: 3, gap: 2 },
  segBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 16, height: 34, borderRadius: 9 },
  segText: { fontSize: 13, fontWeight: '700', color: '#64748b' },
  ghostBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 9, borderWidth: 1, borderColor: '#99f6e4', backgroundColor: '#f0fdfa' },
  ghostText: { fontSize: 13, fontWeight: '700', color: '#0f766e' },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e6ebf1', borderRadius: 14, padding: 16, marginBottom: 14 },
  side: { width: 320, padding: 12, marginBottom: 0, alignSelf: 'stretch', maxHeight: '100%' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 10, height: 38, backgroundColor: '#fff', marginBottom: 8 },
  searchIn: { flex: 1, fontSize: 13, color: '#0f172a', outlineStyle: 'none' },
  chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 8 },
  chip: { paddingHorizontal: 10, height: 28, borderRadius: 14, justifyContent: 'center', backgroundColor: '#f1f5f9' },
  chipOn: { backgroundColor: '#0f172a' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  chipTextOn: { color: '#fff' },
  pRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 8, paddingRight: 8, borderRadius: 10, marginTop: 1, borderWidth: 1, borderColor: 'transparent' },
  pRowOn: { backgroundColor: '#f0fdfa', borderColor: '#99f6e4' },
  avatar: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 11, fontWeight: '800' },
  pName: { fontSize: 13, fontWeight: '700', color: '#334155' },
  pSub: { fontSize: 11, color: '#94a3b8', marginTop: 1 },
  countPill: { minWidth: 30, paddingHorizontal: 7, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  countOn: { backgroundColor: '#dcfce7' },
  countOff: { backgroundColor: '#f1f5f9' },
  countText: { fontSize: 11.5, fontWeight: '800' },
  listFoot: { fontSize: 10.5, color: '#94a3b8', paddingTop: 8, paddingHorizontal: 4, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  emptySmall: { fontSize: 12.5, color: '#94a3b8', padding: 14, textAlign: 'center' },
  bigAvatar: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  bigAvatarText: { fontSize: 16, fontWeight: '800' },
  hName: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  hSub: { fontSize: 12.5, color: '#64748b', marginTop: 3 },
  levelTag: { fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  stats: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 14 },
  stat: { flex: 1, minWidth: 150, backgroundColor: '#f8fafc', borderRadius: 11, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: '#eef2f6' },
  statLbl: { fontSize: 11, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.3 },
  statVal: { fontSize: 20, fontWeight: '800', color: '#0f172a', marginTop: 4 },
  statOf: { fontSize: 13, fontWeight: '600', color: '#94a3b8' },
  rupee: { fontSize: 15, color: '#64748b', fontWeight: '700' },
  unit: { fontSize: 13, color: '#64748b', fontWeight: '700' },
  catBar: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: 12 },
  toolRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', flexShrink: 1, maxWidth: '100%' },
  toolBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, height: 36, borderRadius: 9, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  toolBtnPrimary: { borderColor: '#99f6e4', backgroundColor: '#f0fdfa' },
  toolBtnText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  planCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e6ebf1', borderRadius: 14, marginBottom: 12, overflow: 'hidden' },
  planCardOpen: { borderColor: '#99f6e4', boxShadow: '0 1px 6px rgba(15,118,110,0.08)' },
  planCardOff: { backgroundColor: '#fcfcfd' },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  planHeadMain: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
  planHeadMore: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingBottom: 12, marginTop: -2 },
  planIcon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  planName: { fontSize: 15, fontWeight: '800', color: '#0f172a', flexShrink: 1 },
  planSub: { fontSize: 11.5, color: '#64748b', marginTop: 3 },
  badgeBlue: { fontSize: 10.5, fontWeight: '800', color: '#1d4ed8', backgroundColor: '#dbeafe', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  badgeGreen: { fontSize: 10.5, fontWeight: '800', color: '#047857', backgroundColor: '#d1fae5', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  badgeGrey: { fontSize: 10.5, fontWeight: '800', color: '#64748b', backgroundColor: '#f1f5f9', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  allBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 32, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  allBtnOn: { borderColor: '#6ee7b7', backgroundColor: '#ecfdf5' },
  allBtnText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  expBtn: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  expBtnOn: { borderColor: '#99f6e4', backgroundColor: '#f0fdfa' },
  planBody: { marginHorizontal: 12, marginBottom: 12, borderRadius: 10, backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#ccfbf1', overflow: 'hidden' },
  innerHead: { paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#ccfbf1', backgroundColor: '#f0fdfa' },
  optRow: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#e6f7f4', backgroundColor: 'transparent' },
  optOff: { backgroundColor: '#ffffffaa' },
  pair: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  pairBox: { flexDirection: 'row', alignItems: 'center', gap: 4, width: 104, height: 34, borderWidth: 1, borderColor: '#dbe2ea', borderRadius: 8, paddingHorizontal: 8, backgroundColor: '#fff' },
  pairIn: { flex: 1, minWidth: 0, fontSize: 13.5, color: '#0f172a', textAlign: 'right', outlineStyle: 'none', height: '100%' },
  pairUnit: { fontSize: 12.5, color: '#64748b', fontWeight: '700' },
  groupMargin: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' },
  groupMarginLbl: { fontSize: 11, color: '#64748b', fontWeight: '700' },
  oldBox: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a' },
  oldText: { flex: 1, fontSize: 12.5, color: '#92400e', lineHeight: 18 },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, flexWrap: 'wrap' },
  modeSeg: { flexDirection: 'row', backgroundColor: '#f1f5f9', borderRadius: 10, padding: 3 },
  modeSegFull: { alignSelf: 'stretch', width: '100%' },
  modeBtnHalf: { flex: 1, minWidth: 0, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 8 },
  modeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 8, maxWidth: 260 },
  modeOn: { backgroundColor: '#fff', boxShadow: '0px 1px 3px rgba(15,23,42,0.12)' },
  modeText: { fontSize: 12.5, fontWeight: '700', color: '#64748b' },
  modeHint: { fontSize: 12, color: '#64748b' },
  link: { fontSize: 12.5, fontWeight: '700', color: '#0f766e' },
  tableBar: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', flexWrap: 'wrap' },
  th: { backgroundColor: '#f8fafc', paddingVertical: 8 },
  thText: { fontSize: 10.5, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', gap: 10 },
  td: { fontSize: 13, color: '#0f172a' },
  num: { flex: 1, textAlign: 'right', alignItems: 'flex-end' },
  thCards: { paddingLeft: 50, paddingRight: 38 },
  groupCard: { marginHorizontal: 12, marginTop: 12, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, backgroundColor: '#f8fafc', overflow: 'hidden' },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#eef2f6' },
  groupIcon: { width: 24, height: 24, borderRadius: 7, backgroundColor: '#ccfbf1', alignItems: 'center', justifyContent: 'center' },
  groupName: { fontSize: 13.5, fontWeight: '800', color: '#0f172a', flexShrink: 1 },
  groupCount: { fontSize: 11, color: '#64748b', fontWeight: '700', backgroundColor: '#f1f5f9', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
  groupBody: { paddingLeft: 22, paddingRight: 10, paddingVertical: 10, gap: 8 },
  subCard: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, borderBottomWidth: 1 },
  subOn: { backgroundColor: '#fff', borderColor: '#e2e8f0', borderLeftWidth: 3, borderLeftColor: '#14b8a6', boxShadow: '0px 1px 2px rgba(15,23,42,0.05)' },
  subOff: { backgroundColor: '#fcfdfe', borderColor: '#eef2f6', borderLeftWidth: 3, borderLeftColor: '#e2e8f0' },
  subDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#14b8a6' },
  statHint: { fontSize: 11, color: '#94a3b8', marginTop: 5 },
  pkgName: { fontSize: 13.5, fontWeight: '700', color: '#0f172a' },
  pkgSub: { fontSize: 11.5, color: '#94a3b8', marginTop: 2 },
  off: { color: '#b6c0cc' },
  price: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  pct: { fontSize: 12.5, fontWeight: '700', color: '#0f766e' },
  in: { width: 88, height: 34, borderWidth: 1, borderColor: '#dbe2ea', borderRadius: 8, paddingHorizontal: 9, fontSize: 13.5, color: '#0f172a', backgroundColor: '#fff', textAlign: 'right' },
  inOn: { borderColor: '#0f766e', backgroundColor: '#f0fdfa', fontWeight: '700' },
  inBad: { borderColor: '#ef4444', backgroundColor: '#fef2f2' },
  inRo: { backgroundColor: '#f8fafc', color: '#475569' },
  mRow: { paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  mLbl: { fontSize: 10, fontWeight: '800', color: '#94a3b8', marginBottom: 4, textTransform: 'uppercase' },
  selAll: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, height: 32, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  selAllText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  info: { flexDirection: 'row', gap: 8, alignItems: 'center', marginHorizontal: 12, marginTop: 10, marginBottom: 2, padding: 9, borderRadius: 9, backgroundColor: '#f5f3ff' },
  infoText: { flex: 1, fontSize: 12, color: '#5b21b6' },
  tableFoot: { flexDirection: 'row', gap: 16, padding: 12, justifyContent: 'flex-end' },
  emptyBox: { alignItems: 'center', gap: 8, padding: 30 },
  emptyBig: { alignItems: 'center', padding: 50, gap: 8 },
  emptyIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#334155' },
  emptyText: { fontSize: 13, color: '#64748b', textAlign: 'center', maxWidth: 380 },
  saveBar: { position: 'absolute', left: 20, right: 20, bottom: 16, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#0f172a', borderRadius: 14, boxShadow: '0px 10px 30px rgba(15,23,42,0.25)' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fbbf24' },
  saveHint: { flex: 1, fontSize: 12.5, color: '#e2e8f0' },
  discard: { paddingHorizontal: 12, height: 36, justifyContent: 'center', borderRadius: 9 },
  discardText: { color: '#cbd5e1', fontWeight: '700', fontSize: 13 },
  saveBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#10b981', paddingHorizontal: 18, height: 38, borderRadius: 10 },
  saveText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  sheetWrap: { flex: 1, backgroundColor: 'rgba(15,23,42,0.4)', justifyContent: 'flex-end' },
  sheet: { height: '80%', backgroundColor: '#fff', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16 },
});
