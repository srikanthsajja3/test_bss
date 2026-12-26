import { BillCycleForm } from './partners/BillCycleTile';
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, useWindowDimensions, ActivityIndicator, Platform } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../constants/theme';
import { OneBssApi } from '../services/oneBssApi';
import { toast } from './toast/toast';
import { Dropdown, SearchSelect } from './internet/shared';

// Hierarchy: Super Admin > Super Distributor > Distributor > Sub Distributor > Operator.
// The three middle levels are "admin" accounts (admin_level 1-3). A partner can be created under the
// super admin or any partner of a HIGHER level (levels may be skipped, e.g. a Distributor directly
// under the super admin). parentLevel = the usual parent's level (used as the default).
// Operator defaults (the usual values - can be changed in the form)
const DEFAULT_RADIUS_BASE_URL = 'https://admin.polfibernet.in';
const DEFAULT_OTT_FRANCHISE_ID = 'Stremfidigital';

const LEVEL_TYPES = [
  { id: 'sd', label: 'Super Distributor', role: 'admin', parentLevel: 0, icon: 'award' },
  { id: 'd', label: 'Distributor', role: 'admin', parentLevel: 1, icon: 'shield' },
  { id: 'subd', label: 'Sub Distributor', role: 'admin', parentLevel: 2, icon: 'git-branch' },
  // Operator: the classic form - an existing RADIUS partner + branch (URL / token), IPTV, OTT.
  // (Creating the partner in RADIUS too is the separate "Add Operator" page.)
  { id: 'op', label: 'Operator', role: 'operator', parentLevel: 3, icon: 'user' },
];

export const CreateAccountModal = ({ visible, onClose, initialRole = 'operator', onAccountCreated, canCreateAdmin = false, parentId = null }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  const [role, setRole] = useState('admin');
  const isOperatorRole = role !== 'admin';
  // operator: its bill cycle (dates, entire month / pro-rated) - bill_cycle_lib.php
  const [billCycle, setBillCycle] = useState({ enabled: false, days: [], mode: 'entire' });
  // Where the new partner goes: its level and its parent ('' = directly under the super admin)
  const [levelType, setLevelType] = useState('sd');
  const [parentSel, setParentSel] = useState(parentId ? String(parentId) : '');
  const [adminList, setAdminList] = useState([]);
  const levelDef = LEVEL_TYPES.find((t) => t.id === levelType) || LEVEL_TYPES[0];
  const newLevel = levelDef.role === 'admin' ? levelDef.parentLevel + 1 : 4; // 1..3, operator = 4
  const parentOptions = [
    { value: '', label: 'Super Admin (directly)' },
    ...adminList
      .filter((a) => Number(a.admin_level || 0) > 0 && Number(a.admin_level) < newLevel && String(a.status || 'enabled') === 'enabled')
      .map((a) => ({ value: String(a.partner_id), label: `${a.hierarchy_label || 'Admin'} — ${a.partner_name} (#${a.partner_id})` })),
  ];
  const chooseLevel = (id) => {
    const def = LEVEL_TYPES.find((t) => t.id === id);
    setLevelType(id);
    setRole(def.role);
    // keep the parent only if it is valid for the new level
    setParentSel((cur) => {
      if (def.role === 'operator' || !cur) return cur;
      const a = adminList.find((x) => String(x.partner_id) === String(cur));
      return a && Number(a.admin_level) < def.parentLevel + 1 ? cur : '';
    });
  };
  
  // 1. Basic Operator Identity & Contact
  const [partnerName, setPartnerName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [region, setRegion] = useState('');

  // 2. Authentication Login Block
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [defaultPw, setDefaultPw] = useState({ state: 'idle', value: '' });
  const [showPw, setShowPw] = useState(false);

  // 3. RADIUS Internet Mapping Block (Dynamic from API)
  const [internetBaseUrl, setInternetBaseUrl] = useState('');
  const [internetToken, setInternetToken] = useState('');
  const [internetPartnerId, setInternetPartnerId] = useState('');
  const [internetBranchId, setInternalBranchId] = useState('');

  // Dynamic RADIUS Partner & Branch Dropdown Selection State
  const [fetchingPartners, setFetchingPartners] = useState(false);
  const [partnerList, setPartnerList] = useState([]);
  const [fetchingBranches, setFetchingBranches] = useState(false);
  const [branchList, setBranchList] = useState([]);
  const [apiError, setApiError] = useState('');
  const [manualMode, setManualMode] = useState(false);

  // Dropdown Open/Close states for custom web select pickers
  const [partnerDropdownOpen, setPartnerDropdownOpen] = useState(false);
  const [branchDropdownOpen, setBranchDropdownOpen] = useState(false);

  // 4. IPTV Mapping Block
  const DEFAULT_IPTV_BASE_URL = 'https://admin.pioneerdigitaltv.in/api/t4b6lNZu0nWCuC8G/';
  const [iptvBaseUrl, setIptvBaseUrl] = useState(DEFAULT_IPTV_BASE_URL);
  const [iptvKey, setIptvKey] = useState('');
  const [iptvOperatorId, setIptvOperatorId] = useState('');
  // IPTV panel's company + operators for the typed key (iptv_company_info.php -> getcompanyinfo)
  const [iptvInfo, setIptvInfo] = useState({ status: 'idle', message: '', company: null, operators: [] }); // idle | loading | ok | error
  const [iptvManualId, setIptvManualId] = useState(false);
  const [ottFranchiseId, setOttFranchiseId] = useState('');
  // one wallet, or separate Internet / IPTV / OTT wallets (login_credentials.wallet_type)
  const [walletMode, setWalletMode] = useState('single');
  // RADIUS token must not belong to another operator: checked when the field is left
  const [tokenCheck, setTokenCheck] = useState({ status: 'idle', message: '' }); // idle | checking | ok | taken | error
  const [iptvBranchId, setIptvBranchId] = useState('');

  const [roleDropdownOpen, setRoleDropdownOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Reset all fields whenever the modal opens
  useEffect(() => {
    if (visible) {
      // "Add Operator" opens this form on the Operator level
      const asOperator = initialRole === 'operator';
      setRole(asOperator ? 'operator' : 'admin');
      setLevelType(asOperator ? 'op' : 'sd');
      // the default partner password, shown read-only
      setDefaultPw({ state: 'loading', value: '' });
      OneBssApi.operatorCreateContext().then((res) => {
        setDefaultPw(res.ok && res.data?.default_password ? { state: 'ok', value: res.data.default_password } : { state: 'error', value: '' });
        if (res.ok && res.data?.radius_base_url) setInternetBaseUrl((cur) => (!cur || cur === DEFAULT_RADIUS_BASE_URL ? res.data.radius_base_url : cur));
      });
      setParentSel(parentId ? String(parentId) : '');
      if (canCreateAdmin) {
        OneBssApi.getPartners('admin').then((res) => {
          const list = res.ok && Array.isArray(res.data) ? res.data : [];
          setAdminList(list);
          // "Add ... under this admin": the level follows the parent's level
          if (parentId && initialRole !== 'operator') {
            const parent = list.find((a) => String(a.partner_id) === String(parentId));
            if (parent) {
              const lvl = Number(parent.admin_level || 0);
              const t = LEVEL_TYPES.find((x) => x.parentLevel === lvl && x.role === 'admin');
              if (t) {
                setLevelType(t.id);
                setRole('admin');
              }
            }
          }
        });
      }
      setError('');
      setPartnerName('');
      setCompanyName('');
      setMobile('');
      setEmail('');
      setRegion('');
      setUsername('');
      setPassword('');
      setInternetBaseUrl(DEFAULT_RADIUS_BASE_URL);
      setOttFranchiseId(DEFAULT_OTT_FRANCHISE_ID);
      setShowPw(false);
      setInternetToken('');
      setTokenCheck({ status: 'idle', message: '' });
      setWalletMode('single');
      setInternetPartnerId('');
      setInternalBranchId('');
      setPartnerList([]);
      setBranchList([]);
      setApiError('');
      setManualMode(false);
      setIptvBaseUrl(DEFAULT_IPTV_BASE_URL);
      setIptvKey('');
      setIptvOperatorId('');
      setIptvInfo({ status: 'idle', message: '', company: null, operators: [] });
      setIptvManualId(false);
      setIptvBranchId('');
      setPartnerDropdownOpen(false);
      setBranchDropdownOpen(false);
      setRoleDropdownOpen(false);
    }
  }, [visible, initialRole, parentId]);

  // As soon as an IPTV key is entered, load that company's operators for the IPTV OPERATOR ID list
  const loadIptvOperators = async (key = iptvKey, base = iptvBaseUrl) => {
    const k = String(key || '').trim();
    if (k.length < 8) {
      setIptvInfo({ status: 'idle', message: '', company: null, operators: [] });
      return;
    }
    setIptvInfo((prev) => ({ ...prev, status: 'loading', message: '' }));
    const res = await OneBssApi.getIptvCompanyInfo(base, k);
    if (!res.ok) {
      setIptvInfo({ status: 'error', message: res.data?.message || 'Could not load the IPTV operators', company: null, operators: [] });
      setIptvOperatorId(''); // an id picked for another key must not be saved with this one
      return;
    }
    const company = res.data.company || null;
    const operators = Array.isArray(res.data.operators) ? res.data.operators : [];
    setIptvInfo({ status: 'ok', message: res.data.message || '', company, operators });
    // keep a valid choice; a company with exactly one operator is picked for you
    setIptvOperatorId((cur) => {
      const ids = [company?.id, ...operators.map((o) => o.id)].filter(Boolean).map(String);
      if (cur && ids.includes(String(cur))) return cur;
      return operators.length === 1 ? String(operators[0].id) : '';
    });
  };
  useEffect(() => {
    if (!visible) return undefined;
    const t = setTimeout(() => loadIptvOperators(iptvKey, iptvBaseUrl), 700);
    return () => clearTimeout(t);
  }, [iptvKey, iptvBaseUrl, visible]);

  const iptvOperatorOptions = (() => {
    const c = iptvInfo.company;
    const opt = (r, kind) => ({
      value: String(r.id),
      label: `${r.company_name || r.username || 'Operator'} · ${r.code || `#${r.id}`}`,
      sub: [kind, r.username ? `user ${r.username}` : null, r.mobile || null, r.state || null, r.active === false ? 'inactive' : null,
        r.branches?.length ? `branch ${r.branches.map((b) => b.name || b.id).join(', ')}` : null].filter(Boolean).join(' · '),
      search: `${r.id} ${r.code} ${r.company_name} ${r.username} ${r.mobile}`,
    });
    return [...(c ? [opt(c, 'Company (distributor)')] : []), ...iptvInfo.operators.map((o) => opt(o, 'Operator (LCO)'))];
  })();

  if (!visible) return null;

  // Auto-fetch Upstream RADIUS Partners & Branches dynamically from API when Base URL and Token are entered
  useEffect(() => {
    const url = internetBaseUrl.trim();
    const token = internetToken.trim();

    if (!url || !token || url.length < 8 || token.length < 4) {
      setPartnerList([]);
      setBranchList([]);
      setInternetPartnerId('');
      setInternalBranchId('');
      setApiError('');
      return;
    }

    let isCancelled = false;
    const timer = setTimeout(async () => {
      setFetchingPartners(true);
      setError('');
      setApiError('');
      try {
        const res = await OneBssApi.fetchInternetPartners(token, url);
        if (!res.ok || res.status >= 400 || res.data?.success === false) {
          const msg = res.data?.message || res.data?.data?.message || `Gateway returned HTTP ${res.status || 'Error'}`;
          if (isCancelled) return;
          setApiError(msg);
          toast.error(`RADIUS Gateway API Error: ${msg}`);
          setPartnerList([]);
          setInternetPartnerId('');
          setBranchList([]);
          setInternalBranchId('');
          return;
        }

        const data = res.data?.data || res.data || [];
        let pList = [];
        if (Array.isArray(data) && data.length > 0) {
          pList = data.map((p) => ({
            id: String(p.id || p.partner_id),
            name: p.name || p.partner_name || `Partner #${p.id || p.partner_id}`,
          }));
        }

        if (isCancelled) return;

        if (pList.length > 0) {
          setPartnerList(pList);
          setApiError('');
          toast.success(`Successfully loaded ${pList.length} upstream RADIUS partners!`);
          const chosenPartnerId = pList[0].id;
          setInternetPartnerId(chosenPartnerId);

          // Auto-fetch Upstream Branches for the first partner
          setFetchingBranches(true);
          try {
            const branchRes = await OneBssApi.fetchInternetBranches(token, url, chosenPartnerId);
            if (!branchRes.ok || branchRes.status >= 400 || branchRes.data?.success === false) {
              const bMsg = branchRes.data?.message || 'Unable to fetch branches for selected partner.';
              toast.warn(`Branch Warning: ${bMsg}`);
              setBranchList([]);
              setInternalBranchId('');
              return;
            }
            const bData = branchRes.data?.data || branchRes.data || [];
            let bList = [];
            if (Array.isArray(bData) && bData.length > 0) {
              bList = bData.map((b) => ({
                id: String(b.id || b.branch_id),
                name: b.name || b.branch_name || `Branch #${b.id || b.branch_id}`,
              }));
            }
            if (isCancelled) return;
            setBranchList(bList);
            setInternalBranchId(bList.map((b) => b.id).join(','));
          } catch (e) {
            if (isCancelled) return;
            toast.error(`Branch API Error: ${e.message || 'Failed to fetch branches'}`);
            setBranchList([]);
            setInternalBranchId('');
          } finally {
            if (!isCancelled) setFetchingBranches(false);
          }
        } else {
          const emptyMsg = 'Gateway reachable, but no upstream partners were returned.';
          setApiError(emptyMsg);
          toast.warn(emptyMsg);
          setPartnerList([]);
          setInternetPartnerId('');
          setBranchList([]);
          setInternalBranchId('');
        }
      } catch (err) {
        if (isCancelled) return;
        const errMsg = err.message || 'Network connection failed. Verify Base URL & Token.';
        setApiError(errMsg);
        toast.error(`RADIUS Gateway API Error: ${errMsg}`);
        setPartnerList([]);
        setInternetPartnerId('');
        setBranchList([]);
        setInternalBranchId('');
      } finally {
        if (!isCancelled) setFetchingPartners(false);
      }
    }, 600);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [internetBaseUrl, internetToken]);

  // Handle manual selection from auto-fetched Partner dropdown
  const handleSelectPartner = async (partnerIdVal) => {
    setInternetPartnerId(partnerIdVal);
    setPartnerDropdownOpen(false);
    setBranchList([]);
    setInternalBranchId('');

    const url = internetBaseUrl.trim();
    const token = internetToken.trim();
    if (!url || !token) return;

    setFetchingBranches(true);
    try {
      const branchRes = await OneBssApi.fetchInternetBranches(token, url, partnerIdVal);
      if (!branchRes.ok || branchRes.status >= 400 || branchRes.data?.success === false) {
        const bMsg = branchRes.data?.message || 'Failed to fetch branches from RADIUS gateway';
        toast.error(`Branch API Error: ${bMsg}`);
        setBranchList([]);
        setInternalBranchId('');
        return;
      }
      const bData = branchRes.data?.data || branchRes.data || [];
      if (Array.isArray(bData) && bData.length > 0) {
        const liveList = bData.map((b) => ({
          id: String(b.id || b.branch_id),
          name: b.name || b.branch_name || `Branch #${b.id || b.branch_id}`,
        }));
        setBranchList(liveList);
        if (liveList[0]) setInternalBranchId(liveList.map((b) => b.id).join(','));
      } else {
        toast.warn(`No branches available for partner #${partnerIdVal}`);
        setBranchList([]);
        setInternalBranchId('');
      }
    } catch (e) {
      toast.error(`Branch API Error: ${e.message || 'Connection failed'}`);
      setBranchList([]);
      setInternalBranchId('');
    } finally {
      setFetchingBranches(false);
    }
  };

  // Handle manual selection from auto-fetched Branch dropdown
  // Several branches can be ticked (stored comma-separated; the first is the default)
  const pickedBranchIds = String(internetBranchId || '').split(/[\s,;]+/).filter(Boolean);
  const handleSelectBranch = (branchIdVal) => {
    const id = String(branchIdVal);
    const next = pickedBranchIds.includes(id) ? pickedBranchIds.filter((x) => x !== id) : [...pickedBranchIds, id];
    setInternalBranchId(next.join(','));
  };

  // -> true when the token is free (or empty), false when another operator has it
  const checkTokenFree = async (tokenRaw) => {
    const token = String(tokenRaw || '').trim();
    if (!token) {
      setTokenCheck({ status: 'idle', message: '' });
      return true;
    }
    setTokenCheck({ status: 'checking', message: '' });
    const res = await OneBssApi.checkInternetToken(token, null, internetPartnerId.trim()
      ? { internet_base_url: internetBaseUrl.trim(), internet_partner_id: internetPartnerId.trim(), internet_branch_id: pickedBranchIds.join(',') }
      : null);
    if (!res.ok) {
      setTokenCheck({ status: 'error', message: res.data?.message || 'Could not check the token' });
      return true; // the server checks again when saving
    }
    if (res.data.available === false) {
      setTokenCheck({ status: 'taken', message: res.data.message || 'Already assigned to another operator' });
      return false;
    }
    setTokenCheck({ status: 'ok', message: res.data.shared_ok ? (res.data.message || 'Shared with another operator — the branches don\'t overlap') : '' });
    return true;
  };

  // the token answer depends on the RADIUS partner + branches: check again when they change
  useEffect(() => {
    if (!visible || !internetToken.trim()) return undefined;
    const t = setTimeout(() => { checkTokenFree(internetToken); }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [internetPartnerId, pickedBranchIds.join(',')]);

  const handleSubmit = async () => {
    if (isOperatorRole && billCycle.enabled && !billCycle.days.length) {
      toast.error('Bill cycle: choose at least one date, or turn it off');
      return;
    }
    if (!partnerName.trim()) {
      toast.error('Please enter Partner / Operator Name');
      return;
    }
    if (!companyName.trim()) {
      toast.error('Please enter Company Name');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(mobile.trim())) {
      toast.error('Please enter a valid 10-digit mobile number');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error('Please enter a valid email address');
      return;
    }
    if (!region.trim()) {
      toast.error('Please enter the Address');
      return;
    }
    if (!username.trim()) {
      toast.error('Please enter Login Username');
      return;
    }
    // empty = the default partner password (set by the server); usernames get "pol_" there too
    if (!password.trim() && defaultPw.state !== 'ok') {
      toast.error('The default partner password is not set on the server, so this login can\'t be created. Set ONEBSS_DEFAULT_PARTNER_PASSWORD in onebss-secrets.php, then reopen this form.');
      return;
    }
    if (password.trim() && password.trim().length < 8) {
      toast.error('Password must be at least 8 characters');
      return;
    }
    if (isOperatorRole) {
      if (!internetBaseUrl.trim() || !internetToken.trim()) {
        toast.error('Please enter the RADIUS URL and API token');
        return;
      }
      if (!internetPartnerId.trim() || !pickedBranchIds.length) {
        toast.error('Please select the RADIUS partner and at least one branch');
        return;
      }
      // checked again with the branches picked (one RADIUS partner may be shared by branch)
      const free = await checkTokenFree(internetToken);
      if (!free) {
        toast.error('This RADIUS token / partner can\'t be used with these branches — see the note under the token.');
        return;
      }
      if (iptvKey.trim() && !(Number(iptvOperatorId) > 0)) {
        toast.error('Choose the IPTV operator (IPTV OPERATOR ID) for this IPTV key.');
        return;
      }
    }

    setLoading(true);
    setError('');

    const payload = {
      partner_name: partnerName.trim(),
      company_name: companyName.trim(),
      partner_mobile: mobile.trim(),
      partner_email: email.trim(),
      partner_region: region.trim(),
      status: 'enabled',
      login: {
        username: username.trim(),
        password: password.trim(),
        role: role || 'operator',
      },
      ...(canCreateAdmin && parentSel ? { parent_id: Number(parentSel) } : {}),
      ...(canCreateAdmin && levelDef.role === 'admin' ? { admin_level: levelDef.parentLevel + 1 } : {}),
      ...(walletMode === 'split' ? { wallet_mode: 'split' } : {}),
      // Gateways belong to operators only; IPTV is optional (sent only when a key is given)
      ...(isOperatorRole
        ? {
            internet_mapping: {
              internet_base_url: internetBaseUrl.trim(),
              internet_token: internetToken.trim(),
              internet_partner_id: internetPartnerId.trim(),
              internet_branch_id: pickedBranchIds.join(','),
            },
            ...(iptvKey.trim()
              ? { iptv_mapping: { iptv_base_url: iptvBaseUrl.trim(), iptv_key: iptvKey.trim(), iptv_operator_id: Number(iptvOperatorId) || 0 } }
              : {}),
            ...(ottFranchiseId.trim() ? { ott_mapping: { franchise_id: ottFranchiseId.trim() } } : {}),
            ...(billCycle.enabled ? { bill_cycle: billCycle } : {}),
          }
        : {}),
    };

    try {
      const res = await OneBssApi.createPartner(payload);
      const resData = res.data || {};

      if (!res.ok || (res.status && res.status >= 400) || resData.success === false) {
        const errMsg = resData.message || resData.data?.message || resData.error || 'Failed to create operator. Please check input parameters.';
        toast.error(errMsg);
        setError(errMsg);
      } else {
        // The server returns the stored partner; the list is re-fetched by the parent.
        const createdPartner = resData.data || {
          partner_id: resData.partner_id,
          partner_name: partnerName.trim(),
          company_name: companyName.trim(),
          account_username: username.trim(),
          account_role: role,
          status: 'enabled',
        };

        toast.success(resData.message || `Operator "${partnerName.trim()}" registered successfully!`);
        if (onAccountCreated) {
          onAccountCreated(createdPartner, resData.message || `Operator "${partnerName.trim()}" registered successfully!`, role);
        }
        onClose();
      }
    } catch (err) {
      const errMsg = err?.message || 'Failed to create operator account. Please check network connection.';
      toast.error(errMsg);
      setError(errMsg);
    } finally {
      setLoading(false);
    }
  };

  const selectedPartnerObj = partnerList.find((p) => String(p.id) === String(internetPartnerId));
  const selectedBranchObjs = branchList.filter((b) => pickedBranchIds.includes(String(b.id)));

  return (
    <View style={styles.fullScreenContainer}>
      {/* Full-Screen Header Bar */}
      <View style={styles.fullScreenHeader}>
        <TouchableOpacity style={styles.backBtn} onPress={onClose}>
          <Feather name="arrow-left" size={18} color={COLORS.textMain} />
          <Text style={styles.backBtnText}>Back</Text>
        </TouchableOpacity>

        <View style={{ flex: 1, marginLeft: 16 }}>
          <Text style={styles.fullScreenTitle}>
            New {canCreateAdmin ? levelDef.label.toLowerCase() : role === 'admin' ? 'admin' : 'operator'}
          </Text>
          <Text style={styles.fullScreenSubtitle}>
            {role === 'admin' ? 'Admin levels see the data of everything below them (view only) and earn margins on their operators\' recharges.' : 'Operators sell Internet, IPTV and OTT to their customers.'}
          </Text>
        </View>

      </View>

      <ScrollView style={styles.fullScreenContent} contentContainerStyle={{ paddingHorizontal: isMobile ? 14 : 28, paddingVertical: 20 }}>
        {/* Level + parent (super admin only — admins are view-only) */}
        {canCreateAdmin ? (
          <View style={[styles.sectionCard, { paddingVertical: 14 }]}>
            <Text style={styles.sectionCardTitle}>LEVEL IN THE HIERARCHY</Text>
            <View style={[styles.roleToggleRow, { marginTop: 8, flexWrap: 'wrap' }]}>
              {LEVEL_TYPES.map((t) => {
                const on = levelType === t.id;
                return (
                  <TouchableOpacity
                    key={t.id}
                    style={[styles.roleOption, { minWidth: 150 }, on && (t.role === 'admin' ? styles.roleOptionAdminActive : styles.roleOptionOperatorActive)]}
                    onPress={() => chooseLevel(t.id)}
                  >
                    <Feather name={t.icon} size={16} color={on ? '#ffffff' : COLORS.textMuted} />
                    <Text style={[styles.roleOptionText, on && styles.roleOptionTextActive]}>{t.label.toUpperCase()}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={[styles.inputGroup, { marginTop: 12 }]}>
              <Text style={styles.label}>UNDER</Text>
              <SearchSelect
                value={parentSel}
                options={parentOptions}
                onChange={(v) => setParentSel(String(v))}
                disabled={levelDef.role === 'admin' && levelDef.parentLevel === 0}
                placeholder="Select…"
                searchPlaceholder="Search partner, level or #id…"
                accent="#0f766e"
              />
              <Text style={[styles.manualModeHelpText, { marginTop: 6 }]}>
                Super Distributor › Distributor › Sub Distributor › Operator. A partner can go under the super admin or any higher level. Admin levels can only view their data; the super admin sets their margins on each operator's plans.
              </Text>
            </View>
          </View>
        ) : null}

        {/* Section 1: Basic Identity & Contact */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionCardTitle}>1. PROFILE & CONTACT INFORMATION</Text>

          <View style={[styles.row, isMobile && styles.rowMobile]}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>PARTNER NAME *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter Partner / Operator Name"
                value={partnerName}
                onChangeText={setPartnerName}
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>COMPANY NAME *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter Registered Company Name"
                value={companyName}
                onChangeText={setCompanyName}
                placeholderTextColor={COLORS.textDim}
              />
            </View>
          </View>

          <View style={[styles.row, isMobile && styles.rowMobile]}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>MOBILE (10 DIGITS) *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter 10-digit mobile number"
                value={mobile}
                onChangeText={setMobile}
                keyboardType="phone-pad"
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>EMAIL ADDRESS *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter operator email address"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>ADDRESS *</Text>
              <TextInput
                style={[styles.input, { minHeight: 64, textAlignVertical: 'top', paddingTop: 10 }]}
                placeholder="Door no, street, area, city, PIN"
                value={region}
                onChangeText={setRegion}
                multiline
                numberOfLines={3}
                placeholderTextColor={COLORS.textDim}
              />
            </View>
          </View>
        </View>

        {/* Section 2: Login Credentials */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionCardTitle}>2. LOGIN CREDENTIALS</Text>

          <View style={[styles.row, isMobile && styles.rowMobile]}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>LOGIN USERNAME * <Text style={{ color: '#0f766e' }}>(pol_ is added)</Text></Text>
              <TextInput
                style={styles.input}
                placeholder="Enter login username"
                value={username}
                onChangeText={setUsername}
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>LOGIN PASSWORD <Text style={{ color: COLORS.textDim }}>(default · can't be changed here)</Text></Text>
              <View style={[styles.input, { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f1f5f9' }]}>
                <Feather name="lock" size={14} color="#94a3b8" />
                <TextInput
                  style={{ flex: 1, fontSize: 14, fontWeight: '700', color: '#334155', outlineStyle: 'none' }}
                  value={defaultPw.value}
                  editable={false}
                  secureTextEntry={!showPw}
                  selectTextOnFocus={showPw}
                  placeholder={defaultPw.state === 'loading' ? 'Loading…' : defaultPw.state === 'error' ? 'Not set on the server' : 'Default partner password'}
                  placeholderTextColor={COLORS.textDim}
                />
                {defaultPw.value ? (
                  <TouchableOpacity onPress={() => setShowPw((v) => !v)} accessibilityLabel={showPw ? 'Hide password' : 'Show password'} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Feather name={showPw ? 'eye-off' : 'eye'} size={16} color="#64748b" />
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={[styles.manualModeHelpText, { marginTop: 6 }]}>Tell this to the partner. They can change it from the menu after the first login.</Text>
            </View>
          </View>
        </View>

        {/* Wallets: one, or separate per service */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionCardTitle}>WALLETS</Text>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            {[
              { id: 'single', title: 'One wallet', sub: 'Internet, IPTV and OTT recharges are paid from one wallet' },
              { id: 'split', title: 'Separate wallets', sub: 'An Internet, an IPTV and an OTT wallet; each recharge uses its own' },
            ].map((o) => {
              const on = walletMode === o.id;
              return (
                <TouchableOpacity
                  key={o.id}
                  onPress={() => setWalletMode(o.id)}
                  style={{ flex: 1, minWidth: 200, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: on ? COLORS.primary : COLORS.borderLight, backgroundColor: on ? 'rgba(16,185,129,0.06)' : '#ffffff' }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: on ? COLORS.primary : COLORS.textMain }}>{on ? '● ' : '○ '}{o.title}</Text>
                  <Text style={{ fontSize: 12, color: COLORS.textMuted, marginTop: 3 }}>{o.sub}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[styles.manualModeHelpText, { marginTop: 8 }]}>You can change this later from the partner's wallet page (the money moves along).</Text>
        </View>

        {/* Section 3: RADIUS Internet Mapping (operators only) */}
        {isOperatorRole ? (
        <View style={styles.sectionCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <Text style={styles.sectionCardTitle}>3. INTERNET MAPPING (RADIUS GATEWAY)</Text>
            <TouchableOpacity
              style={styles.toggleModeBtn}
              onPress={() => setManualMode(!manualMode)}
            >
              <Feather name={manualMode ? "list" : "edit-3"} size={13} color={COLORS.primary} />
              <Text style={styles.toggleModeBtnText}>
                {manualMode ? "Switch to Auto-Fetch Dropdown" : "Enter IDs Manually"}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.row, isMobile && styles.rowMobile]}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>RADIUS BASE URL *</Text>
              <TextInput
                style={styles.input}
                placeholder="https://radius.domain.com"
                value={internetBaseUrl}
                onChangeText={setInternetBaseUrl}
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>RADIUS TOKEN *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter RADIUS Gateway Token"
                value={internetToken}
                onChangeText={(v) => {
                  setInternetToken(v);
                  if (tokenCheck.status !== 'idle') setTokenCheck({ status: 'idle', message: '' });
                }}
                onBlur={() => checkTokenFree(internetToken)}
                placeholderTextColor={COLORS.textDim}
              />
              {tokenCheck.status === 'checking' ? (
                <Text style={{ fontSize: 12, color: COLORS.textMuted, marginTop: 4 }}>Checking the token…</Text>
              ) : tokenCheck.status === 'taken' ? (
                <Text style={{ fontSize: 12, color: '#dc2626', fontWeight: '700', marginTop: 4 }}>✕ {tokenCheck.message}</Text>
              ) : tokenCheck.status === 'ok' && tokenCheck.message ? (
                <Text style={{ fontSize: 12, color: '#b45309', fontWeight: '700', marginTop: 4 }}>⚠ {tokenCheck.message}</Text>
              ) : tokenCheck.status === 'ok' ? (
                <Text style={{ fontSize: 12, color: '#059669', fontWeight: '700', marginTop: 4 }}>✓ Token not used by any other operator</Text>
              ) : null}
            </View>
          </View>

          {/* Auto-fetching status indicator when Base URL and Token are entered */}
          {(fetchingPartners || fetchingBranches) ? (
            <View style={styles.autoFetchStatusCard}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <Text style={styles.autoFetchStatusText}>
                {fetchingPartners
                  ? 'Auto-fetching upstream RADIUS partners from gateway...'
                  : 'Auto-fetching upstream RADIUS branches from gateway...'}
              </Text>
            </View>
          ) : null}

          {/* If API is not correct: Display visual warning card with Switch to Manual option */}
          {Boolean(apiError) ? (
            <View style={styles.apiErrorBanner}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Feather name="alert-triangle" size={16} color="#ef4444" />
                <Text style={styles.apiErrorBannerText}>
                  Gateway API Error: {apiError}
                </Text>
              </View>
              {!manualMode ? (
                <TouchableOpacity
                  style={styles.apiErrorActionBtn}
                  onPress={() => setManualMode(true)}
                >
                  <Text style={styles.apiErrorActionBtnText}>Enter IDs Manually</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {/* If manual mode is active: allow direct text inputs */}
          {manualMode ? (
            <View style={{ marginTop: 14 }}>
              <View style={[styles.row, isMobile && styles.rowMobile]}>
                <View style={[styles.inputGroup, { flex: 1 }]}>
                  <Text style={styles.label}>RADIUS PARTNER ID *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. 292"
                    value={internetPartnerId}
                    onChangeText={setInternetPartnerId}
                    placeholderTextColor={COLORS.textDim}
                  />
                </View>

                <View style={[styles.inputGroup, { flex: 1 }]}>
                  <Text style={styles.label}>RADIUS BRANCH ID(S) *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. 328 or 328,329"
                    value={internetBranchId}
                    onChangeText={setInternalBranchId}
                    placeholderTextColor={COLORS.textDim}
                  />
                </View>
              </View>
              <Text style={styles.manualModeHelpText}>
                💡 Manual entry mode active: Specify the partner and branch IDs directly if the upstream RADIUS API is unreachable or returns errors.
              </Text>
            </View>
          ) : (
            <>
              {/* RADIUS PARTNER DROPDOWN - Dynamic & User Selectable */}
              <View style={[styles.inputGroup, { marginTop: 14 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.label}>SELECT RADIUS PARTNER *</Text>
                    {partnerList.length > 0 ? (
                      <View style={styles.seedIndicatorBadge}>
                        <Text style={styles.seedIndicatorText}>{partnerList.length} Available</Text>
                      </View>
                    ) : null}
                  </View>
                  {fetchingPartners ? <ActivityIndicator size="small" color={COLORS.primary} /> : null}
                </View>

                <TouchableOpacity
                  style={styles.dropdownSelectTrigger}
                  onPress={() => setPartnerDropdownOpen(!partnerDropdownOpen)}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <Feather name="users" size={16} color={COLORS.primary} />
                    <Text style={styles.dropdownSelectValueText}>
                      {selectedPartnerObj
                        ? selectedPartnerObj.name
                        : (fetchingPartners
                            ? 'Fetching partners from gateway...'
                            : (partnerList.length > 0
                                ? 'Select RADIUS Partner'
                                : 'Enter Base URL & Token above to auto-fetch partners'))}
                    </Text>
                  </View>
                  <Feather name={partnerDropdownOpen ? "chevron-up" : "chevron-down"} size={18} color={COLORS.textMuted} />
                </TouchableOpacity>

                {partnerDropdownOpen && partnerList.length > 0 ? (
                  <View style={styles.dropdownMenuBox}>
                    {partnerList.map((p) => {
                      const isSelected = String(internetPartnerId) === String(p.id);
                      return (
                        <TouchableOpacity
                          key={p.id}
                          style={[styles.dropdownMenuItem, isSelected && styles.dropdownMenuItemActive]}
                          onPress={() => handleSelectPartner(p.id)}
                        >
                          <Feather name={isSelected ? "check-circle" : "circle"} size={16} color={isSelected ? COLORS.primary : COLORS.textMuted} />
                          <Text style={[styles.dropdownMenuItemText, isSelected && styles.dropdownMenuItemTextActive]}>
                            {p.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}
              </View>

              {/* RADIUS BRANCH DROPDOWN - Dynamic & User Selectable */}
              <View style={[styles.inputGroup, { marginTop: 14 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.label}>SELECT RADIUS BRANCHES *</Text>
                    {branchList.length > 0 ? (
                      <View style={[styles.seedIndicatorBadge, { backgroundColor: 'rgba(139, 92, 246, 0.12)' }]}>
                        <Text style={[styles.seedIndicatorText, { color: '#8b5cf6' }]}>{branchList.length} Available</Text>
                      </View>
                    ) : null}
                  </View>
                  {fetchingBranches ? <ActivityIndicator size="small" color="#8b5cf6" /> : null}
                </View>

                <TouchableOpacity
                  style={[styles.dropdownSelectTrigger, { borderColor: '#8b5cf6' }]}
                  onPress={() => setBranchDropdownOpen(!branchDropdownOpen)}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <Feather name="git-branch" size={16} color="#8b5cf6" />
                    <Text style={styles.dropdownSelectValueText}>
                      {selectedBranchObjs.length
                        ? (selectedBranchObjs.length === branchList.length && branchList.length > 1
                            ? `All ${branchList.length} branches`
                            : selectedBranchObjs.map((b) => b.name).join(', '))
                        : (fetchingBranches
                            ? 'Fetching branches from gateway...'
                            : (branchList.length > 0
                                ? 'Select RADIUS Branch'
                                : (internetPartnerId
                                    ? 'No branches found for selected partner'
                                    : 'Select an upstream partner to fetch branches')))}
                    </Text>
                  </View>
                  <Feather name={branchDropdownOpen ? "chevron-up" : "chevron-down"} size={18} color={COLORS.textMuted} />
                </TouchableOpacity>

                {branchDropdownOpen && branchList.length > 0 ? (
                  <View style={styles.dropdownMenuBox}>
                    {branchList.length > 1 ? (
                      <TouchableOpacity
                        style={styles.dropdownMenuItem}
                        onPress={() => setInternalBranchId(selectedBranchObjs.length === branchList.length ? '' : branchList.map((b) => b.id).join(','))}
                      >
                        <Feather name={selectedBranchObjs.length === branchList.length ? 'check-square' : 'square'} size={16} color="#8b5cf6" />
                        <Text style={[styles.dropdownMenuItemText, { fontWeight: '700', color: '#8b5cf6' }]}>
                          {selectedBranchObjs.length === branchList.length ? 'Clear all' : 'Select all branches'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    {branchList.map((b) => {
                      const isSelected = pickedBranchIds.includes(String(b.id));
                      return (
                        <TouchableOpacity
                          key={b.id}
                          style={[styles.dropdownMenuItem, isSelected && styles.dropdownMenuItemActivePurple]}
                          onPress={() => handleSelectBranch(b.id)}
                        >
                          <Feather name={isSelected ? "check-square" : "square"} size={16} color={isSelected ? "#8b5cf6" : COLORS.textMuted} />
                          <Text style={[styles.dropdownMenuItemText, isSelected && styles.dropdownMenuItemTextActivePurple]}>
                            {b.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            </>
          )}
        </View>

        ) : null}

        {/* Section 4: IPTV Mapping (operators only) */}
        {isOperatorRole ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionCardTitle}>4. IPTV MAPPING (OPTIONAL)</Text>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>IPTV BASE URL</Text>
            <TextInput
              style={styles.input}
              placeholder="Optional IPTV Gateway Endpoint"
              value={iptvBaseUrl}
              onChangeText={setIptvBaseUrl}
              placeholderTextColor={COLORS.textDim}
            />
          </View>

          <View style={[styles.row, isMobile && styles.rowMobile]}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={styles.label}>IPTV KEY</Text>
              <TextInput
                style={styles.input}
                placeholder="Optional IPTV Key"
                value={iptvKey}
                onChangeText={setIptvKey}
                placeholderTextColor={COLORS.textDim}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={styles.label}>IPTV OPERATOR ID</Text>
                {iptvInfo.status === 'loading' ? <ActivityIndicator size="small" color="#7c3aed" /> : null}
                {iptvInfo.status === 'ok' || iptvInfo.status === 'error' ? (
                  <TouchableOpacity onPress={() => loadIptvOperators()} accessibilityLabel="Reload IPTV operators">
                    <Feather name="refresh-cw" size={13} color="#7c3aed" />
                  </TouchableOpacity>
                ) : null}
              </View>
              {iptvInfo.status === 'ok' && !iptvManualId ? (
                <SearchSelect
                  value={iptvOperatorId}
                  options={iptvOperatorOptions}
                  onChange={(v) => setIptvOperatorId(String(v))}
                  placeholder="Choose the IPTV operator"
                  searchPlaceholder="Search name, code, username, mobile…"
                  emptyText="No operator matches"
                  accent="#7c3aed"
                />
              ) : (
                <TextInput
                  style={[styles.input, iptvKey.trim() && iptvInfo.status !== 'ok' && !iptvManualId && { opacity: 0.6 }]}
                  placeholder={iptvKey.trim() ? (iptvInfo.status === 'loading' ? 'Loading operators…' : 'Operator id') : 'Enter the IPTV key first'}
                  value={iptvOperatorId}
                  onChangeText={(v) => setIptvOperatorId(v.replace(/\D/g, ''))}
                  editable={iptvManualId || iptvInfo.status === 'error'}
                  keyboardType="numeric"
                  placeholderTextColor={COLORS.textDim}
                />
              )}
              {iptvInfo.status === 'ok' ? (
                <Text style={[styles.manualModeHelpText, { marginTop: 4 }]}>
                  {iptvInfo.company?.company_name ? `${iptvInfo.company.company_name} · ` : ''}{iptvInfo.operators.length} operator(s)
                  {iptvOperatorId ? ` · ID ${iptvOperatorId} will be saved` : ''}
                  {'  '}
                  <Text style={{ color: '#7c3aed', fontWeight: '700' }} onPress={() => setIptvManualId((m) => !m)}>
                    {iptvManualId ? 'Choose from list' : 'Type the ID instead'}
                  </Text>
                </Text>
              ) : null}
              {iptvInfo.status === 'error' ? (
                <Text style={[styles.manualModeHelpText, { marginTop: 4, color: '#b91c1c' }]}>{iptvInfo.message} — check the key, or type the operator ID.</Text>
              ) : null}
            </View>

          </View>
          <Text style={styles.manualModeHelpText}>Branches and packs are assigned from the partner page after creating the account.</Text>
        </View>
        ) : null}

        {/* Section 5: OTT (operators only) */}
        {isOperatorRole ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionCardTitle}>5. OTT MAPPING (OPTIONAL)</Text>
          <View style={styles.inputGroup}>
            <Text style={styles.label}>OTTAGGRE FRANCHISE ID</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. F1001"
              value={ottFranchiseId}
              onChangeText={setOttFranchiseId}
              autoCapitalize="none"
              placeholderTextColor={COLORS.textDim}
            />
          </View>
          <Text style={styles.manualModeHelpText}>OTT packages are synced and priced from the partner page (OTT Plans) after creating the account.</Text>
        </View>
        ) : null}

        {/* Section 6: Bill cycle (operators only) */}
        {isOperatorRole ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionCardTitle}>6. BILL CYCLE (OPTIONAL)</Text>
          <BillCycleForm value={billCycle} onChange={setBillCycle} />
        </View>
        ) : null}

        {/* Bottom Action Control Bar */}
        <View style={styles.fullScreenActionFooter}>
          <TouchableOpacity style={styles.footerCancelBtn} onPress={onClose} disabled={loading}>
            <Text style={styles.footerCancelBtnText}>Cancel</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.footerSubmitBtn,
              role === 'admin' ? styles.submitBtnAdmin : styles.submitBtnOperator,
            ]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Feather name="plus-circle" size={18} color="#fff" />
            )}
            <Text style={styles.footerSubmitBtnText}>
              {loading ? 'Creating…' : `Create ${canCreateAdmin ? levelDef.label.toLowerCase() : role === 'admin' ? 'admin' : 'operator'}`}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  fullScreenContainer: {
    flex: 1,
    width: '100%',
    minHeight: '100%',
    backgroundColor: COLORS.bgPrimary,
  },
  fullScreenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 18,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.glassBorder,
    flexWrap: 'wrap',
    gap: 12,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.05)',
  },
  backBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  fullScreenTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  fullScreenSubtitle: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  headerBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.25)',
  },
  headerBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentEmerald,
  },
  fullScreenContent: {
    flex: 1,
  },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    padding: 20,
    marginBottom: 20,
  },
  sectionCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
    marginBottom: 16,
    letterSpacing: 0.5,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    padding: 14,
    borderRadius: 10,
    marginBottom: 20,
  },
  errorText: {
    color: '#ef4444',
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginBottom: 6,
    letterSpacing: 0.5,
  },
  roleToggleRow: {
    flexDirection: 'row',
    gap: 12,
  },
  roleOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: COLORS.bgSecondary,
    gap: 8,
  },
  roleOptionOperatorActive: {
    backgroundColor: COLORS.accentEmerald,
    borderColor: COLORS.accentEmerald,
  },
  roleOptionAdminActive: {
    backgroundColor: '#8b5cf6',
    borderColor: '#8b5cf6',
  },
  roleOptionText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  roleOptionTextActive: {
    color: '#ffffff',
  },
  row: {
    flexDirection: 'row',
    gap: 16,
    marginBottom: 14,
  },
  rowMobile: {
    flexDirection: 'column',
    gap: 14,
  },
  inputGroup: {
    marginBottom: 14,
  },
  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: COLORS.textMain,
  },
  seedIndicatorBadge: {
    backgroundColor: 'rgba(37, 99, 235, 0.1)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  seedIndicatorText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.primary,
  },
  toggleModeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(37, 99, 235, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(37, 99, 235, 0.25)',
  },
  toggleModeBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
  },
  apiErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
    borderRadius: 10,
    padding: 12,
    marginTop: 10,
    flexWrap: 'wrap',
    gap: 8,
  },
  apiErrorBannerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ef4444',
    flex: 1,
  },
  apiErrorActionBtn: {
    backgroundColor: '#ef4444',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  apiErrorActionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ffffff',
  },
  manualModeHelpText: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
    fontStyle: 'italic',
  },
  autoFetchStatusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(37, 99, 235, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(37, 99, 235, 0.2)',
    borderRadius: 10,
    padding: 12,
    marginTop: 10,
  },
  autoFetchStatusText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.primary,
  },
  autoFetchSuccessCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.25)',
    borderRadius: 10,
    padding: 12,
    marginTop: 10,
  },
  autoFetchSuccessTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentEmerald,
  },
  autoFetchSuccessText: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textMuted,
    marginTop: 2,
  },
  btnFetchPartners: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginTop: 4,
  },
  btnFetchPartnersText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  dropdownSelectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  dropdownSelectValueText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  dropdownMenuBox: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: 10,
    marginTop: 6,
    overflow: 'hidden',
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
    elevation: 4,
  },
  dropdownMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.05)',
  },
  dropdownMenuItemActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
  },
  dropdownMenuItemActivePurple: {
    backgroundColor: 'rgba(139, 92, 246, 0.08)',
  },
  dropdownMenuItemText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textMain,
  },
  dropdownMenuItemTextActive: {
    color: COLORS.primary,
    fontWeight: '700',
  },
  dropdownMenuItemTextActivePurple: {
    color: '#8b5cf6',
    fontWeight: '700',
  },
  fullScreenActionFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 16,
    marginTop: 10,
    marginBottom: 40,
  },
  footerCancelBtn: {
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: '#ffffff',
  },
  footerCancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textMain,
  },
  footerSubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 10,
  },
  submitBtnOperator: {
    backgroundColor: COLORS.accentEmerald,
  },
  submitBtnAdmin: {
    backgroundColor: '#8b5cf6',
  },
  footerSubmitBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
});
