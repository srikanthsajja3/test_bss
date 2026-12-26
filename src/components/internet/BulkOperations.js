import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../toast/toast';
import { OneBssApi, newClientRef } from '../../services/oneBssApi';
import { ModalShell, Btn, Note, SearchSelect } from './shared';
import { confirmDialog } from '../confirm/confirmDialog';
import { comboPlanKey, comboPlanName, comboDurationLabel } from '../combo/comboGroups';
import { pickFta } from '../iptv/packRules';

/**
 * Bulk Operations on the Internet customers list.
 *   rows: the ticked accounts [{ internet_id, username, full_name, partner_id, partner_name }]
 *
 *   BulkOperationsMenu   — the grid of operations (like the old system's popup)
 *   BulkMigrateModal     — "Update Partner & Branch": moves the accounts to another operator
 *                          (customer_migrate.php, grouped per current operator, 25 per call)
 *   BulkRechargeModal    — "Renew" (mode renew): checks each account's current plan + price
 *                          (internet_bulk_recharge_preview.php, nothing charged); a NEW PACKAGE can be
 *                          picked per account or applied to all; asks to confirm, then renews one
 *                          account at a time with internet_recharge.php:
 *                            expired                    -> renewed on the new package
 *                            running, same package      -> renewed after the expiry
 *                            running, another package   -> upgraded now (upgrade_now): the current
 *                                                          package is cancelled, no refund
 *                          "Change Package" (mode change, super admin): only the package changes, the
 *                          expiry stays, nothing is charged (internet_bulk_change_package.php)
 */

const fmtDate = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
  if (!m) return '';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
  return `${m[3]} ${mon} ${m[1]}`;
};
// the date `days` after `v` (or after today), as "14 Jan 2027"
const plusDays = (v, days) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  d.setDate(d.getDate() + Number(days || 0));
  const p2 = (n) => String(n).padStart(2, '0');
  return fmtDate(`${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`);
};
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

// ---------------------------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------------------------
export const BulkOperationsMenu = ({ visible, count, canMigrate, canRenew = true, canChangePackage = false, canBillCycle = false, renewSub = 'Current or a new package', onClose, onPick }) => {
  const { width } = useWindowDimensions();
  const ops = [
    ...(canRenew ? [{ key: 'recharge', label: 'Renew', icon: 'refresh-cw', sub: renewSub }] : []),
    ...(canChangePackage ? [{ key: 'change_package', label: 'Change Package', icon: 'repeat', sub: 'Expiry stays, not charged' }] : []),
    ...(canMigrate ? [{ key: 'migrate', label: 'Update Partner & Branch', icon: 'shuffle', sub: 'Move to another operator' }] : []),
    ...(canBillCycle ? [{ key: 'bill_cycle', label: 'Bill Cycle', icon: 'calendar', sub: 'Turn on / off, set the date' }] : []),
  ];
  const cols = width < 560 ? 1 : 2;
  return (
    <ModalShell
      visible={visible}
      title={`Bulk Operations · ${count} selected`}
      icon="layers"
      onClose={onClose}
      maxWidth={560}
      footer={<Btn label="Cancel" kind="ghost" onPress={onClose} />}
    >
      <View style={s.grid}>
        {ops.map((o) => (
          <TouchableOpacity key={o.key} style={[s.opBtn, { width: cols === 1 ? '100%' : '48.5%' }]} onPress={() => onPick(o.key)}>
            <Feather name={o.icon} size={16} color="#1d4ed8" />
            <View style={{ flex: 1 }}>
              <Text style={s.opLabel}>{o.label}</Text>
              <Text style={s.opSub}>{o.sub}</Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>
    </ModalShell>
  );
};

// ---------------------------------------------------------------------------------------------
// Update Partner & Branch (bulk migrate) — super admin
// ---------------------------------------------------------------------------------------------
export const BulkMigrateModal = ({ visible, rows = [], onClose, onDone }) => {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [toId, setToId] = useState('');
  const [branches, setBranches] = useState(null);
  const [toBranch, setToBranch] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [results, setResults] = useState(null);

  const sourceIds = useMemo(() => [...new Set(rows.map((r) => String(r.partner_id)).filter(Boolean))], [rows]);

  useEffect(() => {
    if (!visible) return;
    setInfo(null); setError(''); setToId(''); setBranches(null); setToBranch(''); setProgress(null); setResults(null);
    OneBssApi.getMigrationTargets(sourceIds).then((res) => {
      if (!res.ok) { setError(res.data?.message || 'Could not load the operators'); return; }
      setInfo(res.data);
    });
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const targets = info?.targets || [];
  const okTargets = targets.filter((t) => t.same_radius);
  const target = targets.find((t) => String(t.partner_id) === String(toId));

  useEffect(() => {
    setBranches(null); setToBranch('');
    if (!target) return;
    const ids = (target.branch_ids || []).map(String);
    if (ids.length < 2) return;
    setBranches(ids.map((id) => ({ id, name: `Branch #${id}` })));
    OneBssApi.getRadiusBranches(target.partner_id).then((res) => {
      if (!res.ok || res.data?.success === false) return;
      const names = {};
      (res.data.branches || []).forEach((b) => { names[String(b.id)] = b.name; });
      setBranches(ids.map((id) => ({ id, name: names[id] || `Branch #${id}` })));
    });
  }, [toId]); // eslint-disable-line react-hooks/exhaustive-deps

  const already = rows.filter((r) => String(r.partner_id) === String(toId));
  const toMove = rows.filter((r) => String(r.partner_id) !== String(toId));
  const needBranch = branches && branches.length > 1;
  const canRun = !!target && toMove.length > 0 && (!needBranch || !!toBranch) && !running;

  const run = async () => {
    if (!canRun) return;
    setRunning(true);
    const out = already.map((r) => ({ internet_id: r.internet_id, username: r.username, ok: true, skipped: true, message: `Already under ${target.partner_name}` }));
    setResults([...out]);
    const groups = {};
    toMove.forEach((r) => { (groups[r.partner_id] = groups[r.partner_id] || []).push(r); });
    let done = 0;
    setProgress({ done, total: toMove.length });
    for (const [fromId, list] of Object.entries(groups)) {
      for (const part of chunk(list, 25)) {
        const res = await OneBssApi.migrateCustomers(fromId, toId, part.map((r) => Number(r.internet_id)), needBranch ? toBranch : '');
        if (res.ok && Array.isArray(res.data?.results)) {
          res.data.results.forEach((x) => {
            const r = part.find((p) => String(p.internet_id) === String(x.internet_id));
            out.push({ internet_id: x.internet_id, username: x.username || r?.username, ok: !!x.ok, message: [x.message, ...(x.warnings || [])].filter(Boolean).join(' · ') });
          });
        } else {
          part.forEach((r) => out.push({ internet_id: r.internet_id, username: r.username, ok: false, message: res.data?.message || 'Request failed' }));
        }
        done += part.length;
        setProgress({ done, total: toMove.length });
        setResults([...out]);
      }
    }
    setRunning(false);
    const moved = out.filter((x) => x.ok && !x.skipped).length;
    const failed = out.filter((x) => !x.ok).length;
    if (failed) toast.warning(`${moved} moved, ${failed} failed`);
    else toast.success(`${moved} customer(s) moved to ${target.partner_name}`);
    onDone && onDone();
  };

  const finished = results && !running;
  return (
    <ModalShell
      visible={visible}
      title="Update Partner & Branch"
      icon="shuffle"
      onClose={onClose}
      maxWidth={680}
      busy={running}
      footer={finished ? <Btn label="Close" kind="ghost" onPress={onClose} /> : (
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={running} />
          <Btn label={`Move ${toMove.length} customer(s)`} icon="shuffle" onPress={run} loading={running} disabled={!canRun} />
        </>
      )}
    >
      {error ? <Note tone="error" text={error} /> : null}
      {!info && !error ? <ActivityIndicator color="#1d4ed8" style={{ marginVertical: 24 }} /> : null}
      {info ? (
        <View style={{ gap: 12 }}>
          {!results ? (
            <>
              <Note
                tone="info"
                text={`${rows.length} internet account(s) selected from ${sourceIds.length} operator(s). Each is moved on RADIUS first, then here. The customer's IPTV and OTT move with it once no internet account of theirs is left with the old operator. Wallets and recharge history stay where they are.`}
              />
              {info.mixed_radius ? <Note tone="error" text="The selected customers are on different RADIUS servers. Select customers of one RADIUS server at a time." /> : null}
              <View>
                <Text style={s.label}>NEW OPERATOR (PARTNER) *</Text>
                {okTargets.length ? (
                  <SearchSelect
                    value={toId}
                    onChange={(v) => setToId(String(v))}
                    options={okTargets.map((t) => ({ value: String(t.partner_id), label: t.partner_name, sub: t.label, search: t.partner_name }))}
                    placeholder="Choose the operator"
                    searchPlaceholder="Search operators…"
                    accent="#1d4ed8"
                  />
                ) : <Note tone="warn" text="No enabled operator on the same RADIUS server can take these customers." />}
              </View>
              {needBranch ? (
                <View>
                  <Text style={s.label}>BRANCH *</Text>
                  <SearchSelect
                    value={toBranch}
                    onChange={(v) => setToBranch(String(v))}
                    options={branches.map((b) => ({ value: b.id, label: b.name, sub: `Branch id ${b.id}`, search: `${b.name} ${b.id}` }))}
                    placeholder={`Into which of ${target?.partner_name}'s branches?`}
                    accent="#1d4ed8"
                  />
                </View>
              ) : target && (target.branch_ids || []).length === 1 ? (
                <Text style={s.muted}>Branch: #{target.branch_ids[0]} (the operator's only branch)</Text>
              ) : null}
              {already.length ? <Note tone="warn" text={`${already.length} selected customer(s) are already under ${target?.partner_name} and will be left as they are.`} /> : null}
              <View style={s.table}>
                <View style={[s.tr, s.thRow]}>
                  <Text style={[s.th, { flex: 1.3 }]}>USERNAME</Text>
                  <Text style={[s.th, { flex: 1.6 }]}>NAME</Text>
                  <Text style={[s.th, { flex: 1.6 }]}>CURRENT OPERATOR</Text>
                </View>
                {rows.slice(0, 200).map((r) => (
                  <View key={r.internet_id} style={s.tr}>
                    <Text style={[s.tdB, { flex: 1.3 }]} numberOfLines={1}>{r.username}</Text>
                    <Text style={[s.td, { flex: 1.6 }]} numberOfLines={1}>{r.full_name || '—'}</Text>
                    <Text style={[s.td, { flex: 1.6 }]} numberOfLines={1}>{r.partner_name || `#${r.partner_id}`}</Text>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <ResultTable progress={progress} results={results} running={running} verb="Moving" />
          )}
        </View>
      ) : null}
    </ModalShell>
  );
};

// ---------------------------------------------------------------------------------------------
// Bill Cycle (bulk) - per internet account: RADIUS Update Customer, one account at a time
// (bill_cycle.php action customer). The dates offered are the ones every selected account's
// operator has; accounts of an operator without bill cycle can only be turned off.
// ---------------------------------------------------------------------------------------------
const ord = (d) => { const n = Number(d); const t = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'); return `${n}${t}`; };
export const BulkBillCycleModal = ({ visible, rows = [], onClose, onDone }) => {
  const [ops, setOps] = useState(null); // { partner_id: { enabled, days, mode } }
  const [error, setError] = useState('');
  const [on, setOn] = useState(true);
  const [day, setDay] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [results, setResults] = useState(null);
  const opIds = useMemo(() => [...new Set(rows.map((r) => String(r.partner_id)).filter(Boolean))], [rows]);

  useEffect(() => {
    if (!visible) return;
    setOps(null); setError(''); setOn(true); setDay(null); setProgress(null); setResults(null);
    Promise.all(opIds.map((id) => OneBssApi.getBillCycle(id).then((r) => [id, r.ok && r.data?.success ? r.data : null])))
      .then((pairs) => {
        const m = Object.fromEntries(pairs);
        if (pairs.some(([, v]) => !v)) setError('Could not load the bill cycle of every operator.');
        setOps(m);
      });
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const enabledOps = ops ? opIds.filter((id) => ops[id]?.enabled) : [];
  // dates every selected operator (with bill cycle on) has
  const common = enabledOps.length ? enabledOps.map((id) => ops[id].days || []).reduce((a, b) => a.filter((d) => b.includes(d))) : [];
  const target = on ? rows.filter((r) => ops?.[String(r.partner_id)]?.enabled) : rows;
  const skipped = rows.length - target.length;
  const canRun = !!ops && target.length > 0 && (!on || !!day) && !running;

  const run = async () => {
    if (!canRun) return;
    const ok = await confirmDialog({
      title: on ? 'Set the bill cycle?' : 'Turn the bill cycle off?',
      description: 'Changed on RADIUS for each internet account, one by one.',
      lines: [['Accounts', String(target.length)], ['Bill cycle', on ? `${ord(day)} of every month` : 'Off']],
      confirmLabel: 'Yes, update',
    });
    if (!ok) return;
    setRunning(true);
    const out = (on ? rows.filter((r) => !ops?.[String(r.partner_id)]?.enabled) : []).map((r) => ({ internet_id: r.internet_id, username: r.username, ok: true, skipped: true, message: 'Its operator has no bill cycle - left as it is' }));
    setResults([...out]);
    let done = 0;
    setProgress({ done, total: target.length });
    for (const r of target) {
      const res = await OneBssApi.setAccountBillCycle(r.internet_id, on, on ? day : null);
      out.push({ internet_id: r.internet_id, username: r.username, ok: !!(res.ok && res.data?.success), message: res.data?.message || (res.ok ? 'Done' : 'Request failed') });
      done += 1;
      setProgress({ done, total: target.length });
      setResults([...out]);
    }
    setRunning(false);
    const good = out.filter((x) => x.ok && !x.skipped).length;
    const failed = out.filter((x) => !x.ok).length;
    if (failed) toast.warning(`${good} updated, ${failed} failed`); else toast.success(`Bill cycle updated for ${good} account(s)`);
    onDone && onDone();
  };

  const finished = results && !running;
  return (
    <ModalShell visible={visible} title="Bulk Bill Cycle" icon="calendar" onClose={onClose} maxWidth={640} busy={running}
      footer={finished ? <Btn label="Close" kind="ghost" onPress={onClose} /> : (
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={running} />
          <Btn label={`Update ${target.length} account(s)`} icon="calendar" onPress={run} loading={running} disabled={!canRun} />
        </>
      )}>
      {error ? <Note tone="error" text={error} /> : null}
      {!ops ? <ActivityIndicator color="#1d4ed8" style={{ marginVertical: 24 }} /> : !results ? (
        <View style={{ gap: 12 }}>
          <Note tone="info" text={`${rows.length} internet account(s) selected. Bill cycle is per internet account; each is changed on RADIUS, then here.`} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={[s.label, { flex: 1, marginBottom: 0 }]}>BILL CYCLE</Text>
            <Text style={s.muted}>{on ? 'On' : 'Off'}</Text>
            <TouchableOpacity onPress={() => setOn(!on)} accessibilityRole="switch" accessibilityState={{ checked: on }}
              style={{ width: 42, height: 24, borderRadius: 12, padding: 2, backgroundColor: on ? '#2563eb' : '#cbd5e1', alignItems: on ? 'flex-end' : 'flex-start' }}>
              <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' }} />
            </TouchableOpacity>
          </View>
          {on ? (
            common.length ? (
              <View>
                <Text style={s.label}>DATE *</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {common.map((d) => {
                    const sel = Number(day) === Number(d);
                    return (
                      <TouchableOpacity key={d} onPress={() => setDay(d)} style={{ width: 56, paddingVertical: 7, borderRadius: 8, alignItems: 'center', borderWidth: 1, borderColor: sel ? '#2563eb' : '#cbd5e1', backgroundColor: sel ? '#2563eb' : '#fff' }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: sel ? '#fff' : '#334155' }}>{ord(d)}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {enabledOps.length > 1 ? <Text style={s.muted}>Dates every selected operator has.</Text> : null}
              </View>
            ) : <Note tone="warn" text={enabledOps.length ? 'The selected operators have no bill cycle date in common. Select accounts of one operator.' : 'None of the selected accounts\' operators has bill cycle on (Partner page › Bill Cycle).'} />
          ) : null}
          {on && skipped ? <Note tone="warn" text={`${skipped} account(s) belong to an operator without bill cycle and will be left as they are.`} /> : null}
          <View style={s.table}>
            <View style={[s.tr, s.thRow]}>
              <Text style={[s.th, { flex: 1.3 }]}>USERNAME</Text>
              <Text style={[s.th, { flex: 1.6 }]}>NAME</Text>
              <Text style={[s.th, { flex: 1.6 }]}>OPERATOR</Text>
            </View>
            {rows.slice(0, 200).map((r) => (
              <View key={r.internet_id} style={s.tr}>
                <Text style={[s.tdB, { flex: 1.3 }]} numberOfLines={1}>{r.username}</Text>
                <Text style={[s.td, { flex: 1.6 }]} numberOfLines={1}>{r.full_name || '—'}</Text>
                <Text style={[s.td, { flex: 1.6 }]} numberOfLines={1}>{r.partner_name || `#${r.partner_id}`}{ops?.[String(r.partner_id)]?.enabled ? '' : ' · no bill cycle'}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <ResultTable progress={progress} results={results} running={running} verb="Updating" />
      )}
    </ModalShell>
  );
};

// ---------------------------------------------------------------------------------------------
// Renew (bulk internet recharge)
// ---------------------------------------------------------------------------------------------
const pkKey = (p) => (p ? `${p.package_id}:${p.sub_plan_id}` : '');

export const BulkRechargeModal = ({ visible, rows = [], mode = 'renew', onClose, onDone }) => {
  const isChange = mode === 'change';
  const { width: winW } = useWindowDimensions();
  const narrow = winW < 760; // phone / small tablet: one card per customer instead of table columns
  const [phase, setPhase] = useState('check'); // check | confirm | run | done
  const [checked, setChecked] = useState(0);
  const [items, setItems] = useState([]);
  const [wallets, setWallets] = useState({});
  const [packages, setPackages] = useState({}); // partner_id -> [package]
  const [picks, setPicks] = useState({}); // internet_id -> "package_id:sub_plan_id"
  const [allPick, setAllPick] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState([]);
  const [current, setCurrent] = useState(0);
  const stopRef = useRef(false);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    setPhase('check'); setChecked(0); setItems([]); setWallets({}); setPackages({}); setPicks({}); setAllPick(''); setError(''); setResults([]); setCurrent(0);
    stopRef.current = false; setStopping(false);
    (async () => {
      const all = [];
      let w = {};
      let pk = {};
      // one by one, so the progress is visible; the server checks Aadhaar live on RADIUS
      for (let i = 0; i < rows.length; i += 1) {
        const res = await OneBssApi.previewBulkInternetRecharge([rows[i].internet_id], mode);
        if (!live) return;
        if (res.ok && Array.isArray(res.data?.items)) {
          all.push(...res.data.items.map((x) => ({ ...x, name: x.name || rows[i].full_name })));
          w = { ...w, ...(res.data.wallets || {}) };
          pk = { ...pk, ...(res.data.packages || {}) };
        } else {
          all.push({ internet_id: rows[i].internet_id, username: rows[i].username, name: rows[i].full_name, ok: false, reason: res.data?.message || 'Could not check this account' });
        }
        setChecked(i + 1);
      }
      if (!live) return;
      setItems(all);
      setWallets(w);
      setPackages(pk);
      // Renew starts on each account's current package; Change Package starts empty (pick one)
      const p0 = {};
      if (!isChange) all.forEach((x) => { if (x.ok && x.package_id && x.sub_plan_id) p0[x.internet_id] = `${x.package_id}:${x.sub_plan_id}`; });
      setPicks(p0);
      setPhase('confirm');
    })();
    return () => { live = false; };
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // the package picked for an account (from its operator's packages), and what will happen
  const pkgsOf = (x) => packages[String(x.partner_id)] || [];
  const pickedOf = (x) => pkgsOf(x).find((p) => pkKey(p) === picks[x.internet_id]) || null;
  const planOf = (x) => {
    const p = pickedOf(x);
    if (!p) return { p: null, action: 'none' };
    const same = Number(p.package_id) === Number(x.package_id) && Number(p.sub_plan_id) === Number(x.sub_plan_id);
    if (isChange) return { p, action: same ? 'same' : 'change' };
    if (x.type !== 'advance') return { p, action: 'recharge' };
    // another sub plan (duration) of the same package: renewed after the expiry, like the single Renewal
    if (Number(p.package_id) === Number(x.package_id)) return { p, action: 'renewal' };
    return { p, action: 'upgrade' };
  };
  const listed = items.filter((x) => x.ok);
  const skipped = items.filter((x) => !x.ok);
  const okItems = listed.filter((x) => ['recharge', 'renewal', 'upgrade', 'change'].includes(planOf(x).action));
  const waitingPick = listed.length - okItems.length;
  const upgrades = okItems.filter((x) => planOf(x).action === 'upgrade').length;
  const priceOf = (x) => { const pl = planOf(x); const bc = pl.action === 'recharge' ? bcOf(x, pl.p) : null; return Number(bc ? bc.price : pl.p?.price || 0); };
  const total = isChange ? 0 : okItems.reduce((a, x) => a + priceOf(x), 0);
  const perOperator = useMemo(() => {
    const m = {};
    if (isChange) return [];
    okItems.forEach((x) => {
      const k = String(x.partner_id);
      m[k] = m[k] || { partner_name: x.partner_name, total: 0, count: 0, balance: Number(wallets[k]?.balance || 0) };
      m[k].total += priceOf(x);
      m[k].count += 1;
    });
    return Object.values(m);
  }, [items, wallets, picks, packages]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Apply to all": the packages of the listed accounts' operators, matched by name (each operator has its own ids)
  const allOptions = useMemo(() => {
    const m = new Map();
    listed.forEach((x) => pkgsOf(x).forEach((p) => {
      if (!m.has(p.label)) m.set(p.label, { value: p.label, label: p.label, sub: `${p.validity} days · ₹${p.price}`, search: p.label });
    }));
    return [...m.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [items, packages]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyAll = () => {
    if (!allPick) return;
    const next = { ...picks };
    let missing = 0;
    listed.forEach((x) => {
      const p = pkgsOf(x).find((q) => q.label === allPick);
      if (p) next[x.internet_id] = pkKey(p); else missing += 1;
    });
    setPicks(next);
    if (missing) toast.warning(`${missing} customer(s) left as they were — their operator doesn't have ${allPick}.`);
    else toast.success(`${allPick} set for all ${listed.length} customer(s)`);
  };
  const short = perOperator.filter((o) => o.total > o.balance);
  const walletTotal = perOperator.reduce((a, o) => a + o.balance, 0);

  const run = async () => {
    const sum = perOperator.reduce((a, o) => a + (Number(o.total) || 0), 0);
    const ok0 = await confirmDialog(isChange ? {
      title: `Change the package of ${okItems.length} customer${okItems.length === 1 ? '' : 's'}?`,
      description: 'Only the package changes on RADIUS. The expiry date stays and nothing is charged.',
      lines: [['Customers', String(okItems.length)]],
      confirmLabel: 'Yes, change all',
    } : {
      title: `Recharge ${okItems.length} customer${okItems.length === 1 ? '' : 's'}?`,
      description: upgrades
        ? `Each recharge is debited from its operator wallet as it runs. ${upgrades} active customer(s) move to the new package now: their current package is cancelled and no refund is given.`
        : 'Each recharge is debited from its operator wallet as it runs.',
      lines: [['Customers', String(okItems.length)], ...(upgrades ? [['Upgraded now', String(upgrades)]] : []), ['Total', `₹${sum.toFixed(2)}`]],
      confirmLabel: 'Yes, recharge all',
    });
    if (!ok0) return;
    setPhase('run');
    const out = okItems.map((x) => ({ internet_id: x.internet_id, username: x.username, state: 'waiting', message: 'Waiting' }));
    setResults([...out]);
    for (let i = 0; i < okItems.length; i += 1) {
      if (stopRef.current) {
        for (let j = i; j < out.length; j += 1) out[j] = { ...out[j], state: 'stopped', message: 'Not renewed (stopped)' };
        break;
      }
      const x = okItems[i];
      setCurrent(i + 1);
      const pl = planOf(x);
      out[i] = { ...out[i], state: 'running', message: isChange ? 'Changing…' : 'Recharging…' };
      setResults([...out]);
      let res;
      try {
        res = isChange
          ? await OneBssApi.bulkChangeInternetPackage(x.internet_id, pl.p.package_id, pl.p.sub_plan_id)
          : await OneBssApi.rechargeInternetAccount(x.internet_id, pl.p.package_id, pl.p.sub_plan_id, newClientRef(), { bulk: true, upgradeNow: pl.action === 'upgrade' });
      } catch (e) {
        res = { ok: false, status: 0, data: {} };
      }
      const d = res.data || {};
      if (isChange && res.ok && d.success !== false) {
        out[i] = { ...out[i], state: 'success', message: `${d.message || 'Package changed'}${d.expiration ? ` · expiry ${fmtDate(d.expiration)}` : ''}` };
      } else if (isChange && (d.unknown || res.status === 0 || res.status >= 500)) {
        out[i] = { ...out[i], state: 'check', message: d.message || 'No clear answer from RADIUS — open the customer and check the package.' };
      } else if (isChange) {
        out[i] = { ...out[i], state: 'failed', message: d.message || `HTTP ${res.status}` };
      } else if (res.ok && d.success !== false && !d.recheck && !d.pending) {
        const verb = pl.action === 'upgrade' ? 'Upgraded now' : 'Renewed successfully';
        out[i] = { ...out[i], state: 'success', message: d.new_expiry_date ? `${verb} · new expiry ${fmtDate(d.new_expiry_date)}` : verb };
      } else if (d.recheck || d.pending) {
        out[i] = { ...out[i], state: 'check', message: d.message || 'Paid, but RADIUS did not confirm — open the customer and use Recheck.' };
      } else if (res.status === 0 || res.status >= 500) {
        out[i] = { ...out[i], state: 'check', message: 'No clear answer from the server — open the customer and check before trying again.' };
      } else {
        let reason = d.message || `HTTP ${res.status}`;
        if (res.status === 402 && d.amount_required !== undefined) reason += ` (needs ₹${d.amount_required}, wallet has ₹${d.wallet_balance ?? 0})`;
        out[i] = { ...out[i], state: 'failed', message: reason };
      }
      setResults([...out]);
    }
    setPhase('done');
    try { window.dispatchEvent(new Event('onebss:wallet-changed')); } catch (e) {}
    onDone && onDone();
  };

  const okCount = results.filter((r) => r.state === 'success').length;
  const failCount = results.filter((r) => r.state === 'failed').length;
  const checkCount = results.filter((r) => r.state === 'check').length;
  const busy = phase === 'run';

  let footer = null;
  if (phase === 'confirm') {
    footer = (
      <>
        <Btn label="Cancel" kind="ghost" onPress={onClose} />
        <Btn label={isChange ? `Change ${okItems.length} package${okItems.length === 1 ? '' : 's'}` : `Yes, recharge ${okItems.length} · ${rupees(total)}`} icon="check" onPress={run} disabled={!okItems.length} />
      </>
    );
  } else if (phase === 'run') {
    footer = (
      <TouchableOpacity onPress={() => { stopRef.current = true; setStopping(true); }} disabled={stopping} style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: stopping ? '#94a3b8' : '#0f172a' }}>{stopping ? 'Stopping after this one…' : 'Stop after this one'}</Text>
      </TouchableOpacity>
    );
  } else if (phase === 'done') {
    footer = <Btn label="Close" kind="ghost" onPress={onClose} />;
  }

  const title = phase === 'check' ? 'Checking customers'
    : phase === 'confirm' ? (isChange ? 'Bulk Change Package' : 'Bulk Internet Recharge')
      : (isChange ? 'Change Package Progress' : 'Bulk Recharge Progress');
  return (
    <ModalShell visible={visible} title={title} icon={isChange ? 'repeat' : 'refresh-cw'} onClose={onClose} maxWidth={1000} busy={busy} footer={footer}>
      {error ? <Note tone="error" text={error} /> : null}

      {phase === 'check' ? (
        <View style={{ gap: 10 }}>
          <Text style={s.body}>Checking current plans… {checked} of {rows.length}</Text>
          <Bar value={checked} total={rows.length} />
          <Text style={s.muted}>{isChange ? 'Nothing is changed yet. Each customer\'s current package is read first.' : 'Nothing is charged yet. Each customer\'s current plan and price is read first.'}</Text>
        </View>
      ) : null}

      {phase === 'confirm' ? (
        <View style={{ gap: 12 }}>
          <View style={s.ask}>
            <Text style={s.askTitle}>
              {isChange
                ? `Change the package of ${okItems.length} customer${okItems.length === 1 ? '' : 's'}?`
                : `Are you sure you want to recharge ${okItems.length} customer${okItems.length === 1 ? '' : 's'}?`}
            </Text>
            <Text style={s.askSub}>
              {isChange
                ? 'Pick the new package for each customer, or one for all. Only the package changes — the expiry date stays and nothing is charged.'
                : 'Each is renewed on the package in NEW PACKAGE (their current one unless you change it). An active customer moved to another package is upgraded now: the current package is cancelled and no refund is given.'}
            </Text>
          </View>
          <View style={s.stats}>
            <Stat label="CUSTOMERS" value={String(okItems.length)} />
            {isChange ? <Stat label="NOT PICKED YET" value={String(waitingPick)} /> : <Stat label="TOTAL" value={rupees(total)} />}
            {!isChange ? (
              <Stat
                label={perOperator.length > 1 ? 'WALLET BALANCE (ALL)' : String(Object.values(wallets)[0]?.wallet_label || 'Wallet').toUpperCase().replace('WALLET', 'WALLET BALANCE').replace(/^WALLET BALANCE$/, 'WALLET BALANCE')}
                value={rupees(perOperator.reduce((a, o) => a + o.balance, 0) || Object.values(wallets).reduce((a, w) => a + Number(w.balance || 0), 0))}
              />
            ) : null}
          </View>

          {listed.length ? (
            <View style={s.applyRow}>
              <Text style={s.label}>NEW PACKAGE FOR ALL</Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <View style={{ flex: 1, minWidth: 260 }}>
                  <SearchSelect
                    value={allPick}
                    onChange={(v) => setAllPick(String(v))}
                    options={allOptions}
                    placeholder="Choose a package for every customer"
                    searchPlaceholder="Search packages…"
                    accent="#1d4ed8"
                  />
                </View>
                <Btn label="Apply to all" icon="check-square" onPress={applyAll} disabled={!allPick} />
              </View>
            </View>
          ) : null}

          {perOperator.length > 1 ? (
            <View style={{ gap: 4 }}>
              {perOperator.map((o) => (
                <Text key={o.partner_name} style={[s.muted, o.total > o.balance && { color: '#b91c1c' }]}>
                  {o.partner_name}: {o.count} customer(s) · {rupees(o.total)} · wallet {rupees(o.balance)}
                </Text>
              ))}
            </View>
          ) : null}
          {!isChange && perOperator.some((o) => o.total > o.balance) ? (
            <Note tone="error" text={`Not enough wallet balance${perOperator.length > 1 ? ` for ${perOperator.filter((o) => o.total > o.balance).map((o) => o.partner_name).join(', ')}` : ''}. The recharges that don't fit will fail and nothing is charged for them.`} />
          ) : null}
          {upgrades ? (
            <Note tone="warn" text={`${upgrades} active customer(s) are moved to another package now. Their current package is cancelled and no refund is given; the new one runs from today.`} />
          ) : null}

          <View style={narrow ? s.cardList : s.table}>
            {!narrow ? (
              <View style={[s.tr, s.thRow]}>
                <Text style={[s.th, { flex: 1.3 }]}>USERNAME</Text>
                <Text style={[s.th, { flex: 1.5 }]}>CURRENT PLAN</Text>
                <Text style={[s.th, { flex: 1 }]}>TYPE</Text>
                <Text style={[s.th, { flex: 2.1 }]}>NEW PACKAGE</Text>
                {!isChange ? <Text style={[s.th, { flex: 0.7, textAlign: 'right' }]}>PRICE</Text> : null}
              </View>
            ) : null}
            {listed.map((x) => {
              const pl = planOf(x);
              const opts = pkgsOf(x).map((p) => ({ value: pkKey(p), label: p.label, sub: `${p.validity} days${isChange ? '' : ` · ₹${p.price}`}`, search: p.label }));
              const picker = (
                <SearchSelect
                  value={picks[x.internet_id] || ''}
                  onChange={(v) => setPicks((m) => ({ ...m, [x.internet_id]: String(v) }))}
                  options={opts}
                  placeholder={opts.length ? 'Choose the package' : 'No packages for this operator'}
                  searchPlaceholder="Search packages…"
                  accent="#1d4ed8"
                  disabled={!opts.length}
                />
              );
              if (narrow) {
                return (
                  <View key={x.internet_id} style={s.card}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.tdB}>{x.username}</Text>
                        {x.name ? <Text style={s.sub}>{x.name}</Text> : null}
                      </View>
                      <ActionPill action={pl.action} type={x.type} isChange={isChange} />
                    </View>
                    <Text style={[s.sub, { marginTop: 6 }]}>
                      Now: <Text style={{ color: '#334155' }}>{x.plan_name || '—'}</Text>
                      {x.expiration ? ` · ${x.type === 'advance' ? 'active till' : 'expired'} ${fmtDate(x.expiration)}` : ''}
                    </Text>
                    <Text style={[s.label, { marginTop: 8, marginBottom: 4 }]}>NEW PACKAGE</Text>
                    {picker}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginTop: 4 }}>
                      <View style={{ flex: 1 }}><ActionNote action={pl.action} x={x} p={pl.p} /></View>
                      {!isChange ? <Text style={s.tdB}>{pl.p ? rupees(priceOf(x)) : '—'}</Text> : null}
                    </View>
                  </View>
                );
              }
              return (
                <View key={x.internet_id} style={s.tr}>
                  <View style={{ flex: 1.3 }}>
                    <Text style={s.tdB} numberOfLines={1}>{x.username}</Text>
                    {x.name ? <Text style={s.sub} numberOfLines={1}>{x.name}</Text> : null}
                  </View>
                  <View style={{ flex: 1.5 }}>
                    <Text style={s.td}>{x.plan_name || '—'}</Text>
                    {x.expiration ? <Text style={s.sub}>{x.type === 'advance' ? 'Active till' : 'Expired'} {fmtDate(x.expiration)}</Text> : null}
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <ActionPill action={pl.action} type={x.type} isChange={isChange} />
                  </View>
                  <View style={{ flex: 2.1, gap: 3 }}>
                    {picker}
                    <ActionNote action={pl.action} x={x} p={pl.p} />
                  </View>
                  {!isChange ? <Text style={[s.td, { flex: 0.7, textAlign: 'right' }]}>{pl.p ? rupees(priceOf(x)) : '—'}</Text> : null}
                </View>
              );
            })}
            {skipped.map((x) => (
              <View key={x.internet_id} style={[narrow ? s.card : s.tr, { backgroundColor: '#f8fafc' }]}>
                <View style={narrow ? null : { flex: 1.3 }}>
                  <Text style={s.tdB} numberOfLines={1}>{x.username}</Text>
                  {x.name ? <Text style={s.sub} numberOfLines={1}>{x.name}</Text> : null}
                </View>
                <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }, narrow ? { marginTop: 6 } : { flex: 4.6 }]}>
                  <Pill text="Skipped" tone="grey" />
                  <Text style={[s.td, { flex: 1 }]}>{x.reason}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {phase === 'run' || phase === 'done' ? (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={s.body}>{phase === 'run' ? `Processing ${current} of ${results.length}` : `Processed ${okCount + failCount + checkCount} of ${results.length}`}</Text>
            <Text style={s.body}>
              <Text style={{ color: '#16a34a', fontWeight: '800' }}>{okCount}</Text> success · <Text style={{ color: '#dc2626', fontWeight: '800' }}>{failCount}</Text> failed
              {checkCount ? <> · <Text style={{ color: '#b45309', fontWeight: '800' }}>{checkCount}</Text> to check</> : null}
            </Text>
          </View>
          <Bar value={phase === 'done' ? results.length : Math.max(0, current - 1)} total={results.length} />
          <View style={s.table}>
            <View style={[s.tr, s.thRow]}>
              <Text style={[s.th, { flex: 1.2 }]}>USERNAME</Text>
              <Text style={[s.th, { flex: 1 }]}>STATUS</Text>
              <Text style={[s.th, { flex: 2.4 }]}>MESSAGE</Text>
            </View>
            {results.map((r) => (
              <View key={r.internet_id} style={s.tr}>
                <Text style={[s.tdB, { flex: 1.2 }]} numberOfLines={1}>{r.username}</Text>
                <View style={{ flex: 1 }}><StatePill state={r.state} /></View>
                <Text style={[s.td, { flex: 2.4, color: r.state === 'success' ? '#15803d' : r.state === 'failed' ? '#b91c1c' : r.state === 'check' ? '#b45309' : '#64748b' }]}>{r.message}</Text>
              </View>
            ))}
          </View>
          {phase === 'done' && results.some((r) => r.state === 'check') ? (
            <Note tone="warn" text="'Check' rows may already be paid but were not confirmed. Open those customers and use Recheck (or look at Recharge history) — do not recharge them again." />
          ) : null}
        </View>
      ) : null}
    </ModalShell>
  );
};

// ---------------------------------------------------------------------------------------------
// Shared by the IPTV and Combo bulk renewals
// ---------------------------------------------------------------------------------------------
const prorate = (monthly, days) => Math.round(Number(monthly || 0) * Number(days || 0) / 30 * 100) / 100;
const resultOf = (res, okText) => {
  const d = res.data || {};
  if (res.ok && d.success !== false && !d.recheck && !d.pending) return { state: 'success', message: okText(d) };
  if (d.recheck || d.pending || res.status === 202 || res.status === 207) return { state: 'check', message: d.message || 'Paid, but not confirmed — open the customer and use Recheck.' };
  if (res.status === 0 || res.status >= 500) return { state: 'check', message: 'No clear answer from the server — open the customer and check before trying again.' };
  let reason = d.message || `HTTP ${res.status}`;
  if (res.status === 402 && d.amount_required !== undefined) reason += ` (needs ₹${d.amount_required}, wallet has ₹${d.wallet_balance ?? 0})`;
  return { state: 'failed', message: reason };
};

/** Progress / results of a bulk run (the same view as Bulk Internet Recharge). */
const RunView = ({ phase, current, results }) => {
  const okCount = results.filter((r) => r.state === 'success').length;
  const failCount = results.filter((r) => r.state === 'failed').length;
  const checkCount = results.filter((r) => r.state === 'check').length;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <Text style={s.body}>{phase === 'run' ? `Processing ${current} of ${results.length}` : `Processed ${okCount + failCount + checkCount} of ${results.length}`}</Text>
        <Text style={s.body}>
          <Text style={{ color: '#16a34a', fontWeight: '800' }}>{okCount}</Text> success · <Text style={{ color: '#dc2626', fontWeight: '800' }}>{failCount}</Text> failed
          {checkCount ? <> · <Text style={{ color: '#b45309', fontWeight: '800' }}>{checkCount}</Text> to check</> : null}
        </Text>
      </View>
      <Bar value={phase === 'done' ? results.length : Math.max(0, current - 1)} total={results.length} />
      <View style={s.table}>
        {results.map((r) => (
          <View key={r.key} style={[s.tr, { flexWrap: 'wrap' }]}>
            <Text style={[s.tdB, { flex: 1.2, minWidth: 110 }]} numberOfLines={1}>{r.label}</Text>
            <View style={{ flex: 0.8, minWidth: 70 }}><StatePill state={r.state} /></View>
            <Text style={[s.td, { flex: 2.4, minWidth: 180, color: r.state === 'success' ? '#15803d' : r.state === 'failed' ? '#b91c1c' : r.state === 'check' ? '#b45309' : '#64748b' }]}>{r.message}</Text>
          </View>
        ))}
      </View>
      {phase === 'done' && checkCount ? (
        <Note tone="warn" text="'Check' rows may already be paid but were not confirmed. Open those customers and use Recheck — do not recharge them again." />
      ) : null}
    </View>
  );
};

/** One row of the confirm list: a table row on wide screens, a card on phones. */
const RenewRow = ({ narrow, title, subtitle, now, pill, picker, picker2, note, price }) => (narrow ? (
  <View style={s.card}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Text style={s.tdB}>{title}</Text>
        {subtitle ? <Text style={s.sub}>{subtitle}</Text> : null}
      </View>
      {pill}
    </View>
    <Text style={[s.sub, { marginTop: 6 }]}>{now}</Text>
    <Text style={[s.label, { marginTop: 8, marginBottom: 4 }]}>NEW PACKAGE</Text>
    {picker}
    {picker2 ? <><Text style={[s.label, { marginTop: 8, marginBottom: 4 }]}>DURATION</Text>{picker2}</> : null}
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginTop: 4 }}>
      <View style={{ flex: 1 }}>{note}</View>
      <Text style={s.tdB}>{price}</Text>
    </View>
  </View>
) : (
  <View style={s.tr}>
    <View style={{ flex: 1.3 }}>
      <Text style={s.tdB} numberOfLines={1}>{title}</Text>
      {subtitle ? <Text style={s.sub} numberOfLines={1}>{subtitle}</Text> : null}
    </View>
    <View style={{ flex: 1.5 }}><Text style={s.sub}>{now}</Text></View>
    <View style={{ flex: 0.9 }}>{pill}</View>
    <View style={{ flex: 2, gap: 3 }}>{picker}{picker2 ? null : note}</View>
    {picker2 ? <View style={{ flex: 1.5, gap: 3 }}>{picker2}{note}</View> : null}
    <Text style={[s.td, { flex: 0.7, textAlign: 'right' }]}>{price}</Text>
  </View>
));

const SkipRow = ({ narrow, title, subtitle, reason }) => (
  <View style={[narrow ? s.card : s.tr, { backgroundColor: '#f8fafc' }]}>
    <View style={narrow ? null : { flex: 1.3 }}>
      <Text style={s.tdB} numberOfLines={1}>{title}</Text>
      {subtitle ? <Text style={s.sub} numberOfLines={1}>{subtitle}</Text> : null}
    </View>
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }, narrow ? { marginTop: 6 } : { flex: 4.6 }]}>
      <Pill text="Skipped" tone="grey" />
      <Text style={[s.td, { flex: 1 }]}>{reason}</Text>
    </View>
  </View>
);

/** The wallet check of a bulk renewal: per operator, what it costs vs the wallet. */
const usePerOperator = (okItems, priceOf, wallets) => {
  const m = {};
  okItems.forEach((x) => {
    const k = String(x.partner_id);
    m[k] = m[k] || { partner_name: x.partner_name, total: 0, count: 0, balance: Number(wallets[k]?.balance || 0), label: wallets[k]?.wallet_label };
    m[k].total += priceOf(x);
    m[k].count += 1;
  });
  return Object.values(m);
};

const WalletLines = ({ perOperator, wallets }) => {
  const short = perOperator.filter((o) => o.total > o.balance);
  return (
    <>
      {perOperator.length > 1 ? (
        <View style={{ gap: 4 }}>
          {perOperator.map((o) => (
            <Text key={o.partner_name} style={[s.muted, o.total > o.balance && { color: '#b91c1c' }]}>
              {o.partner_name}: {o.count} customer(s) · {rupees(o.total)} · wallet {rupees(o.balance)}
            </Text>
          ))}
        </View>
      ) : null}
      {short.length ? (
        <Note tone="error" text={`Not enough wallet balance${perOperator.length > 1 ? ` for ${short.map((o) => o.partner_name).join(', ')}` : ''}. The recharges that don't fit will fail and nothing is charged for them.`} />
      ) : null}
    </>
  );
};

// ---------------------------------------------------------------------------------------------
// Bulk IPTV Recharge (IPTV Subscribers list)
//   rows: [{ iptv_id, stb_box, full_name }]
//   step 1: iptv_bulk_recharge_preview.php per STB (nothing charged)
//   step 2: iptv_recharge.php per STB { sub_plan_ids, months | (match internet), bulk }
//     active STB  -> its current packs only, renewed after the expiry
//     expired STB -> NEW PACKAGE (DPO; FTA added by the server; the current add-ons stay with the
//                    current DPO only) · DURATION: Match Internet or 1 / 3 / 6 / 12 months
//                    (3 / 6 / 12: part now, the rest scheduled, as a single recharge)
// ---------------------------------------------------------------------------------------------
// days from today (day 1) up to and including the date of `exp` (min 2 - Pioneer), as iptvAlignedPeriod()
const daysToDate = (exp) => {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const e = new Date(String(exp || '').slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(e.getTime())) return 0;
  const diff = Math.round((e - t) / 86400000) + 1;
  return diff >= 1 ? Math.max(2, diff) : 0;
};
// "YYYY-MM-DD 23:59:59" of the last day of a period of `days` starting today
const endAfter = (days) => {
  const t = new Date(); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() + days - 1);
  const z = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())} 23:59:59`;
};

export const BulkIptvRechargeModal = ({ visible, rows = [], onClose, onDone }) => {
  const { width: winW } = useWindowDimensions();
  const narrow = winW < 760;
  const [phase, setPhase] = useState('check');
  const [checked, setChecked] = useState(0);
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({}); // partner_id -> { packages, fta, wallet }
  const [pkg, setPkg] = useState({}); // iptv_id -> DPO sub_plan_id
  const [dur, setDur] = useState({}); // iptv_id -> duration key
  const [allPkg, setAllPkg] = useState('');
  const [allDur, setAllDur] = useState('');
  const [results, setResults] = useState([]);
  const [current, setCurrent] = useState(0);
  const stopRef = useRef(false);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    if (!visible) return undefined;
    let live = true;
    setPhase('check'); setChecked(0); setItems([]); setMeta({}); setPkg({}); setDur({}); setAllPkg(''); setAllDur(''); setResults([]); setCurrent(0);
    stopRef.current = false; setStopping(false);
    (async () => {
      // ONE call for all ticked STBs (iptv_bulk_options.php): what the window shows, no per-STB
      // checks - each STB is checked by the server when it runs (the reason shows in the results)
      const res = await OneBssApi.getBulkIptvOptions(rows.map((r) => r.iptv_id));
      if (!live) return;
      setChecked(rows.length);
      const ops = res.ok && res.data?.success !== false ? (res.data.operators || {}) : {};
      const byId = {};
      (res.ok ? res.data?.items || [] : []).forEach((it) => { byId[String(it.iptv_id)] = it; });
      const m = {};
      Object.entries(ops).forEach(([pid, o]) => {
        m[pid] = { packages: o.packages || [], fta: o.fta || null, wallet: o.wallet ? { ...o.wallet, partner_id: Number(pid), partner_name: o.partner_name } : null };
      });
      const all = rows.map((r) => {
        const it = byId[String(r.iptv_id)];
        if (!it) return { iptv_id: r.iptv_id, stb_box: r.stb_box, name: r.full_name, ok: false, reason: res.data?.message || 'Could not load this STB' };
        const base = { ...it, name: it.name || r.full_name, stb_box: it.stb_box || r.stb_box, current: it.package_name ? { dpo_name: it.package_name } : null };
        // no STB yet: still renewed - kept in the customer wallet and sent with Refresh / Retrack
        if (it.is_active) return { ...base, ok: false, reason: `Active till ${fmtDate(it.expiration)} — bulk renew is for expired STBs.` };
        const o = ops[String(it.partner_id)] || {};
        const inet = it.internet && it.internet.is_active ? it.internet : null;
        const mDays = inet ? daysToDate(inet.expiration) : 0;
        const durations = [
          ...(inet && mDays >= 1 ? [{ key: 'match', label: `Match Internet (${inet.username})`, days: mDays, end: endAfter(mDays) }] : []),
          ...(it.bound ? [] : [1, 3, 6, 12].map((k) => ({ key: String(k), label: `${k} month${k > 1 ? 's' : ''}`, days: k * 30, end: endAfter(k * 30) }))),
        ];
        if (!durations.length) {
          return { ...base, ok: false, reason: `Bound to the internet account ${it.internet?.username || ''}, which is not active — renew the internet first.` };
        }
        const ftaM = o.fta && !o.fta.included ? Number(o.fta.price || 0) : 0;
        const combos = (o.combos || []).map((c) => {
          const grace = Number(o.grace_days || 5);
          // fewer internet days than the grace period: the full combo, from the internet account
          const ok = !!inet && mDays >= grace;
          const ftaAdd = c.fta_on_top ? ftaM : 0;
          return {
            ...c, allowed: ok,
            reason: ok ? null : !inet ? 'Internet is not active' : `Internet ends in ${mDays} day${mDays === 1 ? '' : 's'} (under the ${grace}-day grace period) — renew the full combo`,
            days: ok ? mDays : 0, end: ok ? endAfter(mDays) : null,
            price: ok ? Math.round((c.iptv_part * mDays / c.full_days + ftaAdd * mDays / 30) * 100) / 100 : 0,
            monthly: Math.round((c.iptv_part * 30 / c.full_days + ftaAdd) * 100) / 100,
            change_internet: !!inet && (Number(inet.package_id) !== Number(c.internet_plan_id) || Number(inet.subplan_id) !== Number(c.internet_sub_plan_id)),
          };
        });
        return { ...base, ok: true, type: 'recharge', lock_package: false, durations, default_duration: durations[0].key,
          combos, internet: it.internet, fta_missing: !!o.fta?.missing, note: 'Choose a package' };
      });
      const p0 = {};
      const d0 = {};
      all.forEach((x) => { if (x.ok) d0[x.iptv_id] = x.default_duration; });
      setItems(all); setMeta(m); setPkg(p0); setDur(d0); setPhase('confirm');
    })();
    return () => { live = false; };
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = (x) => x.stb_box || `IPTV #${x.iptv_id}`;
  // the package price shown with FTA added (FTA is renewed with every DPO), per 30 days
  const withFta = (p, partnerId) => {
    const f = meta[String(partnerId)]?.fta;
    const v = Math.round((Number(p.price || 0) + Number(f && !f.included ? f.price || 0 : 0)) * 100) / 100;
    return f?.missing ? `₹${v} per 30 days` : `₹${v} per 30 days · FTA included`;
  };
  // NEW PACKAGE value: "d:<DPO sub_plan_id>" or "c:<combo_id>" (combo: IPTV only, till the internet's expiry)
  const comboOf = (x, v) => (String(v || '').startsWith('c:') ? (x.combos || []).find((c) => `c:${c.combo_id}` === v) : null);
  const planOf = (x) => {
    const v = pkg[x.iptv_id] || '';
    const c = comboOf(x, v);
    if (c) {
      if (!c.allowed) return { ready: false, combo: c };
      const d = { key: 'combo', days: c.days, end: c.end, label: `Match Internet (${x.internet?.username || 'internet'})` };
      return { ready: true, combo: c, p: { plan_name: c.label }, d, addons: [], price: Number(c.price) };
    }
    const mm = meta[String(x.partner_id)] || {};
    const p = (mm.packages || []).find((q) => `d:${q.sub_plan_id}` === v);
    const d = (x.durations || []).find((q) => q.key === dur[x.iptv_id]);
    if (!p || !d) return { ready: false, p, d };
    // active STB: its current packs (add-ons too); expired: the chosen DPO + FTA
    const addons = x.lock_package && x.current ? (x.current.addons || []) : [];
    const ids = [p.sub_plan_id, ...addons.map((a) => a.sub_plan_id)];
    const price = prorate(p.price, d.days) + (mm.fta ? prorate(mm.fta.price, d.days) : 0) + addons.reduce((a, q) => a + prorate(q.price, d.days), 0);
    return { ready: true, p, d, ids, addons, price: Math.round(price * 100) / 100 };
  };
  const rowOptions = (x) => [
    ...(meta[String(x.partner_id)]?.packages || []).map((p) => ({ value: `d:${p.sub_plan_id}`, label: p.plan_name, sub: withFta(p, x.partner_id), search: p.plan_name })),
    ...(x.lock_package ? [] : (x.combos || []).map((c) => ({
      value: `c:${c.combo_id}`, label: `Combo · ${c.label}`, search: `combo ${c.label}`, disabled: !c.allowed,
      sub: !c.allowed ? c.reason : `₹${c.monthly} per 30 days · FTA included · matched with internet`,
    }))),
  ];
  const listed = items.filter((x) => x.ok);
  const skipped = items.filter((x) => !x.ok);
  const okItems = listed.filter((x) => planOf(x).ready);
  const priceOf = (x) => planOf(x).price || 0;
  const total = okItems.reduce((a, x) => a + priceOf(x), 0);
  const wallets = {};
  Object.entries(meta).forEach(([k, v]) => { if (v.wallet) wallets[k] = v.wallet; });
  const perOperator = usePerOperator(okItems, priceOf, wallets);

  const pkgOptions = useMemo(() => {
    const mp = new Map();
    listed.filter((x) => !x.lock_package).forEach((x) => (meta[String(x.partner_id)]?.packages || []).forEach((p) => {
      if (!mp.has(`d:${p.plan_name}`)) mp.set(`d:${p.plan_name}`, { value: `d:${p.plan_name}`, label: p.plan_name, sub: withFta(p, x.partner_id), search: p.plan_name });
    }));
    const cm = new Map();
    listed.filter((x) => !x.lock_package).forEach((x) => (x.combos || []).forEach((c) => {
      if (!cm.has(`c:${c.label}`)) cm.set(`c:${c.label}`, { value: `c:${c.label}`, label: `Combo · ${c.label}`, sub: 'IPTV only, matched with each customer\'s internet', search: `combo ${c.label}` });
    }));
    return [...[...mp.values()].sort((a, b) => a.label.localeCompare(b.label)), ...[...cm.values()].sort((a, b) => a.label.localeCompare(b.label))];
  }, [items, meta]); // eslint-disable-line react-hooks/exhaustive-deps
  const durOptions = useMemo(() => {
    const keys = new Set();
    listed.forEach((x) => (x.durations || []).forEach((d) => keys.add(d.key)));
    return ['match', '1', '3', '6', '12'].filter((k) => keys.has(k)).map((k) => ({ value: k, label: k === 'match' ? 'Match Internet' : `${k} month${k === '1' ? '' : 's'}` }));
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyAll = () => {
    let missing = 0;
    if (allPkg) {
      const next = { ...pkg };
      listed.filter((x) => !x.lock_package).forEach((x) => {
        if (allPkg.startsWith('c:')) {
          const c = (x.combos || []).find((q) => `c:${q.label}` === allPkg && q.allowed);
          if (c) next[x.iptv_id] = `c:${c.combo_id}`; else missing += 1;
          return;
        }
        const p = (meta[String(x.partner_id)]?.packages || []).find((q) => `d:${q.plan_name}` === allPkg);
        if (p) next[x.iptv_id] = `d:${p.sub_plan_id}`; else missing += 1;
      });
      setPkg(next);
    }
    if (allDur && !String(allPkg).startsWith('c:')) { // a combo always matches the internet
      const next = { ...dur };
      listed.forEach((x) => {
        if (comboOf(x, pkg[x.iptv_id])) return; // a combo always matches the internet
        if ((x.durations || []).some((d) => d.key === allDur)) next[x.iptv_id] = allDur; else missing += 1;
      });
      setDur(next);
    }
    if (missing) toast.warning(`Some STBs were left as they were — the package or duration isn't available for them (a combo needs the customer's internet to be active; bound STBs only match the internet).`);
    else toast.success('Applied to all');
  };

  const run = async () => {
    const ok0 = await confirmDialog({
      title: `Recharge ${okItems.length} STB${okItems.length === 1 ? '' : 's'}?`,
      description: 'Each recharge is debited from its operator wallet as it runs. A combo pack renews only the IPTV, till the internet\'s expiry, and binds the STB and the internet as that combo.',
      lines: [['STBs', String(okItems.length)],
        ...(okItems.some((x) => planOf(x).combo?.change_internet) ? [['Internet package changes (expiry kept)', String(okItems.filter((x) => planOf(x).combo?.change_internet).length)]] : []),
        ['Total', `₹${total.toFixed(2)}`]],
      confirmLabel: 'Yes, recharge all',
    });
    if (!ok0) return;
    setPhase('run');
    const out = okItems.map((x) => ({ key: x.iptv_id, label: label(x), state: 'waiting', message: 'Waiting' }));
    setResults([...out]);
    for (let i = 0; i < okItems.length; i += 1) {
      if (stopRef.current) {
        for (let j = i; j < out.length; j += 1) out[j] = { ...out[j], state: 'stopped', message: 'Not renewed (stopped)' };
        break;
      }
      const x = okItems[i];
      const pl = planOf(x);
      setCurrent(i + 1);
      out[i] = { ...out[i], state: 'running', message: 'Recharging…' };
      setResults([...out]);
      let res;
      try {
        res = pl.combo
          ? await OneBssApi.rechargeIptvCombo(x.iptv_id, pl.combo.combo_id, newClientRef())
          : await OneBssApi.rechargeIptvAccount(x.iptv_id, pl.ids, newClientRef(), null, pl.d.key === 'match' ? null : Number(pl.d.key), { bulk: true });
      } catch (e) {
        res = { ok: false, status: 0, data: {} };
      }
      out[i] = { ...out[i], ...resultOf(res, (d) => `Renewed ${pl.d.days} days · New expiry ${fmtDate(d.iptv_paid_till || d.paid_till || d.new_expiry_date || pl.d.end)}${pl.combo ? ` · now a combo with ${x.internet?.username || 'the internet'}` : ''}${pl.combo?.change_internet ? ' · internet package changed' : ''}`) };
      setResults([...out]);
    }
    setPhase('done');
    try { window.dispatchEvent(new Event('onebss:wallet-changed')); } catch (e) {}
    onDone && onDone();
  };

  const busy = phase === 'run';
  let footer = null;
  if (phase === 'confirm') {
    footer = (
      <>
        <Btn label="Cancel" kind="ghost" onPress={onClose} />
        <Btn label={`Yes, recharge ${okItems.length} · ${rupees(total)}`} icon="check" onPress={run} disabled={!okItems.length} />
      </>
    );
  } else if (phase === 'run') {
    footer = (
      <TouchableOpacity onPress={() => { stopRef.current = true; setStopping(true); }} disabled={stopping} style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: stopping ? '#94a3b8' : '#0f172a' }}>{stopping ? 'Stopping after this one…' : 'Stop after this one'}</Text>
      </TouchableOpacity>
    );
  } else if (phase === 'done') {
    footer = <Btn label="Close" kind="ghost" onPress={onClose} />;
  }

  return (
    <ModalShell visible={visible} title={phase === 'check' ? 'Bulk IPTV Recharge' : phase === 'confirm' ? 'Bulk IPTV Recharge' : 'Bulk IPTV Recharge Progress'} icon="tv" onClose={onClose} maxWidth={1080} busy={busy} footer={footer}>
      {phase === 'check' ? (
        <View style={{ gap: 10 }}>
          <Text style={s.body}>Loading {rows.length} STB{rows.length === 1 ? '' : 's'}…</Text>
          <Bar value={checked} total={rows.length} />
          <Text style={s.muted}>Nothing is charged yet.</Text>
        </View>
      ) : null}
      {phase === 'confirm' ? (
        <View style={{ gap: 12 }}>
          <View style={s.ask}>
            <Text style={s.askTitle}>Are you sure you want to recharge {okItems.length} STB{okItems.length === 1 ? '' : 's'}?</Text>
            <Text style={s.askSub}>Choose the package for each expired STB: an IPTV package (FTA added), or a combo pack — only the IPTV is renewed, till the customer's internet expiry, and the STB and internet become that combo. Each STB is checked when it runs; any that can't be renewed show the reason in the results.</Text>
          </View>
          <View style={s.stats}>
            <Stat label="STBS" value={String(okItems.length)} />
            <Stat label="TOTAL" value={rupees(total)} />
            <Stat label="WALLET BALANCE" value={rupees(Object.values(wallets).reduce((a, w) => a + Number(w.balance || 0), 0))} />
          </View>
          {listed.length ? (
            <View style={s.applyRow}>
              <Text style={s.label}>SET FOR ALL</Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <View style={{ flex: 2, minWidth: 220 }}>
                  <SearchSelect value={allPkg} onChange={(v) => setAllPkg(String(v))} options={pkgOptions} placeholder={pkgOptions.length ? 'Package (expired STBs)' : 'No expired STBs'} searchPlaceholder="Search packages…" accent="#7c3aed" disabled={!pkgOptions.length} />
                </View>
                <View style={{ flex: 1, minWidth: 160 }}>
                  {String(allPkg).startsWith('c:') ? (
                    <SearchSelect value="match" onChange={() => {}} options={[{ value: 'match', label: 'Match Internet', sub: 'combo packs end with the internet' }]} accent="#ea580c" disabled />
                  ) : (
                    <SearchSelect value={allDur} onChange={(v) => setAllDur(String(v))} options={durOptions} placeholder="Duration" accent="#7c3aed" />
                  )}
                </View>
                <Btn label="Apply to all" icon="check-square" onPress={applyAll} disabled={!allPkg && !allDur} />
              </View>
            </View>
          ) : null}
          <WalletLines perOperator={perOperator} wallets={wallets} />
          {listed.some((x) => x.fta_missing) ? (
            <Note tone="warn" text={`The FTA base pack is not assigned to ${[...new Set(listed.filter((x) => x.fta_missing).map((x) => x.partner_name))].join(', ')}. FTA goes with every package, so these recharges are refused until the super admin assigns FTA (with a price) to the operator on the IPTV Plans page.`} />
          ) : null}
          <View style={narrow ? s.cardList : s.table}>
            {!narrow ? (
              <View style={[s.tr, s.thRow]}>
                <Text style={[s.th, { flex: 1.3 }]}>STB</Text>
                <Text style={[s.th, { flex: 1.5 }]}>CURRENT PACKAGE</Text>
                <Text style={[s.th, { flex: 0.9 }]}>TYPE</Text>
                <Text style={[s.th, { flex: 2 }]}>NEW PACKAGE</Text>
                <Text style={[s.th, { flex: 1.5 }]}>DURATION</Text>
                <Text style={[s.th, { flex: 0.7, textAlign: 'right' }]}>PRICE</Text>
              </View>
            ) : null}
            {listed.map((x) => {
              const pl = planOf(x);
              const active = x.type === 'advance';
              const note = pl.combo && !pl.ready ? <Text style={[s.sub, { color: '#b91c1c' }]}>{pl.combo.reason}</Text>
                : !pl.p ? <Text style={[s.sub, { color: '#b45309' }]}>{x.note || 'Choose a package'}</Text>
                  : !pl.d ? <Text style={[s.sub, { color: '#b45309' }]}>Pick a duration</Text>
                    : (
                      <Text style={[s.sub, { color: pl.combo ? '#ea580c' : active ? '#15803d' : '#1d4ed8' }]}>
                        {active ? `Adds ${pl.d.days} days · New expiry ${fmtDate(pl.d.end)}` : `New expiry ${fmtDate(pl.d.end)}`}
                        {pl.combo ? ` · combo with ${x.internet?.username || 'the internet'}` : ''}
                        {!String(x.stb_box || '').trim() ? ' · no STB yet: kept until Refresh / Retrack' : ''}
                        {pl.addons.length ? ` · with ${pl.addons.map((a) => a.plan_name).join(', ')}` : ''}
                      </Text>
                    );
              return (
                <RenewRow
                  key={x.iptv_id}
                  narrow={narrow}
                  title={label(x)}
                  subtitle={x.name}
                  now={`${x.current?.dpo_name || '—'}${x.expiration ? ` · ${active ? 'active till' : 'expired'} ${fmtDate(x.expiration)}` : ''}`}
                  pill={<Pill text="Recharge" tone="blue" />}
                  picker={(
                    <SearchSelect
                      value={pkg[x.iptv_id] || ''}
                      onChange={(v) => setPkg((m) => ({ ...m, [x.iptv_id]: String(v) }))}
                      options={rowOptions(x)}
                      placeholder="Choose the package"
                      searchPlaceholder="Search packages…"
                      accent="#7c3aed"
                      disabled={x.lock_package}
                    />
                  )}
                  picker2={(
                    pl.combo ? (
                      <SearchSelect
                        value="combo"
                        onChange={() => {}}
                        options={[{ value: 'combo', label: `Match Internet (${x.internet?.username || '—'})`, sub: pl.ready ? `${pl.d.days} days` : 'Internet' }]}
                        accent="#ea580c"
                        disabled
                      />
                    ) : (
                      <SearchSelect
                        value={dur[x.iptv_id] || ''}
                        onChange={(v) => setDur((m) => ({ ...m, [x.iptv_id]: String(v) }))}
                        options={(x.durations || []).map((d) => ({ value: d.key, label: d.label, sub: `${d.days} days` }))}
                        placeholder="Duration"
                        accent="#7c3aed"
                        disabled={(x.durations || []).length < 2}
                      />
                    )
                  )}
                  note={note}
                  price={pl.ready ? rupees(pl.price) : '—'}
                />
              );
            })}
            {skipped.map((x) => <SkipRow key={x.iptv_id} narrow={narrow} title={label(x)} subtitle={x.name} reason={x.reason} />)}
          </View>
        </View>
      ) : null}
      {phase === 'run' || phase === 'done' ? <RunView phase={phase} current={current} results={results} /> : null}
    </ModalShell>
  );
};

// ---------------------------------------------------------------------------------------------
// Bulk Combo Recharge (Combo Subscribers list)
//   rows: [{ internet_id, iptv_id, ott_id, combo_id, combo_type, username, name, partner_id }]
//   step 1: combo_recharge_options.php (Internet + IPTV [+ OTT]) / combo_ott_recharge.php GET
//           (Internet + OTT) per customer: its combo's Plan, every duration (sub plan) of it
//   step 2: combo_recharge.php / combo_ott_recharge.php per customer (same combo package only)
// ---------------------------------------------------------------------------------------------
export const BulkComboRechargeModal = ({ visible, rows = [], onClose, onDone }) => {
  const { width: winW } = useWindowDimensions();
  const narrow = winW < 760;
  const [phase, setPhase] = useState('check');
  const [checked, setChecked] = useState(0);
  const [items, setItems] = useState([]);
  const [pick, setPick] = useState({}); // internet_id -> combo_id
  const [allPick, setAllPick] = useState('');
  const [results, setResults] = useState([]);
  const [current, setCurrent] = useState(0);
  const stopRef = useRef(false);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    if (!visible) return undefined;
    let live = true;
    setPhase('check'); setChecked(0); setItems([]); setPick({}); setAllPick(''); setResults([]); setCurrent(0);
    stopRef.current = false; setStopping(false);
    (async () => {
      const all = [];
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i];
        const base = { ...r, key: r.internet_id, ok: false, reason: '' };
        const isOtt = r.combo_type === 'ott';
        let res = null;
        if (isOtt ? !r.ott_id : !r.iptv_id) {
          all.push({ ...base, reason: isOtt ? 'No OTT account on this combo.' : 'No STB on this combo.' });
        } else {
          res = isOtt ? await OneBssApi.getComboOttOptions(r.internet_id, r.ott_id) : await OneBssApi.getComboRechargeOptions(r.internet_id, r.iptv_id, r.ott_id || null);
          if (!live) return;
          const d = res.ok && res.data?.success !== false ? res.data?.data : null;
          if (!d) {
            all.push({ ...base, reason: res.data?.message || 'Could not check this customer' });
          } else {
            const combos = d.combos || [];
            const cur = combos.find((c) => String(c.combo_id) === String(r.combo_id));
            if (!cur) {
              all.push({ ...base, reason: 'Its combo is not sold to this operator any more — recharge it from the customer page.' });
            } else {
              const key = comboPlanKey(cur);
              const family = combos.filter((c) => comboPlanKey(c) === key);
              const allowed = family.filter((c) => c.allowed !== false);
              if (!allowed.length) {
                all.push({ ...base, reason: cur.blocked_reason || d.pair_blocked || 'This combo can\'t be renewed now.' });
              } else {
                // locked add-ons (STB active): renewed with the combo, as in the Combo Recharge window
                const addonPacks = [...(d.addons?.['A-la-carte'] || []), ...(d.addons?.Broadcaster || [])];
                const locked = (d.locked_addon_ids || []).map(Number);
                all.push({
                  ...base, ok: true, opts: d, family, planName: comboPlanName(cur),
                  lockedAddons: addonPacks.filter((p) => locked.includes(Number(p.sub_plan_id))),
                  fta: pickFta(d.fta), active: !!d.internet?.is_active, internet_expiry: d.internet?.expiration,
                  defaultCombo: (allowed.find((c) => String(c.combo_id) === String(r.combo_id)) || allowed[0]).combo_id,
                });
              }
            }
          }
        }
        setChecked(i + 1);
      }
      if (!live) return;
      const p0 = {};
      all.forEach((x) => { if (x.ok) p0[x.internet_id] = String(x.defaultCombo); });
      setItems(all); setPick(p0); setPhase('confirm');
    })();
    return () => { live = false; };
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const planOf = (x) => {
    const c = (x.family || []).find((q) => String(q.combo_id) === String(pick[x.internet_id]));
    if (!c || c.allowed === false) return { ready: false, c };
    const months = Math.max(1, Number(c.months || 1));
    const tv = c.iptv_period || null;
    const factor = tv?.aligned ? Number(tv.month_factor || 0) : months;
    const xM = (v) => Math.round(Number(v || 0) * factor * 100) / 100;
    const ftaOnTop = x.fta && c.fta_included === false && !x.fta.included;
    const price = Number(c.price_now ?? c.price) + (ftaOnTop ? xM(x.fta.price) : 0) + x.lockedAddons.reduce((a, p) => a + xM(p.price), 0);
    return { ready: true, c, price: Math.round(price * 100) / 100, ends: tv?.ends || null };
  };
  const listed = items.filter((x) => x.ok);
  const skipped = items.filter((x) => !x.ok);
  const okItems = listed.filter((x) => planOf(x).ready);
  const priceOf = (x) => planOf(x).price || 0;
  const total = okItems.reduce((a, x) => a + priceOf(x), 0);
  const wallets = {};
  listed.forEach((x) => { wallets[String(x.partner_id)] = { balance: Number(x.opts?.wallet_balance || 0), wallet_label: 'Wallet' }; });
  const perOperator = usePerOperator(okItems, priceOf, wallets);

  const durOptions = useMemo(() => {
    const mp = new Map();
    listed.forEach((x) => x.family.forEach((c) => { const l = comboDurationLabel(c); if (!mp.has(l)) mp.set(l, { value: l, label: l }); }));
    return [...mp.values()];
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyAll = () => {
    if (!allPick) return;
    const next = { ...pick };
    let missing = 0;
    listed.forEach((x) => {
      const c = x.family.find((q) => comboDurationLabel(q) === allPick && q.allowed !== false);
      if (c) next[x.internet_id] = String(c.combo_id); else missing += 1;
    });
    setPick(next);
    if (missing) toast.warning(`${missing} customer(s) left as they were — their combo has no ${allPick} it can be renewed with.`);
    else toast.success(`${allPick} set for all ${listed.length} customer(s)`);
  };

  const run = async () => {
    const ok0 = await confirmDialog({
      title: `Recharge ${okItems.length} combo customer${okItems.length === 1 ? '' : 's'}?`,
      description: 'Each combo is debited from its operator wallet as it runs, on the same combo package.',
      lines: [['Customers', String(okItems.length)], ['Total', `₹${total.toFixed(2)}`]],
      confirmLabel: 'Yes, recharge all',
    });
    if (!ok0) return;
    setPhase('run');
    const out = okItems.map((x) => ({ key: x.internet_id, label: x.username, state: 'waiting', message: 'Waiting' }));
    setResults([...out]);
    for (let i = 0; i < okItems.length; i += 1) {
      if (stopRef.current) {
        for (let j = i; j < out.length; j += 1) out[j] = { ...out[j], state: 'stopped', message: 'Not renewed (stopped)' };
        break;
      }
      const x = okItems[i];
      const pl = planOf(x);
      setCurrent(i + 1);
      out[i] = { ...out[i], state: 'running', message: 'Recharging…' };
      setResults([...out]);
      let res;
      try {
        res = x.combo_type === 'ott'
          ? await OneBssApi.rechargeComboOtt({ internetId: x.internet_id, ottId: x.ott_id, comboId: pl.c.combo_id, clientRef: newClientRef() })
          : await OneBssApi.rechargeCombo({ internetId: x.internet_id, iptvId: x.iptv_id, ottId: x.ott_id || null, comboId: pl.c.combo_id, addonSubPlanIds: x.lockedAddons.map((p) => p.sub_plan_id), clientRef: newClientRef() });
      } catch (e) {
        res = { ok: false, status: 0, data: {} };
      }
      out[i] = { ...out[i], ...resultOf(res, (d) => (d.new_expiry_date ? `Renewed · new expiry ${fmtDate(d.new_expiry_date)}` : 'Renewed successfully')) };
      setResults([...out]);
    }
    setPhase('done');
    try { window.dispatchEvent(new Event('onebss:wallet-changed')); } catch (e) {}
    onDone && onDone();
  };

  const busy = phase === 'run';
  let footer = null;
  if (phase === 'confirm') {
    footer = (
      <>
        <Btn label="Cancel" kind="ghost" onPress={onClose} />
        <Btn label={`Yes, recharge ${okItems.length} · ${rupees(total)}`} icon="check" onPress={run} disabled={!okItems.length} />
      </>
    );
  } else if (phase === 'run') {
    footer = (
      <TouchableOpacity onPress={() => { stopRef.current = true; setStopping(true); }} disabled={stopping} style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: stopping ? '#94a3b8' : '#0f172a' }}>{stopping ? 'Stopping after this one…' : 'Stop after this one'}</Text>
      </TouchableOpacity>
    );
  } else if (phase === 'done') {
    footer = <Btn label="Close" kind="ghost" onPress={onClose} />;
  }

  return (
    <ModalShell visible={visible} title={phase === 'check' ? 'Checking combo customers' : phase === 'confirm' ? 'Bulk Combo Recharge' : 'Bulk Combo Recharge Progress'} icon="layers" onClose={onClose} maxWidth={1000} busy={busy} footer={footer}>
      {phase === 'check' ? (
        <View style={{ gap: 10 }}>
          <Text style={s.body}>Checking combos… {checked} of {rows.length}</Text>
          <Bar value={checked} total={rows.length} />
          <Text style={s.muted}>Nothing is charged yet. Each customer's combo, its durations and price are read first.</Text>
        </View>
      ) : null}
      {phase === 'confirm' ? (
        <View style={{ gap: 12 }}>
          <View style={s.ask}>
            <Text style={s.askTitle}>Are you sure you want to recharge {okItems.length} combo customer{okItems.length === 1 ? '' : 's'}?</Text>
            <Text style={s.askSub}>Each is renewed on the same combo package; any of its durations can be picked. The IPTV is matched to end with the internet, as in the Combo Recharge window.</Text>
          </View>
          <View style={s.stats}>
            <Stat label="CUSTOMERS" value={String(okItems.length)} />
            <Stat label="TOTAL" value={rupees(total)} />
            <Stat label="WALLET BALANCE" value={rupees(Object.values(wallets).reduce((a, w) => a + Number(w.balance || 0), 0))} />
          </View>
          {listed.length ? (
            <View style={s.applyRow}>
              <Text style={s.label}>DURATION FOR ALL</Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <View style={{ flex: 1, minWidth: 220 }}>
                  <SearchSelect value={allPick} onChange={(v) => setAllPick(String(v))} options={durOptions} placeholder="Choose a duration for every customer" accent="#ea580c" />
                </View>
                <Btn label="Apply to all" icon="check-square" onPress={applyAll} disabled={!allPick} />
              </View>
            </View>
          ) : null}
          <WalletLines perOperator={perOperator} wallets={wallets} />
          <View style={narrow ? s.cardList : s.table}>
            {!narrow ? (
              <View style={[s.tr, s.thRow]}>
                <Text style={[s.th, { flex: 1.3 }]}>USERNAME</Text>
                <Text style={[s.th, { flex: 1.5 }]}>CURRENT COMBO</Text>
                <Text style={[s.th, { flex: 0.9 }]}>TYPE</Text>
                <Text style={[s.th, { flex: 2 }]}>NEW PACKAGE</Text>
                <Text style={[s.th, { flex: 0.7, textAlign: 'right' }]}>PRICE</Text>
              </View>
            ) : null}
            {listed.map((x) => {
              const pl = planOf(x);
              return (
                <RenewRow
                  key={x.internet_id}
                  narrow={narrow}
                  title={x.username}
                  subtitle={x.name}
                  now={`${x.combo_name || x.planName}${x.internet_expiry ? ` · ${x.active ? 'active till' : 'expired'} ${fmtDate(x.internet_expiry)}` : ''}`}
                  pill={<Pill text="Recharge" tone="blue" />}
                  picker={(
                    <SearchSelect
                      value={pick[x.internet_id] || ''}
                      onChange={(v) => setPick((m) => ({ ...m, [x.internet_id]: String(v) }))}
                      options={x.family.map((c) => ({ value: String(c.combo_id), label: `${x.planName} · ${comboDurationLabel(c)}`, sub: c.allowed === false ? c.blocked_reason : rupees(c.price_now ?? c.price), disabled: c.allowed === false }))}
                      placeholder="Choose the duration"
                      accent="#ea580c"
                    />
                  )}
                  note={pl.ready ? (
                    <Text style={[s.sub, { color: x.active ? '#15803d' : '#1d4ed8' }]}>
                      {x.active ? `Adds ${comboDurationLabel(pl.c)}` : `Starts today · ${comboDurationLabel(pl.c)}`}{pl.ends ? ` · new expiry ${fmtDate(pl.ends)}` : ''}
                      {x.lockedAddons.length ? ` · with ${x.lockedAddons.map((p) => p.plan_name).join(', ')}` : ''}
                    </Text>
                  ) : <Text style={[s.sub, { color: '#b45309' }]}>Pick a duration</Text>}
                  price={pl.ready ? rupees(pl.price) : '—'}
                />
              );
            })}
            {skipped.map((x) => <SkipRow key={x.internet_id} narrow={narrow} title={x.username} subtitle={x.name} reason={x.reason} />)}
          </View>
        </View>
      ) : null}
      {phase === 'run' || phase === 'done' ? <RunView phase={phase} current={current} results={results} /> : null}
    </ModalShell>
  );
};

// ---------------------------------------------------------------------------------------------
const ResultTable = ({ progress, results, running, verb }) => (
  <View style={{ gap: 10 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={s.body}>{running ? `${verb} ${progress?.done || 0} of ${progress?.total || 0}` : 'Finished'}</Text>
      <Text style={s.body}>
        <Text style={{ color: '#16a34a', fontWeight: '800' }}>{results.filter((r) => r.ok && !r.skipped).length}</Text> done ·{' '}
        <Text style={{ color: '#dc2626', fontWeight: '800' }}>{results.filter((r) => !r.ok).length}</Text> failed
      </Text>
    </View>
    <Bar value={progress?.done || 0} total={progress?.total || 1} />
    <View style={s.table}>
      <View style={[s.tr, s.thRow]}>
        <Text style={[s.th, { flex: 1.2 }]}>USERNAME</Text>
        <Text style={[s.th, { flex: 1 }]}>STATUS</Text>
        <Text style={[s.th, { flex: 2.4 }]}>MESSAGE</Text>
      </View>
      {results.map((r) => (
        <View key={r.internet_id} style={s.tr}>
          <Text style={[s.tdB, { flex: 1.2 }]} numberOfLines={1}>{r.username}</Text>
          <View style={{ flex: 1 }}><StatePill state={r.skipped ? 'skipped' : r.ok ? 'success' : 'failed'} /></View>
          <Text style={[s.td, { flex: 2.4, color: r.skipped ? '#64748b' : r.ok ? '#15803d' : '#b91c1c' }]}>{r.message}</Text>
        </View>
      ))}
    </View>
  </View>
);

const Bar = ({ value, total }) => (
  <View style={s.barBg}><View style={[s.barFg, { width: `${total ? Math.min(100, (value / total) * 100) : 0}%` }]} /></View>
);

const Stat = ({ label, value }) => (
  <View style={s.stat}>
    <Text style={s.statLabel}>{label}</Text>
    <Text style={s.statValue}>{value}</Text>
  </View>
);

const PILL = {
  blue: ['#dbeafe', '#1d4ed8'], violet: ['#ede9fe', '#6d28d9'], grey: ['#f1f5f9', '#334155'],
  green: ['#dcfce7', '#15803d'], red: ['#fee2e2', '#b91c1c'], amber: ['#fef3c7', '#b45309'],
};
const Pill = ({ text, tone = 'grey' }) => (
  <View style={[s.pill, { backgroundColor: PILL[tone][0] }]}><Text style={[s.pillText, { color: PILL[tone][1] }]}>{text}</Text></View>
);
// Renewal of an EXPIRED bill-cycle account with the package picked: runs to the cycle date (plus the
// further months of a longer package) and what it costs - the same sums as bill_cycle_lib.php bcRenewal()
const bcOf = (x, p) => {
  const bc = x?.bill_cycle;
  if (!bc || !p) return null;
  const months = Math.max(1, Math.round(Math.max(1, Number(p.validity || 0)) / 30));
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(bc.first_end));
  if (!m) return null;
  const e = new Date(Number(m[1]), Number(m[2]) - 1 + (months - 1), Number(bc.day));
  const p2 = (n) => String(n).padStart(2, '0');
  const factor = bc.mode === 'prorated' ? (Math.min(Number(bc.first_days), 30) / 30 + (months - 1)) / months : 1;
  return { end: `${e.getFullYear()}-${p2(e.getMonth() + 1)}-${p2(e.getDate())}`, price: Math.round(Number(p.price || 0) * factor * 100) / 100 };
};
// what will happen to one account (Renew / Change Package)
const ActionPill = ({ action, type, isChange }) => {
  if (isChange) return action === 'change' ? <Pill text="Change" tone="blue" /> : action === 'same' ? <Pill text="No change" tone="grey" /> : <Pill text="Pick a package" tone="amber" />;
  // one word for operators: Recharge (expired or active), Upgrade now (active, another package)
  if (action === 'upgrade') return <Pill text="Upgrade now" tone="amber" />;
  if (action === 'renewal' || action === 'recharge') return <Pill text="Recharge" tone="blue" />;
  return <Pill text="Recharge" tone="grey" />;
};
const ActionNote = ({ action, x, p }) => {
  const days = p ? Number(p.validity || 0) : 0;
  const bc = action === 'recharge' ? bcOf(x, p) : null;
  const t = {
    upgrade: [`Upgrades now · the current package is cancelled, no refund${days ? `. New expiry ${plusDays(null, days)}` : ''}`, '#b45309'],
    // active, same package: the days are added on top of the current expiry (not a booking)
    renewal: [days && x.expiration ? `Adds ${days} days · new expiry ${plusDays(x.expiration, days)}` : 'Adds the days on top of the current expiry', '#15803d'],
    recharge: [bc ? `Starts today · new expiry ${fmtDate(bc.end)} (bill cycle date)` : days ? `Starts today · new expiry ${plusDays(null, days)}` : 'Starts today', '#1d4ed8'],
    change: [x.expiration ? `Expiry: ${fmtDate(x.expiration)} · no change` : 'Expiry: no change', '#1d4ed8'],
    same: ['Already on this package — left as it is', '#64748b'],
    none: [x.note || 'Pick a package', '#b45309'],
  }[action];
  return t ? <Text style={[s.sub, { color: t[1] }]}>{t[0]}</Text> : null;
};

const StatePill = ({ state }) => {
  const m = {
    waiting: ['Waiting', 'grey'], running: ['Running', 'blue'], success: ['Success', 'green'], failed: ['Failed', 'red'],
    check: ['Check', 'amber'], stopped: ['Stopped', 'grey'], skipped: ['Skipped', 'grey'],
  }[state] || [state, 'grey'];
  return <Pill text={m[0]} tone={m[1]} />;
};

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  opBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: '#dbe3ee', backgroundColor: '#fff' },
  opLabel: { fontSize: 13.5, fontWeight: '700', color: '#0f172a' },
  opSub: { fontSize: 11.5, color: '#64748b', marginTop: 1 },
  label: { fontSize: 11, fontWeight: '800', color: '#475569', letterSpacing: 0.4, marginBottom: 6 },
  muted: { fontSize: 12, color: '#64748b' },
  body: { fontSize: 13.5, color: '#334155' },
  ask: { backgroundColor: '#eef2ff', borderWidth: 1, borderColor: '#c7d2fe', borderRadius: 10, padding: 14 },
  askTitle: { fontSize: 14.5, fontWeight: '800', color: '#0f172a' },
  askSub: { fontSize: 12.5, color: '#475569', marginTop: 4 },
  stats: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  stat: { flex: 1, minWidth: 150, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, padding: 12 },
  statLabel: { fontSize: 10.5, fontWeight: '800', color: '#64748b', letterSpacing: 0.5 },
  statValue: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginTop: 4 },
  table: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, overflow: 'hidden' },
  thRow: { backgroundColor: '#f8fafc' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  th: { fontSize: 10.5, fontWeight: '800', color: '#475569', letterSpacing: 0.4 },
  td: { fontSize: 12.5, color: '#334155' },
  tdB: { fontSize: 12.5, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 11, color: '#64748b' },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  // phone: each customer a separate card with a clear border and space between them
  card: { padding: 12, marginHorizontal: 8, marginTop: 10, borderWidth: 1.5, borderColor: '#cbd5e1', borderRadius: 12, backgroundColor: '#ffffff',
          shadowColor: '#0f172a', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  cardList: { backgroundColor: '#f1f5f9', borderRadius: 12, paddingBottom: 10 },
  applyRow: { borderWidth: 1, borderColor: '#dbe3ee', borderRadius: 10, padding: 12, backgroundColor: '#f8fafc' },
  pillText: { fontSize: 11, fontWeight: '800' },
  barBg: { height: 6, borderRadius: 3, backgroundColor: '#e2e8f0', overflow: 'hidden' },
  barFg: { height: 6, borderRadius: 3, backgroundColor: '#1e3a8a' },
});
