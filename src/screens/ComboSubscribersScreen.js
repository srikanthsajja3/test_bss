import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SubscriberCard, CardGrid, LayoutSwitch, useListLayout } from '../components/SubscriberCard';
import { COLORS } from '../constants/theme';
import { ListPager } from '../components/ListPager';
import { OneBssApi } from '../services/oneBssApi';
import { formatApiDate } from '../components/CustomerAccountsOverview';
import { TagPills } from '../components/internet/shared';
import { ColSearch, ColSelect, ColDateRange, FilterCell, dateRangeParams } from '../components/ColumnFilters';
import { OperatorFilterButton } from '../components/OperatorFilterButton';
import { BulkOperationsMenu, BulkComboRechargeModal } from '../components/internet/BulkOperations';
import { can } from '../services/staffAccess';
import { toast } from '../components/toast/toast';

// Combo subscribers (combo_users.php): every internet account renewed with a combo - its latest
// combo (Plan / Sub plan), the STB / OTT with it, and whether it is still running.
// Clicking a customer opens them on the Internet page.

const COMBO = '#ea580c';
const CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Running' },
  { id: 'expired', label: 'Expired' },
];
const TYPES = [
  { id: '', label: 'All combos' },
  { id: 'iptv', label: 'Internet + IPTV' },
  { id: 'ott', label: 'Internet + OTT' },
  { id: 'iptv_ott', label: 'Internet + IPTV + OTT' },
];
const typeTags = (t) => (t === 'ott' ? ['internet', 'ott'] : t === 'iptv_ott' ? ['internet', 'iptv', 'ott'] : ['internet', 'iptv']);
const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const daysLeft = (d) => {
  if (!d) return null;
  const n = Math.ceil((new Date(String(d).replace(' ', 'T')).getTime() - Date.now()) / 86400000);
  return Number.isNaN(n) ? null : n;
};

export const ComboSubscribersScreen = ({ user, refreshSignal = 0 }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const isOperator = String(user?.role || '').toLowerCase() === 'operator';
  const [layoutMode, setLayoutMode] = useListLayout(user);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('all');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const [reload, setReload] = useState(0); // after a bulk renewal
  // Bulk Operations: ticked combo customers { [internet_id]: row }, kept across pages
  const isMidDistributor = user?.role === 'admin' && !user?.is_top;
  const canBulk = !isMidDistributor && can(user, 'combo.recharge');
  const [sel, setSel] = useState({});
  const selRows = Object.values(sel);
  const [bulkMenu, setBulkMenu] = useState(false);
  const [bulkOn, setBulkOn] = useState(false);
  const rowOf = (r) => ({ internet_id: r.internet_id, iptv_id: r.iptv_id, ott_id: r.ott_id, combo_id: r.combo_id, combo_type: r.combo_type,
    combo_name: r.combo_name, username: r.username, name: r.name, partner_id: r.partner_id, partner_name: r.operator });
  const pick = (r) => setSel((cur) => { const n = { ...cur }; if (n[r.internet_id]) delete n[r.internet_id]; else n[r.internet_id] = rowOf(r); return n; });

  // filter row under the header (as on the Internet / IPTV / OTT lists) - filters on the server
  const EMPTY = { username: '', name: '', operator: '', plan: '', sub: '', part: '', expiry: null };
  const [cf, setCf] = useState(EMPTY);
  const [cfText, setCfText] = useState({ username: '', name: '', part: '' });
  const [operators, setOperators] = useState([]);
  const [plans, setPlans] = useState([]);
  const [subs, setSubs] = useState([]);
  const setCol = (k, v) => setCf((f) => ({ ...f, [k]: v }));
  useEffect(() => {
    const t = setTimeout(() => setCfText({ username: cf.username.trim(), name: cf.name.trim(), part: cf.part.trim() }), 400);
    return () => clearTimeout(t);
  }, [cf.username, cf.name, cf.part]);
  const hasCol = useMemo(() => Object.values(cf).some((v) => (v && typeof v === 'object' ? !!v.preset : String(v ?? '').trim() !== '')) || status !== 'all', [cf, status]);
  const resetCols = () => { setCf(EMPTY); setCfText({ username: '', name: '', part: '' }); setStatus('all'); };
  const colQuery = {
    partner_id: cf.operator || undefined, f_username: cfText.username, f_name: cfText.name, f_part: cfText.part, f_plan: cf.plan || undefined, f_sub: cf.sub || undefined,
    ...dateRangeParams(cf.expiry),
  };
  const colKey = JSON.stringify(colQuery);
  // operators (the internet accounts' operators) for the Operator filters
  useEffect(() => {
    if (isOperator) return undefined;
    let live = true;
    OneBssApi.getListFacets('internet', '').then((res) => { if (live && res?.ok && res.data?.success) setOperators(res.data.operators || []); }).catch(() => {});
    return () => { live = false; };
  }, [isOperator, refreshSignal]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [debounced, status, type, pageSize, colKey]);

  useEffect(() => {
    const my = ++seq.current;
    setLoading(true);
    OneBssApi.getComboUsers({ page, limit: pageSize, status, search: debounced, combo_type: type, facets: 1, ...colQuery }).then((res) => {
      if (my !== seq.current) return;
      setLoading(false);
      if (!res.ok || !res.data?.success) {
        setError(res.data?.message || 'Could not load the combo subscribers.');
        setRows([]);
        return;
      }
      setError('');
      setRows(Array.isArray(res.data.data) ? res.data.data : []);
      setTotal(Number(res.data.total || 0));
      setCounts(res.data.counts || {});
      if (res.data.facets) { setPlans(res.data.facets.plans || []); setSubs(res.data.facets.subs || []); }
    });
  }, [page, pageSize, debounced, status, type, colKey, refreshSignal, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // the customer on the Internet page (their internet account opens)
  const open = (r) => {
    if (!r.cust_id || typeof window === 'undefined') return;
    window.location.hash = `customers?sub_id=${encodeURIComponent(r.cust_id)}&open=int_${encodeURIComponent(r.internet_id)}&from=combo`;
  };

  const statusPill = (r) => {
    const left = daysLeft(r.internet_expiry);
    return r.is_active
      ? { label: 'Running', bg: '#dcfce7', fg: '#15803d', tag: left !== null ? `${left} day${left === 1 ? '' : 's'} left` : null }
      : { label: 'Expired', bg: '#fee2e2', fg: '#b91c1c', tag: null };
  };
  const partsOf = (r) => [r.stb_box ? `STB ${r.stb_box}` : null, r.ott_subscriber ? `OTT ${r.ott_subscriber}` : null].filter(Boolean).join(' · ');

  const empty = (
    <View style={{ padding: 30, alignItems: 'center' }}>
      {loading ? <ActivityIndicator size="small" color={COMBO} />
        : error ? <Text style={[styles.empty, { color: '#b91c1c' }]}>{error}</Text>
          : <Text style={styles.empty}>No combo subscribers match.</Text>}
    </View>
  );

  const table = (
    <View style={{ flex: 1 }}>
      <View style={[styles.tr, styles.thRow]}>
        {canBulk ? (
          <TouchableOpacity
            style={{ width: 26, alignItems: 'center' }}
            title="Tick all on this page"
            onPress={() => {
              const allOn = rows.length > 0 && rows.every((r) => sel[r.internet_id]);
              setSel((cur) => { const n = { ...cur }; rows.forEach((r) => { if (allOn) delete n[r.internet_id]; else n[r.internet_id] = rowOf(r); }); return n; });
            }}
          >
            {(() => {
              const k = rows.filter((r) => sel[r.internet_id]).length;
              return <Feather name={k && k === rows.length ? 'check-square' : k ? 'minus-square' : 'square'} size={16} color={COMBO} />;
            })()}
          </TouchableOpacity>
        ) : null}
        <Text style={[styles.th, { flex: 1.3, minWidth: 120 }]}>Username</Text>
        <Text style={[styles.th, { flex: 0.9, minWidth: 100 }]}>Status</Text>
        <Text style={[styles.th, { flex: 1.5, minWidth: 150 }]}>Customer</Text>
        {!isOperator ? <Text style={[styles.th, { flex: 1.5, minWidth: 140 }]}>Operator</Text> : null}
        <Text style={[styles.th, { flex: 2.2, minWidth: 220 }]}>Plan</Text>
        <Text style={[styles.th, { flex: 1.2, minWidth: 130 }]}>Sub plan</Text>
        <Text style={[styles.th, { flex: 1.5, minWidth: 150 }]}>STB / OTT</Text>
        <Text style={[styles.th, { flex: 1.4, minWidth: 140 }]}>Valid till</Text>
      </View>
      <View style={styles.filterRow}>
        {canBulk ? <View style={{ width: 26 }} /> : null}
        <FilterCell flex={1.3} minWidth={120}><ColSearch value={cf.username} onChange={(v) => setCol('username', v)} placeholder="Username" /></FilterCell>
        <FilterCell flex={0.9} minWidth={100}>
          <ColSelect value={status === 'all' ? '' : status} options={CHIPS.filter((c) => c.id !== 'all').map((c) => ({ value: c.id, label: c.label }))} onChange={(v) => setStatus(v || 'all')} placeholder="Status" />
        </FilterCell>
        <FilterCell flex={1.5} minWidth={150}><ColSearch value={cf.name} onChange={(v) => setCol('name', v)} placeholder="Name or mobile" /></FilterCell>
        {!isOperator ? (
          <FilterCell flex={1.5} minWidth={140}>
            <ColSelect value={cf.operator} options={operators} onChange={(v) => setCol('operator', v ? String(v) : '')} placeholder="Operator" allLabel="All operators" searchable />
          </FilterCell>
        ) : null}
        <FilterCell flex={2.2} minWidth={220}>
          <ColSelect value={cf.plan} options={plans} onChange={(v) => setCf((f) => ({ ...f, plan: v || '', sub: '' }))} placeholder="Plan" allLabel="All plans" searchable />
        </FilterCell>
        <FilterCell flex={1.2} minWidth={130}>
          <ColSelect value={cf.sub} options={subs} onChange={(v) => setCol('sub', v || '')} placeholder="Sub plan" allLabel="All sub plans" searchable />
        </FilterCell>
        <FilterCell flex={1.5} minWidth={150}><ColSearch value={cf.part} onChange={(v) => setCol('part', v)} placeholder="STB / OTT ID" /></FilterCell>
        <View style={{ flex: 1.4, minWidth: 140, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ flex: 1, minWidth: 0 }}><ColDateRange value={cf.expiry} onChange={(v) => setCol('expiry', v)} placeholder="Valid till" /></View>
          {hasCol ? (
            <TouchableOpacity style={styles.resetBtn} onPress={resetCols} title="Clear filters"><Feather name="x-circle" size={14} color="#dc2626" /></TouchableOpacity>
          ) : null}
        </View>
      </View>
      {rows.length === 0 ? empty : rows.map((r) => {
        const st = statusPill(r);
        return (
          <View key={r.internet_id} style={[styles.tr, sel[r.internet_id] && { backgroundColor: '#fff7ed' }]}>
            {canBulk ? (
              <TouchableOpacity style={{ width: 26, alignItems: 'center' }} onPress={() => pick(r)}>
                <Feather name={sel[r.internet_id] ? 'check-square' : 'square'} size={16} color={sel[r.internet_id] ? COMBO : '#94a3b8'} />
              </TouchableOpacity>
            ) : null}
            <View style={{ flex: 1.3, minWidth: 120 }}>
              <TouchableOpacity onPress={() => open(r)} disabled={!r.cust_id}>
                <Text style={[styles.link, !r.cust_id && { color: COLORS.textMain, textDecorationLine: 'none' }]} numberOfLines={1}>{r.username}</Text>
              </TouchableOpacity>
            </View>
            <View style={{ flex: 0.9, minWidth: 100 }}>
              <View style={[styles.pill, { backgroundColor: st.bg }]}><Text style={[styles.pillText, { color: st.fg }]}>{st.label.toUpperCase()}</Text></View>
            </View>
            <View style={{ flex: 1.5, minWidth: 150 }}>
              <Text style={styles.td} numberOfLines={1}>{r.name || '—'}</Text>
              {r.mobile ? <Text style={styles.sub}>{r.mobile}</Text> : null}
            </View>
            {!isOperator ? (
              <View style={{ flex: 1.5, minWidth: 140 }}>
                <Text style={styles.td} numberOfLines={1}>{r.operator || '—'}</Text>
                {r.operator_login ? <Text style={styles.sub} numberOfLines={1}>{r.operator_login}</Text> : null}
              </View>
            ) : null}
            <View style={{ flex: 2.2, minWidth: 220 }}>
              <Text style={[styles.td, { fontWeight: '700' }]} numberOfLines={2}>{r.plan_name || r.combo_name}</Text>
              <View style={{ marginTop: 3 }}><TagPills tags={typeTags(r.combo_type)} /></View>
            </View>
            <Text style={[styles.td, { flex: 1.2, minWidth: 130, fontWeight: '600' }]}>{r.sub_name || '—'}</Text>
            <Text style={[styles.td, { flex: 1.5, minWidth: 150 }]} numberOfLines={2}>{partsOf(r) || '—'}</Text>
            <View style={{ flex: 1.4, minWidth: 140 }}>
              <Text style={styles.td}>{r.internet_expiry ? formatApiDate(r.internet_expiry) : '—'}</Text>
              {st.tag ? <Text style={styles.sub}>{st.tag}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: COLORS.bgPrimary }} contentContainerStyle={{ padding: isMobile ? 12 : 24 }}>
      <View style={[styles.card, { zIndex: 50 }]}>
        <View style={styles.searchBox}>
          <Feather name="search" size={15} color="#94a3b8" />
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Search username, name, mobile, STB, OTT ID, combo…"
            placeholderTextColor="#94a3b8"
          />
          {search ? <TouchableOpacity onPress={() => setSearch('')}><Feather name="x" size={15} color="#94a3b8" /></TouchableOpacity> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10, flexWrap: 'wrap', zIndex: 50 }}>
          {!isOperator && operators.length ? (
            <OperatorFilterButton value={cf.operator} options={operators} onChange={(v) => setCol('operator', v ? String(v) : '')} accent={COMBO} />
          ) : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 1, flexShrink: 1 }}>
            {CHIPS.map((c) => (
              <TouchableOpacity key={c.id} style={[styles.chip, status === c.id && styles.chipOn]} onPress={() => setStatus(c.id)}>
                <Text style={[styles.chipText, status === c.id && { color: '#ffffff' }]}>
                  {c.label} ({c.id === 'all' ? counts.total ?? 0 : counts[c.id] ?? 0})
                </Text>
              </TouchableOpacity>
            ))}
            <View style={{ width: 1, backgroundColor: '#e2e8f0', marginHorizontal: 6 }} />
            {TYPES.map((t) => (
              <TouchableOpacity key={t.id || 'all'} style={[styles.chip, type === t.id && styles.typeOn]} onPress={() => setType(t.id)}>
                <Text style={[styles.chipText, type === t.id && { color: '#9a3412' }]}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          {canBulk ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                style={[styles.bulkBtn, !selRows.length && { opacity: 0.6 }]}
                onPress={() => (selRows.length ? setBulkMenu(true) : toast.info(layoutMode === 'cards' ? 'Switch to Table and tick the customers first.' : 'Tick the customers first (the box at the start of each row).'))}
              >
                <Feather name="layers" size={14} color="#ffffff" />
                <Text style={styles.bulkBtnText}>Bulk Operations{selRows.length ? ` (${selRows.length})` : ''}</Text>
              </TouchableOpacity>
              {selRows.length ? (
                <TouchableOpacity style={[styles.bulkBtn, { backgroundColor: '#64748b' }]} onPress={() => setSel({})}>
                  <Feather name="x" size={14} color="#ffffff" />
                  <Text style={styles.bulkBtnText}>Clear</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
          <LayoutSwitch value={layoutMode} onChange={setLayoutMode} compact={isMobile} />
        </View>
      </View>

      <View style={[styles.card, layoutMode === 'cards' ? { padding: 0, backgroundColor: 'transparent', borderWidth: 0, marginTop: 14 } : { padding: 0, marginTop: 14 }]}>
        <View style={[layoutMode === 'cards' && { borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden', marginBottom: 12, backgroundColor: '#ffffff' }]}>
          <ListPager
            isMobile={isMobile}
            loading={loading}
            total={total}
            shown={rows.length}
            page={page}
            pages={Math.max(1, Math.ceil(total / pageSize))}
            pageSize={pageSize}
            onPage={setPage}
            onPageSize={setPageSize}
            noun={total === 1 ? 'combo subscriber' : 'combo subscribers'}
          />
        </View>
        {layoutMode === 'cards' ? (
          rows.length === 0 ? empty : (
            <CardGrid>
              {rows.map((r) => {
                const st = statusPill(r);
                const left = daysLeft(r.internet_expiry);
                const tag = left === null ? null
                  : left < 0 ? { text: `Expired ${-left} day${left === -1 ? '' : 's'} ago`, tone: 'bad' }
                    : left === 0 ? { text: 'Expires today', tone: 'warn' }
                      : { text: `${left} day${left === 1 ? '' : 's'} left`, tone: left <= 3 ? 'warn' : 'ok' };
                const mobileNum = String(r.mobile || '').replace(/[^\d+]/g, '');
                return (
                  <SubscriberCard
                    key={r.internet_id}
                    title={r.username}
                    titleColor={COMBO}
                    subtitle={r.name}
                    accent={COMBO}
                    status={{ label: st.label, bg: st.bg, fg: st.fg }}
                    onOpen={r.cust_id ? () => open(r) : undefined}
                    onRecharge={r.cust_id ? () => { if (typeof window !== 'undefined') window.location.hash = `customers?sub_id=${encodeURIComponent(r.cust_id)}&open=int_${encodeURIComponent(r.internet_id)}&from=combo&recharge=int_${encodeURIComponent(r.internet_id)}`; } : undefined}
                    openLabel="View"
                    cells={[
                      { label: 'Combo', value: r.plan_name || r.combo_name, sub: r.sub_name || null },
                      { label: 'Valid till', value: r.internet_expiry ? formatApiDate(r.internet_expiry) : '—', tag },
                      { label: 'With', value: partsOf(r) || '—' },
                      !isOperator ? { label: 'Operator', value: r.operator, sub: r.operator_login || null } : { label: 'Mobile', value: r.mobile, valueColor: '#1d4ed8' },
                    ]}
                    actions={[
                      mobileNum ? { icon: 'phone', label: 'Call', color: '#2563eb', onPress: () => { if (typeof window !== 'undefined') window.location.href = `tel:${mobileNum}`; } } : null,
                    ]}
                  />
                );
              })}
            </CardGrid>
          )
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: isMobile ? (isOperator ? 980 : 1120) : '100%', flexGrow: 1 }}>
            {table}
          </ScrollView>
        )}
      </View>
      <BulkOperationsMenu
        visible={bulkMenu}
        count={selRows.length}
        canMigrate={false}
        canRenew={canBulk}
        canChangePackage={false}
        renewSub="Same combo, any duration"
        onClose={() => setBulkMenu(false)}
        onPick={() => { setBulkMenu(false); setBulkOn(true); }}
      />
      <BulkComboRechargeModal visible={bulkOn} rows={selRows} onClose={() => setBulkOn(false)} onDone={() => { setSel({}); setReload((n) => n + 1); }} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  bulkBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 8, backgroundColor: COMBO },
  bulkBtnText: { color: '#ffffff', fontSize: 12.5, fontWeight: '700' },
  card: { backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 14 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  searchInput: { flex: 1, minWidth: 0, fontSize: 13, color: COLORS.textMain, outlineStyle: 'none' },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: '#f1f5f9', marginRight: 6 },
  chipOn: { backgroundColor: COMBO },
  typeOn: { backgroundColor: '#ffedd5', borderWidth: 1, borderColor: '#fdba74' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  thRow: { backgroundColor: '#f8fafc', paddingVertical: 10 },
  th: { fontSize: 11, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { fontSize: 13, color: COLORS.textMain },
  sub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  link: { fontSize: 13, fontWeight: '700', color: COMBO, textDecorationLine: 'underline' },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12 },
  pillText: { fontSize: 10, fontWeight: '700' },
  empty: { padding: 20, fontSize: 13, color: '#64748b', textAlign: 'center' },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: '#fcfcfd', zIndex: 20 },
  resetBtn: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca' },
});

export default ComboSubscribersScreen;
