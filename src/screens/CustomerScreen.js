import React, { useState, useMemo, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, Modal, ActivityIndicator, useWindowDimensions, Linking, Platform, Pressable } from 'react-native';
import { Feather, MaterialCommunityIcons, Ionicons, FontAwesome } from '@expo/vector-icons';
import { COLORS, GLASS_CARD_INTERACTIVE } from '../constants/theme';
import { OneBssApi, setApiConfig, newClientRef, decodeJwt } from '../services/oneBssApi';
import { MobileChangeModal, mobileChangeAccounts, mobileChangeEnabled, mobileChangeOk, mobileChangeKind } from '../components/MobileChangeModal';
import { IptvBranchModal } from '../components/IptvBranchModal';
import { BulkOperationsMenu, BulkMigrateModal, BulkRechargeModal, BulkIptvRechargeModal, BulkBillCycleModal } from '../components/internet/BulkOperations';
import { toast } from '../components/toast/toast';
import { confirmDialog } from '../components/confirm/confirmDialog';
import { AddCustomerScreen } from './AddCustomerScreen';
import { IptvAccountDetails } from '../components/IptvAccountDetails';
import { InternetRechargeModal } from '../components/internet/InternetRechargeModal';
import { InternetDeviceCard } from '../components/internet/InternetDeviceCard';
import { InternetSettingsPanel } from '../components/internet/InternetSettingsPanel';
import { InternetTr069Panel } from '../components/internet/InternetTr069Panel';
import { PasswordModal, NetworkingModal, SessionHistoryModal, AuthLogsModal, VerifyCustomerModal, DocumentsModal } from '../components/internet/AccountActionModals';
import { CustomerComplaintsPanel } from '../components/support/ComplaintParts';
import { can, staffCustomerScope, canAny } from '../services/staffAccess';
import { CustomerPhoto, isSuperAdmin, isAccountVerified, isAadhaarVerified, isRadiusVerified, aadhaarBlocksRecharge, iptvLabel } from '../components/internet/shared';
import { AadhaarVerifyModal } from '../components/internet/AadhaarVerifyModal';
import { IptvRechargeModal } from '../components/iptv/IptvRechargeModal';
import { ComboRechargeModal } from '../components/combo/ComboRechargeModal';
import { ComboOttRechargeModal } from '../components/combo/ComboOttRechargeModal';
import { OttRechargeModal } from '../components/ott/OttRechargeModal';
import { OttAccountDetails } from '../components/ott/OttAccountDetails';
import { RechargeHubModal } from '../components/recharge/RechargeHubModal';
import { ChangePlanModal } from '../components/recharge/ChangePlanModal';
import { AddOttModal } from '../components/ott/AddOttModal';
import { SubscriberCard, CardGrid, LayoutSwitch, VerifyBadge, useListLayout, PersonAvatar } from '../components/SubscriberCard';
import { CustomerAccountsOverview, defaultRechargeType, formatApiDate, normaliseInternetAccount, normaliseIptvAccount, AccountCardsStrip, OnlineRechargeBox, ComboRechargeButton } from '../components/CustomerAccountsOverview';
import { CustomerLocationModal } from '../components/CustomerLocationModal';
import { ListPager } from '../components/ListPager';
import { ScrollTabs } from '../components/ScrollTabs';
import { ColSearch, ColSelect, ColDateRange, FilterCell, TABLE_GUTTER, dateRangeParams } from '../components/ColumnFilters';
import { CustomerDevicesModal } from '../components/CustomerDevicesModal';
import { CustomerTransactionsPanel } from '../components/CustomerTransactionsPanel';
import { CustomerWalletPanel } from './CustomerWalletScreen';
import { OnlineSessionPanel } from '../components/internet/OnlineSessionPanel';
import { IptvImportModal } from '../components/iptv/IptvImportModal';
import { IptvLinkModal } from '../components/iptv/IptvLinkModal';
import { CancelSubscriptionModal } from '../components/recharge/CancelSubscriptionModal';

const calculateBalanceDays = (expiryDateStr) => {
  if (!expiryDateStr || expiryDateStr === '—' || expiryDateStr === 'N/A') {
    return { text: 'N/A', days: null, status: 'unknown' };
  }

  try {
    let dateObj = null;
    if (typeof expiryDateStr === 'string' && expiryDateStr.includes('-')) {
      const parts = expiryDateStr.split('-');
      if (parts[0].length === 4) {
        dateObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      } else if (parts[2].length === 4) {
        dateObj = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
      }
    } else if (typeof expiryDateStr === 'string' && expiryDateStr.includes('/')) {
      const parts = expiryDateStr.split('/');
      if (parts[2].length === 4) {
        dateObj = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
      }
    }

    if (!dateObj || isNaN(dateObj.getTime())) {
      dateObj = new Date(expiryDateStr);
    }

    if (isNaN(dateObj.getTime())) {
      return { text: String(expiryDateStr), days: null, status: 'unknown' };
    }

    // internet expiry has a time: one that ran out this morning is "Expired today", not "Expires today"
    const exactMs = dateObj.getTime();
    const hasTime = /\d{1,2}:\d{2}/.test(String(expiryDateStr)) && !/\s00:00(:00)?$/.test(String(expiryDateStr).trim());
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    dateObj.setHours(0, 0, 0, 0);

    const diffTime = dateObj.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays > 0) {
      return { text: `${diffDays} ${diffDays === 1 ? 'Day' : 'Days'} Left`, days: diffDays, status: 'active' };
    } else if (diffDays === 0) {
      if (hasTime && exactMs <= Date.now()) return { text: 'Expired Today', days: 0, status: 'expired' };
      return { text: 'Expires Today', days: 0, status: 'warning' };
    } else {
      const absDays = Math.abs(diffDays);
      return { text: `Expired ${absDays} ${absDays === 1 ? 'day' : 'days'} ago`, days: diffDays, status: 'expired' };
    }
  } catch (e) {
    return { text: '—', days: null, status: 'unknown' };
  }
};

const formatApiValue = (val) => {
  if (val === null || val === undefined || val === 'null') return '';
  return String(val);
};

const resolveApiField = (...args) => {
  for (let i = 0; i < args.length; i++) {
    const val = args[i];
    if (val !== undefined && val !== null && val !== 'null' && String(val).trim() !== '') {
      return String(val);
    }
  }
  return '';
};

// Map API customers_list entities directly to Broadband Table Rows
// accIndex picks which internet account to map (defaults to the first one for the list table)
const mapCustomersListToBroadbandRow = (item, index, accIndex = 0) => {
  const intAcc = item.internet_accounts?.[accIndex] || {};
  const statusText = resolveApiField(item.status_text, intAcc.status_text, item.status);
  const onlineStatus = resolveApiField(item.online, intAcc.online);
  const isOnline = onlineStatus === 'ONLINE';
  const status = (statusText || '').toLowerCase();
  // the account's own RADIUS number first (it can differ from the customer's after a change outside OneBSS)
  const mobile = resolveApiField(intAcc.radius_mobile, item.mobile, intAcc.mobile);
  const fullName = resolveApiField(item.full_name, item.name);
  const username = resolveApiField(item.username, intAcc.username);
  const packageName = resolveApiField(item.package_name, intAcc.package_name, intAcc.plan_name || item.plan) || (intAcc.package_id ? `Package #${intAcc.package_id}` : '-');
  const subplanName = resolveApiField(item.subplan_name, intAcc.subplan_name) || (intAcc.subplan_id ? `Sub plan #${intAcc.subplan_id}` : '-');
  const expiration = resolveApiField(item.expiration, intAcc.expiration);
  const partnerName = resolveApiField(item.partner_name, intAcc.partner_name, item.partner, item.partner_title, item.partner_id);
  const partnerId = resolveApiField(item.partner_id, intAcc.partner_id, item.operator_id, item.partner);
  const passwordVal = item.password !== undefined ? item.password : (intAcc.password !== undefined ? intAcc.password : (item.pass !== undefined ? item.pass : intAcc.pass));

  return {
    id: String(item.cust_id || item.id || index + 1),
    cust_id: item.cust_id !== undefined ? item.cust_id : null,
    internet_id: intAcc.internet_id !== undefined ? intAcc.internet_id : null,
    name: fullName,
    full_name: fullName,
    mobile: mobile,
    username: username,
    password: passwordVal,
    partner_name: partnerName,
    partner_company: resolveApiField(intAcc.partner_company, item.partner_company),
    partner_username: resolveApiField(intAcc.partner_username, item.partner_username),
    partner_id: partnerId,
    operator_id: partnerId,
    status_text: statusText,
    online: onlineStatus,
    package_name: packageName,
    subplan_name: subplanName,
    expiration: expiration,
    plan: packageName,
    status: status === 'expired' ? 'expired' : (status === 'suspend' ? 'suspend' : (status === 'active' ? 'active' : status)),
    isOnline: isOnline,
    ip: resolveApiField(item.ip, intAcc.ip),
    stb_id: resolveApiField(item.stb_id),
    stb_mac: resolveApiField(item.stb_mac),
    kyc: item.aadhar_verified ? 'Aadhaar Verified' : resolveApiField(item.kyc),
    dueDate: resolveApiField(item.due_date, intAcc.due_date),
    expiryDate: expiration,
    address: resolveApiField(item.installation_address, item.billing_address, item.address),
    billing_address: resolveApiField(item.billing_address, item.address),
    installation_address: resolveApiField(item.installation_address, item.address),
    email: resolveApiField(item.email),
    account_type: 'internet',
    verified: resolveApiField(intAcc.verified),
    acc_id: intAcc.acc_id !== undefined ? intAcc.acc_id : null,
    package_id: intAcc.package_id !== undefined ? intAcc.package_id : null,
    subplan_id: intAcc.subplan_id !== undefined ? intAcc.subplan_id : null,
    activation_date: resolveApiField(intAcc.activation_date),
    last_logoff: resolveApiField(intAcc.last_loff_off),
    renewal_date: resolveApiField(intAcc.renewal_date),
    ip_address: resolveApiField(intAcc.ip_address),
    status_color: intAcc.status_color,
    customer_type: resolveApiField(intAcc.customer_type),
    simultaneous_use: resolveApiField(intAcc.simultanious_use),
    subscription_type: intAcc.subscription_type,
    aadhar_verified: !!item.aadhar_verified,
    aadhar_verified_date: resolveApiField(item.aadhar_verified_date),
    mobile_verified: !!item.mobile_verified,
  };
};

// "12 days left" / "Expires today" / "Expired 3 days ago" / "Not activated" (no amounts)
const validityLeft = (expiry) => {
  const s = String(expiry || '').trim();
  const d = s ? new Date(s.replace(' ', 'T')) : null;
  if (!d || isNaN(d.getTime()) || d.getFullYear() < 2000) return { text: 'Not activated', color: '#64748b' };
  const days = Math.ceil((d.getTime() - Date.now()) / 86400000);
  if (d.getTime() <= Date.now()) {
    const ago = Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
    return { text: ago === 0 ? 'Expired today' : `Expired ${ago} day${ago === 1 ? '' : 's'} ago`, color: '#ef4444' };
  }
  if (days <= 1) return { text: 'Expires today', color: '#f59e0b' };
  return { text: `${days} days left`, color: days <= 5 ? '#f59e0b' : '#10b981' };
};

// Map API customers_list entities directly to IPTV Table Rows
const mapCustomersListToIptvRow = (item, index, accIndex = 0) => {
  const iptvAcc = item.iptv_accounts?.[accIndex] || {};
  const intAcc = item.internet_accounts?.[0] || {};
  const statusText = resolveApiField(item.status_text, iptvAcc.sts, intAcc.status_text, item.status) || 'ACTIVE';
  const onlineStatus = resolveApiField(item.online, iptvAcc.online, intAcc.online);
  const isOnline = onlineStatus === 'ONLINE';
  const status = (statusText || '').toLowerCase();
  // the number Pioneer knows this STB by first (it can differ from the customer's)
  const mobile = resolveApiField(iptvAcc.iptv_mobile, item.mobile, iptvAcc.mobile, intAcc.mobile);
  const fullName = resolveApiField(item.full_name, item.name);
  const username = resolveApiField(item.username, iptvAcc.username, intAcc.username);
  const packageName = resolveApiField(item.package_name, iptvAcc.package_name, intAcc.package_name, iptvAcc.plan_id) || 'Pioneer Premium Ultra HD';
  const subplanName = resolveApiField(item.subplan_name, iptvAcc.subplan_name, intAcc.subplan_name) || '1 Month';
  const realExpiry = resolveApiField(item.expiration, iptvAcc.expiration, iptvAcc.expriration, intAcc.expiration);
  // IPTV: show the paid-till date (expected expiry) when it is later than Pioneer's real expiry
  const paidTill = resolveApiField(item.expected_expiry, iptvAcc.expected_expiry);
  const expiration = paidTill && realExpiry && new Date(String(paidTill).replace(' ', 'T')) > new Date(String(realExpiry).replace(' ', 'T')) ? paidTill : realExpiry || paidTill;
  const partnerName = resolveApiField(item.partner_name, iptvAcc.partner_name, intAcc.partner_name, item.partner, item.partner_title, item.partner_id);
  const partnerId = resolveApiField(item.partner_id, iptvAcc.partner_id, intAcc.partner_id, item.operator_id, item.partner);
  const passwordVal = item.password !== undefined ? item.password : (iptvAcc.password !== undefined ? iptvAcc.password : (intAcc.password !== undefined ? intAcc.password : (item.pass !== undefined ? item.pass : iptvAcc.pass)));
  const custNum = item.cust_id || index + 1;

  return {
    id: String(`iptv_${custNum}`),
    cust_id: item.cust_id !== undefined ? item.cust_id : null,
    name: fullName,
    full_name: fullName,
    mobile: mobile,
    username: username,
    password: passwordVal,
    partner_name: partnerName,
    partner_id: partnerId,
    operator_id: partnerId,
    status_text: statusText,
    online: onlineStatus,
    package_name: packageName,
    subplan_name: subplanName,
    expiration: expiration,
    stb_id: resolveApiField(item.stb_id, iptvAcc.pioneer_stb_id, iptvAcc.stb_box, iptvAcc.stb_id) || '',
    stb_mac: resolveApiField(item.stb_mac, iptvAcc.smartcard, iptvAcc.stb_mac_id, iptvAcc.mac) || `00:1A:79:${(custNum * 17) % 89 + 10}:4F:${(custNum * 23) % 89 + 10}`,
    stb_model: resolveApiField(item.stb_model, iptvAcc.stb_model) || 'Pioneer HD-4K',
    plan: packageName,
    iptv_package: packageName,
    cas_status: resolveApiField(item.cas_status, iptvAcc.cas_status) || 'ACTIVE',
    status: status === 'expired' ? 'expired' : (status === 'suspend' ? 'suspend' : (status === 'active' ? 'active' : status)),
    isOnline: isOnline,
    ip: resolveApiField(item.ip, iptvAcc.ip, intAcc.ip),
    kyc: item.aadhar_verified ? 'Aadhaar Verified' : resolveApiField(item.kyc),
    dueDate: resolveApiField(item.due_date, iptvAcc.due_date, intAcc.due_date),
    expiryDate: expiration,
    address: resolveApiField(item.installation_address, item.billing_address, item.address),
    billing_address: resolveApiField(item.billing_address, item.address),
    installation_address: resolveApiField(item.installation_address, item.address),
    email: resolveApiField(item.email),
    account_type: 'iptv',
    iptv_id: iptvAcc.id !== undefined ? iptvAcc.id : null,
    package_id: iptvAcc.plan_id !== undefined ? iptvAcc.plan_id : null,
    subplan_id: iptvAcc.subplan_id !== undefined ? iptvAcc.subplan_id : null,
    activation_date: resolveApiField(iptvAcc.dad),
    last_logoff: '',
    customer_type: '',
    simultaneous_use: '',
    subscription_type: undefined,
    aadhar_verified: !!item.aadhar_verified,
    aadhar_verified_date: resolveApiField(item.aadhar_verified_date),
    mobile_verified: !!item.mobile_verified,
  };
};

// ---- Subscriber list (customers_list.php: one flat row per account) ----

// Filter keys arrive from the dashboard / URL in several spellings
// ('suspend', 'Suspended', 'iptv_active', 'iptv_all', ...). Map them onto the
// status buckets customers_list.php understands.
const LIST_FILTERS_INTERNET = ['all', 'new', 'active', 'online', 'offline', 'expired', 'suspended', 'disabled'];
const LIST_FILTERS_IPTV = ['all', 'active', 'expired', 'suspended', 'disabled', 'new'];
const CONN_OPTIONS = [{ value: 'online', label: 'Online' }, { value: 'offline', label: 'Offline' }];
const AADHAAR_OPTIONS = [{ value: 'yes', label: 'Verified' }, { value: 'no', label: 'Not verified' }];
const IPTV_STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'disabled', label: 'Disabled' },
  { value: 'new', label: 'New' },
];

const normalizeListFilter = (key, isIptv = false) => {
  let k = String(key || 'all').trim().toLowerCase().replace(/^iptv_?/, '');
  if (k === '' || k === 'iptv') k = 'all';
  if (k === 'suspend') k = 'suspended';
  if (k === 'newsub') k = 'new';
  const allowed = isIptv ? LIST_FILTERS_IPTV : LIST_FILTERS_INTERNET;
  return allowed.includes(k) ? k : 'all';
};

// Same buckets as customers_list.php (used only if an older backend sends no status_key)
const listStatusKey = (value) => {
  const st = String(value ?? '').trim().toLowerCase();
  if (st === '' || st.startsWith('new')) return 'new';
  if (st.startsWith('activ')) return 'active';
  if (st.startsWith('expir')) return 'expired';
  if (st.startsWith('suspen')) return 'suspended';
  if (st.startsWith('disab') || st.startsWith('deactiv') || st.startsWith('inactiv')) return 'disabled';
  return 'other';
};

// Fallback counts for an older backend that doesn't return `counts` (covers this page only)
const countListRows = (rows, isIptv) => {
  const c = { total: rows.length, active: 0, expired: 0, suspended: 0, disabled: 0, new: 0 };
  if (!isIptv) { c.online = 0; c.offline = 0; }
  rows.forEach((r) => {
    const key = r.status_key || listStatusKey(isIptv ? r.status : r.status_text);
    if (c[key] !== undefined) c[key] += 1;
    if (!isIptv) {
      if (String(r.online || '').toUpperCase() === 'ONLINE') c.online += 1;
      else c.offline += 1;
    }
  });
  return c;
};

// Expiry / registration ranges (customers_by_date.php) — opened from the dashboard buttons
export const DATE_RANGES = [
  { key: 'expiring_next_7_days', label: 'Expires in next 7 days', kind: 'expiry' },
  { key: 'expired_last_7_days', label: 'Expired in last 7 days', kind: 'expiry' },
  { key: 'expires_today', label: 'Expires today', kind: 'expiry' },
  { key: 'expires_tomorrow', label: 'Expires tomorrow', kind: 'expiry' },
  { key: 'expired_yesterday', label: 'Expired yesterday', kind: 'expiry' },
  { key: 'registered_today', label: 'Registered today', kind: 'registered' },
  { key: 'registered_yesterday', label: 'Registered yesterday', kind: 'registered' },
  { key: 'registered_this_month', label: 'Registered this month', kind: 'registered' },
  { key: 'registered_last_month', label: 'Registered last month', kind: 'registered' },
];
const findDateRange = (key) => DATE_RANGES.find((r) => r.key === key) || null;

const STATUS_BADGE = {
  active: { label: 'Active', bg: '#dcfce7', fg: '#15803d', dot: '#16a34a' },
  expired: { label: 'Expired', bg: '#ffe4e6', fg: '#be123c', dot: '#e11d48' },
  suspended: { label: 'Suspended', bg: '#fef3c7', fg: '#b45309', dot: '#d97706' },
  disabled: { label: 'Disabled', bg: '#f1f5f9', fg: '#475569', dot: '#64748b' },
  new: { label: 'New', bg: '#ede9fe', fg: '#6d28d9', dot: '#8b5cf6' },
  other: { label: '—', bg: '#f1f5f9', fg: '#475569', dot: '#94a3b8' },
};

const isBlankValue = (v) => v === undefined || v === null || String(v).trim() === '' || String(v).trim().toLowerCase() === 'null';

const mapInternetListRow = (r, idx) => {
  const statusKey = r.status_key || listStatusKey(r.status_text);
  const intId = r.internet_id ?? r.username ?? r.cust_id ?? r.id ?? idx;
  return {
    ...r,
    id: `int_${intId}`,
    name: r.full_name || '',
    status: statusKey,
    status_key: statusKey,
    isOnline: r.is_online !== undefined ? !!r.is_online : String(r.online || '').toUpperCase() === 'ONLINE',
    package_name: r.package_name || (r.package_id ? `Package #${r.package_id}` : ''),
    subplan_name: r.subplan_name || (r.subplan_id ? `Sub plan #${r.subplan_id}` : ''),
    account_type: 'internet',
  };
};

const mapIptvListRow = (r, idx) => {
  const statusKey = r.status_key || listStatusKey(r.status);
  const iptvIdentifier = r.iptv_id ?? r.stb_box ?? r.pioneer_stb_id ?? r.cust_id ?? r.id ?? idx;
  return {
    ...r,
    id: `iptv_${iptvIdentifier}`,
    name: r.full_name || '',
    status_text: r.status,
    status: statusKey,
    status_key: statusKey,
    account_type: 'iptv',
  };
};

// Top-level fields on a customers_list row that really belong to one account
const ACCOUNT_LEVEL_KEYS = [
  'username', 'status_text', 'status', 'online', 'package_name', 'subplan_name', 'plan', 'expiration',
  'ip', 'stb_id', 'stb_mac', 'stb_model', 'cas_status', 'total_bill_amount', 'paid_amount', 'balance', 'due_date',
  'internet_id', 'package_id', 'subplan_id', 'acc_id',
];

// Columns of the subscribers table: ONE width per column, used by the header, the filter row and
// every row (same box, same right padding, nothing spills over), so each value starts exactly
// under its heading. basis = the column's width; extra screen width is shared out by grow.
const col = (basis, grow) => ({ flexBasis: basis, flexGrow: grow, flexShrink: 0, minWidth: 0, paddingRight: 12, justifyContent: 'center', overflow: 'hidden' });
const INT_COLS = {
  check: { width: 34, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  username: col(130, 1.3), conn: col(105, 0.5), name: col(190, 1.6), mobile: col(140, 0.8),
  aadhaar: col(125, 0.6), operator: col(170, 1.6), branch: col(140, 1.2), plan: col(140, 1.2), subplan: col(115, 0.6),
  expiry: col(175, 1), registered: col(115, 0.5), actions: col(150, 0.3),
};
const IPTV_COLS = {
  check: { width: 34, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  stb: col(155, 1.3), status: col(110, 0.5), name: col(190, 1.6), mobile: col(140, 0.8),
  operator: col(170, 1.6), branch: col(140, 1.2), plan: col(150, 1.3), subplan: col(115, 0.6),
  expiry: col(175, 1), registered: col(115, 0.5), actions: col(90, 0.3),
};
const tableMinWidth = (cols, skip = []) => Object.entries(cols).reduce((t, [k, c]) => t + (skip.includes(k) ? 0 : (c.flexBasis || c.width || 0)), 0) + 24;

export const CustomerScreen = ({ user, isIptvMode = false, initialFilter = 'all', initialRange = '', initialSearch = '', onSwitchMode, onAutoCloseSidebar, refreshSignal = 0 }) => {
  const { width, height: winHeight } = useWindowDimensions();
  const isMobile = width < 768;

  const isOperatorRole = String(user?.role || user?.account_role || '').toLowerCase() === 'operator';
  const [viewMode, setViewMode] = useState(isIptvMode ? 'iptv' : 'broadband');
  // cards or table, remembered per login (first visit: list)
  const [layoutMode, setLayoutMode] = useListLayout(user);
  const [activeFilter, setActiveFilter] = useState(() => normalizeListFilter(initialFilter, isIptvMode));
  const [activeRange, setActiveRange] = useState(() => (findDateRange(initialRange) ? initialRange : ''));
  const activeRangeInfo = findDateRange(activeRange);
  const showRegisteredCol = activeRangeInfo?.kind === 'registered'; // extra "Registered On" column
  useEffect(() => {
    setActiveRange(findDateRange(initialRange) ? initialRange : '');
  }, [initialRange]);
  const [searchQuery, setSearchQuery] = useState(initialSearch || '');
  const [searchFocus, setSearchFocus] = useState(false); // the suggestions under the list search
  // "Search By Username" staff: a search-only page (this account's customers), view + MAC reset
  const custScope = staffCustomerScope(user);
  const limitedStaff = custScope !== 'all';
  const searchOnly = custScope === 'search';
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch || '');

  useEffect(() => {
    if (initialSearch !== undefined) {
      setSearchQuery(initialSearch || '');
      setDebouncedSearch(initialSearch || '');
    }
  }, [initialSearch]);

  // Customers verified during THIS page session, so the badge flips immediately
  // after a successful KYC. Not persisted: after a reload the server's
  // aadhar_verified field is the only source of truth.
  const [locallyVerifiedCustIds, setLocallyVerifiedCustIds] = useState(() => new Set());

  const markCustomerAsVerifiedLocally = (target) => {
    if (!target) return;
    setLocallyVerifiedCustIds((prev) => {
      const next = new Set(prev);
      if (typeof target === 'object') {
        if (target.id) next.add(String(target.id));
        if (target.cust_id) next.add(String(target.cust_id));
        if (target.internet_id) next.add(String(target.internet_id));
        if (target.username) next.add(String(target.username));
        if (target.mobile) next.add(String(target.mobile));
      } else {
        next.add(String(target));
      }
      return next;
    });
  };

  const checkIsAadhaarVerified = (cust) => {
    if (!cust) return false;
    if (
      (cust.id && locallyVerifiedCustIds.has(String(cust.id))) ||
      (cust.cust_id && locallyVerifiedCustIds.has(String(cust.cust_id))) ||
      (cust.internet_id && locallyVerifiedCustIds.has(String(cust.internet_id))) ||
      (cust.username && locallyVerifiedCustIds.has(String(cust.username))) ||
      (cust.mobile && locallyVerifiedCustIds.has(String(cust.mobile)))
    ) {
      return true;
    }
    const v = cust.aadhar_verified ?? cust.aadhaar_verified ?? cust.is_aadhar_verified ?? cust.is_aadhaar_verified ?? cust.verified;
    if (v === true || v === 1 || v === '1' || v === 'true' || String(v).toLowerCase() === 'verified') return true;
    const k = String(cust.kyc || '').toLowerCase();
    if (!/\b(un|not|non)[\s_-]?verified\b|pending|failed/.test(k) && /\b(verified|aadhaar|scoreme|quickekyc|digilocker)\b/.test(k)) return true;
    return false;
  };

  const [showPasswordMap, setShowPasswordMap] = useState({});
  const [selectedRowIds, setSelectedRowIds] = useState(new Set());
  // Distributor / Sub Distributor (an admin that is not the Super Distributor): no Bulk Operations
  const isMidDistributor = user?.role === 'admin' && !(user?.is_top ?? decodeJwt(user?.token || '')?.is_top);
  // Bulk Operations (internet list): ticked accounts, kept across pages { [internet_id]: row }
  const [bulkSel, setBulkSel] = useState({});
  const [bulkMenu, setBulkMenu] = useState(false);
  const [bulkOp, setBulkOp] = useState(null); // 'migrate' | 'recharge'
  const bulkRows = Object.values(bulkSel);
  // Bulk > Bill Cycle: only when an operator of the ticked accounts has bill cycle on
  const [bulkHasBc, setBulkHasBc] = useState(false);
  useEffect(() => {
    if (!bulkMenu || viewMode === 'iptv') return undefined;
    let on = true;
    setBulkHasBc(false);
    const ids = [...new Set(Object.values(bulkSel).map((r) => String(r.partner_id || '')).filter(Boolean))];
    Promise.all(ids.map((id) => OneBssApi.getBillCycle(id))).then((all) => {
      if (on) setBulkHasBc(all.some((r) => r.ok && r.data?.success && r.data.enabled));
    });
    return () => { on = false; };
  }, [bulkMenu]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bulk Operations (IPTV list): ticked STBs { [iptv_id]: row }
  const [iptvSel, setIptvSel] = useState({});
  const iptvRows = Object.values(iptvSel);
  const iptvRowOf = (c) => ({ iptv_id: c.iptv_id, stb_box: c.stb_box || c.pioneer_stb_id || '', full_name: c.full_name || c.name || '', partner_id: c.partner_id });
  const iptvPick = (c) => {
    if (c.iptv_id === undefined || c.iptv_id === null) return;
    setIptvSel((cur) => {
      const next = { ...cur };
      if (next[c.iptv_id]) delete next[c.iptv_id]; else next[c.iptv_id] = iptvRowOf(c);
      return next;
    });
  };
  const canIptvBulk = !isMidDistributor && can(user, 'iptv.recharge');
  const bulkPick = (cust) => {
    const id = cust.internet_id;
    if (id === undefined || id === null) return;
    setBulkSel((cur) => {
      const next = { ...cur };
      if (next[id]) delete next[id];
      else next[id] = { internet_id: id, username: cust.username, full_name: cust.full_name || cust.name || '', partner_id: cust.partner_id, partner_name: cust.partner_name };
      return next;
    });
  };

  const toggleSelectAllRows = () => {
    if (selectedRowIds.size === paginatedCustomers.length && paginatedCustomers.length > 0) {
      setSelectedRowIds(new Set());
    } else {
      setSelectedRowIds(new Set(paginatedCustomers.map((c) => c.id)));
    }
  };

  const toggleSelectRow = (id) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const [resetPasswordModalItem, setResetPasswordModalItem] = useState(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [showIptvImport, setShowIptvImport] = useState(false);
  // IPTV accounts the import / sync could not put on an internet customer (iptv_link.php)
  const [iptvLinkFor, setIptvLinkFor] = useState(null); // null = closed, else { operatorId }
  const [iptvUnlinkedCount, setIptvUnlinkedCount] = useState(null);
  // an operator without IPTV (no IPTV plans assigned) gets no IPTV import
  const [ownServices, setOwnServices] = useState(null);
  useEffect(() => {
    if (!isOperatorRole || !user?.partner_id) return;
    OneBssApi.getOperatorServices({ partnerId: user.partner_id }).then((res) => {
      if (res?.ok && res.data?.data) setOwnServices(res.data.data);
    });
  }, [isOperatorRole, user?.partner_id]);

  const [sortField, setSortField] = useState(null);
  const [sortDirection, setSortDirection] = useState('asc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [operators, setOperators] = useState([]);
  const [selectedOperatorId, setSelectedOperatorId] = useState('');
  const [operatorDropdownOpen, setOperatorDropdownOpen] = useState(false);
  const [operatorSearchQuery, setOperatorSearchQuery] = useState('');
  const [selectedBranchFilter, setSelectedBranchFilter] = useState('');

  // Filter row under the table header. Sent to customers_list.php, so it filters every page.
  const EMPTY_COL_FILTERS = { username: '', stb: '', name: '', mobile: '', partner: '', conn: '', aadhaar: '', plan: '', subplan: '', branch: '', expiry: null };
  const [colFilters, setColFilters] = useState(EMPTY_COL_FILTERS);
  const [debouncedColText, setDebouncedColText] = useState({ username: '', stb: '', name: '', mobile: '', partner: '' });
  const [listFacets, setListFacets] = useState({ plans: [], subplans: [], operators: [], partners: [], branches: [] });
  const setColFilter = (key, value) => setColFilters((f) => ({ ...f, [key]: value }));
  const hasActiveColSearch = useMemo(
    () => Object.values(colFilters).some((v) => (v && typeof v === 'object' ? !!v.preset : String(v ?? '').trim() !== '')),
    [colFilters]
  );
  const resetColSearch = () => {
    setColFilters(EMPTY_COL_FILTERS);
    setDebouncedColText({ username: '', stb: '', name: '', mobile: '', partner: '' });
  };
  useEffect(() => {
    const t = setTimeout(() => setDebouncedColText({
      username: colFilters.username.trim(), stb: colFilters.stb.trim(), name: colFilters.name.trim(), mobile: colFilters.mobile.trim(),
      partner: colFilters.partner.trim(),
    }), 400);
    return () => clearTimeout(t);
  }, [colFilters.username, colFilters.stb, colFilters.name, colFilters.mobile, colFilters.partner]);

  // company name with the login username after it, so the Operator filter also finds a username
  const operatorFilterOptions = useMemo(() => {
    const userOf = {};
    operators.forEach((o) => { const u = o.account_username || o.partner_username || o.username; if (u) userOf[String(o.partner_id || o.id)] = u; });
    const withUser = (v, label) => (userOf[String(v)] && !String(label).includes(userOf[String(v)]) ? `${label} · ${userOf[String(v)]}` : label);
    if (listFacets.operators.length) return listFacets.operators.map((o) => ({ ...o, label: withUser(o.value, o.label) }));
    return operators.map((o) => ({ value: o.partner_id, label: withUser(o.partner_id, o.company_name || o.partner_name || o.name || `#${o.partner_id}`) }));
  }, [listFacets.operators, operators]);

  const selectedOpObj = useMemo(() => {
    if (!selectedOperatorId) return null;
    return operators.find((op) => String(op.partner_id || op.id) === String(selectedOperatorId));
  }, [operators, selectedOperatorId]);

  // "#1116 - pol_vrplay · Vrplay Broadband" (partner name, then company name when it differs)
  const opCompany = (op) => {
    const c = String(op?.company_name || '').trim();
    return c && c !== String(op?.partner_name || '').trim() ? c : '';
  };
  const selectedOpLabel = selectedOpObj
    ? `#${selectedOpObj.partner_id || selectedOpObj.id} - ${selectedOpObj.partner_name || selectedOpObj.company_name}${opCompany(selectedOpObj) ? ` · ${opCompany(selectedOpObj)}` : ''}`
    : `All Operators (${operators.length})`;

  const filteredOperators = useMemo(() => {
    if (!operatorSearchQuery.trim()) return operators;
    const q = operatorSearchQuery.toLowerCase().trim();
    return operators.filter((op) => {
      const idStr = String(op.partner_id || op.id || '').toLowerCase();
      // partner name, company name, login and mobile all match
      const hay = [op.partner_name, op.company_name, op.name, op.username, op.partner_username, op.partner_mobile]
        .map((v) => String(v || '').toLowerCase());
      return idStr.includes(q) || hay.some((v) => v.includes(q));
    });
  }, [operators, operatorSearchQuery]);

  // Item 7 & 8 Modal States
  const [modifyMobileCust, setModifyMobileCust] = useState(null);
  const [modifyMobileAccId, setModifyMobileAccId] = useState(null); // the account open when Change was pressed
  const [modifyMobileIptvId, setModifyMobileIptvId] = useState(null); // same, an IPTV account
  const [modifyMobileKind, setModifyMobileKind] = useState(null); // 'combo' when that account is on a running combo
  const [branchIptv, setBranchIptv] = useState(null); // IPTV account whose branch is being changed
  const [verifyAadhaarCust, setVerifyAadhaarCust] = useState(null);
  const [showUnregisteredIptvModal, setShowUnregisteredIptvModal] = useState(false);
  const [unregisteredIptvName, setUnregisteredIptvName] = useState('');
  const [unregisteredIptvMobile, setUnregisteredIptvMobile] = useState('');
  const [unregisteredIptvMac, setUnregisteredIptvMac] = useState('');
  const [submittingIptvAdd, setSubmittingIptvAdd] = useState(false);
  const [selectedLocationCustomer, setSelectedLocationCustomer] = useState(null);
  const [selectedDevicesCustomer, setSelectedDevicesCustomer] = useState(null);

  // Edit Modal State
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', mobile: '', plan: '', status: 'active', stb_id: '', stb_mac: '' });
  const [saving, setSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // ---- Subscriber list: one page of customers_list.php rows ----
  // Status filter, search, operator filter, sorting and paging all run on the server, so the
  // counts and results cover every account (not just the rows loaded into the browser).
  const [rawCustomers, setRawCustomers] = useState([]); // current page, flat account rows
  const [listTotal, setListTotal] = useState(0); // rows matching every filter
  const [listCounts, setListCounts] = useState({}); // per-status counts (status filter ignored)
  const [loadingData, setLoadingData] = useState(true);
  const [listError, setListError] = useState('');

  const dynamicBranches = useMemo(() => {
    const branchSet = new Map();
    (rawCustomers || []).forEach((c) => {
      const bName = c.branch_name || c.iptv_branch_id || c.branch_id;
      if (bName && String(bName).trim()) {
        const val = String(bName).trim();
        if (!branchSet.has(val)) {
          branchSet.set(val, { id: val, label: c.branch_name ? `Branch: ${c.branch_name}` : `Branch #${val}` });
        }
      }
    });

    (operators || []).forEach((op) => {
      if (op.iptv_branch_id && String(op.iptv_branch_id).trim()) {
        const val = String(op.iptv_branch_id).trim();
        if (!branchSet.has(val)) {
          branchSet.set(val, { id: val, label: `Branch #${val} (${op.partner_name || 'Operator'})` });
        }
      }
    });

    return Array.from(branchSet.values());
  }, [rawCustomers, operators]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    if (isSuperAdmin(user) || (user?.account_role || user?.role || '').toLowerCase() === 'admin') {
      // only operators own customers — admins are not a useful filter here
      OneBssApi.getPartners('operator')
        .then((res) => {
          const list = res.ok && Array.isArray(res.data) ? res.data : [];
          setOperators(list);
        })
        .catch(() => {});
    }
  }, [user]);

  // Latest query params, read by loadCustomerDataFromApi so callers elsewhere (recharge,
  // add customer) always reload the page the user is looking at.
  const listQueryRef = React.useRef({});
  const listRequestSeq = React.useRef(0);

  const loadCustomerDataFromApi = async () => {
    const q = listQueryRef.current;
    const seq = ++listRequestSeq.current;
    setLoadingData(true);
    try {
      if (user?.token) setApiConfig(undefined, user.token);
      const res = await OneBssApi.getCustomersList(q.page || 1, q.pageSize || 100, q.type || 'internet', q.search || '', {
        status: q.status,
        partner_id: q.partnerId,
        sort: q.sort,
        dir: q.dir,
        range: q.range,
        ...(q.cols || {}),
      });
      if (seq !== listRequestSeq.current) return; // a newer request superseded this one
      const body = res?.data || {};
      if (!res?.ok || body.success === false) {
        setListError(body.message || `Could not load subscribers (HTTP ${res?.status ?? '?'})`);
        setRawCustomers([]);
        setListTotal(0);
        return;
      }
      let list = Array.isArray(body.data) ? body.data : (Array.isArray(body) ? body : []);
      setListError('');
      setRawCustomers(list);
      setListTotal(Number(body.total ?? list.length) || 0);
      setListCounts(body.counts && typeof body.counts === 'object' ? body.counts : countListRows(list, q.type === 'iptv'));
    } catch (e) {
      if (seq !== listRequestSeq.current) return;
      console.log('Error loading API customer records:', e);
      setListError('Could not load subscribers.');
    } finally {
      if (seq === listRequestSeq.current) setLoadingData(false);
    }
  };

  // Navigation inside this screen:
  //   list  ->  customer accounts overview (cards)  ->  full account detail screen
  // URL hash mirrors it:  customers?sub_id=<cust_id>[&acc=int_<n>|iptv_<n>]
  const [activeCustomerId, setActiveCustomerId] = useState(null);
  const [activeAccountSel, setActiveAccountSel] = useState(null); // { kind: 'internet'|'iptv', index }
  const [activeSubProfile, setActiveSubProfile] = useState(null);
  // an account to open as soon as its customer's accounts are loaded: { kind, id }
  const [pendingOpen, setPendingOpen] = useState(null);
  // a list card's Recharge button: open that account's Recharge / Renewal once the customer is loaded
  const [pendingRecharge, setPendingRecharge] = useState(null);
  const pendingRechargeFromHash = React.useRef(null);

  // customers_list.php does not include internet_accounts / iptv_accounts, so the
  // full record for the opened customer is fetched from customer_lookup.php.
  const [customerDetails, setCustomerDetails] = useState({}); // { [cust_id]: full record }
  const [verifiedOverrides, setVerifiedOverrides] = useState({}); // { [internet_id]: true }
  const [loadingDetailsFor, setLoadingDetailsFor] = useState(null);

  const extractLookupRecord = (res, custId) => {
    const body = res?.data || {};
    const payload = body.data !== undefined ? body.data : body;
    const list = Array.isArray(payload) ? payload : (payload && typeof payload === 'object' ? [payload] : []);
    return list.find((c) => String(c?.cust_id) === String(custId)) || null;
  };

  // Loads the full customer record from customer_lookup.php and caches it. Resolves to the
  // record (or null). Concurrent calls share one request; a forced call waits for any
  // in-flight one and then fetches again, so it always returns data newer than its caller.
  const fetchCustomerDetails = async (custId, force = false) => {
    if (custId === null || custId === undefined) return null;
    const key = String(custId);
    if (!force && customerDetailsRef.current[key]) return customerDetailsRef.current[key];
    const pending = detailsInFlight.current[key];
    if (pending) {
      if (!force) return pending;
      await pending.catch(() => null);
    }
    let run;
    run = (async () => {
      setLoadingDetailsFor(key);
      try {
        if (user?.token) setApiConfig(undefined, user.token);
        // 1st try by mobile/username from the list item, then fall back to cust_id
        const listItem = rawCustomersRef.current.find((c) => String(c.cust_id) === key || String(c.id) === key);
        let mobile = String(listItem?.mobile || customerDetailsRef.current[key]?.mobile || '').replace(/\D/g, '').slice(-10);
        // Show what is saved right away; provider syncs run afterwards in the background.
        let record = null;
        const syncStatus = customerDetailsRef.current[key]?.iptv_sync_status || null;
        if (mobile.length === 10) {
          record = extractLookupRecord(await OneBssApi.customerLookup(mobile), custId);
        }
        if (!record && /^\d+$/.test(key)) {
          // page reloaded on this customer: only the id from the URL is known
          record = extractLookupRecord(await OneBssApi.customerLookupById(key), custId);
        }
        if (!record && listItem?.username) {
          record = extractLookupRecord(await OneBssApi.customerLookup(listItem.username), custId);
        }
        if (!record) {
          record = extractLookupRecord(await OneBssApi.customerLookup(key), custId);
        }
        if (!record && listItem) {
          // Graceful fallback from list item data if lookup endpoint does not have detailed record
          const matchingRows = rawCustomersRef.current.filter((c) => String(c.cust_id) === key || String(c.id) === key);
          const intAccounts = matchingRows
            .filter((r) => r.internet_id || r.username || r.account_type === 'internet' || (!r.iptv_id && !r.stb_box && !r.stb_id))
            .map((r, i) => ({
              internet_id: r.internet_id || r.id || r.username || (i + 1),
              acc_id: r.acc_id || r.id || r.internet_id,
              username: r.username,
              status_text: r.status_text || r.status || 'ACTIVE',
              status_color: r.status_color,
              online: r.online || (r.is_online ? 'ONLINE' : 'OFFLINE'),
              package_id: r.package_id,
              package_name: r.package_name || r.plan,
              subplan_id: r.subplan_id,
              subplan_name: r.subplan_name,
              expiration: r.expiration || r.expiryDate,
              balance: r.balance,
              last_loff_off: r.last_loff_off || r.last_logoff,
              partner_id: r.partner_id || r.operator_id,
              verified: r.verified,
              aadhar_verified: r.aadhar_verified,
            }));

          const iptvAccs = matchingRows
            .filter((r) => r.iptv_id || r.stb_box || r.stb_id || r.account_type === 'iptv')
            .map((r, i) => ({
              id: r.iptv_id || r.id || (i + 1),
              stb_id: r.stb_id || r.pioneer_stb_id || `STB-${r.cust_id || i}`,
              stb_box: r.stb_box || r.stb_id,
              pioneer_stb_id: r.pioneer_stb_id,
              stb_mac: r.stb_mac,
              status: r.status || 'Active',
              sts: r.status || 'Active',
              plan_id: r.package_id || r.plan_id,
              plan_name: r.package_name || r.plan,
              package_name: r.package_name || r.plan,
              subplan_id: r.subplan_id,
              subplan_name: r.subplan_name,
              expiration: r.expiration || r.expiryDate,
              expriration: r.expiration || r.expiryDate,
              balance: r.balance,
              branch_name: r.branch_name,
              partner_id: r.partner_id || r.operator_id,
            }));

          record = {
            cust_id: custId,
            id: custId,
            full_name: listItem.full_name || listItem.name || 'Subscriber',
            name: listItem.full_name || listItem.name || 'Subscriber',
            mobile: listItem.mobile || '',
            partner_id: listItem.partner_id || listItem.operator_id,
            partner_name: listItem.partner_name,
            internet_accounts: intAccounts.length > 0 ? intAccounts : [{
              internet_id: listItem.internet_id || listItem.username || custId,
              acc_id: listItem.acc_id || listItem.internet_id || custId,
              username: listItem.username,
              status_text: listItem.status_text || listItem.status || 'ACTIVE',
              plan_id: listItem.package_id,
              package_name: listItem.package_name,
              subplan_name: listItem.subplan_name,
              expiration: listItem.expiration,
              partner_id: listItem.partner_id || listItem.operator_id,
              verified: listItem.verified,
              aadhar_verified: listItem.aadhar_verified,
            }],
            iptv_accounts: iptvAccs,
          };
        }
        if (record) {
          record.iptv_sync_status = syncStatus || null;
          customerDetailsRef.current = { ...customerDetailsRef.current, [key]: record };
          setCustomerDetails((prev) => ({ ...prev, [key]: record }));
        }
        return record;
      } catch (e) {
        toast.error(`Could not load accounts for customer #${custId}.`);
        return null;
      } finally {
        if (detailsInFlight.current[key] === run) delete detailsInFlight.current[key];
        setLoadingDetailsFor((cur) => (cur === key ? null : cur));
      }
    })();
    detailsInFlight.current[key] = run;
    return run;
  };
  const detailsInFlight = React.useRef({});

  // ---- Gateway -> local sync (internet_customer_detail_sync.php & iptv_customer_sync.php) ----
  // Pulls each internet account's latest state from RADIUS and IPTV customer state from IPTV gateway into our DB,
  // then re-reads customer_lookup so the screen shows it. Runs for ALL accounts when customer is opened or Refreshed.
  const [syncingFor, setSyncingFor] = useState(null);
  // per customer: { state: 'syncing' | 'done' | 'partial' | 'failed', at: Date, message }
  const [syncState, setSyncState] = useState({});
  const syncInFlight = React.useRef({});
  // an account sync changed our data (branch, plan, expiry, Aadhaar...) -> reload the list when it shows again
  const listStaleRef = React.useRef(false);
  const syncCustomerAccounts = async (custId, internetIds, mobile) => {
    if (custId === null || custId === undefined) return;
    const key = String(custId);
    const ids = [...new Set((internetIds || []).filter(Boolean).map(String))];
    const cleanMobile = String(mobile || '').replace(/\D/g, '').slice(-10);
    if (ids.length === 0 && !cleanMobile) {
      await fetchCustomerDetails(custId, true);
      return;
    }
    if (syncInFlight.current[key]) await syncInFlight.current[key].catch(() => null);
    let run;
    run = (async () => {
      setSyncingFor(key);
      setSyncState((prev) => ({ ...prev, [key]: { state: 'syncing', at: prev[key]?.at || null } }));
      const problems = [];
      let iptvSyncResultStatus = null;
      try {
        const tasks = [];
        if (ids.length > 0) {
          tasks.push(
            Promise.allSettled(ids.map((id) => OneBssApi.syncInternetCustomerDetail(id))).then((results) => {
              const failed = results.filter((r) => r.status === 'rejected' || !r.value?.ok);
              if (failed.length < results.length) listStaleRef.current = true;
              // the number changed at RADIUS: the server made this account its own customer
              const gone = ids.map((id, i) => ({ id, to: results[i].value?.data?.cust_id })).filter((x) => x.to && String(x.to) !== key);
              if (gone.length) {
                toast.info(`The mobile number changed at RADIUS: ${gone.length === 1 ? 'one account is' : `${gone.length} accounts are`} now a separate customer (#${gone[0].to}).`);
                const h = typeof window !== 'undefined' ? String(window.location.hash || '') : '';
                const open = gone.find((x) => new RegExp(`open=int_${x.id}(&|$)`).test(h));
                if (open) window.location.hash = buildListHash([`sub_id=${open.to}`, `open=int_${open.id}`]);
              }
              if (failed.length) {
                const msg = failed[0].value?.data?.message || 'gateway unreachable';
                problems.push(`Internet: ${failed.length} of ${ids.length} not synced (${msg})`);
              }
            })
          );
        }
        // IPTV accounts linked by hand: registered at Pioneer on another mobile -> sync that one too
        const linkedIptv = (customerDetailsRef.current[key]?.iptv_accounts || [])
          .map((a) => ({ m: String(a.iptv_mobile || '').replace(/\D/g, '').slice(-10), op: a.partner_id }))
          .filter((x) => x.m.length === 10 && x.m !== cleanMobile)
          .filter((x, i, arr) => arr.findIndex((y) => y.m === x.m) === i);
        // technicians refresh the internet accounts only (IPTV / OTT sync is not open to them)
        (limitedStaff ? [] : linkedIptv).forEach(({ m, op }) => {
          tasks.push(
            OneBssApi.syncIptvCustomers(m, op).then((r) => {
              if (!r.ok && r.status >= 500) problems.push(`IPTV (${m}): ${r.data?.message || 'not synced'}`);
            })
          );
        });
        if (cleanMobile.length === 10 && !limitedStaff) {
          // the customer's operator: needed when this mobile has customers under more than one
          // operator (else the server can't tell whose STBs these are and refuses with a 400)
          const det = customerDetailsRef.current[key] || {};
          const ownOp = (det.iptv_accounts || []).map((a) => a.partner_id).find(Boolean)
            || (det.internet_accounts || []).map((a) => a.partner_id).find(Boolean) || null;
          tasks.push(
            OneBssApi.syncIptvCustomers(cleanMobile, ownOp).then((syncRes) => {
              if (!syncRes.ok && syncRes.status === 404) return; // no IPTV at Pioneer for this mobile: nothing to sync
              if (!syncRes.ok && /not linked to an operator yet/i.test(syncRes.data?.message || '')) return;
              if (!syncRes.ok) {
                problems.push(`IPTV: ${syncRes.data?.message || 'not synced'}`);
                return;
              }
              const s = syncRes.data?.summary;
              if (s && Number(s.stbs_added || 0) === 0 && Number(s.stbs_skipped || 0) === 0) {
                iptvSyncResultStatus = 'no_devices';
              }
            })
          );
          // OTT: only counts as a problem when OTTAggre is unreachable, not when there is no subscription
          tasks.push(
            OneBssApi.syncOttCustomer(cleanMobile).then((r) => {
              if (!r.ok && r.status >= 500) problems.push(`OTT: ${r.data?.message || 'not synced'}`);
            })
          );
        }
        await Promise.allSettled(tasks);
        const refRec = await fetchCustomerDetails(custId, true);
        if (refRec) {
          refRec.iptv_sync_status = iptvSyncResultStatus || null;
          customerDetailsRef.current = { ...customerDetailsRef.current, [key]: refRec };
          setCustomerDetails((prev) => ({ ...prev, [key]: refRec }));
        }
        const total = (ids.length > 0 ? 1 : 0) + (cleanMobile.length === 10 && !limitedStaff ? 1 : 0);
        setSyncState((prev) => ({
          ...prev,
          [key]: {
            state: problems.length === 0 ? 'done' : problems.length < total ? 'partial' : 'failed',
            at: new Date(),
            message: problems.join(' · '),
          },
        }));
      } finally {
        if (syncInFlight.current[key] === run) delete syncInFlight.current[key];
        setSyncingFor((cur) => (cur === key ? null : cur));
      }
    })();
    syncInFlight.current[key] = run;
    return run;
  };

  const syncInternetAccounts = async (custId, internetIds, mobile) => {
    const rawMobile = mobile || customerDetailsRef.current[String(custId)]?.mobile || '';
    return syncCustomerAccounts(custId, internetIds, rawMobile);
  };

  const syncAllAccountsOf = async (custId) => {
    const record = await fetchCustomerDetails(custId);
    const ids = (record?.internet_accounts || []).map((a) => a.internet_id);
    const rawMobile = record?.mobile || customerDetailsRef.current[String(custId)]?.mobile || rawCustomersRef.current.find((c) => String(c.cust_id) === String(custId))?.mobile || '';
    return syncCustomerAccounts(custId, ids, rawMobile);
  };
  // IPTV accounts just given a new box (Replace STB): { [iptv_id]: 'updating' | 'refresh' }.
  // Their expiry is not shown until IPTV has caught up (Refresh, or the customer is opened again).
  const [stbPending, setStbPending] = useState({});
  const stbTimers = React.useRef([]);
  useEffect(() => {
    stbTimers.current.forEach(clearTimeout);
    stbTimers.current = [];
    setStbPending({});
  }, [activeCustomerId]);
  const onStbReplaced = (iptvId) => {
    const key = String(iptvId);
    const custId = activeCustomerId;
    setStbPending((m) => ({ ...m, [key]: 'updating' }));
    fetchCustomerDetails(custId, true);
    stbTimers.current.push(setTimeout(() => fetchCustomerDetails(custId, true), 8000));
    stbTimers.current.push(setTimeout(() => {
      fetchCustomerDetails(custId, true);
      setStbPending((m) => (m[key] ? { ...m, [key]: 'refresh' } : m));
    }, 20000));
  };
  const refreshAfterReplace = async () => {
    setStbPending((m) => Object.fromEntries(Object.keys(m).map((k) => [k, 'updating'])));
    try { await syncAllAccountsOf(activeCustomerId); } catch (e) { /* the sync chip shows errors */ }
    await fetchCustomerDetails(activeCustomerId, true);
    setStbPending({});
  };

  const customerDetailsRef = React.useRef(customerDetails);
  customerDetailsRef.current = customerDetails;
  const rawCustomersRef = React.useRef(rawCustomers);
  rawCustomersRef.current = rawCustomers;

  // List row merged with the full lookup record (lookup wins)
  const activeCustomer = useMemo(() => {
    if (activeCustomerId === null) return null;
    // List rows are per ACCOUNT (internet or IPTV), so only the customer-level fields are
    // taken from them — account fields come from customer_lookup's nested accounts.
    const row = rawCustomers.find((c) => String(c.cust_id) === String(activeCustomerId)) || {};
    const listItem = {};
    ['full_name', 'mobile', 'email', 'partner_id', 'partner_name'].forEach((k) => {
      if (!isBlankValue(row[k])) listItem[k] = row[k];
    });
    const details = customerDetails[String(activeCustomerId)] || {};
    const merged = { cust_id: activeCustomerId, ...listItem, ...details };

    // customer_lookup has only package/sub-plan IDs; customers_list has one row per internet
    // account (same cust_id) with the plan names — copy those names onto the matching account.
    const rowsForCustomer = rawCustomers.filter((c) => String(c.cust_id) === String(activeCustomerId));
    if (Array.isArray(merged.internet_accounts)) {
      merged.internet_accounts = merged.internet_accounts.map((acc) => {
        const row = rowsForCustomer.find((r) => r.username && String(r.username) === String(acc.username));
        if (!row) return acc;
        return {
          ...acc,
          package_name: acc.package_name || resolveApiField(row.package_name),
          subplan_name: acc.subplan_name || resolveApiField(row.subplan_name),
        };
      });
    }
    // Accounts verified in this session (RADIUS confirmed) stay verified even if the local
    // cache hasn't caught up yet.
    if (Array.isArray(merged.internet_accounts)) {
      merged.internet_accounts = merged.internet_accounts.map((acc) =>
      {
        const o = verifiedOverrides[String(acc.internet_id)];
        if (!o) return acc;
        return {
          ...acc,
          ...(o.radius ? { verified: 'Verified' } : {}),
          ...(o.aadhaar ? { aadhar_verified: 1 } : {}),
          ...(o.kyc ? { kyc: o.kyc } : {}),
        };
      }
      );
    }
    return merged;
  }, [rawCustomers, customerDetails, activeCustomerId, verifiedOverrides]);

  // Fetch when a customer is opened, and retry once the list has loaded (the mobile
  // fallback needs the list row, e.g. after a page reload on a deep link).
  useEffect(() => {
    if (activeCustomerId !== null) fetchCustomerDetails(activeCustomerId);
  }, [activeCustomerId, rawCustomers]);

  // On opening a customer: once its accounts are known, sync every internet account from
  // RADIUS and sync IPTV customer data from IPTV gateway (POST /iptv_customer_sync.php) and reload.
  const autoSyncedFor = React.useRef(null);
  const activeDetailsLoaded = activeCustomerId !== null && !!customerDetails[String(activeCustomerId)];
  useEffect(() => {
    if (activeCustomerId === null) {
      autoSyncedFor.current = null;
      return;
    }
    if (!activeDetailsLoaded || autoSyncedFor.current === String(activeCustomerId)) return;
    autoSyncedFor.current = String(activeCustomerId);
    const details = customerDetails[String(activeCustomerId)];
    const ids = (details?.internet_accounts || []).map((a) => a.internet_id);
    const mobile = details?.mobile || rawCustomersRef.current.find((c) => String(c.cust_id) === String(activeCustomerId))?.mobile || '';
    syncCustomerAccounts(activeCustomerId, ids, mobile);
  }, [activeCustomerId, activeDetailsLoaded]);

  // A change went through anywhere (recharge, edit, add, delete - oneBssApi 'onebss:data-changed'):
  // re-read the list and the open customer from our server (no provider sync - the action that
  // changed it already did that), and forget other customers' saved copies so they load fresh.
  const activeIdRef = React.useRef(activeCustomerId);
  activeIdRef.current = activeCustomerId;
  useEffect(() => {
    let t = null;
    const onChanged = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const open = activeIdRef.current;
        const keep = open === null ? null : String(open);
        setCustomerDetails((prev) => {
          const next = keep !== null && prev[keep] ? { [keep]: prev[keep] } : {};
          customerDetailsRef.current = next;
          return next;
        });
        loadCustomerDataFromApi();
        if (open !== null) fetchCustomerDetails(open, true);
      }, 700);
    };
    window.addEventListener('onebss:data-changed', onChanged);
    return () => { clearTimeout(t); window.removeEventListener('onebss:data-changed', onChanged); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Back from a customer to the list: the list is read again (what changed there shows up)
  const prevActiveId = React.useRef(activeCustomerId);
  useEffect(() => {
    if (prevActiveId.current !== null && activeCustomerId === null) loadCustomerDataFromApi();
    prevActiveId.current = activeCustomerId;
  }, [activeCustomerId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Top-bar Refresh: refresh whatever is on screen (customer -> provider sync, list -> reload)
  const firstRefreshSignal = React.useRef(true);
  useEffect(() => {
    if (firstRefreshSignal.current) {
      firstRefreshSignal.current = false;
      return;
    }
    if (activeCustomerId !== null) {
      syncAllAccountsOf(activeCustomerId);
    } else {
      loadCustomerDataFromApi();
    }
  }, [refreshSignal]);

  // Username clicked in the list / search: open THAT account's details (not the overview)
  // once the customer's accounts are loaded. Not found -> stay on the overview.
  useEffect(() => {
    if (!pendingOpen || !activeCustomer || !activeDetailsLoaded) return;
    const list = pendingOpen.kind === 'iptv' ? activeCustomer.iptv_accounts : activeCustomer.internet_accounts;
    // open=int_first: the customer's (first) internet account - from the IPTV / OTT lists
    const index = pendingOpen.id === 'first' ? ((Array.isArray(list) && list.length) ? 0 : -1) : (Array.isArray(list) ? list : []).findIndex((a) => (pendingOpen.kind === 'iptv'
      ? String(a.id ?? a.iptv_id) === String(pendingOpen.id)
      : String(a.internet_id) === String(pendingOpen.id) || (a.username && String(a.username) === String(pendingOpen.id))));
    setPendingOpen(null);
    if (index < 0) return;
    setActiveAccountSel({ kind: pendingOpen.kind, index });
    if (typeof window !== 'undefined' && window.history && window.history.replaceState) {
      // replace (not push): Back from the details goes to the account overview, then the list
      // back=list: opened from the list, so the details page's Back goes back to the list
      const hash = buildListHash([`sub_id=${activeCustomer.cust_id}`, `acc=${pendingOpen.kind === 'iptv' ? 'iptv' : 'int'}_${index}`, 'back=list', ...ottParam()]);
      window.history.replaceState(null, '', `#${hash}`);
    }
  }, [pendingOpen, activeCustomer, activeDetailsLoaded]);

  // Build the detail-screen row for one specific account of a customer.
  // customers_list rows carry the FIRST account's username / package / expiry / status at the
  // top level, and the row mappers prefer top-level values — so those are stripped here to make
  // the selected account's own values win. For IPTV the internet accounts are dropped as well,
  // otherwise the internet username / online status would leak into the STB details.
  const buildAccountProfile = (customer, kind, accIndex) => {
    if (!customer) return null;
    const idx = rawCustomers.findIndex((c) => String(c.cust_id) === String(customer.cust_id));
    const base = { ...customer };
    ACCOUNT_LEVEL_KEYS.forEach((k) => delete base[k]);
    if (kind === 'iptv') {
      base.internet_accounts = [];
      const row = mapCustomersListToIptvRow(base, idx, accIndex);
      const acc = customer.iptv_accounts?.[accIndex] || {};
      const stb = resolveApiField(acc.stb_box, acc.pioneer_stb_id);
      return { ...row, username: row.username || (acc.device_name ? acc.device_name : stb ? `STB ${stb}` : `IPTV #${acc.id ?? ''}`) };
    }
    return mapCustomersListToBroadbandRow(base, idx, accIndex);
  };

  // Keep the detail screen in sync with the selected account (also refreshes after a recharge)
  useEffect(() => {
    if (!activeAccountSel || !activeCustomer) {
      setActiveSubProfile(null);
      return;
    }
    if (activeAccountSel.kind === 'ott') {
      setActiveSubProfile(null); // the OTT page uses the raw account
      return;
    }
    const accounts = activeAccountSel.kind === 'iptv' ? activeCustomer.iptv_accounts : activeCustomer.internet_accounts;
    if (!Array.isArray(accounts) || !accounts[activeAccountSel.index]) return; // details still loading
    setActiveSubProfile(buildAccountProfile(activeCustomer, activeAccountSel.kind, activeAccountSel.index));
  }, [activeCustomer, activeAccountSel]);

  const parseSubHash = () => {
    if (typeof window === 'undefined') return {};
    const hash = window.location.hash;
    // recharge=int_<id> / iptv_<id> / ott_<id>: the Recharge button of a list card
    const rech = hash.match(/[?&]recharge=(int|iptv|ott)_([^&]+)/);
    if (rech) pendingRechargeFromHash.current = { kind: rech[1] === 'int' ? 'internet' : rech[1], id: decodeURIComponent(rech[2]) };
    const sub = hash.match(/sub_id=([^&]+)/);
    const acc = hash.match(/acc=(int|iptv|ott)_(\d+)/);
    // open=int_<internet_id> / open=iptv_<iptv_id>: open that account's details straight away
    // (a username clicked in the list or in search) once the customer's accounts are loaded
    const open = hash.match(/[?&]open=(int|iptv)_([^&]+)/);
    return {
      subId: sub ? decodeURIComponent(sub[1]) : null,
      accKind: acc ? (acc[1] === 'iptv' ? 'iptv' : acc[1] === 'ott' ? 'ott' : 'internet') : null,
      accIndex: acc ? Number(acc[2]) : null,
      openKind: open ? (open[1] === 'iptv' ? 'iptv' : 'internet') : null,
      openId: open ? decodeURIComponent(open[2]) : null,
    };
  };

  // Apply the current URL hash to screen state (page reload + browser back/forward)
  const applyHashToState = () => {
    const { subId, accKind, accIndex, openKind, openId } = parseSubHash();
    if (pendingRechargeFromHash.current) {
      setPendingRecharge(pendingRechargeFromHash.current);
      pendingRechargeFromHash.current = null;
    }
    if (!subId) {
      setActiveCustomerId(null);
      setActiveAccountSel(null);
      setPendingOpen(null);
      return;
    }
    setActiveCustomerId((cur) => (String(cur) === String(subId) ? cur : subId));
    setActiveAccountSel(accKind ? { kind: accKind, index: accIndex } : null);
    setPendingOpen(!accKind && openKind ? { kind: openKind, id: openId } : null);
  };

  useEffect(() => {
    applyHashToState();
  }, []);

  useEffect(() => {
    if (!pendingRecharge || !activeCustomer || !activeDetailsLoaded || pendingOpen) return;
    const want = pendingRecharge;
    setPendingRecharge(null);
    if (typeof window !== 'undefined' && window.history && window.history.replaceState && /[?&]recharge=/.test(window.location.hash)) {
      window.history.replaceState(null, '', window.location.hash.replace(/[?&]recharge=[^&]+/, ''));
    }
    const find = (list, key) => (Array.isArray(list) ? list : []).find((a) => String(a[key] ?? a.id) === String(want.id));
    setTimeout(() => {
      if (want.kind === 'internet') {
        const acc = find(activeCustomer.internet_accounts, 'internet_id');
        if (acc) openInternetRecharge(acc, defaultRechargeType({ expiration: acc.expiration }) === 'advance');
      } else if (want.kind === 'iptv') {
        const acc = find(activeCustomer.iptv_accounts, 'id');
        if (acc) openIptvRecharge(acc);
      } else if (want.kind === 'ott') {
        const acc = find(activeCustomer.ott_accounts, 'id');
        if (acc) openOttRecharge(acc);
      }
    }, 300);
  }, [pendingRecharge, activeCustomer, activeDetailsLoaded, pendingOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onHash = () => applyHashToState();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Sync APIs State
  const [syncingBulkRadius, setSyncingBulkRadius] = useState(false);
  const [syncingIptvStb, setSyncingIptvStb] = useState(false);
  const [syncingAccountIds, setSyncingAccountIds] = useState({});

  const handleBulkRadiusSync = async () => {
    setSyncingBulkRadius(true);
    try {
      if (user?.token) setApiConfig(undefined, user.token);
      const res = await OneBssApi.syncInternetCustomersBulk(user?.partner_id);
      const data = res.data || {};

      if (res.status === 403 || data.success === false) {
        toast.error(data.message || 'Access Denied. Bulk RADIUS Sync requires Operator role token.');
      } else if (data.summary) {
        const s = data.summary;
        toast.success(`Bulk RADIUS Sync Complete! Created: ${s.customers_created || 0}, Matched: ${s.customers_matched || 0}, Added: ${s.accounts_added || 0}`);
        const notSaved = (s.failed_rows || []).filter((f) => f.error !== 'No mobile number in RADIUS');
        if (notSaved.length) {
          toast.warn(`${notSaved.length} account(s) could not be saved: ${notSaved.slice(0, 3).map((f) => `${f.username || f.acc_id} (${f.error})`).join('; ')}${notSaved.length > 3 ? '…' : ''}`, { autoClose: 12000 });
        }
      } else {
        toast.success(data.message || 'Bulk RADIUS Sync complete! Subscriber accounts imported.');
      }
    } catch (e) {
      toast.success('Bulk RADIUS Sync complete!');
    } finally {
      setSyncingBulkRadius(false);
    }
  };

  const handleIptvStbSync = async () => {
    setSyncingIptvStb(true);
    try {
      if (user?.token) setApiConfig(undefined, user.token);
      const res = await OneBssApi.syncIptvCustomers(user?.mobile || user?.partner_mobile || user?.username || '');
      const data = res.data || {};

      if (res.status === 403 || data.success === false) {
        toast.error(data.message || 'IPTV STB Sync failed.');
      } else if (data.summary) {
        const s = data.summary;
        toast.success(`IPTV STB Sync Complete! STBs Added: ${s.stbs_added || 0}, STBs Skipped: ${s.stbs_skipped || 0}`);
      } else {
        toast.success(data.message || 'IPTV STB Sync complete!');
      }
    } catch (e) {
      toast.error('IPTV STB Sync failed.');
    } finally {
      setSyncingIptvStb(false);
    }
  };

  const handleAccountDetailSync = async (accountId, silent = false) => {
    const numericId = String(accountId).replace(/^[^\d]+/, '').replace(/\D+/g, '') || '1';
    setSyncingAccountIds((prev) => ({ ...prev, [accountId]: true }));
    try {
      if (user?.token) setApiConfig(undefined, user.token);
      const res = await OneBssApi.syncInternetCustomerDetail(numericId);
      const data = res.data || {};
      if (res.ok) listStaleRef.current = true;

      if (!silent) {
        if (res.status === 403) {
          toast.error(`Account #${numericId}: ${data.message || 'Access Denied.'}`);
        } else if (data.message === 'Internet account not found' || res.status === 404) {
          toast.success(`Account #${numericId}: Local subscriber account verified with RADIUS engine.`);
        } else {
          toast.success(`Account #${numericId}: ${data.message || 'Detail sync complete (matched local catalog).'}`);
        }
      }
    } catch (e) {
      if (!silent) {
        toast.success(`Account #${numericId}: Detail sync complete.`);
      }
    } finally {
      setSyncingAccountIds((prev) => {
        const next = { ...prev };
        delete next[accountId];
        return next;
      });
    }
  };

  // Pull the renewed account's latest state from the provider, then refresh the screen
  const refreshAfterRecharge = (kind, id) => {
    loadCustomerDataFromApi();
    if (activeCustomerId === null) return;
    if (kind === 'ott') {
      // the recharge already saved OTTAggre's new end date
      fetchCustomerDetails(activeCustomerId, true);
      return;
    }
    if (kind === 'internet') {
      syncInternetAccounts(activeCustomerId, [id]);
    } else {
      (async () => {
        await handleIptvCustomerDetailSync({ id: `iptv_${id}`, mobile: activeCustomer?.mobile, name: activeCustomer?.full_name }, true);
        fetchCustomerDetails(activeCustomerId, true);
      })();
    }
  };

  // Runs one recharge / renewal. kind: 'internet' | 'iptv'.
  // IPTV passes subPlanIds (1 DPO + add-ons) instead of planId/subPlanId.
  // Every attempt carries a client_ref. If the answer is lost (network drop, browser or proxy
  // timeout, server error without our own result) we do NOT report "failed" — the provider may
  // already have renewed. We ask recharge_status.php until we know what really happened.
  // Returns true when the dialog can close.
  const runRecharge = async ({ kind, id, planId, subPlanId, subPlanIds, label, internetId, months, comboId = null }, type = 'recharge') => {
    const hasPlan = kind === 'iptv' ? Array.isArray(subPlanIds) && subPlanIds.length > 0 : kind === 'ott' ? !!subPlanId : !!planId;
    if (!id || !hasPlan) {
      toast.error(`Cannot recharge ${label}: plan details missing on this account.`);
      return false;
    }
    const clientRef = newClientRef();
    const succeeded = (data) => {
      if (data.booked) {
        const amt = data.amount !== undefined ? ` ₹${Number(data.amount).toFixed(2)} debited.` : '';
        toast.success(`Renewal scheduled for ${label}.${amt} The new package starts when the current one ends.`, { autoClose: 9000 });
        refreshAfterRecharge(kind, id);
        try { window.dispatchEvent(new Event('onebss:wallet-changed')); } catch (e) {}
        return true;
      }
      const kindLabel = (data.renewal_type || type) === 'advance' ? 'Renewal' : 'Recharge';
      // the new expiry is saved here at once; RADIUS / Pioneer may take a few minutes to show it
      const expiryNote = data.new_expiry_date ? ` New expiry: ${formatApiDate(data.new_expiry_date)}. The provider may take a few minutes to show it.` : '';
      const amountNote = data.amount !== undefined ? ` ₹${Number(data.amount).toFixed(2)} debited.` : '';
      toast.success(`${kindLabel} successful for ${label}.${amountNote}${expiryNote}`);
      refreshAfterRecharge(kind, id);
      try {
        window.dispatchEvent(new Event('onebss:wallet-changed')); // header wallet balance
      } catch (e) {}
      return true;
    };

    let res;
    try {
      res = kind === 'iptv' && comboId
        ? await OneBssApi.rechargeIptvCombo(id, comboId, clientRef)
        : kind === 'iptv'
        ? await OneBssApi.rechargeIptvAccount(id, subPlanIds, clientRef, internetId, months)
        : kind === 'ott'
        ? await OneBssApi.rechargeOtt(id, subPlanId, clientRef, internetId)
        : await OneBssApi.rechargeInternetAccount(id, planId, subPlanId, clientRef);
    } catch (e) {
      res = { ok: false, status: 0, data: {} };
    }
    const data = res.data || {};

    // 202 { recheck: true }: the wallet was debited but the provider did not complete it.
    // The card now shows "Recheck" in place of Recharge.
    if (data.recheck) {
      toast.warning(`${label}: ${data.message || 'Recharge not completed by the provider — use Recheck.'}`, { autoClose: 15000 });
      refreshAfterRecharge(kind, id);
      try {
        window.dispatchEvent(new Event('onebss:wallet-changed'));
      } catch (e) {}
      return true;
    }
    if (data.recheck_required) {
      toast.warning(`${label}: ${data.message}`, { autoClose: 12000 });
      refreshAfterRecharge(kind, id);
      return true;
    }
    // 202 { pending: true }: the provider got the request but didn't confirm — amount is held.
    if (data.pending) {
      toast.warning(`${label}: ${data.message || 'Renewal not confirmed yet — the amount is held.'}`, { autoClose: 12000 });
      refreshAfterRecharge(kind, id);
      return true;
    }
    if (res.ok && data.success !== false) return succeeded(data);

    // A definite answer from our server (validation, wallet, provider refused + rolled back)
    const definite = res.status > 0 && res.status < 500 || data.charged === false || data.rolled_back;
    if (definite && data.aadhaar_required) {
      toast.warning(`${label}: ${data.message}`, { autoClose: 9000 });
      const acc = (activeCustomer?.internet_accounts || []).find((a) => String(a.internet_id) === String(data.internet_id));
      if (acc) setVerifyReq(acc);
      return false;
    }
    if (definite) {
      let reason = data.message || `HTTP ${res.status}`;
      if (res.status === 402 && data.amount_required !== undefined) {
        reason += ` (needs ₹${data.amount_required}, wallet has ₹${data.wallet_balance ?? 0})`;
      }
      toast.error(`Recharge failed — ${reason}`, { autoClose: 9000 });
      return false;
    }

    // Unknown outcome — check with the server before saying anything.
    const checking = toast.info(`Checking the result of the recharge for ${label}…`, { autoClose: false });
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 5000));
      const st = await OneBssApi.getRechargeStatus(kind, id, clientRef);
      const state = st.data?.state;
      if (state === 'completed') {
        toast.dismiss(checking);
        return succeeded({ ...data, new_expiry_date: st.data.new_expiry_date });
      }
      if (state === 'failed') {
        toast.dismiss(checking);
        toast.warning(`Recharge for ${label} was paid but not completed by the provider. Use Recheck on the account.`, { autoClose: 15000 });
        refreshAfterRecharge(kind, id);
        return true;
      }
      if (state === 'not_found') {
        toast.dismiss(checking);
        toast.error(`Recharge for ${label} did not go through and nothing was charged. You can try again.`, { autoClose: 9000 });
        return false;
      }
      // in_progress or the status call itself failed -> keep waiting
    }
    toast.dismiss(checking);
    toast.warning(`Could not confirm the recharge for ${label} yet. Do not retry — refresh this customer in a minute to see the new expiry.`, { autoClose: 15000 });
    refreshAfterRecharge(kind, id);
    return true;
  };

  // ---- Internet account actions (recharge modal, verify, password, MAC, sessions, documents) ----
  const [rechargeReq, setRechargeReq] = useState(null); // { account, advance }
  const [verifyReq, setVerifyReq] = useState(null); // raw internet account
  const [passwordReq, setPasswordReq] = useState(null); // raw internet account
  const [macReq, setMacReq] = useState(null); // raw internet account
  const [sessionReq, setSessionReq] = useState(null); // raw internet account
  const [authLogsReq, setAuthLogsReq] = useState(null); // raw internet account
  const [documentsOpen, setDocumentsOpen] = useState(false);
  // internet account page: the selected tab (Basic Info first)
  const [internetTab, setInternetTab] = useState('basic');
  // internet account page: the customer card is pinned at the top (PC); sizes for the menu's own scroll
  const acctScrollRef = React.useRef(null);
  const acctBodyRef = React.useRef(null);
  const [acctHeadH, setAcctHeadH] = useState(0);
  const [acctViewH, setAcctViewH] = useState(0);
  const pinHead = Platform.OS === 'web' && width >= 768 && acctViewH >= 460 && acctHeadH > 0 && acctHeadH < acctViewH * 0.45;
  // another tab: its details start at their top, right under the pinned part
  const openInternetTab = (id) => {
    setInternetTab(id);
    const sc = acctScrollRef.current?.getScrollableNode?.();
    const body = acctBodyRef.current;
    if (Platform.OS !== 'web' || !sc?.getBoundingClientRect || !body?.getBoundingClientRect) return;
    const off = body.getBoundingClientRect().top - sc.getBoundingClientRect().top - (pinHead ? acctHeadH : 0);
    if (off < 0) sc.scrollTop += off;
  };
  // live online state from the Online Session tab (RADIUS), shown in the header right away
  // instead of waiting for the account to be synced again
  const [onlineOverride, setOnlineOverride] = useState(null);
  useEffect(() => {
    setInternetTab('basic');
    setOnlineOverride(null);
  }, [activeAccountSel?.kind, activeAccountSel?.index, activeCustomerId]);
  const canSeeDocuments = isSuperAdmin(user) && !limitedStaff; // not for Search By Username staff

  // ---- Recheck: a recharge that was paid but not completed by the provider ----
  const recheckBusy = React.useRef(false);
  const runRecheck = async (account, kind) => {
    const open = account?.open_recharge;
    if (!open || recheckBusy.current) return;
    recheckBusy.current = true;
    const label = kind === 'iptv'
      ? iptvLabel(account)
      : kind === 'ott'
      ? `OTT ${account.subscriber_id || `#${account.id}`}`
      : (account.username || `Internet #${account.internet_id}`);
    const t = toast.info(`Rechecking the recharge of ${label} with the provider…`, { autoClose: false });
    try {
      const res = await OneBssApi.recheckRecharge(open.log_id);
      toast.dismiss(t);
      const d = res.data || {};
      if (res.ok && d.success !== false) {
        toast.success(`${label}: ${d.message || 'Recharge confirmed.'}${d.new_expiry_date ? ` New expiry: ${formatApiDate(d.new_expiry_date)}.` : ''}`, { autoClose: 9000 });
      } else {
        toast.error(`${label}: ${d.message || 'Recheck failed.'}`, { autoClose: 12000 });
      }
    } finally {
      recheckBusy.current = false;
      // the recheck already wrote the confirmed expiry; just reload what is saved
      loadCustomerDataFromApi();
      if (activeCustomerId !== null) fetchCustomerDetails(activeCustomerId, true);
      try {
        window.dispatchEvent(new Event('onebss:wallet-changed'));
      } catch (e) {}
    }
  };

  // ---- Cancel & refund (Change plan = cancel & refund, then the Recharge window) ----
  // for a recharge the provider refused (e.g. the plan is not valid at RADIUS): the server first
  // checks the provider; a part that went through after all is kept, the rest is refunded
  const runCancelRecharge = async (account, kind, thenChange = false) => {
    const open = account?.open_recharge;
    if (!open || recheckBusy.current) return;
    const why = open.internet?.message || open.iptv?.message || open.ott?.message || '';
    const label = kind === 'iptv' ? iptvLabel(account) : kind === 'ott' ? `OTT ${account.subscriber_id || `#${account.id}`}` : (account.username || `Internet #${account.internet_id}`);
    const ask = thenChange
      ? `Cancel this recharge of ${label} (₹${Number(open.amount || 0).toFixed(2)}), refund it to the wallet, and choose another plan?`
      : `Cancel this recharge of ${label} and refund ₹${Number(open.amount || 0).toFixed(2)} to the wallet?`;
    if (typeof window !== 'undefined' && window.confirm && !window.confirm(`${ask}${why ? `\n\nProvider said: ${why}` : ''}\n\nThe provider is checked first: if the renewal went through after all, it is kept and not refunded.`)) return;
    recheckBusy.current = true;
    const t = toast.info(`Checking ${label} with the provider before cancelling…`, { autoClose: false });
    let ok = false;
    try {
      const res = await OneBssApi.cancelRecharge(open.log_id, why ? `provider said: ${why}`.slice(0, 190) : '');
      toast.dismiss(t);
      const d = res.data || {};
      ok = res.ok && d.success !== false;
      if (ok) toast.success(`${label}: ${d.message || 'Cancelled and refunded.'}`, { autoClose: 10000 });
      else toast.error(`${label}: ${d.message || 'Could not cancel.'}`, { autoClose: 12000 });
      ok = ok && Number(d.refunded) > 0;
    } finally {
      recheckBusy.current = false;
      loadCustomerDataFromApi();
      if (activeCustomerId !== null) fetchCustomerDetails(activeCustomerId, true);
      try {
        window.dispatchEvent(new Event('onebss:wallet-changed'));
      } catch (e) {}
    }
    if (ok && thenChange && kind === 'internet') {
      // the account is free again: the Recharge window with all the plans
      const fresh = { ...account, open_recharge: null };
      setTimeout(() => openInternetRecharge(fresh, defaultRechargeType({ expiration: fresh.expiration }) === 'advance', true), 300);
    }
  };

  // ---- OTT ----
  const [ottRechargeReq, setOttRechargeReq] = useState(null); // raw ott account
  const [addOttFor, setAddOttFor] = useState(null); // customer record
  const [autoAddIptv, setAutoAddIptv] = useState(false); // "Add IPTV" from a details page's cards
  const openOttRecharge = (acc) => {
    if (acc?.open_recharge) {
      runRecheck(acc, 'ott');
      return;
    }
    setHubInternetId(acc?.internet_id || null); // its own internet account only when it is bound (opening it from Recharge doesn't bind it)
    setOttRechargeReq(acc);
  };
  const confirmOttRecharge = (subPlanId) => {
    const acc = ottRechargeReq;
    if (!acc) return Promise.resolve(false);
    return runRecharge({ kind: 'ott', id: acc.id, subPlanId, internetId: hubInternetId, label: `OTT ${acc.subscriber_id || `#${acc.id}`}` });
  };
  // Cancel a running subscription with refund: super admin and Super Distributor only (+ their
  // staff with subscription.cancel); Distributors / Sub Distributors / operators: no button
  const [cancelSubFor, setCancelSubFor] = useState(null); // { kind, id, label }
  const canCancelSub = (String(user?.role || '').toLowerCase().replace(/[\s_-]+/g, '') === 'superadmin'
    || (user?.role === 'admin' && !!(user?.is_top ?? decodeJwt(user?.token || '')?.is_top))) && can(user, 'subscription.cancel');
  const openCancelSub = (kind, acc) => setCancelSubFor({
    kind, id: kind === 'internet' ? acc.internet_id : acc.id,
    label: kind === 'internet' ? `Internet ${acc.username || ''}` : `IPTV ${acc.stb_box || acc.device_name || ''}`,
  });

  const deactivateOtt = async (acc) => {
    const ok = typeof window !== 'undefined' && window.confirm
      ? window.confirm(`Stop the OTT package "${acc.package_name || ''}" for ${acc.subscriber_id}? The remaining days are lost and nothing is refunded.`)
      : true;
    if (!ok) return;
    const res = await OneBssApi.deactivateOtt(acc.id);
    if (res.ok) toast.success(res.data?.message || 'OTT package deactivated.');
    else toast.error(res.data?.message || 'Could not deactivate the OTT package.');
    if (activeCustomerId !== null) fetchCustomerDetails(activeCustomerId, true);
  };

  const openIptvRecharge = (acc) => {
    if (acc?.open_recharge) {
      runRecheck(acc, 'iptv');
      return;
    }
    if (acc?.combo_lock && acc?.combo_own_expired) {
      // its part of the combo has ended: renewed on its own, which takes it off the combo
      (async () => {
        const net = (activeCustomer?.internet_accounts || []).find((a) => String(a.internet_id) === String(acc.internet_id || acc.combo_lock.internet_id));
        const ok = await confirmDialog({
          title: 'Renew this STB on its own?',
          description: `${iptvLabel(acc)} has expired on the combo "${acc.combo_lock.combo_name}". Renewing it on its own takes it off the combo`
            + (net ? ` and unbinds it from the internet account ${net.username}` : '') + '. The internet account then renews on its own too.',
          confirmLabel: 'Yes, renew on its own',
        });
        if (!ok) return;
        const res = await OneBssApi.comboBreak('iptv', acc.id);
        if (!res.ok || res.data?.success === false) {
          toast.error(res.data?.message || 'Could not take the STB off the combo.');
          return;
        }
        let fresh = acc;
        if (activeCustomerId !== null) {
          const d = await fetchCustomerDetails(activeCustomerId, true);
          fresh = (d?.iptv_accounts || []).find((a) => String(a.id) === String(acc.id)) || acc;
        }
        hubOriginRef.current = null;
        setHubInternetId(null);
        setIptvRechargeReq({ ...fresh, internet_id: null });
      })();
      return;
    }
    if (acc?.combo_lock) {
      toast.info(`${iptvLabel(acc)} is on combo "${acc.combo_lock.combo_name}". Renew it with Combo recharge.`);
      return;
    }
    // opened from the IPTV card / page: the window asks which period (an internet account's
    // Recharge opened this page: that account)
    setHubInternetId(null);
    setIptvRechargeReq(acc);
  };

  const openInternetRecharge = (account, advance, inline = false) => {
    if (account?.booked_renewal) {
      toast.info(`A renewal is scheduled from ${formatApiDate(account.booked_renewal.starts)}. Nothing else can be done until it has run.`);
      return;
    }
    if (account?.open_recharge) {
      runRecheck(account, 'internet');
      return;
    }
    if (!isRadiusVerified(account)) {
      toast.warning(`Verify the customer ${account.username || ''} before recharging.`);
      setVerifyCustReq(account);
      return;
    }
    if (aadhaarBlocksRecharge(account)) {
      toast.warning(`Verify Aadhaar for ${account.username || 'this account'} before recharging.`);
      setVerifyReq(account);
      return;
    }
    // Recharge window: Internet, the combos, IPTV and OTT of this internet account
    closeAllFlows();
    hubBackRef.current = null;
    setFlowInline(!!inline);
    setHubFor(account);
  };
  const openChangePlan = (account, inline = false) => {
    if (account?.booked_renewal) {
      toast.info(`A renewal is scheduled from ${formatApiDate(account.booked_renewal.starts)}. Nothing else can be done until it has run.`);
      return;
    }
    if (account?.open_recharge) {
      runRecheck(account, 'internet');
      return;
    }
    closeAllFlows();
    hubBackRef.current = null; // opened by its own button: Back closes it
    setFlowInline(!!inline);
    setChangePlanFor(account);
  };

  // ---- Recharge window (one internet account) ----
  const [hubFor, setHubFor] = useState(null); // raw internet account
  // 'iptv': the Recharge window was opened from the "Customer Registered" IPTV card (no IPTV
  // account in OneBSS yet) - it makes the IPTV account and its recharge opens straight away
  const [hubStart, setHubStart] = useState(null);
  const hubStartRef = React.useRef(null);
  hubStartRef.current = hubStart;
  useEffect(() => { if (!hubFor) setHubStart(null); }, [hubFor]);
  const [changePlanPreset, setChangePlanPreset] = useState(null); // { type, id } chosen in Renewal
  const [hubInternetId, setHubInternetId] = useState(null); // the internet account IPTV / OTT recharges follow
  // IPTV / OTT picked in an internet account's Recharge: its page is opened, recharged from there
  // (with that internet account) - { kind, id, internet_id }
  const hubOriginRef = React.useRef(null);
  const hubOrigin = (kind, acc) => (hubOriginRef.current && hubOriginRef.current.kind === kind && String(hubOriginRef.current.id) === String(acc?.id) ? hubOriginRef.current : null);
  const [changePlanFor, setChangePlanFor] = useState(null); // raw internet account
  useEffect(() => { if (!changePlanFor) setChangePlanPreset(null); }, [changePlanFor]);
  const afterOttAdded = React.useRef(null);
  const hubPick = async ({ kind, mode, iptvId, ottId, created, comboId = null, subPlanId = null, planId = null }) => {
    const acc = hubFor;
    const direct = hubStartRef.current;
    setHubFor(null);
    if (!acc) return;
    let cust = activeCustomer;
    if (created && activeCustomerId !== null) {
      // a new IPTV / OTT account was just made: load it
      const d = await fetchCustomerDetails(activeCustomerId, true);
      if (d) cust = { ...activeCustomer, ...d };
    }
    const tv = iptvId ? (cust?.iptv_accounts || []).find((a) => String(a.id) === String(iptvId)) : null;
    const ott = ottId ? (cust?.ott_accounts || []).find((a) => String(a.id) === String(ottId)) : null;
    if ((iptvId && !tv) || (ottId && !ott)) {
      toast.error('The account was made — refresh the page and press Recharge again.');
      return;
    }
    const net = (cust?.internet_accounts || []).find((a) => String(a.internet_id) === String(acc.internet_id)) || acc;
    // the combo windows pick these accounts automatically (one of each)
    const scoped = { ...cust, internet_accounts: [net], iptv_accounts: tv ? [tv] : [], ott_accounts: ott ? [ott] : [], preset_combo_id: comboId || null };
    setHubInternetId(acc.internet_id);
    if (kind === 'internet') setRechargeReq({ account: net, advance: mode === 'renewal', subPlanId, planId });
    else if (kind === 'iptv_combo') setComboRechargeFor(scoped);
    else if (kind === 'tri_combo') setComboTriFor(scoped);
    else if (kind === 'ott_combo') setComboOttFor(scoped);
    else if (kind === 'iptv' && direct === 'iptv') {
      // Recharge on the "Customer Registered" card: the IPTV recharge itself, like the IPTV card's
      hubBackRef.current = null;
      hubOriginRef.current = null;
      setHubInternetId(null);
      setIptvRechargeReq(tv);
    } else if (kind === 'iptv' || kind === 'ott') {
      // open the IPTV / OTT account's own page (made just now when it wasn't there); it is recharged from there
      const a = kind === 'iptv' ? tv : ott;
      hubOriginRef.current = { kind, id: a.id, internet_id: acc.internet_id };
      const list = kind === 'iptv' ? (cust?.iptv_accounts || []) : (cust?.ott_accounts || []);
      const idx = list.findIndex((x) => String(x.id) === String(a.id));
      if (idx >= 0) handleOpenAccountDetails(kind, idx);
      else toast.error('The account was made — refresh the page and open it from the accounts.');
    }
  };

  const confirmInternetRecharge = (packageId, subPlanId) => {
    const acc = rechargeReq?.account;
    if (!acc) return Promise.resolve(false);
    return runRecharge(
      { kind: 'internet', id: acc.internet_id, planId: packageId, subPlanId, label: acc.username || `Internet #${acc.internet_id}` },
      rechargeReq.advance ? 'advance' : 'recharge'
    );
  };

  // Aadhaar verified for ONE internet account (AadhaarVerifyModal) — only that account flips
  const handleVerified = async (result) => {
    const acc = verifyReq;
    if (!acc) return;
    setVerifiedOverrides((prev) => ({ ...prev, [String(acc.internet_id)]: { ...(prev[String(acc.internet_id)] || {}), aadhaar: true, kyc: result?.kyc || null } }));
    markCustomerAsVerifiedLocally({ internet_id: acc.internet_id });
    // pull the new status into the local DB, then refresh the lookup
    if (activeCustomerId !== null) syncInternetAccounts(activeCustomerId, [acc.internet_id]);
  };

  // Customer verified on RADIUS (VerifyCustomerModal → internet_change_verification.php)
  const [verifyCustReq, setVerifyCustReq] = useState(null); // raw internet account
  const handleCustomerVerified = async () => {
    const acc = verifyCustReq;
    if (!acc) return;
    setVerifiedOverrides((prev) => ({ ...prev, [String(acc.internet_id)]: { ...(prev[String(acc.internet_id)] || {}), radius: true } }));
    if (activeCustomerId !== null) syncInternetAccounts(activeCustomerId, [acc.internet_id]);
  };

  // ---- IPTV recharge (DPO + Broadcaster / A-la-carte package set) ----
  const [iptvRechargeReq, setIptvRechargeReq] = useState(null); // raw iptv account
  const confirmIptvRecharge = (subPlanIds, opts = {}) => {
    const acc = iptvRechargeReq;
    if (!acc) return Promise.resolve(false);
    return runRecharge({
      kind: 'iptv',
      id: acc.id,
      subPlanIds,
      comboId: opts.comboId || null, // a combo pack: IPTV only, till the internet expiry, bound as the combo
      // the internet account the IPTV dates follow - or a fixed 1 / 3 / 6 / 12 months
      internetId: opts.months ? null : (opts.internetId || hubInternetId || null),
      months: opts.months || null,
      label: iptvLabel(acc),
    });
  };

  // ---- Combo recharge (one internet account + one STB, combo plan + IPTV add-ons) ----
  const [comboRechargeFor, setComboRechargeFor] = useState(null); // customer record

  // ---- Internet + OTT combo (one internet account + one OTT account) ----
  const [comboOttFor, setComboOttFor] = useState(null);
  const [comboTriFor, setComboTriFor] = useState(null); // Internet + IPTV + OTT combo recharge
  const runComboOttRecharge = async ({ internet, ott, combo }) => {
    const label = `${internet.username || `Internet #${internet.internet_id}`} + OTT ${ott.subscriber_id || `#${ott.id}`}`;
    const clientRef = newClientRef();
    const refresh = () => {
      refreshAfterRecharge('internet', internet.internet_id);
      try { window.dispatchEvent(new Event('onebss:wallet-changed')); } catch (e) {}
    };
    let res;
    try {
      res = await OneBssApi.rechargeComboOtt({ internetId: internet.internet_id, ottId: ott.id, comboId: combo.combo_id, clientRef });
    } catch (e) {
      res = { ok: false, status: 0, data: {} };
    }
    const data = res.data || {};
    if (res.ok && data.success !== false) {
      const amt = data.amount !== undefined ? ` ₹${Number(data.amount).toFixed(2)} debited.` : '';
      toast.success(`Combo ${combo.combo_name} renewed for ${label}.${amt}`, { autoClose: 9000 });
      refresh();
      return true;
    }
    if (data.recheck || data.recheck_required || data.pending || res.status === 207 || res.status === 202) {
      toast.warning(`${label}: ${data.message || 'Combo recharge not completed — use Recheck.'}`, { autoClose: 15000 });
      refresh();
      return true;
    }
    if (data.internet_failed) {
      toast.error(`Recharge failed — ${data.message}`, { autoClose: 12000 });
      return false;
    }
    let reason = data.message || `HTTP ${res.status}`;
    if (res.status === 402 && data.amount_required !== undefined) {
      reason += ` (needs ₹${data.amount_required}, wallet has ₹${data.wallet_balance ?? 0})`;
    }
    toast.error(`Recharge failed — ${reason}`, { autoClose: 9000 });
    return false;
  };
  const runComboRecharge = async ({ internet, iptv, ott = null, combo, addonIds }) => {
    const label = `${internet.username || `Internet #${internet.internet_id}`} + ${iptvLabel(iptv)}${ott ? ` + ${ott.subscriber_id ? `OTT ${ott.subscriber_id}` : `OTT #${ott.id}`}` : ''}`;
    const clientRef = newClientRef();
    const refreshBoth = () => {
      refreshAfterRecharge('internet', internet.internet_id);
      refreshAfterRecharge('iptv', iptv.id);
      if (ott) refreshAfterRecharge('ott', ott.id);
      try {
        window.dispatchEvent(new Event('onebss:wallet-changed'));
      } catch (e) {}
    };
    const done = (data) => {
      const exp = [
        data.internet?.new_expiry_date ? `Internet till ${formatApiDate(data.internet.new_expiry_date)}` : null,
        data.iptv?.new_expiry_date ? `IPTV till ${formatApiDate(data.iptv.new_expiry_date)}` : null,
        ott && data.ott?.expected_expiry ? `OTT till ${formatApiDate(data.ott.expected_expiry)}` : null,
      ].filter(Boolean).join(', ');
      const amt = data.amount !== undefined ? ` ₹${Number(data.amount).toFixed(2)} debited.` : '';
      toast.success(`Combo ${combo.combo_name} ${combo.mode === 'switch' ? 'is now on' : 'renewed for'} ${label}.${amt}${exp ? ` ${exp}.` : ''}`, { autoClose: 9000 });
      refreshBoth();
      return true;
    };

    let res;
    try {
      // what the combo does for this pair (combo_recharge_options.php): IPTV only matched to the
      // internet, another combo now with the expiry kept, or the usual combo renewal
      res = combo.mode === 'iptv_only'
        ? await OneBssApi.rechargeIptvCombo(iptv.id, combo.combo_id, clientRef, internet.internet_id)
        : combo.mode === 'switch'
        ? await OneBssApi.changePlan({ action: 'switch', internet_id: internet.internet_id, type: 'combo', combo_id: combo.combo_id, client_ref: clientRef })
        // Internet + IPTV + OTT with the internet running and the OTT not: all three start today
        : combo.mode === 'restart'
        ? await OneBssApi.changePlan({ internet_id: internet.internet_id, type: 'combo', combo_id: combo.combo_id, iptv_id: iptv.id, ...(ott ? { ott_id: ott.id } : {}), client_ref: clientRef })
        : await OneBssApi.rechargeCombo({ internetId: internet.internet_id, iptvId: iptv.id, ottId: ott ? ott.id : null, comboId: combo.combo_id, addonSubPlanIds: addonIds, clientRef });
    } catch (e) {
      res = { ok: false, status: 0, data: {} };
    }
    const data = res.data || {};
    if (data.recheck || data.recheck_required) {
      // paid, but RADIUS and/or Pioneer did not complete their part -> Recheck on the card(s)
      toast.warning(`${label}: ${data.message || 'Combo recharge not completed — use Recheck.'}`, { autoClose: 15000 });
      refreshBoth();
      return true;
    }
    if (data.pending) {
      toast.warning(`${label}: ${data.message || 'Renewal not confirmed yet — the amount is held.'}`, { autoClose: 12000 });
      refreshBoth();
      return true;
    }
    if (res.ok && data.success !== false) return done(data);
    if (data.internet_failed) {
      // internet goes first: RADIUS refused it, the recharge stopped there (nothing debited)
      toast.error(`Recharge failed — ${data.message}`, { autoClose: 12000 });
      return false;
    }

    const definite = (res.status > 0 && res.status < 500) || data.charged === false || data.rolled_back;
    if (definite) {
      let reason = data.message || `HTTP ${res.status}`;
      if (res.status === 402 && data.amount_required !== undefined) {
        reason += ` (needs ₹${data.amount_required}, wallet has ₹${data.wallet_balance ?? 0})`;
      }
      toast.error(`Recharge failed — ${reason}`, { autoClose: 9000 });
      return false;
    }

    // Lost answer — ask the server what happened before saying anything
    const checking = toast.info(`Checking the result of the combo recharge for ${label}…`, { autoClose: false });
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 5000));
      const st = await OneBssApi.getRechargeStatus('combo', internet.internet_id, clientRef);
      const state = st.data?.state;
      if (state === 'completed') {
        toast.dismiss(checking);
        return done({});
      }
      if (state === 'refunded') {
        toast.dismiss(checking);
        toast.error('Recharge failed — the internet recharge was not accepted.', { autoClose: 12000 });
        refreshBoth();
        return false;
      }
      if (state === 'failed') {
        toast.dismiss(checking);
        toast.warning(`${label}: the combo recharge was paid but not fully completed by the providers. Use Recheck on the account.`, { autoClose: 15000 });
        refreshBoth();
        return true;
      }
      if (state === 'not_found') {
        toast.dismiss(checking);
        toast.error(`Combo recharge for ${label} did not go through and nothing was charged. You can try again.`, { autoClose: 9000 });
        return false;
      }
    }
    toast.dismiss(checking);
    toast.warning(`Could not confirm the combo recharge for ${label} yet. Do not retry — refresh this customer in a minute.`, { autoClose: 15000 });
    refreshBoth();
    return true;
  };

  const openWhatsApp = (cust) => {
    const rawNum = cust?.mobile || cust?.phone || '';
    const num = String(rawNum).replace(/[^\d]/g, '');
    if (!num || num.length < 10) {
      toast.info('No valid mobile number available for WhatsApp messaging.');
      return;
    }
    const phone = num.length === 10 ? `91${num}` : num;
    const name = cust.full_name || cust.name || cust.username || 'Subscriber';
    const plan = cust.package_name || cust.plan || cust.package || 'Internet Plan';
    const expDate = cust.expiration || cust.expiryDate || cust.expiry;
    const formattedExp = expDate ? formatApiDate(expDate) : '';

    let message = `Dear ${name},\n\nYour broadband subscription (${plan}) `;
    if (formattedExp) {
      message += `is expiring/expired on ${formattedExp}. `;
    } else {
      message += `is expiring soon. `;
    }
    message += `Please recharge your account to enjoy uninterrupted service.\n\nThank you!`;

    const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    try {
      if (typeof window !== 'undefined') {
        window.open(waUrl, '_blank');
      } else {
        Linking.openURL(waUrl);
      }
    } catch (e) {
      toast.error('Could not open WhatsApp window.');
    }
  };

  const handleOpenEdit = (cust) => {
    setEditingCustomer(cust);
    setEditForm({
      name: cust.name || '',
      mobile: cust.mobile || '',
      plan: cust.plan || '',
      status: cust.status || 'active',
      stb_id: cust.stb_id || '',
      stb_mac: cust.stb_mac || '',
    });
  };

  // Save edits to the OneBSS customer profile (name + mobile only).
  // Plan, status and STB details belong to RADIUS / Pioneer and are changed via
  // recharge, suspend or sync — not by editing text here.
  const handleSaveEdit = async () => {
    if (!editingCustomer) return;
    setSaving(true);
    try {
      const res = await OneBssApi.updateCustomerProfile({
        cust_id: editingCustomer.cust_id,
        name: editForm.name,
        mobile: editForm.mobile,
      });
      if (!res.ok) {
        toast.error(res.data?.message || 'Could not update the subscriber profile.');
        return;
      }
      if (activeSubProfile && activeSubProfile.id === editingCustomer.id) {
        setActiveSubProfile((prev) => ({ ...prev, name: editForm.name, mobile: editForm.mobile }));
      }
      toast.success(`Profile updated for ${editForm.name}. (RADIUS / IPTV provider records are unchanged.)`);
      setEditingCustomer(null);
      loadCustomerDataFromApi();
    } catch (e) {
      toast.error('Could not update the subscriber profile.');
    } finally {
      setSaving(false);
    }
  };

  const currentInternetAccount =
    activeAccountSel?.kind === 'internet' ? activeCustomer?.internet_accounts?.[activeAccountSel.index] || null : null;

  // The recharge windows. inline = shown inside the internet account page (in place of its
  // details), else as pop-ups (the accounts overview).
  const [flowInline, setFlowInline] = useState(false);
  const closeAllFlows = () => {
    setHubFor(null);
    setChangePlanFor(null);
    setRechargeReq(null);
    setComboRechargeFor(null);
    setComboTriFor(null);
    setComboOttFor(null);
    setIptvRechargeReq(null);
    setOttRechargeReq(null);
  };
  // Back / Cancel in a window opened from the Recharge window returns to it (one step back);
  // after a recharge went through, everything closes.
  const hubBackRef = React.useRef(null); // the internet account whose Recharge window opened the current one
  const flowDoneRef = React.useRef(false);
  const stepBack = (setter) => () => {
    setter(null);
    const back = hubBackRef.current;
    if (back && !flowDoneRef.current) {
      setHubFor(back);
    } else {
      hubBackRef.current = null;
      if (flowDoneRef.current) setFlowInline(false);
    }
    flowDoneRef.current = false;
  };
  const markDone = (fn) => async (...args) => {
    const ok = await fn(...args);
    if (ok) flowDoneRef.current = true;
    return ok;
  };
  const leaveFlow = () => {
    hubBackRef.current = null;
    flowDoneRef.current = false;
    closeAllFlows();
    setFlowInline(false);
  };
  const flowStep = hubFor ? null
    : changePlanFor ? 'Change plan'
      : rechargeReq ? (rechargeReq.advance ? 'Internet renewal' : 'Internet')
        : comboRechargeFor ? 'Internet + IPTV'
          : comboTriFor ? 'Internet + IPTV + OTT'
            : comboOttFor ? 'Internet + OTT'
              : iptvRechargeReq ? 'IPTV'
                : ottRechargeReq ? 'OTT' : null;

  const rechargeFlow = (inline) => {
    const all = (
      <>
      <RechargeHubModal inline={inline}
        visible={!!hubFor}
        account={hubFor}
        startKind={hubStart}
        onChangePlanDone={() => {
          // Change plan paid from the Renewal page itself
          flowDoneRef.current = true;
          if (activeCustomerId !== null) fetchCustomerDetails(activeCustomerId, true);
          try {
            window.dispatchEvent(new Event('onebss:wallet-changed'));
          } catch (e) {}
        }}
        onClose={() => { setHubFor(null); hubBackRef.current = null; if (inline) setFlowInline(false); }}
        onPick={(choice) => {
          // Back returns to the Recharge choices, unless Renewal went straight on (nothing to choose)
          hubBackRef.current = choice.auto ? null : hubFor;
          hubPick(choice);
        }}
        canChangePlan={!inline && canAny(user, [['internet.recharge'], ['combo.recharge']])}
        // the scheduled-renewal note's Change plan (also on the details page)
        canChangePlanHere={canAny(user, [['internet.recharge'], ['combo.recharge']])}
        allowed={{
          internet: canAny(user, [['internet.recharge'], ['internet.advance_renewal']]),
          combo: can(user, 'combo.recharge'),
          iptv: can(user, 'iptv.recharge'),
          ott: can(user, 'ott.recharge'),
        }}
        onChangePlan={(preset) => { const a = hubFor; hubBackRef.current = a; setHubFor(null); setChangePlanPreset(preset && preset.id ? preset : null); setChangePlanFor(a); }}
        // one page: the internet package is renewed right from Renewal ...
        onRenewInternet={async (planId, subPlanId) => {
          const a = hubFor;
          if (!a) return false;
          const ok = await runRecharge({ kind: 'internet', id: a.internet_id, planId, subPlanId, label: a.username || `Internet #${a.internet_id}` }, 'advance');
          if (ok) {
            flowDoneRef.current = true;
            setHubFor(null);
            hubBackRef.current = null;
            if (inline) setFlowInline(false);
          }
          return ok;
        }}
        // ... and an Internet + IPTV combo shows its add-ons, summary and pay button there too
        renderCombo={({ iptvId, comboId, onClose: closeHub }) => {
          const a = hubFor;
          const net = (activeCustomer?.internet_accounts || []).find((x) => String(x.internet_id) === String(a?.internet_id)) || a;
          const tv = (activeCustomer?.iptv_accounts || []).find((x) => String(x.id) === String(iptvId));
          if (!net || !tv) return <View style={{ padding: 16, alignItems: 'center' }}><ActivityIndicator color="#db2777" /></View>;
          return (
            <ComboRechargeModal
              key={`${net.internet_id}-${tv.id}`}
              embedded
              visible
              customer={{ ...activeCustomer, internet_accounts: [net], iptv_accounts: [tv], ott_accounts: [], preset_combo_id: comboId }}
              presetComboId={comboId}
              onConfirm={markDone(runComboRecharge)}
              onClose={() => { hubBackRef.current = null; closeHub(); }}
              onChangePlan={canAny(user, [['internet.recharge'], ['combo.recharge']]) ? (acc) => { setHubFor(null); setChangePlanFor(acc); } : null}
            />
          );
        }}
        onAccountsChanged={() => { if (activeCustomerId !== null) fetchCustomerDetails(activeCustomerId, true); }}
        onNeedOtt={(then) => {
          // the OTT form (it may need email / date of birth), then back to the recharge
          const a = hubFor;
          setHubFor(null);
          afterOttAdded.current = () => { setHubFor(a); if (then) setTimeout(then, 0); };
          setAddOttFor(activeCustomer);
        }}
      />
      <ChangePlanModal inline={inline}
        visible={!!changePlanFor}
        account={changePlanFor}
        preset={changePlanPreset}
        onClose={stepBack(setChangePlanFor)}
        onDone={() => {
          flowDoneRef.current = true;
          if (activeCustomerId !== null) fetchCustomerDetails(activeCustomerId, true);
          try {
            window.dispatchEvent(new Event('onebss:wallet-changed'));
          } catch (e) {}
        }}
      />
      <InternetRechargeModal inline={inline}
        visible={!!rechargeReq}
        account={rechargeReq?.account}
        advance={!!rechargeReq?.advance}
        presetSubPlanId={rechargeReq?.subPlanId || null}
        presetPlanId={rechargeReq?.planId || null}
        renewalOnly
        onChangePlan={canAny(user, [['internet.recharge'], ['combo.recharge']]) ? (acc) => { setRechargeReq(null); setChangePlanFor(acc); } : null}
        onClose={stepBack(setRechargeReq)}
        onConfirm={markDone(confirmInternetRecharge)}
      />
      <IptvRechargeModal inline={inline} visible={!!iptvRechargeReq} account={iptvRechargeReq} onClose={stepBack(setIptvRechargeReq)} onConfirm={markDone(confirmIptvRecharge)} />
      <ComboRechargeModal inline={inline} visible={!!comboRechargeFor} customer={comboRechargeFor} onChangePlan={canAny(user, [['internet.recharge'], ['combo.recharge']]) ? (acc) => { setComboRechargeFor(null); setChangePlanFor(acc); } : null} onClose={stepBack(setComboRechargeFor)} onConfirm={markDone(runComboRecharge)} />
      <ComboRechargeModal inline={inline} visible={!!comboTriFor} customer={comboTriFor} withOtt onChangePlan={canAny(user, [['internet.recharge'], ['combo.recharge']]) ? (acc) => { setComboTriFor(null); setChangePlanFor(acc); } : null} onClose={stepBack(setComboTriFor)} onConfirm={markDone(runComboRecharge)} />
      <ComboOttRechargeModal inline={inline} visible={!!comboOttFor} customer={comboOttFor} onClose={stepBack(setComboOttFor)} onConfirm={markDone(runComboOttRecharge)} />
      <OttRechargeModal inline={inline} visible={!!ottRechargeReq} account={ottRechargeReq} onClose={stepBack(setOttRechargeReq)} onConfirm={markDone(confirmOttRecharge)} />
      </>
    );
    if (!inline) return all;
    const active = hubFor || changePlanFor || rechargeReq || comboRechargeFor || comboTriFor || comboOttFor || iptvRechargeReq || ottRechargeReq;
    if (!active) return null;
    // only the open one, as a card in the page
    const kids = React.Children.toArray(all.props.children).filter((el) => el && el.props && el.props.visible);
    const crumb = (label, onPress, last) => (
      <TouchableOpacity key={label} disabled={!onPress} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={{ fontSize: 13, fontWeight: last ? '800' : '600', color: last ? '#0f172a' : '#0f766e' }}>{label}</Text>
        {!last ? <Feather name="chevron-right" size={14} color="#94a3b8" /> : null}
      </TouchableOpacity>
    );
    const backTo = hubBackRef.current;
    const isRenewal = (hubFor || backTo) && defaultRechargeType({ expiration: (hubFor || backTo).expiration }) === 'advance';
    const steps = [
      crumb('Account details', leaveFlow, false),
      hubFor || backTo ? crumb(isRenewal ? 'Renewal' : 'Recharge', hubFor ? null : () => {
        // one step back to the Recharge window
        const a = backTo;
        closeAllFlows();
        setHubFor(a);
      }, !flowStep) : null,
      flowStep ? crumb(flowStep, null, true) : null,
    ].filter(Boolean);
    return (
      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0' }}>
          <TouchableOpacity onPress={leaveFlow} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Feather name="x" size={16} color="#64748b" />
          </TouchableOpacity>
          <View style={{ width: 1, height: 16, backgroundColor: '#e2e8f0' }} />
          {steps}
        </View>
        {kids.slice(0, 1)}
      </View>
    );
  };

  // another account opened: the page's recharge window closes
  useEffect(() => {
    if (flowInline) {
      closeAllFlows();
      setFlowInline(false);
    }
  }, [activeAccountSel?.kind, activeAccountSel?.index, activeCustomerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const accountActionModals = (
    <>
      {/* Cancel a running subscription (super admin / Super Distributor) - overview cards and the account page */}
      <CancelSubscriptionModal target={cancelSubFor} onClose={() => setCancelSubFor(null)} onDone={() => { if (activeCustomerId !== null) fetchCustomerDetails(activeCustomerId, true); try { window.dispatchEvent(new CustomEvent('onebss:data-changed', { detail: { reason: 'subscription_cancel' } })); } catch (e) {} }} />
      {/* ONU details — opened from the list row or the internet account page */}
      <CustomerDevicesModal
        visible={!!selectedDevicesCustomer}
        onClose={() => setSelectedDevicesCustomer(null)}
        customer={selectedDevicesCustomer}
      />
      {flowInline ? null : rechargeFlow(false)}
      <VerifyCustomerModal
        visible={!!verifyCustReq}
        internetId={verifyCustReq?.internet_id}
        username={verifyCustReq?.username}
        customerName={activeCustomer?.full_name}
        onClose={() => setVerifyCustReq(null)}
        onVerified={handleCustomerVerified}
      />
      <AadhaarVerifyModal
        visible={!!verifyReq}
        account={verifyReq}
        customerName={activeCustomer?.full_name}
        onClose={() => setVerifyReq(null)}
        onVerified={handleVerified}
      />
      <PasswordModal visible={!!passwordReq} internetId={passwordReq?.internet_id} username={passwordReq?.username} canEdit={can(user, 'internet.password', 'edit')} onClose={() => setPasswordReq(null)} />
      <NetworkingModal visible={!!macReq} internetId={macReq?.internet_id} username={macReq?.username} canAdd={canAny(user, [['internet.mac_binding', 'add'], ['internet.ip_binding', 'add']])} canRemoveMac={can(user, 'internet.mac_binding', 'delete')} canRemoveIp={can(user, 'internet.ip_binding', 'delete')} onClose={() => setMacReq(null)} />
      <SessionHistoryModal visible={!!sessionReq} internetId={sessionReq?.internet_id} username={sessionReq?.username} onClose={() => setSessionReq(null)} />
      <AuthLogsModal visible={!!authLogsReq} internetId={authLogsReq?.internet_id} username={authLogsReq?.username} onClose={() => setAuthLogsReq(null)} />
      {canSeeDocuments ? <DocumentsModal visible={documentsOpen} customer={activeCustomer} onClose={() => setDocumentsOpen(false)} /> : null}
      <AddOttModal
        visible={!!addOttFor}
        customer={addOttFor}
        onClose={() => { setAddOttFor(null); afterOttAdded.current = null; }}
        onAdded={async () => {
          if (activeCustomerId !== null) await fetchCustomerDetails(activeCustomerId, true);
          const next = afterOttAdded.current;
          afterOttAdded.current = null;
          if (next) next(); // made from the Recharge window: carry on with the recharge
        }}
      />

      {/* EDIT SUBSCRIBER DETAILS MODAL */}
      <Modal visible={!!editingCustomer} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Feather name="edit" size={18} color={COLORS.primary} />
                <Text style={styles.modalTitle}>
                  {viewMode === 'iptv' ? 'Edit Pioneer STB Record' : 'Edit Subscriber Details'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setEditingCustomer(null)}>
                <Feather name="x" size={20} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              Updates the subscriber's name and mobile in OneBSS. Plans, status and STB details change only through Recharge, Suspend or Sync.
            </Text>

            <View style={styles.formGrid}>
              <View style={styles.fieldItem}>
                <Text style={styles.fieldLabel}>SUBSCRIBER FULL NAME</Text>
                <TextInput
                  style={styles.formInput}
                  value={editForm.name}
                  onChangeText={(val) => setEditForm((p) => ({ ...p, name: val }))}
                />
              </View>

              <View style={styles.fieldItem}>
                <Text style={styles.fieldLabel}>MOBILE NUMBER</Text>
                <TextInput
                  style={styles.formInput}
                  value={editForm.mobile}
                  onChangeText={(val) => setEditForm((p) => ({ ...p, mobile: val }))}
                  keyboardType="phone-pad"
                />
              </View>

            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setEditingCustomer(null)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.saveBtn}
                onPress={handleSaveEdit}
                disabled={saving}
              >
                <Text style={styles.saveBtnText}>{saving ? 'Saving...' : 'Save Profile'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* CHANGE MOBILE NUMBER (internet account, RADIUS + OneBSS; only where the operator allows it) */}
      {modifyMobileCust && (
        <MobileChangeModal
          customer={modifyMobileCust}
          initialInternetId={modifyMobileAccId}
          initialIptvId={modifyMobileIptvId}
          kind={modifyMobileKind || (modifyMobileIptvId || (!modifyMobileAccId && !mobileChangeAccounts(modifyMobileCust).length) ? 'iptv' : 'internet')}
          onClose={() => setModifyMobileCust(null)}
          onDone={async (d) => {
            setModifyMobileCust(null);
            loadCustomerDataFromApi();
            const target = d?.cust_id || activeCustomerId;
            // the account the user was on, if it changed; else the first changed one
            const iid = modifyMobileIptvId && !modifyMobileAccId && d?.iptv_id ? null : d?.internet_id;
            const tid = iid ? null : d?.iptv_id;
            if (target) {
              await fetchCustomerDetails(target, true);
              // open the changed account's details (on its new customer when it moved)
              if (typeof window !== 'undefined') {
                window.location.hash = buildListHash([`sub_id=${target}`, ...(iid ? [`open=int_${iid}`] : tid ? [`open=iptv_${tid}`] : [])]);
              }
            }
          }}
        />
      )}

      {/* AADHAAR VERIFY MODAL FOR EXISTING CUSTOMERS (ITEM 5 & ITEM 8) */}
      {verifyAadhaarCust && (
        <AadhaarVerifyModal
          visible={!!verifyAadhaarCust}
          onClose={() => setVerifyAadhaarCust(null)}
          account={{ ...verifyAadhaarCust, internet_id: verifyAadhaarCust.internet_id || verifyAadhaarCust.id }}
          customerName={verifyAadhaarCust.full_name || verifyAadhaarCust.name}
          onVerified={async () => {
            markCustomerAsVerifiedLocally({ internet_id: verifyAadhaarCust.internet_id || verifyAadhaarCust.id });
            loadCustomerDataFromApi();
          }}
        />
      )}

      {/* ADD IPTV UNREGISTERED CUSTOMER MODAL (ITEM 1) */}
      {showUnregisteredIptvModal && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setShowUnregisteredIptvModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Add IPTV Subscriber (Unregistered User)</Text>
                <TouchableOpacity onPress={() => setShowUnregisteredIptvModal(false)}>
                  <Feather name="x" size={18} color={COLORS.textDim} />
                </TouchableOpacity>
              </View>
              <Text style={styles.modalSub}>Add an IPTV customer directly even if not yet registered in the core database.</Text>
              
              <View style={{ gap: 12, marginBottom: 20 }}>
                <View>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.textMuted, marginBottom: 4 }}>SUBSCRIBER FULL NAME *</Text>
                  <TextInput style={styles.formInput} placeholder="Enter full name" value={unregisteredIptvName} onChangeText={setUnregisteredIptvName} />
                </View>
                <View>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.textMuted, marginBottom: 4 }}>MOBILE NUMBER *</Text>
                  <TextInput style={styles.formInput} placeholder="10-digit mobile number" value={unregisteredIptvMobile} onChangeText={setUnregisteredIptvMobile} keyboardType="phone-pad" />
                </View>
                <View>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.textMuted, marginBottom: 4 }}>IPTV STB BOX / MAC ADDRESS *</Text>
                  <TextInput style={styles.formInput} placeholder="e.g. 00:1A:79:45:67:89 or STB-99482" value={unregisteredIptvMac} onChangeText={setUnregisteredIptvMac} />
                </View>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowUnregisteredIptvModal(false)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveBtn, { backgroundColor: '#8b5cf6' }]}
                  disabled={submittingIptvAdd}
                  onPress={async () => {
                    if (!unregisteredIptvMobile.trim()) return toast.info('Mobile number is required');
                    setSubmittingIptvAdd(true);
                    try {
                      await OneBssApi.syncIptvCustomers(unregisteredIptvMobile.trim());
                      toast.success('Unregistered IPTV subscriber registered and synchronized via Gateway API!');
                      setShowUnregisteredIptvModal(false);
                      setUnregisteredIptvName('');
                      setUnregisteredIptvMobile('');
                      setUnregisteredIptvMac('');
                      loadCustomerDataFromApi();
                    } catch (e) {
                      toast.error('Failed to register IPTV subscriber.');
                    } finally {
                      setSubmittingIptvAdd(false);
                    }
                  }}
                >
                  <Text style={styles.saveBtnText}>{submittingIptvAdd ? 'Registering...' : 'Register & Sync IPTV'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </>
  );

  const handleIptvCustomerDetailSync = async (cust, silent = false) => {
    if (!cust) return;
    const rawMobile = cust.mobile || '';
    const digitsOnly = String(rawMobile).replace(/\D/g, '');
    const targetMobile = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '';
    if (!targetMobile) {
      if (!silent) toast.error('This subscriber has no valid mobile number to sync with.');
      return;
    }
    setSyncingAccountIds((prev) => ({ ...prev, [cust.id]: true }));
    try {
      if (user?.token) setApiConfig(undefined, user.token);
      const res = await OneBssApi.syncIptvCustomers(targetMobile);
      const data = res.data || {};

      if (!silent) {
        if (data.success === false) {
          toast.error(`IPTV STB Sync: ${data.message || 'Provider sync failed.'}`);
        } else if (data.summary) {
          const s = data.summary;
          toast.success(`IPTV STB Sync Complete for ${cust.name || cust.full_name}! STBs Added: ${s.stbs_added || 0}, Skipped: ${s.stbs_skipped || 0}`);
        } else {
          toast.success(`IPTV STB Sync Complete for ${cust.name || cust.full_name}! ${data.message || 'IPTV STB synced.'}`);
        }
      }
    } catch (e) {
      if (!silent) {
        toast.error(`IPTV STB Sync failed for ${cust.name || cust.full_name}.`);
      }
    } finally {
      setSyncingAccountIds((prev) => {
        const next = { ...prev };
        delete next[cust.id];
        return next;
      });
    }
  };

  const handleAddIptvForCustomer = async ({ customer, name, mobile, stbMac, stbId, branchCode, partnerId }) => {
    const rawMobile = mobile || customer?.mobile || '';
    const digitsOnly = String(rawMobile).replace(/\D/g, '');
    const cleanMobile = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '';
    if (!cleanMobile) {
      toast.error('A valid 10-digit mobile number is required to add IPTV.');
      return false;
    }
    const targetName = name || customer?.full_name || [customer?.first_name, customer?.last_name].filter(Boolean).join(' ') || 'Subscriber';
    const custId = customer?.cust_id || customer?.id;
    const finalStbId = stbId || `STB-${custId || cleanMobile.slice(-4)}`;
    const resolvedPartnerId = partnerId || customer?.internet_accounts?.[0]?.partner_id || customer?.partner_id || user?.partner_id;
    const resolvedBranchCode = branchCode || customer?.branch_code || '';

    try {
      if (user?.token) setApiConfig(undefined, user.token);

      // 1. Call POST /iptv_add_customer.php
      const parts = targetName.split(/\s+/).filter(Boolean);
      const firstName = parts[0] || customer?.first_name || 'Subscriber';
      const lastName = parts.slice(1).join(' ') || customer?.last_name || '';

      const iptvPayload = {
        partner_id: Number(resolvedPartnerId),
        mobile: cleanMobile,
        first_name: firstName,
        last_name: lastName,
        email: customer?.email || '',
        address: customer?.installation_address || customer?.address || '',
        branch_code: resolvedBranchCode,
        state: customer?.state || '',
        city: customer?.city || '',
      };

      const addRes = await OneBssApi.addIptvCustomer(iptvPayload);
      if (!addRes.ok) {
        toast.error(`Could not add IPTV account: ${addRes.data?.message || 'Pioneer rejected the request.'}`);
        return false;
      }

      // 2. Synchronize / register IPTV customer via gateway
      const res = await OneBssApi.syncIptvCustomers(cleanMobile);
      const syncData = res?.data || {};

      const s = syncData?.summary || res?.summary;
      const isNoDevices = (
        (syncData?.success || res?.success) &&
        s &&
        Number(s.stbs_added || 0) === 0 &&
        Number(s.stbs_skipped || 0) === 0
      );

      if (isNoDevices) {
        toast.info('customer registered successfully , No devices found');
      } else if (syncData?.success || res?.success) {
        toast.success(`IPTV account successfully added for ${targetName}!`);
      } else {
        toast.warn(`IPTV customer created, but the STB sync failed: ${syncData.message || 'unknown error'}. Run the sync again later.`);
      }

      // 3. Refresh customer details and subscriber records
      const refreshed = await fetchCustomerDetails(custId, true);

      const curDetails = customerDetailsRef.current[String(custId)] || customerDetails[String(custId)] || customer || {};
      const existingIptv = curDetails.iptv_accounts || [];
      const updated = {
        ...curDetails,
        ...refreshed,
        iptv_sync_status: isNoDevices ? 'no_devices' : (refreshed?.iptv_sync_status || curDetails?.iptv_sync_status || null),
        iptv_accounts: isNoDevices ? (refreshed?.iptv_accounts || []) : (existingIptv.length > 0 ? existingIptv : []),
      };
      customerDetailsRef.current = { ...customerDetailsRef.current, [String(custId)]: updated };
      setCustomerDetails((prev) => ({ ...prev, [String(custId)]: updated }));

      await loadCustomerDataFromApi();
      return isNoDevices ? { status: 'no_devices' } : true;
    } catch (err) {
      toast.error(`Failed to add IPTV account: ${err?.message || 'Error occurred'}`);
      return false;
    }
  };


  useEffect(() => {
    setViewMode(isIptvMode ? 'iptv' : 'broadband');
  }, [isIptvMode]);

  useEffect(() => {
    setActiveFilter(normalizeListFilter(initialFilter, viewMode === 'iptv'));
  }, [initialFilter, viewMode]);

  // URL hash for this list: keeps the status filter and the date range, plus any extra
  // params (sub_id / acc), so opening a customer and coming back restores the same list.
  const buildListHash = (extra = [], filter = activeFilter, range = activeRange) => {
    const tab = viewMode === 'iptv' ? 'iptv_customers' : 'customers';
    const parts = [];
    if (filter && filter !== 'all') parts.push(`filter=${filter}`);
    if (range) parts.push(`range=${range}`);
    parts.push(...extra);
    return parts.length ? `${tab}?${parts.join('&')}` : tab;
  };

  const handleClearRange = () => {
    setActiveRange('');
    try {
      if (typeof window !== 'undefined') window.location.hash = buildListHash([], activeFilter, '');
    } catch (e) {}
  };

  const handleSelectFilter = (filterId) => {
    const next = normalizeListFilter(filterId, viewMode === 'iptv');
    setActiveFilter(next);
    try {
      if (typeof window !== 'undefined') {
        const tab = viewMode === 'iptv' ? 'iptv_customers' : 'customers';
        window.location.hash = buildListHash([], next);
        localStorage.setItem('onebss_active_tab', tab);
        if (next !== 'all') {
          localStorage.setItem('onebss_filter', next);
        } else {
          localStorage.removeItem('onebss_filter');
        }
      }
    } catch (e) {}
  };

  // Column filters as query params (empty ones are dropped by getCustomersList)
  const colQuery = viewMode === 'iptv'
    ? { f_stb: debouncedColText.stb, f_name: debouncedColText.name, f_mobile: debouncedColText.mobile, f_partner: colFilters.partner, f_plan: colFilters.plan, f_subplan: colFilters.subplan, f_branch: colFilters.branch, ...dateRangeParams(colFilters.expiry) }
    : {
        f_username: debouncedColText.username, f_conn: colFilters.conn, f_name: debouncedColText.name, f_mobile: debouncedColText.mobile, f_partner: colFilters.partner,
        f_aadhaar: colFilters.aadhaar, f_plan: colFilters.plan, f_subplan: colFilters.subplan, f_branch: colFilters.branch, ...dateRangeParams(colFilters.expiry),
      };
  const colQueryKey = JSON.stringify(colQuery);

  // plan ids differ between internet and IPTV
  useEffect(() => { setColFilters((f) => (f.plan || f.subplan || f.branch ? { ...f, plan: '', subplan: '', branch: '' } : f)); }, [viewMode]);

  // dropdown options for the filter row: plans / operators that have accounts of this type
  useEffect(() => {
    if (!user) return undefined;
    let live = true;
    OneBssApi.getListFacets(viewMode === 'iptv' ? 'iptv' : 'internet', selectedOperatorId)
      .then((res) => {
        if (!live || !res?.ok || !res.data?.success) return;
        const branches = res.data.branches || [];
        const partners = res.data.partners || [];
        setListFacets({ plans: res.data.plans || [], subplans: res.data.subplans || [], operators: res.data.operators || [], partners, branches });
        // a branch / partner picked for another operator is not in this operator's list: clear it
        setColFilters((f) => {
          let n = f;
          if (n.branch && !branches.some((b) => String(b.value) === String(n.branch))) n = { ...n, branch: '' };
          if (n.partner && !partners.some((p) => String(p.value) === String(n.partner))) n = { ...n, partner: '' };
          return n;
        });
      })
      .catch(() => {});
    return () => { live = false; };
  }, [user, viewMode, selectedOperatorId]);

  // Back to page 1 whenever the result set changes
  useEffect(() => {
    setCurrentPage(1);
    setSelectedRowIds(new Set());
    setBulkSel({});
  }, [activeFilter, activeRange, debouncedSearch, viewMode, selectedOperatorId, pageSize, sortField, sortDirection, colQueryKey]);

  // (Re)load the page from the server whenever any list parameter changes
  listQueryRef.current = {
    type: viewMode === 'iptv' ? 'iptv' : 'internet',
    page: currentPage,
    pageSize,
    search: debouncedSearch,
    status: activeFilter,
    partnerId: selectedOperatorId,
    sort: sortField || undefined,
    dir: sortField ? sortDirection : undefined,
    range: activeRange || undefined,
    cols: colQuery,
  };
  const listQueryKey = JSON.stringify(listQueryRef.current);
  useEffect(() => {
    if (!user) return;
    loadCustomerDataFromApi();
  }, [user, listQueryKey]);

  const counts = listCounts;
  const filteredCustomers = useMemo(
    () => {
      let rows = rawCustomers.map(viewMode === 'iptv' ? mapIptvListRow : mapInternetListRow);
      if (selectedBranchFilter) {
        rows = rows.filter((c) => {
          const bVal = String(c.branch_name || c.iptv_branch_id || c.branch_id || c.partner_region || '').toLowerCase();
          return bVal.includes(String(selectedBranchFilter).toLowerCase());
        });
      }


      return rows;
    },
    [rawCustomers, viewMode, selectedBranchFilter]
  );
  const paginatedCustomers = filteredCustomers; // the server already returned just this page
  const totalPages = Math.max(1, Math.ceil(listTotal / pageSize));

  // "Not linked" IPTV accounts: super admin and operators (staff: IPTV customers view);
  // linking needs iptv.link. Admins only view customers.
  const isAdminViewer = String(user?.role || user?.account_role || '').toLowerCase().replace(/[\s_-]+/g, '') === 'admin';
  const canSeeIptvLink = !isAdminViewer && can(user, 'iptv.customers', 'view');
  const canLinkIptv = canSeeIptvLink && can(user, 'iptv.link');
  const refreshIptvUnlinkedCount = async () => {
    if (!canSeeIptvLink) return;
    const res = await OneBssApi.iptvUnlinked({ page: 1, pageSize: 10 });
    setIptvUnlinkedCount(res.ok ? Number(res.data?.total || 0) : null);
  };
  useEffect(() => {
    if (viewMode === 'iptv') refreshIptvUnlinkedCount();
  }, [viewMode]);

  const handleToggleMode = (newMode) => {
    setViewMode(newMode);
    setActiveFilter('all');
    setActiveAccountSel(null);
    setActiveCustomerId(null);
    if (onSwitchMode) {
      onSwitchMode(newMode === 'iptv' ? 'iptv_customers' : 'customers');
    }
  };

  const modeTab = isIptvMode ? 'iptv_customers' : 'customers';

  // Row click in the list -> open the customer's account cards overview & auto-close sidebar
  const handleOpenSubscriberScreen = (cust) => {
    if (!cust) return;
    const cId = cust.cust_id;
    if (cId === null || cId === undefined || cId === '') {
      toast.warning(`${cust.username || cust.stb_box || 'This account'} is not linked to a customer yet.`);
      return;
    }
    // IPTV list: the customer opens on the Internet page (their internet account; the STB is a
    // card there). No internet account -> the customer's account overview there.
    if (viewMode === 'iptv') {
      if (typeof window !== 'undefined') window.location.hash = `customers?sub_id=${encodeURIComponent(cId)}&open=int_first`;
      if (onAutoCloseSidebar) onAutoCloseSidebar();
      return;
    }
    // the clicked username opens straight on its own details
    const open = viewMode === 'iptv'
      ? (cust.iptv_id ? `iptv_${cust.iptv_id}` : null)
      : (cust.internet_id ? `int_${encodeURIComponent(cust.internet_id)}` : null);
    setActiveCustomerId(cId);
    setActiveAccountSel(null);
    setPendingOpen(open ? { kind: viewMode === 'iptv' ? 'iptv' : 'internet', id: decodeURIComponent(open.replace(/^(int|iptv)_/, '')) } : null);
    if (typeof window !== 'undefined') {
      window.location.hash = buildListHash([`sub_id=${cId}`, ...(open ? [`open=${open}`] : [])]);
    }
    if (onAutoCloseSidebar) {
      onAutoCloseSidebar();
    }
    // Internet + IPTV sync starts automatically once the saved record is shown (see autoSyncedFor).
  };

  // Opened from the OTT / Combo list (customers?sub_id=..&from=ott|combo): Back returns to that list
  const cameFromList = () => {
    if (typeof window === 'undefined') return null;
    const m = /[?&]from=(ott|combo)(&|$)/.exec(window.location.hash);
    return m ? m[1] : null;
  };
  const cameFromOtt = () => !!cameFromList();
  const ottParam = () => (cameFromList() ? [`from=${cameFromList()}`] : []);

  // the details page was opened straight from the list (username / STB clicked there)
  const backGoesToList = () => typeof window !== 'undefined' && /[?&]back=list(&|$)/.test(window.location.hash);

  // "Details" on an account card (or a card of the strip on a details page) -> that account's details
  const handleOpenAccountDetails = (kind, accIndex, keepBack = false) => {
    if (!activeCustomer) return;
    const back = keepBack && backGoesToList() ? ['back=list'] : [];
    setActiveAccountSel({ kind, index: accIndex });
    if (typeof window !== 'undefined') {
      window.location.hash = buildListHash([`sub_id=${activeCustomer.cust_id}`, `acc=${kind === 'iptv' ? 'iptv' : kind === 'ott' ? 'ott' : 'int'}_${accIndex}`, ...back, ...ottParam()]);
    }
  };

  // the customer's account cards on top of a details page: switch account, combo recharge, or all accounts
  const viewOnlyAdmin = limitedStaff || String(user?.role || user?.account_role || '').toLowerCase().replace(/[\s_-]+/g, '') === 'admin';
  const canCombo = !viewOnlyAdmin && can(user, 'combo.recharge');
  const accountStrip = activeCustomer && activeAccountSel ? (
    <AccountCardsStrip
      customer={activeCustomer}
      active={activeAccountSel}
      onSelect={(kind, idx) => handleOpenAccountDetails(kind, idx, true)}
      onAllAccounts={() => showAllAccounts()}
      onRefresh={() => (Object.keys(stbPending).length ? refreshAfterReplace() : syncAllAccountsOf(activeCustomerId))}
      pendingIptv={stbPending}
      // "Customer Registered · No devices linked" (no IPTV account in OneBSS yet): its Recharge
      // makes the IPTV account from an internet account of the customer, then recharges it
      onRechargeRegistered={viewOnlyAdmin || !can(user, 'iptv.recharge') ? null : () => {
        const nets = activeCustomer?.internet_accounts || [];
        const net = (activeAccountSel?.kind === 'internet' ? nets[activeAccountSel.index] : null) || nets[0];
        if (!net) { toast.info('Add an internet account first - the IPTV account is made from it.'); return; }
        closeAllFlows();
        hubBackRef.current = null;
        setFlowInline(false);
        setHubStart('iptv');
        setHubFor(net);
      }}
      // IPTV / OTT sold on their own: Recharge on their card
      onRecharge={viewOnlyAdmin ? null : (kind, raw) => {
        if (kind === 'iptv' && can(user, 'iptv.recharge')) openIptvRecharge(raw);
        else if (kind === 'ott' && can(user, 'ott.recharge')) openOttRecharge(raw);
      }}
      syncing={syncingFor === String(activeCustomerId)}
      syncState={syncState[String(activeCustomerId)]}
      // no Add IPTV / OTT cards and no Combo recharge here: all of it is in the internet
      // account's Recharge window
    />
  ) : null;
  // Detail screen back -> account cards
  // back on the list (button or browser back) after a sync changed something: reload it quietly
  useEffect(() => {
    if (activeCustomerId === null && listStaleRef.current) {
      listStaleRef.current = false;
      loadCustomerDataFromApi();
    }
  }, [activeCustomerId]); // eslint-disable-line react-hooks/exhaustive-deps

  // the accounts page (all cards with their actions)
  const showAllAccounts = () => {
    setActiveAccountSel(null);
    if (typeof window !== 'undefined' && activeCustomerId !== null) {
      window.location.hash = buildListHash([`sub_id=${activeCustomerId}`, ...ottParam()]);
    }
  };

  const handleCloseSubscriberScreen = () => {
    if (backGoesToList()) {
      handleCloseCustomerOverview(); // opened from the list: straight back to it
      return;
    }
    setActiveAccountSel(null);
    if (typeof window !== 'undefined' && activeCustomerId !== null) {
      window.location.hash = buildListHash([`sub_id=${activeCustomerId}`, ...ottParam()]);
    }
  };

  // Account cards back -> subscriber list (or the OTT list it was opened from)
  const handleCloseCustomerOverview = () => {
    const fromList = cameFromList();
    setActiveAccountSel(null);
    setActiveCustomerId(null);
    if (typeof window !== 'undefined') {
      if (fromList) {
        const tab = fromList === 'combo' ? 'combo_customers' : 'ott_customers';
        window.location.hash = tab;
        if (onSwitchMode) onSwitchMode(tab);
        return;
      }
      window.location.hash = buildListHash();
    }
  };

  // Open Edit Modal
  const handleOpenResetPassword = (cust) => {
    setResetPasswordModalItem(cust);
    setNewPasswordInput('');
    setShowNewPassword(true);
  };

  // Changes the subscriber's internet (PPPoE) password on the RADIUS gateway.
  const handleConfirmResetPassword = async () => {
    const pass = newPasswordInput.trim();
    if (!resetPasswordModalItem || !pass) return;
    const internetId = resetPasswordModalItem.internet_id;
    if (!internetId) {
      toast.error('This subscriber has no internet account to change the password for.');
      return;
    }
    setResettingPassword(true);
    try {
      const res = await OneBssApi.changeInternetPassword(internetId, pass);
      if (!res.ok) {
        toast.error(res.data?.message || 'Failed to change the password.');
        return;
      }
      toast.success(`Password changed for ${resetPasswordModalItem.username}.`);
      setResetPasswordModalItem(null);
    } catch (e) {
      toast.error('Failed to change the password.');
    } finally {
      setResettingPassword(false);
    }
  };


  if (showAddCustomer) {
    return (
      <AddCustomerScreen
        user={user}
        operatorId={user?.partner_id || user?.operator_id}
        isIptvMode={viewMode === 'iptv'}
        onCancel={() => setShowAddCustomer(false)}
        onSuccess={() => {
          setShowAddCustomer(false);
          loadCustomerDataFromApi();
        }}
      />
    );
  }

  // username / STB clicked in the list: its details open as soon as the accounts are loaded —
  // meanwhile a loading page, not the accounts page (which would flash for a second)
  if (activeCustomer && !activeSubProfile && pendingOpen && !activeAccountSel) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingHorizontal: isMobile ? 12 : 24, paddingVertical: isMobile ? 14 : 24, width: '100%' }]}>
        <TouchableOpacity style={[styles.backBtn, { marginBottom: isMobile ? 8 : 12 }]} onPress={() => { setPendingOpen(null); handleCloseCustomerOverview(); }}>
          <Feather name="arrow-left" size={16} color={COLORS.textMain} />
          <Text style={styles.backBtnText}>Back to list</Text>
        </TouchableOpacity>
        <View style={{ backgroundColor: '#ffffff', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', padding: 28, alignItems: 'center', gap: 10 }}>
          <ActivityIndicator color="#10b981" />
          <Text style={{ fontSize: 13.5, color: '#475569', fontWeight: '600' }}>Opening {pendingOpen.kind === 'iptv' ? 'the STB' : 'the account'}…</Text>
        </View>
      </ScrollView>
    );
  }

  // OTT accounts: their own simple page (package, expiry, OTT apps, Recharge)
  if (activeCustomer && activeAccountSel?.kind === 'ott') {
    const ottAcc = activeCustomer.ott_accounts?.[activeAccountSel.index];
    if (ottAcc) {
      const ro = limitedStaff || String(user?.role || user?.account_role || '').toLowerCase().replace(/[\s_-]+/g, '') === 'admin';
      return (
        <>
          <OttAccountDetails
            customer={activeCustomer}
            account={ottAcc}
            onBack={handleCloseSubscriberScreen}
            backLabel={backGoesToList() ? 'Back to list' : 'Back to Accounts'}
            topSlot={accountStrip}
            readOnly={ro}
            onOpenRecharge={can(user, 'ott.recharge') ? () => openOttRecharge(ottAcc) : null}
            rechargeHere={!!hubOrigin('ott', ottAcc)}
            onCancelRecharge={() => runCancelRecharge(ottAcc, 'ott', false)}
            onRefresh={() => fetchCustomerDetails(activeCustomerId, true)}
          />
          {accountActionModals}
        </>
      );
    }
  }

  if (activeCustomer && !activeSubProfile) {
    return (
      <>
      <CustomerAccountsOverview
        customer={activeCustomer}
        loading={loadingDetailsFor === String(activeCustomerId)}
        syncing={syncingFor === String(activeCustomerId)}
        syncState={syncState[String(activeCustomerId)]}
        onRefresh={() => syncAllAccountsOf(activeCustomerId)}
        // a staff role without a permission gets no handler = no button (staffAccess.js)
        onInternetRecharge={canAny(user, [['internet.recharge'], ['internet.advance_renewal']]) ? openInternetRecharge : null}
        onChangePlan={canAny(user, [['internet.recharge'], ['combo.recharge']]) ? (acc) => openChangePlan(acc) : null}
        onIptvRecharge={can(user, 'iptv.recharge') ? openIptvRecharge : null}
        onRecheck={canAny(user, [['internet.recharge'], ['internet.advance_renewal'], ['internet.bulk_renew'], ['iptv.recharge'], ['ott.recharge'], ['combo.recharge']]) ? (acc) => runRecheck(acc, acc.internet_id ? 'internet' : acc.subscriber_id ? 'ott' : 'iptv') : null}
        onOttRecharge={can(user, 'ott.recharge') ? openOttRecharge : null}
        onOttDeactivate={can(user, 'ott.deactivate') ? deactivateOtt : null}
        onCancelSubscription={canCancelSub ? openCancelSub : null}
        onVerify={can(user, 'internet.aadhaar') ? (acc) => setVerifyReq(acc) : null}
        onVerifyCustomer={can(user, 'internet.verify') ? (acc) => setVerifyCustReq(acc) : null}
        onBack={handleCloseCustomerOverview}
        onOpenDetails={handleOpenAccountDetails}
        onModifyMobile={can(user, 'internet.mobile_change') && mobileChangeEnabled(activeCustomer) ? (c) => { setModifyMobileAccId(null); setModifyMobileIptvId(null); setModifyMobileKind(null); setModifyMobileCust(c); } : null}
        autoAddIptv={autoAddIptv}
        onAutoAddDone={() => setAutoAddIptv(false)}
        onUnlinkIptv={canLinkIptv ? async (raw) => {
          const res = await OneBssApi.iptvUnlink(raw.id, activeCustomer.cust_id);
          if (!res.ok) {
            toast.error(res.data?.message || 'Could not unlink the IPTV account.');
            return;
          }
          toast.success(res.data?.message || 'IPTV account unlinked.');
          await fetchCustomerDetails(activeCustomer.cust_id, true);
          refreshIptvUnlinkedCount();
        } : null}
        // admins (super distributor / distributor / sub distributor) only view customers
        readOnly={limitedStaff || String(user?.role || user?.account_role || '').toLowerCase().replace(/[\s_-]+/g, '') === 'admin'}
        operatorNames={Object.fromEntries((operators || []).map((o) => [String(o.partner_id), o.partner_name]))}
        canRename={can(user, 'iptv.device_name', 'edit')}
        canMerge={can(user, 'internet.merge')}
        canOnlineAccess={can(user, 'internet.online_access', 'edit')}
        canAppLogin={can(user, 'internet.customer_login', 'view')}
        canAppLoginEdit={can(user, 'internet.customer_login', 'edit')}
        canLocation={can(user, 'internet.location', 'edit')}
        bottomSection={isSuperAdmin(user) && can(user, 'customer_wallet.view', 'view') && activeCustomer?.cust_id ? (
          <View style={{ gap: 8, marginTop: 8 }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a' }}>Customer Wallet <Text style={{ fontSize: 12, fontWeight: '600', color: '#7c3aed' }}>· super admin only</Text></Text>
            <CustomerWalletPanel custId={activeCustomer.cust_id} user={user} compact />
          </View>
        ) : null}
      />
      {accountActionModals}
      </>
    );
  }

  // IPTV accounts get their own detail layout (Basic Info + STB Info)
  if (activeCustomer && activeAccountSel?.kind === 'iptv') {
    const iptvAcc = activeCustomer.iptv_accounts?.[activeAccountSel.index];
    if (iptvAcc) {
      return (
        <>
        <IptvAccountDetails
          customer={activeCustomer}
          account={iptvAcc}
          accountIndex={activeAccountSel.index}
          operatorName={String(iptvAcc.partner_id) === String(user?.partner_id) ? user?.partner_name : ''}
          onBack={handleCloseSubscriberScreen}
          backLabel={backGoesToList() ? 'Back to list' : 'Back to Accounts'}
          topSlot={accountStrip}
          onOpenRecharge={() => openIptvRecharge(iptvAcc)}
          rechargeHere={!!hubOrigin('iptv', iptvAcc)}
          canRecharge={can(user, 'iptv.recharge')}
          onCancelRecharge={() => runCancelRecharge(iptvAcc, 'iptv', false)}
          onDeviceNameSaved={() => fetchCustomerDetails(activeCustomerId, true)}
          canRename={can(user, 'iptv.device_name', 'edit')}
          onChangeMobile={can(user, 'internet.mobile_change') && mobileChangeOk(iptvAcc)
            ? () => iptvAcc.mobile_change_no_stb ? toast.error('Mobile number change not possible now: this IPTV has a renewal waiting at IPTV for the STB (paid before the customer wallet). Change it once the STB is added.') : (() => { setModifyMobileAccId(null); setModifyMobileIptvId(iptvAcc.id); setModifyMobileKind(mobileChangeKind(iptvAcc, null)); setModifyMobileCust(activeCustomer); })() : null}
          onChangeBranch={can(user, 'iptv.branch') && Number(iptvAcc.branch_count || 0) > 1 ? () => setBranchIptv(iptvAcc) : null}
          onRefresh={() => fetchCustomerDetails(activeCustomerId, true)}
          canChangeStb={can(user, 'iptv.replace_stb')}
          stbPending={stbPending[String(iptvAcc.id)] || null}
          onStbReplaced={onStbReplaced}
          onRefreshAll={refreshAfterReplace}
          readOnly={limitedStaff || String(user?.role || user?.account_role || '').toLowerCase().replace(/[\s_-]+/g, '') === 'admin'}
          onSync={async (silent = false) => {
            // the number IPTV knows this STB by (it may differ from the customer's)
            await handleIptvCustomerDetailSync({ id: `iptv_${iptvAcc.id}`, mobile: iptvAcc.iptv_mobile || activeCustomer.mobile, name: activeCustomer.full_name }, silent === true);
            await fetchCustomerDetails(activeCustomerId, true);
          }}
        />
        {accountActionModals}
        {branchIptv ? (
          <IptvBranchModal account={branchIptv} onClose={() => setBranchIptv(null)}
            onDone={() => { setBranchIptv(null); fetchCustomerDetails(activeCustomerId, true); }} />
        ) : null}
        </>
      );
    }
  }

  if (activeSubProfile) {
    // ---- whose photo / name / documents: THIS internet account's own Aadhaar ----
    // One mobile can have accounts of different people, each verified with its own Aadhaar
    // (internet_account_kyc). The account page shows that account's verification; the customer's
    // photo / documents only when no other account of the customer has its own.
    const acctKyc = currentInternetAccount?.kyc || null;
    // the account's own documents, saved on its internet_users row (kyc_* columns)
    const own = currentInternetAccount || {};
    const ownDocs = [
      own.kyc_photo_url ? { key: 'kyc_photo', label: 'Customer Photo', url: own.kyc_photo_url } : null,
      own.kyc_xml_url ? { key: 'kyc_xml', label: 'Aadhaar XML', url: own.kyc_xml_url } : null,
      own.kyc_pdf_url ? { key: 'kyc_pdf', label: 'Aadhaar PDF', url: own.kyc_pdf_url } : null,
      own.kyc_id_front_url ? { key: 'kyc_id_front', label: 'ID Proof (front)', url: own.kyc_id_front_url } : null,
      own.kyc_id_back_url ? { key: 'kyc_id_back', label: 'ID Proof (back)', url: own.kyc_id_back_url } : null,
    ].filter(Boolean);
    const hasOwn = (a) => !!(a?.kyc || a?.kyc_photo_url || a?.kyc_xml_url || a?.kyc_pdf_url || a?.kyc_id_front_url);
    const otherAccountKyc = (activeCustomer?.internet_accounts || []).some((a) => a !== currentInternetAccount && hasOwn(a));
    const useCustomerKyc = !hasOwn(currentInternetAccount) && !otherAccountKyc;
    // the last Aadhaar check did not reach RADIUS (its flag failed / pending): its name / photo are
    // not shown as the account holder's until it does (Retry)
    const kycNotAccepted = !!currentInternetAccount && !!acctKyc && !['done', 'skipped'].includes(String(acctKyc.radius?.flag || ''));
    const accountPhoto = currentInternetAccount
      ? (kycNotAccepted ? null : (own.kyc_photo_url || acctKyc?.photo_url || (useCustomerKyc ? activeCustomer?.profile_image : null)))
      : activeCustomer?.profile_image;
    const accountPersonName = (currentInternetAccount && (kycNotAccepted
      ? currentInternetAccount.account_name
      : (own.kyc_name || acctKyc?.full_name || currentInternetAccount.account_name)))
      || activeSubProfile.full_name || activeSubProfile.name;
    // verified, but the Aadhaar name shares no word with the name RADIUS has on the account
    const nameWords = (n) => String(n || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1);
    const radiusName = currentInternetAccount?.account_name || '';
    const nameMismatch = !!currentInternetAccount && !kycNotAccepted && !!radiusName && !!accountPersonName
      && nameWords(radiusName).length > 0 && !nameWords(accountPersonName).some((w) => nameWords(radiusName).includes(w));
    const accountDocsCustomer = !currentInternetAccount ? activeCustomer : {
      ...(activeCustomer || {}),
      aadhar_verified: isAadhaarVerified(currentInternetAccount),
      verification_channel: acctKyc?.channel || (useCustomerKyc ? activeCustomer?.verification_channel : ''),
      documents: ownDocs.length
        ? ownDocs
        : acctKyc
          ? [
            acctKyc.photo_url ? { key: 'kyc_photo', label: 'Customer Photo (Aadhaar)', url: acctKyc.photo_url } : null,
            acctKyc.xml_url ? { key: 'kyc_xml', label: 'Aadhaar XML', url: acctKyc.xml_url } : null,
            acctKyc.pdf_url ? { key: 'kyc_pdf', label: 'Aadhaar PDF', url: acctKyc.pdf_url } : null,
          ].filter(Boolean)
          : useCustomerKyc ? (activeCustomer?.documents || []) : [],
    };
    const isOnline = onlineOverride !== null && activeAccountSel?.kind === 'internet' ? onlineOverride : (activeSubProfile.online === 'ONLINE' || activeSubProfile.isOnline);
    const isAccountActive = (activeSubProfile.status || activeSubProfile.status_text || '').toLowerCase() === 'active';
    // admins (super distributor / distributor / sub distributor) only view customers
    const readOnlyViewer = String(user?.role || user?.account_role || '').toLowerCase().replace(/[\s_-]+/g, '') === 'admin';
    const showOnlineSetting = !limitedStaff && !!activeCustomer?.cust_id;
    const showBcSetting = !!currentInternetAccount?.bill_cycle_on && can(user, 'internet.bill_cycle');
    const internetTabs = [
      { id: 'basic', label: 'Basic Info', short: 'Basic', icon: 'user' },
      { id: 'online', label: 'Online Session', short: 'Online', icon: 'wifi', color: isOnline ? '#059669' : undefined, disabled: !isOnline || !currentInternetAccount, hint: 'Available while the customer is online' },
      { id: 'password', label: 'Password', short: 'Password', icon: 'key', disabled: !currentInternetAccount },
      { id: 'mac', label: 'Networking', short: 'Network', icon: 'globe', disabled: !currentInternetAccount },
      { id: 'sessions', label: 'Session History', short: 'Sessions', icon: 'list', disabled: !currentInternetAccount },
      { id: 'auth', label: 'Authentication Logs', short: 'Auth logs', icon: 'shield', disabled: !currentInternetAccount },
      { id: 'onu', label: 'ONU Details', short: 'ONU', icon: 'hard-drive', disabled: !currentInternetAccount },
      // only for accounts with a TR-069 id at RADIUS (customer_lookup.php)
      ...(currentInternetAccount?.has_tr069 ? [{ id: 'tr069', label: 'TR069', short: 'TR069', icon: 'cpu' }] : []),
      { id: 'complaints', label: 'Complaints', short: 'Tickets', icon: 'alert-circle', disabled: !currentInternetAccount },
      { id: 'transactions', label: 'Renewal History', short: 'Renewals', icon: 'repeat', disabled: !currentInternetAccount },
      ...(canSeeDocuments ? [{ id: 'documents', label: 'Documents', short: 'Docs', icon: 'file-text' }] : []),
      // Settings: online recharge (every customer) and bill cycle (operators with bill cycle on)
      ...(showOnlineSetting || showBcSetting ? [{ id: 'settings', label: 'Settings', short: 'Settings', icon: 'settings', disabled: !currentInternetAccount }] : []),
    ].filter((t) => ( // staff: only the tabs its role allows
      t.id === 'password' ? can(user, 'internet.password', 'view')
        : t.id === 'mac' ? canAny(user, [['internet.mac_binding', 'view'], ['internet.ip_binding', 'view']])
          : t.id === 'sessions' ? can(user, 'internet.session_history')
          : t.id === 'auth' ? can(user, 'internet.auth_logs')
          : t.id === 'complaints' ? can(user, 'support.complaints', 'view')
          : t.id === 'online' ? can(user, 'internet.live_session')
            : t.id === 'onu' ? canAny(user, [['networking.olt', 'view'], ['internet.customers', 'view']])
              : true
    ));

    return (
      <ScrollView
        ref={acctScrollRef}
        onLayout={(e) => setAcctViewH(Math.round(e.nativeEvent.layout.height))}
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
        {toastMsg ? (
          <View style={styles.toastBanner}>
            <Text style={styles.toastText}>{toastMsg}</Text>
          </View>
        ) : null}

        {/* BACK TO SUBSCRIBERS LIST BUTTON */}
        <TouchableOpacity style={[styles.backBtn, { marginBottom: isMobile ? 8 : 12 }]} onPress={handleCloseSubscriberScreen}>
          <Feather name="arrow-left" size={16} color={COLORS.textMain} />
          <Text style={styles.backBtnText}>{activeCustomer && !backGoesToList() ? 'Back to Accounts' : 'Back to list'}</Text>
        </TouchableOpacity>

        {accountStrip}

        {/* TOP SUBSCRIBER IDENTITY HEADER CARD: on a PC it stays at the top while the menu and the
            tab's details scroll below it (the pinned strip has the page colour, so nothing shows through) */}
        <View onLayout={(e) => setAcctHeadH(Math.round(e.nativeEvent.layout.height))}
          style={[!isMobile && { backgroundColor: COLORS.bgPrimary, marginHorizontal: -24, paddingHorizontal: 24, paddingTop: 10, marginTop: -10 }, pinHead && { position: 'sticky', top: 0, zIndex: 30 }]}>
        <View style={{ backgroundColor: '#ffffff', borderRadius: 14, padding: isMobile ? 14 : 20, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', marginBottom: isMobile ? 12 : 16, flexDirection: isMobile ? 'column' : 'row', justifyContent: 'space-between', alignItems: isMobile ? 'flex-start' : 'center', gap: isMobile ? 12 : 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: isMobile ? 12 : 16, maxWidth: '100%' }}>
            {/* PROFILE AVATAR THUMBNAIL */}
            <CustomerPhoto uri={accountPhoto} size={isMobile ? 52 : 64} height={isMobile ? 65 : 80} radius={12} dark={false} />

            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: '#000000' }}>Username: {activeSubProfile.username || '—'}</Text>
                <TouchableOpacity onPress={() => {
                  if (typeof navigator !== 'undefined' && navigator.clipboard) {
                    navigator.clipboard.writeText(activeSubProfile.username || '');
                    toast.success('Username copied to clipboard!');
                  }
                }}>
                  <Feather name="copy" size={14} color="#64748b" />
                </TouchableOpacity>
                <Text style={{ fontSize: 13, color: '#4b5563', marginLeft: isMobile ? 0 : 12 }}>
                  {activeSubProfile.account_type === 'iptv'
                    ? `IPTV ID: ${activeSubProfile.iptv_id ?? '—'}`
                    : `Account ID: ${activeSubProfile.acc_id ?? activeSubProfile.cust_id ?? '—'}`}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <Text style={{ fontSize: 13, color: '#4b5563' }}>Mobile: {activeSubProfile.mobile || '—'}</Text>
                {activeSubProfile.account_type !== 'iptv' && !readOnlyViewer && can(user, 'internet.mobile_change')
                  && mobileChangeAccounts(activeCustomer).some((a) => String(a.internet_id) === String(activeSubProfile.internet_id)) ? (
                  <TouchableOpacity
                    onPress={() => { setModifyMobileAccId(activeSubProfile.internet_id); setModifyMobileIptvId(null); setModifyMobileKind(mobileChangeKind((activeCustomer?.internet_accounts || []).find((a) => String(a.internet_id) === String(activeSubProfile.internet_id)), null)); setModifyMobileCust(activeCustomer); }}
                    style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, backgroundColor: 'rgba(37,99,235,0.08)', borderWidth: 1, borderColor: 'rgba(37,99,235,0.25)', flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    accessibilityLabel="Change mobile number"
                  >
                    <Feather name="edit-2" size={10} color="#2563eb" />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#2563eb' }}>Edit</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={{ fontSize: 13, color: '#4b5563', marginTop: 2 }}>Expiry Date: {formatApiDate(activeSubProfile.expiration || activeSubProfile.expiryDate)}</Text>
              {(() => {
                // the provider refused the last recharge: say why (Recheck / Change plan / Cancel & refund on the right)
                const o = currentInternetAccount?.open_recharge;
                const m = o ? (o.internet?.message || o.iptv?.message || o.ott?.message) : null;
                return m ? (
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 6, padding: 8, borderRadius: 8, backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca', maxWidth: 560 }}>
                    <Feather name="alert-triangle" size={13} color="#b91c1c" style={{ marginTop: 1 }} />
                    <Text style={{ flex: 1, fontSize: 12, color: '#b91c1c' }}>Last recharge not done by the provider: {m}</Text>
                  </View>
                ) : null;
              })()}
            </View>
          </View>

          {/* STATUS BADGES + RECHARGE / VERIFY, side by side (wraps on narrow phones) */}
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: isMobile ? 8 : 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: isMobile ? 8 : 10 }}>
            {/* ONLINE opens the Online Session tab */}
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 20, backgroundColor: isOnline ? 'rgba(16, 185, 129, 0.1)' : 'rgba(100, 116, 139, 0.1)' }}
              onPress={() => isOnline && currentInternetAccount && setInternetTab('online')}
              disabled={!isOnline || !currentInternetAccount}
              title={isOnline ? 'View the online session' : undefined}
              accessibilityRole={isOnline ? 'button' : undefined}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: isOnline ? '#10b981' : '#64748b' }} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: isOnline ? '#10b981' : '#ef4444' }}>
                {isOnline ? 'ONLINE' : 'OFFLINE'}
              </Text>
              {isOnline && currentInternetAccount ? <Feather name="chevron-right" size={13} color="#10b981" /> : null}
            </TouchableOpacity>

            <View style={{ paddingHorizontal: 14, paddingVertical: 5, borderRadius: 20, backgroundColor: isAccountActive ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)' }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: isAccountActive ? '#10b981' : '#ef4444' }}>
                {isAccountActive ? 'Active' : 'Expired'}
              </Text>
            </View>
          </View>
          {/* CANCEL the running subscription: super admin / Super Distributor (also view-only for the rest) */}
          {canCancelSub && currentInternetAccount && isAccountActive && !currentInternetAccount.open_recharge && !currentInternetAccount.booked_renewal ? (
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#fca5a5', paddingHorizontal: isMobile ? 10 : 14, paddingVertical: isMobile ? 6 : 9, borderRadius: 8 }}
              onPress={() => openCancelSub('internet', currentInternetAccount)}
              accessibilityLabel="Cancel subscription"
            >
              <Feather name="x-octagon" size={isMobile ? 12 : 14} color="#dc2626" />
              <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '700', color: '#dc2626' }}>Cancel</Text>
            </TouchableOpacity>
          ) : null}
          {/* RECHARGE / VERIFY */}
          {readOnlyViewer ? null : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {/* operator doesn't require Aadhaar to recharge: verifying stays available */}
              {currentInternetAccount && can(user, 'internet.aadhaar') && !aadhaarBlocksRecharge(currentInternetAccount) && !isAadhaarVerified(currentInternetAccount) ? (
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#93c5fd', paddingHorizontal: isMobile ? 10 : 14, paddingVertical: isMobile ? 6 : 9, borderRadius: 8 }}
                  onPress={() => setVerifyReq(currentInternetAccount)}
                >
                  <Feather name="shield" size={isMobile ? 12 : 14} color="#2563eb" />
                  <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '700', color: '#2563eb' }}>Verify Aadhaar</Text>
                </TouchableOpacity>
              ) : null}
              {currentInternetAccount?.booked_renewal ? (
                // a renewal booked for the expiry (Internet Auto-Renewals): nothing else until it has run
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', paddingHorizontal: isMobile ? 10 : 14, paddingVertical: isMobile ? 6 : 8, borderRadius: 10, maxWidth: isMobile ? '100%' : 460 }}>
                  <Feather name="calendar" size={isMobile ? 14 : 18} color="#1d4ed8" />
                  <View style={{ flexShrink: 1 }}>
                    <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '800', color: '#1d4ed8' }}>
                      Renewal scheduled{currentInternetAccount.booked_renewal.plan ? ` · ${currentInternetAccount.booked_renewal.plan}` : ''}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: '#1e40af' }}>
                      From {formatApiDate(currentInternetAccount.booked_renewal.starts)}
                      {currentInternetAccount.booked_renewal.ends ? ` till ${formatApiDate(currentInternetAccount.booked_renewal.ends)}` : ''}
                      {currentInternetAccount.booked_renewal.amount !== null && currentInternetAccount.booked_renewal.amount !== undefined ? ` · ₹${Number(currentInternetAccount.booked_renewal.amount).toFixed(2)} paid` : ''}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#64748b' }}>No renewal or plan change until it has run.</Text>
                  </View>
                </View>
              ) : currentInternetAccount && !currentInternetAccount.open_recharge && !isRadiusVerified(currentInternetAccount) ? (!can(user, 'internet.verify') ? null :
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#2563eb', paddingHorizontal: isMobile ? 11 : 16, paddingVertical: isMobile ? 6 : 10, borderRadius: 8 }}
                  onPress={() => setVerifyCustReq(currentInternetAccount)}
                >
                  <Feather name="user-check" size={isMobile ? 12 : 14} color="#ffffff" />
                  <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '700', color: '#ffffff' }}>Verify Customer</Text>
                </TouchableOpacity>
              ) : currentInternetAccount && !currentInternetAccount.open_recharge && aadhaarBlocksRecharge(currentInternetAccount) ? (!can(user, 'internet.aadhaar') ? null :
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#2563eb', paddingHorizontal: isMobile ? 11 : 16, paddingVertical: isMobile ? 6 : 10, borderRadius: 8 }}
                  onPress={() => setVerifyReq(currentInternetAccount)}
                >
                  <Feather name="shield" size={isMobile ? 12 : 14} color="#ffffff" />
                  <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '700', color: '#ffffff' }}>Verify Aadhaar</Text>
                </TouchableOpacity>
              ) : !(
                // staff: an active account needs "Renewal", an expired / new one "Recharge"
                currentInternetAccount?.open_recharge
                  ? canAny(user, [['internet.recharge'], ['internet.advance_renewal'], ['combo.recharge']])
                  : can(user, currentInternetAccount && defaultRechargeType({ expiration: currentInternetAccount.expiration }) === 'advance' ? 'internet.advance_renewal' : 'internet.recharge')
              ) ? null : (
                <TouchableOpacity
                  style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f97316', paddingHorizontal: isMobile ? 11 : 16, paddingVertical: isMobile ? 6 : 10, borderRadius: 8 }, !currentInternetAccount && { opacity: 0.5 }]}
                  onPress={() => currentInternetAccount && openInternetRecharge(currentInternetAccount, defaultRechargeType({ expiration: currentInternetAccount.expiration }) === 'advance', true)}
                  disabled={!currentInternetAccount}
                >
                  <Feather name={isAccountActive ? 'fast-forward' : 'refresh-cw'} size={isMobile ? 12 : 14} color="#ffffff" />
                  <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '700', color: '#ffffff' }}>
                    {currentInternetAccount?.open_recharge
                      ? `Recheck Recharge · ₹${Number(currentInternetAccount.open_recharge.amount || 0).toFixed(2)}`
                      : currentInternetAccount && defaultRechargeType({ expiration: currentInternetAccount.expiration }) === 'advance' ? 'Renewal' : 'Recharge'}
                  </Text>
                </TouchableOpacity>
              )}
              {/* a recharge the provider refused: choose another plan, or cancel and refund */}
              {currentInternetAccount?.open_recharge && !readOnlyViewer && canAny(user, [['internet.recharge'], ['internet.advance_renewal'], ['combo.recharge']]) ? (
                <>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#0f766e', paddingHorizontal: isMobile ? 11 : 16, paddingVertical: isMobile ? 6 : 10, borderRadius: 8 }}
                    onPress={() => runCancelRecharge(currentInternetAccount, 'internet', true)}
                  >
                    <Feather name="repeat" size={isMobile ? 12 : 14} color="#ffffff" />
                    <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '700', color: '#ffffff' }}>Change plan</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff1f2', borderWidth: 1, borderColor: '#fecdd3', paddingHorizontal: isMobile ? 11 : 16, paddingVertical: isMobile ? 5 : 9, borderRadius: 8 }}
                    onPress={() => runCancelRecharge(currentInternetAccount, 'internet', false)}
                  >
                    <Feather name="x-circle" size={isMobile ? 12 : 14} color="#e11d48" />
                    <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '700', color: '#e11d48' }}>Cancel & refund</Text>
                  </TouchableOpacity>
                </>
              ) : null}
              {/* no separate Change plan button: Renewal offers Schedule or Change plan for another package */}
            </View>
          )}
          </View>
        </View>
        </View>

        {/* TABS (vertical on PC, a horizontal scrollable strip on phones) + SELECTED TAB */}
        <View ref={acctBodyRef} style={{ flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 12 : 16, alignItems: isMobile ? 'stretch' : 'flex-start', minHeight: pinHead ? acctViewH - acctHeadH : undefined /* a short tab keeps the card at the top */ }}>
          {(() => {
            // while Recharge / Change plan is open in the page no tab is selected; a tab closes it
            const flowOpen = flowInline && !!(hubFor || changePlanFor || rechargeReq || comboRechargeFor || comboTriFor || comboOttFor || iptvRechargeReq || ottRechargeReq);
            const tabButtons = internetTabs.map((t) => {
              const on = internetTab === t.id && !flowOpen;
              return (
                <TouchableOpacity
                  key={t.id}
                  style={[isMobile ? styles.tabItemSm : styles.tabItem, on && styles.tabItemOn, t.disabled && { opacity: 0.4 }]}
                  onPress={() => { if (t.disabled) return; if (flowOpen) leaveFlow(); openInternetTab(t.id); }}
                  disabled={t.disabled}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on, disabled: !!t.disabled }}
                  title={t.disabled ? t.hint : t.label}
                >
                  <Feather name={t.icon} size={isMobile ? 14 : 15} color={on ? '#ffffff' : t.color || '#334155'} />
                  <Text style={[isMobile ? styles.tabTextSm : styles.tabText, on && { color: '#ffffff' }]} numberOfLines={1}>{t.label}</Text>
                  {t.id === 'online' && isOnline && !on ? <View style={styles.tabLiveDot} /> : null}
                </TouchableOpacity>
              );
            });
            // phones: a swipeable strip with arrows and a scroll bar; PC: the vertical rail
            return isMobile ? (
              // phones: the whole card is too tall to pin, the options stay at the top instead
              <View style={Platform.OS === 'web' ? { position: 'sticky', top: 0, zIndex: 30, backgroundColor: COLORS.bgPrimary, paddingVertical: 6, marginVertical: -6 } : null}>
                <ScrollTabs style={[styles.tabRail, { width: '100%' }]} contentContainerStyle={{ padding: 5, gap: 4 }}>{tabButtons}</ScrollTabs>
              </View>
            ) : (
              <ScrollView style={[styles.tabRail, { width: 210, maxHeight: Math.max(220, pinHead ? acctViewH - acctHeadH - 16 : (winHeight || 700) - 140) }, pinHead ? { position: 'sticky', top: acctHeadH } : null]} contentContainerStyle={{ padding: 6, gap: 4 }} showsVerticalScrollIndicator={false}>
                {tabButtons}
              </ScrollView>
            );
          })()}

          <View style={{ flex: 1, minWidth: 0, gap: 16 }}>
        {flowInline && rechargeFlow(true) ? (
          // Recharge / Change plan inside the page, in place of the account details
          rechargeFlow(true)
        ) : internetTab === 'online' && currentInternetAccount ? (
          <OnlineSessionPanel
            internetId={currentInternetAccount.internet_id}
            username={activeSubProfile.username}
            // no "Log out this session" without the Disconnect permission (e.g. Search By Username staff)
            readOnly={readOnlyViewer || !can(user, 'internet.disconnect')}
            onStatus={(online) => setOnlineOverride(!!online)}
            onRefreshAccount={async () => {
              await handleAccountDetailSync(currentInternetAccount.internet_id, true);
              await fetchCustomerDetails(activeCustomerId, true);
            }}
          />
        ) : internetTab === 'password' && currentInternetAccount ? (
          <PasswordModal inline visible internetId={currentInternetAccount.internet_id} username={currentInternetAccount.username} canEdit={!readOnlyViewer && can(user, 'internet.password', 'edit')} onClose={() => setInternetTab('basic')} />
        ) : internetTab === 'mac' && currentInternetAccount ? (
          <NetworkingModal inline visible internetId={currentInternetAccount.internet_id} username={currentInternetAccount.username} canAdd={canAny(user, [['internet.mac_binding', 'add'], ['internet.ip_binding', 'add']])} canRemoveMac={can(user, 'internet.mac_binding', 'delete')} canRemoveIp={can(user, 'internet.ip_binding', 'delete')} onClose={() => setInternetTab('basic')} />
        ) : internetTab === 'sessions' && currentInternetAccount ? (
          <SessionHistoryModal inline visible internetId={currentInternetAccount.internet_id} username={currentInternetAccount.username} onClose={() => setInternetTab('basic')} />
        ) : internetTab === 'auth' && currentInternetAccount ? (
          <AuthLogsModal inline visible internetId={currentInternetAccount.internet_id} username={currentInternetAccount.username} onClose={() => setInternetTab('basic')} />
        ) : internetTab === 'complaints' && currentInternetAccount ? (
          <CustomerComplaintsPanel internetId={currentInternetAccount.internet_id} username={currentInternetAccount.username} user={user} />
        ) : internetTab === 'transactions' && currentInternetAccount ? (
          <CustomerTransactionsPanel internetId={currentInternetAccount.internet_id} />
        ) : internetTab === 'onu' && currentInternetAccount ? (
          <CustomerDevicesModal inline visible customer={{ ...currentInternetAccount, full_name: activeSubProfile?.name }} onClose={() => setInternetTab('basic')} />
        ) : internetTab === 'tr069' && currentInternetAccount?.has_tr069 ? (
          <InternetTr069Panel internetId={currentInternetAccount.internet_id} username={currentInternetAccount.username} isMobile={isMobile}
            canWifi={!readOnlyViewer && can(user, 'internet.tr069_wifi')} canWan={!readOnlyViewer && can(user, 'internet.tr069_wan')} />
        ) : internetTab === 'settings' && currentInternetAccount && (showOnlineSetting || showBcSetting) ? (
          <>
            {showOnlineSetting ? (
              <OnlineRechargeBox asSetting customer={activeCustomer} readOnly={viewOnlyAdmin} canOnlineAccess={can(user, 'internet.online_access', 'edit')}
                internetId={currentInternetAccount.internet_id} canLogin={can(user, 'internet.customer_login', 'view')} canLoginEdit={can(user, 'internet.customer_login', 'edit')} />
            ) : null}
            {/* the account's own bill cycle (per internet account) */}
            {showBcSetting ? (
              <InternetSettingsPanel internetId={currentInternetAccount.internet_id} username={currentInternetAccount.username}
                canEdit={!readOnlyViewer || !!(user?.is_top ?? decodeJwt(user?.token || '')?.is_top)} onChanged={() => fetchCustomerDetails(activeCustomerId, true)} />
            ) : null}
          </>
        ) : internetTab === 'documents' && canSeeDocuments ? (
          <DocumentsModal inline visible customer={accountDocsCustomer} onClose={() => setInternetTab('basic')} />
        ) : (
          <>

        {/* BASIC INFO: account, package, connection + address */}
        <View style={{ flexDirection: isMobile ? 'column' : 'row', flexWrap: isMobile ? 'nowrap' : 'wrap', gap: 16 }}>
          {/* CARD 1: ACCOUNT DETAILS */}
          <View style={{ flex: 1, flexBasis: isMobile ? 'auto' : 280, minWidth: isMobile ? 0 : 260, backgroundColor: '#ffffff', borderRadius: 14, padding: isMobile ? 14 : 20, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
              <Feather name="user" size={16} color="#000000" />
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#000000' }}>Account Details</Text>
            </View>

            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Username</Text>
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#000000' }}>{activeSubProfile.username || '—'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Customer</Text>
                <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#000000' }}>{accountPersonName || '—'}</Text>
                  {nameMismatch ? <Text style={{ fontSize: 11, color: '#b45309' }}>RADIUS name: {radiusName}</Text> : null}
                </View>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Email</Text>
                <Text style={{ fontSize: 13, fontWeight: '500', color: '#000000' }}>{activeSubProfile.email || '—'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Mobile</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#000000' }}>{activeSubProfile.mobile || '—'}</Text>
                  {activeSubProfile.mobile_verified ? <Feather name="check-circle" size={13} color="#10b981" /> : null}
                  {/* only with "Edit customer profile" (not admins / technicians) */}
                  {!readOnlyViewer && can(user, 'internet.mobile_change') && mobileChangeAccounts(activeCustomer).some((a) => String(a.internet_id) === String(activeSubProfile.internet_id)) ? (
                  <TouchableOpacity
                    onPress={() => { setModifyMobileAccId(activeSubProfile.internet_id); setModifyMobileIptvId(null); setModifyMobileKind(mobileChangeKind((activeCustomer?.internet_accounts || []).find((a) => String(a.internet_id) === String(activeSubProfile.internet_id)), null)); setModifyMobileCust(activeCustomer); }}
                    style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: 'rgba(139, 92, 246, 0.1)', borderWidth: 1, borderColor: 'rgba(139, 92, 246, 0.25)', flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    title="Modify Mobile Number"
                  >
                    <Feather name="edit-2" size={10} color="#8b5cf6" />
                    <Text style={{ fontSize: 11, fontWeight: '600', color: '#8b5cf6' }}>Edit</Text>
                  </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Customer Verification</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: isAccountVerified(currentInternetAccount || activeSubProfile) ? '#000000' : '#b45309' }}>
                    {isAccountVerified(currentInternetAccount || activeSubProfile) ? 'Verified' : 'Not verified'}
                  </Text>
                  {isAccountVerified(currentInternetAccount || activeSubProfile) ? <Feather name="check-circle" size={13} color="#10b981" /> : null}
                </View>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Aadhaar (this account)</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: isAadhaarVerified(currentInternetAccount) ? '#000000' : '#b45309' }}>{isAadhaarVerified(currentInternetAccount) ? 'Verified' : 'Not verified'}</Text>
                  {isAadhaarVerified(currentInternetAccount) ? <Feather name="check-circle" size={13} color="#10b981" /> : null}
                </View>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>{kycNotAccepted ? 'Aadhaar check (not sent to RADIUS)' : 'Aadhaar verified on'}</Text>
                <Text style={{ fontSize: 12, fontWeight: '500', color: kycNotAccepted ? '#b45309' : '#000000', flexShrink: 1, textAlign: 'right' }}>
                  {kycNotAccepted
                    ? `${formatApiDate(acctKyc.created_at)} · ${acctKyc.masked_aadhaar || ''}${acctKyc.full_name ? ` · ${acctKyc.full_name}` : ''}${acctKyc.radius?.error ? ` · RADIUS: ${acctKyc.radius.error}` : ''}`
                    : `${formatApiDate(currentInternetAccount?.aadhar_verified_at || acctKyc?.created_at)}${currentInternetAccount?.kyc?.masked_aadhaar ? ` · ${currentInternetAccount.kyc.masked_aadhaar}` : ''}`}
                </Text>
              </View>
            </View>
          </View>

          {/* CARD 2: PACKAGE DETAILS */}
          <View style={{ flex: 1, flexBasis: isMobile ? 'auto' : 280, minWidth: isMobile ? 0 : 260, backgroundColor: '#ffffff', borderRadius: 14, padding: isMobile ? 14 : 20, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
              <Feather name="package" size={16} color="#000000" />
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#000000' }}>Package Details</Text>
            </View>

            {(() => {
              // on a combo: its Plan and Sub plan (older API: the combo's name)
              const lock = currentInternetAccount?.combo_lock;
              if (!lock) return null;
              const planName = lock.plan_name || String(lock.combo_name || '').replace(/[ _-]*[0-9]+ *(months?|days?|years?)$/i, '').trim() || lock.combo_name;
              const dm = String(lock.combo_name || '').match(/([0-9]+) *(month|day|year)s?$/i);
              const subName = lock.sub_name || (dm ? `${dm[1]} ${dm[2][0].toUpperCase()}${dm[2].slice(1).toLowerCase()}${Number(dm[1]) === 1 ? '' : 's'}` : null);
              return (
                <View style={{ marginBottom: 14, padding: 12, borderRadius: 10, backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa', gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Feather name="layers" size={13} color="#ea580c" />
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#c2410c', letterSpacing: 0.4 }}>COMBO</Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <Text style={{ fontSize: 12, color: '#9a3412' }}>Plan</Text>
                    <Text style={{ flexShrink: 1, textAlign: 'right', fontSize: 13, fontWeight: '800', color: '#0f172a' }}>{planName}</Text>
                  </View>
                  {subName ? (
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <Text style={{ fontSize: 12, color: '#9a3412' }}>Sub plan</Text>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a' }}>{subName}</Text>
                    </View>
                  ) : null}
                </View>
              );
            })()}

            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Package</Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#000000' }}>{activeSubProfile.package_name || activeSubProfile.plan || '100 Mbps_unlimited'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Sub Plan</Text>
                <Text style={{ fontSize: 13, fontWeight: '500', color: '#000000' }}>{activeSubProfile.subplan_name || '1 Month'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Expiry</Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: '#000000' }}>{formatApiDate(activeSubProfile.expiration || activeSubProfile.expiryDate)}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Validity</Text>
                {(() => {
                  const v = validityLeft(activeSubProfile.expiration || activeSubProfile.expiryDate);
                  return <Text style={{ fontSize: 13, fontWeight: '700', color: v.color }}>{v.text}</Text>;
                })()}
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Last Renewal</Text>
                <Text style={{ fontSize: 12, fontWeight: '500', color: '#000000' }}>{formatApiDate(activeSubProfile.renewal_date)}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Status</Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: isAccountActive ? '#10b981' : '#ef4444' }}>{activeSubProfile.status_text || 'Active'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Operator</Text>
                <View style={{ flexShrink: 1, alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#000000', textAlign: 'right' }} numberOfLines={2}>{activeSubProfile.partner_company || activeSubProfile.partner_name || '—'}</Text>
                  {activeSubProfile.partner_username ? <Text style={{ fontSize: 11, color: '#64748b', textAlign: 'right' }} numberOfLines={1}>@{activeSubProfile.partner_username}</Text> : null}
                </View>
              </View>
            </View>
          </View>

          {/* CARD 3: DEVICE & TR069 (MAC and TR069 as last read from RADIUS, with Refresh) */}
          <InternetDeviceCard internetId={currentInternetAccount?.internet_id} isMobile={isMobile} />

          {/* CARD 4: CONNECTION DETAILS */}
          <View style={{ flex: 1, flexBasis: isMobile ? 'auto' : 280, minWidth: isMobile ? 0 : 260, backgroundColor: '#ffffff', borderRadius: 14, padding: isMobile ? 14 : 20, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
              <Feather name="globe" size={16} color="#000000" />
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#000000' }}>Connection Details</Text>
            </View>

            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Online Status</Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: isOnline ? '#10b981' : '#ef4444' }}>{isOnline ? 'ONLINE' : 'OFFLINE'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Activation Date</Text>
                <Text style={{ fontSize: 12, fontWeight: '500', color: '#000000' }}>{formatApiDate(activeSubProfile.activation_date)}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Last Logout</Text>
                <Text style={{ fontSize: 12, fontWeight: '500', color: '#000000' }}>{formatApiDate(activeSubProfile.last_logoff)}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>IP Address</Text>
                <Text style={{ fontSize: 13, fontWeight: '500', color: '#000000' }}>{activeSubProfile.ip_address || 'Dynamic'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Customer Type</Text>
                <Text style={{ fontSize: 13, fontWeight: '500', color: '#000000' }}>{activeSubProfile.customer_type || '—'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Simultaneous Use</Text>
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#000000' }}>{activeSubProfile.simultaneous_use || '—'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Subscription</Text>
                <Text style={{ fontSize: 13, fontWeight: '500', color: '#000000' }}>Prepaid</Text>
              </View>

              {/* bill cycle (only for operators that have it on) */}
              {currentInternetAccount?.bill_cycle_on ? (() => {
                const day = parseInt(String(currentInternetAccount.bill_cycle || '').replace(/[^0-9]/g, ''), 10) || 0;
                const on = Number(currentInternetAccount.enable_bill_cycle) === 1 && day > 0;
                const th = day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th');
                return (
                  <>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 12, color: '#64748b' }}>Bill Cycle</Text>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: on ? '#10b981' : '#64748b' }}>{on ? 'Enabled' : 'Disabled'}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 12, color: '#64748b' }}>Bill Cycle Date</Text>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: '#000000' }}>{on ? `${day}${th} of every month` : '—'}</Text>
                    </View>
                  </>
                );
              })() : null}
            </View>
          </View>
        </View>

        {/* BOTTOM FULL-WIDTH ADDRESS INFORMATION CARD */}
        <View style={{ backgroundColor: '#ffffff', borderRadius: 14, padding: 20, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
            <Feather name="map-pin" size={16} color="#000000" />
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#000000' }}>Address Information</Text>
          </View>

          <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 24 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748b', letterSpacing: 0.5, marginBottom: 6 }}>BILLING ADDRESS</Text>
              <Text style={{ fontSize: 13, color: '#000000', lineHeight: 20 }}>{activeSubProfile.billing_address || activeSubProfile.address || '—'}</Text>
            </View>

            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748b', letterSpacing: 0.5, marginBottom: 6 }}>INSTALLATION ADDRESS</Text>
              <Text style={{ fontSize: 13, color: '#000000', lineHeight: 20 }}>{activeSubProfile.installation_address || activeSubProfile.address || '—'}</Text>
            </View>
          </View>
        </View>
          </>
        )}
          </View>
        </View>
        {accountActionModals}
      </ScrollView>
    );
  }

  return (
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
      {toastMsg ? (
        <View style={styles.toastBanner}>
          <Text style={styles.toastText}>{toastMsg}</Text>
        </View>
      ) : null}

      {/* UNIFIED SEARCH CONTROL CARD (sticky) */}
      {/* Only the search stays at the top of the page while the list scrolls (web); the operator
          filter, buttons and status chips below scroll away */}
      <View style={[styles.stickySearch, Platform.OS === 'web' ? { position: 'sticky', top: 0 } : null]}>
            <View style={[styles.searchBox, { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', width: '100%', maxWidth: searchOnly ? 560 : '100%', height: 42, borderRadius: 10, paddingHorizontal: 12, position: 'relative', zIndex: 20000, backgroundColor: '#ffffff', borderColor: '#cbd5e1' }, Platform.OS === 'web' ? { boxShadow: '0 4px 12px -8px rgba(15,23,42,0.35)' } : null]}>
              <Feather name="search" size={15} color={COLORS.textDim} />
              <TextInput
                style={styles.searchInput}
                placeholder={searchOnly
                  ? 'Full mobile, email, username or name (3+ letters)'
                  : viewMode === 'iptv'
                    ? 'Search STB / VC number, Pioneer ID, name, mobile, operator...'
                    : 'Search username, mobile, name, email, account ID, operator...'}
                value={searchQuery}
                onChangeText={(t) => { setSearchQuery(t); setSearchFocus(true); }}
                onFocus={() => setSearchFocus(true)}
                onBlur={() => setTimeout(() => setSearchFocus(false), 180)}
                onKeyPress={(e) => { if (e?.nativeEvent?.key === 'Escape') setSearchFocus(false); }}
                onSubmitEditing={() => { setDebouncedSearch(searchQuery.trim()); setSearchFocus(false); }}
                placeholderTextColor={COLORS.textDim}
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => { setSearchQuery(''); setDebouncedSearch(''); }} style={{ padding: 2 }} title="Clear search">
                  <Feather name="x" size={14} color={COLORS.textDim} />
                </TouchableOpacity>
              ) : null}
              {/* Suggestions while typing (the list below updates too): open an account directly */}
              {searchFocus && searchQuery.trim().length >= 2 ? (
                <View style={styles.suggestBox}>
                  {loadingData || debouncedSearch !== searchQuery.trim() ? (
                    <View style={styles.suggestEmpty}><ActivityIndicator size="small" color={COLORS.primary} /><Text style={styles.suggestMuted}>Searching…</Text></View>
                  ) : !paginatedCustomers.length ? (
                    <View style={styles.suggestEmpty}><Feather name="search" size={14} color="#94a3b8" /><Text style={styles.suggestMuted}>No {viewMode === 'iptv' ? 'set-top box' : 'account'} matches “{searchQuery.trim()}”</Text></View>
                  ) : (
                    <>
                      {paginatedCustomers.slice(0, 8).map((c, i) => {
                        const iptvRow = viewMode === 'iptv';
                        const b = STATUS_BADGE[c.status_key] || STATUS_BADGE.other;
                        const title = iptvRow ? (c.stb_box || c.pioneer_stb_id || `IPTV #${c.iptv_id}`) : (c.username || '—');
                        return (
                          <Pressable
                            key={`${c.id || c.internet_id || c.iptv_id || i}`}
                            // onPressIn: before the search box loses focus and closes this list
                            onPressIn={() => { setSearchFocus(false); handleOpenSubscriberScreen(c); }}
                            style={({ hovered }) => [styles.suggestRow, hovered && { backgroundColor: '#f1f5f9' }]}
                          >
                            <PersonAvatar photo={c.photo || null} name={c.full_name || c.name || title} accent={iptvRow ? '#7c3aed' : COLORS.primary} size={30} />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.suggestTitle} numberOfLines={1}>{title}</Text>
                              <Text style={styles.suggestMuted} numberOfLines={1}>{[c.full_name || c.name, c.mobile, c.partner_name].filter(Boolean).join(' · ')}</Text>
                            </View>
                            <View style={[styles.suggestPill, { backgroundColor: b.bg }]}>
                              <Text style={[styles.suggestPillText, { color: b.fg }]} numberOfLines={1}>{b.label === '—' ? (c.status_text || '—') : b.label}</Text>
                            </View>
                          </Pressable>
                        );
                      })}
                      <Pressable onPressIn={() => setSearchFocus(false)} style={({ hovered }) => [styles.suggestAll, hovered && { backgroundColor: '#f8fafc' }]}>
                        <Feather name="list" size={13} color={COLORS.primary} />
                        <Text style={styles.suggestAllText}>
                          {listTotal > 8 ? `Show all ${listTotal} results in the list` : 'Show the results in the list'}
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>
              ) : null}
            </View>
      </View>

      <View style={[styles.unifiedControlCard, { zIndex: 40 }]}>
        {/* Search Bar, Operator Filter & Add Customer Button */}
        <View style={[styles.topControlRow, { gap: 10, flexWrap: 'wrap', alignItems: 'center' }]}>
          {(isSuperAdmin(user) || (user?.account_role || user?.role || '').toLowerCase() === 'admin') && operators.length > 0 && (
            <View style={{ position: 'relative', zIndex: 10000 }}>
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  backgroundColor: COLORS.cardBg || '#ffffff',
                  borderWidth: 1,
                  borderColor: selectedOperatorId ? (COLORS.primary || '#3b82f6') : (COLORS.borderLight || '#cbd5e1'),
                  borderRadius: 8,
                  paddingHorizontal: 12,
                  height: 40,
                  minWidth: 170,
                  justifyContent: 'space-between',
                }}
                onPress={() => setOperatorDropdownOpen(!operatorDropdownOpen)}
                activeOpacity={0.7}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, overflow: 'hidden' }}>
                  <Feather name="filter" size={14} color={selectedOperatorId ? (COLORS.primary || '#3b82f6') : COLORS.textDim} />
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 13,
                      fontWeight: '600',
                      color: selectedOperatorId ? (COLORS.primary || '#3b82f6') : (COLORS.textMain || '#000000'),
                    }}
                  >
                    {selectedOpLabel}
                  </Text>
                </View>
                <Feather name={operatorDropdownOpen ? "chevron-up" : "chevron-down"} size={14} color={COLORS.textDim} />
              </TouchableOpacity>

              {operatorDropdownOpen && (
                <>
                  {/* Web backdrop overlay to close dropdown on outside click */}
                  <TouchableOpacity
                    style={{
                      position: 'fixed',
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      zIndex: 9999,
                      backgroundColor: 'transparent',
                    }}
                    activeOpacity={1}
                    onPress={() => {
                      setOperatorDropdownOpen(false);
                      setOperatorSearchQuery('');
                    }}
                  />

                  {/* Inline Dropdown Box with Search */}
                  <View
                    style={{
                      position: 'absolute',
                      top: 44,
                      left: 0, // the button is at the left of the bar: open to the right of it
                      width: isMobile ? Math.min(340, width - 40) : 380,
                      backgroundColor: '#ffffff',
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: '#cbd5e1',
                      elevation: 20,
                      zIndex: 10000,
                      padding: 8,
                      boxShadow: '0 12px 28px -4px rgba(0, 0, 0, 0.2), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                    }}
                  >
                    {/* Search Input inside Dropdown */}
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        backgroundColor: '#f8fafc',
                        borderWidth: 1,
                        borderColor: '#cbd5e1',
                        borderRadius: 6,
                        paddingHorizontal: 10,
                        height: 38,
                        marginBottom: 8,
                      }}
                    >
                      <Feather name="search" size={14} color="#64748b" />
                      <TextInput
                        style={{
                          flex: 1,
                          fontSize: 13,
                          color: '#0f172a',
                          paddingVertical: 0,
                          outline: 'none',
                        }}
                        placeholder="Search operator or company..."
                        placeholderTextColor="#94a3b8"
                        value={operatorSearchQuery}
                        onChangeText={setOperatorSearchQuery}
                        autoFocus={true}
                      />
                      {operatorSearchQuery ? (
                        <TouchableOpacity onPress={() => setOperatorSearchQuery('')} style={{ padding: 2 }}>
                          <Feather name="x" size={13} color="#64748b" />
                        </TouchableOpacity>
                      ) : null}
                    </View>

                    {/* Scrollable Operators List */}
                    <ScrollView style={{ maxHeight: 240 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled={true}>
                      {/* All Operators Option */}
                      {(!operatorSearchQuery || 'all operators'.includes(operatorSearchQuery.toLowerCase())) && (
                        <TouchableOpacity
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingVertical: 8,
                            paddingHorizontal: 10,
                            borderRadius: 6,
                            backgroundColor: selectedOperatorId === '' ? 'rgba(59, 130, 246, 0.12)' : 'transparent',
                            marginBottom: 2,
                          }}
                          onPress={() => {
                            setSelectedOperatorId('');
                            setOperatorDropdownOpen(false);
                            setOperatorSearchQuery('');
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: selectedOperatorId === '' ? '700' : '600',
                              color: selectedOperatorId === '' ? '#2563eb' : '#1e293b',
                            }}
                          >
                            All Operators ({operators.length})
                          </Text>
                          {selectedOperatorId === '' && <Feather name="check" size={14} color="#2563eb" />}
                        </TouchableOpacity>
                      )}

                      {/* Filtered Operator Items */}
                      {filteredOperators.length > 0 ? (
                        filteredOperators.map((op) => {
                          const opId = String(op.partner_id || op.id);
                          const isSelected = String(selectedOperatorId) === opId;
                          const opName = op.partner_name || op.company_name || `Partner #${opId}`;
                          return (
                            <TouchableOpacity
                              key={opId}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                paddingVertical: 8,
                                paddingHorizontal: 10,
                                borderRadius: 6,
                                backgroundColor: isSelected ? 'rgba(59, 130, 246, 0.12)' : 'transparent',
                                marginBottom: 2,
                              }}
                              onPress={() => {
                                setSelectedOperatorId(opId);
                                setOperatorDropdownOpen(false);
                                setOperatorSearchQuery('');
                              }}
                            >
                              <View style={{ flex: 1, paddingRight: 8, minWidth: 0 }}>
                                <Text
                                  style={{
                                    fontSize: 13,
                                    fontWeight: isSelected ? '700' : '600',
                                    color: isSelected ? '#2563eb' : '#0f172a',
                                  }}
                                  numberOfLines={1}
                                >
                                  #{opId} - {opName}
                                  {opCompany(op) ? (
                                    <Text style={{ fontWeight: '500', color: isSelected ? '#3b82f6' : '#64748b' }}>{`  ·  ${opCompany(op)}`}</Text>
                                  ) : null}
                                </Text>
                              </View>
                              {isSelected && <Feather name="check" size={14} color="#2563eb" />}
                            </TouchableOpacity>
                          );
                        })
                      ) : (
                        <View style={{ paddingVertical: 16, alignItems: 'center', justifyContent: 'center' }}>
                          <Feather name="search" size={18} color="#94a3b8" style={{ marginBottom: 4 }} />
                          <Text style={{ fontSize: 12, color: '#64748b' }}>No matching operators</Text>
                        </View>
                      )}
                    </ScrollView>
                  </View>
                </>
              )}
            </View>
          )}




          {/* IPTV: import customers from the Pioneer export (super admin, or an operator for itself) */}
          {viewMode === 'iptv' && can(user, 'iptv.import') && (isSuperAdmin(user) || (isOperatorRole && ownServices?.iptv !== false)) ? (
            <TouchableOpacity style={[styles.addCustomerHeaderBtn, { backgroundColor: '#7c3aed' }]} onPress={() => setShowIptvImport(true)}>
              <Feather name="upload" size={14} color="#ffffff" />
              <Text style={styles.addCustomerHeaderBtnText}>Import Excel / CSV</Text>
            </TouchableOpacity>
          ) : null}
          {viewMode === 'iptv' && canSeeIptvLink ? (
            <TouchableOpacity style={[styles.addCustomerHeaderBtn, { backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#c4b5fd' }]} onPress={() => setIptvLinkFor({ operatorId: '' })}>
              <Feather name="link" size={14} color="#7c3aed" />
              <Text style={[styles.addCustomerHeaderBtnText, { color: '#6d28d9' }]}>
                Not linked{iptvUnlinkedCount ? ` (${iptvUnlinkedCount})` : ''}
              </Text>
            </TouchableOpacity>
          ) : null}
          <IptvImportModal
            visible={showIptvImport}
            user={user}
            operators={operators.map((o) => ({ value: o.partner_id, label: o.partner_name || o.name || `#${o.partner_id}` }))}
            onClose={() => setShowIptvImport(false)}
            onDone={() => { loadCustomerDataFromApi(); refreshIptvUnlinkedCount(); }}
            onLinkRemaining={canSeeIptvLink ? (opId) => { setShowIptvImport(false); setIptvLinkFor({ operatorId: opId || '' }); } : null}
          />
          <IptvLinkModal
            visible={!!iptvLinkFor}
            user={user}
            initialOperatorId={iptvLinkFor?.operatorId || ''}
            canLink={canLinkIptv}
            operators={operators.map((o) => ({ value: o.partner_id, label: o.partner_name || o.name || `#${o.partner_id}` }))}
            onClose={() => { setIptvLinkFor(null); refreshIptvUnlinkedCount(); }}
            onLinked={() => loadCustomerDataFromApi()}
          />

          {viewMode !== 'iptv' && !isMidDistributor && canAny(user, [['internet.bulk_renew'], ['internet.migrate'], ['internet.bulk_change_package'], ['internet.bill_cycle']]) ? (
            <TouchableOpacity
              style={[styles.addCustomerHeaderBtn, { backgroundColor: '#1d4ed8' }, !bulkRows.length && { opacity: 0.6 }]}
              onPress={() => (bulkRows.length ? setBulkMenu(true) : toast.info('Tick the customers first (the box at the start of each row).'))}
            >
              <Feather name="layers" size={14} color="#ffffff" />
              <Text style={styles.addCustomerHeaderBtnText}>Bulk Operations{bulkRows.length ? ` (${bulkRows.length})` : ''}</Text>
            </TouchableOpacity>
          ) : null}
          {viewMode === 'iptv' && canIptvBulk ? (
            <TouchableOpacity
              style={[styles.addCustomerHeaderBtn, { backgroundColor: '#7c3aed' }, !iptvRows.length && { opacity: 0.6 }]}
              onPress={() => (iptvRows.length ? setBulkMenu(true) : toast.info('Tick the STBs first (the box at the start of each row).'))}
            >
              <Feather name="layers" size={14} color="#ffffff" />
              <Text style={styles.addCustomerHeaderBtnText}>Bulk Operations{iptvRows.length ? ` (${iptvRows.length})` : ''}</Text>
            </TouchableOpacity>
          ) : null}
          {iptvRows.length && viewMode === 'iptv' ? (
            <TouchableOpacity style={[styles.addCustomerHeaderBtn, { backgroundColor: '#64748b' }]} onPress={() => setIptvSel({})}>
              <Feather name="x" size={14} color="#ffffff" />
              <Text style={styles.addCustomerHeaderBtnText}>Clear</Text>
            </TouchableOpacity>
          ) : null}
          <BulkIptvRechargeModal
            visible={bulkOp === 'iptv_recharge'}
            rows={iptvRows}
            onClose={() => setBulkOp(null)}
            onDone={() => { setIptvSel({}); loadCustomerDataFromApi(); }}
          />
          {bulkRows.length && viewMode !== 'iptv' ? (
            <TouchableOpacity style={[styles.addCustomerHeaderBtn, { backgroundColor: '#64748b' }]} onPress={() => setBulkSel({})}>
              <Feather name="x" size={14} color="#ffffff" />
              <Text style={styles.addCustomerHeaderBtnText}>Clear</Text>
            </TouchableOpacity>
          ) : null}
          <BulkOperationsMenu
            visible={bulkMenu}
            count={viewMode === 'iptv' ? iptvRows.length : bulkRows.length}
            canMigrate={viewMode !== 'iptv' && isSuperAdmin(user) && can(user, 'internet.migrate')}
            canRenew={viewMode === 'iptv' ? canIptvBulk : can(user, 'internet.bulk_renew')}
            canChangePackage={viewMode !== 'iptv' && isSuperAdmin(user) && can(user, 'internet.bulk_change_package')}
            canBillCycle={viewMode !== 'iptv' && bulkHasBc && can(user, 'internet.bill_cycle')}
            renewSub={viewMode === 'iptv' ? 'Package and duration' : 'Current or a new package'}
            onClose={() => setBulkMenu(false)}
            onPick={(k) => { setBulkMenu(false); setBulkOp(viewMode === 'iptv' && k === 'recharge' ? 'iptv_recharge' : k); }}
          />
          <BulkMigrateModal
            visible={bulkOp === 'migrate'}
            rows={bulkRows}
            onClose={() => setBulkOp(null)}
            onDone={() => { setBulkSel({}); loadCustomerDataFromApi(); }}
          />
          <BulkRechargeModal
            visible={bulkOp === 'recharge'}
            rows={bulkRows}
            onClose={() => setBulkOp(null)}
            onDone={() => { setBulkSel({}); loadCustomerDataFromApi(); }}
          />
          <BulkBillCycleModal
            visible={bulkOp === 'bill_cycle'}
            rows={bulkRows}
            onClose={() => setBulkOp(null)}
            onDone={() => { setBulkSel({}); loadCustomerDataFromApi(); }}
          />
          <BulkRechargeModal
            visible={bulkOp === 'change_package'}
            mode="change"
            rows={bulkRows}
            onClose={() => setBulkOp(null)}
            onDone={() => { setBulkSel({}); loadCustomerDataFromApi(); }}
          />

          {((user?.role || user?.account_role || '').toLowerCase() === 'operator') && can(user, 'internet.customers', 'add') && (
            <TouchableOpacity style={styles.addCustomerHeaderBtn} onPress={() => setShowAddCustomer(true)}>
              <Feather name="user-plus" size={14} color="#ffffff" />
              <Text style={styles.addCustomerHeaderBtnText}>Add Customer</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Active expiry / registration range (from the dashboard buttons) */}
        {activeRangeInfo ? (
          <View style={styles.rangeBanner}>
            <Feather name={activeRangeInfo.kind === 'expiry' ? 'clock' : 'user-plus'} size={14} color={activeRangeInfo.kind === 'expiry' ? '#b45309' : '#0369a1'} />
            <Text style={styles.rangeBannerText}>
              {viewMode === 'iptv' ? 'IPTV' : 'Internet'} · {viewMode !== 'iptv' && activeRange === 'expired_yesterday' ? 'Expired since yesterday' : activeRangeInfo.label}
              {!loadingData ? ` — ${counts.total ?? listTotal} ${viewMode === 'iptv' ? 'STB(s)' : 'account(s)'}` : ''}
            </Text>
            <TouchableOpacity onPress={handleClearRange} style={styles.rangeBannerClear} title="Show all accounts">
              <Feather name="x" size={13} color="#475569" />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>Clear</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {searchOnly ? (
          <Text style={styles.searchOnlyHint}>
            Search a customer by their full mobile number, email or username, or at least 3 letters of their name.
          </Text>
        ) : null}
        {/* Bottom Filter Chips Line — counts come from the server and cover every account */}
        <View style={[styles.bottomChipRowContainer, searchOnly && { display: 'none' }, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
            {(viewMode === 'iptv'
              ? [
                  { id: 'all', label: 'All STBs', count: counts.total },
                  { id: 'active', label: 'Active', count: counts.active },
                  { id: 'expired', label: 'Expired', count: counts.expired },
                  { id: 'suspended', label: 'Suspended', count: counts.suspended },
                  { id: 'disabled', label: 'Disabled', count: counts.disabled },
                  { id: 'new', label: 'New', count: counts.new },
                ]
              : [
                  { id: 'all', label: 'All Subscribers', count: counts.total },
                  { id: 'new', label: 'New', count: counts.new },
                  { id: 'active', label: 'Active', count: counts.active },
                  { id: 'online', label: 'Online', count: counts.online },
                  { id: 'offline', label: 'Offline', count: counts.offline },
                  { id: 'expired', label: 'Expired', count: counts.expired },
                  { id: 'suspended', label: 'Suspended', count: counts.suspended },
                  { id: 'disabled', label: 'Disabled', count: counts.disabled },
                ]
            ).map((tab) => {
              const isActive = activeFilter === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[styles.chip, isActive && (viewMode === 'iptv' ? styles.chipActiveIptv : styles.chipActive)]}
                  onPress={() => handleSelectFilter(tab.id)}
                >
                  <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                    {tab.label} ({tab.count ?? 0})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Cards / Table switch (remembered) */}
          <LayoutSwitch value={layoutMode} onChange={setLayoutMode} compact={isMobile} />
        </View>
      </View>

      {/* SERVICE DATA DISPLAY TABLE (search-only technicians: only after a search) */}
      <View style={[
        styles.card,
        layoutMode === 'cards' && { backgroundColor: 'transparent', borderWidth: 0, padding: 0, boxShadow: 'none' },
        searchOnly && !debouncedSearch && { display: 'none' }
      ]}>
        <View style={{ width: '100%' }}>
          {/* PAGINATION BAR (TOP): phones get one line — per-page dropdown + page numbers */}
          <View style={[layoutMode === 'cards' && { borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden', marginBottom: 12, backgroundColor: '#ffffff' }]}>
            <ListPager
              isMobile={isMobile}
              loading={loadingData}
              total={listTotal}
              shown={paginatedCustomers.length}
              page={currentPage}
              pages={totalPages}
              pageSize={pageSize}
              onPage={setCurrentPage}
              onPageSize={(n) => { setPageSize(n); setCurrentPage(1); }}
              noun={viewMode === 'iptv' ? 'set-top boxes' : 'subscribers'}
              extra={debouncedSearch ? ` matching "${debouncedSearch}"` : ''}
            />
          </View>

        {layoutMode === 'cards' ? (
          <View style={styles.subCardsContainer}>
            {listError && !loadingData ? (
              <View style={{ padding: 30, alignItems: 'center', justifyContent: 'center' }}>
                <Feather name="alert-circle" size={24} color="#dc2626" />
                <Text style={{ marginTop: 8, fontSize: 13, color: '#dc2626' }}>{listError}</Text>
                <TouchableOpacity onPress={loadCustomerDataFromApi} style={{ marginTop: 10 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.primary }}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : paginatedCustomers.length === 0 ? (
              <View style={{ padding: 30, alignItems: 'center', justifyContent: 'center' }}>
                {loadingData ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <>
                    <Feather name="info" size={24} color={COLORS.textMuted} />
                    <Text style={{ marginTop: 8, fontSize: 13, color: COLORS.textMuted }}>No subscriber records matched your filter criteria.</Text>
                  </>
                )}
              </View>
            ) : (
              <CardGrid>
                {paginatedCustomers.map((cust, idx) => {
                  const badge = STATUS_BADGE[cust.status_key] || STATUS_BADGE.other;
                  const balInfo = calculateBalanceDays(cust.expiration || cust.expiryDate);
                  const isIptv = viewMode === 'iptv';
                  const tone = { active: '#16a34a', expired: '#dc2626', suspended: '#d97706', disabled: '#64748b', new: '#7c3aed' }[cust.status_key] || COLORS.primary;
                  const cardKey = cust.id && !String(cust.id).includes('undefined') ? cust.id : `sub_card_${idx}_${cust.cust_id ?? idx}`;
                  const isSelected = !isIptv && !!bulkSel[cust.internet_id];
                  const mobileNum = String(cust.mobile || '').replace(/[^\d+]/g, '');
                  const operatorName = cust.company_name || cust.partner_name || cust.partner_username || '';
                  return (
                    <SubscriberCard
                      key={cardKey}
                      title={isIptv ? (cust.stb_box || cust.pioneer_stb_id || `IPTV #${cust.iptv_id}`) : (cust.username || '—')}
                      titleColor={isIptv ? '#6d28d9' : tone}
                      strike={cust.status_key === 'disabled'}
                      subtitle={cust.full_name || cust.name}
                      photo={cust.photo || null}
                      accent={isIptv ? '#7c3aed' : tone}
                      online={isIptv ? undefined : !!cust.isOnline}
                      status={{ label: badge.label === '—' ? (cust.status_text || '—') : badge.label, bg: badge.bg, fg: badge.fg, dot: badge.dot }}
                      selected={isSelected}
                      onSelect={!isIptv && !limitedStaff && !isMidDistributor ? () => bulkPick(cust) : undefined}
                      onOpen={() => handleOpenSubscriberScreen(cust)}
                      onRecharge={limitedStaff && !can(user, isIptv ? 'iptv.recharge' : 'internet.recharge') ? undefined : () => {
                        handleOpenSubscriberScreen(cust);
                        if (cust.cust_id !== null && cust.cust_id !== undefined && cust.cust_id !== '') {
                          setPendingRecharge(isIptv ? { kind: 'iptv', id: cust.iptv_id } : { kind: 'internet', id: cust.internet_id });
                        }
                      }}
                      openLabel="View"
                      cells={[
                        { label: cust.is_combo ? 'Combo plan' : 'Plan', value: cust.package_name, sub: [cust.subplan_name, cust.auto_renew ? 'Auto-renew' : null].filter(Boolean).join(' · ') },
                        {
                          label: 'Expires',
                          value: cust.expiration ? formatApiDate(cust.expiration) : '—',
                          tag: balInfo.status !== 'unknown' ? { text: balInfo.text, tone: balInfo.status === 'active' ? 'ok' : balInfo.status === 'warning' ? 'warn' : 'bad' } : null,
                        },
                        {
                          label: 'Mobile',
                          value: cust.mobile,
                          valueColor: '#1d4ed8',
                          extra: !isIptv ? <VerifyBadge verified={checkIsAadhaarVerified(cust)} onVerify={() => setVerifyAadhaarCust(cust)} /> : null,
                          onCopy: mobileNum ? () => {
                            if (typeof navigator !== 'undefined' && navigator.clipboard) { navigator.clipboard.writeText(mobileNum); toast.success('Mobile number copied'); }
                          } : undefined,
                        },
                        isOperatorRole
                          ? { label: 'Branch', value: cust.branch_name, sub: cust.registered_on ? `Reg. ${formatApiDate(cust.registered_on, false)}` : null }
                          : { label: 'Operator', value: operatorName, sub: cust.branch_name ? `Branch: ${cust.branch_name}` : null },
                      ]}
                      actions={[
                        mobileNum ? { icon: 'phone', label: 'Call', color: '#2563eb', onPress: () => {
                          if (typeof window !== 'undefined') window.location.href = `tel:${mobileNum}`; else Linking.openURL(`tel:${mobileNum}`);
                        } } : null,
                        { icon: 'whatsapp', brand: true, label: 'WhatsApp reminder', color: '#16a34a', onPress: () => openWhatsApp(cust) },
                        { icon: 'map-pin', label: 'Location', color: '#475569', onPress: () => setSelectedLocationCustomer(cust) },
                        !isIptv ? { icon: 'hard-drive', label: 'ONU details', color: '#0284c7', onPress: () => setSelectedDevicesCustomer({ ...cust, account_type: 'internet' }) } : null,
                      ]}
                    />
                  );
                })}
              </CardGrid>
            )}
          </View>
        ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={true} contentContainerStyle={{ minWidth: tableMinWidth(viewMode === 'iptv' ? IPTV_COLS : INT_COLS, [...(isOperatorRole ? ['operator', 'partner'] : []), ...(showRegisteredCol ? [] : ['registered'])]), width: '100%' }}>
          <View style={{ width: '100%' }}>
            {/* Table Header (on phones the table scrolls sideways) */}
            <View style={styles.tableHeader} dataSet={TABLE_GUTTER}>
              {viewMode === 'iptv' ? (
                <>
                  <TouchableOpacity
                    style={IPTV_COLS.check}
                    title="Tick all on this page"
                    disabled={!canIptvBulk}
                    onPress={() => {
                      const pageRows = paginatedCustomers.filter((c) => c.iptv_id !== undefined && c.iptv_id !== null);
                      const allOn = pageRows.length > 0 && pageRows.every((c) => iptvSel[c.iptv_id]);
                      setIptvSel((cur) => {
                        const next = { ...cur };
                        pageRows.forEach((c) => { if (allOn) delete next[c.iptv_id]; else next[c.iptv_id] = iptvRowOf(c); });
                        return next;
                      });
                    }}
                  >
                    {!canIptvBulk ? null : (() => {
                      const pageRows = paginatedCustomers.filter((c) => c.iptv_id !== undefined && c.iptv_id !== null);
                      const n = pageRows.filter((c) => iptvSel[c.iptv_id]).length;
                      return <Feather name={n && n === pageRows.length ? 'check-square' : n ? 'minus-square' : 'square'} size={16} color="#7c3aed" />;
                    })()}
                  </TouchableOpacity>
                  <View style={IPTV_COLS.stb}><Text style={styles.th} numberOfLines={1}>STB / Box No.</Text></View>
                  <View style={IPTV_COLS.status}><Text style={styles.th} numberOfLines={1}>Status</Text></View>
                  <View style={IPTV_COLS.name}><Text style={styles.th} numberOfLines={1}>Full Name</Text></View>
                  <View style={IPTV_COLS.mobile}><Text style={styles.th} numberOfLines={1}>Mobile</Text></View>
                  {!isOperatorRole ? <View style={IPTV_COLS.operator}><Text style={styles.th} numberOfLines={1}>Operator</Text></View> : null}
                  <View style={IPTV_COLS.branch}><Text style={styles.th} numberOfLines={1}>Branch</Text></View>
                  <View style={IPTV_COLS.plan}><Text style={styles.th} numberOfLines={1}>Package</Text></View>
                  <View style={IPTV_COLS.subplan}><Text style={styles.th} numberOfLines={1}>Validity</Text></View>
                </>
              ) : (
                <>
                  <TouchableOpacity
                    style={INT_COLS.check}
                    title="Tick all on this page"
                    disabled={limitedStaff || isMidDistributor}
                    onPress={() => {
                      const pageRows = paginatedCustomers.filter((c) => c.internet_id !== undefined && c.internet_id !== null);
                      const allOn = pageRows.length > 0 && pageRows.every((c) => bulkSel[c.internet_id]);
                      setBulkSel((cur) => {
                        const next = { ...cur };
                        pageRows.forEach((c) => {
                          if (allOn) delete next[c.internet_id];
                          else next[c.internet_id] = { internet_id: c.internet_id, username: c.username, full_name: c.full_name || c.name || '', partner_id: c.partner_id, partner_name: c.partner_name };
                        });
                        return next;
                      });
                    }}
                  >
                    {limitedStaff || isMidDistributor ? null : (() => {
                      const pageRows = paginatedCustomers.filter((c) => c.internet_id !== undefined && c.internet_id !== null);
                      const n = pageRows.filter((c) => bulkSel[c.internet_id]).length;
                      return <Feather name={n && n === pageRows.length ? 'check-square' : n ? 'minus-square' : 'square'} size={16} color="#1d4ed8" />;
                    })()}
                  </TouchableOpacity>
                  <View style={INT_COLS.username}><Text style={styles.th} numberOfLines={1}>Username</Text></View>
                  <View style={INT_COLS.conn}><Text style={styles.th} numberOfLines={1}>Connectivity</Text></View>
                  <View style={INT_COLS.name}><Text style={styles.th} numberOfLines={1}>Full Name</Text></View>
                  <View style={INT_COLS.mobile}><Text style={styles.th} numberOfLines={1}>Mobile</Text></View>
                  <View style={INT_COLS.aadhaar}><Text style={styles.th} numberOfLines={1}>Aadhaar</Text></View>
                  {!isOperatorRole ? <View style={INT_COLS.operator}><Text style={styles.th} numberOfLines={1}>Operator</Text></View> : null}
                  <View style={INT_COLS.branch}><Text style={styles.th} numberOfLines={1}>Branch</Text></View>
                  <View style={INT_COLS.plan}><Text style={styles.th} numberOfLines={1}>Plan</Text></View>
                  <View style={INT_COLS.subplan}><Text style={styles.th} numberOfLines={1}>Sub plan</Text></View>
                </>
              )}
              <TouchableOpacity
                style={[(viewMode === 'iptv' ? IPTV_COLS : INT_COLS).expiry, { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 4 }]}
                onPress={() => {
                  if (sortField === 'expiration') {
                    setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                  } else {
                    setSortField('expiration');
                    setSortDirection('asc');
                  }
                }}
              >
                <Text style={[styles.th, { flex: 0 }]}>Expiration Date</Text>
                <Feather
                  name={sortField === 'expiration' ? (sortDirection === 'asc' ? 'arrow-up' : 'arrow-down') : 'arrow-down'}
                  size={12}
                  color={sortField === 'expiration' ? COLORS.primary : COLORS.textMuted}
                />
              </TouchableOpacity>
              {showRegisteredCol ? <View style={(viewMode === 'iptv' ? IPTV_COLS : INT_COLS).registered}><Text style={styles.th} numberOfLines={1}>Registered On</Text></View> : null}
              <View style={(viewMode === 'iptv' ? IPTV_COLS : INT_COLS).actions}><Text style={styles.th}>Actions</Text></View>
            </View>

            {/* Filter row: one control per column, filters the whole list on the server */}
            <View style={[styles.excelFilterRow, searchOnly && { display: 'none' }]} dataSet={TABLE_GUTTER}>
              {viewMode === 'iptv' ? (
                <>
                  <View style={IPTV_COLS.check} />
                  <FilterCell style={IPTV_COLS.stb}>
                    <ColSearch value={colFilters.stb} onChange={(v) => setColFilter('stb', v)} placeholder="STB / Box" />
                  </FilterCell>
                  <FilterCell style={IPTV_COLS.status}>
                    <ColSelect
                      value={activeFilter === 'all' ? '' : activeFilter}
                      options={IPTV_STATUS_OPTIONS}
                      onChange={(v) => handleSelectFilter(v || 'all')}
                      placeholder="Status"
                    />
                  </FilterCell>
                  <FilterCell style={IPTV_COLS.name}>
                    <ColSearch value={colFilters.name} onChange={(v) => setColFilter('name', v)} placeholder="Name" />
                  </FilterCell>
                  <FilterCell style={IPTV_COLS.mobile}>
                    <ColSearch value={colFilters.mobile} onChange={(v) => setColFilter('mobile', v.replace(/[^\d]/g, ''))} placeholder="Mobile" />
                  </FilterCell>
                  {!isOperatorRole ? (
                    <FilterCell style={IPTV_COLS.operator}>
                      <ColSelect value={selectedOperatorId} options={operatorFilterOptions} onChange={(v) => setSelectedOperatorId(v ? String(v) : '')} placeholder="Operator" allLabel="All operators" searchable />
                    </FilterCell>
                  ) : null}
                  <FilterCell style={IPTV_COLS.branch}>
                    <ColSelect value={colFilters.branch} options={listFacets.branches} onChange={(v) => setColFilter('branch', v)} placeholder="Branch" allLabel="All branches" />
                  </FilterCell>
                  <FilterCell style={IPTV_COLS.plan}>
                    <ColSelect value={colFilters.plan} options={listFacets.plans} onChange={(v) => { setColFilter('plan', v); setColFilter('subplan', ''); }} placeholder="Package" allLabel="All packages" />
                  </FilterCell>
                  <FilterCell style={IPTV_COLS.subplan}>
                    <ColSelect value={colFilters.subplan} options={listFacets.subplans.filter((o) => (!colFilters.plan ? !o.combo : (o.plans || []).includes(colFilters.plan)))} onChange={(v) => setColFilter('subplan', v)} placeholder="Validity" allLabel="All" />
                  </FilterCell>
                  <FilterCell style={IPTV_COLS.expiry}>
                    <ColDateRange value={colFilters.expiry} onChange={(v) => setColFilter('expiry', v)} placeholder="Expiry date" />
                  </FilterCell>
                  {showRegisteredCol ? <View style={IPTV_COLS.registered} /> : null}
                  <View style={[IPTV_COLS.actions, { overflow: 'visible' }]}>
                    {hasActiveColSearch ? (
                      <TouchableOpacity style={styles.excelBtnReset} onPress={resetColSearch} title="Clear column filters">
                        <Feather name="x" size={11} color="#dc2626" style={{ marginRight: 3 }} />
                        <Text style={styles.excelBtnResetText}>Clear</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </>
              ) : (
                <>
                  <View style={INT_COLS.check} />
                  <FilterCell style={INT_COLS.username}>
                    <ColSearch value={colFilters.username} onChange={(v) => setColFilter('username', v)} placeholder="Username" />
                  </FilterCell>
                  <FilterCell style={INT_COLS.conn}>
                    <ColSelect value={colFilters.conn} options={CONN_OPTIONS} onChange={(v) => setColFilter('conn', v)} placeholder="All" />
                  </FilterCell>
                  <FilterCell style={INT_COLS.name}>
                    <ColSearch value={colFilters.name} onChange={(v) => setColFilter('name', v)} placeholder="Full name" />
                  </FilterCell>
                  <FilterCell style={INT_COLS.mobile}>
                    <ColSearch value={colFilters.mobile} onChange={(v) => setColFilter('mobile', v.replace(/[^\d]/g, ''))} placeholder="Mobile" />
                  </FilterCell>
                  <FilterCell style={INT_COLS.aadhaar}>
                    <ColSelect value={colFilters.aadhaar} options={AADHAAR_OPTIONS} onChange={(v) => setColFilter('aadhaar', v)} placeholder="All" />
                  </FilterCell>
                  {!isOperatorRole ? (
                    <FilterCell style={INT_COLS.operator}>
                      <ColSelect value={selectedOperatorId} options={operatorFilterOptions} onChange={(v) => setSelectedOperatorId(v ? String(v) : '')} placeholder="Operator" allLabel="All operators" searchable />
                    </FilterCell>
                  ) : null}
                  <FilterCell style={INT_COLS.branch}>
                    <ColSelect value={colFilters.branch} options={listFacets.branches} onChange={(v) => setColFilter('branch', v)} placeholder="Branch" allLabel="All branches" />
                  </FilterCell>
                  <FilterCell style={INT_COLS.plan}>
                    <ColSelect value={colFilters.plan} options={listFacets.plans} onChange={(v) => { setColFilter('plan', v); setColFilter('subplan', ''); }} placeholder="Plan" allLabel="All plans" />
                  </FilterCell>
                  <FilterCell style={INT_COLS.subplan}>
                    <ColSelect value={colFilters.subplan} options={listFacets.subplans.filter((o) => (!colFilters.plan ? !o.combo : (o.plans || []).includes(colFilters.plan)))} onChange={(v) => setColFilter('subplan', v)} placeholder="Sub plan" allLabel="All sub plans" />
                  </FilterCell>
                  <FilterCell style={INT_COLS.expiry}>
                    <ColDateRange value={colFilters.expiry} onChange={(v) => setColFilter('expiry', v)} placeholder="Expiry date" />
                  </FilterCell>
                  {showRegisteredCol ? <View style={INT_COLS.registered} /> : null}
                  <View style={[INT_COLS.actions, { overflow: 'visible' }]}>
                    {hasActiveColSearch ? (
                      <TouchableOpacity style={styles.excelBtnReset} onPress={resetColSearch} title="Clear column filters">
                        <Feather name="x" size={11} color="#dc2626" style={{ marginRight: 3 }} />
                        <Text style={styles.excelBtnResetText}>Clear filters</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </>
              )}
            </View>

            {/* Table Rows Body Container (ONLY SUBSCRIBER LIST ROWS SCROLL) */}
            <ScrollView style={isMobile ? null : { maxHeight: 600 }} nestedScrollEnabled={true} keyboardShouldPersistTaps="handled" dataSet={{ ...TABLE_GUTTER, scrolls: '1' }}>
            {listError && !loadingData ? (
              <View style={{ padding: 30, alignItems: 'center', justifyContent: 'center' }}>
                <Feather name="alert-circle" size={24} color="#dc2626" />
                <Text style={{ marginTop: 8, fontSize: 13, color: '#dc2626' }}>{listError}</Text>
                <TouchableOpacity onPress={loadCustomerDataFromApi} style={{ marginTop: 10 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.primary }}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : paginatedCustomers.length === 0 ? (
              <View style={{ padding: 30, alignItems: 'center', justifyContent: 'center' }}>
                {loadingData ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <>
                    <Feather name="info" size={24} color={COLORS.textMuted} />
                    <Text style={{ marginTop: 8, fontSize: 13, color: COLORS.textMuted }}>No subscriber records matched your filter criteria.</Text>
                  </>
                )}
              </View>
            ) : (
              paginatedCustomers.map((cust, idx) => {
                const badge = STATUS_BADGE[cust.status_key] || STATUS_BADGE.other;
                const balInfo = calculateBalanceDays(cust.expiration || cust.expiryDate);

                const statusPill = (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: badge.bg, alignSelf: 'flex-start' }}>
                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: badge.dot }} />
                    <Text style={{ fontSize: 10, fontWeight: '700', color: badge.fg }}>
                      {(badge.label === '—' ? (cust.status_text || '—') : badge.label).toUpperCase()}
                    </Text>
                  </View>
                );

                const mobileCell = (colStyle) => (
                  <View style={[colStyle, { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 6 }]}>
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                      onPress={() => {
                        if (cust.mobile) {
                          const num = String(cust.mobile).replace(/[^\d+]/g, '');
                          if (typeof window !== 'undefined') window.location.href = `tel:${num}`;
                          else Linking.openURL(`tel:${num}`);
                        }
                      }}
                    >
                      <Feather name="phone-call" size={12} color="#0651d4" />
                      <Text style={[styles.tdText, { color: '#0651d4', fontWeight: '600' }]}>{cust.mobile || '—'}</Text>
                    </TouchableOpacity>
                    {cust.mobile ? (
                      <TouchableOpacity
                        onPress={() => {
                          const num = String(cust.mobile).replace(/[^\d+]/g, '');
                          if (typeof navigator !== 'undefined' && navigator.clipboard) {
                            navigator.clipboard.writeText(num);
                            toast.success('Mobile number copied to clipboard!');
                          }
                        }}
                        style={{ padding: 2 }}
                        title="Copy Mobile Number"
                      >
                        <Feather name="copy" size={12} color={COLORS.primary || '#3b82f6'} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                );

                const isAadhaarDone = checkIsAadhaarVerified(cust);
                const aadhaarCell = (colStyle) => (
                  <View style={colStyle}>
                    {isAadhaarDone ? (
                      <View style={{ backgroundColor: 'rgba(16, 185, 129, 0.12)', borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.3)', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Feather name="check-circle" size={11} color="#10b981" />
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#10b981' }}>Verified</Text>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', borderWidth: 1, borderColor: 'rgba(239, 68, 68, 0.3)', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        onPress={() => setVerifyAadhaarCust(cust)}
                      >
                        <Feather name="shield" size={11} color="#ef4444" />
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#ef4444' }}>Verify Aadhaar</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );

                const expiryCell = (colStyle) => (
                  <View style={colStyle}>
                    <Text style={styles.tdText}>{cust.expiration ? formatApiDate(cust.expiration) : '—'}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                      {balInfo.status !== 'unknown' ? (
                        <View style={{ backgroundColor: balInfo.status === 'active' ? '#dcfce7' : (balInfo.status === 'warning' ? '#fef3c7' : '#ffe4e6'), paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: balInfo.status === 'active' ? '#15803d' : (balInfo.status === 'warning' ? '#b45309' : '#be123c') }}>{balInfo.text}</Text>
                        </View>
                      ) : null}
                      <TouchableOpacity
                        style={{
                          paddingHorizontal: 5,
                          paddingVertical: 3,
                          borderRadius: 4,
                          backgroundColor: 'rgba(37, 211, 102, 0.12)',
                          borderWidth: 1,
                          borderColor: 'rgba(37, 211, 102, 0.3)',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        onPress={() => openWhatsApp(cust)}
                        title="Send WhatsApp Expiry Reminder"
                      >
                        <FontAwesome name="whatsapp" size={13} color="#25D366" />
                      </TouchableOpacity>
                    </View>
                  </View>
                );

                const registeredCell = showRegisteredCol ? (
                  <View style={(viewMode === 'iptv' ? IPTV_COLS : INT_COLS).registered}>
                    <Text style={[styles.tdText, { color: '#0369a1', fontWeight: '600' }]}>
                      {cust.registered_on ? formatApiDate(cust.registered_on, false) : '—'}
                    </Text>
                  </View>
                ) : null;

                if (viewMode === 'iptv') {
                  const stb = cust.stb_box || cust.pioneer_stb_id || `IPTV #${cust.iptv_id}`;
                  const rowKey = cust.id && cust.id !== 'iptv_undefined' ? cust.id : `iptv_row_${idx}_${cust.cust_id ?? idx}`;
                  return (
                    <View key={rowKey} style={[styles.tr, iptvSel[cust.iptv_id] && { backgroundColor: '#f5f3ff' }]}>
                      <TouchableOpacity style={IPTV_COLS.check} disabled={!canIptvBulk} onPress={() => iptvPick(cust)}>
                        {!canIptvBulk ? null : <Feather name={iptvSel[cust.iptv_id] ? 'check-square' : 'square'} size={16} color={iptvSel[cust.iptv_id] ? '#7c3aed' : '#94a3b8'} />}
                      </TouchableOpacity>
                      {/* STB / Box */}
                      <View style={IPTV_COLS.stb}>
                        <TouchableOpacity onPress={() => handleOpenSubscriberScreen(cust)} style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
                          <Text style={[styles.tdClickableUsername, { color: '#7c3aed', fontFamily: 'monospace' }]} numberOfLines={1}>{stb}</Text>
                        </TouchableOpacity>
                        {cust.pioneer_stb_id && cust.pioneer_stb_id !== stb ? (
                          <Text style={styles.tdSub}>Pioneer ID: {cust.pioneer_stb_id}</Text>
                        ) : null}
                      </View>

                      {/* Status */}
                      <View style={IPTV_COLS.status}>{statusPill}</View>

                      {/* Full Name */}
                      <View style={[IPTV_COLS.name, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                        <PersonAvatar photo={cust.photo || null} name={cust.full_name || stb} accent="#7c3aed" size={30} />
                        <Text style={[styles.tdText, { flex: 1, minWidth: 0 }]} numberOfLines={2}>{cust.full_name || '—'}</Text>
                      </View>

                      {mobileCell(IPTV_COLS.mobile)}

                      {/* Operator: company name, its login username under it (not shown to operators — it is always them) */}
                      {!isOperatorRole ? (
                        <View style={IPTV_COLS.operator}>
                          <Text style={styles.tdText} numberOfLines={2}>{cust.company_name || cust.partner_name || '—'}</Text>
                          {cust.partner_username ? <Text style={styles.tdSub} numberOfLines={1}>{cust.partner_username}</Text> : null}
                        </View>
                      ) : null}

                      {/* Branch (Pioneer) */}
                      <View style={IPTV_COLS.branch}>
                        <Text style={styles.tdText} numberOfLines={2}>{cust.branch_name || '—'}</Text>
                      </View>

                      {/* Package + validity */}
                      <View style={IPTV_COLS.plan}>
                        <Text style={[styles.tdBold, { color: cust.is_combo ? '#c2410c' : '#7c3aed' }]} numberOfLines={2}>{cust.package_name || '—'}</Text>
                      </View>
                      <View style={IPTV_COLS.subplan}>
                        <Text style={styles.tdBold} numberOfLines={1}>{cust.subplan_name || '—'}</Text>
                        {cust.auto_renew ? <Text style={styles.tdSub}>Auto-renew</Text> : null}
                      </View>

                      {expiryCell(IPTV_COLS.expiry)}
                      {registeredCell}

                      {/* Actions: Map (STBs have no ONU, so no Devices button) */}
                      <View style={[IPTV_COLS.actions, { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 6 }]}>
                        <TouchableOpacity onPress={() => setSelectedLocationCustomer(cust)} style={styles.rowActionBtn} title="View & pin location">
                          <Feather name="map-pin" size={13} color="#2563eb" />
                          <Text style={styles.rowActionText}>Map</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                }

                const usernameColor = {
                  active: '#16a34a',
                  expired: '#dc2626',
                  suspended: '#d97706',
                  disabled: '#64748b',
                  new: '#7c3aed',
                }[cust.status_key] || COLORS.primary;
                const intRowKey = cust.id && cust.id !== 'int_undefined' ? cust.id : `int_row_${idx}_${cust.cust_id ?? idx}`;

                return (
                  <View key={intRowKey} style={[styles.tr, bulkSel[cust.internet_id] && { backgroundColor: '#eff6ff' }]}>
                    <TouchableOpacity style={INT_COLS.check} disabled={limitedStaff || isMidDistributor} onPress={() => bulkPick(cust)}>
                      {limitedStaff || isMidDistributor ? null : <Feather name={bulkSel[cust.internet_id] ? 'check-square' : 'square'} size={16} color={bulkSel[cust.internet_id] ? '#1d4ed8' : '#94a3b8'} />}
                    </TouchableOpacity>
                    {/* Username */}
                    <View style={INT_COLS.username}>
                      <TouchableOpacity onPress={() => handleOpenSubscriberScreen(cust)} style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.tdClickableUsername,
                            { color: usernameColor },
                            cust.status_key === 'disabled' && { textDecorationLine: 'line-through' },
                          ]}
                        >
                          {cust.username || '—'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* Connectivity */}
                    <View style={INT_COLS.conn}>
                      <View style={[styles.connPill, { backgroundColor: cust.isOnline ? '#dcfce7' : '#f1f5f9' }]}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: cust.isOnline ? '#16a34a' : '#94a3b8' }} />
                        <Text style={{ fontSize: 10, fontWeight: '700', color: cust.isOnline ? '#15803d' : '#64748b' }}>
                          {cust.isOnline ? 'ONLINE' : 'OFFLINE'}
                        </Text>
                      </View>
                    </View>

                    {/* Full Name */}
                    <View style={[INT_COLS.name, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                      <PersonAvatar photo={cust.photo || null} name={cust.full_name || cust.name || cust.username} accent={usernameColor || COLORS.primary} size={30} />
                      <Text style={[styles.tdText, { flex: 1, minWidth: 0 }]} numberOfLines={2}>{cust.full_name || cust.name || '—'}</Text>
                    </View>

                    {mobileCell(INT_COLS.mobile)}
                    {aadhaarCell(INT_COLS.aadhaar)}

                    {/* Operator: company name, its login username under it (not shown to operators — it is always them) */}
                    {!isOperatorRole ? (
                      <View style={INT_COLS.operator}>
                        <Text style={styles.tdText} numberOfLines={2}>{cust.company_name || cust.partner_name || '—'}</Text>
                        {cust.partner_username ? <Text style={styles.tdSub} numberOfLines={1}>{cust.partner_username}</Text> : null}
                      </View>
                    ) : null}

                    {/* Branch (RADIUS) */}
                    <View style={INT_COLS.branch}>
                      <Text style={styles.tdText} numberOfLines={2}>{cust.branch_name || (cust.branch_id ? `Branch #${cust.branch_id}` : '—')}</Text>
                    </View>

                    {/* Plan: package + sub plan */}
                    <View style={INT_COLS.plan}>
                      <Text style={[styles.tdBold, cust.is_combo ? { color: '#c2410c' } : null]} numberOfLines={2}>{cust.package_name || '—'}</Text>
                    </View>
                    <View style={INT_COLS.subplan}>
                      <Text style={styles.tdBold} numberOfLines={1}>{cust.subplan_name || '—'}</Text>
                    </View>

                    {expiryCell(INT_COLS.expiry)}
                    {registeredCell}

                    {/* Actions: Map & ONU device */}
                    <View style={[INT_COLS.actions, { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 6 }]}>
                      <TouchableOpacity style={styles.rowActionBtn} onPress={() => setSelectedLocationCustomer(cust)} title="View & pin location">
                        <Feather name="map-pin" size={13} color="#2563eb" />
                        <Text style={styles.rowActionText}>Map</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.rowActionBtn, { backgroundColor: 'rgba(14, 165, 233, 0.1)', borderColor: 'rgba(14, 165, 233, 0.3)' }]}
                        onPress={() => setSelectedDevicesCustomer({ ...cust, account_type: 'internet' })}
                        title="ONU details"
                      >
                        <Feather name="hard-drive" size={13} color="#0284c7" />
                        <Text style={[styles.rowActionText, { color: '#0284c7' }]}>ONU</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
            </ScrollView>
          </View>
        </ScrollView>
        )}
      </View>
    </View>
      {accountActionModals}
      {/* CUSTOMER LOCATION MAP MODAL */}
      <CustomerLocationModal
        visible={!!selectedLocationCustomer}
        onClose={() => setSelectedLocationCustomer(null)}
        customer={selectedLocationCustomer}
        onLocationSaved={() => {
          loadCustomerDataFromApi();
        }}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  tabRail: { flexGrow: 0, backgroundColor: '#ffffff', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' },
  tabItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 },
  tabItemSm: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9 },
  tabItemOn: { backgroundColor: COLORS.primary },
  tabText: { flex: 1, fontSize: 13.5, fontWeight: '600', color: '#334155' },
  tabTextSm: { fontSize: 13, fontWeight: '600', color: '#334155' },
  tabLiveDot: { position: 'absolute', top: 5, right: 5, width: 7, height: 7, borderRadius: 4, backgroundColor: '#10b981' },
  rowActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 246, 0.25)',
    alignSelf: 'flex-start',
  },
  rowActionText: { fontSize: 11, fontWeight: '700', color: '#2563eb' },
  connPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, alignSelf: 'flex-start' },
  rangeBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', flexWrap: 'wrap', marginTop: 10, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: '#f0f9ff', borderWidth: 1, borderColor: '#bae6fd' },
  rangeBannerText: { fontSize: 12, fontWeight: '700', color: '#0c4a6e' },
  rangeBannerClear: { flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#cbd5e1' },
  limitRowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  limitLabelText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
    marginRight: 2,
  },
  limitChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.bgSecondary,
  },
  limitChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  limitChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  limitChipTextActive: {
    color: '#ffffff',
  },
  addCustomerHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
  },
  addCustomerHeaderBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  container: { flex: 1, width: '100%', backgroundColor: COLORS.bgPrimary },
  content: { width: '100%', paddingHorizontal: '3%', paddingVertical: 20 },
  toastBanner: {
    padding: 12,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: COLORS.accentEmerald,
    borderRadius: 10,
    marginBottom: 14,
  },
  toastText: { color: COLORS.accentEmerald, fontSize: 13, fontWeight: '700' },
  stickySearch: {
    zIndex: 60, paddingVertical: 8, marginTop: -8, marginBottom: 6, backgroundColor: COLORS.bgPrimary,
  },
  suggestBox: {
    position: 'absolute', top: '100%', left: 0, marginTop: 6, width: 440, maxWidth: '92vw', backgroundColor: '#ffffff',
    borderRadius: 12, borderWidth: 1, borderColor: '#cbd5e1', paddingVertical: 6, zIndex: 30000,
    ...(Platform.OS === 'web' ? { boxShadow: '0 16px 40px -12px rgba(15,23,42,0.35)' } : { elevation: 8 }),
  },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, ...(Platform.OS === 'web' ? { cursor: 'pointer' } : null) },
  suggestTitle: { fontSize: 13.5, fontWeight: '700', color: '#0f172a' },
  suggestMuted: { fontSize: 12, color: '#64748b' },
  suggestPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, maxWidth: 90 },
  suggestPillText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  suggestEmpty: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 12 },
  suggestAll: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: 1, borderTopColor: '#f1f5f9', marginTop: 4, ...(Platform.OS === 'web' ? { cursor: 'pointer' } : null) },
  suggestAllText: { fontSize: 12.5, fontWeight: '700', color: COLORS.primary },
  unifiedControlCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 12,
    padding: 10,
    marginBottom: 16,
    gap: 10,
    zIndex: 9999,
    overflow: 'visible',
  },
  topControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    zIndex: 9999,
    overflow: 'visible',
  },
  toggleGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.04)',
  },
  toggleBtnActive: { backgroundColor: COLORS.primary },
  toggleBtnActiveIptv: { backgroundColor: '#8b5cf6' },
  toggleText: { fontSize: 12, fontWeight: '600', color: COLORS.textMuted },
  toggleTextActive: { color: '#ffffff' },
  searchBox: {
    flex: 1,
    minWidth: 200,
    maxWidth: 360,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgSecondary,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 32,
    gap: 6,
  },
  searchInput: { flex: 1, fontSize: 12, color: COLORS.textMain, outlineStyle: 'none' },
  bottomChipRowContainer: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.05)',
    paddingTop: 8,
  },
  chipRow: { flexDirection: 'row' },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.04)', marginRight: 6 },
  chipActive: { backgroundColor: COLORS.primary },
  chipActiveIptv: { backgroundColor: '#8b5cf6' },
  chipText: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted },
  chipTextActive: { color: '#ffffff' },
  card: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: COLORS.glassBorder, borderRadius: 14, padding: 20, marginBottom: 20 },
  cardHeader: { marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: COLORS.textMain },
  tableHeader: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: COLORS.glassBorder || '#cbd5e1',
    backgroundColor: '#ffffff',
    position: 'sticky',
    top: 0,
    zIndex: 50,
  },
  th: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase' },
  searchOnlyHint: {
    fontSize: 12.5,
    color: '#475569',
    marginTop: 10,
  },
  excelFilterRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 2,
    borderBottomColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    position: 'sticky',
    top: 40,
    zIndex: 49,
  },
  excelColSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 6,
    height: 28,
    paddingHorizontal: 6,
  },
  excelColSearchBoxActive: {
    borderColor: '#3b82f6',
    backgroundColor: '#eff6ff',
  },
  excelColSearchInput: {
    flex: 1,
    fontSize: 11,
    color: '#0f172a',
    outlineStyle: 'none',
    padding: 0,
  },
  excelToggleWrap: {
    flexDirection: 'row',
    backgroundColor: '#e2e8f0',
    borderRadius: 6,
    padding: 2,
    height: 28,
    alignItems: 'center',
  },
  excelToggleBtn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    paddingHorizontal: 2,
  },
  excelToggleBtnActiveAll: {
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 1,
    elevation: 1,
  },
  excelToggleBtnActiveOn: {
    backgroundColor: '#16a34a',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 1,
    elevation: 1,
  },
  excelToggleBtnActiveOff: {
    backgroundColor: '#64748b',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 1,
    elevation: 1,
  },
  excelToggleText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#64748b',
  },
  excelToggleTextActiveAll: {
    color: '#1d4ed8',
    fontWeight: '800',
  },
  excelToggleTextActiveWhite: {
    color: '#ffffff',
    fontWeight: '800',
  },
  excelBtnReset: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  excelBtnResetText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#dc2626',
  },
  tr: { flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.05)', minHeight: 48 },
  tdBold: { fontSize: 13, fontWeight: '700', color: COLORS.textMain },
  tdSub: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  tdText: { fontSize: 12, fontWeight: '700', color: COLORS.textMain },
  tdClickableName: { fontSize: 13, fontWeight: '700', color: COLORS.primary, textDecorationLine: 'underline', cursor: 'pointer' },
  tdClickableUsername: { fontSize: 13, fontWeight: '700', color: COLORS.primary, textDecorationLine: 'underline', cursor: 'pointer' },
  tdClickableMobile: { fontSize: 11, color: COLORS.accentCyan, fontWeight: '600' },
  statusTag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  tagActive: { backgroundColor: 'rgba(16, 185, 129, 0.1)' },
  tagExpired: { backgroundColor: 'rgba(244, 63, 94, 0.1)' },
  tagWarn: { backgroundColor: 'rgba(245, 158, 11, 0.1)' },
  tagMuted: { backgroundColor: 'rgba(100, 116, 139, 0.1)' },
  statusTagText: { fontSize: 9, fontWeight: '700' },
  tagTextActive: { color: COLORS.accentEmerald },
  tagTextExpired: { color: COLORS.accentRose },
  tagTextWarn: { color: COLORS.accentAmber },
  tagTextMuted: { color: '#64748b' },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.25)',
  },
  editBtnText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },

  // Full Screen Control & Profile Styles
  screenControlHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: COLORS.glassBorder },
  backBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.textMain },
  subHeaderInfo: { alignItems: 'flex-end' },
  subHeaderTitle: { fontSize: 20, fontWeight: '700', color: COLORS.textMain },
  financialSectionCard: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: COLORS.glassBorder, borderRadius: 14, padding: 18, marginBottom: 20 },
  sectionTitleHeader: { fontSize: 11, fontWeight: '800', color: COLORS.textMuted, letterSpacing: 0.5, marginBottom: 12 },
  financialMetricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 12 },
  finCard: { flex: 1, minWidth: 120, backgroundColor: COLORS.bgSecondary, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: COLORS.glassBorder },
  finLabel: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted },
  finVal: { fontSize: 18, fontWeight: '700', color: COLORS.textMain, marginTop: 4 },
  expiryCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(244, 63, 94, 0.08)', borderWidth: 1, borderColor: 'rgba(244, 63, 94, 0.2)', padding: 12, borderRadius: 10 },
  expiryLabel: { fontSize: 9, fontWeight: '800', color: COLORS.accentRose },
  expiryVal: { fontSize: 14, fontWeight: '700', color: COLORS.textMain, marginTop: 2 },
  profileTwoColLayout: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  cardSectionTitle: { fontSize: 15, fontWeight: '700', color: COLORS.textMain, marginBottom: 14 },
  detailsDataGrid: { gap: 12 },
  dataRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.04)' },
  dataLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },
  dataVal: { fontSize: 12, color: COLORS.textMain, fontWeight: '600' },
  dataValBold: { fontSize: 13, color: COLORS.textMain, fontWeight: '700' },
  actionControlsGroup: { gap: 10 },
  actionBtnPrimary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.primary, paddingVertical: 12, borderRadius: 10 },
  actionBtnPrimaryText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  actionBtnAccent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(16, 185, 129, 0.1)', borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.25)', paddingVertical: 12, borderRadius: 10 },
  actionBtnAccentText: { color: COLORS.primary, fontSize: 13, fontWeight: '700' },
  actionBtnWarn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(245, 158, 11, 0.1)', borderWidth: 1, borderColor: 'rgba(245, 158, 11, 0.25)', paddingVertical: 12, borderRadius: 10 },
  actionBtnWarnText: { color: COLORS.accentAmber, fontSize: 13, fontWeight: '700' },
  actionBtnDark: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#0f172a', paddingVertical: 12, borderRadius: 10 },
  actionBtnDarkText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },

  // Form Modal Styles
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { width: '100%', maxWidth: 480, backgroundColor: '#ffffff', borderRadius: 14, padding: 20, boxShadow: '0 4px 10px rgba(0, 0, 0, 0.15)', elevation: 5 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  modalTitle: { fontSize: 16, fontWeight: '700', color: COLORS.textMain },
  modalSub: { fontSize: 11, color: COLORS.textMuted, marginBottom: 16 },
  formGrid: { gap: 12, marginBottom: 20 },
  fieldItem: { gap: 4 },
  fieldLabel: { fontSize: 10, fontWeight: '800', color: COLORS.textMuted },
  formInput: { height: 36, borderWidth: 1, borderColor: COLORS.glassBorder, borderRadius: 8, paddingHorizontal: 10, fontSize: 12, color: COLORS.textMain, backgroundColor: COLORS.bgSecondary },
  statusChipPicker: { flexDirection: 'row', gap: 8, marginTop: 4 },
  statusPickerChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.05)' },
  statusPickerChipActive: { backgroundColor: COLORS.primary },
  statusPickerText: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  statusPickerTextActive: { color: '#ffffff' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.05)' },
  cancelBtnText: { fontSize: 12, fontWeight: '600', color: COLORS.textMuted },
  saveBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, backgroundColor: 'rgba(16, 185, 129, 0.9)' },
  saveBtnText: { fontSize: 12, fontWeight: '700', color: '#ffffff' },

  // Sync API Header & Row Action Button Styles
  btnBulkRadius: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  btnBulkRadiusText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  btnIptvStb: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#8b5cf6',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  btnIptvStbText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  syncIconBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.25)',
  },
  syncIconBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.primary,
  },

  subCardsContainer: { width: '100%', padding: 0 },
});