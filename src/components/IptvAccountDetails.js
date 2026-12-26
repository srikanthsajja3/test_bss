import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal, Image, ActivityIndicator, useWindowDimensions, TextInput, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from './toast/toast';
import { COLORS } from '../constants/theme';
import { parseApiDate, defaultRechargeType, normaliseIptvAccount, iptvShownExpiry } from './CustomerAccountsOverview';
import { IptvMoveStbModal } from './IptvMoveStbModal';
import { IptvStbChangeModal, IptvStbJobNote } from './IptvStbChangeModal';
import { fixDocUrl, iptvLabel } from './internet/shared';
import { OneBssApi } from '../services/oneBssApi';
import { formatApiDate } from './CustomerAccountsOverview';
import { UnbindLine } from './UnbindLine';
import { IptvHoldCard } from './iptv/IptvHoldCard';

const IPTV = '#8b5cf6';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const clean = (v) => (v === null || v === undefined || v === 'null' || String(v).trim() === '' ? '' : String(v));
const pick = (...vals) => vals.map(clean).find(Boolean) || '';

const ordinal = (n) => {
  if (n % 100 >= 11 && n % 100 <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
};

// "27th Sep 2026 10:48 AM"
const formatLongDate = (value) => {
  const d = parseApiDate(value);
  if (!d) return '—';
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${d.getDate()}${ordinal(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${h}:${m} ${ampm}`;
};

const statusStyle = (sts) => {
  const s = (sts || '').toLowerCase();
  if (s === 'active') return { bg: '#dcfce7', fg: '#15803d' };
  if (s === 'expired') return { bg: '#fef3c7', fg: '#b45309' };
  if (s.includes('suspend') || s.includes('deactive') || s.includes('inactive') || s.includes('removed')) return { bg: '#fee2e2', fg: '#b91c1c' };
  return { bg: '#f1f5f9', fg: '#475569' };
};

// "12 days left" / "Expires today" / "Expired 17 days ago"
const expiryHint = (value) => {
  const d = parseApiDate(value);
  if (!d) return { text: 'Not activated', color: '#64748b' };
  const days = Math.round((d.getTime() - Date.now()) / 86400000);
  if (days > 1) return { text: `${days} days left`, color: days <= 3 ? '#b45309' : '#047857' };
  if (days === 1) return { text: 'Expires tomorrow', color: '#b45309' };
  if (days === 0) return d.getTime() > Date.now() ? { text: 'Expires today', color: '#b45309' } : { text: 'Expired today', color: '#dc2626' };
  return { text: `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago`, color: '#dc2626' };
};

const copyText = (text, what) => {
  try {
    if (text && typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(String(text));
      toast.success(`${what} copied`);
    }
  } catch (e) {}
};

const Badge = ({ text, bg, fg = '#ffffff' }) => (
  <View style={[styles.badge, { backgroundColor: bg }]}>
    <Text style={[styles.badgeText, { color: fg }]}>{text}</Text>
  </View>
);

const InfoRow = ({ label, value, children, copy }) => (
  <View style={styles.infoRow}>
    <Text style={styles.infoLabel}>{label}</Text>
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 }}>
      {children || <Text style={[styles.infoValue, { flexShrink: 1 }]} selectable>{value || '—'}</Text>}
      {copy && value ? (
        <TouchableOpacity onPress={() => copyText(value, label)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
          <Feather name="copy" size={13} color="#94a3b8" />
        </TouchableOpacity>
      ) : null}
    </View>
  </View>
);

/**
 * IPTV account detail view.
 *   Left:  compact photo, customer name, mobile, expiry status + date, Recharge button
 *   Right: Basic Info incl. STB No / VC Number (with copy)
 *
 * Props:
 *  customer      merged customer record (customer_lookup + list row)
 *  account       raw iptv_accounts[i] object
 *  accountIndex  index of that account
 *  operatorName  shown when the STB belongs to the logged-in operator
 *  onBack()
 *  onOpenRecharge()  opens the IPTV Recharge / Renewal package modal
 *  onSync()      re-sync this customer's STBs from the provider
 *  onComboRecharge()  shown instead of Recharge while the STB is on a running combo
 *  onDeviceNameSaved()  reload after the device name was changed
 *  onChangeMobile()  "Edit" next to the mobile (operator allows mobile change)
 *  onChangeBranch()  "Change" next to Branch (operator has 2+ IPTV branches)
 *  readOnly      admins: no recharge / rename
 */
const IptvAccountDetailsBody = ({ customer, account, accountIndex, operatorName, onBack, onOpenRecharge, onCancelRecharge, onSync, onComboRecharge, onDeviceNameSaved, onChangeMobile = null, onChangeBranch = null, onRefresh = null, canChangeStb = false, stbPending = null, onStbReplaced = null, onRefreshAll = null, canRecharge = true, rechargeHere = false, readOnly = false, canRename = true, backLabel = 'Back to Accounts', topSlot = null, bottomSlot = null }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const [infoOpen, setInfoOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [stbMode, setStbMode] = useState(null); // 'replace' | 'remove'
  // just after a Replace STB (kept by the screen, see CustomerScreen): 'updating' while it
  // re-reads the account, then 'refresh' = no expiry shown, a Refresh button instead
  const catchingUp = !!stbPending;  const [syncing, setSyncing] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameText, setNameText] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [savedName, setSavedName] = useState(undefined); // shown at once; the reload confirms

  const [held, setHeld] = useState(false); // paid with no STB: the hold card says it instead

  const normalised = normaliseIptvAccount(account, accountIndex);
  const rechargeType = defaultRechargeType(normalised);
  const custName = pick(customer.full_name, [customer.first_name, customer.last_name].filter(Boolean).join(' ')) || '';
  // the name Pioneer has for this IPTV account (IPTV sync, iptv_users.pioneer_name); the customer
  // record can carry another person's name (e.g. the internet account's Aadhaar verification)
  const pioneerName = clean(account?.pioneer_name);
  const words = (n) => String(n || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1);
  const samePerson = !pioneerName || !custName || words(pioneerName).some((w) => words(custName).includes(w));
  const name = pioneerName || custName || '—';
  // the number IPTV has for this STB (iptv_mobile, kept by the IPTV sync) - shown everywhere on
  // this page; the customer's own number only when IPTV's is not known
  const mobile = clean(account?.iptv_mobile) || clean(customer.mobile);
  const sts = pick(account.sts, account.status) || 'Unknown';
  const stsStyle = statusStyle(sts);
  // paid-till date (expected expiry) is what the operator / customer sees; Pioneer's real expiry below it
  const expiryValue = iptvShownExpiry(account);
  const hint = expiryHint(expiryValue);
  const userType = pick(account.user_type, account.customer_type, customer.customer_type, customer.internet_accounts?.[0]?.customer_type);
  const autoRenew = String(account.auto_renew) === '1';
  // the customer's photo only when it is the same person Pioneer has
  const photo = samePerson ? fixDocUrl(clean(customer.profile_image)) : null;
  const stbNo = pick(account.stb_box, account.stb_no);
  const vcNo = pick(account.smartcard, account.vc_number);
  const stbId = pick(account.pioneer_stb_id, account.id);

  const deviceName = savedName !== undefined ? savedName : clean(account.device_name);
  const saveName = async () => {
    setSavingName(true);
    const res = await OneBssApi.setIptvDeviceName(account.id, nameText.trim());
    setSavingName(false);
    if (!res.ok) {
      toast.error(res.data?.message || 'Could not save the device name');
      return;
    }
    toast.success(res.data?.message || 'Device name saved');
    setSavedName(res.data?.device_name || '');
    setEditingName(false);
    if (onDeviceNameSaved) onDeviceNameSaved();
  };

  const doSync = async () => {
    if (!onSync || syncing) return;
    setSyncing(true);
    try {
      await onSync();
    } finally {
      setSyncing(false);
    }
  };

  const running = (parseApiDate(expiryValue) && parseApiDate(expiryValue).getTime() > Date.now())
    || (parseApiDate(account?.paid_till) && parseApiDate(account.paid_till).getTime() > Date.now()); // a recharge only scheduled at Pioneer still counts
  const hasBox = String(account?.stb_box || '').trim() !== '';
  const netOf = (customer?.internet_accounts || []).find((a) => String(a.internet_id) === String(account?.internet_id));

  // ---- what can be done (one place, in order of importance)
  const showRecheck = !readOnly && !account?.removed && !!account?.open_recharge;
  const showCancel = showRecheck && !!onCancelRecharge;
  // on a combo whose STB part has ended: renewed on its own (it is taken off the combo first)
  const offCombo = !!account?.combo_lock && !!account?.combo_own_expired;
  const showRecharge = !(readOnly || account?.removed || account?.open_recharge || !onOpenRecharge || !canRecharge)
    // sold on its own, bound to an internet account, or opened from an internet account's Recharge
    && (offCombo || (!account?.combo_lock && (account?.solo_recharge || account?.internet_id || rechargeHere)));
  const showMove = !readOnly && !!account?.removed;
  // Replace / Remove by the STB's expiry AT IPTV only (a recharge waiting at IPTV doesn't make the box replaceable)
  const liveAtIptv = !!(parseApiDate(account?.expriration) && parseApiDate(account.expriration).getTime() > Date.now());
  const stbAction = !readOnly && canChangeStb && !catchingUp && !account?.removed && !account?.stb_job && hasBox ? (liveAtIptv ? 'replace' : 'remove') : null;
  const hasActions = showRecheck || showRecharge || showMove || !!stbAction;

  // ---- notes under the actions
  const comboNote = !readOnly && !account?.removed && account?.combo_lock && !account?.open_recharge;
  const viaInternetNote = !showRecharge && !(readOnly || account?.removed || account?.open_recharge || account?.combo_lock || (account?.solo_recharge && !account?.internet_id));
  const offNet = offCombo ? (customer?.internet_accounts || []).find((a) => String(a.internet_id) === String(account?.internet_id || account?.combo_lock?.internet_id)) : null;
  const paidNote = !held && account?.paid_till && !account?.removed && !(parseApiDate(expiryValue) && parseApiDate(expiryValue) >= parseApiDate(account.paid_till));

  // waiting at IPTV: check IPTV again every 2 minutes (quietly) until it shows on the STB
  useEffect(() => {
    if (!paidNote || !onSync || readOnly) return undefined;
    const t = setInterval(() => { onSync(true); }, 120000);
    return () => clearInterval(t);
  }, [paidNote, account?.id, readOnly]);

  const hintBg = hint.color === '#047857' ? '#ecfdf5' : hint.color === '#dc2626' ? '#fef2f2' : hint.color === '#b45309' ? '#fffbeb' : '#f1f5f9';

  const boxRows = [
    { label: 'STB No', value: stbNo, copy: true },
    { label: 'VC Number', value: vcNo, copy: true },
    { label: 'STB ID', value: stbId },
    { label: 'IPTV Customer ID', value: clean(account.pioneer_user_id), copy: true },
    { label: 'Branch', value: clean(account.branch_name), node: !readOnly && onChangeBranch ? (
      <>
        <Text style={[styles.infoValue, { flexShrink: 1 }]} selectable>{clean(account.branch_name) || '—'}</Text>
        <TouchableOpacity style={styles.smallBtn} onPress={onChangeBranch} accessibilityLabel="Change branch">
          <Feather name="edit-2" size={10} color={IPTV} />
          <Text style={styles.smallBtnText}>Change</Text>
        </TouchableOpacity>
      </>
    ) : null },
    { label: 'Operator', value: pick(account.operator_name, account.partner_name, operatorName) },
  ];
  const custRows = [
    { label: 'A/C No', value: pick(account.acc_no, account.account_no, customer.cust_bss_id, customer.cust_id) },
    { label: 'Username', value: pick(account.iptv_mobile, account.username, customer.mobile) }, // IPTV's number
    { label: 'User Type', node: userType ? <Badge text={userType.charAt(0).toUpperCase() + userType.slice(1)} bg="#eff6ff" fg="#1d4ed8" /> : null },
    { label: 'Email', value: clean(customer.email) },
    { label: 'CAF No', value: pick(account.caf_no, account.caf_number) },
    { label: 'Registered', value: formatLongDate(pick(account.register_date, account.created_at, customer.registered_date)) },
    { label: 'Last Renewal', value: formatLongDate(pick(account.last_renewal, account.dad)) },
  ];

  const photoNode = photo && !photoFailed ? (
    Platform.OS === 'web' ? (
      // the face is near the top: keep the top of the photo
      <img src={photo} alt="" onError={() => setPhotoFailed(true)}
        style={{ width: 64, height: 64, borderRadius: 14, border: '1px solid #e2e8f0', objectFit: 'cover', objectPosition: 'center top', boxSizing: 'border-box', display: 'block', flexShrink: 0 }} />
    ) : (
      <Image source={{ uri: photo }} style={styles.avatar} resizeMode="cover" onError={() => setPhotoFailed(true)} />
    )
  ) : (
    <View style={[styles.avatar, styles.avatarEmpty]}><Feather name="tv" size={26} color={IPTV} /></View>
  );

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingHorizontal: isMobile ? 12 : 24, paddingVertical: isMobile ? 14 : 24, width: '100%' }}
    >
      <TouchableOpacity style={styles.backBtn} onPress={onBack}>
        <Feather name="arrow-left" size={16} color={COLORS.textMain} />
        <Text style={styles.backBtnText}>{backLabel}</Text>
      </TouchableOpacity>

      {topSlot}

      {/* HERO: the box, the customer, its status and what can be done */}
      <View style={[styles.card, styles.hero]}>
        <View style={[styles.heroTop, isMobile && { flexDirection: 'column', alignItems: 'stretch' }]}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center', flex: 1, minWidth: 0 }}>
            {photoNode}
            <View style={{ flex: 1, minWidth: 0 }}>
              {editingName ? (
                <View style={styles.nameEdit}>
                  <TextInput
                    style={styles.nameInput}
                    value={nameText}
                    onChangeText={(v) => setNameText(v.slice(0, 60))}
                    placeholder="e.g. Hall TV"
                    placeholderTextColor="#94a3b8"
                    onSubmitEditing={saveName}
                    autoFocus
                  />
                  <TouchableOpacity style={styles.nameGhost} onPress={() => setEditingName(false)} disabled={savingName}><Text style={styles.nameGhostText}>Cancel</Text></TouchableOpacity>
                  <TouchableOpacity style={styles.nameSave} onPress={saveName} disabled={savingName}>
                    {savingName ? <ActivityIndicator size="small" color="#ffffff" /> : <Text style={styles.nameSaveText}>Save</Text>}
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.deviceRow}>
                  <Text style={styles.deviceTitle} numberOfLines={1}>{iptvLabel({ ...account, device_name: deviceName })}</Text>
                  {readOnly || !canRename ? null : (
                    <TouchableOpacity style={styles.renameBtn} onPress={() => { setNameText(deviceName || ''); setEditingName(true); }} accessibilityLabel="Device name" title={deviceName ? 'Rename this device' : 'Name this device'}>
                      <Feather name="edit-2" size={12} color={IPTV} />
                    </TouchableOpacity>
                  )}
                  <Badge text={sts} bg={stsStyle.bg} fg={stsStyle.fg} />
                  {account?.combo_lock ? <Badge text="On combo" bg="#fdf2f8" fg="#be185d" /> : null}
                  {account?.internet_id && !account?.combo_lock ? <Badge text="Bound" bg="#f1f5f9" fg="#334155" /> : null}
                </View>
              )}
              <View style={styles.chips}>
                {stbNo ? (
                  <TouchableOpacity style={styles.chip} onPress={() => copyText(stbNo, 'STB No')}>
                    <Text style={styles.chipKey}>STB</Text><Text style={styles.chipVal}>{stbNo}</Text><Feather name="copy" size={11} color="#94a3b8" />
                  </TouchableOpacity>
                ) : <View style={styles.chip}><Text style={styles.chipKey}>STB</Text><Text style={[styles.chipVal, { color: '#94a3b8' }]}>not linked yet</Text></View>}
              </View>
              <View style={styles.custLine}>
                <Feather name="user" size={13} color="#64748b" />
                <Text style={styles.custName} numberOfLines={1}>{name}</Text>
                {!samePerson ? <Text style={{ fontSize: 11, color: '#b45309' }} numberOfLines={1}>(customer: {custName})</Text> : null}
                {mobile ? (
                  <>
                    <Text style={styles.dotSep}>·</Text>
                    <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} onPress={() => copyText(mobile, 'Mobile number')}>
                      <Feather name="phone" size={12} color="#64748b" />
                      <Text style={styles.mobileText}>{mobile}</Text>
                    </TouchableOpacity>
                    {!readOnly && onChangeMobile ? (
                      <TouchableOpacity style={styles.smallBtn} onPress={onChangeMobile} accessibilityLabel="Change mobile number">
                        <Feather name="edit-2" size={10} color={IPTV} />
                        <Text style={styles.smallBtnText}>Edit</Text>
                      </TouchableOpacity>
                    ) : null}
                  </>
                ) : null}
              </View>
            </View>
          </View>

          {/* expiry */}
          <View style={[styles.expiryBox, { backgroundColor: catchingUp ? '#f5f3ff' : hintBg }, isMobile && { alignItems: 'flex-start' }]}>
            <Text style={styles.expiryLabel}>{catchingUp ? 'Expiry' : parseApiDate(expiryValue) && parseApiDate(expiryValue).getTime() < Date.now() ? 'Expired on' : 'Expires on'}</Text>
            {catchingUp ? (
              <Text style={[styles.expiryHint, { color: '#7c3aed', fontSize: 13 }]}>{stbPending === 'updating' ? 'Updating from IPTV…' : 'Press Refresh'}</Text>
            ) : (
              <>
                <Text style={styles.expiryDate}>{formatLongDate(expiryValue)}</Text>
                <Text style={[styles.expiryHint, { color: hint.color }]}>{hint.text}</Text>
              </>
            )}
          </View>
        </View>

        {hasActions ? (
          <View style={[styles.actions, isMobile && { flexDirection: 'column', alignItems: 'stretch' }]}>
            {showRecheck ? (
              // last recharge was paid but not completed by Pioneer -> Recheck instead of Recharge
              <TouchableOpacity style={[styles.actPrimary, { backgroundColor: '#d97706' }]} onPress={onOpenRecharge} title={account.open_recharge.message || ''}>
                <Feather name="rotate-ccw" size={15} color="#ffffff" />
                <Text style={styles.actPrimaryText}>Recheck Recharge · ₹{Number(account.open_recharge.amount || 0).toFixed(2)}</Text>
              </TouchableOpacity>
            ) : null}
            {showCancel ? (
              // Pioneer refused it (e.g. the pack is not valid): cancel and refund
              <TouchableOpacity style={[styles.actSecondary, { borderColor: '#fecdd3', backgroundColor: '#fff1f2' }]} onPress={onCancelRecharge}>
                <Feather name="x-circle" size={15} color="#e11d48" />
                <Text style={[styles.actSecondaryText, { color: '#e11d48' }]}>Cancel & refund</Text>
              </TouchableOpacity>
            ) : null}
            {showRecharge ? (
              // the operator sells IPTV on its own: the window asks the period (match an internet
              // account, or 1 / 3 / 6 / 12 months)
              <TouchableOpacity style={styles.actPrimary} onPress={onOpenRecharge}>
                <Feather name={rechargeType === 'advance' ? 'fast-forward' : 'zap'} size={15} color="#ffffff" />
                <Text style={styles.actPrimaryText}>{rechargeType === 'advance' ? 'Renew IPTV' : 'Recharge IPTV'}</Text>
              </TouchableOpacity>
            ) : null}
            {showMove ? (
              <TouchableOpacity style={styles.actPrimary} onPress={() => setMoveOpen(true)}>
                <Feather name="repeat" size={15} color="#ffffff" />
                <Text style={styles.actPrimaryText}>Move to another STB</Text>
              </TouchableOpacity>
            ) : null}
            {(showRecheck || showRecharge || showMove) && stbAction && !isMobile ? <View style={{ flex: 1 }} /> : null}
            {stbAction === 'replace' ? (
              <TouchableOpacity style={styles.actSecondary} onPress={() => setStbMode('replace')}>
                <Feather name="refresh-cw" size={14} color={IPTV} />
                <Text style={styles.actSecondaryText}>Replace STB</Text>
              </TouchableOpacity>
            ) : stbAction === 'remove' ? (
              <TouchableOpacity style={[styles.actSecondary, { borderColor: '#fecaca' }]} onPress={() => setStbMode('remove')}>
                <Feather name="trash-2" size={14} color="#dc2626" />
                <Text style={[styles.actSecondaryText, { color: '#dc2626' }]}>Remove STB</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {/* notes: what is going on with this box */}
        <View style={styles.notes}>
          {account?.removed ? (
            // replaced / deleted at IPTV, paid months still waiting (iptv_stb_replace.php)
            <View style={styles.comboNote}>
              <Feather name="alert-triangle" size={13} color="#be185d" />
              <Text style={styles.comboNoteText}>Removed at IPTV. {account.waiting_months} paid month(s) are held until they are moved to the customer's new STB.</Text>
            </View>
          ) : null}
          {catchingUp ? (
            <View style={[styles.comboNote, { flexDirection: 'column', alignItems: 'stretch', gap: 8, backgroundColor: '#f5f3ff', borderColor: '#ddd6fe' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {stbPending === 'updating' ? <ActivityIndicator size="small" color={IPTV} /> : <Feather name="check-circle" size={14} color={IPTV} />}
                <Text style={{ flex: 1, fontSize: 12.5, color: '#5b21b6' }}>
                  {stbPending === 'updating' ? "STB replaced. Updating the new box's details from IPTV…" : 'STB replaced. IPTV may take a few minutes to show the new box - press Refresh to see its details.'}
                </Text>
                {stbPending === 'refresh' && onRefreshAll ? (
                  <TouchableOpacity style={[styles.actSecondary, { backgroundColor: IPTV, borderColor: IPTV, height: 32 }]} onPress={onRefreshAll}>
                    <Feather name="refresh-cw" size={13} color="#ffffff" />
                    <Text style={[styles.actSecondaryText, { color: '#ffffff' }]}>Refresh</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          ) : null}
          {/* paid while the STB was not added: kept in the customer wallet, sent with Refresh / Retrack */}
          {!account?.removed ? <IptvHoldCard iptvId={account?.id} readOnly={readOnly} onState={setHeld} onDone={() => { if (onRefresh) onRefresh(); else if (onSync) onSync(); }} /> : null}
          {paidNote ? (
            <View style={[styles.comboNote, { backgroundColor: '#fffbeb', borderColor: '#fde68a' }]}>
              <Feather name="clock" size={13} color="#b45309" />
              <Text style={[styles.comboNoteText, { color: '#92400e', flex: 1 }]}>Paid till {formatApiDate(account.paid_till)} - waiting at IPTV.{onSync && !readOnly ? ' Checked again every 2 minutes.' : ''}</Text>
              {onSync && !readOnly ? (
                <TouchableOpacity onPress={doSync} disabled={syncing} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: '#fcd34d', backgroundColor: '#fff' }}>
                  {syncing ? <ActivityIndicator size="small" color="#b45309" /> : <Feather name="refresh-cw" size={12} color="#b45309" />}
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#b45309' }}>Refresh</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
          {/* Replace STB in progress */}
          <IptvStbJobNote job={account?.stb_job} readOnly={readOnly} styles={styles} onChanged={() => onRefresh && onRefresh()}
            onChangeStb={canChangeStb ? () => { setStbMode('replace'); if (onRefresh) onRefresh(); } : null} />
          {comboNote ? (
            // on a running combo: only Combo Recharge (same combo) until internet and IPTV have both expired
            <View style={styles.comboNote}>
              <Feather name="layers" size={13} color="#be185d" />
              <Text style={styles.comboNoteText}>
                {offCombo
                  ? `Expired on combo "${account.combo_lock.combo_name}". Recharge IPTV renews it on its own and takes it off the combo${offNet ? ` (unbinds it from ${offNet.username})` : ''}.`
                  : `On combo "${account.combo_lock.combo_name}". Renew it from the internet account.`}
              </Text>
            </View>
          ) : null}
          {viaInternetNote ? (
            // Recharge / Renewal is on the internet account (Internet + IPTV, or IPTV)
            <View style={[styles.comboNote, { backgroundColor: '#f5f3ff', borderColor: '#ddd6fe' }]}>
              <Feather name="wifi" size={13} color="#6d28d9" />
              <Text style={[styles.comboNoteText, { color: '#5b21b6' }]}>
                {netOf ? `Recharge from the internet account ${netOf.username}.` : 'Recharge from the customer\'s internet account.'}
                {!hasBox ? ' No STB linked yet — it takes the package on its first login.' : ''}
              </Text>
            </View>
          ) : null}
          {account?.internet_id && !account?.removed ? (
            <UnbindLine kind="iptv" account={account} customer={customer} onDone={onRefresh} readOnly={readOnly} />
          ) : null}
        </View>
        {stbMode ? (
          <IptvStbChangeModal account={account} mode={stbMode} onClose={() => setStbMode(null)}
            onDone={(d) => { const m = stbMode; setStbMode(null); if (m === 'replace' && d?.status === 'done' && onStbReplaced) onStbReplaced(account.id); else if (onRefresh) onRefresh(); }} />
        ) : null}
        {moveOpen ? (
          <IptvMoveStbModal account={account} onClose={() => setMoveOpen(false)} onDone={() => { setMoveOpen(false); onRefresh && onRefresh(); }} />
        ) : null}
      </View>

      {/* DETAILS */}
      <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 16, alignItems: isMobile ? 'stretch' : 'flex-start', marginTop: 16 }}>
        <View style={[styles.card, { flex: isMobile ? undefined : 1, minWidth: 0 }]}>
          <View style={styles.cardHead}><Feather name="hard-drive" size={15} color={IPTV} /><Text style={styles.cardTitle}>Set-top box</Text></View>
          {boxRows.map((r) => <InfoRow key={r.label} label={r.label} value={r.value} copy={r.copy}>{r.node}</InfoRow>)}
        </View>
        <View style={[styles.card, { flex: isMobile ? undefined : 1, minWidth: 0 }]}>
          <View style={styles.cardHead}><Feather name="user" size={15} color={IPTV} /><Text style={styles.cardTitle}>Customer & account</Text></View>
          {custRows.map((r) => <InfoRow key={r.label} label={r.label} value={r.value}>{r.node}</InfoRow>)}
        </View>
      </View>

      {/* STB & PRODUCTS INFO */}
      {bottomSlot}

      <Modal visible={infoOpen} transparent animationType="fade" onRequestClose={() => setInfoOpen(false)}>
        <View style={styles.overlay}>
          <View style={styles.infoModal}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={[styles.cardTitle, { marginBottom: 0 }]}>STB & Products Info</Text>
              <TouchableOpacity onPress={() => setInfoOpen(false)}>
                <Feather name="x" size={20} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
            <InfoRow label="IPTV ID" value={clean(account.id)} />
            <InfoRow label="Pioneer STB ID" value={clean(account.pioneer_stb_id)} />
            <InfoRow label="STB No" value={stbNo} copy />
            <InfoRow label="VC Number" value={vcNo} copy />
            <InfoRow label="Plan" value={normalised.planLabel} />
            <InfoRow label="Sub Plan" value={normalised.subplanLabel} />
            <InfoRow label="Activated" value={formatLongDate(account.dad)} />
            <InfoRow label="Next Invoice" value={formatLongDate(account.nxt_inv_date)} />
            <InfoRow label="Expiry" value={catchingUp ? (stbPending === 'updating' ? 'Updating from IPTV…' : 'Press Refresh') : formatLongDate(expiryValue)} />
            <InfoRow label="Auto Renew" value={autoRenew ? 'On' : 'Off'} />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  smallBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, backgroundColor: 'rgba(139,92,246,0.08)', borderWidth: 1, borderColor: 'rgba(139,92,246,0.3)' },
  smallBtnText: { fontSize: 11, fontWeight: '700', color: '#7c3aed' },
  container: { flex: 1, width: '100%', backgroundColor: '#f1f5f9' },
  backBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: COLORS.glassBorder, marginBottom: 16 },
  backBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.textMain },

  card: { backgroundColor: '#ffffff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: '#e8ecf2', boxShadow: '0px 1px 3px rgba(15,23,42,0.05)' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a', letterSpacing: 0.2 },

  hero: { padding: 0, overflow: 'hidden', borderTopWidth: 3, borderTopColor: IPTV },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18 },
  avatar: { width: 64, height: 64, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  avatarEmpty: { justifyContent: 'center', alignItems: 'center', backgroundColor: '#f5f3ff', borderColor: '#ede9fe' },
  deviceRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  deviceTitle: { fontSize: 19, fontWeight: '800', color: '#0f172a', flexShrink: 1 },
  renameBtn: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(139,92,246,0.1)' },
  chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, height: 26, borderRadius: 7, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
  chipKey: { fontSize: 10, fontWeight: '800', color: '#7c3aed', letterSpacing: 0.4 },
  chipVal: { fontSize: 12.5, fontWeight: '700', color: '#0f172a', fontFamily: Platform.OS === 'web' ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined },
  custLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap' },
  custName: { fontSize: 13.5, fontWeight: '700', color: '#334155', flexShrink: 1 },
  dotSep: { color: '#cbd5e1', fontWeight: '800' },
  mobileText: { fontSize: 13.5, color: '#475569', fontWeight: '600' },

  expiryBox: { minWidth: 200, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, alignItems: 'flex-end' },
  expiryLabel: { fontSize: 10.5, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5 },
  expiryDate: { fontSize: 15, fontWeight: '800', color: COLORS.textMain, marginTop: 3 },
  expiryHint: { fontSize: 12, fontWeight: '800', marginTop: 2 },

  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', paddingHorizontal: 18, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9', backgroundColor: '#fcfcfe' },
  actPrimary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 40, paddingHorizontal: 18, borderRadius: 10, backgroundColor: IPTV },
  actPrimaryText: { fontSize: 13.5, fontWeight: '800', color: '#ffffff' },
  actSecondary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 40, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: '#c4b5fd', backgroundColor: '#ffffff' },
  actSecondaryText: { fontSize: 13, fontWeight: '700', color: '#7c3aed' },
  notes: { paddingHorizontal: 18, paddingBottom: 14, gap: 8 },

  nameEdit: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nameInput: { flex: 1, minWidth: 120, height: 38, borderWidth: 1, borderColor: '#c4b5fd', borderRadius: 8, paddingHorizontal: 10, fontSize: 14, color: COLORS.textMain, backgroundColor: '#ffffff' },
  nameGhost: { alignItems: 'center', justifyContent: 'center', height: 38, paddingHorizontal: 12, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.05)' },
  nameGhostText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  nameSave: { alignItems: 'center', justifyContent: 'center', height: 38, paddingHorizontal: 14, borderRadius: 8, backgroundColor: IPTV },
  nameSaveText: { fontSize: 12.5, fontWeight: '700', color: '#ffffff' },
  comboNote: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: 'rgba(236,72,153,0.06)', borderWidth: 1, borderColor: 'rgba(236,72,153,0.25)' },
  comboNoteText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#9d174d', lineHeight: 18 },
  rechargeBtn: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, borderRadius: 8, backgroundColor: IPTV },
  rechargeBtnText: { fontSize: 13.5, fontWeight: '700', color: '#ffffff' },
  stbBtn: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: '#c4b5fd', backgroundColor: '#ffffff' },
  stbBtnText: { fontSize: 13.5, fontWeight: '700', color: '#7c3aed' },

  infoRow: { flexDirection: 'row', alignItems: 'center', minHeight: 42, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  infoLabel: { width: 140, fontSize: 13, color: '#64748b' },
  infoValue: { fontSize: 13.5, fontWeight: '700', color: '#0f172a', wordBreak: 'break-all' },

  badge: { alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '800' },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  infoModal: { width: '100%', maxWidth: 480, backgroundColor: '#ffffff', borderRadius: 12, padding: 16, boxShadow: '0 4px 12px rgba(0,0,0,0.15)' },
});

// nothing to show while the account is being reloaded (kept outside: the body uses hooks)
export const IptvAccountDetails = (props) => (props.customer && props.account ? <IptvAccountDetailsBody {...props} /> : null);
