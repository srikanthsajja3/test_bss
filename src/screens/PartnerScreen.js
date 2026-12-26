import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
  Modal,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../constants/theme';
import { OneBssApi, decodeJwt, saveOriginalSession, switchSession } from '../services/oneBssApi';
import { PartnersTable, LevelBadge, levelLabelOf } from '../components/partners/PartnersTable';
import { PartnersBulkPage } from '../components/partners/PartnersBulkPage';
import { AddOperatorPage } from '../components/partners/AddOperatorPage';
import { PendingReviewPanel } from '../components/partners/PendingReviewPanel';
import { PartnerDevices } from '../components/partners/PartnerDevices';
import { OttPlansPage } from '../components/ott/OttPlansPage';
import { PlanCardList } from '../components/plans/PlanCardList';

/** wallet_balance (total) + wallet_mode + wallets from a wallet answer (getWallet / wallet_mode / credit). */
const walletFieldsFrom = (d) => {
  const out = { wallet_balance: Number(d.wallet_balance) };
  if (d.wallet_mode) out.wallet_mode = d.wallet_mode;
  if (Array.isArray(d.wallets)) out.wallets = d.wallets;
  return out;
};

const WALLET_COLORS = { Internet: '#059669', IPTV: '#7c3aed', OTT: '#0284c7' };

/**
 * Super admin: let the partner update its own details (name, company, mobile, email, region)
 * ONE time (partners.profile_edit_allowed). The partner's save closes it again.
 */
const ProfileEditAccessTile = ({ partner, onChanged }) => {
  const raw = partner?.profile_edit_allowed;
  const ready = raw !== undefined; // undefined = migrations/partner_profile_edit.sql not run yet
  const on = raw === 1 || raw === '1' || raw === true;
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (busy || !partner) return;
    setBusy(true);
    const res = await OneBssApi.setProfileEditAccess(partner.partner_id || partner.id, !on);
    setBusy(false);
    if (!res.ok || res.data?.success === false) {
      toast.error(res.data?.message || 'Could not change the details-edit access');
      return;
    }
    onChanged(on ? 0 : 1);
    toast.success(res.data?.message || (on ? 'One-time edit closed' : 'One-time edit opened'));
  };
  const updated = partner?.profile_updated_at ? String(partner.profile_updated_at).slice(0, 16) : '';
  const hint = !ready ? 'Run the partner_profile_edit migration' : on ? 'Open · partner can edit once' : updated ? `Last updated by partner ${updated}` : 'Closed · tap to allow once';
  return (
    <TouchableOpacity style={styles.pdTile} onPress={toggle} disabled={busy || !ready} accessibilityRole="switch" accessibilityState={{ checked: on }}>
      <View style={[styles.pdTileIcon, { backgroundColor: on ? '#16a34a18' : '#94a3b818' }]}>
        <Feather name="user-check" size={16} color={on ? '#16a34a' : '#64748b'} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.pdTileLabel}>One-time Details Edit</Text>
        <Text style={styles.pdTileHint} numberOfLines={1}>{hint}</Text>
      </View>
      {busy ? (
        <ActivityIndicator size="small" color="#16a34a" />
      ) : (
        <View style={{ width: 38, height: 22, borderRadius: 11, padding: 2, backgroundColor: on ? '#16a34a' : '#cbd5e1', alignItems: on ? 'flex-end' : 'flex-start', opacity: ready ? 1 : 0.5 }}>
          <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: '#ffffff' }} />
        </View>
      )}
    </TouchableOpacity>
  );
};

/**
 * Operator setting: must an internet account be Aadhaar-verified before Recharge / Renewal /
 * Combo? (partners.aadhaar_required_for_recharge, default on). When off, recharges go through and
 * the Verify Aadhaar button stays on the customer's card.
 */
/**
 * Operator setting: may the operator change a customer's mobile number (customer page > Change)?
 * partners.mobile_change_allowed, default off. Super admin, or the operator's Super Distributor.
 */
const MobileChangeTile = ({ partner }) => {
  const pid = partner?.partner_id || partner?.id;
  const [st, setSt] = useState(null); // { allowed, can_edit } | { error }
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setSt(null);
    OneBssApi.getMobileChangeSetting(pid).then((res) => {
      if (!live) return;
      setSt(res.ok && res.data?.success ? { allowed: !!Number(res.data.allowed), can_edit: !!res.data.can_edit } : { error: res.data?.message || 'Not available' });
    });
    return () => { live = false; };
  }, [pid]);
  const on = !!st?.allowed;
  const toggle = async () => {
    if (busy || !st || st.error || !st.can_edit) return;
    setBusy(true);
    const res = await OneBssApi.setMobileChangeSetting([pid], !on);
    setBusy(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not change the setting'); return; }
    setSt((x) => ({ ...x, allowed: !on }));
    toast.success(!on ? 'This operator can now change customer mobile numbers' : 'Mobile number change is off for this operator');
  };
  return (
    <TouchableOpacity style={styles.pdTile} onPress={toggle} disabled={busy || !st || !!st.error || !st.can_edit} accessibilityRole="switch" accessibilityState={{ checked: on }}>
      <View style={[styles.pdTileIcon, { backgroundColor: on ? '#05966918' : '#94a3b818' }]}>
        <Feather name="smartphone" size={16} color={on ? '#059669' : '#64748b'} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.pdTileLabel}>Mobile Number Change</Text>
        <Text style={styles.pdTileHint} numberOfLines={1}>{!st ? 'Loading…' : st.error ? st.error : on ? 'Allowed on customer page' : 'Off'}</Text>
      </View>
      {busy || !st ? (
        <ActivityIndicator size="small" color="#059669" />
      ) : st.error ? null : (
        <View style={{ width: 38, height: 22, borderRadius: 11, padding: 2, backgroundColor: on ? '#059669' : '#cbd5e1', alignItems: on ? 'flex-end' : 'flex-start', opacity: st.can_edit ? 1 : 0.5 }}>
          <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: '#ffffff' }} />
        </View>
      )}
    </TouchableOpacity>
  );
};

// IPTV grace period (Refresh / Retrack): fewer days left than this = the next month is renewed
// first and both go together. Not set here = the one above (super distributor), else 5. Min 3.
const GraceDaysTile = ({ partner }) => {
  const pid = partner?.partner_id;
  const [st, setSt] = useState(null);
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setSt(null);
    OneBssApi.getIptvGraceDays(pid).then((res) => {
      if (!live) return;
      if (res.ok && res.data?.success) { setSt(res.data); setVal(String(res.data.grace_days)); } else setSt({ error: res.data?.message || 'Not available' });
    });
    return () => { live = false; };
  }, [pid]);
  const save = async () => {
    const n = parseInt(val, 10);
    if (!(n >= (st?.min || 3) && n <= 30)) { toast.warning(`Between ${st?.min || 3} and 30 days`); return; }
    setBusy(true);
    const res = await OneBssApi.saveIptvGraceDays(n, pid);
    setBusy(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not save'); return; }
    setSt((x) => ({ ...x, grace_days: n, own: n, is_default: false }));
    toast.success(res.data?.message || 'Saved');
  };
  const changed = st && !st.error && String(st.grace_days) !== String(val);
  return (
    <View style={styles.pdTile}>
      <View style={[styles.pdTileIcon, { backgroundColor: '#7c3aed18' }]}>
        <Feather name="clock" size={16} color="#7c3aed" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.pdTileLabel}>IPTV Grace Period</Text>
        <Text style={styles.pdTileHint} numberOfLines={1}>
          {!st ? 'Loading…' : st.error ? st.error : st.own ? 'Days · Refresh / Retrack' : 'Days · from the level above (default 5)'}
        </Text>
      </View>
      {st && !st.error ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TextInput value={val} onChangeText={(v) => setVal(v.replace(/[^0-9]/g, '').slice(0, 2))} keyboardType="number-pad"
            style={{ width: 46, height: 30, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, textAlign: 'center', fontSize: 13, fontWeight: '700', color: '#0f172a', backgroundColor: '#ffffff' }} />
          {changed ? (
            <TouchableOpacity onPress={save} disabled={busy} style={{ height: 30, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#7c3aed', justifyContent: 'center' }}>
              {busy ? <ActivityIndicator size="small" color="#ffffff" /> : <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '800' }}>Save</Text>}
            </TouchableOpacity>
          ) : null}
        </View>
      ) : <ActivityIndicator size="small" color="#7c3aed" />}
    </View>
  );
};

const AadhaarForRechargeTile = ({ partner, onChanged }) => {
  const raw = partner?.aadhaar_required_for_recharge;
  const on = !(raw === 0 || raw === '0' || raw === false);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (busy || !partner) return;
    const next = on ? 0 : 1;
    setBusy(true);
    const res = await OneBssApi.updatePartner(partner.partner_id || partner.id, { aadhaar_required_for_recharge: next });
    setBusy(false);
    if (!res.ok || res.data?.success === false) {
      toast.error(res.data?.message || 'Could not change the Aadhaar setting');
      return;
    }
    onChanged(next);
    toast.success(next ? 'Aadhaar verification is now required before recharge' : 'Recharge is now allowed without Aadhaar verification');
  };
  return (
    <TouchableOpacity style={styles.pdTile} onPress={toggle} disabled={busy} accessibilityRole="switch" accessibilityState={{ checked: on }}>
      <View style={[styles.pdTileIcon, { backgroundColor: on ? '#2563eb18' : '#94a3b818' }]}>
        <Feather name={on ? 'shield' : 'shield-off'} size={16} color={on ? '#2563eb' : '#64748b'} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.pdTileLabel}>Aadhaar for Recharge</Text>
        <Text style={styles.pdTileHint} numberOfLines={1}>{on ? 'Required before recharge' : 'Not required · Verify still shown'}</Text>
      </View>
      {busy ? (
        <ActivityIndicator size="small" color="#2563eb" />
      ) : (
        <View style={{ width: 38, height: 22, borderRadius: 11, padding: 2, backgroundColor: on ? '#2563eb' : '#cbd5e1', alignItems: on ? 'flex-end' : 'flex-start' }}>
          <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: '#ffffff' }} />
        </View>
      )}
    </TouchableOpacity>
  );
};
import { PlanPriceTable } from '../components/plans/PlanPriceTable';
import { OperatorPlansView } from '../components/plans/OperatorPlansView';
import { CreateAccountModal } from '../components/CreateAccountModal';
import { PartnerMoveModal } from '../components/partners/PartnerMoveModal';
import { RadiusBranchesModal, radiusBranchCount } from '../components/partners/RadiusBranchesModal';
import { PgGatewaysModal, pgGatewaysHint } from '../components/partners/PgGatewaysModal';
import { OperatorSplitModal } from '../components/partners/EasebuzzSplit';
import { BillCycleTile } from '../components/partners/BillCycleTile';
import { ProviderWalletSyncPanel } from '../components/ProviderWalletSyncPanel';
import { can, canAny, canBulk, canAnyBulk, tabAllowed, packagesHome } from '../services/staffAccess';
import { SearchSelect } from '../components/internet/shared';
import { comboPlanKey, comboPlanName, comboDurationLabel } from '../components/combo/comboGroups';
import { ComboPlanBuilderPage } from '../components/combo/ComboPlanBuilderPage';
import { IptvChannelsModal } from '../components/iptv/IptvChannelsModal';
import { toast } from '../components/toast/toast';

// IPTV months a combo carries: its internet plan's validity in 30-day months (3 / 6 / 12-month combos)
const comboMonthsOf = (internetValidityDays) => Math.max(1, Math.round(Number(internetValidityDays || 30) / 30));

const flattenComboOptions = (options) => {
  const inetList = [];
  if (options?.internet && Array.isArray(options.internet)) {
    options.internet.forEach((p) => {
      const planName = p.plan_name || `Plan #${p.plan_id}`;
      if (Array.isArray(p.subplans) && p.subplans.length > 0) {
        p.subplans.forEach((s) => {
          const subName = s.sub_plan_name || s.name || '';
          const validity = s.validity || s.validity_days || 30;
          inetList.push({
            sub_plan_id: s.sub_plan_id || s.id,
            display_name: `${planName}${subName ? ' - ' + subName : ''} (${validity} Days) - ₹${s.price || 0}`,
            plan_name: planName,
            sub_plan_name: subName,
            price: Number(s.price || 0),
            validity: validity,
          });
        });
      } else {
        inetList.push({
          sub_plan_id: p.sub_plan_id || p.plan_id || p.id,
          display_name: `${planName} - ₹${p.price || 0}`,
          plan_name: planName,
          sub_plan_name: '',
          price: Number(p.price || 0),
          validity: p.validity || 30,
        });
      }
    });
  }

  const iptvList = [];
  if (options?.iptv && Array.isArray(options.iptv)) {
    options.iptv.forEach((p) => {
      const planName = p.plan_name || `IPTV Pack #${p.plan_id}`;
      if (Array.isArray(p.subplans) && p.subplans.length > 0) {
        p.subplans.forEach((s) => {
          const subName = s.sub_plan_name || s.name || '';
          const validity = s.validity_days || s.validity || 30;
          // FTA goes with every DPO: price shown and used = DPO + FTA per month
          const fta = Number(s.fta_price || 0);
          const withFta = s.price_with_fta !== undefined && s.price_with_fta !== null ? Number(s.price_with_fta) : Number(s.price || 0) + fta;
          const ftaNote = options?.fta_in_dpo_price ? ' (DPO + FTA)' : fta ? ` (DPO ₹${Number(s.price || 0).toFixed(2)} + FTA ₹${fta.toFixed(2)})` : '';
          iptvList.push({
            sub_plan_id: s.sub_plan_id || s.id,
            display_name: `${planName}${subName ? ' - ' + subName : ''} (${validity} Days) - ₹${withFta.toFixed(2)}${ftaNote}`,
            fta_in_dpo: !!options?.fta_in_dpo_price,
            plan_name: planName,
            sub_plan_name: subName,
            dpo_price: Number(s.price || 0),
            fta_price: fta,
            price: withFta,
            validity: validity,
          });
        });
      } else {
        iptvList.push({
          sub_plan_id: p.sub_plan_id || p.plan_id || p.id,
          display_name: `${planName} - ₹${p.price || 0}`,
          plan_name: planName,
          sub_plan_name: '',
          price: Number(p.price || 0),
          validity: p.validity || 30,
        });
      }
    });
  }

  // OTT packages (Internet + OTT combos): one entry per package + duration
  const ottList = [];
  (Array.isArray(options?.ott) ? options.ott : []).forEach((p) => {
    (Array.isArray(p.subplans) ? p.subplans : []).forEach((s) => {
      ottList.push({
        sub_plan_id: s.sub_plan_id,
        display_name: `${p.plan_name} - ${s.duration} (${s.validity_days} Days) - ₹${Number(s.price || 0).toFixed(2)}`,
        plan_name: `${p.plan_name} ${s.duration}`,
        sub_plan_name: s.duration,
        price: Number(s.price || 0),
        validity: s.validity_days,
      });
    });
  });

  return { inetList, iptvList, ottList };
};

// Partners page filters. chip = shown as a button; 'admin' (every admin level) comes from the
// dashboard's "Total admins" card. level: admin_level from partner.php (hierarchy.php).
const PARTNER_FILTERS = [
  { key: 'l1', label: 'Super Distributors', role: 'admin', level: 1, chip: true },
  { key: 'l2', label: 'Distributors', role: 'admin', level: 2, chip: true },
  { key: 'l3', label: 'Sub Distributors', role: 'admin', level: 3, chip: true },
  { key: 'operator', label: 'Operators', role: 'operator', chip: true },
  { key: '', label: 'All', chip: true },
  { key: 'admin', label: 'Admins', role: 'admin' },
];

/** partner_id -> its direct children (admins first, then by name), from a full partner list. */
const childrenMapOf = (list) => {
  const m = {};
  (list || []).forEach((p) => {
    const parent = String(p.created_by ?? '');
    if (!parent || parent === String(p.partner_id)) return;
    (m[parent] = m[parent] || []).push(p);
  });
  const adm = (p) => (String(p.account_role || '').toLowerCase() === 'admin' ? 0 : 1);
  Object.values(m).forEach((l) => l.sort((a, b) => adm(a) - adm(b) || String(a.company_name || a.partner_name || '').localeCompare(String(b.company_name || b.partner_name || ''))));
  return m;
};

/** The ids of $roots and everything below them. */
const subtreeIds = (roots, kids) => {
  const out = new Set();
  const walk = (id) => { if (out.has(id)) return; out.add(id); (kids[id] || []).forEach((c) => walk(String(c.partner_id))); };
  roots.forEach((r) => walk(String(r.partner_id)));
  return out;
};

export const PartnerScreen = ({ onOpenCreate, initialCreateRole, user, initialRoleFilter, refreshSignal = 0 }) => {
  const [detailReloadKey, setDetailReloadKey] = useState(0);
  const isSuperAdminUser = String(user?.role || '').toLowerCase().replace(/[\s_-]+/g, '') === 'superadmin';
  const [walletSyncSignal, setWalletSyncSignal] = useState(0);
  const isAdminUser = String(user?.role || '').toLowerCase().replace(/[\s_-]+/g, '') === 'admin';
  // Admins (super distributor / distributor / sub distributor) are VIEW-ONLY: no add, edit,
  // wallet change, plan change or recharge. The backend refuses it too (auth_middleware.php).
  const readOnly = !isSuperAdminUser;
  // An admin may switch into a partner below it only while the super admin drives the session.
  // super admin, and every admin level (Super Distributor / Distributor / Sub Distributor) for the
  // partners below it - its own login too, not only a session the super admin opened
  const canImpersonate = (isSuperAdminUser || isAdminUser) && can(user, 'partners.login_as');
  // staff login: what its role allows on this page (a partner login: everything)
  const pAdd = can(user, 'partners.list', 'add');
  // operators are created through RADIUS (partner + branch) by every level, then reviewed
  const canCreateOperator = (isSuperAdminUser || isAdminUser) && can(user, 'partners.operator_create');
  // Add Operator page: false, or { parentId } (null = the default parent)
  const [addOperatorOpen, setAddOperatorOpenState] = useState(false);
  const setAddOperatorOpen = (v, parentId = null) => {
    setAddOperatorOpenState(v ? { parentId } : false);
    if (typeof window !== 'undefined') {
      const pId = selectedPartner?.partner_id || selectedPartner?.id;
      if (v) window.location.hash = `partners?${pId ? `partner_id=${pId}&` : ''}action=add_operator${parentId ? `&under=${parentId}` : ''}`;
      else if (String(window.location.hash).includes('action=add_operator')) window.location.hash = pId ? `partners?partner_id=${pId}` : 'partners';
    }
  };
  const [reviewSignal, setReviewSignal] = useState(0);
  // Plans & Setup tiles: one width for all, so every row lines up (columns from the grid's width)
  const [tileW, setTileW] = useState(0);
  const onTileGridLayout = (e) => {
    const W = e?.nativeEvent?.layout?.width || 0;
    if (!W) return;
    const cols = Math.max(1, Math.floor((W + 10) / 250));
    const w = Math.floor((W - 10 * (cols - 1)) / cols);
    if (Math.abs(w - tileW) > 1) setTileW(w);
  };
  const tileFix = tileW ? { flexGrow: 0, flexShrink: 0, flexBasis: tileW, width: tileW } : null;

  const pEdit = can(user, 'partners.list', 'edit');
  // a staff role with Bulk Operations switches but not "Partners: view" sees only the bulk page
  const bulkOnly = !can(user, 'partners.list', 'view') && canAnyBulk(user);
  const pWalletCredit = can(user, 'partners.wallet_credit');
  const pWalletDebit = can(user, 'partners.wallet_debit');
  const pWallet = pWalletCredit || pWalletDebit;
  const pWalletType = can(user, 'partners.wallet_type');
  const pPlans = canAny(user, [['partners.plans'], ['partners.branches'], ['partners.kyc'], ['pg.assign', 'view']]);
  const pPlanMap = can(user, 'partners.plans');
  const pBranches = can(user, 'partners.branches');
  const pKyc = can(user, 'partners.kyc');
  // operator setting "Mobile number change": the super admin, or a Super Distributor for its operators
  const pMobileChange = can(user, 'partners.mobile_change') && (isSuperAdminUser || !!(user?.is_top ?? decodeJwt(user?.token || '')?.is_top));
  // gateway accounts per wallet: the super admin, and a Super Distributor for its own operators
  const pGateways = can(user, 'pg.assign', 'view') && (isSuperAdminUser || !!(user?.is_top ?? decodeJwt(user?.token || '')?.is_top));
  const pGatewaysEdit = can(user, 'pg.assign', 'edit');
  // operator bill cycle (dates, entire month / pro-rated): the super admin, and a Super Distributor
  const pBillCycle = can(user, 'partners.bill_cycle') && (isSuperAdminUser || !!(user?.is_top ?? decodeJwt(user?.token || '')?.is_top));
  const pChangeRole = can(user, 'partners.change_role');
  const pPass = can(user, 'partners.password');
  const pMove = can(user, 'partners.move');
  // customer counts on the partner page (staff: "Partner customer counts")
  const pCounts = can(user, 'partners.counts');
  // combo plans: staff get only the actions their role has (combo.plans view / add / edit / delete)
  const cAdd = can(user, 'combo.plans', 'add');
  const cEdit = can(user, 'combo.plans', 'edit');
  const cDel = can(user, 'combo.plans', 'delete');
  // Admin page: the partners that admin created (same table as the main page)
  const [adminChildren, setAdminChildren] = useState([]);
  const [loadingAdminChildren, setLoadingAdminChildren] = useState(false);
  // Drill-down trail: the partner pages we came through (Partners › SD › D › ...), so Back
  // returns one level instead of jumping to the main list.
  const [partnerTrail, setPartnerTrail] = useState([]);
  const [createParentId, setCreateParentId] = useState(null);
  // Hierarchy margins on an operator's packages (super admin, on the operator's plan pages):
  // operator price = super admin price + the margin of each admin above the operator.
  const [inetAdminChain, setInetAdminChain] = useState([]);
  const [inetMargins, setInetMargins] = useState({}); // { subPlanId: { adminId: '20' } }
  const [iptvAdminChain, setIptvAdminChain] = useState([]);
  const [iptvMargins, setIptvMargins] = useState({});
  const [iptvFtaInDpo, setIptvFtaInDpo] = useState(false);
  const [bulkMargins, setBulkMargins] = useState({}); // { adminId: '10' } — "apply to all selected"
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  const [partners, setPartners] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [allPartnersList, setAllPartnersList] = useState(null); // every partner below this login (search on level All)
  const [loadingAll, setLoadingAll] = useState(false);
  const [searchWallets, setSearchWallets] = useState({});
  // Level filter: '' = All (the caller's own level, opened as a tree); any other filter lists
  // EVERY partner of that level below the caller, whatever its parent, with a Parent filter.
  // 'admin' (all admin levels) is still accepted from the dashboard's "Total admins" link.
  // the super admin opens on its Super Distributors; an admin on its own level (All, as a tree)
  const defaultRole = isSuperAdminUser ? 'l1' : '';
  const [selectedRole, setSelectedRole] = useState(initialRoleFilter || defaultRole);
  const [parentFilter, setParentFilter] = useState(''); // '' = every parent
  const [parentOptions, setParentOptions] = useState([]); // admins that can be a parent
  const [myLevel, setMyLevel] = useState(null); // an admin's own level (1-3); null = super admin

  React.useEffect(() => {
    setSelectedRole(initialRoleFilter || defaultRole);
  }, [initialRoleFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { setParentFilter(''); }, [selectedRole]);
  const [selectedPartner, setSelectedPartner] = useState(null);
  const [partnerBoxStats, setPartnerBoxStats] = useState(null);
  const [partnerBoxOnus, setPartnerBoxOnus] = useState([]);
  const [partnerBoxCustMap, setPartnerBoxCustMap] = useState({});
  const [partnerBoxFilter, setPartnerBoxFilter] = useState(null);
  const [showAllocateBoxModal, setShowAllocateBoxModal] = useState(false);
  const [allocUnassignedOnus, setAllocUnassignedOnus] = useState([]);
  const [allocSelectedIds, setAllocSelectedIds] = useState([]);
  const [allocLoading, setAllocLoading] = useState(false);
  const [allocPlanType, setAllocPlanType] = useState('combo');
  const [allocPlanId, setAllocPlanId] = useState('');
  const [allocPlans, setAllocPlans] = useState({ combo: [], internet: [], iptv: [] });
  const [allocPartnerWarranty, setAllocPartnerWarranty] = useState('12');
  const [allocCustWarranty, setAllocCustWarranty] = useState('12');
  const [allocCount, setAllocCount] = useState('1');
  const [allocPlanSearch, setAllocPlanSearch] = useState('');
  const [allocNotes, setAllocNotes] = useState('');
  const [allocSubmitting, setAllocSubmitting] = useState(false);
  const [showRetrieveBoxModal, setShowRetrieveBoxModal] = useState(false);
  const [retrieveSelectedIds, setRetrieveSelectedIds] = useState([]);
  const [retrieveNotes, setRetrieveNotes] = useState('');
  const [retrieveSubmitting, setRetrieveSubmitting] = useState(false);
  const [comboChannels, setComboChannels] = useState(null); // a combo's DPO whose channels (+ FTA) are shown
  const [plansPanel, setPlansPanel] = useState(null); // admins: the Plans & Setup tile opened below
  useEffect(() => { setPlansPanel(null); }, [selectedPartner?.partner_id]);
  // Partners › Bulk operations page (#partners?bulk=1): every sync / import / setting for many partners
  const [showBulkPage, setShowBulkPage] = useState(() => typeof window !== 'undefined' && /[?&]bulk=1/.test(window.location.hash || ''));
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onHash = () => setShowBulkPage(/[?&]bulk=1/.test(window.location.hash || ''));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const openBulkPage = (on) => {
    setShowBulkPage(on);
    if (typeof window !== 'undefined') {
      try { window.history.replaceState(null, '', on ? '#partners?bulk=1' : '#partners'); } catch (e) { /* ignore */ }
    }
  };
  const [partner, setPartner] = useState(null);
  const [loadingPartner, setLoadingPartner] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createRole, setCreateRole] = useState('admin');

  // Full Screen Action States
  const [editingPartner, setEditingPartner] = useState(null);
  const [editForm, setEditForm] = useState({});

  const [walletPartner, setWalletPartner] = useState(null);
  const [topupAmount, setTopupAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [walletEdit, setWalletEdit] = useState(null); // { txn, mode, note, busy } - change a manual entry
  const [walletTransactions, setWalletTransactions] = useState([]);
  const [loadingWalletTxns, setLoadingWalletTxns] = useState(false);
  const [walletRemark, setWalletRemark] = useState('');

  const [internetPlansPartner, setInternetPlansPartner] = useState(null);
  const [internetPlans, setInternetPlans] = useState([]);
  const [loadingInternetPlans, setLoadingInternetPlans] = useState(false);
  const [searchInetPlan, setSearchInetPlan] = useState('');
  const [selectedSubPlanIds, setSelectedSubPlanIds] = useState([]);
  const [customPrices, setCustomPrices] = useState({});
  const [expandedPlanIds, setExpandedPlanIds] = useState([]);
  const [savingPlanMapping, setSavingPlanMapping] = useState(false);

  const [iptvPlansPartner, setIptvPlansPartner] = useState(null);
  const [ottPlansPartner, setOttPlansPartner] = useState(null);
  const [iptvPlans, setIptvPlans] = useState([]);
  const [loadingIptvPlans, setLoadingIptvPlans] = useState(false);
  const [searchIptvPlan, setSearchIptvPlan] = useState('');
  const [iptvTypeFilter, setIptvTypeFilter] = useState('');
  const [selectedIptvPlanIds, setSelectedIptvPlanIds] = useState([]);
  const [customIptvPrices, setCustomIptvPrices] = useState({});
  const [savingIptvMapping, setSavingIptvMapping] = useState(false);
  const [isAssignIptvModalOpen, setIsAssignIptvModalOpen] = useState(false);

  const [deleteConfirmPartner, setDeleteConfirmPartner] = useState(null);
  const [resetPartnerModal, setResetPartnerModal] = useState(null);
  const [partnerNewPass, setPartnerNewPass] = useState('');
  const [showPartnerPass, setShowPartnerPass] = useState(false);
  const [resettingPartnerPass, setResettingPartnerPass] = useState(false);
  const [impersonatingId, setImpersonatingId] = useState(null);
  const [syncingIptvId, setSyncingIptvId] = useState(null);
  const [syncingInetId, setSyncingInetId] = useState(null);
  const [syncingOttId, setSyncingOttId] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Batch 2 Action States
  const [walletAction, setWalletAction] = useState('credit'); // 'credit' | 'debit'
  // separate Internet / IPTV / OTT wallets: which one the credit / debit goes to
  const [walletTarget, setWalletTarget] = useState('');
  const [walletModeBusy, setWalletModeBusy] = useState(false);
  const [confirmStatusPartner, setConfirmStatusPartner] = useState(null);
  // hierarchy changes (super admin): { partner, mode: 'role' | 'move' }, and customer migration
  const [moveReq, setMoveReq] = useState(null);
  const [radiusBranchPartner, setRadiusBranchPartner] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [kycPartner, setKycPartner] = useState(null);
  const [pgGatewaysPartner, setPgGatewaysPartner] = useState(null);
  // Easebuzz split of the open operator: shown as its own tile when a wallet top-up uses Easebuzz
  const [ebSplitAcc, setEbSplitAcc] = useState(null); // { pid, account } | null
  const [ebSplitOpen, setEbSplitOpen] = useState(null);
  const [initialKycProviders, setInitialKycProviders] = useState([]);
  const [assignedKycProviders, setAssignedKycProviders] = useState([]);
  const [loadingKycProviders, setLoadingKycProviders] = useState(false);
  const [savingKycProviders, setSavingKycProviders] = useState(false);
  const [customProviderInput, setCustomProviderInput] = useState('');

  // Assign Branches Action States
  const [branchPartner, setBranchPartner] = useState(null);
  // New operator set-up, one step after the other: payment gateways -> KYC providers -> IPTV branches
  const [setupFlow, setSetupFlow] = useState(null); // { partner, step: 'pg' | 'kyc' | 'iptv' }
  const SETUP_STEPS = { pg: 'Step 1 of 3', kyc: 'Step 2 of 3', iptv: 'Step 3 of 3' };
  const setupStepLabel = (step) => (setupFlow && setupFlow.step === step ? `${SETUP_STEPS[step]} · new operator` : null);
  const [availableBranches, setAvailableBranches] = useState([]);
  const [selectedBranchIds, setSelectedBranchIds] = useState([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [savingBranches, setSavingBranches] = useState(false);
  const [syncingBranches, setSyncingBranches] = useState(false);
  const [pioneerKey, setPioneerKey] = useState('');
  // Assign IPTV Branches: who the key belongs to (Pioneer getcompanyinfo, nothing saved) + the
  // IPTV operator id; a new key / operator id is saved with "Save & fetch branches"
  const [iptvKeyInfo, setIptvKeyInfo] = useState(null); // { loading } | preview answer | { error }
  const [iptvOpId, setIptvOpId] = useState('');
  const [iptvOpsAll, setIptvOpsAll] = useState(false); // the key's other IPTV operators: shown only on "Change"
  const [iptvOpsQ, setIptvOpsQ] = useState('');

  // Combo Plans States
  const [comboPlansPartner, setComboPlansPartner] = useState(null);
  const [comboPlans, setComboPlans] = useState([]);
  const [comboPlanGroups, setComboPlanGroups] = useState([]); // combo Plans (their Sub plans = comboPlans)
  const [comboGroupsReady, setComboGroupsReady] = useState(false);
  const [loadingComboPlans, setLoadingComboPlans] = useState(false);
  const [searchComboPlan, setSearchComboPlan] = useState('');
  const [comboTypeFilter, setComboTypeFilter] = useState('all'); // all | iptv | ott | iptv_ott
  const [isComboModalOpen, setIsComboModalOpen] = useState(false);
  const [editingComboPlan, setEditingComboPlan] = useState(null);
  const [comboPlanOptions, setComboPlanOptions] = useState({ internet: [], iptv: [] });
  const [loadingComboOptions, setLoadingComboOptions] = useState(false);
  const [comboForm, setComboForm] = useState({
    combo_name: '',
    isub_plan_id: '',
    iptvsub_plan_id: '',
    price: '',
    is_active: true,
  });
  const [savingCombo, setSavingCombo] = useState(false);
  const [expandedIptvIds, setExpandedIptvIds] = useState([]);
  const [comboAdminChain, setComboAdminChain] = useState([]);
  const [comboBuilderOpen, setComboBuilderOpen] = useState(false); // New Plan: the Plan + all its Sub plans
  const [deletingComboId, setDeletingComboId] = useState(null);

  // Opening an ADMIN: list the partners it created (its distributors / operators).
  useEffect(() => {
    const pid = selectedPartner?.partner_id;
    const isAdminPartner = String(selectedPartner?.account_role || '').toLowerCase() === 'admin';
    if (!pid || !isAdminPartner) {
      setAdminChildren([]);
      return;
    }
    setLoadingAdminChildren(true);
    OneBssApi.getPartnersCreatedBy(pid)
      .then((res) => setAdminChildren(res.ok && Array.isArray(res.data) ? res.data : []))
      .catch(() => setAdminChildren([]))
      .finally(() => setLoadingAdminChildren(false));
  }, [selectedPartner?.partner_id, selectedPartner?.account_role, detailReloadKey]);

  const refreshPartnerBoxes = (pid) => {
    if (!pid) return;
    OneBssApi.getInventoryStats(pid)
      .then((sRes) => {
        if (sRes.ok && sRes.data?.stats) setPartnerBoxStats(sRes.data.stats);
      })
      .catch(() => {});
    OneBssApi.getInventoryOnus({ partner_id: pid, limit: 500 })
      .then((oRes) => {
        if (oRes.ok && oRes.data) {
          const list = Array.isArray(oRes.data.onus) ? oRes.data.onus : Array.isArray(oRes.data.data) ? oRes.data.data : [];
          setPartnerBoxOnus(list);
        }
      })
      .catch(() => {});
  };

  const openAllocateBoxModal = () => {
    setShowAllocateBoxModal(true);
    setAllocCount('1');
    setAllocPlanSearch('');
    setAllocNotes('');
    setAllocPlanId('');
    setAllocPartnerWarranty('12');
    setAllocCustWarranty('12');
    setAllocLoading(true);
    const holderPid = isSuperAdminUser ? 0 : user?.partner_id || 0;
    const planPid = selectedPartner?.partner_id || user?.partner_id || 1111;
    Promise.all([
      OneBssApi.getInventoryOnus({ partner_id: holderPid, status: 'configured', limit: 500 }).catch(() => ({ ok: false })),
      OneBssApi.getComboPlans(planPid).catch(() => ({ ok: false })),
      OneBssApi.getInternetPlans(planPid).catch(() => ({ ok: false })),
      OneBssApi.getIptvPlans(planPid).catch(() => ({ ok: false })),
    ])
      .then(([oRes, cRes, iRes, tvRes]) => {
        const list = oRes?.ok && oRes.data ? (Array.isArray(oRes.data.onus) ? oRes.data.onus : oRes.data.data || []) : [];
        setAllocUnassignedOnus(list.filter((o) => o.status === 'configured'));
        const toArr = (r) => {
          if (!r?.ok || !r.data) return [];
          if (Array.isArray(r.data)) return r.data;
          if (Array.isArray(r.data.data) && r.data.data.length > 0) return r.data.data;
          if (Array.isArray(r.data.plans) && r.data.plans.length > 0) return r.data.plans;
          if (Array.isArray(r.data.combos) && r.data.combos.length > 0) return r.data.combos;
          return [];
        };
        setAllocPlans({ combo: toArr(cRes), internet: toArr(iRes), iptv: toArr(tvRes) });
      })
      .finally(() => setAllocLoading(false));
  };

  const submitAllocateBoxes = async () => {
    const countNum = parseInt(allocCount, 10) || 0;
    if (!selectedPartner?.partner_id || countNum <= 0) {
      toast.warn('Please enter a valid number of boxes to transfer.');
      return;
    }
    if (countNum > allocUnassignedOnus.length) {
      toast.warn(`Only ${allocUnassignedOnus.length} configured box(es) available.`);
      return;
    }
    const idsToTransfer = allocUnassignedOnus.slice(0, countNum).map((b) => b.id);
    setAllocSubmitting(true);
    try {
      let planType = null;
      let planIdNum = null;
      let planName = null;
      if (allocPlanId && allocPlanId.includes(':')) {
        const [pType, pId] = allocPlanId.split(':');
        const list = allocPlans[pType] || [];
        const matched = list.find(
          (pl) => String(pl.combo_id || pl.sub_plan_id || pl.plan_id || pl.pack_id || pl.id || '') === String(pId)
        );
        planType = pType;
        planIdNum = Number(pId) || null;
        planName = matched
          ? matched.combo_name || matched.group_name || matched.sub_plan_name || matched.plan_name || matched.pack_name || matched.name || matched.title || ''
          : '';
      }
      const res = await OneBssApi.assignInventoryOnu(
        idsToTransfer,
        selectedPartner.partner_id,
        allocNotes.trim(),
        {
          plan_type: planType,
          plan_id: planIdNum,
          plan_name: planName || null,
          partner_warranty_months: allocPartnerWarranty !== '' ? Number(allocPartnerWarranty) : null,
          customer_warranty_months: allocCustWarranty !== '' ? Number(allocCustWarranty) : null,
        }
      );
      if (res.ok) {
        toast.success(res.data?.message || `${countNum} box(es) allocated to partner.`);
        setShowAllocateBoxModal(false);
        refreshPartnerBoxes(selectedPartner.partner_id);
      } else {
        toast.error(res.data?.message || 'Failed to allocate boxes');
      }
    } catch (_) {
      toast.error('Network error allocating boxes');
    } finally {
      setAllocSubmitting(false);
    }
  };

  const openRetrieveBoxModal = (inactiveBoxes) => {
    setRetrieveSelectedIds(inactiveBoxes.map((b) => b.id));
    setRetrieveNotes('Retrieved inactive / unused boxes');
    setShowRetrieveBoxModal(true);
  };

  const submitRetrieveBoxes = async () => {
    if (!selectedPartner?.partner_id || retrieveSelectedIds.length === 0) {
      toast.warn('Select at least one box to retrieve.');
      return;
    }
    setRetrieveSubmitting(true);
    try {
      const targetReturnPid = isSuperAdminUser ? 0 : user?.partner_id || 0;
      const assignedSelected = partnerBoxOnus.filter(
        (b) => retrieveSelectedIds.includes(b.id) && b.status === 'assigned'
      );
      for (const b of assignedSelected) {
        await OneBssApi.updateInventoryOnu(b.id, { status: 'in_stock', user_id: null }).catch(() => {});
      }
      const res = await OneBssApi.assignInventoryOnu(
        retrieveSelectedIds,
        targetReturnPid,
        retrieveNotes.trim() || 'Retrieved inactive boxes'
      );
      if (res.ok) {
        toast.success(res.data?.message || 'Boxes retrieved back to stock.');
        setShowRetrieveBoxModal(false);
        refreshPartnerBoxes(selectedPartner.partner_id);
      } else {
        toast.error(res.data?.message || 'Failed to retrieve boxes');
      }
    } catch (_) {
      toast.error('Network error retrieving boxes');
    } finally {
      setRetrieveSubmitting(false);
    }
  };

  useEffect(() => {
    setShowAllocateBoxModal(false);
    setShowRetrieveBoxModal(false);
    if (selectedPartner?.partner_id) {
      setPartnerBoxStats(null);
      setPartnerBoxOnus([]);
      setPartnerBoxCustMap({});
      setPartnerBoxFilter(null);
      OneBssApi.getInventoryStats(selectedPartner.partner_id)
        .then((sRes) => {
          if (sRes.ok && sRes.data?.stats) setPartnerBoxStats(sRes.data.stats);
        })
        .catch(() => {});
      OneBssApi.getInventoryOnus({ partner_id: selectedPartner.partner_id, limit: 500 })
        .then((oRes) => {
          if (oRes.ok && oRes.data) {
            const list = Array.isArray(oRes.data.onus) ? oRes.data.onus : Array.isArray(oRes.data.data) ? oRes.data.data : [];
            setPartnerBoxOnus(list);
          }
        })
        .catch(() => {});
      OneBssApi.getCustomersList(1, 500, '', '', { partner_id: selectedPartner.partner_id })
        .then((cRes) => {
          if (cRes.ok && cRes.data) {
            const list = Array.isArray(cRes.data.data) ? cRes.data.data : Array.isArray(cRes.data.customers) ? cRes.data.customers : [];
            const map = {};
            list.forEach((c) => {
              const id = c.cust_id || c.id || c.user_id;
              if (id != null) {
                map[String(id)] = String(c.status || c.account_status || '').toLowerCase();
              }
            });
            setPartnerBoxCustMap(map);
          }
        })
        .catch(() => {});

      OneBssApi.getWallet(selectedPartner.partner_id)
        .then((wRes) => {
          if (wRes.ok && wRes.data && wRes.data.wallet_balance !== undefined) {
            setSelectedPartner((prev) => (prev ? { ...prev, ...walletFieldsFrom(wRes.data) } : prev));
          }
        })
        .catch(() => {});

      if (!pCounts) { setPartner(null); return; }
      setLoadingPartner(true);
      OneBssApi.getDashboard(selectedPartner.partner_id)
        .then((res) => {
          if (!res.ok) {
            toast.error(res.data?.message || 'Could not load this partner\'s dashboard.');
            setPartner(null);
            return;
          }
          const data = res.data?.data || res.data;
          if (data) {
            const internetData = data.internet || (data.total !== undefined ? data : null);
            const iptvData = data.iptv || null;
            setPartner({
              ...data,
              internet: internetData || { total: 0, active: 0, online: 0, expired: 0, suspend: 0, disabled: 0, new: 0 },
              iptv: iptvData || { total: 0, active: 0, expired: 0 },
              total: internetData?.total ?? data.total,
              active: internetData?.active ?? data.active,
              online: internetData?.online ?? data.online,
              expired: internetData?.expired ?? data.expired,
              suspend: internetData?.suspend ?? data.suspend ?? data.suspended,
              disabled: internetData?.disabled ?? data.disabled,
              new: internetData?.new ?? data.new,
            });
          } else {
            setPartner(null);
          }
        })
        .catch(() => {
          setPartner(null);
        })
        .finally(() => setLoadingPartner(false));
    } else {
      setPartner(null);
    }
  }, [selectedPartner?.partner_id, detailReloadKey]);

  // Top-bar Refresh: reload the list and whatever partner page is open
  const firstRefreshSignal = React.useRef(true);
  useEffect(() => {
    if (firstRefreshSignal.current) {
      firstRefreshSignal.current = false;
      return;
    }
    fetchPartners();
    setDetailReloadKey((k) => k + 1);
    if (walletPartner) handleOpenWallet(walletPartner, walletAction);
  }, [refreshSignal]);

  useEffect(() => {
    const handleSubHashChange = () => {
      if (typeof window !== 'undefined') {
        const hash = window.location.hash;
        const hasPartnerContext = hash.includes('partner_id=') || hash.includes('edit=') || hash.includes('wallet=') || hash.includes('internet=') || hash.includes('iptv=') || hash.includes('combo=');
        
        if (!hasPartnerContext) {
          setSelectedPartner(null);
        }
        if (!hash.includes('edit=')) {
          setEditingPartner(null);
        }
        if (!hash.includes('wallet=')) {
          setWalletPartner(null);
        }
        if (!hash.includes('internet=')) {
          setInternetPlansPartner(null);
        }
        if (!hash.includes('iptv=')) {
          setIptvPlansPartner(null);
        }
        if (!hash.includes('combo=')) {
          setComboPlansPartner(null);
        }
        if (hash.includes('action=add_operator')) {
          const u = hash.match(/under=(\d+)/);
          setAddOperatorOpenState({ parentId: u ? u[1] : null });
        } else {
          setAddOperatorOpenState(false);
        }
        if (!hash.includes('action=create') && !hash.includes('create=')) {
          setIsCreateOpen(false);
        } else if (/role=operator/.test(hash) && !isSuperAdminUser) {
          setIsCreateOpen(false);
          setAddOperatorOpenState({ parentId: null });
        } else {
          const matchRole = hash.match(/role=([^&]+)/);
          if (matchRole && matchRole[1]) {
            setCreateRole(matchRole[1]);
          }
          setIsCreateOpen(true);
        }
        // a partner id typed into the address bar (Enter): open that partner now, not only after a reload
        if (hasPartnerContext && restoreRef.current) restoreRef.current();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', handleSubHashChange);
      return () => window.removeEventListener('hashchange', handleSubHashChange);
    }
  }, []);

  const trailHash = (trail) => (trail.length ? `&trail=${trail.map((t) => t.partner_id).join(',')}` : '');

  // Open a partner. From the main list the trail starts empty; from another partner's page
  // (its "partners under" table) that page is pushed, so Back comes back to it.
  const handleSelectPartner = (partner, fromParent = null) => {
    const trail = fromParent ? [...partnerTrail, fromParent] : [];
    setPartnerTrail(trail);
    setSelectedPartner(partner);
    if (typeof window !== 'undefined' && partner) {
      const pId = partner.partner_id || partner.id;
      window.location.hash = `partners?partner_id=${pId}${trailHash(trail)}`;
    }
  };

  // Opened from an expanded row of the list's tree: Back goes straight back to the list (the
  // admins above it are still in the breadcrumb at the top of the page).
  const handleOpenFromTree = (partner) => {
    setPartnerTrail([]);
    setSelectedPartner(partner);
    if (typeof window !== 'undefined' && partner) {
      window.location.hash = `partners?partner_id=${partner.partner_id || partner.id}`;
    }
  };

  // Back from a partner page: one level up the trail, or the main list.
  const handleClosePartnerDetails = () => {
    if (partnerTrail.length) {
      const trail = partnerTrail.slice(0, -1);
      const parent = partnerTrail[partnerTrail.length - 1];
      setPartnerTrail(trail);
      setSelectedPartner(parent);
      if (typeof window !== 'undefined') window.location.hash = `partners?partner_id=${parent.partner_id}${trailHash(trail)}`;
      return;
    }
    setSelectedPartner(null);
    if (typeof window !== 'undefined') {
      window.location.hash = 'partners';
    }
  };

  // Hash of a sub page (wallet, plans...) of the open partner, keeping the trail.
  // Packages page with this partner selected (packages below a Super Distributor are given there)
  const openPackagesFor = (partner, service) => {
    try {
      const chain = Array.isArray(partner.admin_chain) ? partner.admin_chain : [];
      // a partner directly under the super admin (Super Distributor) is its own top
      const self = partner.partner_id || partner.id;
      const top = chain[0]?.partner_id || (String(partner.account_role || '').toLowerCase() === 'admin' ? self : '');
      localStorage.setItem('onebss_packages_focus', JSON.stringify({ top, partner: self }));
    } catch (e) {}
    if (typeof window !== 'undefined') window.location.hash = `#packages_${service}`;
  };

  const partnerPageHash = (pId, extra = '') => `partners?partner_id=${pId}${extra}${trailHash(partnerTrail)}`;

  useEffect(() => {
    if (initialCreateRole === 'operator' && !isSuperAdminUser) {
      setAddOperatorOpen(true);
    } else if (initialCreateRole) {
      setCreateRole(initialCreateRole);
      setIsCreateOpen(true);
    }
  }, [initialCreateRole]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleOpenCreate = (role = 'admin', parentId = null) => {
    // operators are added on the Add Operator page (RADIUS partner + branch, then review)
    // super admin: the operator form (existing RADIUS partner + branches); an admin: the Add Operator
    // page (creates the partner in RADIUS, then review) - admins can't use the operator form
    if (role === 'operator' && !isSuperAdminUser) { setAddOperatorOpen(true, parentId); return; }
    setCreateParentId(parentId);
    setCreateRole(role);
    setIsCreateOpen(true);
    if (onOpenCreate) onOpenCreate(role);
    if (typeof window !== 'undefined') {
      const currentPId = selectedPartner?.partner_id || selectedPartner?.id;
      window.location.hash = currentPId ? `partners?partner_id=${currentPId}&action=create&role=${role}` : `partners?action=create&role=${role}`;
    }
  };

  const handleCloseCreate = () => {
    setIsCreateOpen(false);
    if (onOpenCreate) onOpenCreate(null);
    if (typeof window !== 'undefined') {
      const pId = selectedPartner?.partner_id || selectedPartner?.id;
      window.location.hash = pId ? partnerPageHash(pId) : 'partners';
    }
  };

  const handleCloseEdit = () => {
    setEditingPartner(null);
    if (typeof window !== 'undefined') {
      const pId = selectedPartner?.partner_id || selectedPartner?.id;
      window.location.hash = pId ? partnerPageHash(pId) : 'partners';
    }
  };

  const handleCloseWallet = () => {
    setWalletPartner(null);
    if (typeof window !== 'undefined') {
      const pId = selectedPartner?.partner_id || selectedPartner?.id;
      window.location.hash = pId ? partnerPageHash(pId) : 'partners';
    }
  };

  const handleCloseInternetPlans = () => {
    setInternetPlansPartner(null);
    if (typeof window !== 'undefined') {
      const pId = selectedPartner?.partner_id || selectedPartner?.id;
      window.location.hash = pId ? partnerPageHash(pId) : 'partners';
    }
  };

  // after a move / role change: the partner's parent, level and chain changed — reload it
  const refreshMovedPartner = async (partnerId) => {
    const r = await OneBssApi.getPartnerById(partnerId);
    if (r.ok && r.data?.data) {
      setPartnerTrail([]);
      setSelectedPartner((prev) => ({ ...r.data.data, wallet_balance: prev ? prev.wallet_balance : r.data.data.wallet_balance }));
      if (typeof window !== 'undefined') window.location.hash = `partners?partner_id=${partnerId}`;
    }
    fetchPartners();
  };

  const fetchPartners = async () => {
    if (bulkOnly) return; // staff with only Bulk Operations switches: no partner list to load
    setAllPartnersList(null); // the all-levels search list is loaded again when needed
    setSearchWallets({});
    setLoading(true);
    try {
      // search is filtered client-side below; the server filters by role and scope
      // Main table = only the caller's own level (super admin: its super distributors and
      // direct operators). Deeper levels are opened from each admin's page.
      const f = PARTNER_FILTERS.find((x) => x.key === selectedRole) || PARTNER_FILTERS[0];
      const res = f.key === ''
        ? await OneBssApi.getPartners('', '', 'direct')
        : await OneBssApi.getPartners(f.role, '', '', { level: f.level, createdBy: parentFilter || undefined });
      if (!res.ok) {
        toast.error(res.data?.message || 'Could not load partners.');
        setPartners([]);
        return;
      }
      const list = Array.isArray(res.data) ? res.data : [];
      const listWithWallets = await Promise.all(
        list.map(async (p) => {
          try {
            const wRes = await OneBssApi.getWallet(p.partner_id);
            if (wRes.ok && wRes.data && wRes.data.wallet_balance !== undefined) {
              return { ...p, ...walletFieldsFrom(wRes.data) };
            }
          } catch (e) {}
          return { ...p, wallet_balance: p.wallet_balance !== undefined ? Number(p.wallet_balance) : 0 };
        })
      );
      setPartners(listWithWallets);
    } catch (e) {
      setPartners([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPartners();
  }, [selectedRole, parentFilter]);

  // Parent filter: the caller itself + every admin below it (once, when a level filter is used)
  useEffect(() => {
    if (!selectedRole || parentOptions.length) return;
    (async () => {
      const res = await OneBssApi.getPartners('admin');
      const admins = res.ok && Array.isArray(res.data) ? res.data : [];
      setParentOptions(admins.map((a) => ({ id: String(a.partner_id), name: a.partner_name || `#${a.partner_id}`, level: Number(a.admin_level) || null, label: levelLabelOf(a) })));
      if (!isSuperAdminUser) {
        const me = await OneBssApi.getPartnerById(user?.partner_id);
        setMyLevel(Number(me?.data?.data?.admin_level) || null);
      }
    })();
  }, [selectedRole]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash;
      if (hash.includes('action=add_operator') || (/action=create.*role=operator/.test(hash) && !isSuperAdminUser)) {
        const u = hash.match(/under=(\d+)/);
        setAddOperatorOpenState({ parentId: u ? u[1] : null });
      } else if (hash.includes('action=create') || hash.includes('create=')) {
        const matchRole = hash.match(/role=([^&]+)/);
        if (matchRole && matchRole[1]) {
          setCreateRole(matchRole[1]);
        }
        setIsCreateOpen(true);
      }
    }
    if (partners && typeof window !== 'undefined') {
      restoreFromHash();
    }
  }, [partners]);

  const restoreRef = React.useRef(null);
  // Reload / deep link: partners deeper than the main list are fetched by id, and the
  // drill-down trail (#...&trail=2,4) is rebuilt so Back keeps working level by level.
  const restoreFromHash = async () => {
    {
      const hash = window.location.hash;
      if (!/partner_id=|edit=|wallet=|internet=|iptv=|combo=/.test(hash)) return;
      const cache = {};
      partners.forEach((p) => { cache[String(p.partner_id)] = p; });
      const ids = new Set();
      ['partner_id', 'edit', 'wallet', 'internet', 'iptv', 'combo'].forEach((key) => {
        const m = hash.match(new RegExp(`${key}=([^&]+)`));
        if (m && m[1]) ids.add(m[1]);
      });
      const trailMatch = hash.match(/trail=([0-9,]+)/);
      const trailIds = trailMatch ? trailMatch[1].split(',').filter(Boolean) : [];
      trailIds.forEach((id) => ids.add(id));
      // a link to your own account (or the super admin) is never a partner page
      const ownId = String(user?.partner_id || '');
      const badIds = [];
      let badWhy = '';
      for (const id of ids) {
        if (ownId && String(id) === ownId) { badIds.push(id); continue; }
        if (!cache[id]) {
          // twice: right after "Switch To" the first call can still be on its way with the old login
          let got = null;
          for (let attempt = 0; attempt < 2 && !got; attempt += 1) {
            if (attempt) await new Promise((r) => setTimeout(r, 900));
            try {
              const r = await OneBssApi.getPartnerById(id);
              const d = r.ok ? r.data?.data : null;
              const dRole = String(d?.account_role || d?.role || '').toLowerCase().replace(/[\s_-]+/g, '');
              if (d && dRole !== 'superadmin') got = d;
              else badWhy = r.data?.message || (r.ok ? '' : `HTTP ${r.status}`);
              if (r.status === 403 || r.status === 404) break;
            } catch (e) { badWhy = 'network error'; }
          }
          if (got) cache[id] = got;
          else badIds.push(id);
        }
      }
      if (badIds.length) {
        toast.error(badIds.some((id) => String(id) === ownId)
          ? 'That is your own account. Your details are on the Dashboard.'
          : `Partner #${badIds[0]} could not be opened${badWhy ? ` (${badWhy})` : ''}.`, { toastId: 'partner-hash-bad' });
        setPartnerTrail([]);
        setSelectedPartner(null);
        window.history.replaceState(null, '', '#partners');
        return;
      }
      setPartnerTrail(trailIds.map((id) => cache[id]).filter(Boolean));
      const getPartnerFromHash = (key) => {
        const match = hash.match(new RegExp(`${key}=([^&]+)`));
        return match && match[1] ? cache[match[1]] || null : null;
      };

      const detailPartner = getPartnerFromHash('partner_id') || getPartnerFromHash('edit') || getPartnerFromHash('wallet') || getPartnerFromHash('internet') || getPartnerFromHash('iptv') || getPartnerFromHash('combo');
      if (detailPartner && (!selectedPartner || String(selectedPartner.partner_id) !== String(detailPartner.partner_id))) {
        setSelectedPartner(detailPartner);
      }

      const editP = getPartnerFromHash('edit');
      if (editP && (!editingPartner || String(editingPartner.partner_id) !== String(editP.partner_id))) {
        handleOpenEdit(editP);
      }

      const walletP = getPartnerFromHash('wallet');
      if (walletP && (!walletPartner || String(walletPartner.partner_id) !== String(walletP.partner_id))) {
        handleOpenWallet(walletP);
      }

      const inetP = getPartnerFromHash('internet');
      if (inetP && (!internetPlansPartner || String(internetPlansPartner.partner_id) !== String(inetP.partner_id))) {
        handleOpenInternetPlans(inetP);
      }

      const iptvP = getPartnerFromHash('iptv');
      if (iptvP && (!iptvPlansPartner || String(iptvPlansPartner.partner_id) !== String(iptvP.partner_id))) {
        handleOpenIptvPlans(iptvP);
      }

      const comboP = getPartnerFromHash('combo');
      if (comboP && (!comboPlansPartner || String(comboPlansPartner.partner_id) !== String(comboP.partner_id))) {
        handleOpenComboPlans(comboP);
      }
    }
  };

  restoreRef.current = restoreFromHash; // the hashchange listener always calls the latest one

  // A search looks through the partners listed AND everything below them (Super Distributors:
  // their distributors, sub distributors and operators; Distributors: everything under them ...).
  // Level "All" shows the whole hierarchy as a tree. Both use every partner below this login,
  // loaded once.
  const searchAll = search.trim().length >= 2;
  const treeAll = !selectedRole && !searchAll;
  useEffect(() => {
    if ((!searchAll && !treeAll) || allPartnersList !== null || loadingAll || bulkOnly) return;
    setLoadingAll(true);
    OneBssApi.getPartners('', '', '').then((res) => {
      setLoadingAll(false);
      setAllPartnersList(res.ok && Array.isArray(res.data) ? res.data : []);
    });
  }, [searchAll, treeAll, allPartnersList, loadingAll]); // eslint-disable-line react-hooks/exhaustive-deps

  const kidsMap = React.useMemo(() => childrenMapOf(allPartnersList), [allPartnersList]);
  // what a search covers: the listed partners and everything below them
  const searchScope = React.useMemo(() => (searchAll && allPartnersList ? subtreeIds(partners, kidsMap) : null), [searchAll, allPartnersList, partners, kidsMap]);

  const searchBase = searchAll && allPartnersList
    ? allPartnersList.filter((p) => !selectedRole || searchScope.has(String(p.partner_id))).map((p) => {
      // the wallet shown: from the main list, or fetched for the matches (below)
      const own = partners.find((x) => String(x.partner_id) === String(p.partner_id));
      return own || (searchWallets[p.partner_id] ? { ...p, ...searchWallets[p.partner_id] } : p);
    })
    : partners;

  const filteredPartners = searchBase.filter((p) => {
    const query = search.toLowerCase().trim();
    const matchesSearch =
      !query ||
      p.partner_name?.toLowerCase().includes(query) ||
      p.company_name?.toLowerCase().includes(query) ||
      String(p.account_username || p.partner_username || '').toLowerCase().includes(query) ||
      p.partner_email?.toLowerCase().includes(query) ||
      p.partner_mobile?.includes(query) ||
      String(p.partner_id).includes(query);

    const fdef = searchAll ? null : PARTNER_FILTERS.find((x) => x.key === selectedRole); // a search covers every level below
    const matchesRole = !fdef || !fdef.role || (p.account_role?.toLowerCase() === fdef.role
      && (!fdef.level || Number(p.admin_level) === fdef.level));

    return matchesSearch && matchesRole;
  });

  // wallets of the first matches of an all-levels search (the full list comes without them)
  useEffect(() => {
    if (!searchAll || !allPartnersList) return;
    const need = filteredPartners.filter((p) => p.wallet_balance === undefined && !searchWallets[p.partner_id]).slice(0, 30);
    if (!need.length) return;
    let alive = true;
    Promise.all(need.map(async (p) => {
      try {
        const w = await OneBssApi.getWallet(p.partner_id);
        return [p.partner_id, w.ok && w.data && w.data.wallet_balance !== undefined ? walletFieldsFrom(w.data) : { wallet_balance: 0 }];
      } catch (e) {
        return [p.partner_id, { wallet_balance: 0 }];
      }
    })).then((pairs) => { if (alive) setSearchWallets((o) => ({ ...o, ...Object.fromEntries(pairs) })); });
    return () => { alive = false; };
  }, [searchAll, allPartnersList, search]); // eslint-disable-line react-hooks/exhaustive-deps

  const togglePartnerStatus = async (partnerId) => {
    const target = partners.find((p) => p.partner_id === partnerId);
    if (!target) return;
    const newStatus = target.status === 'enabled' ? 'disabled' : 'enabled';
    const res = await OneBssApi.updatePartner(partnerId, { status: newStatus });
    if (!res.ok) {
      toast.error(res.data?.message || `Could not change status of partner #${partnerId}.`);
      return;
    }
    setPartners((prev) =>
      prev.map((p) => (p.partner_id === partnerId ? { ...p, status: newStatus } : p))
    );
    if (selectedPartner?.partner_id === partnerId) {
      setSelectedPartner((prev) => ({ ...prev, status: newStatus }));
    }
    toast.info(`Partner #${partnerId} status updated to ${newStatus.toUpperCase()}`);
  };

  const handleAccountCreated = (newPartner, msg) => {
    toast.success(msg || `New ${levelLabelOf(newPartner)} #${newPartner.partner_id} created successfully!`);
    fetchPartners();
    setDetailReloadKey((k) => k + 1); // refresh "partners under" of the open admin
  };

  // 1. Edit Partner Handlers
  const handleOpenEdit = (partner) => {
    if (!partner) return;
    setEditingPartner(partner);
    if (!selectedPartner || String(selectedPartner.partner_id) === String(partner.partner_id || partner.id)) {
      setSelectedPartner(partner);
    }
    if (typeof window !== 'undefined') {
      const pId = partner.partner_id || partner.id;
      window.location.hash = partnerPageHash(pId, `&edit=${pId}`);
    }
    setEditForm({
      partner_name: partner.partner_name || '',
      company_name: partner.company_name || '',
      partner_mobile: partner.partner_mobile || '',
      partner_email: partner.partner_email || '',
      status: partner.status || 'enabled',
      partner_region: partner.partner_region || '',
      ott_franchise_id: partner.ott_franchise_id || '',
    });
  };

  const handleSaveEdit = async () => {
    if (!editingPartner) return;
    try {
      // Only the fields partner.php actually saves.
      const payload = {
        partner_name: editForm.partner_name,
        company_name: editForm.company_name,
        partner_mobile: editForm.partner_mobile,
        partner_email: editForm.partner_email,
        status: editForm.status,
        partner_region: editForm.partner_region,
        // OTTAggre franchise id (operators); empty removes it
        ...(String(editingPartner.account_role || editingPartner.role || '').toLowerCase() === 'operator'
          ? { ott_mapping: { franchise_id: String(editForm.ott_franchise_id || '').trim() } }
          : {}),
      };
      const res = await OneBssApi.updatePartner(editingPartner.partner_id, payload);
      if (!res.ok) {
        toast.error(res.data?.message || 'Failed to update partner details.');
        return;
      }
      // Show what the server stored, not what we sent.
      const saved = res.data?.data || payload;
      setPartners((prev) =>
        prev.map((p) => (p.partner_id === editingPartner.partner_id ? { ...p, ...saved, wallet_balance: p.wallet_balance } : p))
      );
      if (selectedPartner?.partner_id === editingPartner.partner_id) {
        setSelectedPartner((prev) => ({ ...prev, ...saved, wallet_balance: prev.wallet_balance }));
      }
      toast.success(`Partner #${editingPartner.partner_id} updated successfully!`);
      handleCloseEdit();
    } catch (e) {
      toast.error('Failed to update partner details.');
    }
  };

  // 2. Wallet Handlers
  const handleOpenWallet = async (partner, initialAction = 'credit') => {
    if (!partner) return;
    setWalletPartner(partner);
    // staff with only one of credit / debit start on the one they have
    setWalletAction(initialAction === 'credit' && !pWalletCredit && pWalletDebit ? 'debit' : initialAction === 'debit' && !pWalletDebit ? 'credit' : initialAction);
    if (!selectedPartner || String(selectedPartner.partner_id) === String(partner.partner_id || partner.id)) {
      setSelectedPartner(partner);
    }
    if (typeof window !== 'undefined') {
      const pId = partner.partner_id || partner.id;
      window.location.hash = partnerPageHash(pId, `&wallet=${pId}&action=${initialAction}`);
    }
    setTopupAmount('');
    setWalletRemark('');
    setPaymentMode('Cash');
    setLoadingWalletTxns(true);
    try {
      const pId = partner.partner_id || partner.id;
      const res = await OneBssApi.getWallet(pId);
      const data = res.data || {};
      if (!res.ok) {
        toast.error(data.message || 'Could not load wallet history.');
      }
      if (res.ok && data.wallet_balance !== undefined) {
        setWalletPartner((prev) => (prev ? { ...prev, wallet_balance: data.wallet_balance, wallet_mode: data.wallet_mode, wallets: data.wallets || [] } : prev));
        setWalletTarget(data.wallet_mode === 'split' && data.wallets?.length ? data.wallets[0].type : '');
      }
      if (Array.isArray(data.transactions)) {
        setWalletTransactions(data.transactions);
      } else {
        setWalletTransactions([]);
      }
    } catch (e) {
      setWalletTransactions([]);
    } finally {
      setLoadingWalletTxns(false);
    }
  };

  // one wallet <-> separate Internet / IPTV / OTT wallets (the money moves along; see wallet_mode.php)
  const handleChangeWalletMode = async (mode) => {
    if (!walletPartner || walletModeBusy) return;
    setWalletModeBusy(true);
    const pid = walletPartner.partner_id;
    const dry = await OneBssApi.setWalletMode(pid, mode, true);
    if (!dry.ok) {
      setWalletModeBusy(false);
      toast.error(dry.data?.message || 'Could not change the wallets');
      return;
    }
    const moves = (dry.data.moved || []).map((m) => `₹${Number(m.amount).toLocaleString('en-IN')} from ${m.from === 'Single' ? 'the wallet' : `${m.from}`} → ${m.to === 'Single' ? 'one wallet' : `${m.to} wallet`}`);
    const text = mode === 'split'
      ? `Give ${walletPartner.partner_name} separate Internet, IPTV and OTT wallets?\n\n${moves.length ? `Money moved: ${moves.join('; ')}.\n\n` : ''}After this each recharge is paid from the wallet of its service.`
      : `Merge ${walletPartner.partner_name}'s Internet, IPTV and OTT wallets into one?\n\n${moves.length ? `Money moved: ${moves.join('; ')}.` : 'No money to move.'}`;
    // eslint-disable-next-line no-alert
    const ok = typeof window !== 'undefined' && window.confirm ? window.confirm(text) : true;
    if (!ok) {
      setWalletModeBusy(false);
      return;
    }
    const res = await OneBssApi.setWalletMode(pid, mode);
    setWalletModeBusy(false);
    if (!res.ok) {
      toast.error(res.data?.message || 'Could not change the wallets');
      return;
    }
    toast.success(res.data.message || 'Wallets updated');
    setWalletPartner((prev) => (prev ? { ...prev, wallet_mode: res.data.wallet_mode, wallets: res.data.wallets || [], wallet_balance: res.data.wallet_balance } : prev));
    // the Partners list and the open partner show the new wallets too
    const modeFields = { wallet_mode: res.data.wallet_mode, wallets: res.data.wallets || [], wallet_balance: Number(res.data.wallet_balance) };
    setPartners((prev) => prev.map((x) => (String(x.partner_id) === String(pid) ? { ...x, ...modeFields } : x)));
    setSelectedPartner((prev) => (prev && String(prev.partner_id) === String(pid) ? { ...prev, ...modeFields } : prev));
    setWalletTarget(res.data.wallet_mode === 'split' && res.data.wallets?.length ? res.data.wallets[0].type : '');
    const h = await OneBssApi.getWallet(pid);
    if (h.ok && Array.isArray(h.data?.transactions)) setWalletTransactions(h.data.transactions);
  };

  const handleSaveWalletTopup = async () => {
    if (!walletPartner) return;
    const amountNum = Number(topupAmount);
    if (!amountNum || amountNum <= 0) {
      toast.warn('Please enter a valid amount.');
      return;
    }
    const isDebit = walletAction === 'debit';
    const isSplit = walletPartner.wallet_mode === 'split';
    if (isSplit && !walletTarget) {
      toast.warn('Choose the Internet, IPTV or OTT wallet.');
      return;
    }
    const targetW = isSplit ? (walletPartner.wallets || []).find((w) => w.type === walletTarget) : null;
    const currentBal = Number(targetW ? targetW.balance : walletPartner.wallet_balance) || 0;
    if (isDebit && currentBal < amountNum) {
      toast.warn(`Insufficient balance${targetW ? ` in the ${targetW.type} wallet` : ''}! Current balance is ₹${currentBal.toLocaleString('en-IN')}`);
      return;
    }

    try {
      // the server writes the payment mode into the remark: "<note> · via Cash" / "Wallet Top-up via Cash"
      const defaultRemark = isDebit ? `Wallet Debit via ${paymentMode}` : `Wallet Top-up via ${paymentMode}`;
      const remarkText = walletRemark.trim() ? `${walletRemark.trim()} · via ${paymentMode}` : defaultRemark;
      const res = isDebit
        ? await OneBssApi.debitWallet(walletPartner.partner_id, amountNum, walletRemark.trim(), isSplit ? walletTarget : '', paymentMode)
        : await OneBssApi.topupWallet(walletPartner.partner_id, amountNum, walletRemark.trim(), isSplit ? walletTarget : '', paymentMode);
      const data = res.data || {};

      // Money moves only when the server confirms it — never update balances on a failed call.
      if (!res.ok || data.balance_after === undefined || data.balance_after === null || isNaN(Number(data.balance_after))) {
        toast.error(data.message || (isDebit ? 'Wallet debit failed. No money was moved.' : 'Wallet top-up failed. No money was added.'));
        return;
      }
      // the partner's total (all wallets) for the lists; balance_after is the one wallet's
      const newBalance = data.wallet_balance !== undefined ? Number(data.wallet_balance) : Number(data.balance_after);
      if (Array.isArray(data.wallets)) {
        setWalletPartner((prev) => (prev ? { ...prev, wallets: data.wallets, wallet_mode: data.wallet_mode || prev.wallet_mode } : prev));
      }

      const wFields = { wallet_balance: newBalance, ...(Array.isArray(data.wallets) ? { wallets: data.wallets } : {}), ...(data.wallet_mode ? { wallet_mode: data.wallet_mode } : {}) };
      setPartners((prev) =>
        prev.map((p) => (p.partner_id === walletPartner.partner_id ? { ...p, ...wFields } : p))
      );
      if (selectedPartner?.partner_id === walletPartner.partner_id) {
        setSelectedPartner((prev) => ({ ...prev, ...wFields }));
      }
      setWalletPartner((prev) => (prev ? { ...prev, wallet_balance: newBalance } : prev));

      const newTxn = {
        ledger_id: data.ledger_id,
        txn_amount: amountNum,
        txn_type: isDebit ? 'debit' : 'credit',
        balance_before_txn: currentBal,
        balance_after_txn: Number(data.balance_after),
        wallet_type: data.wallet_type,
        txn_timestamp: new Date().toLocaleString('en-IN'),
        remark: remarkText,
        done_by: user?.role && String(user.role).toLowerCase().replace(/[\s_-]+/g, '') === 'superadmin' ? 'Super admin' : (user?.username || null),
      };
      setWalletTransactions((prev) => [newTxn, ...(Array.isArray(prev) ? prev : [])]);

      const ps = data.provider_sync; // separate Internet / IPTV wallet: copied to the provider's wallet
      if (ps && ps.status !== 'success') {
        toast.warn(`₹${amountNum.toLocaleString('en-IN')} ${isDebit ? 'debited from' : 'credited to'} the OneBSS wallet.`);
        toast.error(ps.message || 'The provider wallet was not updated — retry it below.', { autoClose: 12000 });
      } else if (isDebit) {
        toast.success(`₹${amountNum.toLocaleString('en-IN')} debited from Partner #${walletPartner.partner_id} wallet!${ps ? ' Provider wallet updated.' : ''}`);
      } else {
        toast.success(data.message || `₹${amountNum.toLocaleString('en-IN')} credited to Partner #${walletPartner.partner_id} wallet!`);
      }
      if (ps) setWalletSyncSignal((n) => n + 1);

      try {
        const walletRes = await OneBssApi.getWallet(walletPartner.partner_id);
        if (walletRes.ok && walletRes.data) {
          if (Array.isArray(walletRes.data.transactions)) {
            setWalletTransactions(walletRes.data.transactions);
          }
          if (walletRes.data.wallet_balance !== undefined && walletRes.data.wallet_balance !== null && !isNaN(Number(walletRes.data.wallet_balance))) {
            const freshBal = Number(walletRes.data.wallet_balance);
            const fresh = walletFieldsFrom(walletRes.data);
            setPartners((prev) =>
              prev.map((p) => (p.partner_id === walletPartner.partner_id ? { ...p, ...fresh } : p))
            );
            if (selectedPartner?.partner_id === walletPartner.partner_id) {
              setSelectedPartner((prev) => ({ ...prev, ...fresh }));
            }
            setWalletPartner((prev) => (prev ? { ...prev, wallet_balance: freshBal } : prev));
          }
        }
      } catch (err) {}

      setTopupAmount('');
      setWalletRemark('');
    } catch (e) {
      toast.error(isDebit ? 'Wallet debit failed.' : 'Wallet topup failed.');
    }
  };

  // Admin margins: read the chain + saved margins from a plan-mapping response.
  const marginsFromRows = (rows) => {
    const out = {};
    (rows || []).forEach((r) => {
      const id = r.sub_plan_id || r.plan_id || r.id;
      const m = r.margins && typeof r.margins === 'object' ? r.margins : {};
      out[id] = {};
      Object.keys(m).forEach((adminId) => {
        out[id][adminId] = String(m[adminId]);
      });
    });
    return out;
  };
  const captureInternetMargins = (res, grouped) => {
    setInetAdminChain(Array.isArray(res?.data?.admin_chain) ? res.data.admin_chain : []);
    setInetMargins(marginsFromRows((grouped || []).flatMap((p) => p.subplans || [])));
    setBulkMargins({});
  };
  const captureIptvMargins = (res, rows) => {
    setIptvAdminChain(Array.isArray(res?.data?.admin_chain) ? res.data.admin_chain : []);
    // DPO prices include FTA (after the migration): FTA goes with the DPO and isn't charged on its own
    setIptvFtaInDpo(!!res?.data?.fta_in_dpo_price);
    setIptvMargins(marginsFromRows(rows));
    setBulkMargins({});
  };
  // Payload: super admin price + { adminId: margin }; the server adds them up into the operator price.
  const marginPayload = (chain, marginState, id, saPrice) => {
    if (!isSuperAdminUser) return {};
    const m = marginState[id] || {};
    const out = {};
    chain.forEach((a) => {
      const v = m[a.partner_id];
      if (v !== undefined && v !== '' && !isNaN(Number(v))) out[a.partner_id] = Number(v);
    });
    return { sa_price: saPrice, margins: out };
  };
  const marginTotal = (chain, marginState, id) =>
    chain.reduce((sum, a) => sum + (Number((marginState[id] || {})[a.partner_id]) || 0), 0);
  // Returns an error text when margins are invalid for one of the selected plans, else ''.
  const checkMargins = (chain, marginState, ids, priceOf, nameOf) => {
    if (!isSuperAdminUser || !chain.length) return '';
    for (const id of ids) {
      for (const a of chain) {
        const v = (marginState[id] || {})[a.partner_id];
        if (v !== undefined && v !== '' && (isNaN(Number(v)) || Number(v) < 0)) return `${nameOf(id)}: ${a.partner_name}'s margin must be 0 or more.`;
      }
    }
    return '';
  };

  // 3. Internet Plans Handlers
  const groupInternetPlans = (rawPlans) => {
    if (!Array.isArray(rawPlans)) return [];
    
    // Check if rawPlans is already grouped with subplans or sub_plans
    const first = rawPlans[0];
    if (first && ((Array.isArray(first.subplans) && first.subplans.length > 0) || (Array.isArray(first.sub_plans) && first.sub_plans.length > 0))) {
      return rawPlans.map((p) => ({
        ...p,
        plan_id: p.plan_id || p.id,
        plan_name: p.plan_name || p.name || 'Broadband Plan',
        subplans: (p.subplans || p.sub_plans || []).map((s) => ({
          ...s,
          sub_plan_id: s.sub_plan_id || s.id || s.internet_sub_plan_id,
          sub_plan_name: s.sub_plan_name || s.name || s.plan_name || 'Option',
        })),
      }));
    }

    // If rawPlans is a flat list, group by plan_id or plan_name
    const groupsMap = {};
    rawPlans.forEach((item) => {
      const groupKey = String(item.plan_id || item.plan_name || 'broadband_plans');
      if (!groupsMap[groupKey]) {
        groupsMap[groupKey] = {
          plan_id: item.plan_id || groupKey,
          plan_name: item.plan_name || item.name || 'Broadband Plan',
          data: item.data || item.plan_data || 'Unlimited',
          subplans: [],
        };
      }
      groupsMap[groupKey].subplans.push({
        ...item,
        sub_plan_id: item.sub_plan_id || item.id || item.internet_sub_plan_id,
        sub_plan_name: item.sub_plan_name || item.name || (item.plan_validity ? `${item.plan_validity} Days` : 'Option'),
      });
    });

    return Object.values(groupsMap);
  };

  const extractMappedSubPlanIds = (plansArray) => {
    const ids = [];
    if (Array.isArray(plansArray)) {
      plansArray.forEach((plan) => {
        if (plan.subplans && Array.isArray(plan.subplans)) {
          plan.subplans.forEach((sub) => {
            if (sub.is_mapped) {
              ids.push(sub.sub_plan_id || sub.id);
            }
          });
        } else if (plan.is_mapped) {
          ids.push(plan.sub_plan_id || plan.plan_id || plan.id);
        }
      });
    }
    return ids;
  };

  const extractInitialCustomPrices = (plansArray) => {
    const priceMap = {};
    if (Array.isArray(plansArray)) {
      plansArray.forEach((plan) => {
        if (plan.subplans && Array.isArray(plan.subplans)) {
          plan.subplans.forEach((sub) => {
            const subId = sub.sub_plan_id || sub.id;
            // super admin edits the SUPER ADMIN price (operator price = it + margins); others see the operator price
            priceMap[subId] = String(sub.sa_price !== null && sub.sa_price !== undefined ? sub.sa_price : sub.mapped_price !== null && sub.mapped_price !== undefined ? sub.mapped_price : (sub.base_price || '0'));
          });
        } else {
          const planId = plan.sub_plan_id || plan.plan_id || plan.id;
          priceMap[planId] = String(plan.mapped_price !== null && plan.mapped_price !== undefined ? plan.mapped_price : (plan.base_price || '0'));
        }
      });
    }
    return priceMap;
  };

  const handleOpenInternetPlans = async (partner) => {
    if (!partner) return;
    setInternetPlansPartner(partner);
    if (!selectedPartner || String(selectedPartner.partner_id) === String(partner.partner_id || partner.id)) {
      setSelectedPartner(partner);
    }
    if (typeof window !== 'undefined') {
      const pId = partner.partner_id || partner.id;
      window.location.hash = partnerPageHash(pId, `&internet=${pId}`);
    }
    setSearchInetPlan('');
    setSelectedSubPlanIds([]);
    setCustomPrices({});
    setExpandedPlanIds([]);
    setLoadingInternetPlans(true);
    
    // only the super admin fetches packages from RADIUS (admins are view-only)
    if (isSuperAdminUser) {
      const syncRes = await OneBssApi.syncInternetPlans(partner.partner_id);
      if (!syncRes.ok && syncRes.data?.duplicate_names) {
        // two RADIUS packages with one name: nothing synced - the name has to be fixed on RADIUS
        toast.error(syncRes.data.message, { autoClose: 15000 });
      } else if (!syncRes.ok) {
        const why = String(syncRes.data?.message || '').replace(/^Could not reach the internet gateway:\s*/i, '');
        toast.warn(`Could not refresh plans from RADIUS — showing the last synced catalog.${why ? `\n${why}` : ''}`, { autoClose: 9000 });
      }
    }

    try {
      const res = await OneBssApi.getInternetPlans(partner.partner_id);
      const dataArray = Array.isArray(res.data) 
        ? res.data 
        : (res.data?.data && Array.isArray(res.data.data) ? res.data.data : []);
      const groupedPlans = groupInternetPlans(dataArray);
      setInternetPlans(groupedPlans);
      setSelectedSubPlanIds(extractMappedSubPlanIds(groupedPlans));
      setCustomPrices(extractInitialCustomPrices(groupedPlans));
      captureInternetMargins(res, groupedPlans);
    } catch (e) {
      setInternetPlans([]);
    } finally {
      setLoadingInternetPlans(false);
    }
  };

  const handleSyncInternetPlansAction = async () => {
    if (!internetPlansPartner) return;
    try {
      setLoadingInternetPlans(true);
      const syncRes = await OneBssApi.syncInternetPlans(internetPlansPartner.partner_id);
      if (!syncRes.ok) {
        toast.error(syncRes.data?.message || 'Internet plan sync failed.', { autoClose: syncRes.data?.duplicate_names ? 15000 : undefined });
        return;
      }
      const res = await OneBssApi.getInternetPlans(internetPlansPartner.partner_id);
      const dataArray = Array.isArray(res.data) 
        ? res.data 
        : (res.data?.data && Array.isArray(res.data.data) ? res.data.data : []);
      const groupedPlans = groupInternetPlans(dataArray);
      setInternetPlans(groupedPlans);
      setSelectedSubPlanIds(extractMappedSubPlanIds(groupedPlans));
      setCustomPrices(extractInitialCustomPrices(groupedPlans));
      captureInternetMargins(res, groupedPlans);
      toast.success(syncRes.data?.message || 'Internet plans catalog synchronized.');
    } catch (e) {
      toast.error('Internet plan sync failed.');
    } finally {
      setLoadingInternetPlans(false);
    }
  };

  const toggleSubPlanSelection = (subPlanId) => {
    setSelectedSubPlanIds((prev) => {
      if (prev.includes(subPlanId)) {
        return prev.filter((id) => id !== subPlanId);
      } else {
        return [...prev, subPlanId];
      }
    });
  };

  const handleSelectAllSubPlans = () => {
    const allIds = [];
    filteredInternetPlans.forEach((plan) => {
      if (plan.subplans && Array.isArray(plan.subplans)) {
        plan.subplans.forEach((sub) => {
          allIds.push(sub.sub_plan_id || sub.id);
        });
      } else {
        allIds.push(plan.sub_plan_id || plan.plan_id || plan.id);
      }
    });
    setSelectedSubPlanIds([...new Set(allIds)]);
  };

  const handleDeselectAllSubPlans = () => {
    setSelectedSubPlanIds([]);
  };

  const toggleAllSubPlansInPackage = (plan) => {
    if (!plan.subplans || plan.subplans.length === 0) return;
    const packageSubIds = plan.subplans.map((s) => s.sub_plan_id || s.id);
    const allSelected = packageSubIds.every((id) => selectedSubPlanIds.includes(id));

    if (allSelected) {
      setSelectedSubPlanIds((prev) => prev.filter((id) => !packageSubIds.includes(id)));
    } else {
      setSelectedSubPlanIds((prev) => [...new Set([...prev, ...packageSubIds])]);
    }
  };

  const toggleExpandPlan = (planId) => {
    setExpandedPlanIds((prev) =>
      prev.includes(planId) ? prev.filter((id) => id !== planId) : [...prev, planId]
    );
  };

  const handleExpandAllPlans = () => {
    const allIds = filteredInternetPlans.map((p) => p.plan_id || p.id);
    setExpandedPlanIds(allIds);
  };

  const handleCollapseAllPlans = () => {
    setExpandedPlanIds([]);
  };

  const handleSaveInternetPlanMapping = async () => {
    if (!internetPlansPartner) return;
    const findSub = (id) => {
      for (const plan of internetPlans) {
        const sub = (plan.subplans || []).find((x) => String(x.sub_plan_id || x.id) === String(id));
        if (sub) return { plan, sub };
      }
      return null;
    };
    const marginErr = checkMargins(
      inetAdminChain,
      inetMargins,
      selectedSubPlanIds,
      (id) => customPrices[id],
      (id) => {
        const h = findSub(id);
        return h ? `${h.plan.plan_name} - ${h.sub.sub_plan_name}` : `Sub-plan #${id}`;
      }
    );
    if (marginErr) {
      toast.warn(marginErr);
      return;
    }
    setSavingPlanMapping(true);
    try {
      const plansToMap = selectedSubPlanIds.map((id) => {
        const customVal = customPrices[id];
        const priceNum = customVal !== undefined && customVal !== '' ? Number(customVal) : 0;
        return {
          internet_sub_plan_id: id,
          sub_plan_id: id,
          price: priceNum,
          mapped_price: priceNum,
          is_mapped: true,
          ...marginPayload(inetAdminChain, inetMargins, id, priceNum),
        };
      });
      const res = await OneBssApi.mapInternetPlansToOperator(internetPlansPartner.partner_id, plansToMap);
      const data = res.data || {};
      if (data.success !== false) {
        toast.success(`Successfully assigned ${selectedSubPlanIds.length} broadband plans to ${internetPlansPartner.partner_name} (#${internetPlansPartner.partner_id})!`);
        const refreshed = await OneBssApi.getInternetPlans(internetPlansPartner.partner_id);
        const arr = Array.isArray(refreshed.data) ? refreshed.data : (refreshed.data?.data || []);
        setInternetPlans(arr);
        setSelectedSubPlanIds(extractMappedSubPlanIds(arr));
        setCustomPrices(extractInitialCustomPrices(arr));
        captureInternetMargins(refreshed, arr);
      } else {
        toast.error(data.message || 'Failed to assign internet plans.');
      }
    } catch (e) {
      toast.error('Failed to assign internet plans.');
    } finally {
      setSavingPlanMapping(false);
    }
  };

  // 4. IPTV Plans Handlers
  const extractIptvMappedIds = (plans) => {
    if (!Array.isArray(plans)) return [];
    return plans.filter((p) => p.is_mapped).map((p) => p.sub_plan_id || p.plan_id || p.id);
  };

  const extractIptvCustomPrices = (plans) => {
    const prices = {};
    if (Array.isArray(plans)) {
      plans.forEach((p) => {
        const id = p.sub_plan_id || p.plan_id || p.id;
        prices[id] = p.sa_price !== undefined && p.sa_price !== null
          ? String(p.sa_price)
          : p.mapped_price !== undefined && p.mapped_price !== null ? String(p.mapped_price) : (p.base_price !== undefined ? String(p.base_price) : '0');
      });
    }
    return prices;
  };

  const handleOpenIptvPlans = async (partner) => {
    if (!partner) return;
    setIptvPlansPartner(partner);
    if (!selectedPartner || String(selectedPartner.partner_id) === String(partner.partner_id || partner.id)) {
      setSelectedPartner(partner);
    }
    if (typeof window !== 'undefined') {
      const pId = partner.partner_id || partner.id;
      window.location.hash = partnerPageHash(pId, `&iptv=${pId}`);
    }
    setSearchIptvPlan('');
    setIptvTypeFilter('');
    setSelectedIptvPlanIds([]);
    setCustomIptvPrices({});
    setIsAssignIptvModalOpen(false);
    setLoadingIptvPlans(true);

    try {
      const res = await OneBssApi.getIptvPlans(partner.partner_id);
      const dataArray = Array.isArray(res.data) ? res.data : (res.data?.data && Array.isArray(res.data.data) ? res.data.data : []);
      setIptvPlans(dataArray);
      setSelectedIptvPlanIds(extractIptvMappedIds(dataArray));
      setCustomIptvPrices(extractIptvCustomPrices(dataArray));
      captureIptvMargins(res, dataArray);
    } catch (e) {
      setIptvPlans([]);
    } finally {
      setLoadingIptvPlans(false);
    }
  };

  const handleSyncIptvPlansAction = async () => {
    if (!iptvPlansPartner) return;
    try {
      setLoadingIptvPlans(true);
      const syncRes = await OneBssApi.syncIptvPlans(iptvPlansPartner.partner_id);
      if (!syncRes.ok) {
        toast.error(syncRes.data?.message || 'IPTV catalog sync failed.');
        return;
      }
      const res = await OneBssApi.getIptvPlans(iptvPlansPartner.partner_id);
      const dataArray = Array.isArray(res.data) ? res.data : (res.data?.data && Array.isArray(res.data.data) ? res.data.data : []);
      setIptvPlans(dataArray);
      setSelectedIptvPlanIds(extractIptvMappedIds(dataArray));
      setCustomIptvPrices(extractIptvCustomPrices(dataArray));
      captureIptvMargins(res, dataArray);
      const sum = syncRes.data?.summary;
      const changed = sum?.prices_changed || [];
      toast.success(`${syncRes.data?.message || 'IPTV packages synced.'}${sum ? ` — ${Number(sum.plans_added || 0)} new pack(s), ${changed.length} price change(s)` : ''}`);
      if (changed.length) {
        // Pioneer's new prices: default prices moved (margins kept); hand-typed ones kept
        const list = changed.slice(0, 6).map((c) => `${c.name}: ₹${Number(c.old).toFixed(2)} → ₹${Number(c.new).toFixed(2)}`).join('\n');
        const kept = (sum.custom_kept || []).length;
        toast.info(`New Pioneer prices:\n${list}${changed.length > 6 ? `\n+${changed.length - 6} more` : ''}\n${Number(sum.mappings_repriced || 0)} operator price(s) updated (margins kept).${kept ? `\n${kept} custom super admin price(s) kept — check them.` : ''}`, { autoClose: 20000, style: { whiteSpace: 'pre-line' } });
      }
    } catch (e) {
      toast.error('IPTV catalog sync failed.');
    } finally {
      setLoadingIptvPlans(false);
    }
  };

  // ---- FTA goes with every DPO (assigning a DPO assigns FTA; FTA can't be removed while a DPO is selected) ----
  const iptvIdOf = (p) => p.sub_plan_id || p.plan_id || p.id;
  const iptvTypeOfId = (id) => String((iptvPlans.find((p) => String(iptvIdOf(p)) === String(id)) || {}).type || '').toUpperCase();
  const iptvFtaPlans = () => iptvPlans.filter((p) => String(p.type || '').toUpperCase() === 'FTA');
  // the FTA to use: one already selected, else the one this operator had, else the cheapest
  const pickIptvFta = (selected) => {
    const ftas = iptvFtaPlans();
    const sel = ftas.find((p) => selected.map(String).includes(String(iptvIdOf(p))));
    if (sel) return sel;
    const mapped = ftas.filter((p) => p.is_mapped);
    const pool = mapped.length ? mapped : ftas;
    return [...pool].sort((a, b) => Number(a.default_price ?? a.base_price ?? 0) - Number(b.default_price ?? b.base_price ?? 0))[0] || null;
  };
  const withFtaIfDpo = (ids) => {
    const hasDpo = ids.some((id) => iptvTypeOfId(id) === 'DPO');
    const hasFta = ids.some((id) => iptvTypeOfId(id) === 'FTA');
    if (!hasDpo || hasFta) return ids;
    const fta = pickIptvFta(ids);
    return fta ? [...ids, iptvIdOf(fta)] : ids;
  };
  useEffect(() => {
    if (!iptvPlans.length) return;
    const next = withFtaIfDpo(selectedIptvPlanIds);
    if (next.length !== selectedIptvPlanIds.length) setSelectedIptvPlanIds(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIptvPlanIds, iptvPlans]);

  const toggleIptvPlanSelection = (planId) => {
    setSelectedIptvPlanIds((prev) => {
      if (prev.includes(planId)) {
        const next = prev.filter((id) => id !== planId);
        // the last FTA can't go while a DPO is selected
        if (iptvTypeOfId(planId) === 'FTA' && next.some((id) => iptvTypeOfId(id) === 'DPO') && !next.some((id) => iptvTypeOfId(id) === 'FTA')) {
          toast.info('FTA goes with the DPO — unselect the DPO packs first to remove FTA.');
          return prev;
        }
        return next;
      }
      return withFtaIfDpo([...prev, planId]);
    });
  };

  // Select / deselect every plan currently shown (respects the search and type filter)
  const handleSelectAllIptvPlans = () => {
    const allIds = filteredIptvPlans.map((p) => p.sub_plan_id || p.plan_id || p.id);
    setSelectedIptvPlanIds((prev) => [...new Set([...prev, ...allIds])]);
  };

  const handleDeselectAllIptvPlans = () => {
    const shown = new Set(filteredIptvPlans.map((p) => p.sub_plan_id || p.plan_id || p.id));
    setSelectedIptvPlanIds((prev) => prev.filter((id) => !shown.has(id)));
  };

  const handleCloseIptvPlans = () => {
    setIptvPlansPartner(null);
    setIsAssignIptvModalOpen(false);
    if (typeof window !== 'undefined') {
      window.location.hash = selectedPartner ? partnerPageHash(selectedPartner.partner_id || selectedPartner.id) : 'partners';
    }
  };

  const handleSaveIptvPlanMapping = async () => {
    if (!iptvPlansPartner) return;
    // only the DPO packs are sent; FTA and every Broadcaster / A-la-carte pack go with them
    const dpoIds = selectedIptvPlanIds.filter((id) => iptvTypeOfId(id) === 'DPO');
    if (dpoIds.length === 0) {
      toast.warn('Select at least one DPO package to assign.');
      return;
    }
    const marginErr = checkMargins(
      iptvAdminChain,
      iptvMargins,
      dpoIds,
      (id) => customIptvPrices[id],
      (id) => iptvPlans.find((p) => String(p.sub_plan_id || p.plan_id || p.id) === String(id))?.plan_name || `Pack #${id}`
    );
    if (marginErr) {
      toast.warn(marginErr);
      return;
    }
    setSavingIptvMapping(true);
    try {
      const plansToMap = dpoIds.map((id) => {
        const customVal = customIptvPrices[id];
        const priceNum = customVal !== undefined && customVal !== '' ? Number(customVal) : 0;
        return {
          iptv_sub_plan_id: id,
          plan_id: id,
          price: priceNum,
          mapped_price: priceNum,
          is_mapped: true,
          ...marginPayload(iptvAdminChain, iptvMargins, id, priceNum),
        };
      });
      const res = await OneBssApi.mapIptvPlansToOperator(iptvPlansPartner.partner_id, plansToMap);
      const data = res.data || {};
      if (data.success !== false) {
        toast.success(`${dpoIds.length} DPO package${dpoIds.length > 1 ? 's' : ''} assigned to ${iptvPlansPartner.partner_name} (#${iptvPlansPartner.partner_id}), with FTA and all Broadcaster / A-la-carte packs.`);
        const refreshed = await OneBssApi.getIptvPlans(iptvPlansPartner.partner_id);
        const arr = Array.isArray(refreshed.data) ? refreshed.data : (refreshed.data?.data || []);
        setIptvPlans(arr);
        setSelectedIptvPlanIds(extractIptvMappedIds(arr));
        setCustomIptvPrices(extractIptvCustomPrices(arr));
        captureIptvMargins(refreshed, arr);
      } else {
        toast.error(data.message || 'Failed to assign IPTV plans.');
      }
    } catch (e) {
      toast.error('Failed to assign IPTV plans.');
    } finally {
      setSavingIptvMapping(false);
    }
  };

  // 5. COMBO PLANS HANDLERS
  const handleOpenComboPlans = async (partner) => {
    if (!partner) return;
    setComboPlansPartner(partner);
    if (!selectedPartner || String(selectedPartner.partner_id) === String(partner.partner_id || partner.id)) {
      setSelectedPartner(partner);
    }
    if (typeof window !== 'undefined') {
      const pId = partner.partner_id || partner.id;
      window.location.hash = partnerPageHash(pId, `&combo=${pId}`);
    }
    setSearchComboPlan('');
    setLoadingComboPlans(true);
    try {
      const res = await OneBssApi.getComboPlans(partner.partner_id || partner.id);
      const arr = Array.isArray(res.data)
        ? res.data
        : (res.data?.data && Array.isArray(res.data.data) ? res.data.data : []);
      setComboPlans(arr);
      setComboPlanGroups(Array.isArray(res.data?.plans) ? res.data.plans : []);
      setComboGroupsReady(!!res.data?.plans_ready);
      setComboAdminChain(Array.isArray(res.data?.admin_chain) ? res.data.admin_chain : []);
    } catch (e) {
      setComboPlans([]);
      setComboPlanGroups([]);
      setComboAdminChain([]);
    } finally {
      setLoadingComboPlans(false);
    }
  };

  const handleCloseComboPlans = () => {
    setComboPlansPartner(null);
    if (typeof window !== 'undefined' && selectedPartner) {
      window.location.hash = partnerPageHash(selectedPartner.partner_id || selectedPartner.id);
    }
  };

  const fetchComboOptions = async (partnerId) => {
    setLoadingComboOptions(true);
    try {
      const res = await OneBssApi.getComboPlanOptions(partnerId);
      const opts = res.data?.data || res.data || { internet: [], iptv: [] };
      setComboPlanOptions(opts);
      return opts;
    } catch (e) {
      setComboPlanOptions({ internet: [], iptv: [] });
      return { internet: [], iptv: [] };
    } finally {
      setLoadingComboOptions(false);
    }
  };

  // the discounts of a saved combo; an older combo saved as a plain price: what its price already
  // takes off each part (part price - its share of the combo price), so the price stays the same
  const comboDiscountsFromItem = (c) => {
    const r2 = (v) => Math.round(v * 100) / 100;
    const box = (v) => (v > 0.004 ? String(r2(v)) : '');
    const d = c.discounts || {};
    if (Number(d.total) > 0) return { disc_internet: box(Number(d.internet) || 0), disc_iptv: box(Number(d.iptv) || 0), disc_ott: box(Number(d.ott) || 0) };
    const months = Number(c.months) || 1;
    const sp = c.split || {};
    const inet = Number(c.internet?.price);
    const tv = c.iptv ? Number(c.iptv.price_with_fta ?? c.iptv.price) * months : NaN;
    const ott = Number(c.ott?.price);
    return {
      disc_internet: isFinite(inet) && sp.internet !== undefined ? box(inet - Number(sp.internet)) : '',
      disc_iptv: isFinite(tv) && sp.iptv !== undefined ? box(tv - Number(sp.iptv)) : '',
      disc_ott: isFinite(ott) && sp.ott !== undefined ? box(ott - Number(sp.ott)) : '',
    };
  };

  // the parts of the combo being made and their prices: [{ key, label, price, disc, net }]
  const comboPartsOf = (form, inetList, partList, ottList) => {
    const isOtt = form.combo_type === 'ott';
    const isTri = form.combo_type === 'iptv_ott';
    const partField = isOtt ? 'ottsub_plan_id' : 'iptvsub_plan_id';
    const selI = inetList.find((i) => String(i.sub_plan_id) === String(form.isub_plan_id));
    const selT = partList.find((i) => String(i.sub_plan_id) === String(form[partField]));
    const selO = isTri ? ottList.find((i) => String(i.sub_plan_id) === String(form.ottsub_plan_id)) : null;
    if (!selI || !selT || (isTri && !selO)) return null;
    const months = isOtt ? 1 : comboMonthsOf(selI.validity);
    const r2 = (v) => Math.round(v * 100) / 100;
    const mk = (key, label, price, sub) => {
      const disc = Number(form[`disc_${key}`]) || 0;
      return { key, label, sub, price: r2(price), disc: r2(disc), net: r2(price - disc) };
    };
    const parts = [mk('internet', 'Internet', Number(selI.price || 0), selI.plan_name)];
    if (isOtt) parts.push(mk('ott', 'OTT', Number(selT.price || 0), selT.plan_name));
    else parts.push(mk('iptv', 'IPTV', Number(selT.price || 0) * months, `${selT.plan_name}${selT.fta_in_dpo || selT.fta_price ? ' + FTA' : ''}${months > 1 ? ` × ${months} months` : ''}`));
    if (selO) parts.push(mk('ott', 'OTT', Number(selO.price || 0), selO.plan_name));
    return { parts, total: r2(parts.reduce((a, p) => a + p.net, 0)), months };
  };

  // New Plan: the Plan with all its Sub plans in one form
  const handleOpenComboBuilder = async () => {
    if (!comboPlansPartner) return;
    setComboBuilderOpen(true);
    await fetchComboOptions(comboPlansPartner.partner_id || comboPlansPartner.id);
  };

  // plan: add a Sub plan to this Plan; nothing (or a click event): a new Plan
  const handleOpenCreateCombo = async (plan) => {
    if (!comboPlansPartner) return;
    const inPlan = plan && plan.plan_group_id ? plan : null;
    setEditingComboPlan(null);
    setComboForm({
      plan_group_id: inPlan ? String(inPlan.plan_group_id) : '',
      plan_name: '',
      combo_name: '',
      combo_type: inPlan ? inPlan.combo_type || 'iptv' : 'iptv',
      isub_plan_id: '',
      iptvsub_plan_id: '',
      ottsub_plan_id: '',
      price: '',
      margins: {},
      internet_amount: '', // '' = automatic split
      ott_amount: '', // Internet + IPTV + OTT: the OTT part ('' = automatic)
      _partText: undefined, // what is typed in the IPTV / OTT part box (the Internet part follows)
      // discount on each part: price = parts - discounts (combo_discount.php)
      disc_internet: '',
      disc_iptv: '',
      disc_ott: '',
      is_active: true,
      _autoName: false,
      _autoPrice: false,
    });
    setIsComboModalOpen(true);
    await fetchComboOptions(comboPlansPartner.partner_id || comboPlansPartner.id);
  };

  const handleOpenEditCombo = async (comboItem) => {
    if (!comboPlansPartner) return;
    setEditingComboPlan(comboItem);
    setComboForm({
      plan_group_id: comboItem.plan_group_id ? String(comboItem.plan_group_id) : '',
      plan_name: '',
      combo_name: comboItem.combo_name || '',
      isub_plan_id: String(comboItem.isub_plan_id || comboItem.internet?.sub_plan_id || ''),
      iptvsub_plan_id: String(comboItem.iptvsub_plan_id || comboItem.iptv?.sub_plan_id || ''),
      combo_type: comboItem.combo_type === 'ott' || comboItem.combo_type === 'iptv_ott' ? comboItem.combo_type : 'iptv',
      ottsub_plan_id: String(comboItem.ott?.sub_plan_id || ''),
      // with admins above the operator the box is the super admin price (operator price = it + margins)
      price: (() => {
        const v = comboItem.sa_price !== undefined && comboItem.sa_price !== null ? comboItem.sa_price : comboItem.price;
        return v === undefined || v === null || v === '' || isNaN(Number(v)) ? '' : (Math.round(Number(v) * 100) / 100).toFixed(2);
      })(),
      margins: Object.fromEntries(Object.entries(comboItem.margins && typeof comboItem.margins === 'object' ? comboItem.margins : {}).map(([k, v]) => [k, String(v)])),
      is_active: comboItem.is_active !== false && comboItem.is_active !== 0 && comboItem.is_active !== '0',
      internet_amount: comboItem.internet_amount !== undefined && comboItem.internet_amount !== null ? String(comboItem.internet_amount) : '',
      ott_amount: comboItem.ott_amount !== undefined && comboItem.ott_amount !== null ? String(comboItem.ott_amount) : '',
      _partText: undefined,
      ...comboDiscountsFromItem(comboItem),
      _autoName: false,
      _autoPrice: false,
    });
    setIsComboModalOpen(true);
    await fetchComboOptions(comboPlansPartner.partner_id || comboPlansPartner.id);
  };

  const handleSelectSubPlanInComboForm = (field, val, inetList, partList, ottList = []) => {
    // partList: the IPTV DPO list (Internet + IPTV / Internet + IPTV + OTT) or the OTT list (Internet + OTT);
    // ottList: the OTT list of an Internet + IPTV + OTT combo
    const isOtt = comboForm.combo_type === 'ott';
    const isTri = comboForm.combo_type === 'iptv_ott';
    const partField = isOtt ? 'ottsub_plan_id' : 'iptvsub_plan_id';
    const newInetId = field === 'isub_plan_id' ? val : comboForm.isub_plan_id;
    const newIptvId = field === partField ? val : comboForm[partField];
    const newOttId = field === 'ottsub_plan_id' ? val : comboForm.ottsub_plan_id;
    const selInet = inetList.find((i) => String(i.sub_plan_id) === String(newInetId));
    const selIptv = partList.find((i) => String(i.sub_plan_id) === String(newIptvId));
    const selOtt = isTri ? ottList.find((i) => String(i.sub_plan_id) === String(newOttId)) : null;

    setComboForm((prev) => {
      const updated = { ...prev, [field]: val };
      if (selInet && selIptv && (!isTri || selOtt)) {
        if (!prev.combo_name || prev._autoName) {
          updated.combo_name = `${selInet.plan_name} + ${selIptv.plan_name}${selOtt ? ` + ${selOtt.plan_name}` : ''}`;
          updated._autoName = true;
        }
        // the price is the parts' prices minus their discounts (never typed)
        const pp = comboPartsOf(updated, inetList, partList, ottList);
        if (pp) updated.price = pp.total.toFixed(2);
      }
      return updated;
    });
  };

  // Combo operator price = super admin price (comboForm.price) + each admin's margin.
  const comboMarginsOut = () => {
    const out = {};
    comboAdminChain.forEach((a) => {
      const v = (comboForm.margins || {})[a.partner_id];
      if (v !== undefined && v !== '' && !isNaN(Number(v))) out[a.partner_id] = Number(v);
    });
    return out;
  };
  const comboOperatorTotal = () =>
    Math.round(((Number(comboForm.price) || 0) + Object.values(comboMarginsOut()).reduce((sum, v) => sum + v, 0)) * 100) / 100;

  const handleSaveCombo = async () => {
    if (!comboPlansPartner) return;
    if (comboGroupsReady && !comboForm.plan_group_id && !(comboForm.plan_name || '').trim()) {
      toast.error('Choose the plan, or type the new plan name.');
      return;
    }
    if (!comboForm.combo_name.trim()) {
      toast.error(comboGroupsReady ? 'Please enter the sub plan name.' : 'Please enter a combo plan name.');
      return;
    }
    if (!comboForm.isub_plan_id) {
      toast.error('Please select an Internet broadband subplan.');
      return;
    }
    const isOttCombo = comboForm.combo_type === 'ott';
    const isTriCombo = comboForm.combo_type === 'iptv_ott';
    if (!isOttCombo && !comboForm.iptvsub_plan_id) {
      toast.error('Please select an IPTV subplan.');
      return;
    }
    if ((isOttCombo || isTriCombo) && !comboForm.ottsub_plan_id) {
      toast.error('Please select an OTT package.');
      return;
    }
    if (comboForm.price === '' || isNaN(Number(comboForm.price)) || Number(comboForm.price) < 0) {
      toast.error('Choose the plans: the combo price is made from their prices and discounts.');
      return;
    }
    const badDisc = ['internet', 'iptv', 'ott'].find((k) => comboForm[`disc_${k}`] !== '' && (isNaN(Number(comboForm[`disc_${k}`])) || Number(comboForm[`disc_${k}`]) < 0));
    if (badDisc) {
      toast.error('A discount must be ₹0 or more.');
      return;
    }
    setSavingCombo(true);
    try {
      const pId = comboPlansPartner.partner_id || comboPlansPartner.id;
      const payload = {
        partner_id: Number(pId),
        combo_name: comboForm.combo_name.trim(),
        isub_plan_id: Number(comboForm.isub_plan_id),
        ...(isOttCombo
          ? { combo_type: 'ott', ottsub_plan_id: Number(comboForm.ottsub_plan_id) }
          : isTriCombo
            ? { combo_type: 'iptv_ott', iptvsub_plan_id: Number(comboForm.iptvsub_plan_id), ottsub_plan_id: Number(comboForm.ottsub_plan_id) }
            : { iptvsub_plan_id: Number(comboForm.iptvsub_plan_id) }),
        price: Number(comboForm.price),
        is_active: comboForm.is_active ? 1 : 0,
        // discount on each part: the server makes the price (parts - discounts) and the wallet split from them
        discounts: {
          internet: Number(comboForm.disc_internet) || 0,
          ...(isOttCombo ? {} : { iptv: Number(comboForm.disc_iptv) || 0 }),
          ...(isOttCombo || isTriCombo ? { ott: Number(comboForm.disc_ott) || 0 } : {}),
        },
      };
      // its Plan: the one chosen, or a new one by name
      if (comboForm.plan_group_id) payload.plan_group_id = Number(comboForm.plan_group_id);
      else if ((comboForm.plan_name || '').trim()) payload.plan_name = comboForm.plan_name.trim();
      if (comboAdminChain.length) {
        payload.sa_price = Number(comboForm.price);
        payload.margins = comboMarginsOut();
        payload.price = comboOperatorTotal();
      }

      let res;
      if (editingComboPlan) {
        payload.combo_id = Number(editingComboPlan.combo_id || editingComboPlan.id);
        res = await OneBssApi.updateComboPlan(payload);
      } else {
        res = await OneBssApi.createComboPlan(payload);
      }

      if (res.data?.success !== false) {
        toast.success(editingComboPlan ? 'Sub plan updated.' : 'Sub plan created.');
        setIsComboModalOpen(false);
        handleOpenComboPlans(comboPlansPartner);
      } else {
        toast.error(res.data?.message || 'Failed to save combo plan.');
      }
    } catch (e) {
      toast.error('An error occurred while saving combo plan.');
    } finally {
      setSavingCombo(false);
    }
  };

  const handleToggleComboStatus = async (comboItem) => {
    try {
      const curStatus = comboItem.is_active === 1 || comboItem.is_active === true || comboItem.is_active === '1';
      const newStatus = curStatus ? 0 : 1;
      const res = await OneBssApi.updateComboPlan({
        combo_id: Number(comboItem.combo_id || comboItem.id),
        is_active: newStatus,
      });
      if (res.data?.success !== false) {
        toast.success(`Combo plan ${newStatus ? 'activated' : 'deactivated'} successfully!`);
        handleOpenComboPlans(comboPlansPartner);
      } else {
        toast.error(res.data?.message || 'Failed to update status.');
      }
    } catch (e) {
      toast.error('Failed to update combo plan status.');
    }
  };

  // a whole Plan: switch all its Sub plans on / off, rename, delete when empty
  const handleTogglePlan = async (g) => {
    const res = await OneBssApi.updateComboPlanGroup({ plan_group_id: g.plan_group_id, is_active: g.is_active ? 0 : 1 });
    if (res.data?.success !== false && res.ok !== false) {
      toast.success(res.data?.message || 'Plan updated.');
      handleOpenComboPlans(comboPlansPartner);
    } else toast.error(res.data?.message || 'Could not update the plan.');
  };
  const handleRenamePlan = async (g) => {
    const name = typeof window !== 'undefined' ? window.prompt('Plan name', g.plan_name) : null;
    if (name === null || !name.trim() || name.trim() === g.plan_name) return;
    const res = await OneBssApi.updateComboPlanGroup({ plan_group_id: g.plan_group_id, plan_name: name.trim() });
    if (res.data?.success !== false && res.ok !== false) {
      toast.success(res.data?.message || 'Plan renamed.');
      handleOpenComboPlans(comboPlansPartner);
    } else toast.error(res.data?.message || 'Could not rename the plan.');
  };
  const handleDeletePlan = async (g) => {
    const res = await OneBssApi.deleteComboPlanGroup(g.plan_group_id);
    if (res.data?.success !== false && res.ok !== false) {
      toast.success('Plan deleted.');
      handleOpenComboPlans(comboPlansPartner);
    } else toast.error(res.data?.message || 'Could not delete the plan.');
  };

  const handleDeleteCombo = async (comboId) => {
    setDeletingComboId(comboId);
    try {
      const res = await OneBssApi.deleteComboPlan(comboId);
      if (res.data?.success !== false) {
        toast.success('Combo plan deleted successfully!');
        handleOpenComboPlans(comboPlansPartner);
      } else {
        toast.error(res.data?.message || 'Failed to delete combo plan.');
      }
    } catch (e) {
      toast.error('Error deleting combo plan.');
    } finally {
      setDeletingComboId(null);
    }
  };

  // Partner Reset Password & Impersonate Handlers
  const handleOpenPartnerResetPass = (partner) => {
    setResetPartnerModal(partner);
    // Empty = let the server generate a strong password (shown once after reset).
    setPartnerNewPass('');
    setShowPartnerPass(true);
  };

  const handleConfirmPartnerResetPass = async () => {
    if (!resetPartnerModal) return;
    const typed = partnerNewPass.trim();
    if (typed && typed.length < 8) {
      toast.warn('Password must be at least 8 characters, or leave it empty to auto-generate one.');
      return;
    }
    setResettingPartnerPass(true);
    const pId = resetPartnerModal.partner_id || resetPartnerModal.id;
    const pName = resetPartnerModal.partner_name || resetPartnerModal.company_name || 'Partner';

    try {
      const res = await OneBssApi.resetPartnerPassword(pId, typed);
      if (!res.ok || !res.data?.new_password) {
        toast.error(res.data?.message || `Password reset failed for ${pName} (#${pId}).`);
        return;
      }
      // Shown once; never kept in app state or storage.
      const issued = res.data.new_password;
      setPartnerNewPass(issued);
      toast.success(`Password reset for ${pName} (#${pId}). New password: ${issued}`, { autoClose: false });
      setResetPartnerModal(null);
    } catch (e) {
      toast.error(`Password reset failed for ${pName} (#${pId}).`);
    } finally {
      setResettingPartnerPass(false);
    }
  };

  const handleImpersonatePartner = async (partner) => {
    if (!partner) return;
    const pId = partner.partner_id || partner.id;
    const targetRole = String(partner.account_role || '').toLowerCase();
    if (targetRole === 'superadmin') {
      toast.info('Super Admin accounts cannot be impersonated.');
      return;
    }
    if (String(pId) === String(user?.partner_id)) {
      toast.info('You are already logged in as this account.');
      return;
    }

    setImpersonatingId(pId);
    try {
      const res = await OneBssApi.impersonatePartner(pId);
      const data = res.data || {};

      if (!res.ok || !data.token) {
        toast.error(data.message || 'Could not start the impersonation session.');
        return;
      }

      // Remember the account we are leaving — one entry per level (super admin -> admin ->
      // operator), so "Switch To" can return to any of them (kept with the login, never sent to the API).
      if (user?.token) {
        const { token: _t, ...origUser } = user;
        saveOriginalSession(user.token, origUser);
      }

      const claims = decodeJwt(data.token) || {};
      const impUser = {
        username: claims.username || data.impersonating?.username || '',
        partner_name: claims.partner_name || data.impersonating?.partner_name || partner.partner_name,
        company_name: claims.company_name || partner.company_name || '',
        partner_id: claims.partner_id || pId,
        role: String(claims.role || data.impersonating?.role || '').toLowerCase(),
        is_impersonation: true,
        impersonated_by: claims.impersonated_by || null,
        root_impersonated_by: claims.root_impersonated_by || null,
        // a staff member stays limited by their own role in the other account
        ...(claims.staff_id && user?.staff ? { staff: user.staff } : {}),
      };
      // Straight into the partner's dashboard: no toast + delayed reload, so this account's
      // screens are never shown in between.
      switchSession(data.token, impUser, 'dashboard', impUser.partner_name || `partner #${pId}`);
    } catch (e) {
      toast.error('Could not start the impersonation session.');
    } finally {
      setImpersonatingId(null);
    }
  };

  const handleSyncIptvUsers = async (partner) => {
    if (!partner) return;
    const pId = partner.partner_id || partner.id;
    setSyncingIptvId(pId);
    try {
      const name = partner.partner_name || `Partner #${pId}`;
      const res = await OneBssApi.syncIptvBulkCustomers(pId);
      const data = res.data || {};
      if (data.already_running) {
        toast.info(`An IPTV sync for ${name} is already running — you'll see the result here when it ends.`);
      } else if (data.success === false) {
        toast.error(data.message || `IPTV user sync failed for ${name}.`);
        return;
      } else if (!data.background) {
        toast.success(data.message || `IPTV users synced for ${name}.`);
        return;
      } else {
        toast.info(data.message || `IPTV sync started for ${name}.`);
      }
      // runs on the server; report the result when it ends (the button stays free meanwhile)
      setSyncingIptvId(null);
      const done = await OneBssApi.waitIptvBulkSync(pId);
      const last = done.data?.last;
      if (!done.ok || !last) {
        toast.warn(done.data?.message || `Could not get the IPTV sync result for ${name}.`);
      } else if (last.error) {
        toast.error(`IPTV sync for ${name}: ${last.error}`);
      } else {
        const sm = last.summary || {};
        const msg = `IPTV sync finished for ${name}: ${sm.synced_ok || 0} synced, ${sm.failed || 0} failed, ${sm.stbs_added || 0} new STB(s).`;
        if (sm.failed) toast.warn(msg); else toast.success(msg);
      }
    } catch (e) {
      toast.error('Sync failed: Network error');
    } finally {
      setSyncingIptvId((cur) => (cur === pId ? null : cur));
    }
  };

  // OTT: OTTAggre has no customer list, so every customer mobile is looked up on the server
  const handleSyncOttUsers = async (partner) => {
    if (!partner) return;
    const pId = partner.partner_id || partner.id;
    setSyncingOttId(pId);
    try {
      const name = partner.partner_name || `Partner #${pId}`;
      const res = await OneBssApi.syncOttBulkCustomers(pId);
      const data = res.data || {};
      if (data.already_running) {
        toast.info(`An OTT sync for ${name} is already running — you'll see the result here when it ends.`);
      } else if (data.success === false) {
        toast.error(data.message || `OTT user sync failed for ${name}.`);
        return;
      } else {
        toast.info(data.message || `OTT sync started for ${name}.`);
      }
      setSyncingOttId(null);
      const done = await OneBssApi.waitOttBulkSync(pId);
      const last = done.data?.last;
      if (!done.ok || !last) {
        toast.warn(done.data?.message || `Could not get the OTT sync result for ${name}.`);
      } else if (last.error) {
        toast.error(`OTT sync for ${name}: ${last.error}`);
      } else {
        const sm = last.summary || {};
        const msg = `OTT sync finished for ${name}: ${sm.customers_found || 0} checked, ${sm.synced_ok || 0} in OTT (${sm.created || 0} new), ${sm.not_on_ott || 0} not in OTT${sm.failed ? `, ${sm.failed} failed` : ''}.`;
        if (sm.failed) toast.warn(msg); else toast.success(msg);
      }
    } catch (e) {
      toast.error('Sync failed: Network error');
    } finally {
      setSyncingOttId((cur) => (cur === pId ? null : cur));
    }
  };

  const handleSyncInternetUsers = async (partner) => {
    if (!partner) return;
    const pId = partner.partner_id || partner.id;
    setSyncingInetId(pId);
    try {
      const res = await OneBssApi.syncInternetCustomersBulk(pId);
      const data = res.data || {};
      if (data.success !== false) {
        toast.success(data.message || `Internet users synced successfully for ${partner.partner_name || 'Partner'} (#${pId})!`);
      } else {
        toast.error(data.message || `Internet user sync failed for Partner #${pId}.`);
      }
    } catch (e) {
      toast.error('Sync failed: Network error');
    } finally {
      setSyncingInetId(null);
    }
  };

  const handleOpenKycProviders = async (partner) => {
    if (!partner) return;
    const pId = partner.partner_id || partner.id;
    setKycPartner(partner);
    setLoadingKycProviders(true);
    setCustomProviderInput('');
    try {
      const res = await OneBssApi.kycProviders(pId);
      const data = res.data || {};
      if (!res.ok) {
        toast.error(data.message || 'Could not load KYC providers.');
      }
      const list = Array.isArray(data.providers)
        ? data.providers
        : (Array.isArray(data.data?.providers) ? data.data.providers : []);
      const lowerList = list.map((p) => String(p).toLowerCase());
      setInitialKycProviders(lowerList);
      setAssignedKycProviders(lowerList);
    } catch (e) {
      setInitialKycProviders([]);
      setAssignedKycProviders([]);
    } finally {
      setLoadingKycProviders(false);
    }
  };

  const handleSaveKycProviders = async () => {
    if (!kycPartner) return;
    const pId = kycPartner.partner_id || kycPartner.id;
    setSavingKycProviders(true);
    try {
      const toAssign = assignedKycProviders.filter((p) => !initialKycProviders.includes(p));
      const toUnassign = initialKycProviders.filter((p) => !assignedKycProviders.includes(p));

      const promises = [];
      if (toAssign.length > 0) {
        promises.push(OneBssApi.assignKycProviders(pId, toAssign));
      }
      if (toUnassign.length > 0) {
        promises.push(OneBssApi.unassignKycProviders(pId, toUnassign));
      }

      if (promises.length > 0) {
        const results = await Promise.all(promises);
        const failed = results.find((r) => !r.ok);
        if (failed) {
          toast.error(failed.data?.message || 'Failed to update KYC providers.');
          return;
        }
      }

      toast.success(`KYC providers updated successfully for ${kycPartner.partner_name || 'operator'}!`);
      setKycPartner(null);
      fetchPartners();
    } catch (e) {
      toast.error('Failed to update KYC providers.');
    } finally {
      setSavingKycProviders(false);
    }
  };

  const handleOpenAssignBranches = async (partner) => {
    if (!partner) return;
    const pId = partner.partner_id || partner.id;
    setBranchPartner(partner);
    setLoadingBranches(true);
    setPioneerKey('');
    setIptvOpId('');
    setIptvOpsAll(false);
    setIptvOpsQ('');
    loadIptvKeyInfo(pId, '', null, true);
    try {
      const res = await OneBssApi.getIptvBranchMapping(pId);
      const data = res.data || {};
      const rawList = Array.isArray(data.data)
        ? data.data
        : (Array.isArray(data.branches) ? data.branches : (Array.isArray(data) ? data : []));

      setAvailableBranches(rawList);

      const assignedIds = [];
      rawList.forEach((b) => {
        const id = b.branch_id !== undefined && b.branch_id !== null ? b.branch_id : (b.id !== undefined && b.id !== null ? b.id : b.branch_code);
        
        const isAssigned = Boolean(
          b.is_assigned === true || b.is_assigned == 1 ||
          b.is_mapped === true || b.is_mapped == 1 ||
          b.mapped === true || b.mapped == 1 ||
          b.selected === true || b.selected == 1
        );

        if (isAssigned) {
          assignedIds.push(id);
        }
      });

      setSelectedBranchIds(assignedIds);
    } catch (e) {
      setAvailableBranches([]);
      setSelectedBranchIds([]);
    } finally {
      setLoadingBranches(false);
    }
  };

  const loadIptvKeyInfo = async (pId, key, opId, first = false, retried = false) => {
    setIptvKeyInfo({ loading: true });
    const res = await OneBssApi.syncIptvBranches(pId, key, { preview: true, ...(opId !== null ? { iptv_operator_id: opId } : {}) });
    const d = res.data || {};
    if (!res.ok || d.success === false) { setIptvKeyInfo({ error: d.message || 'Could not reach the IPTV provider.' }); return; }
    // a NEW key whose account doesn't have the typed / saved IPTV operator id: pick the right one
    // for this partner (its name matches one of the key's operators), else the key's main account
    if (!d.picked && !retried && opId) {
      const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const bp = branchPartner || {};
      const names = [bp.company_name, bp.partner_name, bp.username, bp.login_username].map(norm).filter((v) => v.length >= 3);
      const ops = Array.isArray(d.operators) ? d.operators : [];
      const hit = ops.find((o) => names.includes(norm(o.name)))
        || ops.find((o) => { const n = norm(o.name); return n.length >= 4 && names.some((x) => x.includes(n) || n.includes(x)); });
      // no matching name: the key's own (main) account id - shown in the box, e.g. 3691
      const nextId = hit ? String(hit.id) : String(d.main_id || '');
      setIptvOpId(nextId);
      return loadIptvKeyInfo(pId, key, nextId, first, true);
    }
    setIptvKeyInfo(retried ? { ...d, auto_picked: true } : d);
    if (first && !retried) setIptvOpId(d.saved?.iptv_operator_id || '');
  };

  const handleSaveIptvKey = async () => {
    if (!branchPartner) return;
    const pId = branchPartner.partner_id || branchPartner.id;
    setSyncingBranches(true);
    try {
      const res = await OneBssApi.syncIptvBranches(pId, pioneerKey.trim(), { iptv_operator_id: iptvOpId.trim(), save_mapping: true });
      const d = res.data || {};
      if (!res.ok || d.success === false) { toast.error(d.message || 'Could not save the IPTV key.'); return; }
      toast.success(`${d.message || 'Saved.'}${d.old_account_branches_removed ? ` ${d.old_account_branches_removed} branch(es) of the old account removed.` : ''}`);
      setPioneerKey('');
      const fresh = await OneBssApi.getIptvBranchMapping(pId);
      const fd = fresh.data || {};
      const list = Array.isArray(fd.branches) ? fd.branches : (Array.isArray(fd.data) ? fd.data : []);
      setAvailableBranches(list);
      setSelectedBranchIds(list.filter((b) => b.is_assigned === true || b.is_assigned == 1)
        .map((b) => (b.branch_id !== undefined && b.branch_id !== null ? b.branch_id : (b.id !== undefined && b.id !== null ? b.id : b.branch_code))));
      loadIptvKeyInfo(pId, '', null, true);
    } catch (e) {
      toast.error('Could not save the IPTV key: network error');
    } finally {
      setSyncingBranches(false);
    }
  };

  const handleSyncBranches = async () => {
    if (!branchPartner) return;
    const pId = branchPartner.partner_id || branchPartner.id;
    setSyncingBranches(true);
    try {
      const res = await OneBssApi.syncIptvBranches(pId, pioneerKey);
      const data = res.data || {};
      if (data.success !== false) {
        toast.success(data.message || 'Branches synced from Pioneer Gateway successfully!');
        const freshRes = await OneBssApi.getIptvBranchMapping(pId);
        const freshData = freshRes.data || {};
        const freshBranches = Array.isArray(freshData.branches)
          ? freshData.branches
          : (Array.isArray(freshData.data) ? freshData.data : (Array.isArray(freshData) ? freshData : []));
        setAvailableBranches(freshBranches);
        // ticks follow what the server has (the first sync gives the operator all its branches)
        setSelectedBranchIds(freshBranches
          .filter((b) => b.is_assigned === true || b.is_assigned == 1)
          .map((b) => (b.branch_id !== undefined && b.branch_id !== null ? b.branch_id : (b.id !== undefined && b.id !== null ? b.id : b.branch_code))));
      } else {
        toast.info(data.message || 'Branch sync completed.');
      }
    } catch (e) {
      toast.error('Branch sync failed: Network error');
    } finally {
      setSyncingBranches(false);
    }
  };

  const handleSaveBranchMapping = async () => {
    if (!branchPartner) return;
    const pId = branchPartner.partner_id || branchPartner.id;
    setSavingBranches(true);
    try {
      const res = await OneBssApi.assignIptvBranchMapping(pId, selectedBranchIds);
      const data = res.data || {};
      if (data.success !== false) {
        toast.success(data.message || `Branches mapped successfully for ${branchPartner.partner_name || 'Partner'} (#${pId})!`);
        setBranchPartner(null);
      } else {
        toast.error(data.message || 'Failed to save branch mapping.');
      }
    } catch (e) {
      toast.error('Failed to save branch mapping.');
    } finally {
      setSavingBranches(false);
    }
  };

  const startOperatorSetup = (partner) => {
    if (!partner || !(partner.partner_id || partner.id)) return;
    setSetupFlow({ partner, step: 'pg' });
    setPgGatewaysPartner(partner);
  };
  // a step's window closed (saved or skipped): open the next one
  const prevSetupOpen = React.useRef({ kyc: false, iptv: false });
  useEffect(() => {
    if (!setupFlow) { prevSetupOpen.current = { kyc: false, iptv: false }; return; }
    const was = prevSetupOpen.current;
    if (setupFlow.step === 'kyc' && was.kyc && !kycPartner) {
      setSetupFlow({ ...setupFlow, step: 'iptv' });
      handleOpenAssignBranches(setupFlow.partner);
    } else if (setupFlow.step === 'iptv' && was.iptv && !branchPartner) {
      toast.success(`${setupFlow.partner.partner_name || 'The operator'} is set up.`);
      setSetupFlow(null);
    }
    prevSetupOpen.current = { kyc: !!kycPartner, iptv: !!branchPartner };
  }, [kycPartner, branchPartner, setupFlow]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadEbSplitAcc = (p) => {
    const pid = p?.partner_id || p?.id;
    if (!pid || !pGateways || String(p.account_role || 'operator').toLowerCase() !== 'operator') { setEbSplitAcc(null); return; }
    OneBssApi.getPgAssignmentsFor(pid).then((res) => {
      const op = res.ok ? (res.data?.data?.operators || [])[0] : null;
      const accs = res.ok ? res.data?.data?.accounts || [] : [];
      const id = op ? (op.wallets || []).map((w) => Number(op.assigned?.[`topup_${w}`] || 0)).find((x) => accs.some((a) => a.id === x && a.gateway === 'easebuzz')) : 0;
      setEbSplitAcc(id ? { pid, account: accs.find((a) => a.id === id) } : null);
    });
  };
  useEffect(() => { loadEbSplitAcc(selectedPartner); }, [selectedPartner?.partner_id, selectedPartner?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const closePgGateways = () => {
    loadEbSplitAcc(selectedPartner);
    setPgGatewaysPartner(null);
    if (setupFlow && setupFlow.step === 'pg') {
      setSetupFlow({ ...setupFlow, step: 'kyc' });
      handleOpenKycProviders(setupFlow.partner);
    }
  };

  const renderKycProvidersModal = () => {
    if (!kycPartner) return null;
    const providers = [
      { id: 'digilocker', title: 'DigiLocker Online Aadhaar', desc: 'Instant OTP/consent-based Aadhaar verification via DigiLocker gateway', icon: 'shield' },
      { id: 'scoreme', title: 'ScoreMe Aadhaar OTP', desc: 'Direct Aadhaar OTP validation with demographic auto-fill', icon: 'smartphone' },
      { id: 'quickekyc', title: 'QuickeKYC Aadhaar OTP', desc: 'Aadhaar OTP through QuickeKYC, with an optional number / linked-mobile check first', icon: 'zap' },
      { id: 'manual', title: 'Manual / Offline KYC', desc: 'Allow physical document inspection and manual approval by operator', icon: 'file-text' },
    ];
    return (
      <Modal visible transparent animationType="fade" onRequestClose={() => setKycPartner(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ width: '100%', maxWidth: 520, backgroundColor: COLORS.bgSecondary || '#1e293b', borderRadius: 16, padding: 24, borderWidth: 1, borderColor: COLORS.border || '#334155' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: 'rgba(246, 92, 241, 0.15)', justifyContent: 'center', alignItems: 'center' }}>
                  <Feather name="user-check" size={18} color="#f65cf4" />
                </View>
                <View>
                  {setupStepLabel('kyc') ? <Text style={{ fontSize: 11, fontWeight: '800', color: '#f65cf4', letterSpacing: 0.4 }}>{setupStepLabel('kyc').toUpperCase()}</Text> : null}
                  <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.textMain || '#ffffff' }}>Assign KYC Providers</Text>
                  <Text style={{ fontSize: 12, color: COLORS.textMuted || '#94a3b8' }}>
                    {kycPartner.partner_name || kycPartner.company_name} (#{kycPartner.partner_id || kycPartner.id})
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setKycPartner(null)}>
                <Feather name="x" size={20} color={COLORS.textMuted || '#94a3b8'} />
              </TouchableOpacity>
            </View>

            {loadingKycProviders ? (
              <ActivityIndicator size="small" color="#f65cf4" style={{ marginVertical: 20 }} />
            ) : (
              <View style={{ gap: 10, marginBottom: 20 }}>
                {providers.map((p) => {
                  const isChecked = assignedKycProviders.includes(p.id);
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        padding: 12,
                        borderRadius: 10,
                        backgroundColor: isChecked ? 'rgba(246, 92, 241, 0.08)' : 'rgba(0,0,0,0.03)',
                        borderWidth: 1,
                        borderColor: isChecked ? '#f65cf4' : 'rgba(0,0,0,0.1)',
                      }}
                      onPress={() => {
                        setAssignedKycProviders((prev) =>
                          isChecked ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                        );
                      }}
                    >
                      <Feather
                        name={isChecked ? 'check-square' : 'square'}
                        size={18}
                        color={isChecked ? '#f65cf4' : COLORS.textDim}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.textMain }}>{p.title}</Text>
                        <Text style={{ fontSize: 11, color: COLORS.textMuted, marginTop: 2 }}>{p.desc}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}


              </View>
            )}

            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
              <TouchableOpacity
                style={styles.btnSecondary}
                onPress={() => setKycPartner(null)}
                disabled={savingKycProviders}
              >
                <Text style={styles.btnSecondaryText}>{setupStepLabel('kyc') ? 'Skip' : 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnPrimary, { backgroundColor: '#f65cf4' }]}
                onPress={handleSaveKycProviders}
                disabled={savingKycProviders || loadingKycProviders}
              >
                {savingKycProviders ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Feather name="check" size={14} color="#fff" />
                    <Text style={styles.btnPrimaryText}>Save KYC Mapping</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  const renderAssignBranchesModal = () => {
    if (!branchPartner) return null;
    return (
      <Modal visible transparent animationType="fade" onRequestClose={() => setBranchPartner(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ width: '100%', maxWidth: 540, maxHeight: '100%', flexShrink: 1, overflow: 'hidden', backgroundColor: COLORS.bgSecondary || '#1e293b', borderRadius: 16, padding: 24, borderWidth: 1, borderColor: COLORS.border || '#334155' }}>
            {/* Header */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: 'rgba(6, 182, 212, 0.15)', justifyContent: 'center', alignItems: 'center' }}>
                  <Feather name="git-branch" size={18} color="#06b6d4" />
                </View>
                <View>
                  {setupStepLabel('iptv') ? <Text style={{ fontSize: 11, fontWeight: '800', color: '#06b6d4', letterSpacing: 0.4 }}>{setupStepLabel('iptv').toUpperCase()}</Text> : null}
                  <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.textMain || '#ffffff' }}>Assign IPTV Branches</Text>
                  <Text style={{ fontSize: 12, color: COLORS.textMuted || '#94a3b8' }}>
                    {branchPartner.partner_name || branchPartner.company_name} (#{branchPartner.partner_id || branchPartner.id})
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setBranchPartner(null)}>
                <Feather name="x" size={20} color={COLORS.textMuted || '#94a3b8'} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">

            {/* IPTV key: who it belongs to, change key / IPTV operator id, fetch branches */}
            <View style={{ marginBottom: 16, padding: 12, borderRadius: 10, backgroundColor: 'rgba(6, 182, 212, 0.05)', borderWidth: 1, borderColor: 'rgba(6, 182, 212, 0.2)', gap: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#06b6d4', letterSpacing: 0.5 }}>IPTV KEY · PIONEER GATEWAY</Text>
              {iptvKeyInfo?.loading ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><ActivityIndicator size="small" color="#06b6d4" /><Text style={{ fontSize: 12, color: COLORS.textMuted }}>Checking the key with Pioneer…</Text></View>
              ) : iptvKeyInfo?.error ? (
                <Text style={{ fontSize: 12, color: '#b91c1c' }}>{iptvKeyInfo.error}</Text>
              ) : iptvKeyInfo ? (
                <View style={{ gap: 2 }}>
                  <Text style={{ fontSize: 12.5, color: COLORS.textMain }}>
                    Key belongs to <Text style={{ fontWeight: '800' }}>{iptvKeyInfo.company || '—'}</Text>{iptvKeyInfo.main_id ? ` (#${iptvKeyInfo.main_id})` : ''}
                  </Text>
                  {iptvKeyInfo.picked ? (
                    <Text style={{ fontSize: 12, color: COLORS.textMuted }}>
                      Branches from {iptvKeyInfo.picked.main ? 'the main account' : <Text style={{ fontWeight: '700', color: COLORS.textMain }}>{iptvKeyInfo.picked.name || 'operator'} (#{iptvKeyInfo.picked.id})</Text>} · {iptvKeyInfo.picked.branches} branch(es) at Pioneer
                    </Text>
                  ) : null}
                  {iptvKeyInfo.picked && iptvKeyInfo.auto_picked ? (
                    <Text style={{ fontSize: 11.5, color: '#b45309' }}>
                      The old IPTV operator id is not under this key - {iptvKeyInfo.picked.main ? 'the main account' : 'the matching operator'} was filled in. Check it, or press Change to pick another.
                    </Text>
                  ) : !iptvKeyInfo.picked && iptvKeyInfo.message ? <Text style={{ fontSize: 12, color: '#b45309' }}>{iptvKeyInfo.message}</Text> : null}
                </View>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <TextInput
                  style={{ flex: 2, minWidth: 180, height: 36, backgroundColor: '#ffffff', borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)', borderRadius: 8, paddingHorizontal: 10, fontSize: 12, color: '#000000', outlineStyle: 'none' }}
                  placeholder={iptvKeyInfo?.saved?.has_key ? 'New IPTV key (empty = keep the saved one)' : 'IPTV key'}
                  value={pioneerKey}
                  onChangeText={setPioneerKey}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholderTextColor="#9ca3af"
                />
                <TextInput
                  style={{ flex: 1, minWidth: 120, height: 36, backgroundColor: '#ffffff', borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)', borderRadius: 8, paddingHorizontal: 10, fontSize: 12, color: '#000000', outlineStyle: 'none' }}
                  placeholder="IPTV operator id (empty = main)"
                  value={iptvOpId}
                  onChangeText={(v) => setIptvOpId(v.replace(/[^0-9A-Za-z_-]/g, ''))}
                  placeholderTextColor="#9ca3af"
                />
              </View>
              {iptvKeyInfo?.operators?.length ? (() => {
                const all = [{ id: '', name: `${iptvKeyInfo.company || 'Main account'} (main)` }, ...iptvKeyInfo.operators];
                const isOn = (o) => (iptvOpId || '') === o.id || (!iptvOpId && o.id === '');
                const q = iptvOpsQ.trim().toLowerCase();
                const shown = !iptvOpsAll ? all.filter(isOn)
                  : (q ? all.filter((o) => `${o.name || ''} ${o.id || ''}`.toLowerCase().includes(q)) : all);
                const chip = (o) => {
                  const on = isOn(o);
                  const label = `${o.name || o.id}${o.id ? ` · #${o.id}` : ''}`;
                  return (
                    <TouchableOpacity key={o.id || 'main'} onPress={() => { setIptvOpId(o.id); setIptvOpsAll(false); setIptvOpsQ(''); }} title={label}
                      style={{ width: 200, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: on ? '#06b6d4' : 'rgba(0,0,0,0.12)', backgroundColor: on ? 'rgba(6,182,212,0.1)' : '#ffffff' }}>
                      <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: '700', color: on ? '#0e7490' : '#475569' }}>{label}</Text>
                    </TouchableOpacity>
                  );
                };
                return (
                  <View style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {!iptvOpsAll ? shown.map(chip) : (
                        <View style={{ flex: 1, minWidth: 200, flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)', backgroundColor: '#ffffff' }}>
                          <Feather name="search" size={13} color="#94a3b8" />
                          <TextInput value={iptvOpsQ} onChangeText={setIptvOpsQ} placeholder={`Search ${all.length} companies by name or #id`} placeholderTextColor="#9ca3af" autoFocus
                            style={{ flex: 1, fontSize: 12, color: '#000000', outlineStyle: 'none' }} />
                          {iptvOpsQ ? <TouchableOpacity onPress={() => setIptvOpsQ('')}><Feather name="x" size={13} color="#94a3b8" /></TouchableOpacity> : null}
                        </View>
                      )}
                      <TouchableOpacity onPress={() => { setIptvOpsAll((v) => !v); setIptvOpsQ(''); }} style={{ paddingHorizontal: 6, paddingVertical: 5 }}>
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0e7490' }}>{iptvOpsAll ? 'Hide list' : `Change (${all.length})`}</Text>
                      </TouchableOpacity>
                    </View>
                    {iptvOpsAll ? (
                      <ScrollView style={{ height: 240, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(6,182,212,0.2)', backgroundColor: 'rgba(255,255,255,0.6)' }}
                        contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 8 }} nestedScrollEnabled showsVerticalScrollIndicator>
                        {shown.length ? shown.map(chip) : <Text style={{ fontSize: 12, color: '#64748b', padding: 6 }}>No company matches "{iptvOpsQ}".</Text>}
                      </ScrollView>
                    ) : null}
                  </View>
                );
              })() : null}
              <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <TouchableOpacity
                  style={{ height: 34, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#06b6d4', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#ffffff' }}
                  onPress={() => loadIptvKeyInfo(branchPartner.partner_id || branchPartner.id, pioneerKey.trim(), iptvOpId.trim())}
                  disabled={syncingBranches || iptvKeyInfo?.loading}
                >
                  <Feather name="search" size={13} color="#0e7490" />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#0e7490' }}>Check key</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ height: 34, paddingHorizontal: 12, backgroundColor: '#06b6d4', borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                  onPress={pioneerKey.trim() || (iptvOpId.trim() !== (iptvKeyInfo?.saved?.iptv_operator_id || '')) ? handleSaveIptvKey : handleSyncBranches}
                  disabled={syncingBranches}
                >
                  {syncingBranches ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="refresh-cw" size={13} color="#fff" />}
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>
                    {syncingBranches ? 'Fetching…' : pioneerKey.trim() || (iptvOpId.trim() !== (iptvKeyInfo?.saved?.iptv_operator_id || '')) ? 'Save & fetch branches' : 'Fetch branches'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* List of Available Branches */}
            {loadingBranches ? (
              <ActivityIndicator size="small" color="#06b6d4" style={{ marginVertical: 20 }} />
            ) : availableBranches.length === 0 ? (
              <View style={{ padding: 20, alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.02)', borderRadius: 10, marginBottom: 16 }}>
                <Feather name="info" size={20} color={COLORS.textMuted} />
                <Text style={{ fontSize: 12, color: COLORS.textMuted, marginTop: 6, textAlign: 'center' }}>
                  No branches found for this partner. Click "Sync Branches" above to sync from Pioneer.
                </Text>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 260, marginBottom: 16 }} nestedScrollEnabled>
                <View style={{ gap: 8 }}>
                  {availableBranches.map((b, idx) => {
                    const bId = b.id !== undefined && b.id !== null ? b.id : (b.branch_id !== undefined && b.branch_id !== null ? b.branch_id : (b.branch_code || idx + 1));
                    const bName = b.branch_name || b.name || b.branch_code || `Branch #${bId}`;
                    const bCode = b.branch_code || b.code || bId;
                    const isChecked = selectedBranchIds.some(
                      (x) => String(x) === String(bId) || String(x) === String(bCode) || (b.branch_id && String(x) === String(b.branch_id)) || (b.id && String(x) === String(b.id))
                    );
                    
                    return (
                      <TouchableOpacity
                        key={bId || `branch_${idx}`}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 12,
                          padding: 12,
                          borderRadius: 10,
                          backgroundColor: isChecked ? 'rgba(6, 182, 212, 0.08)' : 'rgba(0,0,0,0.03)',
                          borderWidth: 1,
                          borderColor: isChecked ? '#06b6d4' : 'rgba(0,0,0,0.1)',
                        }}
                        onPress={() => {
                          setSelectedBranchIds((prev) => {
                            const exists = prev.some(
                              (x) => String(x) === String(bId) || String(x) === String(bCode) || (b.branch_id && String(x) === String(b.branch_id)) || (b.id && String(x) === String(b.id))
                            );
                            if (exists) {
                              return prev.filter(
                                (x) => String(x) !== String(bId) && String(x) !== String(bCode) && String(x) !== String(b.branch_id) && String(x) !== String(b.id)
                              );
                            } else {
                              return [...prev, bId];
                            }
                          });
                        }}
                      >
                        <Feather
                          name={isChecked ? 'check-square' : 'square'}
                          size={18}
                          color={isChecked ? '#06b6d4' : COLORS.textDim}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.textMain }}>{bName}</Text>
                          <Text style={{ fontSize: 11, color: COLORS.textMuted, marginTop: 2 }}>Branch Code: {bCode}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            )}
            </ScrollView>
            {/* Modal Actions */}
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
              <TouchableOpacity
                style={styles.btnSecondary}
                onPress={() => setBranchPartner(null)}
                disabled={savingBranches}
              >
                <Text style={styles.btnSecondaryText}>{setupStepLabel('iptv') ? 'Skip' : 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnPrimary, { backgroundColor: '#06b6d4' }]}
                onPress={handleSaveBranchMapping}
                disabled={savingBranches || loadingBranches}
              >
                {savingBranches ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Feather name="check" size={14} color="#fff" />
                    <Text style={styles.btnPrimaryText}>Save Branch Mapping</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  const renderComboModal = () => {
    if (!isComboModalOpen) return null;
    const { inetList, iptvList: dpoList, ottList } = flattenComboOptions(comboPlanOptions);
    const isOttCombo = comboForm.combo_type === 'ott';
    const isTriCombo = comboForm.combo_type === 'iptv_ott'; // Internet + IPTV + OTT
    // the second part: IPTV DPO (Internet + IPTV) or OTT package (Internet + OTT); a third: OTT (Internet + IPTV + OTT)
    const iptvList = isOttCombo ? ottList : dpoList;
    const ottDropdownOpts = ottList.map((i) => ({ value: String(i.sub_plan_id), label: i.display_name }));
    const selOttTri = isTriCombo ? ottList.find((i) => String(i.sub_plan_id) === String(comboForm.ottsub_plan_id)) : null;
    const partField = isOttCombo ? 'ottsub_plan_id' : 'iptvsub_plan_id';
    const partLabel = isOttCombo ? 'OTT' : 'IPTV';
    const comboMonths = (v) => (isOttCombo ? 1 : comboMonthsOf(v));
    const inetDropdownOpts = inetList.map((i) => ({ value: String(i.sub_plan_id), label: i.display_name }));
    const iptvDropdownOpts = iptvList.map((i) => ({ value: String(i.sub_plan_id), label: i.display_name }));

    return (
      <Modal
        visible={isComboModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => !savingCombo && setIsComboModalOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ width: '100%', maxWidth: 540, backgroundColor: COLORS.bgSecondary || '#1e293b', borderRadius: 16, padding: 24, borderWidth: 1, borderColor: COLORS.border || '#334155' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: 'rgba(236, 72, 153, 0.15)', justifyContent: 'center', alignItems: 'center' }}>
                  <Feather name="layers" size={20} color="#ec4899" />
                </View>
                <View>
                  <Text style={{ fontSize: 17, fontWeight: '700', color: COLORS.textMain || '#ffffff' }}>
                    {editingComboPlan ? 'Edit Sub Plan' : comboForm.plan_group_id ? 'Add Sub Plan' : 'New Combo Plan'}
                  </Text>
                  <Text style={{ fontSize: 12, color: COLORS.textMuted || '#94a3b8' }}>
                    Partner #{comboPlansPartner?.partner_id} ({comboPlansPartner?.partner_name})
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => !savingCombo && setIsComboModalOpen(false)}>
                <Feather name="x" size={20} color={COLORS.textMuted || '#94a3b8'} />
              </TouchableOpacity>
            </View>

            {loadingComboOptions ? (
              <View style={{ padding: 40, alignItems: 'center' }}>
                <ActivityIndicator size="large" color="#ec4899" />
                <Text style={{ fontSize: 13, color: COLORS.textMuted || '#94a3b8', marginTop: 10 }}>Loading plan options...</Text>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ gap: 14 }}>
                {/* Combo type: Internet + IPTV, Internet + OTT or Internet + IPTV + OTT (fixed once created) */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: '#f1f5f9', borderRadius: 10, padding: 3, alignSelf: 'flex-start' }}>
                  {[['iptv', 'Internet + IPTV', 'tv'], ['ott', 'Internet + OTT', 'play-circle'], ['iptv_ott', 'Internet + IPTV + OTT', 'layers']].map(([t, label, icon]) => {
                    const on = comboForm.combo_type === t || (!comboForm.combo_type && t === 'iptv');
                    return (
                      <TouchableOpacity
                        key={t}
                        disabled={!!editingComboPlan || (!!comboForm.plan_group_id && !on)}
                        onPress={() => setComboForm((prev) => ({ ...prev, combo_type: t, plan_group_id: prev.combo_type === t ? prev.plan_group_id : '', iptvsub_plan_id: '', ottsub_plan_id: '', ...(prev._autoName ? { combo_name: '' } : {}), ...(prev._autoPrice ? { price: '' } : {}) }))}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 8, backgroundColor: on ? '#ec4899' : 'transparent', opacity: (editingComboPlan || comboForm.plan_group_id) && !on ? 0.4 : 1 }}
                      >
                        <Feather name={icon} size={13} color={on ? '#fff' : '#475569'} />
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: on ? '#fff' : '#475569' }}>{label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* the Plan this Sub plan belongs to (combo_plan_groups) */}
                {comboGroupsReady ? (() => {
                  const type = comboForm.combo_type || 'iptv';
                  const plans = comboPlanGroups.filter((g) => (g.combo_type || 'iptv') === type);
                  const isNew = !comboForm.plan_group_id;
                  return (
                    <View>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.textMuted || '#94a3b8', marginBottom: 6 }}>PLAN *</Text>
                      <SearchSelect
                        value={isNew ? '__new' : comboForm.plan_group_id}
                        options={[...plans.map((g) => ({ value: String(g.plan_group_id), label: g.plan_name, sub: `${g.sub_plans} sub plan${g.sub_plans === 1 ? '' : 's'}` })), { value: '__new', label: '+ New plan', sub: 'Type its name below' }]}
                        onChange={(val) => setComboForm((prev) => ({ ...prev, plan_group_id: val === '__new' ? '' : String(val) }))}
                        placeholder="Choose the plan…"
                        searchPlaceholder="Search plan…"
                        emptyText="No plan matches"
                        accent="#ec4899"
                      />
                      {isNew ? (
                        <TextInput
                          style={{ marginTop: 8, height: 42, backgroundColor: COLORS.bgPrimary || '#0f172a', borderRadius: 8, borderWidth: 1, borderColor: COLORS.border || '#334155', paddingHorizontal: 12, color: COLORS.textMain || '#ffffff', fontSize: 14 }}
                          value={comboForm.plan_name || ''}
                          onChangeText={(text) => setComboForm((prev) => ({ ...prev, plan_name: text }))}
                          placeholder="New plan name, e.g. POL_HomeFi-30M + TELUGU SD"
                          placeholderTextColor={COLORS.textMuted || '#64748b'}
                        />
                      ) : null}
                    </View>
                  );
                })() : null}

                {/* Broadband Subplan Picker */}
                <View>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.textMuted || '#94a3b8', marginBottom: 6 }}>
                    SELECT INTERNET BROADBAND SUBPLAN *
                  </Text>
                  <SearchSelect
                    value={comboForm.isub_plan_id}
                    options={inetDropdownOpts}
                    onChange={(val) => handleSelectSubPlanInComboForm('isub_plan_id', val, inetList, iptvList, ottList)}
                    placeholder="Choose Broadband Plan & Subplan…"
                    searchPlaceholder="Search internet plan, sub plan or days…"
                    emptyText="No internet plan matches"
                    accent="#ec4899"
                  />
                </View>

                {/* IPTV Subplan Picker */}
                <View>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.textMuted || '#94a3b8', marginBottom: 6 }}>
                    {isOttCombo ? 'SELECT OTT PACKAGE & DURATION *' : 'SELECT IPTV PACK / SUBPLAN *'}
                  </Text>
                  <SearchSelect
                    value={comboForm[partField]}
                    options={iptvDropdownOpts}
                    onChange={(val) => handleSelectSubPlanInComboForm(partField, val, inetList, iptvList, ottList)}
                    placeholder={isOttCombo ? 'Choose OTT package & duration…' : 'Choose IPTV Pack & Subplan…'}
                    searchPlaceholder={isOttCombo ? 'Search OTT package…' : 'Search DPO package…'}
                    emptyText={isOttCombo ? 'No OTT package is assigned' : 'No IPTV pack matches'}
                    accent="#ec4899"
                  />
                </View>

                {/* OTT package of an Internet + IPTV + OTT combo */}
                {isTriCombo ? (
                  <View>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.textMuted || '#94a3b8', marginBottom: 6 }}>
                      SELECT OTT PACKAGE & DURATION *
                    </Text>
                    <SearchSelect
                      value={comboForm.ottsub_plan_id}
                      options={ottDropdownOpts}
                      onChange={(val) => handleSelectSubPlanInComboForm('ottsub_plan_id', val, inetList, iptvList, ottList)}
                      placeholder="Choose OTT package & duration…"
                      searchPlaceholder="Search OTT package…"
                      emptyText="No OTT package is assigned"
                      accent="#ec4899"
                    />
                  </View>
                ) : null}

                {/* Combo Plan Name */}
                <View>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.textMuted || '#94a3b8', marginBottom: 6 }}>
                    {comboGroupsReady ? 'SUB PLAN NAME *' : 'COMBO PLAN NAME *'}
                  </Text>
                  <TextInput
                    style={{
                      height: 42,
                      backgroundColor: COLORS.bgPrimary || '#0f172a',
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: COLORS.border || '#334155',
                      paddingHorizontal: 12,
                      color: COLORS.textMain || '#ffffff',
                      fontSize: 14,
                    }}
                    value={comboForm.combo_name}
                    onChangeText={(text) => setComboForm((prev) => ({ ...prev, combo_name: text, _autoName: false }))}
                    placeholder="e.g. Fibre 100 + Telugu Elite"
                    placeholderTextColor={COLORS.textMuted || '#64748b'}
                  />
                </View>

                {/* Price: each part's price - the discount given on it = the combo price */}
                {(() => {
                  const pp = comboPartsOf(comboForm, inetList, iptvList, ottList);
                  if (!pp) {
                    return (
                      <View style={{ padding: 12, borderRadius: 8, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' }}>
                        <Text style={{ fontSize: 12, color: '#64748b' }}>Choose the plans: the combo price is made from their prices and the discount you give on each.</Text>
                      </View>
                    );
                  }
                  const setDisc = (key, text) => setComboForm((prev) => {
                    const next = { ...prev, [`disc_${key}`]: text.replace(/[^0-9.]/g, '') };
                    const np = comboPartsOf(next, inetList, iptvList, ottList);
                    return np ? { ...next, price: np.total.toFixed(2) } : next;
                  });
                  const fullPrice = pp.parts.reduce((a, x) => a + x.price, 0);
                  const discTotal = pp.parts.reduce((a, x) => a + x.disc, 0);
                  const m2 = (v) => `₹${Number(v).toFixed(2)}`;
                  return (
                    <View style={{ padding: 12, borderRadius: 10, backgroundColor: 'rgba(236,72,153,0.04)', borderWidth: 1, borderColor: 'rgba(236,72,153,0.25)', gap: 8 }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#be185d' }}>{comboAdminChain.length ? 'SUPER ADMIN PRICE · DISCOUNT PER PART' : 'COMBO PRICE · DISCOUNT PER PART'}</Text>
                      <View style={{ flexDirection: 'row', paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: 'rgba(236,72,153,0.15)' }}>
                        <Text style={{ flex: 1, fontSize: 11, fontWeight: '700', color: '#64748b' }}>PART</Text>
                        <Text style={{ width: 86, fontSize: 11, fontWeight: '700', color: '#64748b', textAlign: 'right' }}>PRICE</Text>
                        <Text style={{ width: 104, fontSize: 11, fontWeight: '700', color: '#64748b', textAlign: 'right' }}>DISCOUNT ₹</Text>
                        <Text style={{ width: 86, fontSize: 11, fontWeight: '700', color: '#64748b', textAlign: 'right' }}>NET</Text>
                      </View>
                      {pp.parts.map((x) => {
                        const bad = x.disc < 0 || x.disc > x.price;
                        return (
                          <View key={x.key} style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.textMain }}>{x.label}</Text>
                              <Text style={{ fontSize: 11, color: COLORS.textMuted }} numberOfLines={1}>{x.sub}</Text>
                            </View>
                            <Text style={{ width: 86, fontSize: 13, color: COLORS.textMain, textAlign: 'right' }}>{m2(x.price)}</Text>
                            <View style={{ width: 104, alignItems: 'flex-end' }}>
                              <TextInput
                                style={{ width: 90, height: 34, borderRadius: 8, borderWidth: 1, borderColor: bad ? '#fca5a5' : (COLORS.border || '#334155'), paddingHorizontal: 8, textAlign: 'right', fontSize: 13, fontWeight: '700', color: '#be185d', backgroundColor: '#ffffff' }}
                                value={String(comboForm[`disc_${x.key}`] ?? '')}
                                onChangeText={(t) => setDisc(x.key, t)}
                                placeholder="0"
                                keyboardType="numeric"
                                placeholderTextColor="#94a3b8"
                              />
                            </View>
                            <Text style={{ width: 86, fontSize: 13, fontWeight: '800', color: bad ? '#dc2626' : COLORS.textMain, textAlign: 'right' }}>{m2(x.net)}</Text>
                          </View>
                        );
                      })}
                      <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(236,72,153,0.2)' }}>
                        <Text style={{ flex: 1, fontSize: 13, fontWeight: '800', color: COLORS.textMain }}>{comboAdminChain.length ? 'Super admin price' : 'Combo price'}</Text>
                        <Text style={{ width: 86, fontSize: 12, color: '#64748b', textAlign: 'right', textDecorationLine: discTotal > 0 ? 'line-through' : 'none' }}>{m2(fullPrice)}</Text>
                        <Text style={{ width: 104, fontSize: 12, fontWeight: '700', color: '#be185d', textAlign: 'right' }}>{discTotal > 0 ? `- ${m2(discTotal)}` : ''}</Text>
                        <Text style={{ width: 86, fontSize: 16, fontWeight: '800', color: '#db2777', textAlign: 'right' }}>{m2(pp.total)}</Text>
                      </View>
                      <Text style={{ fontSize: 11, color: COLORS.textMuted }}>
                        {`Each part's net is what its wallet pays (separate wallets). At recharge the operator sees each part's discount; it is saved as "Discount given".${!isOttCombo ? ' FTA goes with the DPO and is inside the IPTV part.' : ''}`}
                      </Text>
                    </View>
                  );
                })()}

                {/* Admin margins on this combo (one per level above the operator) */}
                {comboAdminChain.length ? (
                  <View style={{ padding: 12, borderRadius: 8, backgroundColor: 'rgba(236,72,153,0.05)', borderWidth: 1, borderColor: 'rgba(236,72,153,0.25)', gap: 10 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#be185d' }}>MARGINS ON THIS COMBO</Text>
                    {comboAdminChain.map((a) => (
                      <View key={a.partner_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ fontSize: 13, fontWeight: '600', color: COLORS.textMain }} numberOfLines={1}>{a.label}</Text>
                          <Text style={{ fontSize: 11, color: COLORS.textMuted }} numberOfLines={1}>{a.partner_name}</Text>
                        </View>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.textMain }}>+ ₹</Text>
                        <TextInput
                          style={{ width: 100, height: 36, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border || '#334155', paddingHorizontal: 10, textAlign: 'right', fontSize: 14, fontWeight: '700', color: COLORS.textMain, backgroundColor: '#ffffff' }}
                          value={(comboForm.margins || {})[a.partner_id] ?? ''}
                          onChangeText={(text) => setComboForm((prev) => ({ ...prev, margins: { ...(prev.margins || {}), [a.partner_id]: text.replace(/[^0-9.]/g, '') } }))}
                          placeholder="0"
                          keyboardType="numeric"
                          placeholderTextColor={COLORS.textMuted || '#64748b'}
                        />
                      </View>
                    ))}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(236,72,153,0.2)' }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.textMain }}>Operator combo price</Text>
                      <Text style={{ fontSize: 16, fontWeight: '800', color: '#db2777' }}>₹{comboOperatorTotal().toFixed(2)}</Text>
                    </View>
                    <Text style={{ fontSize: 11, color: COLORS.textMuted }}>The operator pays this price; each level gets its margin in its wallet on every recharge of this combo.</Text>
                  </View>
                ) : null}

                {/* Active Toggle */}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                  <View>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: COLORS.textMain || '#ffffff' }}>Active Status</Text>
                    <Text style={{ fontSize: 11, color: COLORS.textMuted || '#94a3b8' }}>Make this combo available for customer recharges</Text>
                  </View>
                  <TouchableOpacity
                    style={{
                      width: 48,
                      height: 26,
                      borderRadius: 13,
                      backgroundColor: comboForm.is_active ? '#ec4899' : '#475569',
                      padding: 3,
                      justifyContent: 'center',
                      alignItems: comboForm.is_active ? 'flex-end' : 'flex-start',
                    }}
                    onPress={() => setComboForm((prev) => ({ ...prev, is_active: !prev.is_active }))}
                  >
                    <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#ffffff' }} />
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}

            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <TouchableOpacity
                style={{ paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: COLORS.border || '#334155' }}
                onPress={() => setIsComboModalOpen(false)}
                disabled={savingCombo}
              >
                <Text style={{ fontSize: 13, fontWeight: '600', color: COLORS.textMuted || '#94a3b8' }}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={{ paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8, backgroundColor: '#ec4899', flexDirection: 'row', alignItems: 'center', gap: 6 }}
                onPress={handleSaveCombo}
                disabled={savingCombo || loadingComboOptions}
              >
                {savingCombo ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <Feather name="check" size={14} color="#ffffff" />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#ffffff' }}>
                      {editingComboPlan ? 'Save Sub Plan' : comboGroupsReady ? 'Create Sub Plan' : 'Create Combo'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  const renderResetPasswordModal = () => (
    <Modal
      visible={!!resetPartnerModal}
      transparent
      animationType="fade"
      onRequestClose={() => setResetPartnerModal(null)}
    >
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
        <View style={{ width: '100%', maxWidth: 440, backgroundColor: COLORS.bgSecondary || '#1e293b', borderRadius: 16, padding: 24, borderWidth: 1, borderColor: COLORS.border || '#334155' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: 'rgba(245, 158, 11, 0.15)', justifyContent: 'center', alignItems: 'center' }}>
                <Feather name="key" size={18} color="#f59e0b" />
              </View>
              <View>
                <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.textMain || '#ffffff' }}>Reset Partner Password</Text>
                <Text style={{ fontSize: 12, color: COLORS.textMuted || '#94a3b8' }}>{resetPartnerModal?.partner_name || resetPartnerModal?.company_name} (#{resetPartnerModal?.partner_id || resetPartnerModal?.id})</Text>
              </View>
            </View>
            <TouchableOpacity onPress={() => setResetPartnerModal(null)}>
              <Feather name="x" size={20} color={COLORS.textMuted || '#94a3b8'} />
            </TouchableOpacity>
          </View>

          <Text style={{ fontSize: 13, color: COLORS.textMuted || '#94a3b8', marginBottom: 12 }}>
            Type a new password (8+ characters), or leave it empty and the server will generate a strong one. It is shown once after the reset.
          </Text>

          <View style={{ marginBottom: 20 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.textMuted || '#94a3b8', marginBottom: 6 }}>NEW PASSWORD</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.bgPrimary || '#0f172a', borderRadius: 8, borderWidth: 1, borderColor: COLORS.border || '#334155', paddingHorizontal: 12 }}>
              <TextInput
                style={{ flex: 1, height: 42, color: COLORS.textMain || '#ffffff', fontSize: 14 }}
                value={partnerNewPass}
                onChangeText={setPartnerNewPass}
                secureTextEntry={!showPartnerPass}
                placeholder="Leave empty to auto-generate"
                placeholderTextColor={COLORS.textMuted || '#64748b'}
              />
              <TouchableOpacity onPress={() => setShowPartnerPass(!showPartnerPass)} style={{ padding: 6 }}>
                <Feather name={showPartnerPass ? 'eye-off' : 'eye'} size={16} color={COLORS.textMuted || '#94a3b8'} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
            <TouchableOpacity
              style={{ paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: COLORS.border || '#334155' }}
              onPress={() => setResetPartnerModal(null)}
            >
              <Text style={{ fontSize: 13, fontWeight: '600', color: COLORS.textMuted || '#94a3b8' }}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{ paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8, backgroundColor: '#f59e0b', flexDirection: 'row', alignItems: 'center', gap: 6 }}
              onPress={handleConfirmPartnerResetPass}
              disabled={resettingPartnerPass}
            >
              {resettingPartnerPass ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <Feather name="check" size={14} color="#ffffff" />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#ffffff' }}>Confirm Reset</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  const renderConfirmStatusModal = () => {
    if (!confirmStatusPartner) return null;
    const isCurrentlyEnabled = confirmStatusPartner.status === 'enabled';
    const actionText = isCurrentlyEnabled ? 'DISABLE' : 'ENABLE';

    return (
      <Modal visible={!!confirmStatusPartner} transparent animationType="fade" onRequestClose={() => setConfirmStatusPartner(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ backgroundColor: '#ffffff', borderRadius: 16, padding: 24, maxWidth: 440, width: '100%', borderWidth: 1, borderColor: COLORS.glassBorder }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16, maxWidth: '100%' }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: isCurrentlyEnabled ? 'rgba(239, 68, 68, 0.12)' : 'rgba(16, 185, 129, 0.12)', alignItems: 'center', justifyContent: 'center' }}>
                <Feather name={isCurrentlyEnabled ? "alert-triangle" : "check-circle"} size={22} color={isCurrentlyEnabled ? "#ef4444" : "#10b981"} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 18, fontWeight: '700', color: COLORS.textMain }}>Confirm Partner Status Change</Text>
                <Text style={{ fontSize: 12, color: COLORS.textMuted }}>Security confirmation required</Text>
              </View>
            </View>

            <Text style={{ fontSize: 14, color: COLORS.textMain, lineHeight: 22, marginBottom: 20 }}>
              Are you sure you want to <Text style={{ fontWeight: '700', color: isCurrentlyEnabled ? '#ef4444' : '#10b981' }}>{actionText}</Text> partner{' '}
              <Text style={{ fontWeight: '700' }}>{confirmStatusPartner.partner_name}</Text> (#{confirmStatusPartner.partner_id})?
            </Text>

            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
              <TouchableOpacity
                style={styles.btnSecondary}
                onPress={() => setConfirmStatusPartner(null)}
              >
                <Text style={styles.btnSecondaryText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btnPrimary, { backgroundColor: isCurrentlyEnabled ? '#ef4444' : '#10b981' }]}
                onPress={async () => {
                  const targetId = confirmStatusPartner.partner_id;
                  setConfirmStatusPartner(null);
                  await togglePartnerStatus(targetId);
                }}
              >
                <Text style={styles.btnPrimaryText}>Confirm {actionText}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  const filteredInternetPlans = internetPlans.filter((plan) => {
    const q = searchInetPlan.toLowerCase();
    return !q || plan.plan_name?.toLowerCase().includes(q) || String(plan.plan_id).includes(q);
  });

  // ---- Package cards for the plan pages (PlanCardList: card per package, options in a table) ----
  // Read-only viewers (admins) only see what is assigned to the operator.
  const internetGroups = () =>
    filteredInternetPlans
      .map((plan) => {
        const planId = plan.plan_id || plan.id;
        const subs = (plan.subplans || []).filter((sub) => !readOnly || sub.is_mapped);
        return {
          key: planId,
          plan,
          title: plan.plan_name,
          meta: `Data: ${plan.data || 'Unlimited'} | Plan ID: #${planId}`,
          rows: subs.map((sub) => ({
            kind: 'plan',
            id: sub.sub_plan_id || sub.id,
            title: sub.sub_plan_name,
            validity: sub.plan_validity || 30,
            basePrice: sub.base_price,
            saPrice: sub.sa_price,
            mappedPrice: sub.mapped_price,
            margins: sub.margins,
          })),
        };
      })
      .filter((g) => g.rows.length || !readOnly);
  // IPTV packs grouped like internet plans: one card per pack, its validities (1 / 3 / 6 months...) inside.
  // operator price of an IPTV pack as currently entered (super admin price + margins), or the saved one
  const iptvOperatorPriceOf = (plan) => {
    const id = iptvIdOf(plan);
    if (readOnly) return Number(plan.mapped_price ?? plan.operator_price ?? plan.price ?? 0);
    const sa = Number(customIptvPrices[id] ?? plan.sa_price ?? plan.default_price ?? plan.base_price ?? 0);
    const m = iptvMargins[id] || {};
    return sa + Object.values(m).reduce((t, v) => t + (Number(v) || 0), 0);
  };
  // DPO card: the DPO price includes FTA ("₹212.40 = DPO + FTA"), or (before the migration)
  // "DPO ₹177.00 + FTA ₹35.40 = ₹212.40"
  const iptvDpoWithFtaNote = (dpo) => {
    const fta = pickIptvFta(selectedIptvPlanIds);
    const d = iptvOperatorPriceOf(dpo);
    if (iptvFtaInDpo) {
      return `₹${d.toFixed(2)} per ${dpo.plan_validity || 30} days = DPO + FTA · FTA${fta ? ` “${fta.plan_name}”` : ''} is included in this price, not charged separately`;
    }
    if (!fta) return `DPO ₹${d.toFixed(2)} · no FTA pack in the catalog — run Sync Packages`;
    const f = iptvOperatorPriceOf(fta);
    return `DPO ₹${d.toFixed(2)} + FTA ₹${f.toFixed(2)} = ₹${(d + f).toFixed(2)} per ${dpo.plan_validity || 30} days (FTA is assigned with the DPO)`;
  };
  const iptvGroups = () => {
    const byPack = new Map();
    filteredIptvPlans
      .filter((plan) => !readOnly || plan.is_mapped)
      .forEach((plan) => {
        const key = plan.plan_id || plan.sub_plan_id || plan.id;
        if (!byPack.has(key)) {
          byPack.set(key, { key, title: plan.plan_name, typeLabel: plan.type || 'A-la-carte', meta: `Pack ID: #${key}`, rows: [] });
        }
        const days = plan.plan_validity || 30;
        if (String(plan.type || '').toUpperCase() === 'DPO') {
          byPack.get(key).note = iptvDpoWithFtaNote(plan);
        } else if (iptvFtaInDpo && String(plan.type || '').toUpperCase() === 'FTA') {
          byPack.get(key).note = 'Assigned with the DPO · its price is included in the DPO price (not charged separately)';
        }
        byPack.get(key).rows.push({
          kind: 'plan',
          id: plan.sub_plan_id || plan.plan_id || plan.id,
          title: `${days} Days`,
          basePrice: plan.base_price,
          saPrice: plan.sa_price,
          mappedPrice: plan.mapped_price,
          margins: plan.margins,
        });
      });
    return [...byPack.values()];
  };
  const selectOnEdit = (ids, setIds, id) => {
    if (!ids.includes(id)) setIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  // ---- Hierarchy pricing UI (operator plan pages) ----
  // Operator price = super admin price (the box next to the plan) + one margin per admin above
  // the operator (Super Distributor, Distributor, Sub Distributor — whichever exist).
  // Super admin edits; an admin sees its own margin + the operator price; nothing for no admins.
  // Explains the levels and offers "same margin for all selected" (super admin).
  const renderMarginBulkBar = (chain, setMarginState, selectedIds, accent) => {
    if (!chain.length) return null;
    return (
      <View style={{ padding: 12, borderRadius: 10, marginBottom: 16, backgroundColor: `${accent}0d`, borderWidth: 1, borderColor: `${accent}33`, gap: 8 }}>
        <Text style={{ fontSize: 12.5, color: COLORS.textMain }}>
          Super Admin › {chain.map((a) => `${a.label}: ${a.partner_name}`).join(' › ')} › this operator.{' '}
          {isSuperAdminUser
            ? 'The box next to each plan is the super admin price (the fetched price by default). Add each level\'s margin; the operator price is the total. On every recharge each level gets its margin in its wallet.'
            : 'Prices are set by the super admin.'}
        </Text>
        {isSuperAdminUser ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748b' }}>SAME MARGIN FOR ALL SELECTED</Text>
            {chain.map((a) => (
              <View key={a.partner_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={{ fontSize: 11, color: COLORS.textMain }}>{a.label}</Text>
                <TextInput
                  style={{ width: 64, height: 28, paddingHorizontal: 6, fontSize: 12, fontWeight: '700', borderWidth: 1, borderColor: 'rgba(0,0,0,0.15)', borderRadius: 6, backgroundColor: '#ffffff', textAlign: 'right' }}
                  value={bulkMargins[a.partner_id] || ''}
                  onChangeText={(val) => setBulkMargins((prev) => ({ ...prev, [a.partner_id]: val.replace(/[^0-9.]/g, '') }))}
                  keyboardType="numeric"
                  placeholder="₹0"
                  placeholderTextColor={COLORS.textDim}
                />
              </View>
            ))}
            <TouchableOpacity
              style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: accent, opacity: selectedIds.length ? 1 : 0.5 }}
              disabled={!selectedIds.length}
              onPress={() => {
                setMarginState((prev) => {
                  const next = { ...prev };
                  selectedIds.forEach((id) => {
                    next[id] = { ...(next[id] || {}) };
                    chain.forEach((a) => {
                      if (bulkMargins[a.partner_id] !== undefined && bulkMargins[a.partner_id] !== '') next[id][a.partner_id] = bulkMargins[a.partner_id];
                    });
                  });
                  return next;
                });
                toast.info(`Margins applied to ${selectedIds.length} selected plan(s). Press Assign to save.`);
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#ffffff' }}>Apply to {selectedIds.length} selected</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  };

  // Only DPO packs are listed and priced (30-day price, FTA included). FTA and every Broadcaster /
  // A-la-carte pack are assigned automatically with the DPOs (iptv_plan_mapping.php).
  const filteredIptvPlans = iptvPlans.filter((plan) => {
    const q = searchIptvPlan.toLowerCase().trim();
    const planType = (plan.type || '').toLowerCase().trim();
    if (!(planType === 'dpo' || planType === 'package' || planType === 'combo')) return false;
    let matchType = true;
    if (iptvTypeFilter === 'A-la-carte') {
      matchType = planType === 'a-la-carte' || planType === 'alacarte' || planType === 'a la carte';
    } else if (iptvTypeFilter === 'DPO') {
      matchType = planType === 'dpo' || planType === 'package' || planType === 'combo';
    } else if (iptvTypeFilter === 'Broadcast') {
      matchType = planType === 'broadcast' || planType === 'broadcaster' || planType === 'bouquet';
    } else if (iptvTypeFilter === 'FTA') {
      matchType = planType === 'fta';
    }
    const matchQuery = !q || plan.plan_name?.toLowerCase().includes(q) || String(plan.plan_id || '').includes(q);
    return matchType && matchQuery;
  });

  // 0. ADD OPERATOR PAGE
  if (addOperatorOpen) {
    return (
      <AddOperatorPage
        initialParentId={addOperatorOpen.parentId}
        onClose={() => setAddOperatorOpen(false)}
        onCreated={() => { setReviewSignal((n) => n + 1); fetchPartners(); }}
      />
    );
  }

  // 1. CREATE ACCOUNT SCREEN
  if (isCreateOpen) {
    return (
      <CreateAccountModal
        visible={true}
        onClose={handleCloseCreate}
        initialRole={createRole}
        canCreateAdmin={isSuperAdminUser}
        parentId={createParentId}
        onAccountCreated={(p, msg, role) => {
          handleCloseCreate();
          handleAccountCreated(p);
          if (role === 'operator') startOperatorSetup(p); // then gateways -> KYC -> IPTV branches
        }}
      />
    );
  }

  // 2. FULL SCREEN EDIT PARTNER VIEW
  if (editingPartner) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
        <ScrollView contentContainerStyle={{ padding: isMobile ? 14 : 24, maxWidth: 900, alignSelf: 'center', width: '100%' }}>
          <View style={styles.detailsHeaderRow}>
            <TouchableOpacity style={styles.backBtn} onPress={handleCloseEdit}>
              <Feather name="arrow-left" size={18} color={COLORS.textMain} />
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.card, { marginTop: 16, padding: isMobile ? 16 : 24 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 20, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight }}>
              <Feather name="edit-3" size={22} color="#3b82f6" />
              <Text style={{ fontSize: 20, fontWeight: '700', color: COLORS.textMain }}>Edit Partner #{editingPartner.partner_id}</Text>
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>PARTNER NAME</Text>
              <TextInput
                style={styles.formInput}
                value={editForm.partner_name}
                onChangeText={(val) => setEditForm((prev) => ({ ...prev, partner_name: val }))}
                placeholder="Partner Name"
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>COMPANY / NETWORK NAME</Text>
              <TextInput
                style={styles.formInput}
                value={editForm.company_name}
                onChangeText={(val) => setEditForm((prev) => ({ ...prev, company_name: val }))}
                placeholder="Company Name"
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>MOBILE NUMBER</Text>
              <TextInput
                style={styles.formInput}
                value={editForm.partner_mobile}
                onChangeText={(val) => setEditForm((prev) => ({ ...prev, partner_mobile: val }))}
                placeholder="10-digit mobile number"
                keyboardType="phone-pad"
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>EMAIL ADDRESS</Text>
              <TextInput
                style={styles.formInput}
                value={editForm.partner_email}
                onChangeText={(val) => setEditForm((prev) => ({ ...prev, partner_email: val }))}
                placeholder="Email address"
                keyboardType="email-address"
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>ADDRESS</Text>
              <TextInput
                style={[styles.formInput, { minHeight: 64, textAlignVertical: 'top', paddingTop: 10 }]}
                value={editForm.partner_region}
                onChangeText={(val) => setEditForm((prev) => ({ ...prev, partner_region: val }))}
                multiline
                numberOfLines={3}
                placeholder="Door no, street, area, city, PIN"
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            {String(editingPartner?.account_role || editingPartner?.role || '').toLowerCase() === 'operator' ? (
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>OTT FRANCHISE ID (OTTAGGRE)</Text>
                <TextInput
                  style={styles.formInput}
                  value={editForm.ott_franchise_id || ''}
                  onChangeText={(val) => setEditForm((prev) => ({ ...prev, ott_franchise_id: val }))}
                  placeholder="e.g. F1001 — leave empty if this operator doesn't sell OTT"
                  placeholderTextColor={COLORS.textDim}
                  autoCapitalize="none"
                />
              </View>
            ) : null}

            <Text style={[styles.formLabel, { textTransform: 'none', fontWeight: '500', marginBottom: 12 }]}>
              Wallet, KYC providers and IPTV branches are changed from the partner page, so every change is recorded.
            </Text>

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>ACCOUNT STATUS</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {['enabled', 'disabled'].map((st) => (
                  <TouchableOpacity
                    key={st}
                    style={[
                      styles.statusToggleBtn,
                      editForm.status === st && (st === 'enabled' ? styles.statusToggleEnabled : styles.statusToggleDisabled),
                    ]}
                    onPress={() => setEditForm((prev) => ({ ...prev, status: st }))}
                  >
                    <Text style={[styles.statusToggleText, editForm.status === st && { color: '#fff' }]}>
                      {st.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <TouchableOpacity style={styles.btnSecondary} onPress={handleCloseEdit}>
                <Text style={styles.btnSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btnPrimary, { backgroundColor: '#3b82f6' }]} onPress={handleSaveEdit}>
                <Feather name="check" size={14} color="#fff" />
                <Text style={styles.btnPrimaryText}>Save Changes</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </View>
    );
  }

  // 3. FULL SCREEN WALLET & TRANSACTION HISTORY VIEW
  if (walletPartner) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
        <ScrollView contentContainerStyle={{ padding: isMobile ? 14 : 24, maxWidth: 1100, alignSelf: 'center', width: '100%' }}>
          <View style={styles.detailsHeaderRow}>
            <TouchableOpacity style={styles.backBtn} onPress={handleCloseWallet}>
              <Feather name="arrow-left" size={18} color={COLORS.textMain} />
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
          </View>

          <View style={{ marginVertical: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16, maxWidth: '100%' }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(16, 185, 129, 0.12)', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 24, fontWeight: '700', color: '#10b981' }}>₹</Text>
              </View>
              <View style={{ flexShrink: 1, minWidth: 0 }}>
                <Text style={{ fontSize: isMobile ? 18 : 22, fontWeight: '700', color: COLORS.textMain }}>Operator Wallet & Transaction History</Text>
                <Text style={{ fontSize: 14, color: COLORS.textMuted }}>{walletPartner.partner_name} (#{walletPartner.partner_id})</Text>
              </View>
            </View>

            {/* Balance Banner */}
            <View style={styles.walletBalanceBanner}>
              <Text style={styles.balanceBannerLabel}>{walletPartner.wallet_mode === 'split' ? 'TOTAL IN ALL WALLETS' : 'CURRENT OPERATOR WALLET BALANCE'}</Text>
              <Text style={styles.balanceBannerVal}>
                ₹{Number(walletPartner.wallet_balance !== undefined && walletPartner.wallet_balance !== null ? walletPartner.wallet_balance : 0).toLocaleString('en-IN')}
              </Text>
            </View>

            {/* Separate wallets per service */}
            <View style={{ marginTop: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: COLORS.borderLight, backgroundColor: '#ffffff', gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <View style={{ flexShrink: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: COLORS.textMain }}>
                    {walletPartner.wallet_mode === 'split' ? 'Separate wallets: Internet · IPTV · OTT' : 'One wallet for all services'}
                  </Text>
                  <Text style={{ fontSize: 12, color: COLORS.textMuted, marginTop: 2 }}>
                    {walletPartner.wallet_mode === 'split' ? 'Each recharge is paid from the wallet of its service (combo: internet part from Internet, IPTV part from IPTV).' : 'Internet, IPTV and OTT recharges are all paid from this one wallet.'}
                  </Text>
                </View>
                {!readOnly && pWalletType ? (
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1', opacity: walletModeBusy ? 0.5 : 1 }}
                    onPress={() => handleChangeWalletMode(walletPartner.wallet_mode === 'split' ? 'single' : 'split')}
                    disabled={walletModeBusy}
                  >
                    {walletModeBusy ? <ActivityIndicator size="small" color="#334155" /> : <Feather name={walletPartner.wallet_mode === 'split' ? 'minimize-2' : 'maximize-2'} size={14} color="#334155" />}
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155' }}>{walletPartner.wallet_mode === 'split' ? 'Merge into one wallet' : 'Split per service'}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              {walletPartner.wallet_mode === 'split' ? (
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {(walletPartner.wallets || []).map((w) => {
                    const on = walletTarget === w.type;
                    const fg = { Internet: '#2563eb', IPTV: '#7c3aed', OTT: '#0891b2' }[w.type] || '#059669';
                    return (
                      <TouchableOpacity
                        key={w.type}
                        onPress={() => setWalletTarget(w.type)}
                        style={{ flexGrow: 1, minWidth: 140, padding: 10, borderRadius: 10, borderWidth: 1.5, borderColor: on && !readOnly ? fg : COLORS.borderLight, backgroundColor: on && !readOnly ? `${fg}10` : '#f8fafc' }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: fg }}>{w.type.toUpperCase()} WALLET</Text>
                        <Text style={{ fontSize: 17, fontWeight: '800', color: COLORS.textMain, marginTop: 2 }}>₹{Number(w.balance || 0).toLocaleString('en-IN')}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {/* separate wallets: transfers to the RADIUS / IPTV provider wallets that still need a retry */}
            {isSuperAdminUser ? (
              <ProviderWalletSyncPanel partnerId={walletPartner.partner_id} refreshSignal={walletSyncSignal} />
            ) : null}

            {/* Topup / Debit Form (super admin only — admins see the history) */}
            {!readOnly && pWallet ? (
            <View style={styles.topupFormContainer}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: COLORS.textMain }}>
                  {walletAction === 'credit' ? 'Add Credits to Operator Wallet' : 'Debit Balance from Operator Wallet'}
                  {walletPartner.wallet_mode === 'split' && walletTarget ? ` · ${walletTarget} wallet` : ''}
                </Text>

                {/* Credit vs Debit Action Toggle */}
                <View style={{ flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.05)', padding: 3, borderRadius: 8, gap: 4 }}>
                  <TouchableOpacity
                    style={[
                      { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
                      walletAction === 'credit' && { backgroundColor: '#10b981' },
                      !pWalletCredit && { opacity: 0.35 },
                    ]}
                    disabled={!pWalletCredit}
                    onPress={() => setWalletAction('credit')}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: walletAction === 'credit' ? '#ffffff' : COLORS.textMuted }}>
                      + CREDIT TOPUP
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
                      walletAction === 'debit' && { backgroundColor: '#ef4444' },
                      !pWalletDebit && { opacity: 0.35 },
                    ]}
                    disabled={!pWalletDebit}
                    onPress={() => setWalletAction('debit')}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: walletAction === 'debit' ? '#ffffff' : COLORS.textMuted }}>
                      - DEBIT WALLET
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
              
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>{walletAction === 'credit' ? 'TOPUP AMOUNT (₹)' : 'DEBIT AMOUNT (₹)'}</Text>
                <TextInput
                  style={[styles.formInput, { fontSize: 18, fontWeight: '700', color: walletAction === 'credit' ? '#10b981' : '#ef4444' }]}
                  value={topupAmount}
                  onChangeText={setTopupAmount}
                  placeholder={walletAction === 'credit' ? "Enter amount to credit (e.g. 5000)" : "Enter amount to debit (e.g. 1000)"}
                  keyboardType="numeric"
                  placeholderTextColor={COLORS.textDim}
                />
              </View>

              {/* Presets */}
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
                {[1000, 5000, 10000, 25000].map((amt) => (
                  <TouchableOpacity
                    key={amt}
                    style={styles.presetChip}
                    onPress={() => setTopupAmount(String(amt))}
                  >
                    <Text style={styles.presetChipText}>{walletAction === 'credit' ? '+' : '-'}₹{amt.toLocaleString('en-IN')}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>REMARK / NOTE</Text>
                <TextInput
                  style={styles.formInput}
                  value={walletRemark}
                  onChangeText={setWalletRemark}
                  placeholder={walletAction === 'credit' ? "e.g. Initial top-up / Bank Transfer #TXN12345" : "e.g. Penalty / Adjustment debit #DEC991"}
                  placeholderTextColor={COLORS.textDim}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>PAYMENT MODE / METHOD</Text>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {['Cash', 'Online Transfer', 'UPI / Razorpay', 'NEFT / Cheque', 'Internal Adjustment'].map((mode) => (
                    <TouchableOpacity
                      key={mode}
                      style={[styles.payModeChip, paymentMode === mode && styles.payModeChipActive]}
                      onPress={() => setPaymentMode(mode)}
                    >
                      <Text style={[styles.payModeText, paymentMode === mode && styles.payModeTextActive]}>{mode}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10 }}>
                <TouchableOpacity
                  style={[styles.btnPrimary, { backgroundColor: walletAction === 'credit' ? '#10b981' : '#ef4444' }]}
                  onPress={handleSaveWalletTopup}
                >
                  <Text style={{ fontSize: 16, fontWeight: '700', color: '#fff' }}>₹</Text>
                  <Text style={styles.btnPrimaryText}>
                    {walletAction === 'credit' ? 'Credit' : 'Debit'} {walletPartner.wallet_mode === 'split' && walletTarget ? `${walletTarget} Wallet` : 'Operator Wallet'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
            ) : null}

            {walletEdit ? (
              <Modal visible transparent animationType="fade" onRequestClose={() => setWalletEdit(null)}>
                <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
                  <View style={{ width: '100%', maxWidth: 460, backgroundColor: '#ffffff', borderRadius: 14, padding: 20, gap: 12 }}>
                    <Text style={{ fontSize: 16, fontWeight: '800', color: COLORS.textMain }}>Change transaction #{walletEdit.txn.ledger_id}</Text>
                    <Text style={{ fontSize: 12, color: COLORS.textMuted }}>
                      {walletEdit.txn.txn_type === 'debit' ? 'Debit' : 'Credit'} of ₹{walletEdit.txn.txn_amount} · {walletEdit.txn.txn_timestamp}. The amount can't be changed - make a new credit / debit to correct it.
                    </Text>
                    <Text style={styles.formLabel}>PAYMENT MODE / METHOD</Text>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      {['Cash', 'Online Transfer', 'UPI / Razorpay', 'NEFT / Cheque', 'Internal Adjustment'].map((mode) => (
                        <TouchableOpacity key={mode} style={[styles.payModeChip, walletEdit.mode === mode && styles.payModeChipActive]} onPress={() => setWalletEdit((e) => ({ ...e, mode }))}>
                          <Text style={[styles.payModeText, walletEdit.mode === mode && styles.payModeTextActive]}>{mode}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.formLabel}>REMARK / NOTE</Text>
                    <TextInput style={styles.formInput} value={walletEdit.note} onChangeText={(v) => setWalletEdit((e) => ({ ...e, note: v }))} placeholder="Optional" placeholderTextColor={COLORS.textDim} maxLength={200} />
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                      <TouchableOpacity onPress={() => setWalletEdit(null)} style={{ paddingHorizontal: 16, height: 40, borderRadius: 9, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' }} disabled={walletEdit.busy}>
                        <Text style={{ fontWeight: '700', color: '#334155' }}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={{ paddingHorizontal: 16, height: 40, borderRadius: 9, backgroundColor: '#10b981', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, opacity: walletEdit.busy ? 0.6 : 1 }}
                        disabled={walletEdit.busy}
                        onPress={async () => {
                          setWalletEdit((e) => ({ ...e, busy: true }));
                          const res = await OneBssApi.editWalletEntry(walletPartner.partner_id, walletEdit.txn.ledger_id, walletEdit.mode, walletEdit.note.trim());
                          if (!res.ok || res.data?.success === false) {
                            toast.error(res.data?.message || 'Could not change the transaction.');
                            setWalletEdit((e) => (e ? { ...e, busy: false } : e));
                            return;
                          }
                          toast.success(res.data.message || 'Updated.');
                          const id = walletEdit.txn.ledger_id;
                          setWalletTransactions((prev) => prev.map((t) => (t.ledger_id === id ? { ...t, Remark: res.data.remark, remark: res.data.remark, payment_mode: res.data.payment_mode, edited_at: 'now', edited_by: user?.username || '' } : t)));
                          setWalletEdit(null);
                        }}
                      >
                        {walletEdit.busy ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="check" size={14} color="#fff" />}
                        <Text style={{ fontWeight: '800', color: '#fff' }}>Save</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </Modal>
            ) : null}

            {/* Ledger Section */}
            <View style={{ marginTop: 24 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.textMain, marginBottom: 12 }}>
                Transaction Ledger History
              </Text>

              {loadingWalletTxns ? (
                <ActivityIndicator size="small" color="#10b981" style={{ marginVertical: 20 }} />
              ) : walletTransactions.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <Feather name="list" size={20} color={COLORS.textMuted} />
                  <Text style={styles.emptyText}>No ledger transactions recorded yet for this partner.</Text>
                </View>
              ) : (
                <View style={{ borderRadius: 8, borderWidth: 1, borderColor: COLORS.borderLight, overflow: 'hidden', backgroundColor: COLORS.bgPrimary }}>
                  <View style={{ flexDirection: 'row', backgroundColor: COLORS.bgSecondary, padding: 12, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight }}>
                    <Text style={{ flex: 0.8, fontSize: 11, fontWeight: '700', color: COLORS.textMuted }}>TXN ID</Text>
                    <Text style={{ flex: 1.2, fontSize: 11, fontWeight: '700', color: COLORS.textMuted }}>AMOUNT</Text>
                    <Text style={{ flex: 1.0, fontSize: 11, fontWeight: '700', color: COLORS.textMuted }}>TYPE</Text>
                    <Text style={{ flex: 1.8, fontSize: 11, fontWeight: '700', color: COLORS.textMuted }}>BALANCE</Text>
                    <Text style={{ flex: 2.0, fontSize: 11, fontWeight: '700', color: COLORS.textMuted }}>TIMESTAMP</Text>
                    <Text style={{ flex: 2.2, fontSize: 11, fontWeight: '700', color: COLORS.textMuted }}>REMARK</Text>
                    <Text style={{ flex: 1.3, fontSize: 11, fontWeight: '700', color: COLORS.textMuted }}>DONE BY</Text>
                    <View style={{ width: 34 }} />
                  </View>

                  {walletTransactions.map((txn, index) => (
                    <View key={txn.ledger_id || index} style={{ flexDirection: 'row', padding: 12, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight, alignItems: 'center' }}>
                      <Text style={{ flex: 0.8, fontSize: 12, color: COLORS.textMain, fontFamily: 'monospace' }}>#{txn.ledger_id || index + 1}</Text>
                      <Text style={{ flex: 1.2, fontSize: 13, fontWeight: '700', color: txn.txn_type === 'credit' ? '#10b981' : '#ef4444' }}>₹{txn.txn_amount || '0.00'}</Text>
                      <View style={{ flex: 1.0 }}>
                        <View style={{ backgroundColor: txn.txn_type === 'credit' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, alignSelf: 'flex-start' }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: txn.txn_type === 'credit' ? '#10b981' : '#ef4444' }}>{(txn.txn_type || '---').toUpperCase()}</Text>
                        </View>
                      </View>
                      <Text style={{ flex: 1.8, fontSize: 12, color: COLORS.textMuted }}>₹{txn.balance_before_txn || '0.00'} → ₹{txn.balance_after_txn || '0.00'}</Text>
                      <Text style={{ flex: 2.0, fontSize: 12, color: COLORS.textMuted }}>{txn.txn_timestamp || '—'}</Text>
                      <Text style={{ flex: 2.2, fontSize: 12, color: COLORS.textMain }} numberOfLines={2}>
                        {txn.wallet_type && txn.wallet_type !== 'Single' ? `[${txn.wallet_type}] ` : ''}{txn.Remark || txn.remark || 'Top-up'}
                      </Text>
                      <Text style={{ flex: 1.3, fontSize: 12, color: COLORS.textMuted }} numberOfLines={2}>
                        {txn.done_by || txn.created_by_username || '—'}{txn.edited_at ? `\nchanged by ${txn.edited_by || '—'}` : ''}
                      </Text>
                      <View style={{ width: 34, alignItems: 'flex-end' }}>
                        {txn.editable ? (
                          <TouchableOpacity accessibilityLabel="Change payment mode / note"
                            onPress={() => {
                              const r = String(txn.Remark || txn.remark || '');
                              const note = /^Wallet (Top-up|Debit) via /i.test(r) ? '' : r.replace(/\s·\svia\s.*$/, '');
                              setWalletEdit({ txn, mode: txn.payment_mode || 'Cash', note, busy: false });
                            }}
                            style={{ width: 28, height: 28, borderRadius: 7, borderWidth: 1, borderColor: COLORS.borderLight, alignItems: 'center', justifyContent: 'center' }}>
                            <Feather name="edit-2" size={12} color="#0f766e" />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </View>
        </ScrollView>
      </View>
    );
  }

  // 4. FULL SCREEN INTERNET PLANS CATALOG VIEW
  if (internetPlansPartner) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
        <ScrollView contentContainerStyle={{ padding: isMobile ? 14 : 24, width: '100%' }}>
          <View style={styles.detailsHeaderRow}>
            <TouchableOpacity style={styles.backBtn} onPress={handleCloseInternetPlans}>
              <Feather name="arrow-left" size={18} color={COLORS.textMain} />
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
          </View>

          <View style={{ marginVertical: 12 }}>
            {/* TOP TITLE & CONTROL BAR */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 20 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1, maxWidth: '100%' }}>
                <View style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: 'rgba(6, 182, 212, 0.12)', alignItems: 'center', justifyContent: 'center' }}>
                  <Feather name="wifi" size={24} color="#06b6d4" />
                </View>
                <View style={{ flexShrink: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: isMobile ? 18 : 22, fontWeight: '700', color: COLORS.textMain }}>Internet Plans Catalog</Text>
                  <Text style={{ fontSize: 13, color: COLORS.textMuted }}>
                    Partner #{internetPlansPartner.partner_id} ({internetPlansPartner.partner_name})
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
                <View style={[styles.searchBox, { minWidth: 240, height: 42 }, isMobile && { minWidth: 0, width: '100%', maxWidth: '100%', flexBasis: '100%' }]}>
                  <Feather name="search" size={14} color={COLORS.textDim} />
                  <TextInput
                    style={[styles.searchInput, { fontSize: 13 }]}
                    placeholder="Search internet plans..."
                    value={searchInetPlan}
                    onChangeText={setSearchInetPlan}
                    placeholderTextColor={COLORS.textDim}
                  />
                </View>

                {/* BULK SELECT / EXPAND ACTION BUTTONS */}
                <TouchableOpacity
                  style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)' }}
                  onPress={handleExpandAllPlans}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#0369a1' }}>Expand All</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)' }}
                  onPress={handleCollapseAllPlans}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#64748b' }}>Collapse All</Text>
                </TouchableOpacity>

                {!readOnly ? (<>
                <TouchableOpacity
                  style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)' }}
                  onPress={handleSelectAllSubPlans}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#000000' }}>Select All</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)' }}
                  onPress={handleDeselectAllSubPlans}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#64748b' }}>Deselect All</Text>
                </TouchableOpacity>
                </>) : null}

                {!readOnly ? (
                <TouchableOpacity
                  style={[styles.btnPrimary, { backgroundColor: '#10b981', paddingHorizontal: 16 }]}
                  onPress={handleSaveInternetPlanMapping}
                  disabled={savingPlanMapping}
                >
                  {savingPlanMapping ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Feather name="check-square" size={15} color="#fff" />
                      <Text style={[styles.btnPrimaryText, { fontWeight: '700' }]}>
                        Assign Selected Plans ({selectedSubPlanIds.length})
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {renderMarginBulkBar(inetAdminChain, setInetMargins, selectedSubPlanIds, '#0284c7')}

            {loadingInternetPlans ? (
              <ActivityIndicator size="large" color="#06b6d4" style={{ marginVertical: 40 }} />
            ) : filteredInternetPlans.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Feather name="info" size={24} color={COLORS.textMuted} />
                <Text style={styles.emptyText}>No broadband plans matched your search filter.</Text>
              </View>
            ) : (
              /* EXPANDABLE BROADBAND PLAN CARDS (options of an expanded card in a price table) */
              <PlanCardList
                groups={internetGroups()}
                expandedKeys={expandedPlanIds}
                onToggleExpand={toggleExpandPlan}
                forceExpanded={searchInetPlan.trim().length > 0}
                onToggleGroup={(g) => toggleAllSubPlansInPackage(g.plan)}
                icon="zap"
                accent="#06b6d4"
                chain={inetAdminChain}
                mode={readOnly ? 'view' : 'edit'}
                viewerId={user?.partner_id}
                selectedIds={selectedSubPlanIds}
                onToggle={toggleSubPlanSelection}
                saPriceOf={(r) => customPrices[r.id] ?? r.saPrice ?? r.basePrice ?? ''}
                onSaPriceChange={(id, val) => {
                  setCustomPrices((prev) => ({ ...prev, [id]: val }));
                  selectOnEdit(selectedSubPlanIds, setSelectedSubPlanIds, id);
                }}
                marginState={inetMargins}
                onMarginChange={(id, adminId, val) => {
                  setInetMargins((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [adminId]: val } }));
                  selectOnEdit(selectedSubPlanIds, setSelectedSubPlanIds, id);
                }}
              />
            )}
          </View>
        </ScrollView>
      </View>
    );
  }

  // 5. FULL SCREEN IPTV PLANS CATALOG VIEW
  if (ottPlansPartner) {
    return <OttPlansPage partner={ottPlansPartner} onBack={() => setOttPlansPartner(null)} />;
  }

  if (iptvPlansPartner) {
    const mappedCount = selectedIptvPlanIds.length;
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
        <ScrollView contentContainerStyle={{ padding: isMobile ? 14 : 24, width: '100%' }}>
          <View style={styles.detailsHeaderRow}>
            <TouchableOpacity style={styles.backBtn} onPress={handleCloseIptvPlans}>
              <Feather name="arrow-left" size={18} color={COLORS.textMain} />
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
          </View>

          <View style={{ marginVertical: 16 }}>
            {/* Header Title Section */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1, maxWidth: '100%' }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(139, 92, 246, 0.12)', alignItems: 'center', justifyContent: 'center' }}>
                  <Feather name="tv" size={22} color="#8b5cf6" />
                </View>
                <View style={{ flexShrink: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: isMobile ? 18 : 22, fontWeight: '700', color: COLORS.textMain }}>IPTV Channel & Pack Catalog</Text>
                  <Text style={{ fontSize: 14, color: COLORS.textMuted }}>
                    Pioneer STB Gateway - Partner #{iptvPlansPartner.partner_id} ({iptvPlansPartner.partner_name})
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
                <View style={[styles.searchBox, { minWidth: 200, height: 42 }, isMobile && { minWidth: 0, width: '100%', maxWidth: '100%', flexBasis: '100%' }]}>
                  <Feather name="search" size={14} color={COLORS.textDim} />
                  <TextInput
                    style={[styles.searchInput, { fontSize: 13 }]}
                    placeholder="Search channel or pack name..."
                    value={searchIptvPlan}
                    onChangeText={setSearchIptvPlan}
                    placeholderTextColor={COLORS.textDim}
                  />
                </View>


                {isSuperAdminUser ? (
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: 'rgba(139,92,246,0.35)', opacity: loadingIptvPlans ? 0.6 : 1 }}
                    onPress={handleSyncIptvPlansAction}
                    disabled={loadingIptvPlans}
                  >
                    {loadingIptvPlans ? <ActivityIndicator size="small" color="#7c3aed" /> : <Feather name="refresh-cw" size={15} color="#7c3aed" />}
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#7c3aed' }}>Sync Packages</Text>
                  </TouchableOpacity>
                ) : null}

                {!readOnly && (() => {
                  const shownIds = filteredIptvPlans.map((p) => p.sub_plan_id || p.plan_id || p.id);
                  const allOn = shownIds.length > 0 && shownIds.every((id) => selectedIptvPlanIds.includes(id));
                  return (
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: '#f5f3ff', borderWidth: 1, borderColor: 'rgba(139,92,246,0.35)', opacity: shownIds.length ? 1 : 0.5 }}
                      onPress={allOn ? handleDeselectAllIptvPlans : handleSelectAllIptvPlans}
                      disabled={!shownIds.length}
                    >
                      <Feather name={allOn ? 'square' : 'check-square'} size={15} color="#7c3aed" />
                      <Text style={{ fontSize: 13, fontWeight: '700', color: '#7c3aed' }}>
                        {allOn ? 'Deselect All' : `Select All (${shownIds.length})`}
                      </Text>
                    </TouchableOpacity>
                  );
                })()}

                {!readOnly ? (
                <TouchableOpacity
                  style={{
                    backgroundColor: '#8b5cf6',
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    borderRadius: 8,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    opacity: !selectedIptvPlanIds.some((id) => iptvTypeOfId(id) === 'DPO') || savingIptvMapping ? 0.6 : 1,
                  }}
                  onPress={handleSaveIptvPlanMapping}
                  disabled={savingIptvMapping}
                >
                  {savingIptvMapping ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <>
                      <Feather name="check-circle" size={16} color="#ffffff" />
                      <Text style={{ color: '#ffffff', fontSize: 13, fontWeight: '700' }}>
                        Assign DPO Packages ({selectedIptvPlanIds.filter((id) => iptvTypeOfId(id) === 'DPO').length})
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
                ) : null}
              </View>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, borderRadius: 10, marginBottom: 14, backgroundColor: 'rgba(139,92,246,0.06)', borderWidth: 1, borderColor: 'rgba(139,92,246,0.25)' }}>
              <Feather name="info" size={15} color="#7c3aed" style={{ marginTop: 1 }} />
              <Text style={{ flex: 1, fontSize: 12.5, color: '#4c1d95', lineHeight: 18 }}>
                Only DPO packages are priced here (30-day price{iptvFtaInDpo ? ', FTA included' : ''}). When at least one DPO is assigned, the FTA pack and every Broadcaster and A-la-carte pack are assigned to this operator automatically at their default prices — they are not edited here.
              </Text>
            </View>

            {renderMarginBulkBar(iptvAdminChain, setIptvMargins, selectedIptvPlanIds.filter((id) => iptvTypeOfId(id) === 'DPO'), '#7c3aed')}

            {loadingIptvPlans ? (
              <ActivityIndicator size="large" color="#8b5cf6" style={{ marginVertical: 40 }} />
            ) : filteredIptvPlans.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Feather name="info" size={24} color={COLORS.textMuted} />
                <Text style={styles.emptyText}>No DPO packages found. Use Sync Packages, or clear the search.</Text>
              </View>
            ) : (
              /* DPO packs in one price table (30-day price, FTA included) */
              <View style={{ backgroundColor: '#ffffff', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', overflow: 'hidden' }}>
                <PlanPriceTable
                  rows={filteredIptvPlans
                    .filter((plan) => !readOnly || plan.is_mapped)
                    .map((plan) => ({
                      kind: 'plan',
                      id: iptvIdOf(plan),
                      title: plan.plan_name,
                      validity: plan.plan_validity || 30,
                      subtitle: iptvFtaInDpo ? 'Price includes FTA (not charged separately)' : iptvDpoWithFtaNote(plan),
                      basePrice: plan.base_price,
                      saPrice: plan.sa_price,
                      mappedPrice: plan.mapped_price,
                      margins: plan.margins,
                    }))}
                  chain={iptvAdminChain}
                  mode={readOnly ? 'view' : 'edit'}
                  viewerId={user?.partner_id}
                  selectedIds={selectedIptvPlanIds}
                  onToggle={toggleIptvPlanSelection}
                  saPriceOf={(r) => customIptvPrices[r.id] ?? r.saPrice ?? r.basePrice ?? ''}
                  onSaPriceChange={(id, val) => {
                    setCustomIptvPrices((prev) => ({ ...prev, [id]: val }));
                    selectOnEdit(selectedIptvPlanIds, setSelectedIptvPlanIds, id);
                  }}
                  marginState={iptvMargins}
                  onMarginChange={(id, adminId, val) => {
                    setIptvMargins((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [adminId]: val } }));
                    selectOnEdit(selectedIptvPlanIds, setSelectedIptvPlanIds, id);
                  }}
                  accent="#8b5cf6"
                  firstHeader="DPO package (30 days)"
                  emptyText="No DPO packages match."
                  bare
                />
              </View>
            )}
          </View>
        </ScrollView>
      </View>
    );
  }

  // 5.5 FULL SCREEN COMBO PLANS CATALOG VIEW
  // Combo Plans > New Plan: the Plan + all its Sub plans (with discounts), as a page
  if (comboPlansPartner && comboBuilderOpen) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
        <ComboPlanBuilderPage
          partner={comboPlansPartner}
          options={comboPlanOptions}
          loading={loadingComboOptions}
          onBack={() => setComboBuilderOpen(false)}
          onSaved={() => { setComboBuilderOpen(false); handleOpenComboPlans(comboPlansPartner); }}
          onSingle={() => { setComboBuilderOpen(false); handleOpenCreateCombo(); }}
        />
      </View>
    );
  }

  if (comboPlansPartner) {
    const comboTypeOf = (item) => (item.combo_type === 'ott' || item.combo_type === 'iptv_ott' ? item.combo_type : 'iptv');
    const comboTypeCounts = comboPlans.reduce((m, it) => { m[comboTypeOf(it)] = (m[comboTypeOf(it)] || 0) + 1; return m; }, {});
    const filteredComboPlans = comboPlans.filter((item) => {
      if (comboTypeFilter !== 'all' && comboTypeOf(item) !== comboTypeFilter) return false;
      const q = searchComboPlan.toLowerCase().trim();
      if (!q) return true;
      return (
        item.combo_name?.toLowerCase().includes(q) ||
        (item.plan_name || '').toLowerCase().includes(q) ||
        (item.internet?.plan_name || item.internet_plan_name || '').toLowerCase().includes(q) ||
        (item.iptv?.plan_name || item.ott?.plan_name || item.iptv_plan_name || '').toLowerCase().includes(q) ||
        String(item.combo_id || item.id || '').includes(q)
      );
    });

    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
        <ScrollView contentContainerStyle={{ padding: isMobile ? 14 : 24, width: '100%' }}>
          <View style={styles.detailsHeaderRow}>
            <TouchableOpacity style={styles.backBtn} onPress={handleCloseComboPlans}>
              <Feather name="arrow-left" size={18} color={COLORS.textMain} />
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
          </View>

          <View style={{ marginVertical: 16 }}>
            {/* Header Title Section */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1, maxWidth: '100%' }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(236, 72, 153, 0.12)', alignItems: 'center', justifyContent: 'center' }}>
                  <Feather name="layers" size={22} color="#ec4899" />
                </View>
                <View style={{ flexShrink: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: isMobile ? 18 : 22, fontWeight: '700', color: COLORS.textMain }}>Combo Plans</Text>
                  <Text style={{ fontSize: 13, color: COLORS.textMuted }}>
                    Internet + IPTV, Internet + OTT and Internet + IPTV + OTT bundles for {comboPlansPartner.partner_name} (#{comboPlansPartner.partner_id})
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
                <View style={[styles.searchBox, { minWidth: 220, height: 42 }, isMobile && { minWidth: 0, width: '100%', maxWidth: '100%', flexBasis: '100%' }]}>
                  <Feather name="search" size={14} color={COLORS.textDim} />
                  <TextInput
                    style={[styles.searchInput, { fontSize: 13 }]}
                    placeholder="Search combo plans..."
                    value={searchComboPlan}
                    onChangeText={setSearchComboPlan}
                    placeholderTextColor={COLORS.textDim}
                  />
                </View>

                {!readOnly && cAdd ? (
                <TouchableOpacity
                  style={{
                    backgroundColor: '#ec4899',
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    borderRadius: 8,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                  }}
                  onPress={handleOpenComboBuilder}
                >
                  <Feather name="plus" size={16} color="#ffffff" />
                  <Text style={{ color: '#ffffff', fontSize: 13, fontWeight: '700' }}>New Plan</Text>
                </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* quick filter by combo type */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {[
                { k: 'all', label: 'All', n: comboPlans.length, color: '#0f766e' },
                { k: 'iptv', label: 'IPTV Combo', n: comboTypeCounts.iptv || 0, color: '#db2777' },
                { k: 'ott', label: 'OTT Combo', n: comboTypeCounts.ott || 0, color: '#0284c7' },
                { k: 'iptv_ott', label: 'Triple Combo', n: comboTypeCounts.iptv_ott || 0, color: '#7c3aed' },
              ].map((f) => {
                const on = comboTypeFilter === f.k;
                return (
                  <TouchableOpacity key={f.k} onPress={() => setComboTypeFilter(f.k)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
                      borderWidth: 1, borderColor: on ? f.color : '#e2e8f0', backgroundColor: on ? f.color : '#ffffff' }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: on ? '#ffffff' : '#334155' }}>{f.label}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: on ? '#ffffff' : '#64748b' }}>{f.n}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* COMBO PLANS CARDS GRID */}
            {loadingComboPlans ? (
              <View style={{ padding: 40, alignItems: 'center' }}>
                <ActivityIndicator size="large" color="#ec4899" />
                <Text style={{ color: COLORS.textMuted, marginTop: 12, fontSize: 14 }}>Loading combo plans...</Text>
              </View>
            ) : filteredComboPlans.length === 0 ? (
              <View style={{ backgroundColor: '#ffffff', borderRadius: 12, padding: 36, alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' }}>
                <Feather name="layers" size={40} color={COLORS.textMuted} style={{ marginBottom: 12, opacity: 0.5 }} />
                <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.textMain, marginBottom: 4 }}>No Combo Plans Found</Text>
                <Text style={{ fontSize: 13, color: COLORS.textMuted, textAlign: 'center', marginBottom: 16 }}>
                  {searchComboPlan ? 'No combo plans match your search query.' : 'No combo plans created for this partner yet.'}
                </Text>
                {!readOnly && cAdd ? (
                <TouchableOpacity
                  style={{ backgroundColor: '#ec4899', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                  onPress={handleOpenComboBuilder}
                >
                  <Feather name="plus" size={14} color="#ffffff" />
                  <Text style={{ color: '#ffffff', fontSize: 13, fontWeight: '700' }}>Create First Combo Plan</Text>
                </TouchableOpacity>
                ) : null}
              </View>
            ) : (
              <View style={styles.comboTableCard}>
                {(() => {
                  const chain = comboAdminChain;
                  const showMine = readOnly && chain.some((a) => String(a.partner_id) === String(user?.partner_id));
                  const minW = 60 + 220 + 200 + 200 + (!readOnly && chain.length ? 120 + chain.length * 130 : 0) + (showMine ? 110 : 0) + 130 + 100 + (!readOnly ? 160 : 0) + 28;
                  const money = (v) => `₹${Number(v || 0).toFixed(2)}`;
                  return (
                <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: '100%', flexGrow: 1 }}>
                  <View style={{ minWidth: minW, flexGrow: 1 }}>
                    <View style={[styles.comboTr, styles.comboThRow]}>
                      <Text style={[styles.comboTh, { width: 60 }]}>ID</Text>
                      <Text style={[styles.comboTh, { flex: 1, minWidth: 220 }]}>Plan › Sub plan</Text>
                      <Text style={[styles.comboTh, { width: 200 }]}>Internet plan</Text>
                      <Text style={[styles.comboTh, { width: 200 }]}>IPTV DPO / OTT</Text>
                      {!readOnly && chain.length ? <Text style={[styles.comboTh, { width: 120, textAlign: 'right', paddingLeft: 10 }]} numberOfLines={2}>Super admin price</Text> : null}
                      {!readOnly ? chain.map((a) => (
                        <View key={a.partner_id} style={{ width: 130, alignItems: 'flex-end', paddingLeft: 12 }}>
                          <Text style={[styles.comboTh, { textAlign: 'right' }]} numberOfLines={2}>+ {a.label}</Text>
                          <Text style={{ fontSize: 11, color: '#94a3b8' }} numberOfLines={1}>{a.partner_name}</Text>
                        </View>
                      )) : null}
                      {showMine ? <Text style={[styles.comboTh, { width: 110, textAlign: 'right' }]}>Your margin</Text> : null}
                      <Text style={[styles.comboTh, { width: 130, textAlign: 'right' }]}>Operator price</Text>
                      <Text style={[styles.comboTh, { width: 100, textAlign: 'center' }]}>Status</Text>
                      {!readOnly ? <Text style={[styles.comboTh, { width: 160, textAlign: 'right' }]}>Actions</Text> : null}
                    </View>
                    {(() => {
                      // Plan header rows, each followed by its Sub plans (shortest first)
                      const byPlan = new Map();
                      filteredComboPlans.forEach((c) => {
                        const k = c.plan_group_id ? `g${c.plan_group_id}` : comboPlanKey(c);
                        if (!byPlan.has(k)) byPlan.set(k, []);
                        byPlan.get(k).push(c);
                      });
                      const q = searchComboPlan.toLowerCase().trim();
                      // plans with no sub plan yet are listed too - only those of the chosen combo type
                      const metas = comboPlanGroups.filter((g) => (comboTypeFilter === 'all' || comboTypeOf(g) === comboTypeFilter)
                        && (!q || g.plan_name.toLowerCase().includes(q) || byPlan.has(`g${g.plan_group_id}`)));
                      const keys = [...new Set([...metas.map((g) => `g${g.plan_group_id}`), ...byPlan.keys()])];
                      const rows = [];
                      keys.forEach((k) => {
                        const subs = (byPlan.get(k) || []).sort((a, b) => Number(a.internet?.validity || 0) - Number(b.internet?.validity || 0) || Number(a.price) - Number(b.price));
                        const meta = comboPlanGroups.find((g) => `g${g.plan_group_id}` === k);
                        const head = meta || { plan_group_id: null, plan_name: subs[0] ? comboPlanName(subs[0]) : '—', combo_type: subs[0]?.combo_type || 'iptv', is_active: subs.some((c) => c.is_active === 1 || c.is_active === true || c.is_active === '1'), sub_plans: subs.length };
                        rows.push({ __plan: head, __key: `h_${k}`, __count: subs.length });
                        subs.forEach((c) => rows.push(c));
                      });
                      return rows;
                    })().map((item) => {
                      if (item.__plan) {
                        const g = item.__plan;
                        const typeLabel = g.combo_type === 'ott' ? 'Internet + OTT' : g.combo_type === 'iptv_ott' ? 'Internet + IPTV + OTT' : 'Internet + IPTV';
                        const canPlan = !readOnly && g.plan_group_id;
                        return (
                          <View key={item.__key} style={styles.comboPlanHead}>
                            <Feather name="layers" size={15} color="#db2777" />
                            <View style={{ flexShrink: 1, minWidth: 0 }}>
                              <Text style={styles.comboPlanName} numberOfLines={1}>{g.plan_name}</Text>
                              <Text style={styles.comboPlanMeta}>{typeLabel} · {item.__count} sub plan{item.__count === 1 ? '' : 's'}{g.copied ? ' · from the level above' : ''}</Text>
                            </View>
                            <View style={{ flex: 1 }} />
                            {canPlan && cEdit ? (
                              <TouchableOpacity onPress={() => handleTogglePlan(g)} style={[styles.comboPlanBtn, { borderColor: g.is_active ? '#a7f3d0' : '#fecaca', backgroundColor: g.is_active ? '#ecfdf5' : '#fef2f2' }]}>
                                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: g.is_active ? '#10b981' : '#ef4444' }} />
                                <Text style={{ fontSize: 11.5, fontWeight: '700', color: g.is_active ? '#047857' : '#b91c1c' }}>{g.is_active ? 'Plan on' : 'Plan off'}</Text>
                              </TouchableOpacity>
                            ) : (
                              <Text style={{ fontSize: 11.5, fontWeight: '700', color: g.is_active ? '#047857' : '#b91c1c' }}>{g.is_active ? 'ON' : 'OFF'}</Text>
                            )}
                            {canPlan && cEdit ? (
                              <TouchableOpacity onPress={() => handleRenamePlan(g)} style={styles.comboPlanBtn}>
                                <Feather name="edit-3" size={12} color={COLORS.textMain} />
                                <Text style={styles.comboPlanBtnText}>Rename</Text>
                              </TouchableOpacity>
                            ) : null}
                            {canPlan && cAdd ? (
                              <TouchableOpacity onPress={() => handleOpenCreateCombo(g)} style={[styles.comboPlanBtn, { borderColor: '#f9a8d4', backgroundColor: '#fdf2f8' }]}>
                                <Feather name="plus" size={12} color="#db2777" />
                                <Text style={[styles.comboPlanBtnText, { color: '#db2777' }]}>Sub plan</Text>
                              </TouchableOpacity>
                            ) : null}
                            {canPlan && cDel && item.__count === 0 ? (
                              <TouchableOpacity onPress={() => handleDeletePlan(g)} style={[styles.comboPlanBtn, { borderColor: '#fecaca' }]}>
                                <Feather name="trash-2" size={12} color="#ef4444" />
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        );
                      }
                      const comboId = item.combo_id || item.id;
                      const isActive = item.is_active === 1 || item.is_active === true || item.is_active === '1';
                      // combo_plans.php returns nested { internet: {...}, iptv: {...} }
                      const inet = item.internet || {};
                      const isOttRow = item.combo_type === 'ott';
                      const tv = (isOttRow ? item.ott : item.iptv) || {};
                      const inetPrice = Number(inet.price ?? item.internet_price ?? 0);
                      const iptvPrice = Number(tv.price ?? item.iptv_price ?? 0);
                      const sumPrice = Number(item.separate_total ?? inetPrice + iptvPrice);
                      const comboPrice = Number(item.price || 0);
                      const discount = sumPrice > comboPrice ? sumPrice - comboPrice : 0;
                      const unavailable = item.is_available === false;
                      const m = item.margins && typeof item.margins === 'object' ? item.margins : {};
                      return (
                        <View key={comboId} style={[styles.comboTr, !isActive && { backgroundColor: '#fafafa' }]}>
                          <Text style={[styles.comboTd, { width: 60, color: COLORS.textMuted }]}>#{comboId}</Text>
                          <View style={{ flex: 1, minWidth: 220, paddingRight: 10, paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: '#fbcfe8' }}>
                            <Text style={[styles.comboTd, { fontWeight: '800' }]} numberOfLines={1}>{comboDurationLabel(item)}</Text>
                            <Text style={{ fontSize: 11.5, color: COLORS.textMuted }} numberOfLines={1}>{item.combo_name}</Text>
                            {unavailable ? (
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 }}>
                                <Feather name="alert-triangle" size={11} color="#b45309" />
                                <Text style={{ fontSize: 11, color: '#92400e', flexShrink: 1 }} numberOfLines={2}>{item.unavailable_reason || 'One of the plans is no longer mapped for this operator.'}</Text>
                              </View>
                            ) : null}
                          </View>
                          <View style={{ width: 200, paddingRight: 10, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                            <Feather name="wifi" size={14} color="#06b6d4" />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.comboTd} numberOfLines={1}>{inet.plan_name || item.internet_plan_name || 'Internet plan'}</Text>
                              <Text style={styles.comboSub} numberOfLines={1}>{inet.sub_plan_name || (inet.validity ? `${inet.validity} days` : '')}</Text>
                            </View>
                          </View>
                          <View style={{ width: 200, paddingRight: 10, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                            <Feather name={isOttRow ? 'play-circle' : 'tv'} size={14} color={isOttRow ? '#0ea5e9' : '#8b5cf6'} />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.comboTd} numberOfLines={1}>{tv.plan_name || item.iptv_plan_name || 'IPTV pack'}</Text>
                              {!isOttRow && tv.sub_plan_id ? (
                                <TouchableOpacity onPress={() => setComboChannels({ sub_plan_id: tv.sub_plan_id, name: tv.plan_name })}>
                                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#7c3aed', textDecorationLine: 'underline' }}>Channels (with FTA)</Text>
                                </TouchableOpacity>
                              ) : null}
                              <Text style={styles.comboSub} numberOfLines={1}>{isOttRow ? `OTT · ${tv.duration || ''}` : [Number(item.months) > 1 ? `${item.months} months` : tv.validity_days ? `${tv.validity_days} days` : null, item.fta_included === false ? '+ FTA on recharge' : 'FTA included'].filter(Boolean).join(' · ')}</Text>
                              {item.combo_type === 'iptv_ott' && item.ott ? (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                                  <Feather name="play-circle" size={11} color="#0ea5e9" />
                                  <Text style={styles.comboSub} numberOfLines={1}>{['+ OTT ' + (item.ott.plan_name || ''), item.ott.duration].filter(Boolean).join(' · ')}</Text>
                                </View>
                              ) : null}
                            </View>
                          </View>
                          {!readOnly && chain.length ? <Text style={[styles.comboTd, { width: 120, textAlign: 'right' }]}>{money(item.sa_price ?? comboPrice)}</Text> : null}
                          {!readOnly ? chain.map((a) => (
                            <Text key={a.partner_id} style={[styles.comboTd, { width: 130, textAlign: 'right', color: '#047857' }]}>{money(m[a.partner_id])}</Text>
                          )) : null}
                          {showMine ? <Text style={[styles.comboTd, { width: 110, textAlign: 'right', color: '#047857', fontWeight: '700' }]}>{money(m[user?.partner_id] ?? m[String(user?.partner_id)])}</Text> : null}
                          <View style={{ width: 130, alignItems: 'flex-end' }}>
                            <Text style={[styles.comboTd, { fontWeight: '800', color: '#db2777' }]}>₹{comboPrice.toFixed(2)}</Text>
                          </View>
                          <View style={{ width: 100, alignItems: 'center' }}>
                            <TouchableOpacity onPress={() => !readOnly && cEdit && handleToggleComboStatus(item)} disabled={readOnly || !cEdit} title={readOnly || !cEdit ? undefined : isActive ? 'Switch off' : 'Switch on'}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isActive ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 }}>
                                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: isActive ? '#10b981' : '#ef4444' }} />
                                <Text style={{ fontSize: 11, fontWeight: '700', color: isActive ? '#10b981' : '#ef4444' }}>{isActive ? 'ACTIVE' : 'INACTIVE'}</Text>
                              </View>
                            </TouchableOpacity>
                          </View>
                          {!readOnly ? (
                          <View style={{ width: 160, flexDirection: 'row', justifyContent: 'flex-end', gap: 6 }}>
                            {cEdit ? (
                            <TouchableOpacity
                              style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#ffffff' }}
                              onPress={() => handleOpenEditCombo(item)}
                            >
                              <Feather name="edit-2" size={13} color={COLORS.textMain} />
                              <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.textMain }}>Edit</Text>
                            </TouchableOpacity>
                            ) : null}
                            {cDel ? (
                            <TouchableOpacity
                              style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: 'rgba(239, 68, 68, 0.1)' }}
                              onPress={() => handleDeleteCombo(comboId)}
                              disabled={deletingComboId === comboId}
                            >
                              {deletingComboId === comboId ? (
                                <ActivityIndicator size="small" color="#ef4444" />
                              ) : (
                                <>
                                  <Feather name="trash-2" size={13} color="#ef4444" />
                                  <Text style={{ fontSize: 12, fontWeight: '600', color: '#ef4444' }}>Delete</Text>
                                </>
                              )}
                            </TouchableOpacity>
                            ) : null}
                            {!cEdit && !cDel ? <Text style={{ fontSize: 11.5, color: '#94a3b8' }}>View only</Text> : null}
                          </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                </ScrollView>
                  );
                })()}
              </View>
            )}
          </View>
        </ScrollView>
        {renderComboModal()}
        {comboChannels ? <IptvChannelsModal pack={comboChannels} onClose={() => setComboChannels(null)} /> : null}
      </View>
    );
  }

  // 6. FULL SCREEN PARTNER DETAILS VIEW (WHEN ROW CLICKED)
  if (selectedPartner) {
    const p = selectedPartner;
    const pid = p.partner_id || p.id;
    const isEnabled = p.status === 'enabled';
    const isOperatorPartner = String(p.account_role || 'operator').toLowerCase() === 'operator';
    const inetStats = partner?.internet || {};
    const iptvStats = partner?.iptv || {};
    const inetCards = [
      { label: 'Total', value: inetStats.total, color: COLORS.textMain },
      { label: 'Active', value: inetStats.active, color: COLORS.accentEmerald },
      { label: 'Online', value: inetStats.online, color: '#3b82f6' },
      { label: 'Expired', value: inetStats.expired, color: COLORS.accentRose },
      { label: 'Suspended', value: inetStats.suspend ?? inetStats.suspended, color: COLORS.accentAmber },
      { label: 'Disabled', value: inetStats.disabled, color: '#64748b' },
      { label: 'New', value: inetStats.new, color: '#8b5cf6' },
    ];
    const iptvCards = [
      { label: 'Total STBs', value: iptvStats.total, color: COLORS.textMain },
      { label: 'Active', value: iptvStats.active, color: COLORS.accentEmerald },
      { label: 'Expired', value: iptvStats.expired, color: COLORS.accentRose },
    ];
    const ottStats = partner?.ott || {};
    const ottCards = [
      { label: 'Total', value: ottStats.total, color: COLORS.textMain },
      { label: 'Active', value: ottStats.active, color: COLORS.accentEmerald },
      { label: 'Expired', value: ottStats.expired, color: COLORS.accentRose },
      { label: 'New', value: ottStats.new, color: '#8b5cf6' },
    ];
    const backLabel = partnerTrail.length ? `Back to ${partnerTrail[partnerTrail.length - 1].partner_name}` : 'Back to Partners';
    const levelChain = Array.isArray(p.admin_chain) ? p.admin_chain : [];
    // packages are synced / assigned only on the partner directly under the super admin; the
    // partners below it get them (with the margins) from there
    const packagesFrom = levelChain.length ? levelChain[0] : null;
    // a Super Distributor (admin directly under the super admin): its packages are on the Packages page
    const topAdmin = !packagesFrom && String(p.account_role || '').toLowerCase() === 'admin';
    const ActionBtn = ({ icon, label, color, onPress, busy, disabled }) => (
      <TouchableOpacity
        style={[styles.pdAction, { borderColor: `${color}55`, backgroundColor: `${color}12` }, (busy || disabled) && { opacity: 0.6 }]}
        onPress={onPress}
        disabled={busy || disabled}
      >
        {busy ? <ActivityIndicator size="small" color={color} /> : <Feather name={icon} size={14} color={color} />}
        <Text style={[styles.pdActionText, { color }]}>{label}</Text>
      </TouchableOpacity>
    );
    // sync next to a section title; icon only on phones
    const SyncBtn = ({ label, color, onPress, busy }) => (readOnly ? null : (
      <TouchableOpacity
        style={[styles.pdSyncBtn, { borderColor: `${color}55`, backgroundColor: `${color}12` }, isMobile && styles.pdSyncBtnIcon, busy && { opacity: 0.6 }]}
        onPress={onPress}
        disabled={busy}
        accessibilityLabel={label}
        title={label}
      >
        {busy ? <ActivityIndicator size="small" color={color} /> : <Feather name="refresh-cw" size={13} color={color} />}
        {isMobile ? null : <Text style={[styles.pdSyncText, { color }]}>{label}</Text>}
      </TouchableOpacity>
    ));
    const StatStrip = ({ cards }) => (
      <View style={styles.pdStatRow}>
        {cards.map((c) => (
          <View key={c.label} style={styles.pdStat}>
            <Text style={[styles.pdStatNum, { color: c.color }]}>{loadingPartner && !partner ? '…' : c.value ?? 0}</Text>
            <Text style={styles.pdStatLbl}>{c.label}</Text>
          </View>
        ))}
      </View>
    );

    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
        <ScrollView
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingHorizontal: isMobile ? 12 : 24, paddingVertical: isMobile ? 14 : 24, width: '100%' }]}
        >
          <TouchableOpacity style={[styles.backBtn, { alignSelf: 'flex-start', marginBottom: 14 }]} onPress={handleClosePartnerDetails}>
            <Feather name="arrow-left" size={16} color={COLORS.textMain} />
            <Text style={styles.backBtnText}>{backLabel}</Text>
          </TouchableOpacity>

          {/* where this partner sits: Super Admin › Super Distributor › ... */}
          <Text style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 10 }}>
            Super Admin{levelChain.map((a) => ` › ${a.label}: ${a.partner_name}`).join('')} › <Text style={{ fontWeight: '700', color: COLORS.textMain }}>{levelLabelOf(p)}: {p.partner_name}</Text>
          </Text>

          {/* HEADER: identity, status, wallet, account actions */}
          <View style={styles.heroCard}>
            <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 16, alignItems: 'flex-start' }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14, flex: 1, minWidth: 0 }}>
                <View style={styles.heroAvatar}>
                  <Text style={styles.heroAvatarText}>{(p.partner_name || 'P').charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Text style={styles.heroTitle}>{p.partner_name}</Text>
                    <View style={styles.idBadge}><Text style={styles.idText}>#{pid}</Text></View>
                    <LevelBadge partner={p} />
                    <TouchableOpacity onPress={() => !readOnly && setConfirmStatusPartner(p)} disabled={readOnly} title={isEnabled ? 'Disable this partner' : 'Enable this partner'}>
                      <View style={[styles.statusTag, isEnabled ? styles.tagEnabled : styles.tagDisabled]}>
                        <View style={[styles.statusDot, isEnabled ? styles.dotEnabled : styles.dotDisabled]} />
                        <Text style={[styles.tagText, isEnabled ? styles.tagTextEnabled : styles.tagTextDisabled]}>{isEnabled ? 'ENABLED' : 'DISABLED'}</Text>
                      </View>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.heroSubtitle}>
                    {[p.company_name, p.partner_mobile, p.account_username ? `login: ${p.account_username}` : null].filter(Boolean).join('  ·  ')}
                  </Text>
                  {p.partner_region ? (
                    <Text style={[styles.heroSubtitle, { marginTop: 2 }]} numberOfLines={2}>Address: {p.partner_region}</Text>
                  ) : null}
                  {p.created_by_name && String(p.created_by) !== String(pid) ? (
                    <Text style={[styles.heroSubtitle, { marginTop: 2 }]}>Under {p.created_by_name} (#{p.created_by})</Text>
                  ) : null}
                </View>
              </View>

              <View style={styles.pdWallet}>
                {p.wallet_mode === 'split' && Array.isArray(p.wallets) && p.wallets.length ? (
                  <>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                      <Text style={styles.heroWalletLabel}>WALLETS · TOTAL</Text>
                      <Text style={[styles.heroWalletValue, { fontSize: 15 }]}>₹{Number(p.wallet_balance || 0).toLocaleString('en-IN')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                      {p.wallets.map((w) => {
                        const c = WALLET_COLORS[w.type] || '#475569';
                        const neg = Number(w.balance) < 0;
                        return (
                          <View key={w.type} style={{ borderWidth: 1, borderColor: `${c}55`, backgroundColor: '#ffffff', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, minWidth: 86 }}>
                            <Text style={{ fontSize: 10, fontWeight: '800', color: c, letterSpacing: 0.4 }}>{String(w.type).toUpperCase()}</Text>
                            <Text style={{ fontSize: 15, fontWeight: '800', color: neg ? '#dc2626' : '#0f172a' }}>₹{Number(w.balance || 0).toLocaleString('en-IN')}</Text>
                          </View>
                        );
                      })}
                    </View>
                    {(() => {
                      // money still in a wallet of the other mode (e.g. left in the old single wallet) counts in the total
                      const rest = Math.round((Number(p.wallet_balance || 0) - p.wallets.reduce((t, w) => t + Number(w.balance || 0), 0)) * 100) / 100;
                      return Math.abs(rest) >= 0.01 ? (
                        <Text style={{ fontSize: 11, color: '#b45309', marginTop: 4 }}>₹{rest.toLocaleString('en-IN')} is still in the old single wallet (part of the total)</Text>
                      ) : null;
                    })()}
                  </>
                ) : (
                  <>
                    <Text style={styles.heroWalletLabel}>WALLET BALANCE</Text>
                    <Text style={styles.heroWalletValue}>₹{Number(p.wallet_balance || 0).toLocaleString('en-IN')}</Text>
                  </>
                )}
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                  {!readOnly && pWallet ? (
                    <>
                      {pWalletCredit ? (
                        <TouchableOpacity style={[styles.pdMini, { backgroundColor: '#10b981' }]} onPress={() => handleOpenWallet(p, 'credit')}>
                          <Feather name="plus" size={12} color="#fff" /><Text style={styles.pdMiniText}>Add</Text>
                        </TouchableOpacity>
                      ) : null}
                      {pWalletDebit ? (
                        <TouchableOpacity style={[styles.pdMini, { backgroundColor: '#ef4444' }]} onPress={() => handleOpenWallet(p, 'debit')}>
                          <Feather name="minus" size={12} color="#fff" /><Text style={styles.pdMiniText}>Deduct</Text>
                        </TouchableOpacity>
                      ) : null}
                    </>
                  ) : null}
                  <TouchableOpacity style={[styles.pdMini, { backgroundColor: '#475569' }]} onPress={() => handleOpenWallet(p, 'credit')}>
                    <Feather name="list" size={12} color="#fff" /><Text style={styles.pdMiniText}>History</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {!readOnly || canImpersonate ? (
              <View style={styles.pdAccountRow}>
                {!readOnly && pEdit ? <ActionBtn icon="edit-2" label="Edit Details" color="#2563eb" onPress={() => handleOpenEdit(p)} /> : null}
                {!readOnly && pPass ? <ActionBtn icon="key" label="Reset Password" color="#d97706" onPress={() => handleOpenPartnerResetPass(p)} /> : null}
                {canImpersonate ? <ActionBtn icon="log-in" label="Login as Partner" color="#db2777" onPress={() => handleImpersonatePartner(p)} busy={impersonatingId === pid} /> : null}
                {!readOnly && pAdd && !isOperatorPartner && Number(p.admin_level || 0) < 3 ? (
                  <ActionBtn icon="user-plus" label={`Add ${Number(p.admin_level) === 1 ? 'Distributor' : 'Sub Distributor'} under`} color="#7c3aed" onPress={() => handleOpenCreate('admin', pid)} />
                ) : null}
                {canCreateOperator && !isOperatorPartner ? <ActionBtn icon="user-plus" label="Add Operator under" color="#059669" onPress={() => handleOpenCreate('operator', pid)} /> : null}
                {!readOnly && pChangeRole && !isOperatorPartner ? <ActionBtn icon="award" label="Change Role" color="#7c3aed" onPress={() => setMoveReq({ partner: p, mode: 'role' })} /> : null}
                {!readOnly && pMove ? (
                  <ActionBtn icon="git-branch" label={isOperatorPartner ? 'Change Distributor' : 'Move Under'} color="#0f766e" onPress={() => setMoveReq({ partner: p, mode: 'move' })} />
                ) : null}
                <PartnerMoveModal
                  visible={!!moveReq}
                  partner={moveReq?.partner}
                  mode={moveReq?.mode}
                  onClose={() => setMoveReq(null)}
                  onDone={() => refreshMovedPartner(pid)}
                />
                <RadiusBranchesModal
                  visible={!!radiusBranchPartner}
                  partner={radiusBranchPartner}
                  onClose={() => setRadiusBranchPartner(null)}
                  onSaved={(ids) => setSelectedPartner((prev) => (prev ? { ...prev, internet_branch_id: ids.join(',') } : prev))}
                />
              </View>
            ) : null}
          </View>

          {isOperatorPartner ? (() => {
            const isIptvBox = (b) =>
              String(b.plan_type || '').toLowerCase() === 'iptv' ||
              /iptv|stb|pioneer|android|set.?top/i.test(
                `${b.product_name || ''} ${b.model_name || ''} ${b.vendor_name || ''} ${b.pon_type || ''}`
              );
            const isCustomerRechargedActive = (custId) => {
              if (!custId) return false;
              const st = partnerBoxCustMap[String(custId)];
              if (!st) return false;
              return st === 'active' || st === 'online' || st === 'recharged';
            };
            const internetBoxes = partnerBoxOnus.filter((b) => !isIptvBox(b));
            const iptvBoxes = partnerBoxOnus.filter((b) => isIptvBox(b));

            const renderBoxStrip = (prefix, title, accentColor, list) => {
              if (!partnerBoxStats) return null;
              const stockBoxes = list.filter((o) =>
                ['not_configured', 'in_stock', 'configured', 'reserved'].includes(o.status)
              );
              const faultyBoxes = list.filter((o) => o.status === 'faulty' || o.status === 'in_repair');
              const assignedBoxes = list.filter((o) => o.status === 'assigned');
              const activeBoxes = assignedBoxes.filter((o) => isCustomerRechargedActive(o.user_id));
              const inactiveBoxes = assignedBoxes.filter((o) => !isCustomerRechargedActive(o.user_id));

              const cards = [
                { id: `${prefix}:stock`, label: 'Stock', value: stockBoxes.length, color: '#d97706', rows: stockBoxes },
                { id: `${prefix}:faulty`, label: 'Faulty', value: faultyBoxes.length, color: '#dc2626', rows: faultyBoxes },
                { id: `${prefix}:active`, label: 'Active', value: activeBoxes.length, color: '#16a34a', rows: activeBoxes },
                { id: `${prefix}:inactive`, label: 'Inactive', value: inactiveBoxes.length, color: '#e11d48', rows: inactiveBoxes },
              ];
              const activeCard = cards.find((c) => c.id === partnerBoxFilter);

              return (
                <View style={{ marginTop: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Feather name="box" size={13} color={accentColor} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#475569' }}>{title}</Text>
                    </View>
                    {activeCard ? (
                      <TouchableOpacity onPress={() => setPartnerBoxFilter(null)} style={{ paddingHorizontal: 6, paddingVertical: 2 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: accentColor }}>Clear</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <View style={styles.pdStatRow}>
                    {cards.map((c) => {
                      const selected = partnerBoxFilter === c.id;
                      return (
                        <TouchableOpacity
                          key={c.id}
                          onPress={() => setPartnerBoxFilter(selected ? null : c.id)}
                          style={[
                            styles.pdStat,
                            { flexBasis: 90, paddingVertical: 7, paddingHorizontal: 10 },
                            selected && { borderColor: c.color, backgroundColor: '#ffffff', borderWidth: 1.5 },
                          ]}
                        >
                          <Text style={[styles.pdStatNum, { fontSize: 17, color: c.color }]}>{c.value}</Text>
                          <Text style={styles.pdStatLbl}>{c.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {activeCard ? (
                    <View style={{ marginTop: 8, borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, gap: 6 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155' }}>
                        {title} · {activeCard.label} ({activeCard.rows.length})
                      </Text>
                      {activeCard.rows.length === 0 ? (
                        <Text style={{ fontSize: 11.5, color: '#64748b' }}>No boxes in this filter.</Text>
                      ) : (
                        activeCard.rows.map((b) => {
                          const warrantyParts = [];
                          if (b.partner_warranty_until || b.partner_warranty_months) {
                            warrantyParts.push(`Partner Warranty: ${b.partner_warranty_until || `${b.partner_warranty_months}m`}`);
                          }
                          if (b.customer_warranty_until || b.customer_warranty_months) {
                            warrantyParts.push(`Customer Warranty: ${b.customer_warranty_until || `${b.customer_warranty_months}m`}`);
                          }
                          return (
                            <View
                              key={b.id}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                backgroundColor: '#f8fafc',
                                borderWidth: 1,
                                borderColor: '#e2e8f0',
                                borderRadius: 8,
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                gap: 8,
                              }}
                            >
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={{ fontSize: 12, fontWeight: '700', color: '#0f172a' }} numberOfLines={1}>
                                  {b.serial_no || b.mac_address || `ONU #${b.id}`}
                                </Text>
                                <Text style={{ fontSize: 10.5, color: '#64748b' }} numberOfLines={1}>
                                  {[b.vendor_name, b.model_name, b.mac_address].filter(Boolean).join(' · ')}
                                </Text>
                                {(b.plan_name || warrantyParts.length > 0) ? (
                                  <Text style={{ fontSize: 10.5, color: '#0369a1', marginTop: 1 }} numberOfLines={1}>
                                    {[b.plan_name ? `Plan: ${b.plan_name}` : null, ...warrantyParts].filter(Boolean).join(' · ')}
                                  </Text>
                                ) : null}
                              </View>
                              <View style={{ alignItems: 'flex-end' }}>
                                <Text style={{ fontSize: 10.5, fontWeight: '700', color: activeCard.color }}>
                                  {b.status === 'assigned'
                                    ? isCustomerRechargedActive(b.user_id)
                                      ? 'ACTIVE'
                                      : 'INACTIVE'
                                    : String(b.status || '').replace(/_/g, ' ').toUpperCase()}
                                </Text>
                                {b.user_id ? (
                                  <Text style={{ fontSize: 10, color: '#64748b' }}>Cust #{b.user_id}</Text>
                                ) : null}
                              </View>
                            </View>
                          );
                        })
                      )}
                    </View>
                  ) : null}
                </View>
              );
            };

            return (
            <>
              {/* SUBSCRIBERS */}
              <View style={styles.pdSection}>
                <View style={styles.pdSectionHead}>
                  <Feather name="wifi" size={16} color={COLORS.primary} />
                  <Text style={styles.pdSectionTitle}>Internet Subscribers</Text>
                  <SyncBtn label="Sync Internet" color="#059669" onPress={() => handleSyncInternetUsers(p)} busy={syncingInetId === pid} />
                  {loadingPartner ? <ActivityIndicator size="small" color={COLORS.primary} /> : null}
                </View>
                {pCounts ? <StatStrip cards={inetCards} /> : null}
                {renderBoxStrip('inet', 'Internet Boxes', COLORS.primary, internetBoxes)}
                <View style={[styles.pdSectionHead, { marginTop: 16 }]}>
                  <Feather name="tv" size={16} color="#8b5cf6" />
                  <Text style={styles.pdSectionTitle}>IPTV Subscribers</Text>
                  <SyncBtn label="Sync IPTV" color="#7c3aed" onPress={() => handleSyncIptvUsers(p)} busy={syncingIptvId === pid} />
                </View>
                {pCounts ? <StatStrip cards={iptvCards} /> : null}
                {renderBoxStrip('iptv', 'IPTV Boxes', '#7c3aed', iptvBoxes)}
                <View style={[styles.pdSectionHead, { marginTop: 16 }]}>
                  <Feather name="play-circle" size={16} color="#0ea5e9" />
                  <Text style={styles.pdSectionTitle}>OTT Subscribers</Text>
                  <SyncBtn label="Sync OTT" color="#0284c7" onPress={() => handleSyncOttUsers(p)} busy={syncingOttId === pid} />
                </View>
                {pCounts ? <StatStrip cards={ottCards} /> : null}
              </View>

              {/* PLANS & SETUP */}
              {pPlans ? (
              <View style={styles.pdSection}>
                <View style={styles.pdSectionHead}>
                  <Feather name="sliders" size={16} color="#0f172a" />
                  <Text style={styles.pdSectionTitle}>Plans & Setup</Text>
                </View>
                {readOnly ? (
                  /* admins: the same tiles as the super admin; each opens, below, a view-only table
                     of what this operator has been given */
                  <View>
                    <View style={styles.pdTileGrid} onLayout={onTileGridLayout}>
                      {[
                        { id: 'internet', icon: 'wifi', label: 'Internet Plans', hint: 'Given on Packages', color: '#0284c7' },
                        { id: 'iptv', icon: 'tv', label: 'IPTV Plans', hint: 'Given on Packages', color: '#7c3aed' },
                        { id: 'combo', icon: 'layers', label: 'Combo Plans', hint: 'Given on Packages', color: '#db2777' },
                        { id: 'ott', icon: 'play-circle', label: 'OTT Plans', hint: 'Given on Packages', color: '#0ea5e9' },
                        { id: 'branches', icon: 'git-branch', label: 'IPTV Branches', hint: 'Pioneer branch mapping', color: '#0891b2' },
                        { id: 'kyc', icon: 'shield', label: 'KYC Providers', hint: 'DigiLocker / ScoreMe / QuickeKYC / manual', color: '#9333ea' },
                      ].map((t) => {
                        const on = plansPanel === t.id;
                        return (
                          <TouchableOpacity key={t.id} style={[styles.pdTile, tileFix, on && { borderColor: t.color, backgroundColor: `${t.color}0d` }]} onPress={() => setPlansPanel(on ? null : t.id)}>
                            <View style={[styles.pdTileIcon, { backgroundColor: `${t.color}18` }]}><Feather name={t.icon} size={16} color={t.color} /></View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.pdTileLabel}>{t.label}</Text>
                              <Text style={styles.pdTileHint} numberOfLines={1}>{t.hint}</Text>
                            </View>
                            <Feather name={on ? 'chevron-down' : 'chevron-right'} size={16} color={on ? t.color : '#94a3b8'} />
                          </TouchableOpacity>
                        );
                      })}
                      {pBillCycle ? <BillCycleTile partner={p} tileStyle={[styles.pdTile, tileFix]} iconStyle={styles.pdTileIcon} labelStyle={styles.pdTileLabel} hintStyle={styles.pdTileHint} /> : null}
                    </View>
                    {plansPanel ? (
                      <View style={{ marginTop: 12 }}>
                        <OperatorPlansView partner={p} viewerId={user?.partner_id} initialTab={plansPanel} hideTabs />
                      </View>
                    ) : null}
                  </View>
                ) : (
                <View style={styles.pdTileGrid} onLayout={onTileGridLayout}>
                  {[
                    // staff: each tile has its own permission. Below a Super Distributor the four plan
                    // tiles open the Packages page with this operator selected (packages are given there)
                    { show: packagesFrom ? can(user, 'packages.internet', 'view') : pPlanMap, icon: 'wifi', label: 'Internet Plans', hint: packagesFrom ? 'Given on Packages' : 'Map plans & prices', color: '#0284c7', onPress: () => (packagesFrom ? openPackagesFor(p, 'internet') : handleOpenInternetPlans(p)) },
                    { show: pBranches, icon: 'git-branch', label: 'RADIUS Branches', hint: radiusBranchCount(p) ? `${radiusBranchCount(p)} branch(es) · choose which ones` : 'Not set', color: '#0369a1', onPress: () => setRadiusBranchPartner(p) },
                    // IPTV: the Packages page (IPTV) for a Super Distributor too — its DPO prices are set
                    // there with "Prices & packages"
                    { show: packagesFrom || topAdmin ? can(user, 'packages.iptv', 'view') : pPlanMap, icon: 'tv', label: 'IPTV Plans', hint: packagesFrom || topAdmin ? 'Packages › IPTV' : 'Map packs & prices', color: '#7c3aed', onPress: () => (packagesFrom || topAdmin ? openPackagesFor(p, 'iptv') : handleOpenIptvPlans(p)) },
                    { show: packagesFrom ? can(user, 'packages.combo', 'view') : can(user, 'combo.plans', 'view'), icon: 'layers', label: 'Combo Plans', hint: packagesFrom ? 'Given on Packages' : 'Internet + IPTV / OTT bundles', color: '#db2777', onPress: () => (packagesFrom ? openPackagesFor(p, 'combo') : handleOpenComboPlans(p)) },
                    { show: packagesFrom ? can(user, 'packages.ott', 'view') : pPlanMap, icon: 'play-circle', label: 'OTT Plans', hint: packagesFrom ? 'Given on Packages' : p.ott_franchise_id ? `Franchise ${p.ott_franchise_id}` : 'Set the OTT franchise id', color: '#0ea5e9', onPress: () => (packagesFrom ? openPackagesFor(p, 'ott') : setOttPlansPartner(p)) },
                    { show: pBranches, icon: 'git-branch', label: 'IPTV Branches', hint: 'Pioneer branch mapping', color: '#0891b2', onPress: () => handleOpenAssignBranches(p) },
                    { show: pKyc, icon: 'shield', label: 'KYC Providers', hint: 'DigiLocker / ScoreMe / QuickeKYC / manual', color: '#9333ea', onPress: () => handleOpenKycProviders(p) },
                    { show: pGateways, icon: 'credit-card', label: 'Payment Gateways', hint: pgGatewaysHint(p), color: '#0284c7', onPress: () => setPgGatewaysPartner(p) },
                    { show: pGateways && !!ebSplitAcc && ebSplitAcc.pid === (p.partner_id || p.id), icon: 'git-branch', label: 'Easebuzz Split', hint: 'Split accounts & % of top-ups', color: '#7c3aed', onPress: () => setEbSplitOpen({ account: ebSplitAcc.account, operator: { partner_id: p.partner_id || p.id, partner_name: p.partner_name, company_name: p.company_name } }) },
                  ].filter((t) => t.show).map((t) => (
                    <TouchableOpacity key={t.label} style={[styles.pdTile, tileFix]} onPress={t.onPress}>
                      <View style={[styles.pdTileIcon, { backgroundColor: `${t.color}18` }]}><Feather name={t.icon} size={16} color={t.color} /></View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.pdTileLabel}>{t.label}</Text>
                        <Text style={styles.pdTileHint} numberOfLines={1}>{t.hint}</Text>
                      </View>
                      <Feather name="chevron-right" size={16} color="#94a3b8" />
                    </TouchableOpacity>
                  ))}
                  {/* one grid for every tile, so the rows line up */}
                  {pBillCycle ? <BillCycleTile partner={p} tileStyle={[styles.pdTile, tileFix]} iconStyle={styles.pdTileIcon} labelStyle={styles.pdTileLabel} hintStyle={styles.pdTileHint} /> : null}
                    <TouchableOpacity style={[styles.pdTile, tileFix]} onPress={openAllocateBoxModal}>
                      <View style={[styles.pdTileIcon, { backgroundColor: '#0284c718' }]}>
                        <Feather name="send" size={16} color="#0284c7" />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.pdTileLabel}>Allocate / Assign Boxes</Text>
                        <Text style={styles.pdTileHint} numberOfLines={1}>
                          Transfer boxes with plan & warranty
                        </Text>
                      </View>
                      <Feather name="chevron-right" size={16} color="#94a3b8" />
                    </TouchableOpacity>
                    {(() => {
                      const retrievable = partnerBoxOnus.filter((b) => {
                        if (['not_configured', 'in_stock', 'configured', 'reserved'].includes(b.status)) return true;
                        if (b.status === 'assigned') return !isCustomerRechargedActive(b.user_id);
                        return false;
                      });
                      return (
                        <TouchableOpacity
                          style={[styles.pdTile, tileFix]}
                          onPress={() => openRetrieveBoxModal(retrievable)}
                        >
                          <View style={[styles.pdTileIcon, { backgroundColor: '#e11d4818' }]}>
                            <Feather name="rotate-ccw" size={16} color="#e11d48" />
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.pdTileLabel}>Retrieve Inactive Boxes</Text>
                            <Text style={styles.pdTileHint} numberOfLines={1}>
                              {retrievable.length} inactive / stock box(es)
                            </Text>
                          </View>
                          <Feather name="chevron-right" size={16} color="#94a3b8" />
                        </TouchableOpacity>
                      );
                    })()}
                </View>
                )}
              </View>
              ) : null}

              {/* PERMISSIONS: what this operator may do (switches) + the IPTV grace period */}
              {!readOnly && (pEdit || pKyc || (isOperatorPartner && pMobileChange)) ? (
              <View style={styles.pdSection}>
                <View style={styles.pdSectionHead}>
                  <Feather name="shield" size={16} color="#0f172a" />
                  <Text style={styles.pdSectionTitle}>Permissions</Text>
                </View>
                <View style={styles.pdTileGrid}>
                  {pEdit ? <ProfileEditAccessTile partner={p} onChanged={(v) => setSelectedPartner((prev) => (prev ? { ...prev, profile_edit_allowed: v } : prev))} /> : null}
                  {pKyc ? <AadhaarForRechargeTile partner={p} onChanged={(v) => setSelectedPartner((prev) => (prev ? { ...prev, aadhaar_required_for_recharge: v } : prev))} /> : null}
                  {isOperatorPartner && pMobileChange ? <MobileChangeTile partner={p} /> : null}
                  {pMobileChange ? <GraceDaysTile partner={p} /> : null}
                </View>
              </View>
              ) : null}

              {/* NETWORK DEVICES (NMS) */}
              <PartnerDevices partner={p} />
            </>
            );
          })() : (
            <>
              {/* PACKAGES: synced and assigned here, passed down to everyone below with the margins */}
              {!packagesFrom && (pPlanMap || can(user, 'combo.plans', 'view')) ? (
                <View style={styles.pdSection}>
                  <View style={styles.pdSectionHead}>
                    <Feather name="package" size={16} color="#0f172a" />
                    <Text style={styles.pdSectionTitle}>Packages</Text>
                  </View>
                  <Text style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 10 }}>
                    Synced and assigned here only. Every partner below {p.partner_name} gets them with the margins of the levels above it.
                  </Text>
                  {readOnly ? (
                    <OperatorPlansView partner={p} viewerId={user?.partner_id} />
                  ) : (
                    <View style={styles.pdTileGrid}>
                      {[
                        { show: packagesFrom ? can(user, 'packages.internet', 'view') : pPlanMap, icon: 'wifi', label: 'Internet Plans', hint: 'Sync from RADIUS · assign · super admin price', color: '#0284c7', onPress: () => handleOpenInternetPlans(p) },
                        // the Packages page (IPTV) with this partner selected; its DPO prices: "Prices & packages" there
                        { show: packagesFrom ? can(user, 'packages.iptv', 'view') : pPlanMap, icon: 'tv', label: 'IPTV Plans', hint: 'Packages › IPTV · prices & margins', color: '#7c3aed', onPress: () => openPackagesFor(p, 'iptv') },
                        { show: packagesFrom ? can(user, 'packages.ott', 'view') : pPlanMap, icon: 'play-circle', label: 'OTT Plans', hint: 'Assign packages · super admin price', color: '#0ea5e9', onPress: () => setOttPlansPartner(p) },
                        { show: can(user, 'combo.plans', 'view'), icon: 'layers', label: 'Combo Plans', hint: 'Internet + IPTV / OTT bundles for the tree', color: '#db2777', onPress: () => handleOpenComboPlans(p) },
                        { show: tabAllowed(user, 'plan_margins'), icon: 'package', label: 'Packages', hint: 'Give packages and margins to the partners below', color: '#0f766e', onPress: () => { if (typeof window !== 'undefined') window.location.hash = `#${packagesHome(user)}`; } },
                      ].filter((t) => t.show).map((t) => (
                        <TouchableOpacity key={t.label} style={styles.pdTile} onPress={t.onPress}>
                          <View style={[styles.pdTileIcon, { backgroundColor: `${t.color}18` }]}><Feather name={t.icon} size={16} color={t.color} /></View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.pdTileLabel}>{t.label}</Text>
                            <Text style={styles.pdTileHint} numberOfLines={1}>{t.hint}</Text>
                          </View>
                          <Feather name="chevron-right" size={16} color="#94a3b8" />
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              ) : null}

              {/* ADMIN DASHBOARD: every operator below this admin */}
              {pCounts ? (
              <View style={styles.pdSection}>
                <View style={styles.pdSectionHead}>
                  <Feather name="bar-chart-2" size={16} color={COLORS.primary} />
                  <Text style={styles.pdSectionTitle}>Customers of every operator below {p.partner_name}</Text>
                  {loadingPartner ? <ActivityIndicator size="small" color={COLORS.primary} /> : null}
                </View>
                <Text style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 6 }}>Internet</Text>
                <StatStrip cards={inetCards} />
                <Text style={{ fontSize: 12, color: COLORS.textMuted, marginVertical: 6 }}>IPTV</Text>
                <StatStrip cards={iptvCards} />
                <Text style={{ fontSize: 12, color: COLORS.textMuted, marginVertical: 6 }}>OTT</Text>
                <StatStrip cards={ottCards} />
              </View>
              ) : null}

              {/* PARTNERS UNDER THIS ADMIN — same table as the main Partners page */}
              <View style={[styles.pdSection, { padding: 0, overflow: 'hidden' }]}>
                <View style={[styles.pdSectionHead, { padding: 16, marginBottom: 0 }]}>
                  <Feather name="git-merge" size={16} color="#0f172a" />
                  <Text style={styles.pdSectionTitle}>Partners under {p.partner_name}</Text>
                  {loadingAdminChildren ? <ActivityIndicator size="small" color={COLORS.primary} /> : null}
                </View>
                <PartnersTable
                  key={`under_${p.partner_id}`}
                  list={adminChildren}
                  loading={loadingAdminChildren && adminChildren.length === 0}
                  isMobile={isMobile}
                  emptyText={`${p.partner_name} has no partners under it yet.`}
                  fetchChildren={(id) => OneBssApi.getPartnersCreatedBy(id)}
                  onOpen={(ch, above = []) => handleOpenFromTree(ch, [...partnerTrail, p, ...above])}
                  onWallet={(ch) => handleOpenWallet(ch)}
                  onToggleStatus={readOnly ? null : (ch) => setConfirmStatusPartner(ch)}
                  onImpersonate={canImpersonate ? (ch) => handleImpersonatePartner(ch) : null}
                  impersonatingId={impersonatingId}
                  onResetPassword={readOnly ? null : (ch) => handleOpenPartnerResetPass(ch)}
                />
              </View>
            </>
          )}
        </ScrollView>
        {renderResetPasswordModal()}
        {renderConfirmStatusModal()}
        {renderKycProvidersModal()}
        <PgGatewaysModal visible={!!pgGatewaysPartner} partner={pgGatewaysPartner} readOnly={!pGatewaysEdit} onClose={closePgGateways} stepLabel={setupStepLabel('pg')} />
        <OperatorSplitModal target={ebSplitOpen} canEdit={pGatewaysEdit} onClose={() => setEbSplitOpen(null)} />
        {renderAssignBranchesModal()}
        {renderComboModal()}
        {comboChannels ? <IptvChannelsModal pack={comboChannels} onClose={() => setComboChannels(null)} /> : null}

        {/* MODAL: ALLOCATE / ASSIGN BOXES TO PARTNER WITH PLAN & WARRANTY */}
        {showAllocateBoxModal && (
          <Modal transparent animationType="fade" visible={showAllocateBoxModal} onRequestClose={() => setShowAllocateBoxModal(false)}>
            <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
              <View style={{ width: '100%', maxWidth: 560, maxHeight: '90%', backgroundColor: '#ffffff', borderRadius: 14, overflow: 'hidden' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: '#f8fafc' }}>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a' }}>
                      Allocate Configured Boxes to {p.partner_name}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                      Transfers configured boxes from stock by count.
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setShowAllocateBoxModal(false)} style={{ padding: 4 }}>
                    <Feather name="x" size={18} color="#64748b" />
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ padding: 16 }}>
                  <View style={{ backgroundColor: '#f0f9ff', borderWidth: 1, borderColor: '#bae6fd', borderRadius: 10, padding: 14, marginBottom: 16 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#0369a1', marginBottom: 8 }}>
                      1. Boxes to Transfer (Configured Stock Available: {allocLoading ? '...' : allocUnassignedOnus.length})
                    </Text>
                    {allocLoading ? (
                      <ActivityIndicator size="small" color="#0284c7" style={{ alignSelf: 'flex-start' }} />
                    ) : allocUnassignedOnus.length === 0 ? (
                      <Text style={{ fontSize: 12.5, color: '#dc2626', fontWeight: '600' }}>
                        No configured boxes available in stock to transfer.
                      </Text>
                    ) : (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <View style={{ flex: 1, minWidth: 180 }}>
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155', marginBottom: 4 }}>
                            Number of Boxes (Count) *
                          </Text>
                          <TextInput
                            style={{ height: 38, borderWidth: 1, borderColor: '#94a3b8', borderRadius: 8, paddingHorizontal: 12, fontSize: 14, fontWeight: '700', backgroundColor: '#ffffff', color: '#0f172a' }}
                            keyboardType="numeric"
                            placeholder={`1 - ${allocUnassignedOnus.length}`}
                            placeholderTextColor="#94a3b8"
                            value={allocCount}
                            onChangeText={(t) => setAllocCount(t.replace(/[^0-9]/g, ''))}
                          />
                        </View>
                        <View style={{ flexDirection: 'row', gap: 6, marginTop: 18 }}>
                          {[5, 10, 25, allocUnassignedOnus.length]
                            .filter((n, idx, arr) => n > 0 && n <= allocUnassignedOnus.length && arr.indexOf(n) === idx)
                            .map((n) => (
                              <TouchableOpacity
                                key={n}
                                onPress={() => setAllocCount(String(n))}
                                style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#bae6fd' }}
                              >
                                <Text style={{ fontSize: 12, fontWeight: '700', color: '#0284c7' }}>
                                  {n === allocUnassignedOnus.length ? `All (${n})` : n}
                                </Text>
                              </TouchableOpacity>
                            ))}
                        </View>
                      </View>
                    )}
                  </View>

                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 6 }}>
                    2. Plan (All Plans — Optional)
                  </Text>
                  <View style={{ marginBottom: 14 }}>
                    <SearchSelect
                      value={allocPlanId}
                      onChange={(v) => setAllocPlanId(String(v || ''))}
                      placeholder="-- No Plan / Select Plan (Optional) --"
                      searchPlaceholder="Search plan by name or type (Combo, Internet, IPTV)..."
                      options={[
                        { value: '', label: '-- No Plan --', search: 'none no plan' },
                        ...[
                          { type: 'combo', tag: 'Combo', list: allocPlans.combo || [] },
                          { type: 'internet', tag: 'Internet', list: allocPlans.internet || [] },
                          { type: 'iptv', tag: 'IPTV', list: allocPlans.iptv || [] },
                        ].flatMap((grp) =>
                          grp.list.map((pl, idx) => {
                            const id = pl.combo_id || pl.sub_plan_id || pl.plan_id || pl.pack_id || pl.id || idx;
                            const label =
                              pl.combo_name ||
                              pl.group_name ||
                              pl.sub_plan_name ||
                              pl.plan_name ||
                              pl.pack_name ||
                              pl.name ||
                              pl.title ||
                              `Plan #${id}`;
                            return {
                              value: `${grp.type}:${id}`,
                              label: `[${grp.tag}] ${label}`,
                              sub: grp.tag,
                              search: `${grp.tag} ${label} ${id}`,
                            };
                          })
                        ),
                      ]}
                    />
                  </View>

                  <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Partner Warranty (Months)</Text>
                      <TextInput
                        style={{ height: 36, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 10, fontSize: 12.5 }}
                        keyboardType="numeric"
                        value={allocPartnerWarranty}
                        onChangeText={(t) => setAllocPartnerWarranty(t.replace(/[^0-9]/g, ''))}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Customer Warranty (Months)</Text>
                      <TextInput
                        style={{ height: 36, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 10, fontSize: 12.5 }}
                        keyboardType="numeric"
                        value={allocCustWarranty}
                        onChangeText={(t) => setAllocCustWarranty(t.replace(/[^0-9]/g, ''))}
                      />
                    </View>
                  </View>

                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Notes</Text>
                  <TextInput
                    style={{ height: 36, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 10, fontSize: 12.5 }}
                    placeholder="Optional handover notes"
                    placeholderTextColor="#94a3b8"
                    value={allocNotes}
                    onChangeText={setAllocNotes}
                  />
                </ScrollView>

                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, padding: 14, borderTopWidth: 1, borderTopColor: '#e2e8f0' }}>
                  <TouchableOpacity
                    style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1' }}
                    onPress={() => setShowAllocateBoxModal(false)}
                    disabled={allocSubmitting}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#475569' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: '#0284c7', opacity: allocSubmitting ? 0.7 : 1 }}
                    onPress={submitAllocateBoxes}
                    disabled={allocSubmitting}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#ffffff' }}>
                      {allocSubmitting ? 'Allocating...' : 'Allocate Boxes'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        )}

        {/* MODAL: RETRIEVE INACTIVE / UNUSED BOXES FROM PARTNER */}
        {showRetrieveBoxModal && (
          <Modal transparent animationType="fade" visible={showRetrieveBoxModal} onRequestClose={() => setShowRetrieveBoxModal(false)}>
            <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
              <View style={{ width: '100%', maxWidth: 520, maxHeight: '88%', backgroundColor: '#ffffff', borderRadius: 14, overflow: 'hidden' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a' }}>
                    Retrieve Inactive Boxes ({p.partner_name})
                  </Text>
                  <TouchableOpacity onPress={() => setShowRetrieveBoxModal(false)}>
                    <Feather name="x" size={18} color="#64748b" />
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ padding: 16, maxHeight: 400 }}>
                  {(() => {
                    const retrievable = partnerBoxOnus.filter((b) => {
                      if (['not_configured', 'in_stock', 'configured', 'reserved'].includes(b.status)) return true;
                      if (b.status === 'assigned') {
                        const st = b.user_id ? partnerBoxCustMap[String(b.user_id)] || '' : '';
                        return !(st === 'active' || st === 'online' || st === 'recharged');
                      }
                      return false;
                    });
                    if (retrievable.length === 0) {
                      return <Text style={{ fontSize: 12.5, color: '#64748b', textAlign: 'center', paddingVertical: 16 }}>No inactive or stock boxes to retrieve.</Text>;
                    }
                    return (
                      <>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 8 }}>
                          Select Boxes to Retrieve ({retrieveSelectedIds.length} / {retrievable.length})
                        </Text>
                        {retrievable.map((b) => {
                          const checked = retrieveSelectedIds.includes(b.id);
                          return (
                            <TouchableOpacity
                              key={b.id}
                              onPress={() =>
                                setRetrieveSelectedIds((prev) =>
                                  prev.includes(b.id) ? prev.filter((x) => x !== b.id) : [...prev, b.id]
                                )
                              }
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 8,
                                paddingHorizontal: 10,
                                paddingVertical: 8,
                                borderWidth: 1,
                                borderColor: checked ? '#fda4af' : '#e2e8f0',
                                backgroundColor: checked ? '#fff1f2' : '#f8fafc',
                                borderRadius: 8,
                                marginBottom: 6,
                              }}
                            >
                              <Feather name={checked ? 'check-square' : 'square'} size={15} color={checked ? '#e11d48' : '#94a3b8'} />
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={{ fontSize: 12, fontWeight: '700', color: '#0f172a' }} numberOfLines={1}>
                                  {b.serial_no || b.mac_address || `ONU #${b.id}`}
                                </Text>
                                <Text style={{ fontSize: 10.5, color: '#64748b' }} numberOfLines={1}>
                                  {[b.vendor_name, b.model_name, b.status === 'assigned' ? `Inactive Cust #${b.user_id || '-'}` : b.status].filter(Boolean).join(' · ')}
                                </Text>
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155', marginTop: 8, marginBottom: 4 }}>Reason / Notes</Text>
                        <TextInput
                          style={{ height: 36, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 10, fontSize: 12.5 }}
                          value={retrieveNotes}
                          onChangeText={setRetrieveNotes}
                        />
                      </>
                    );
                  })()}
                </ScrollView>

                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, padding: 14, borderTopWidth: 1, borderTopColor: '#e2e8f0' }}>
                  <TouchableOpacity
                    style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1' }}
                    onPress={() => setShowRetrieveBoxModal(false)}
                    disabled={retrieveSubmitting}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#475569' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: '#e11d48', opacity: retrieveSubmitting ? 0.7 : 1 }}
                    onPress={submitRetrieveBoxes}
                    disabled={retrieveSubmitting}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#ffffff' }}>
                      {retrieveSubmitting ? 'Retrieving...' : 'Retrieve Selected'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        )}
      </View>
    );
  }

  // 7. MAIN PARTNERS TABLE SCREEN
  if ((showBulkPage || bulkOnly) && (isSuperAdminUser || isAdminUser)) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
        <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingHorizontal: isMobile ? 12 : 24, paddingVertical: isMobile ? 14 : 24, width: '100%' }]}>
          <PartnersBulkPage isMobile={isMobile} isSuperAdmin={isSuperAdminUser} allowed={(id) => canBulk(user, id)} onBack={bulkOnly ? null : () => { openBulkPage(false); fetchPartners(); }} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bgPrimary }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: isMobile ? 12 : 24,
            paddingVertical: isMobile ? 14 : 24,
            width: '100%',
          },
        ]}
      >
        {/* Filter Controls Row */}
        <View style={[styles.filterRow, isMobile && { flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
          <View style={[styles.searchBox, isMobile && { maxWidth: '100%', width: '100%', height: 42, flexGrow: 0, flexShrink: 0, flexBasis: 'auto' }]}>
            <Feather name="search" size={16} color={COLORS.textDim} />
            <TextInput
              style={[styles.searchInput, isMobile && { fontSize: 13 }]}
              placeholder={isMobile ? "Search partners, username, mobile, ID..." : "Search by partner name, company, username, email, mobile, or ID..."}
              value={search}
              onChangeText={setSearch}
              placeholderTextColor={COLORS.textDim}
            />
          </View>

          <View style={[
            { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: 1, justifyContent: 'flex-end' },
            isMobile && { width: '100%', flexGrow: 0, flexShrink: 0, flexBasis: 'auto', justifyContent: 'space-between', marginTop: 4 }
          ]}>
            {(isSuperAdminUser || isAdminUser) && canAnyBulk(user) ? (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: '#0f766e', backgroundColor: '#ffffff', ...(isMobile ? { flex: 1 } : null) }}
                onPress={() => openBulkPage(true)}
                accessibilityLabel="Bulk operations: syncs, imports and settings for all partners"
              >
                <Feather name="layers" size={14} color="#0f766e" />
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#0f766e' }} numberOfLines={1}>Bulk Operations</Text>
              </TouchableOpacity>
            ) : null}
            {canCreateOperator ? (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8, backgroundColor: readOnly ? (COLORS.primary || '#10b981') : '#0f766e', ...(isMobile ? { flex: 1 } : null) }}
                onPress={() => handleOpenCreate('operator')}
                accessibilityLabel="Add an operator"
              >
                <Feather name="user-plus" size={14} color="#ffffff" />
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#ffffff' }} numberOfLines={1}>Add Operator</Text>
              </TouchableOpacity>
            ) : null}
            {!readOnly && pAdd && isSuperAdminUser ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, width: isMobile ? '100%' : 'auto' }}>
              {/* ADD PARTNER BUTTON (super admin only — admins are view-only) */}
              <TouchableOpacity
                style={[
                  {
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    borderRadius: 8,
                    backgroundColor: COLORS.primary || '#3b82f6',
                  },
                  isMobile && { flex: 1, justifyContent: 'center' }
                ]}
                onPress={() => handleOpenCreate('admin')}
              >
                <Feather name="user-plus" size={14} color="#ffffff" />
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#ffffff' }}>Add Partner</Text>
              </TouchableOpacity>

            </View>
            ) : null}

          </View>
        </View>

        {(isSuperAdminUser || isAdminUser) ? (
          <PendingReviewPanel refreshSignal={`${refreshSignal}-${reviewSignal}`} onChanged={() => fetchPartners()} />
        ) : null}

        {/* Level + Parent dropdowns (all screen sizes). Level: every partner of that level below
            this login (any depth); Parent: only those directly under the chosen partner. */}
        {!readOnly ? (() => {
          const f = PARTNER_FILTERS.find((x) => x.key === selectedRole);
          const levelOpts = PARTNER_FILTERS
            .filter((x) => (x.chip || x.key === selectedRole) && (!x.level || !myLevel || x.level > myLevel))
            .map((x) => ({ value: x.key, label: x.key === '' ? 'All' : x.label, search: x.label }));
          const meLabel = isSuperAdminUser ? 'Super Admin' : `${user?.partner_name || 'Me'} (me)`;
          // a parent must be a higher level than the partners listed (operators: any admin)
          const parentOpts = [
            { value: '', label: 'Show All' },
            { value: String(user?.partner_id || ''), label: meLabel, search: meLabel },
            ...parentOptions
              .filter((pOpt) => !f?.level || (pOpt.level && pOpt.level < f.level))
              .map((pOpt) => ({ value: pOpt.id, label: pOpt.name, sub: pOpt.label, search: `${pOpt.name} ${pOpt.id}` })),
          ];
          return (
            <View style={styles.filterBar}>
              <View style={[styles.filterField, isMobile && styles.filterFieldMobile]}>
                <Text style={styles.filterLabel}>Level</Text>
                <SearchSelect value={selectedRole} options={levelOpts} onChange={(v) => setSelectedRole(String(v || ''))} placeholder="All" searchPlaceholder="Search levels…" />
              </View>
              {selectedRole ? (
                <View style={[styles.filterField, isMobile && styles.filterFieldMobile]}>
                  <Text style={styles.filterLabel}>Parent</Text>
                  <SearchSelect value={parentFilter} options={parentOpts} onChange={(v) => setParentFilter(String(v || ''))} placeholder="Show All" searchPlaceholder="Search parent…" />
                </View>
              ) : null}
            </View>
          );
        })() : null}

        {/* PARTNERS TABLE — All: this login's own level; a level filter: every partner of that level. Admins open with + */}
        <View style={styles.card}>
          {searchAll ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <Feather name="layers" size={14} color="#0f766e" />
              <Text style={{ fontSize: 12.5, color: '#475569', flex: 1 }}>
                {loadingAll || !allPartnersList
                  ? 'Searching every level…'
                  : `${filteredPartners.length} match${filteredPartners.length === 1 ? '' : 'es'} ${(() => {
                    const f = PARTNER_FILTERS.find((x) => x.key === selectedRole);
                    if (!f || !f.key) return 'in every level (Super Distributors, Distributors, Sub Distributors and operators)';
                    const pName = parentFilter ? (parentOptions.find((o) => o.id === parentFilter)?.name || '') : '';
                    return `in the ${f.label}${pName ? ` under ${pName}` : ''} and everyone below them`;
                  })()}`}
              </Text>
            </View>
          ) : null}
          <PartnersTable
            list={filteredPartners}
            loading={loading || ((searchAll || treeAll) && !allPartnersList)}
            isMobile={isMobile}
            showParent={(!!selectedRole || searchAll) && !treeAll}
            // All: the whole hierarchy, opened (− closes a branch)
            childrenMap={treeAll ? kidsMap : null}
            defaultOpen={treeAll}
            // + on every admin row (All and the level filters) opens the partners under it
            fetchChildren={(id) => OneBssApi.getPartnersCreatedBy(id)}
            onOpen={(item, above = []) => handleOpenFromTree(item, above)}
            onWallet={(item) => handleOpenWallet(item)}
            onToggleStatus={readOnly ? null : (item) => setConfirmStatusPartner(item)}
            onImpersonate={canImpersonate ? (item) => handleImpersonatePartner(item) : null}
            impersonatingId={impersonatingId}
            onResetPassword={readOnly ? null : (item) => handleOpenPartnerResetPass(item)}
          />
        </View>

        {renderResetPasswordModal()}
        {renderConfirmStatusModal()}
        {renderKycProvidersModal()}
        <PgGatewaysModal visible={!!pgGatewaysPartner} partner={pgGatewaysPartner} readOnly={!pGatewaysEdit} onClose={closePgGateways} stepLabel={setupStepLabel('pg')} />
        <OperatorSplitModal target={ebSplitOpen} canEdit={pGatewaysEdit} onClose={() => setEbSplitOpen(null)} />
        {renderAssignBranchesModal()}
        {renderComboModal()}
        {comboChannels ? <IptvChannelsModal pack={comboChannels} onClose={() => setComboChannels(null)} /> : null}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  rowBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(37,99,235,0.3)', backgroundColor: 'rgba(37,99,235,0.06)' },
  rowBtnText: { fontSize: 11, fontWeight: '700' },
  pdWallet: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(16,185,129,0.3)', backgroundColor: 'rgba(16,185,129,0.06)', minWidth: 220 },
  pdMini: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 6 },
  pdMiniText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  pdAccountRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  pdAction: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1 },
  pdActionText: { fontSize: 12, fontWeight: '700' },
  pdSection: { backgroundColor: '#ffffff', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', padding: 16, marginBottom: 20 },
  pdSectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  pdSyncBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 7, paddingHorizontal: 9, height: 26, marginLeft: 4 },
  pdSyncBtnIcon: { width: 28, height: 28, paddingHorizontal: 0, justifyContent: 'center' },
  pdSyncText: { fontSize: 11.5, fontWeight: '700' },
  pdSectionTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  pdStatRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pdStat: { flexGrow: 1, flexBasis: 100, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
  pdStatNum: { fontSize: 20, fontWeight: '700' },
  pdStatLbl: { fontSize: 11, color: '#64748b', fontWeight: '600', marginTop: 2 },
  pkgNote: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#ccfbf1', borderRadius: 10, padding: 10, marginBottom: 12 },
  pkgNoteText: { flex: 1, fontSize: 12.5, color: '#134e4a', lineHeight: 18 },
  pdTileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pdTile: { flexGrow: 1, flexBasis: 240, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  pdTileIcon: { width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  pdTileLabel: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  pdTileHint: { fontSize: 11, color: '#64748b', marginTop: 1 },
  container: {
    flex: 1,
    width: '100%',
    backgroundColor: COLORS.bgPrimary,
  },
  content: {
    width: '100%',
  },
  topRow: {
    flexDirection: 'row',
    justify: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 20,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.textMain,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 13,
    color: COLORS.textMuted,
  },
  addOperatorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
  },
  addOperatorBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  filterRow: {
    flexDirection: 'row',
    justify: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    gap: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.cardBg,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 40,
    flex: 1,
    maxWidth: 420,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: COLORS.textMain,
    padding: 0,
  },
  filterBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 12,
  },
  filterField: { width: 260, gap: 4 },
  filterFieldMobile: { flexGrow: 1, flexBasis: 140, width: undefined },
  filterLabel: { fontSize: 12, fontWeight: '700', color: '#475569' },
  parentBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 12,
  },
  parentLabel: { fontSize: 13, fontWeight: '700', color: '#334155' },
  roleFilters: {
    flexDirection: 'row',
    gap: 8,
  },
  roleChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.cardBg,
  },
  roleChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  roleChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  roleChipTextActive: {
    color: '#ffffff',
  },
  card: {
    backgroundColor: COLORS.cardBg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: COLORS.bgSecondary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  th: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  tr: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    alignItems: 'center',
  },
  td: {
    justifyContent: 'center',
  },
  idBadge: {
    backgroundColor: COLORS.bgSecondary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  idText: {
    fontSize: 11,
    fontFamily: 'monospace',
    fontWeight: '600',
    color: COLORS.primary,
  },
  partnerNameText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textMain,
  },
  companyNameText: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  contactText: {
    fontSize: 12,
    color: COLORS.textMuted,
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  roleBadgeAdmin: {
    backgroundColor: 'rgba(59, 130, 246, 0.12)',
  },
  roleBadgeOperator: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
  },
  roleBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  roleBadgeTextAdmin: {
    color: '#3b82f6',
  },
  roleBadgeTextOperator: {
    color: '#10b981',
  },
  statusTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  tagEnabled: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
  },
  tagDisabled: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dotEnabled: {
    backgroundColor: '#10b981',
  },
  dotDisabled: {
    backgroundColor: '#ef4444',
  },
  tagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  tagTextEnabled: {
    color: '#10b981',
  },
  tagTextDisabled: {
    color: '#ef4444',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
    gap: 10,
  },
  emptyText: {
    fontSize: 13,
    color: COLORS.textMuted,
  },
  mobileCard: {
    backgroundColor: COLORS.cardBg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: 12,
    gap: 8,
  },
  mobileCardHeader: {
    flexDirection: 'row',
    justify: 'space-between',
    alignItems: 'center',
  },
  mobileCardBody: {
    gap: 4,
  },
  mobileCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  detailsHeaderRow: {
    flexDirection: 'row',
    justify: 'space-between',
    alignItems: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: COLORS.bgSecondary,
  },
  backBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textMain,
  },
  heroCard: {
    backgroundColor: COLORS.cardBg,
    borderWidth: 1,
    borderRadius: 12,
    borderColor: "#afb1b5",
    padding: 20,
    marginVertical: 16,
  },
  heroAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAvatarText: {
    fontSize: 20,
    fontWeight: '700',
    color: '#ffffff',
  },
  heroTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  heroSubtitle: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  heroWalletBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.76)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
  },
  heroWalletIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroWalletLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#10b981',
    letterSpacing: 0.5,
  },
  heroWalletValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#10b981',
  },
  sectionHeaderTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  statsGrid7: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCardMetric: {
    flex: 1,
    minWidth: 130,
    backgroundColor: COLORS.cardBg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: 12,
    gap: 6,
  },
  statCardMetricClickable: {
    cursor: 'pointer',
  },
  statLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  statValueMetric: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  simpleActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  simpleActionBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  simpleBtnTopupBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 4,
  },
  simpleBtnDebitBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(185, 16, 16, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 4,
  },
  detailsCardSection: {
    backgroundColor: COLORS.cardBg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: 20,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  sectionTitleText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  detailsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  detailsGridItem: {
    width: '30%',
    minWidth: 200,
    gap: 4,
  },
  detailsGridLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  detailsGridVal: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textMain,
  },
  formGroup: {
    marginBottom: 16,
  },
  formLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginBottom: 6,
  },
  formInput: {
    backgroundColor: COLORS.cardBg,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: COLORS.textMain,
  },
  statusToggleBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.bgSecondary,
  },
  statusToggleEnabled: {
    backgroundColor: '#10b981',
    borderColor: '#10b981',
  },
  statusToggleDisabled: {
    backgroundColor: '#ef4444',
    borderColor: '#ef4444',
  },
  statusToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  btnSecondary: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.bgSecondary,
  },
  btnSecondaryText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textMain,
  },
  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
    backgroundColor: COLORS.primary,
  },
  btnPrimaryText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#ffffff',
  },
  walletBalanceBanner: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.3)',
    borderRadius: 10,
    padding: 16,
    marginBottom: 20,
  },
  balanceBannerLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#10b981',
    letterSpacing: 0.5,
  },
  balanceBannerVal: {
    fontSize: 24,
    fontWeight: '700',
    color: '#10b981',
    marginTop: 4,
  },
  topupFormContainer: {
    backgroundColor: COLORS.cardBg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: 18,
    marginBottom: 20,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#10b981',
  },
  payModeChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  payModeChipActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderColor: '#10b981',
  },
  payModeText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  payModeTextActive: {
    color: '#10b981',
    fontWeight: '700',
  },
  planCardItem: {
    backgroundColor: COLORS.cardBg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: 16,
    marginBottom: 12,
  },
  planBadgeIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(6, 182, 212, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  planTitleText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  planSubtext: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  statusTagEnabled: {
    backgroundColor: 'rgba(6, 182, 212, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  statusTagTextEnabled: {
    fontSize: 9,
    fontWeight: '700',
    color: '#06b6d4',
  },
  subplansRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  subplanChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  subplanName: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMain,
  },
  subplanPrice: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  comboPlanHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: '#fdf2f8', borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#fbcfe8', flexWrap: 'wrap' },
  comboPlanName: { fontSize: 14.5, fontWeight: '800', color: '#0f172a' },
  comboPlanMeta: { fontSize: 11.5, color: '#9d174d', marginTop: 1 },
  comboPlanBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 7, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff' },
  comboPlanBtnText: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  comboTableCard: { backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden' },
  comboTr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  comboThRow: { backgroundColor: '#f8fafc', paddingVertical: 10 },
  comboTh: { fontSize: 11, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  comboTd: { fontSize: 13, color: COLORS.textMain },
  comboSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  iptvGridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  iptvItemCard: {
    width: '48%',
    minWidth: 260,
    backgroundColor: COLORS.cardBg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: 14,
  },
  iptvPlanTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textMain,
    flex: 1,
  },
  typeBadge: {
    backgroundColor: 'rgba(139, 92, 246, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  typeBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#8b5cf6',
  },
  iptvLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  iptvPriceText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#8b5cf6',
  },
  iptvValidity: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  typeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.bgSecondary,
  },
  typeChipActive: {
    backgroundColor: '#8b5cf6',
    borderColor: '#8b5cf6',
  },
  typeChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  typeChipTextActive: {
    color: '#ffffff',
  },
});
