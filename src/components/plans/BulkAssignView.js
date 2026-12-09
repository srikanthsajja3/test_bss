// Bulk assign (Packages page): ONE plan to MANY partners at once, with their prices.
//   1. pick the plan (internet plan / IPTV DPO / OTT package / combo plan): all its sub plans go together
//   2. tick partners in the tree (ticking one ticks the partners above it; unticking one unticks
//      everyone below it - a partner only gets what its parent has)
//   3. prices per sub plan: Super Distributor / Distributor / Sub Distributor = the margin % it
//      keeps (blank = its plan / every-package margin); operator = the price it pays (₹, blank =
//      its parent's normal margin)
//   4. every price shown is worked out by the server (plan_level_margins.php bulk_preview) the same
//      way a recharge is charged; Save shows every change first and saves it in one go.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { OneBssApi } from '../../services/oneBssApi';

const LEVEL = {
  'Super Distributor': { color: '#0f766e', bg: '#ccfbf1' },
  Distributor: { color: '#1d4ed8', bg: '#dbeafe' },
  'Sub Distributor': { color: '#6d28d9', bg: '#ede9fe' },
  Operator: { color: '#b45309', bg: '#fef3c7' },
};
const lv = (l) => LEVEL[l] || LEVEL.Operator;
const money = (v) => (v === null || v === undefined || v === '' ? '—' : `₹${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const pctText = (v) => (v === null || v === undefined ? '' : `${Number(v).toFixed(4).replace(/\.?0+$/, '')}%`);
const clean = (v) => String(v).replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
const nameOf = (p) => p.company_name || p.partner_name;
const r2 = (v) => Math.round(v * 100) / 100;
const LEVELS = ['Super Distributor', 'Distributor', 'Sub Distributor'];
const FILTERS = [...LEVELS, 'Operator'];
const FILTER_LABEL = { 'Super Distributor': 'Super Distributor', Distributor: 'Distributors', 'Sub Distributor': 'Sub Distributors', Operator: 'Operators' };

/** A level's margin on one sub plan: typed as ₹ or as % (the other is worked out on `buy`). */
const LevelCell = ({ buy, pct, holdPct, mixed, onPct, onReset, disabled }) => {
  const [rsText, setRsText] = useState(null);
  const has = pct !== undefined && pct !== '';
  const shownPct = has ? pct : '';
  const usePct = has ? Number(pct) : holdPct;
  const rs = usePct !== null && usePct !== undefined && Number(buy) > 0 ? String(r2((Number(usePct) * Number(buy)) / 100)) : '';
  if (disabled) return <Text style={[st.muted, { textAlign: 'center' }]}>—</Text>;
  return (
    <View style={{ gap: 3 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={[st.pairBox, has && st.inOn]}>
          <Text style={st.pairUnit}>₹</Text>
          <TextInput style={st.pairIn} value={rsText !== null ? rsText : (has ? rs : '')} placeholder={has ? '' : rs} placeholderTextColor="#94a3b8" keyboardType="decimal-pad" selectTextOnFocus
            onFocus={() => setRsText(has ? rs : '')}
            onBlur={() => setRsText(null)}
            onChangeText={(v) => {
              const t = clean(v);
              setRsText(t);
              if (t === '') { onReset(); return; }
              if (Number(buy) > 0) onPct(String(Math.round((Number(t) * 1000000) / Number(buy)) / 10000));
            }} />
        </View>
        <View style={[st.pairBox, { width: 78 }, has && st.inOn]}>
          <TextInput style={st.pairIn} value={shownPct} placeholder={mixed ? 'mixed' : holdPct !== null && holdPct !== undefined ? String(holdPct) : ''} placeholderTextColor="#94a3b8" keyboardType="decimal-pad" selectTextOnFocus
            onChangeText={(v) => { const t = clean(v); if (t === '') onReset(); else onPct(t); }} />
          <Text style={st.pairUnit}>%</Text>
        </View>
        {has ? <TouchableOpacity onPress={onReset} accessibilityLabel="Back to the saved margin"><Feather name="rotate-ccw" size={13} color="#64748b" /></TouchableOpacity> : null}
      </View>
      <Text style={st.cellNote}>on ₹{Number(buy || 0).toFixed(2)}{mixed && !has ? ' · partners differ' : ''}</Text>
    </View>
  );
};

export const BulkAssignView = ({ service, svc, topId, onClose, onSaved }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 1100;
  const side = false; // the partners, then the prices (the pricing table needs the full width)
  const [plans, setPlans] = useState([]);
  const [group, setGroup] = useState('');
  const [base, setBase] = useState(null); // the plan as saved (GET)
  const [preview, setPreview] = useState(null); // the plan as it would be (bulk_preview)
  const [loading, setLoading] = useState(true);
  const [calc, setCalc] = useState(false);
  const [problem, setProblem] = useState('');
  const [assign, setAssign] = useState({}); // { id: true }
  const [mEdit, setMEdit] = useState({}); // admins: { id: { key: '12.5' | '' } }
  const [opEdit, setOpEdit] = useState({}); // operators: { id: { key: '175' | '' } }
  const [opPctEdit, setOpPctEdit] = useState({}); // the parent's margin on ONE operator: { opId: { key: '7.5' | '' } }
  const [closed, setClosed] = useState({}); // tree nodes folded
  const [q, setQ] = useState('');
  const [levelEdit, setLevelEdit] = useState({}); // { level: { key: '10' } } - for every ticked partner of that level
  const [planQ, setPlanQ] = useState('');
  // which levels the page shows (tree, Select all and the price tables); operators by default
  const [show, setShow] = useState({ Operator: true });
  const [review, setReview] = useState(false);
  const reviewRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const seq = useRef(0);

  // the plans
  useEffect(() => {
    let live = true;
    (async () => {
      setLoading(true);
      const res = await OneBssApi.getBulkPackages(service, topId, null);
      if (!live) return;
      setLoading(false);
      if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not load the plans'); return; }
      setPlans(res.data.plans || []);
    })();
    return () => { live = false; };
  }, [service, topId]);

  // a plan picked: its partners as saved
  const loadGroup = useCallback(async (g) => {
    setGroup(g);
    setBase(null);
    setPreview(null);
    setMEdit({});
    setOpEdit({});
    setOpPctEdit({});
    setLevelEdit({});
    setProblem('');
    if (!g) {
      // back to the plan list: read it again (who has which plan may have changed)
      const r = await OneBssApi.getBulkPackages(service, topId, null);
      if (r.ok && r.data?.success !== false) setPlans(r.data.plans || []);
      return;
    }
    setLoading(true);
    const res = await OneBssApi.getBulkPackages(service, topId, g);
    setLoading(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not load the partners'); return; }
    setBase(res.data);
    const a = {};
    (res.data.partners || []).forEach((p) => { if (p.ticked) a[p.partner_id] = true; });
    setAssign(a);
  }, [service, topId]);

  const partners = base?.partners || [];
  const subs = base?.subs || [];
  const byId = useMemo(() => Object.fromEntries(partners.map((p) => [p.partner_id, p])), [partners]);
  const kids = useMemo(() => {
    const k = {};
    partners.forEach((p) => { if (p.parent_id) (k[p.parent_id] = k[p.parent_id] || []).push(p.partner_id); });
    return k;
  }, [partners]);
  const topIdNum = partners.find((p) => p.is_top)?.partner_id;

  // ------------------------------------------------------------ edits -> server preview
  const payload = useCallback(() => {
    const num = (o) => Object.fromEntries(Object.entries(o).map(([id, cells]) => [id, Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, v === '' ? null : Number(v)]))]));
    // a level's margin goes to every ticked partner of that level; one typed for a partner wins
    const merged = {};
    Object.entries(levelEdit).forEach(([level, cells]) => {
      partners.forEach((p) => {
        if (p.role !== 'admin' || p.label !== level || !assign[p.partner_id]) return;
        merged[p.partner_id] = { ...(merged[p.partner_id] || {}), ...cells };
      });
    });
    Object.entries(mEdit).forEach(([id, cells]) => { merged[id] = { ...(merged[id] || {}), ...cells }; });
    return { service, top_id: topId, group, assign: Object.keys(assign).filter((id) => assign[id]).map(Number), margins: num(merged), op_prices: num(opEdit), op_pcts: num(opPctEdit) };
  }, [service, topId, group, assign, mEdit, opEdit, opPctEdit, levelEdit, partners]);

  const changedFromSaved = useMemo(() => {
    if (!base) return false;
    const now = partners.some((p) => !!assign[p.partner_id] !== !!p.ticked);
    return now || Object.keys(mEdit).length > 0 || Object.keys(opEdit).length > 0 || Object.keys(levelEdit).length > 0 || Object.keys(opPctEdit).length > 0;
  }, [base, partners, assign, mEdit, opEdit, opPctEdit, levelEdit]);

  useEffect(() => { setReview(false); }, [payload]); // edited after Review: review again
  useEffect(() => {
    if (!group) return undefined;
    const t = setTimeout(() => { try { reviewRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); } catch (e) {} }, 60);
    return () => clearTimeout(t);
  }, [review]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!base || !group) return undefined;
    if (!changedFromSaved) { setPreview(null); setProblem(''); return undefined; }
    const my = ++seq.current;
    setCalc(true);
    const t = setTimeout(async () => {
      const res = await OneBssApi.saveLevelMargins({ action: 'bulk_preview', ...payload() });
      if (my !== seq.current) return;
      setCalc(false);
      if (!res.ok || res.data?.success === false) { setProblem(res.data?.message || 'Could not work out the prices'); return; }
      setProblem('');
      setPreview(res.data);
    }, 450);
    return () => clearTimeout(t);
  }, [base, group, payload, changedFromSaved]);

  const rows = preview?.partners || partners;
  const rowOf = useMemo(() => Object.fromEntries(rows.map((p) => [p.partner_id, p])), [rows]);

  // ------------------------------------------------------------ the tree
  const pathOf = (p) => {
    const out = [];
    for (let x = p.partner_id, g = 0; x && byId[x] && g < 12; x = byId[x].parent_id, g++) out.unshift(byId[x]);
    return out; // top first, the partner last
  };
  const pathText = (p) => pathOf(p).slice(0, -1).map(nameOf).join(' › ');
  const tick = (id, on) => {
    setAssign((a) => {
      const n = { ...a };
      if (on) {
        // the partners above it get it too (a partner only gets what its parent has)
        for (let x = id; x && byId[x]; x = byId[x].parent_id) n[x] = true;
      } else {
        const walk = (x) => { delete n[x]; (kids[x] || []).forEach(walk); };
        if (byId[id]?.is_top) return a; // the Super Distributor always has its packages
        walk(id);
      }
      return n;
    });
  };
  const search = q.trim().toLowerCase();
  const matches = (p) => !search || [p.partner_name, p.company_name, p.username].some((v) => String(v || '').toLowerCase().includes(search));
  const allLevels = FILTERS.every((f) => show[f]);
  const inFilter = (p) => !!show[p.label];
  const flat = !allLevels; // some levels only: a flat list with each partner's path
  const visibleTree = useMemo(() => {
    if (flat) return partners.filter((p) => inFilter(p) && matches(p));
    if (search) {
      // a match and the partners above it
      const keep = {};
      partners.forEach((p) => { if (matches(p)) for (let x = p.partner_id; x && byId[x]; x = byId[x].parent_id) keep[x] = true; });
      return partners.filter((p) => keep[p.partner_id]);
    }
    const hidden = {};
    return partners.filter((p) => {
      if (p.parent_id && (hidden[p.parent_id] || closed[p.parent_id])) { hidden[p.partner_id] = true; return false; }
      return true;
    });
  }, [partners, closed, search, byId, show]); // eslint-disable-line react-hooks/exhaustive-deps
  // Select all / Deselect all: the partners listed (a partner above them is ticked with them)
  const selectAll = () => setAssign((a) => {
    const n = { ...a };
    visibleTree.forEach((p) => { for (let x = p.partner_id; x && byId[x]; x = byId[x].parent_id) n[x] = true; });
    return n;
  });
  const deselectAll = () => setAssign((a) => {
    const n = { ...a };
    const walk = (x) => { if (!byId[x]?.is_top) delete n[x]; (kids[x] || []).forEach(walk); };
    visibleTree.forEach((p) => walk(p.partner_id));
    return n;
  });

  const ticked = partners.filter((p) => assign[p.partner_id]);
  const badge = (p) => {
    const t = !!assign[p.partner_id];
    if (p.has === 'all') return t ? { text: 'ASSIGNED', bg: '#dcfce7', fg: '#15803d' } : { text: 'WILL BE REMOVED', bg: '#fee2e2', fg: '#b91c1c' };
    if (p.has === 'some') return t ? { text: 'PARTIAL → ALL', bg: '#fef3c7', fg: '#b45309' } : { text: 'WILL BE REMOVED', bg: '#fee2e2', fg: '#b91c1c' };
    return t ? { text: 'WILL BE ADDED', bg: '#dbeafe', fg: '#1d4ed8' } : null;
  };

  const tree = (
    <View style={[st.card, side ? { width: 400 } : { alignSelf: 'stretch' }]}>
      <View style={st.cardHead}>
        <View style={{ flex: 1 }}>
          <Text style={st.cardTitle}>2. Partners who get it</Text>
          <Text style={st.muted}>{flat ? `Showing ${FILTERS.filter((f) => show[f]).map((f) => FILTER_LABEL[f]).join(', ') || 'nobody'} - ticking one also ticks the partners above it.` : 'Ticking a partner also ticks the partners above it; unticking one unticks everyone below it.'}</Text>
        </View>
        <Text style={st.muted}>{ticked.length} of {partners.length} ticked</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
        <TouchableOpacity style={[st.smallBtn, st.smallBtnOn]} onPress={selectAll}><Feather name="check-square" size={13} color="#0f766e" /><Text style={[st.smallBtnText, { color: '#0f766e' }]}>Select all</Text></TouchableOpacity>
        <TouchableOpacity style={st.smallBtn} onPress={deselectAll}><Feather name="square" size={13} color="#475569" /><Text style={st.smallBtnText}>Deselect all</Text></TouchableOpacity>
        {!flat ? <TouchableOpacity style={st.smallBtn} onPress={() => setClosed({})}><Feather name="chevrons-down" size={13} color="#475569" /><Text style={st.smallBtnText}>Open all</Text></TouchableOpacity> : null}
      </View>
      <View style={st.searchBox}>
        <Feather name="search" size={14} color="#94a3b8" />
        <TextInput style={st.searchIn} value={q} onChangeText={setQ} placeholder="Search partner, company or username" placeholderTextColor="#94a3b8" />
      </View>
      <ScrollView style={{ maxHeight: side ? 620 : 360 }} nestedScrollEnabled>
        {visibleTree.map((p) => {
          const on = !!assign[p.partner_id];
          const hasKids = !!(kids[p.partner_id] || []).length;
          const b = badge(p);
          const L = lv(p.label);
          return (
            <View key={p.partner_id} style={[st.node, { marginLeft: flat ? 0 : Math.min(p.depth, 6) * 18 }, on && st.nodeOn]}>
              {hasKids && !search && !flat ? (
                <TouchableOpacity style={st.fold} onPress={() => setClosed((c) => ({ ...c, [p.partner_id]: !c[p.partner_id] }))}>
                  <Feather name={closed[p.partner_id] ? 'chevron-right' : 'chevron-down'} size={14} color="#475569" />
                </TouchableOpacity>
              ) : <View style={{ width: 22 }} />}
              <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }} onPress={() => tick(p.partner_id, !on)} disabled={p.is_top}>
                <Feather name={on ? 'check-square' : 'square'} size={17} color={on ? '#0f766e' : '#94a3b8'} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.nodeName} numberOfLines={1}>{nameOf(p)}</Text>
                  <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
                    <Text style={[st.lvl, { color: L.color, backgroundColor: L.bg }]}>{p.label}</Text>
                    {p.follows_parent ? <Text style={st.follow}>same as parent</Text> : null}
                    {p.username ? <Text style={st.muted} numberOfLines={1}>{p.username}</Text> : null}
                  </View>
                  {flat && !p.is_top ? <Text style={[st.muted, { marginTop: 2 }]} numberOfLines={1}>{pathText(p)}</Text> : null}
                </View>
              </TouchableOpacity>
              {b ? <Text style={[st.badge, { backgroundColor: b.bg, color: b.fg }]}>{b.text}</Text> : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );

  // ------------------------------------------------------------ the prices
  const setM = (id, key, v) => setMEdit((m) => ({ ...m, [id]: { ...(m[id] || {}), [key]: clean(v) } }));
  const dropKey = (m, id, key) => { const n = { ...m }; if (n[id]) { n[id] = { ...n[id] }; delete n[id][key]; if (!Object.keys(n[id]).length) delete n[id]; } return n; };
  const setOp = (id, key, v) => { setOpPctEdit((m) => dropKey(m, id, key)); setOpEdit((m) => ({ ...m, [id]: { ...(m[id] || {}), [key]: clean(v) } })); };
  const setOpPct = (id, key, v) => { setOpEdit((m) => dropKey(m, id, key)); setOpPctEdit((m) => ({ ...m, [id]: { ...(m[id] || {}), [key]: clean(v) } })); };
  const resetOpPct = (id, key) => setOpPctEdit((m) => dropKey(m, id, key));
  const resetCell = (which, id, key) => {
    const set = which === 'm' ? setMEdit : setOpEdit;
    set((m) => { const n = { ...m, [id]: { ...(m[id] || {}) } }; delete n[id][key]; if (!Object.keys(n[id]).length) delete n[id]; return n; });
  };
  const COLW = 200;
  // ------------------------------------------------------------ same margin for a whole level
  const cellOf = (id, key) => rowOf[id]?.cells?.[key] || byId[id]?.cells?.[key] || {};
  const tickedAt = (level) => partners.filter((p) => p.role === 'admin' && p.label === level && assign[p.partner_id]);
  const setLevel = (level, key, v) => setLevelEdit((m) => ({ ...m, [level]: { ...(m[level] || {}), [key]: v } }));
  const resetLevel = (level, key) => setLevelEdit((m) => {
    const n = { ...m, [level]: { ...(m[level] || {}) } };
    delete n[level][key];
    if (!Object.keys(n[level]).length) delete n[level];
    return n;
  });
  // the server's numbers of the ticked partners of a level: what they buy at and the % they keep
  const levelStat = (level, key) => {
    const list = tickedAt(level).map((p) => cellOf(p.partner_id, key)).filter((c) => c.pays !== undefined);
    const pcts = list.map((c) => (c.rate !== null && c.rate !== undefined ? Number(c.rate) : Number(c.pays) > 0 ? Math.round((Number(c.keeps || 0) * 10000) / Number(c.pays)) / 100 : 0));
    const buys = list.map((c) => Number(c.pays));
    const uniq = [...new Set(pcts)];
    return {
      n: list.length,
      buy: buys.length ? Math.min(...buys) : 0,
      buyMax: buys.length ? Math.max(...buys) : 0,
      pct: uniq.length === 1 ? uniq[0] : null,
      mixed: uniq.length > 1,
    };
  };
  const opRange = (key) => {
    const v = ticked.filter((p) => p.role === 'operator').map((p) => Number(cellOf(p.partner_id, key).pays)).filter((x) => !Number.isNaN(x));
    return v.length ? [Math.min(...v), Math.max(...v), v.length] : null;
  };
  const LCOL = 230;
  const levelTable = (
    <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
      <View style={{ flex: 1, minWidth: 1100 }}>
        <View style={st.lHead}>
          <Text style={[st.lTh, { width: 130, textAlign: 'left' }]}>SUB PLAN</Text>
          <Text style={[st.lTh, { width: 110 }]}>BASE PRICE</Text>
          {LEVELS.map((l) => (
            <View key={l} style={{ flex: 1, minWidth: LCOL, alignItems: 'center' }}>
              <Text style={st.lTh}>{l.toUpperCase()}</Text>
              <Text style={st.lThSub}>{tickedAt(l).length} ticked · margin ₹ / %</Text>
            </View>
          ))}
          <View style={{ flex: 0.7, minWidth: 150, alignItems: 'center' }}>
            <Text style={st.lTh}>OPERATORS</Text>
            <Text style={st.lThSub}>pay</Text>
          </View>
        </View>
        {subs.map((s) => {
          const r = opRange(s.key);
          return (
            <View key={s.key} style={st.lRow}>
              <View style={{ width: 130 }}><Text style={st.subName}>{s.label}</Text></View>
              <Text style={[st.lBase, { width: 110 }]}>{money(s.sa_price)}</Text>
              {LEVELS.map((l) => {
                const x = levelStat(l, s.key);
                return (
                  <View key={l} style={{ flex: 1, minWidth: LCOL, alignItems: 'center' }}>
                    {x.n ? (
                      <>
                        <LevelCell buy={x.buy} pct={levelEdit[l]?.[s.key]} holdPct={x.pct} mixed={x.mixed}
                          onPct={(v) => setLevel(l, s.key, v)} onReset={() => resetLevel(l, s.key)} />
                        {x.buyMax !== x.buy ? <Text style={st.cellNote}>they buy at {money(x.buy)} – {money(x.buyMax)}; ₹ is on the lowest</Text> : null}
                      </>
                    ) : (
                      <Text style={st.muted}>no {l} ticked</Text>
                    )}
                  </View>
                );
              })}
              <View style={{ flex: 0.7, minWidth: 150, alignItems: 'center' }}>
                {r ? (
                  <>
                    <Text style={st.lOp}>{r[0] === r[1] ? money(r[0]) : `${money(r[0])} – ${money(r[1])}`}</Text>
                    <Text style={st.cellNote}>{r[2]} operator(s) ticked</Text>
                  </>
                ) : <Text style={st.muted}>no operator ticked</Text>}
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );

  // ------------------------------------------------------------ one price table per ticked partner
  // the margin % an admin keeps on a sub plan: typed for it, else typed for its level, else saved
  const pctOf = (a, key) => {
    const own = mEdit[a.partner_id]?.[key];
    if (own !== undefined && own !== '') return { pct: Number(own), typed: own, src: 'own' };
    const lvlT = levelEdit[a.label]?.[key];
    if (lvlT !== undefined && lvlT !== '') return { pct: Number(lvlT), typed: undefined, src: 'level' };
    const r = a.cells?.[key]?.rate;
    return { pct: r === null || r === undefined ? 0 : Number(r), typed: undefined, src: 'saved' };
  };
  const below = useMemo(() => {
    const n = {};
    const count = (id) => (kids[id] || []).reduce((t, k) => t + (assign[k] ? 1 + count(k) : 0), 0);
    partners.forEach((p) => { n[p.partner_id] = count(p.partner_id); });
    return n;
  }, [partners, kids, assign]);
  // the chain of one partner on one sub plan, from the SERVER's numbers (worked out the way a
  // recharge is charged; while a change is being checked, the typed % on the last numbers)
  const chainFor = (p, s) => {
    const path = pathOf(p);
    const cols = {};
    path.forEach((a) => {
      if (a.role !== 'admin') return;
      const c = cellOf(a.partner_id, s.key);
      const buy = Number(c.pays ?? s.sa_price);
      const { typed } = pctOf(a, s.key);
      let keep = Number(c.keeps ?? 0);
      if (typed !== undefined && calc) keep = r2((buy * Number(typed)) / 100); // until the server answers
      // the % saved (exact) when the server has it; else worked out from the ₹ (margins saved in ₹)
      const pct = typed !== undefined ? Number(typed) : (c.rate !== null && c.rate !== undefined ? Number(c.rate) : (buy > 0 ? Math.round((keep * 10000) / buy) / 100 : 0));
      cols[a.label] = { a, buy, pct, keep, typed, own: a.partner_id === p.partner_id, oldUnit: !!a.old_unit };
    });
    const me = cellOf(p.partner_id, s.key);
    let pays = Number(me.pays ?? s.sa_price);
    if (p.role === 'operator') {
      const typedOp = opEdit[p.partner_id]?.[s.key];
      const typedPct = opPctEdit[p.partner_id]?.[s.key];
      const parentCol = Object.values(cols).find((c) => c.a.partner_id === p.parent_id);
      if (typedOp !== undefined && typedOp !== '') pays = Number(typedOp);
      else if (typedPct !== undefined && typedPct !== '' && parentCol) pays = r2(parentCol.buy * (1 + Number(typedPct) / 100));
      if (parentCol) parentCol.opTyped = typedPct;
      if (parentCol) {
        // what its parent keeps on THIS operator (its normal margin, or one set for this operator)
        parentCol.keep = r2(pays - parentCol.buy);
        parentCol.pct = parentCol.buy > 0 ? Math.round((parentCol.keep * 10000) / parentCol.buy) / 100 : 0;
        if ((typedPct === undefined || typedPct === '') && (typedOp === undefined || typedOp === '') && me.op_rate !== null && me.op_rate !== undefined) parentCol.pct = Number(me.op_rate); // exact saved %
        parentCol.opScope = (typedOp !== undefined && typedOp !== '') || (typedPct !== undefined && typedPct !== '') ? 'key' : me.op_scope || null;
        parentCol.onOp = true; // in an operator's table, the parent column is its margin on THIS operator
      }
    }
    const sells = p.role === 'admin' ? Number(me.next ?? pays) : null;
    return { cols, pays, sells, me };
  };

  const [pq2, setPq2] = useState('');
  const [limit, setLimit] = useState(12);
  const shownTables = ticked.filter((p) => {
    if (!inFilter(p)) return false;
    const t = pq2.trim().toLowerCase();
    return !t || [p.partner_name, p.company_name, p.username].some((v) => String(v || '').toLowerCase().includes(t));
  });

  const partnerTable = (p) => {
    const L = lv(p.label);
    const path = pathOf(p);
    const b = badge(p);
    const myIdx = LEVELS.indexOf(p.label);
    return (
      <View key={p.partner_id} style={st.ptCard}>
        <View style={st.ptHead}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Text style={st.ptName}>Partner: {nameOf(p)}</Text>
              <Text style={[st.lvl, { color: L.color, backgroundColor: L.bg }]}>{p.label}</Text>
              {b ? <Text style={[st.badge, { backgroundColor: b.bg, color: b.fg }]}>{b.text}</Text> : null}
            </View>
            <Text style={st.muted} numberOfLines={1}>{path.slice(0, -1).map(nameOf).join(' › ') || 'directly under the super admin'}</Text>
          </View>
        </View>
        <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ flex: 1, minWidth: 1000 }}>
            <View style={st.lHead}>
              <Text style={[st.lTh, { width: 110, textAlign: 'left' }]}>SUB PLAN</Text>
              <Text style={[st.lTh, { width: 100 }]}>BASE PRICE</Text>
              {LEVELS.map((l) => (
                <View key={l} style={{ flex: 1, minWidth: 220, alignItems: 'center' }}>
                  <Text style={st.lTh}>{l.toUpperCase()}</Text>
                  <Text style={st.lThSub} numberOfLines={1}>{(() => { const a = path.find((x) => x.label === l && x.role === 'admin'); return a ? (a.partner_id === p.partner_id ? 'its own margin' : nameOf(a)) : '—'; })()}</Text>
                </View>
              ))}
              <View style={{ flex: 0.8, minWidth: 160, alignItems: 'center' }}>
                <Text style={st.lTh}>{p.role === 'operator' ? 'OPERATOR' : (p.label || '').toUpperCase()}</Text>
                <Text style={st.lThSub}>{p.role === 'operator' ? 'pays' : 'pays · sells at'}</Text>
              </View>
            </View>
            {subs.map((s) => {
              const c = chainFor(p, s);
              const server = rowOf[p.partner_id]?.cells?.[s.key];
              const typedOp = opEdit[p.partner_id]?.[s.key];
              return (
                <View key={s.key} style={st.lRow}>
                  <Text style={[st.subName, { width: 110 }]}>{s.label}</Text>
                  <Text style={[st.lBase, { width: 100 }]}>{money(s.sa_price)}</Text>
                  {LEVELS.map((l, li) => {
                    const col = c.cols[l];
                    return (
                      <View key={l} style={{ flex: 1, minWidth: 220, alignItems: 'center' }}>
                        {!col ? (
                          <Text style={st.muted}>{p.role === 'admin' && li > myIdx ? '' : '—'}</Text>
                        ) : col.onOp ? (
                          // the parent's margin on THIS operator only (its other partners don't change)
                          <View style={{ alignItems: 'center' }}>
                            <LevelCell buy={col.buy} pct={col.opTyped} holdPct={col.pct} mixed={false}
                              onPct={(v) => setOpPct(p.partner_id, s.key, v)} onReset={() => resetOpPct(p.partner_id, s.key)} />
                          </View>
                        ) : col.oldUnit ? (
                          <View style={{ alignItems: 'center' }}>
                            <Text style={st.cellVal}>{money(col.keep)} · {col.pct}%</Text>
                            <Text style={[st.cellNote, { color: '#b45309' }]}>saved in ₹ (old way) - save it once on Packages to edit here</Text>
                          </View>
                        ) : (
                          <LevelCell buy={col.buy} pct={col.typed} holdPct={col.pct} mixed={false}
                            onPct={(v) => setM(col.a.partner_id, s.key, v)} onReset={() => resetCell('m', col.a.partner_id, s.key)} />
                        )}
                        {col && !col.onOp && !col.own && below[col.a.partner_id] > 1 && col.typed !== undefined ? (
                          <Text style={[st.cellNote, { color: '#b45309' }]}>changes all {below[col.a.partner_id]} under {nameOf(col.a)}</Text>
                        ) : null}
                      </View>
                    );
                  })}
                  <View style={{ flex: 0.8, minWidth: 160, alignItems: 'center' }}>
                    {p.role === 'operator' ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <View style={[st.pairBox, { width: 120 }, typedOp !== undefined && st.inOn]}>
                          <Text style={st.pairUnit}>₹</Text>
                          <TextInput style={st.pairIn} value={typedOp !== undefined && typedOp !== '' ? typedOp : String(Number(c.pays).toFixed(2))} keyboardType="decimal-pad" selectTextOnFocus
                            onChangeText={(v) => setOp(p.partner_id, s.key, v)} />
                        </View>

                      </View>
                    ) : (
                      <Text style={st.lOp}>{money(c.pays)}</Text>
                    )}
                    {p.role === 'admin' ? <Text style={st.cellNote}>sells at {money(c.sells)}</Text> : null}
                    {server && Math.abs(Number(server.pays) - Number(server.pays_now)) >= 0.005 ? (
                      <Text style={[st.cellNote, { color: '#b45309', fontWeight: '700' }]}>today {money(server.pays_now)}</Text>
                    ) : null}
                    {p.role === 'operator' && typedOp !== undefined && typedOp !== '' ? (
                      <TouchableOpacity onPress={() => resetCell('op', p.partner_id, s.key)}><Text style={st.linkTxt}>Undo</Text></TouchableOpacity>
                    ) : p.role === 'operator' && server?.op_price_set && typedOp !== '' ? (
                      <TouchableOpacity onPress={() => setOp(p.partner_id, s.key, '')}><Text style={st.linkTxt}>Use the normal margin</Text></TouchableOpacity>
                    ) : p.role === 'operator' && typedOp === '' ? (
                      <TouchableOpacity onPress={() => resetCell('op', p.partner_id, s.key)}><Text style={[st.cellNote, { color: '#b45309' }]}>back to the normal margin on save · Undo</Text></TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    );
  };

  const [showLevels, setShowLevels] = useState(false);
  const pricing = (
    <View style={[st.card, { alignSelf: 'stretch' }]}>
      <View style={st.cardHead}>
        <View style={{ flex: 1 }}>
          <Text style={st.cardTitle}>3. Prices of each partner</Text>
          <Text style={st.muted}>For every ticked partner: the base price, the margin each level above it takes (₹ and %), and what it pays. Type a margin in ₹ or %; it is the margin of that partner above, so everyone under it changes too.</Text>
        </View>
        {calc ? <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><ActivityIndicator size="small" color="#0f766e" /><Text style={st.muted}>Checking with the server…</Text></View> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <View style={[st.searchBox, { flex: 1, minWidth: 220, marginBottom: 0 }]}>
          <Feather name="search" size={14} color="#94a3b8" />
          <TextInput style={st.searchIn} value={pq2} onChangeText={setPq2} placeholder="Find a partner's table" placeholderTextColor="#94a3b8" />
        </View>
        <TouchableOpacity style={st.smallBtn} onPress={() => setShowLevels((v) => !v)}>
          <Feather name={showLevels ? 'chevron-up' : 'sliders'} size={13} color="#334155" />
          <Text style={st.smallBtnText}>Same margin for a whole level</Text>
        </TouchableOpacity>
      </View>
      {showLevels ? (
        <View style={st.quick}>
          <Text style={[st.muted, { marginBottom: 8 }]}>A margin typed here goes to every ticked partner of that level (a margin typed in a partner's own table wins).</Text>
          {levelTable}
        </View>
      ) : null}
      {ticked.length === 0 ? <Text style={[st.muted, { padding: 16 }]}>Tick partners to see their prices.</Text> : null}
      {shownTables.slice(0, limit).map(partnerTable)}
      {shownTables.length > limit ? (
        <TouchableOpacity style={[st.smallBtn, { alignSelf: 'center', marginTop: 10 }]} onPress={() => setLimit((n) => n + 12)}>
          <Text style={st.smallBtnText}>Show more ({shownTables.length - limit} left)</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  // ------------------------------------------------------------ review & save
  const ch = preview?.changes;
  const nChanges = ch ? ch.added.length + ch.removed.length + ch.prices.length : 0;
  const save = async () => {
    setSaving(true);
    const res = await OneBssApi.saveLevelMargins({ action: 'bulk_save', ...payload() });
    setSaving(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not save - nothing was changed.'); return; }
    toast.success(res.data.message || 'Saved.');
    setReview(false);
    setBase(res.data);
    setPreview(null);
    setMEdit({});
    setOpEdit({});
    setOpPctEdit({});
    setLevelEdit({});
    const a = {};
    (res.data.partners || []).forEach((p) => { if (p.ticked) a[p.partner_id] = true; });
    setAssign(a);
    if (onSaved) onSaved();
  };

  const selectedPlan = plans.find((p) => p.group === group);

  return (
    <View style={{ flex: 1 }} ref={reviewRef}>
      <TouchableOpacity style={st.back} onPress={onClose}>
        <Feather name="arrow-left" size={15} color="#0f172a" />
        <Text style={st.backText}>Back to Packages</Text>
      </TouchableOpacity>

      <View style={st.card}>
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: 14, alignItems: wide ? 'center' : 'stretch' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <View style={[st.icon, { backgroundColor: `${svc.color}18` }]}><Feather name="users" size={18} color={svc.color} /></View>
            <View style={{ flex: 1 }}>
              <Text style={st.h1}>Bulk assign · {svc.label}</Text>
              <Text style={st.muted}>Give one plan to many partners at once and set their prices. Nothing is saved until you review it.</Text>
            </View>
          </View>
          {group ? (
            <View style={st.planPicked}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.muted}>Plan</Text>
                <Text style={st.planPickedName} numberOfLines={1}>{group}</Text>
              </View>
              <TouchableOpacity style={st.smallBtn} onPress={() => {
                if (changedFromSaved && typeof window !== 'undefined' && !window.confirm('Discard the changes to this plan?')) return;
                loadGroup('');
              }}>
                <Feather name="list" size={13} color="#334155" />
                <Text style={st.smallBtnText}>Change plan</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
        {group && !review ? (
          <View style={st.filterRow}>
            <Text style={st.filterLbl}>Show</Text>
            {FILTERS.map((f) => {
              const on = !!show[f];
              const n = partners.filter((p) => p.label === f).length;
              return (
                <TouchableOpacity key={f} style={[st.fChip, on && st.fChipOn]} onPress={() => setShow((x) => ({ ...x, [f]: !x[f] }))}>
                  <Feather name={on ? 'check-square' : 'square'} size={13} color={on ? '#fff' : '#64748b'} />
                  <Text style={[st.fChipText, on && { color: '#fff' }]}>{FILTER_LABEL[f]} ({n})</Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity onPress={() => setShow(Object.fromEntries(FILTERS.map((f) => [f, true])))}><Text style={st.linkTxt}>All levels</Text></TouchableOpacity>
          </View>
        ) : null}
        <View style={st.steps}>
          {[['1', 'Plan', !!group], ['2', 'Partners', ticked.length > 0], ['3', 'Prices', Object.keys(mEdit).length + Object.keys(opEdit).length + Object.keys(levelEdit).length + Object.keys(opPctEdit).length > 0 || !!review], ['4', 'Review & save', !!review]].map(([n, t, done]) => (
            <View key={n} style={st.step}>
              <View style={[st.stepDot, done && { backgroundColor: '#0f766e', borderColor: '#0f766e' }]}>{done ? <Feather name="check" size={11} color="#fff" /> : <Text style={st.stepN}>{n}</Text>}</View>
              <Text style={[st.stepT, done && { color: '#0f172a' }]}>{t}</Text>
            </View>
          ))}
        </View>
      </View>

      {loading ? <ActivityIndicator style={{ marginTop: 40 }} color="#0f766e" /> : null}
      {!loading && !group ? (
        <View style={st.card}>
          <View style={[st.cardHead, { alignItems: 'center' }]}>
            <View style={{ flex: 1 }}>
              <Text style={st.cardTitle}>1. Choose the plan</Text>
              <Text style={st.muted}>All its sub plans ({service === 'iptv' ? 'the DPO with its FTA / add-ons' : 'durations'}) are given together. Click a plan to continue.</Text>
            </View>
            <View style={[st.searchBox, { width: wide ? 300 : '100%', marginBottom: 0 }]}>
              <Feather name="search" size={14} color="#94a3b8" />
              <TextInput style={st.searchIn} value={planQ} onChangeText={setPlanQ} placeholder="Search plan" placeholderTextColor="#94a3b8" />
            </View>
          </View>
          <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
            <View style={{ flex: 1, minWidth: 820 }}>
              <View style={st.pHead}>
                <Text style={[st.pTh, { flex: 3, minWidth: 220 }]}>PLAN</Text>
                <Text style={[st.pTh, { flex: 3, minWidth: 220 }]}>SUB PLANS</Text>
                <Text style={[st.pTh, { flex: 2, minWidth: 150 }]}>BASE PRICE</Text>
                <Text style={[st.pTh, { flex: 2, minWidth: 140 }]}>PARTNERS WITH IT</Text>
                <View style={{ width: 30 }} />
              </View>
              {plans.filter((p) => !planQ.trim() || p.group.toLowerCase().includes(planQ.trim().toLowerCase())).map((p) => (
                <TouchableOpacity key={p.group} style={st.pRow} onPress={() => loadGroup(p.group)}>
                  <Text style={[st.pName, { flex: 3, minWidth: 220 }]} numberOfLines={2}>{p.group}</Text>
                  <Text style={[st.pTd, { flex: 3, minWidth: 220 }]} numberOfLines={2}>{(p.subs || []).join(' · ') || `${p.count} sub plan(s)`}</Text>
                  <Text style={[st.pTd, { flex: 2, minWidth: 150 }]}>{p.to && p.to !== p.from ? `${money(p.from)} – ${money(p.to)}` : money(p.from)}</Text>
                  <View style={{ flex: 2, minWidth: 140 }}>
                    {p.partners_total !== undefined ? (
                      <Text style={[st.badge, { alignSelf: 'flex-start', backgroundColor: p.partners_with ? '#dcfce7' : '#f1f5f9', color: p.partners_with ? '#15803d' : '#64748b' }]}>
                        {p.partners_with} of {p.partners_total}
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ width: 30, alignItems: 'flex-end' }}><Feather name="chevron-right" size={16} color="#94a3b8" /></View>
                </TouchableOpacity>
              ))}
              {!plans.length ? <Text style={[st.muted, { padding: 16 }]}>No plans for this Super Distributor yet.</Text> : null}
            </View>
          </ScrollView>
        </View>
      ) : null}

      {!loading && base ? (
        <>
          {review && ch ? null : (
            // partners and prices; hidden while reviewing (step 4 is a page of its own)
            <View style={{ flexDirection: side ? 'row' : 'column', gap: side ? 14 : 0, alignItems: side ? 'flex-start' : 'stretch' }}>
              {tree}
              {pricing}
            </View>
          )}
          {problem ? (
            <View style={st.problem}><Feather name="alert-triangle" size={14} color="#b91c1c" /><Text style={st.problemText}>{problem}</Text></View>
          ) : null}
          {review && ch ? (
            <View style={[st.card, st.reviewCard]}>
              <View style={st.cardHead}>
                <View style={{ flex: 1 }}>
                  <Text style={st.cardTitle}>4. Review & save · {group}</Text>
                  <Text style={st.muted}>{svc.label}{selectedPlan ? ` · ${selectedPlan.count} sub plan(s)` : ''}. Everything below is saved together in one go; nothing is saved until you press Save.</Text>
                </View>
              </View>
              <View style={st.sumRow}>
                <View style={[st.sumBox, { borderColor: '#bfdbfe', backgroundColor: '#eff6ff' }]}><Text style={[st.sumNum, { color: '#1d4ed8' }]}>{ch.added.length}</Text><Text style={st.sumLbl}>given the plan</Text></View>
                <View style={[st.sumBox, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}><Text style={[st.sumNum, { color: '#b91c1c' }]}>{ch.removed.length}</Text><Text style={st.sumLbl}>taken away</Text></View>
                <View style={[st.sumBox, { borderColor: '#fde68a', backgroundColor: '#fffbeb' }]}><Text style={[st.sumNum, { color: '#b45309' }]}>{ch.prices.length}</Text><Text style={st.sumLbl}>price changes</Text></View>
              </View>
              {ch.added.length ? <Section title={`Given the plan (${ch.added.length})`} color="#1d4ed8" items={ch.added} /> : null}
              {ch.removed.length ? <Section title={`Taken away (${ch.removed.length})`} color="#b91c1c" items={ch.removed} note="Their customers keep what they paid; they can't recharge this plan any more." /> : null}
              {ch.unfollow?.length ? <Section title={`Stop "same as parent" (${ch.unfollow.length})`} color="#b45309" items={ch.unfollow} note="They keep every other package they have now, as their own list." /> : null}
              {ch.prices.length ? (
                <View style={{ marginTop: 16 }}>
                  <Text style={[st.secTitle, { color: '#b45309', marginBottom: 6 }]}>Price changes ({ch.prices.length})</Text>
                  <View style={st.rvHead}>
                    <Text style={[st.rvTh, { flex: 2.4 }]}>PARTNER</Text>
                    <Text style={[st.rvTh, { flex: 1.2 }]}>SUB PLAN</Text>
                    <Text style={[st.rvTh, { flex: 1, textAlign: 'right' }]}>TODAY</Text>
                    <Text style={[st.rvTh, { flex: 1, textAlign: 'right' }]}>NEW</Text>
                    <Text style={[st.rvTh, { flex: 1, textAlign: 'right' }]}>DIFFERENCE</Text>
                  </View>
                  {ch.prices.slice(0, 200).map((x, i) => {
                    const d = Number(x.to) - Number(x.from);
                    return (
                      <View key={i} style={st.rvRow}>
                        <Text style={[st.rvTd, { flex: 2.4, fontWeight: '700' }]} numberOfLines={1}>{x.partner}</Text>
                        <Text style={[st.rvTd, { flex: 1.2 }]} numberOfLines={1}>{x.sub}</Text>
                        <Text style={[st.rvTd, { flex: 1, textAlign: 'right', color: '#64748b' }]}>{money(x.from)}</Text>
                        <Text style={[st.rvTd, { flex: 1, textAlign: 'right', fontWeight: '800' }]}>{money(x.to)}</Text>
                        <Text style={[st.rvTd, { flex: 1, textAlign: 'right', fontWeight: '800', color: d > 0 ? '#b91c1c' : '#15803d' }]}>{d > 0 ? '+' : '−'}{money(Math.abs(d))}</Text>
                      </View>
                    );
                  })}
                  {ch.prices.length > 200 ? <Text style={[st.muted, { marginTop: 6 }]}>and {ch.prices.length - 200} more</Text> : null}
                </View>
              ) : null}
              {!nChanges ? <Text style={[st.muted, { marginTop: 12 }]}>Only margins of partners that don't have the plan yet change - nothing else.</Text> : null}
              <View style={st.rvFoot}>
                <TouchableOpacity style={st.smallBtn} onPress={() => setReview(false)} disabled={saving}>
                  <Feather name="edit-2" size={13} color="#334155" />
                  <Text style={st.smallBtnText}>Back to partners & prices</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[st.saveBtn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving}>
                  {saving ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={15} color="#fff" />}
                  <Text style={st.saveText}>{saving ? 'Saving…' : `Save ${nChanges} change(s)`}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
          <View style={st.footer}>
              <Text style={st.footText}>
                {!changedFromSaved ? 'No changes yet.' : calc ? 'Working out…' : ch
                  ? `${ch.added.length} to add · ${ch.removed.length} to remove · ${ch.prices.length} price change(s)` : ''}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity style={st.smallBtn} disabled={!changedFromSaved} onPress={() => loadGroup(group)}><Text style={st.smallBtnText}>Discard</Text></TouchableOpacity>
                <TouchableOpacity style={[st.saveBtn, (!preview || calc || !!problem) && { opacity: 0.5 }]} disabled={!preview || calc || !!problem} onPress={() => setReview(true)}>
                  <Feather name="check-circle" size={15} color="#fff" />
                  <Text style={st.saveText}>Review & save</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </>
      ) : null}

    </View>
  );
};

const Section = ({ title, color, items, note }) => (
  <View style={{ marginTop: 14 }}>
    <Text style={[st.secTitle, { color }]}>{title}</Text>
    {note ? <Text style={st.muted}>{note}</Text> : null}
    <Text style={{ fontSize: 12.5, color: '#334155', marginTop: 4, lineHeight: 19 }}>{items.slice(0, 60).join(' · ')}{items.length > 60 ? ` and ${items.length - 60} more` : ''}</Text>
  </View>
);

const st = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 12, height: 34, borderRadius: 9, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff', marginBottom: 12 },
  backText: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e6ebf1', borderRadius: 14, padding: 16, marginBottom: 14 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 10 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  icon: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  h1: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  muted: { fontSize: 12, color: '#64748b' },
  steps: { flexDirection: 'row', gap: 18, marginTop: 14, flexWrap: 'wrap' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center' },
  stepN: { fontSize: 10.5, fontWeight: '800', color: '#64748b' },
  stepT: { fontSize: 12.5, fontWeight: '700', color: '#94a3b8' },
  smallBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 32, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  smallBtnOn: { borderColor: '#99f6e4', backgroundColor: '#f0fdfa' },
  smallBtnText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 10, height: 36, marginBottom: 8 },
  searchIn: { flex: 1, fontSize: 13, color: '#0f172a', outlineStyle: 'none' },
  node: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingRight: 8, borderRadius: 9, marginTop: 3, borderWidth: 1, borderColor: '#f1f5f9' },
  nodeOn: { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' },
  fold: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f5f9' },
  nodeName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  lvl: { fontSize: 10, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, overflow: 'hidden' },
  follow: { fontSize: 10.5, fontWeight: '700', color: '#64748b' },
  badge: { fontSize: 9.5, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: 'hidden', letterSpacing: 0.3 },
  pairBox: { flexDirection: 'row', alignItems: 'center', width: 96, height: 34, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, paddingHorizontal: 8, backgroundColor: '#fff', gap: 4 },
  pairUnit: { fontSize: 12, fontWeight: '800', color: '#64748b' },
  pairIn: { flex: 1, minWidth: 0, fontSize: 13, color: '#0f172a', outlineStyle: 'none' },
  lHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1e3a5f', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12 },
  lTh: { fontSize: 11.5, fontWeight: '800', color: '#fff', letterSpacing: 0.3, textAlign: 'center' },
  lThSub: { fontSize: 10, color: '#cbd5e1', marginTop: 2 },
  lRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#eef2f6' },
  lBase: { fontSize: 13.5, fontWeight: '700', color: '#334155', textAlign: 'center' },
  lOp: { fontSize: 14, fontWeight: '800', color: '#0f766e' },
  planPicked: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#99f6e4', minWidth: 280 },
  planPickedName: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  pHead: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#f8fafc', borderRadius: 8, paddingVertical: 9, paddingHorizontal: 12 },
  pTh: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.3 },
  pRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', cursor: 'pointer' },
  pName: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  pTd: { fontSize: 12.5, color: '#475569' },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 14 },
  filterLbl: { fontSize: 12, fontWeight: '800', color: '#475569', marginRight: 2 },
  fChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, height: 32, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  fChipOn: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  fChipText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  linkTxt: { fontSize: 11.5, fontWeight: '700', color: '#0f766e', textDecorationLine: 'underline', marginTop: 3 },
  ptCard: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, padding: 12, marginTop: 12, backgroundColor: '#fff' },
  ptHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  ptName: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  quick: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#eef2f6', borderRadius: 11, padding: 12 },
  quickTitle: { fontSize: 11, fontWeight: '800', color: '#475569', letterSpacing: 0.4 },
  applyBtn: { backgroundColor: '#1e3a8a', paddingHorizontal: 16, height: 32, borderRadius: 8, justifyContent: 'center' },
  applyText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  qRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 5 },
  qTh: { fontSize: 10.5, fontWeight: '800', color: '#64748b' },
  subName: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  in: { height: 34, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, paddingHorizontal: 9, fontSize: 13, color: '#0f172a', backgroundColor: '#fff', outlineStyle: 'none', minWidth: 60 },
  inOn: { borderColor: '#f59e0b', backgroundColor: '#fffbeb' },
  inRo: { backgroundColor: '#f1f5f9', color: '#94a3b8' },
  gHead: { flexDirection: 'row', backgroundColor: '#1e3a5f', borderTopLeftRadius: 10, borderTopRightRadius: 10, paddingVertical: 10, paddingHorizontal: 10 },
  gTh: { fontSize: 11.5, fontWeight: '800', color: '#fff' },
  gThMain: { fontSize: 12.5, fontWeight: '800', color: '#fff' },
  gThSub: { fontSize: 10.5, color: '#cbd5e1', marginTop: 1 },
  gRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  gCell: { paddingHorizontal: 8 },
  cellLbl: { fontSize: 11, fontWeight: '700', color: '#64748b' },
  cellVal: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  cellNote: { fontSize: 10.5, color: '#64748b', marginTop: 2 },
  problem: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca', borderRadius: 10, padding: 10, marginBottom: 10 },
  problemText: { flex: 1, fontSize: 12.5, color: '#991b1b', fontWeight: '600' },
  reviewCard: { borderColor: '#5eead4', borderWidth: 2 },
  sumRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  sumBox: { flex: 1, minWidth: 140, borderWidth: 1, borderRadius: 11, paddingVertical: 10, paddingHorizontal: 12 },
  sumNum: { fontSize: 22, fontWeight: '800' },
  sumLbl: { fontSize: 12, fontWeight: '700', color: '#475569', marginTop: 2 },
  rvHead: { flexDirection: 'row', gap: 10, backgroundColor: '#f8fafc', borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10 },
  rvTh: { fontSize: 10.5, fontWeight: '800', color: '#64748b', letterSpacing: 0.3 },
  rvRow: { flexDirection: 'row', gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  rvTd: { fontSize: 12.5, color: '#334155' },
  rvFoot: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', backgroundColor: '#fff', borderWidth: 1, borderColor: '#e6ebf1', borderRadius: 14, padding: 12, marginBottom: 24 },
  footText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  saveBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 16, height: 36, borderRadius: 9, backgroundColor: '#0f766e' },
  saveText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  secTitle: { fontSize: 13, fontWeight: '800' },
  priceLine: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
});

export default BulkAssignView;
