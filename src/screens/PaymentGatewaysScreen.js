// Payment Gateways (pg/pg_accounts.php): the super admin / Super Distributor adds its own PayU,
// Razorpay or HDFC SmartGateway accounts and gives one to each operator for
//   - wallet top-up ("Add money")
//   - customer online recharge (customer login)
// Secret keys are typed once and stored encrypted on the server; they are never shown again
// ("Saved — type to change").
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../components/toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { can } from '../services/staffAccess';
import { SafeSelect } from '../components/SafeSelect';
import { ModalShell, Btn, Note } from '../components/internet/shared';
import { SplitAccountsSummary, OperatorSplitModal } from '../components/partners/EasebuzzSplit';

const GW_COLORS = { payu: ['#16a34a', '#dcfce7'], razorpay: ['#2563eb', '#dbeafe'], hdfc: ['#b91c1c', '#fee2e2'], easebuzz: ['#7c3aed', '#f5f3ff'] };
const WALLET = { Single: ['Wallet', '#475569'], Internet: ['Internet', '#059669'], IPTV: ['IPTV', '#7c3aed'], OTT: ['OTT', '#0284c7'] };

// ------------------------------------------------------------------ add / edit form
const AccountForm = ({ visible, onClose, editing, gateways, tops, isSa, onSaved }) => {
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('0');
  const [gateway, setGateway] = useState('');
  const [vals, setVals] = useState({});
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(editing?.name || '');
    setOwner(String(editing?.owner_id ?? (tops[0]?.partner_id ?? 0)));
    setGateway(editing?.gateway || '');
    const v = {};
    Object.entries(editing?.fields || {}).forEach(([k, f]) => { if (f && 'value' in f) v[k] = f.value; });
    setVals(v);
    setActive(editing ? !!editing.is_active : true);
  }, [visible, editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const spec = gateways[gateway];
  const missing = spec ? spec.fields.filter((f) => f.required && !(vals[f.id] || '').trim() && !(f.secret && editing?.fields?.[f.id]?.saved)) : [];
  const ok = name.trim() && spec && !missing.length;

  const save = async () => {
    if (!ok) return;
    setBusy(true);
    const res = await OneBssApi.savePgAccount({
      ...(editing ? { id: editing.id } : { gateway, ...(isSa ? { owner_id: Number(owner) } : {}) }),
      name: name.trim(), is_active: active, fields: vals,
    });
    setBusy(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not save'); return; }
    toast.success(res.data.message || 'Saved');
    onSaved();
    onClose();
  };

  return (
    <ModalShell visible={visible} title={editing ? 'Edit gateway account' : 'Add gateway account'} icon="credit-card" iconColor="#0f766e" onClose={onClose} maxWidth={560} busy={busy}
      footer={(
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={busy} />
          <Btn label={busy ? 'Saving…' : 'Save'} icon="check" onPress={save} loading={busy} disabled={!ok || busy} />
        </>
      )}>
      <ScrollView style={{ maxHeight: 560 }} contentContainerStyle={{ gap: 14 }}>
        <View style={st.card}>
          <Text style={st.cardHead}>Payment Gateway Credentials Details</Text>
          <View style={{ padding: 14, gap: 12 }}>
            <View>
              <Text style={st.label}>Name</Text>
              <TextInput style={st.input} value={name} onChangeText={setName} placeholder="e.g. SD North — PayU" placeholderTextColor="#94a3b8" />
            </View>
            {isSa ? (
              <View>
                <Text style={st.label}>Owner *</Text>
                <SafeSelect value={owner} title="Owner" placeholder="Select owner" disabled={!!editing}
                  options={[{ value: '0', label: 'Super admin (can be given to any operator)' }, ...tops.map((t) => ({ value: String(t.partner_id), label: `${t.name} (Super Distributor)` }))]}
                  onChange={(v) => setOwner(String(v))} />
              </View>
            ) : null}
            <View>
              <Text style={st.label}>Payment Method</Text>
              <SafeSelect value={gateway} title="Payment Method" placeholder="Select Payment Method" disabled={!!editing}
                options={Object.values(gateways).map((g) => ({ value: g.id, label: g.label }))} onChange={(v) => { setGateway(String(v)); setVals({}); }} />
            </View>
            {spec ? spec.fields.map((f) => {
              const saved = f.secret && editing?.fields?.[f.id]?.saved;
              return (
                <View key={f.id}>
                  <Text style={st.label}>{f.label.toUpperCase()}:{f.required ? ' *' : ''}</Text>
                  <View style={st.inputRow}>
                    {f.secret ? <Feather name="lock" size={13} color="#94a3b8" /> : null}
                    {f.numeric ? <Text style={{ fontSize: 14, fontWeight: '700', color: '#64748b' }}>₹</Text> : null}
                    <TextInput style={[st.input, st.inputBare]} value={vals[f.id] || ''}
                      onChangeText={(t) => setVals((o) => ({ ...o, [f.id]: f.numeric ? t.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1') : t }))}
                      keyboardType={f.numeric ? 'decimal-pad' : 'default'} inputMode={f.numeric ? 'decimal' : undefined}
                      secureTextEntry={!!f.secret} autoCapitalize="none" autoCorrect={false}
                      placeholder={saved ? 'Saved — type to change' : f.hint || (f.secret ? 'Secret — stored encrypted' : '')} placeholderTextColor="#94a3b8" />
                    {saved && !(vals[f.id] || '') ? <Text style={st.savedTag}>Saved</Text> : null}
                  </View>
                </View>
              );
            }) : null}
            {spec ? (
              <TouchableOpacity style={st.activeRow} onPress={() => setActive((v) => !v)}>
                <View style={[st.switchTrack, { backgroundColor: active ? '#10b981' : '#cbd5e1', alignItems: active ? 'flex-end' : 'flex-start' }]}><View style={st.switchKnob} /></View>
                <Text style={st.activeText}>{active ? 'Active — can be given to operators' : 'Switched off — operators using it can\'t take payments'}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
        {spec ? <Note text="Secret keys are encrypted on the server and never shown again. To change one, type the new value." /> : null}
      </ScrollView>
    </ModalShell>
  );
};

// ------------------------------------------------------------------ screen
export const PaymentGatewaysScreen = ({ user }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const [tab, setTab] = useState('accounts');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [form, setForm] = useState(null); // null | { editing }
  const [topId, setTopId] = useState('');
  const [assign, setAssign] = useState(null);
  const [assignLoading, setAssignLoading] = useState(false);
  const [savingCell, setSavingCell] = useState('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState({}); // ticked operators for bulk assign
  const [bulk, setBulk] = useState({ account: '', purpose: 'topup_all' });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [split, setSplit] = useState(null); // { account, operator|null }

  const cAdd = can(user, 'pg.accounts', 'add');
  const cEdit = can(user, 'pg.accounts', 'edit');
  const cDel = can(user, 'pg.accounts', 'delete');
  const cAssign = can(user, 'pg.assign', 'edit');
  const seeAccounts = can(user, 'pg.accounts', 'view');
  const seeAssign = can(user, 'pg.assign', 'view');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await OneBssApi.getPgAccounts();
    setLoading(false);
    if (!res.ok || res.data?.success === false) { setErr(res.data?.message || 'Could not load payment gateways'); return; }
    setErr('');
    setData(res.data.data);
    if (res.data.data.is_super_admin && !topId && res.data.data.tops.length) setTopId(String(res.data.data.tops[0].partner_id));
  }, [topId]);
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!seeAccounts && seeAssign) setTab('assign'); }, [seeAccounts, seeAssign]);

  const loadAssign = useCallback(async () => {
    if (!data) return;
    if (data.is_super_admin && !topId) { setAssign(null); return; }
    setAssignLoading(true);
    const res = await OneBssApi.getPgAssignments(data.is_super_admin ? topId : null);
    setAssignLoading(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not load the operators'); return; }
    setAssign(res.data.data);
  }, [data, topId]);
  useEffect(() => { if (tab === 'assign') loadAssign(); }, [tab, topId, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const del = async (a) => {
    if (typeof window !== 'undefined' && !window.confirm(`Delete the gateway account "${a.name}"?`)) return;
    const res = await OneBssApi.deletePgAccount(a.id);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not delete'); return; }
    toast.success(res.data.message || 'Deleted');
    load();
  };
  const setFor = async (op, purpose, accId) => {
    const key = `${op.partner_id}:${purpose}`;
    setSavingCell(key);
    const res = await OneBssApi.assignPgAccount(op.partner_id, purpose, Number(accId) || 0);
    setSavingCell('');
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not save'); return; }
    toast.success(res.data.message || 'Saved');
    setAssign((o) => ({ ...o, operators: o.operators.map((x) => (x.partner_id === op.partner_id ? { ...x, assigned: { ...(x.assigned || {}), [purpose]: Number(accId) || 0 } } : x)) }));
    // an Easebuzz top-up gateway: ask which split accounts and what % right away
    const acc = (assign?.accounts || []).find((a) => Number(a.id) === Number(accId));
    if (acc && acc.gateway === 'easebuzz' && purpose.startsWith('topup_')) setSplit({ account: acc, operator: op });
  };

  const selIds = Object.keys(sel).filter((k) => sel[k]).map(Number);
  const applyBulk = async () => {
    if (!selIds.length || bulk.account === '') return;
    setBulkBusy(true);
    const res = await OneBssApi.assignPgAccountMany(selIds, bulk.purpose, Number(bulk.account) || 0);
    setBulkBusy(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not save'); return; }
    toast.success(res.data.message || 'Saved');
    setSel({});
    loadAssign();
  };
  useEffect(() => { setSel({}); }, [topId]);

  const ops = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (assign?.operators || []).filter((o) => !t || `${o.company_name} ${o.partner_name} ${o.username} ${o.parent}`.toLowerCase().includes(t));
  }, [assign, q]);
  const accOptions = useMemo(() => [
    { value: '0', label: 'No gateway' },
    ...(assign?.accounts || []).filter((a) => a.is_active).map((a) => ({ value: String(a.id), label: `${a.name} · ${a.gateway_label}${a.owner_name === 'Super admin' ? ' · super admin' : ''}` })),
  ], [assign]);

  if (loading && !data) return <View style={st.center}><ActivityIndicator color="#0f766e" /></View>;
  if (err) return <View style={st.page}><Note tone="error" text={err} /></View>;

  const gws = data.gateways || {};
  const groups = {};
  (data.accounts || []).forEach((a) => { (groups[a.owner_name] = groups[a.owner_name] || []).push(a); });

  return (
    <View style={st.page}>
      <View style={st.top}>
        <View style={st.tabs}>
          {[['accounts', 'Gateway accounts', 'credit-card', seeAccounts], ['assign', 'Give to operators', 'users', seeAssign]].filter((t) => t[3]).map(([id, label, icon]) => (
            <TouchableOpacity key={id} style={[st.tab, tab === id && st.tabOn]} onPress={() => setTab(id)}>
              <Feather name={icon} size={14} color={tab === id ? '#0f766e' : '#64748b'} />
              <Text style={[st.tabText, tab === id && { color: '#0f766e' }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {tab === 'accounts' && cAdd ? (
          <TouchableOpacity style={st.primary} onPress={() => setForm({ editing: null })} disabled={!data.secret_key_ready}>
            <Feather name="plus" size={15} color="#fff" />
            <Text style={st.primaryText}>Add gateway account</Text>
          </TouchableOpacity>
        ) : null}
        {tab === 'assign' && data.is_super_admin ? (
          <View style={{ minWidth: 260 }}>
            <SafeSelect value={topId} title="Super Distributor" placeholder="Choose the Super Distributor"
              options={data.tops.map((t) => ({ value: String(t.partner_id), label: t.name }))} onChange={(v) => setTopId(String(v))} />
          </View>
        ) : null}
      </View>

      {!data.secret_key_ready ? (
        <Note tone="error" text="The server has no ONEBSS_PG_SECRET_KEY yet. Ask your server admin to add it to onebss-secrets.php before adding gateway accounts." />
      ) : null}

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 40 }}>
        {tab === 'accounts' ? (
          !(data.accounts || []).length ? (
            <View style={st.empty}>
              <Feather name="credit-card" size={28} color="#94a3b8" />
              <Text style={st.emptyTitle}>No gateway accounts yet</Text>
              <Text style={st.emptySub}>Add your PayU, Razorpay or HDFC SmartGateway account, then give it to your operators for wallet top-up and customer online recharge.</Text>
            </View>
          ) : Object.entries(groups).map(([owner, list]) => (
            <View key={owner} style={{ marginBottom: 16 }}>
              {data.is_super_admin ? <Text style={st.groupTitle}>{owner}</Text> : null}
              <View style={[st.grid, !wide && { flexDirection: 'column' }]}>
                {list.map((a) => {
                  const [c, bg] = GW_COLORS[a.gateway] || ['#475569', '#f1f5f9'];
                  return (
                    <View key={a.id} style={[st.accCard, wide && { width: '32%' }, !a.is_active && { opacity: 0.6 }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <View style={[st.gwIcon, { backgroundColor: bg }]}><Feather name="credit-card" size={16} color={c} /></View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={st.accName} numberOfLines={1}>{a.name}</Text>
                          <Text style={[st.gwTag, { color: c }]}>{a.gateway_label}</Text>
                        </View>
                        <Text style={[st.pill, a.is_active ? st.pillOn : st.pillOff]}>{a.is_active ? 'Active' : 'Off'}</Text>
                      </View>
                      <View style={st.fieldList}>
                        {(gws[a.gateway]?.fields || []).map((f) => {
                          const v = a.fields?.[f.id];
                          return (
                            <View key={f.id} style={st.fieldRow}>
                              <Text style={st.fieldLbl} numberOfLines={1}>{f.label}</Text>
                              <Text style={[st.fieldVal, f.secret && { color: v?.saved ? '#047857' : '#b45309' }]} numberOfLines={1}>
                                {f.secret ? (v?.saved ? '•••••••• saved' : 'not set') : f.numeric ? (v?.value ? `₹${Number(v.value).toLocaleString('en-IN')}` : 'not set') : (v?.value || '—')}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                      {a.gateway === 'easebuzz' ? <SplitAccountsSummary account={a} canEdit={cEdit} version={data} /> : null}
                      <View style={st.accFoot}>
                        <Text style={st.used}>{a.used_by ? `Used by ${a.used_by} operator${a.used_by === 1 ? '' : 's'}` : 'Not given to any operator'}</Text>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {cEdit ? <TouchableOpacity style={st.iconBtn} onPress={() => setForm({ editing: a })}><Feather name="edit-2" size={13} color="#0f766e" /></TouchableOpacity> : null}
                          {cDel ? <TouchableOpacity style={[st.iconBtn, { borderColor: '#fecaca' }]} onPress={() => del(a)}><Feather name="trash-2" size={13} color="#dc2626" /></TouchableOpacity> : null}
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          ))
        ) : (
          <View style={[st.card, { overflow: 'hidden' }]}>
            <View style={[st.assignBar, wide && { flexDirection: 'row', alignItems: 'center' }]}>
              <View style={[st.search, wide && { width: 300 }]}>
                <Feather name="search" size={14} color="#94a3b8" />
                <TextInput style={st.searchIn} value={q} onChangeText={setQ} placeholder="Search operator, username" placeholderTextColor="#94a3b8" />
              </View>
              {cAssign && selIds.length ? (
                <View style={[st.bulkBar, { flex: wide ? 1 : undefined }, !wide && { flexDirection: 'column', alignItems: 'stretch' }]}>
                  <Text style={st.bulkCount}>{selIds.length} ticked</Text>
                  <Text style={st.bulkWord}>Give</Text>
                  <View style={{ minWidth: 200, flex: wide ? 1 : undefined }}>
                    <SafeSelect value={bulk.account} title="Gateway account" placeholder="Choose the account" options={accOptions.map((o) => (o.value === '0' ? { ...o, label: 'No gateway (remove)' } : o))}
                      onChange={(v) => setBulk((b) => ({ ...b, account: String(v) }))} />
                  </View>
                  <Text style={st.bulkWord}>for</Text>
                  <View style={{ minWidth: 190, flex: wide ? 1 : undefined }}>
                    <SafeSelect value={bulk.purpose} title="For" options={[
                      { value: 'topup_all', label: 'Top-up of every wallet' },
                      { value: 'topup_Single', label: 'Wallet (one-wallet operators)' },
                      { value: 'topup_Internet', label: 'Internet wallet' },
                      { value: 'topup_IPTV', label: 'IPTV wallet' },
                      { value: 'topup_OTT', label: 'OTT wallet' },
                      { value: 'customer', label: 'Customer online recharge' },
                    ]} onChange={(v) => setBulk((b) => ({ ...b, purpose: String(v) }))} />
                  </View>
                  <TouchableOpacity style={[st.primary, (bulk.account === '' || bulkBusy) && { opacity: 0.5 }]} disabled={bulk.account === '' || bulkBusy} onPress={applyBulk}>
                    {bulkBusy ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={15} color="#fff" />}
                    <Text style={st.primaryText}>Apply</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setSel({})}><Text style={st.clear}>Clear</Text></TouchableOpacity>
                </View>
              ) : cAssign && wide ? (
                <Text style={[st.bulkWord, { flex: 1, color: '#94a3b8' }]}>Tick operators to give one gateway to many at once</Text>
              ) : null}
            </View>
            {assignLoading ? <ActivityIndicator color="#0f766e" style={{ margin: 20 }} /> : null}
            {assign && !assign.accounts.length ? <Note text="Add a gateway account first (Gateway accounts tab)." /> : null}
            {wide ? (
              <View style={[st.row, st.rowHead]}>
                {cAssign ? (
                  <TouchableOpacity onPress={() => setSel(ops.length && ops.every((o) => sel[o.partner_id]) ? {} : Object.fromEntries(ops.map((o) => [o.partner_id, true])))}>
                    <Feather name={ops.length && ops.every((o) => sel[o.partner_id]) ? 'check-square' : 'square'} size={17} color="#0f766e" />
                  </TouchableOpacity>
                ) : null}
                <Text style={[st.th, { flex: 2 }]}>Operator</Text>
                <Text style={[st.th, { flex: 1.3 }]}>Under</Text>
                <Text style={[st.th, { flex: 2.4 }]}>Wallet top-up</Text>
                <Text style={[st.th, { flex: 2 }]}>Customer online recharge</Text>
              </View>
            ) : null}
            {assign && !ops.length && !assignLoading ? <Text style={st.emptySub}>No operator matches.</Text> : null}
            {ops.map((o) => {
              const tick = cAssign ? (
                <TouchableOpacity onPress={() => setSel((c) => ({ ...c, [o.partner_id]: !c[o.partner_id] }))}>
                  <Feather name={sel[o.partner_id] ? 'check-square' : 'square'} size={17} color={sel[o.partner_id] ? '#0f766e' : '#94a3b8'} />
                </TouchableOpacity>
              ) : null;
              const who = (
                <View style={{ flex: wide ? 2 : undefined, minWidth: 0 }}>
                  <Text style={st.accName} numberOfLines={1}>{o.company_name || o.partner_name}</Text>
                  <Text style={st.sub} numberOfLines={1}>{[o.partner_name !== o.company_name ? o.partner_name : null, o.username].filter(Boolean).join(' · ')}</Text>
                </View>
              );
              const pick = (purpose, tag) => (
                <View key={purpose} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {tag ? <Text style={[st.walletTag, { color: WALLET[tag][1], borderColor: `${WALLET[tag][1]}55` }]}>{WALLET[tag][0]}</Text> : null}
                  <View style={{ flex: 1 }}>
                    <SafeSelect value={String(o.assigned?.[purpose] || 0)} title={tag ? `${WALLET[tag][0]} wallet top-up` : 'Customer online recharge'} options={accOptions}
                      disabled={!cAssign || savingCell === `${o.partner_id}:${purpose}`} onChange={(v) => setFor(o, purpose, v)} />
                  </View>
                  {savingCell === `${o.partner_id}:${purpose}` ? <ActivityIndicator size="small" color="#0f766e" /> : null}
                  {(() => {
                    const acc = tag ? (assign?.accounts || []).find((a) => Number(a.id) === Number(o.assigned?.[purpose] || 0)) : null;
                    return acc && acc.gateway === 'easebuzz' ? (
                      <TouchableOpacity style={st.splitBtn} onPress={() => setSplit({ account: acc, operator: o })} accessibilityLabel="Easebuzz split">
                        <Feather name="git-branch" size={12} color="#7c3aed" />
                        <Text style={st.splitBtnText}>Split</Text>
                      </TouchableOpacity>
                    ) : null;
                  })()}
                </View>
              );
              const topups = (
                <View style={{ flex: wide ? 2.4 : undefined, gap: 6 }}>
                  {!wide ? <Text style={st.label}>Wallet top-up</Text> : null}
                  {(o.wallets || ['Single']).map((w) => pick(`topup_${w}`, w))}
                </View>
              );
              const cust = (
                <View style={{ flex: wide ? 2 : undefined, gap: 6 }}>
                  {!wide ? <Text style={st.label}>Customer online recharge</Text> : null}
                  {pick('customer', null)}
                </View>
              );
              return wide ? (
                <View key={o.partner_id} style={[st.row, sel[o.partner_id] && st.rowSel]}>
                  {tick}
                  {who}
                  <Text style={[st.sub, { flex: 1.3 }]} numberOfLines={1}>{o.parent || '—'}</Text>
                  {topups}
                  {cust}
                </View>
              ) : (
                <View key={o.partner_id} style={[st.row, { flexDirection: 'column', alignItems: 'stretch', gap: 10 }, sel[o.partner_id] && st.rowSel]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>{tick}{who}</View>
                  {topups}
                  {cust}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <OperatorSplitModal target={split} canEdit={cAssign} onClose={() => setSplit(null)} />
      <AccountForm visible={!!form} editing={form?.editing || null} onClose={() => setForm(null)} gateways={gws} tops={data.tops || []}
        isSa={!!data.is_super_admin} onSaved={() => { load(); if (tab === 'assign') loadAssign(); }} />
    </View>
  );
};

const st = StyleSheet.create({
  splitPanel: { gap: 6, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#ede9fe', backgroundColor: '#fdfcff' },
  splitHead: { fontSize: 11.5, fontWeight: '800', color: '#7c3aed', textTransform: 'uppercase', letterSpacing: 0.4 },
  splitItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  iconBtnSm: { width: 26, height: 26, borderRadius: 7, borderWidth: 1, borderColor: '#ddd6fe', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
  hint: { fontSize: 11.5, color: '#64748b', marginTop: 4 },
  splitBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 28, borderRadius: 7, borderWidth: 1, borderColor: '#ddd6fe', backgroundColor: '#f5f3ff' },
  splitBtnText: { fontSize: 11.5, fontWeight: '700', color: '#7c3aed' },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  splitInput: { width: 70, height: 36, paddingHorizontal: 8, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1', textAlign: 'right', fontSize: 14, fontWeight: '700', color: '#0f172a', outlineStyle: 'none' },
  page: { flex: 1, paddingHorizontal: 20, paddingTop: 16, gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  tabs: { flexDirection: 'row', backgroundColor: '#f1f5f9', borderRadius: 10, padding: 4, gap: 4 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34, borderRadius: 8 },
  tabOn: { backgroundColor: '#fff', boxShadow: '0px 1px 2px rgba(15,23,42,0.08)' },
  tabText: { fontSize: 13, fontWeight: '700', color: '#64748b' },
  primary: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 38, borderRadius: 10, backgroundColor: '#0f766e' },
  primaryText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  cardHead: { fontSize: 13.5, fontWeight: '800', color: '#334155', paddingHorizontal: 14, paddingVertical: 11, backgroundColor: '#f8fafc', borderBottomWidth: 1, borderBottomColor: '#eef2f6', borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  label: { fontSize: 12, fontWeight: '800', color: '#334155', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 9, height: 42, paddingHorizontal: 12, fontSize: 14, color: '#0f172a', backgroundColor: '#fff', outlineStyle: 'none' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 9, paddingHorizontal: 12, backgroundColor: '#fff' },
  inputBare: { flex: 1, borderWidth: 0, paddingHorizontal: 0 },
  savedTag: { fontSize: 11, fontWeight: '800', color: '#047857', backgroundColor: '#ecfdf5', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  activeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  activeText: { fontSize: 12.5, color: '#475569', flex: 1 },
  switchTrack: { width: 36, height: 20, borderRadius: 10, padding: 2, justifyContent: 'center' },
  switchKnob: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff' },
  empty: { alignItems: 'center', gap: 8, padding: 40, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  emptySub: { fontSize: 12.5, color: '#64748b', textAlign: 'center', maxWidth: 460, padding: 12 },
  groupTitle: { fontSize: 12, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  accCard: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, gap: 12 },
  gwIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  accName: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  gwTag: { fontSize: 11.5, fontWeight: '700', marginTop: 1 },
  pill: { fontSize: 10.5, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  pillOn: { color: '#047857', backgroundColor: '#dcfce7' },
  pillOff: { color: '#64748b', backgroundColor: '#f1f5f9' },
  fieldList: { gap: 5, backgroundColor: '#f8fafc', borderRadius: 9, padding: 10 },
  fieldRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  fieldLbl: { fontSize: 11.5, color: '#64748b', flexShrink: 0 },
  fieldVal: { fontSize: 11.5, fontWeight: '700', color: '#0f172a', textAlign: 'right', flexShrink: 1 },
  accFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  used: { fontSize: 11.5, color: '#64748b' },
  iconBtn: { width: 30, height: 30, borderRadius: 8, borderWidth: 1, borderColor: '#99f6e4', alignItems: 'center', justifyContent: 'center' },
  assignBar: { padding: 14, gap: 12, minHeight: 66, borderBottomWidth: 1, borderBottomColor: '#eef2f6' },
  assignHint: { fontSize: 12, color: '#64748b' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 12, height: 38 },
  searchIn: { flex: 1, fontSize: 13, color: '#0f172a', outlineStyle: 'none' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  rowHead: { backgroundColor: '#f8fafc', paddingVertical: 9 },
  th: { fontSize: 10.5, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  sub: { fontSize: 11.5, color: '#64748b', marginTop: 1 },
  rowSel: { backgroundColor: '#f0fdfa' },
  bulkBar: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', paddingHorizontal: 12, paddingVertical: 0, paddingRight: 12, minHeight: 38, backgroundColor: '#ecfeff', borderWidth: 1, borderColor: '#a5f3fc', borderRadius: 10 },
  bulkCount: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  bulkWord: { fontSize: 12.5, color: '#475569', fontWeight: '600' },
  clear: { fontSize: 12.5, fontWeight: '700', color: '#64748b' },
  walletTag: { width: 64, textAlign: 'center', fontSize: 10.5, fontWeight: '800', borderWidth: 1, borderRadius: 7, paddingVertical: 3, overflow: 'hidden' },
});
