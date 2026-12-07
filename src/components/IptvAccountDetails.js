import React, { useState } from 'react';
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
  if (s === 'active') return { bg: '#22c55e', fg: '#ffffff' };
  if (s === 'expired') return { bg: '#f59e0b', fg: '#ffffff' };
  if (s.includes('suspend') || s.includes('deactive') || s.includes('inactive')) return { bg: '#ef4444', fg: '#ffffff' };
  return { bg: '#94a3b8', fg: '#ffffff' };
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
export const IptvAccountDetails = ({ customer, account, accountIndex, operatorName, onBack, onOpenRecharge, onCancelRecharge, onSync, onComboRecharge, onDeviceNameSaved, onChangeMobile = null, onChangeBranch = null, onRefresh = null, canChangeStb = false, stbPending = null, onStbReplaced = null, onRefreshAll = null, canRecharge = true, readOnly = false, canRename = true, backLabel = 'Back to Accounts', topSlot = null, bottomSlot = null }) => {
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

  if (!customer || !account) return null;

  const normalised = normaliseIptvAccount(account, accountIndex);
  const rechargeType = defaultRechargeType(normalised);
  const name = pick(customer.full_name, [customer.first_name, customer.last_name].filter(Boolean).join(' ')) || '—';
  const mobile = clean(customer.mobile);
  const sts = pick(account.sts, account.status) || 'Unknown';
  const stsStyle = statusStyle(sts);
  // paid-till date (expected expiry) is what the operator / customer sees; Pioneer's real expiry below it
  const expiryValue = iptvShownExpiry(account);
  const hint = expiryHint(expiryValue);
  const userType = pick(account.user_type, account.customer_type, customer.customer_type, customer.internet_accounts?.[0]?.customer_type);
  const autoRenew = String(account.auto_renew) === '1';
  const photo = fixDocUrl(clean(customer.profile_image));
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

  const leftRows = [
    { label: 'Device name', value: deviceName || 'Not named' },
    { label: 'STB No', value: stbNo, copy: true },
    { label: 'VC Number', value: vcNo, copy: true },
    { label: 'STB ID', value: stbId },
    { label: 'A/C No', value: pick(account.acc_no, account.account_no, customer.cust_bss_id, customer.cust_id) },
    { label: 'IPTV Customer ID', value: clean(account.pioneer_user_id) },
    { label: 'Username', value: pick(account.username, customer.mobile) },
    { label: 'User Type', node: userType ? <Badge text={userType.charAt(0).toUpperCase() + userType.slice(1)} bg="#3b82f6" /> : null },
  ];
  const rightRows = [
    { label: 'Operator Name', value: pick(account.operator_name, account.partner_name, operatorName) },
    { label: 'Branch', value: clean(account.branch_name), node: !readOnly && onChangeBranch ? (
      <>
        <Text style={[styles.infoValue, { flexShrink: 1 }]} selectable>{clean(account.branch_name) || '—'}</Text>
        <TouchableOpacity style={styles.smallBtn} onPress={onChangeBranch} accessibilityLabel="Change branch">
          <Feather name="edit-2" size={10} color={IPTV} />
          <Text style={styles.smallBtnText}>Change</Text>
        </TouchableOpacity>
      </>
    ) : null },
    { label: 'CAF No', value: pick(account.caf_no, account.caf_number) },
    { label: 'Register Date', value: formatLongDate(pick(account.register_date, account.created_at, customer.registered_date)) },
    { label: 'Last Renewal', value: formatLongDate(pick(account.last_renewal, account.dad)) },
    { label: 'Email', value: clean(customer.email) },
  ];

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

      <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 20, alignItems: isMobile ? 'stretch' : 'flex-start' }}>
        {/* LEFT — photo + customer summary + recharge */}
        <View style={[styles.card, styles.profileCard, isMobile ? null : { width: 280 }]}>
          {photo && !photoFailed ? (
            Platform.OS === 'web' ? (
              // the face is near the top: keep the top of the photo, crop the bottom
              <img src={photo} alt="" onError={() => setPhotoFailed(true)}
                style={{ width: 110, height: 130, borderRadius: 12, border: '1px solid #e2e8f0', objectFit: 'cover', objectPosition: 'center top', boxSizing: 'border-box', display: 'block' }} />
            ) : (
              <Image source={{ uri: photo }} style={[styles.photo, { height: 130 }]} resizeMode="cover" onError={() => setPhotoFailed(true)} />
            )
          ) : (
            <View style={[styles.photo, styles.photoEmpty]}>
              <Feather name="user" size={40} color="#cbd5e1" />
            </View>
          )}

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
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity style={styles.nameGhost} onPress={() => setEditingName(false)} disabled={savingName}><Text style={styles.nameGhostText}>Cancel</Text></TouchableOpacity>
                <TouchableOpacity style={styles.nameSave} onPress={saveName} disabled={savingName}>
                  {savingName ? <ActivityIndicator size="small" color="#ffffff" /> : <Text style={styles.nameSaveText}>Save</Text>}
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.deviceRow}>
              <Feather name="tv" size={15} color={IPTV} />
              <Text style={styles.deviceTitle} numberOfLines={1}>{iptvLabel({ ...account, device_name: deviceName })}</Text>
              {readOnly || !canRename ? null : (
                <TouchableOpacity style={styles.renameBtn} onPress={() => { setNameText(deviceName || ''); setEditingName(true); }} accessibilityLabel="Device name" title={deviceName ? 'Rename this device' : 'Name this device'}>
                  <Feather name="edit-2" size={12} color={IPTV} />
                </TouchableOpacity>
              )}
            </View>
          )}
          {deviceName && !editingName ? <Text style={styles.deviceSub}>STB {stbId}</Text> : null}
          <Text style={[styles.name, { marginTop: 8 }]} numberOfLines={2}>{name}</Text>
          {mobile ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <TouchableOpacity style={styles.mobileRow} onPress={() => copyText(mobile, 'Mobile number')}>
                <Feather name="phone" size={13} color="#64748b" />
                <Text style={styles.mobileText}>{mobile}</Text>
              </TouchableOpacity>
              {!readOnly && onChangeMobile ? (
                <TouchableOpacity style={[styles.smallBtn, { marginTop: 4 }]} onPress={onChangeMobile} accessibilityLabel="Change mobile number">
                  <Feather name="edit-2" size={10} color={IPTV} />
                  <Text style={styles.smallBtnText}>Edit</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          <View style={styles.statusBlock}>
            <View style={styles.statusLine}>
              <Text style={styles.statusLabel}>Status</Text>
              <Badge text={sts} bg={stsStyle.bg} fg={stsStyle.fg} />
            </View>
            <View style={styles.statusLine}>
              <Text style={styles.statusLabel}>Expiry</Text>
              <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
                {catchingUp ? (
                  <Text style={[styles.expiryHint, { color: '#7c3aed' }]}>{stbPending === 'updating' ? 'Updating from IPTV…' : 'Press Refresh'}</Text>
                ) : (
                  <>
                    <Text style={styles.expiryDate}>{formatLongDate(expiryValue)}</Text>
                    <Text style={[styles.expiryHint, { color: hint.color }]}>{hint.text}</Text>
                  </>
                )}

              </View>
            </View>
          </View>

          {account?.removed ? (
            // replaced / deleted at IPTV, paid months still waiting (iptv_stb_replace.php)
            <View style={[styles.comboNote, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Feather name="alert-triangle" size={13} color="#be185d" />
                <Text style={styles.comboNoteText}>
                  Removed at IPTV. {account.waiting_months} paid month(s) are held until they are moved to the customer's new STB.
                </Text>
              </View>
              {readOnly ? null : (
                <TouchableOpacity style={[styles.rechargeBtn, { backgroundColor: IPTV }]} onPress={() => setMoveOpen(true)}>
                  <Feather name="repeat" size={15} color="#ffffff" />
                  <Text style={styles.rechargeBtnText}>Move to another STB</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null}
          {catchingUp ? (
            <View style={{ gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#f5f3ff', borderWidth: 1, borderColor: '#ddd6fe' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {stbPending === 'updating' ? <ActivityIndicator size="small" color={IPTV} /> : <Feather name="check-circle" size={14} color={IPTV} />}
                <Text style={{ flex: 1, fontSize: 12.5, color: '#5b21b6' }}>
                  {stbPending === 'updating' ? "STB replaced. Updating the new box's details from IPTV…" : 'STB replaced. IPTV may take a few minutes to show the new box - press Refresh to see its details.'}
                </Text>
              </View>
              {stbPending === 'refresh' && onRefreshAll ? (
                <TouchableOpacity style={[styles.stbBtn, { marginTop: 0, backgroundColor: IPTV, borderColor: IPTV }]} onPress={onRefreshAll}>
                  <Feather name="refresh-cw" size={14} color="#ffffff" />
                  <Text style={[styles.stbBtnText, { color: '#ffffff' }]}>Refresh</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
                    {/* Replace STB (running) / Remove STB (expired) */}
          <IptvStbJobNote job={account?.stb_job} readOnly={readOnly} styles={styles} onChanged={() => onRefresh && onRefresh()}
            onChangeStb={canChangeStb ? () => { setStbMode('replace'); if (onRefresh) onRefresh(); } : null} />
          {!readOnly && canChangeStb && !catchingUp && !account?.removed && !account?.stb_job && String(account?.stb_box || '').trim() !== '' ? (
            !(parseApiDate(expiryValue) && parseApiDate(expiryValue).getTime() > Date.now()) ? (
              <TouchableOpacity style={[styles.stbBtn, { borderColor: '#fca5a5' }]} onPress={() => setStbMode('remove')}>
                <Feather name="trash-2" size={14} color="#dc2626" />
                <Text style={[styles.stbBtnText, { color: '#dc2626' }]}>Remove STB</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.stbBtn} onPress={() => setStbMode('replace')}>
                <Feather name="refresh-cw" size={14} color={IPTV} />
                <Text style={styles.stbBtnText}>Replace STB</Text>
              </TouchableOpacity>
            )
          ) : null}
          {stbMode ? (
            <IptvStbChangeModal account={account} mode={stbMode} onClose={() => setStbMode(null)}
              onDone={(d) => { const m = stbMode; setStbMode(null); if (m === 'replace' && d?.status === 'done' && onStbReplaced) onStbReplaced(account.id); else if (onRefresh) onRefresh(); }} />
          ) : null}
          {moveOpen ? (
            <IptvMoveStbModal account={account} onClose={() => setMoveOpen(false)} onDone={() => { setMoveOpen(false); onRefresh && onRefresh(); }} />
          ) : null}
          {readOnly || account?.removed ? null : account?.combo_lock && !account?.open_recharge ? (
            // on a running combo: only Combo Recharge (same combo) until internet and IPTV have both expired
            <View style={styles.comboNote}>
              <Feather name="layers" size={13} color="#be185d" />
              <Text style={styles.comboNoteText}>On combo "{account.combo_lock.combo_name}" till {formatApiDate(account.combo_lock.until, false)}. Renew it from the internet account.</Text>
            </View>
          ) : account?.open_recharge ? (
            // last recharge was paid but not completed by Pioneer -> Recheck instead of Recharge
            <TouchableOpacity style={[styles.rechargeBtn, { backgroundColor: '#d97706' }]} onPress={onOpenRecharge} title={account.open_recharge.message || ''}>
              <Feather name="rotate-ccw" size={15} color="#ffffff" />
              <Text style={styles.rechargeBtnText}>Recheck Recharge · ₹{Number(account.open_recharge.amount || 0).toFixed(2)}</Text>
            </TouchableOpacity>
          ) : null}
          {readOnly || !account?.open_recharge ? null : onCancelRecharge ? (
            // Pioneer refused it (e.g. the pack is not valid): cancel and refund
            <TouchableOpacity style={[styles.rechargeBtn, { backgroundColor: '#fff1f2', borderWidth: 1, borderColor: '#fecdd3', marginTop: 8 }]} onPress={onCancelRecharge}>
              <Feather name="x-circle" size={15} color="#e11d48" />
              <Text style={[styles.rechargeBtnText, { color: '#e11d48' }]}>Cancel & refund</Text>
            </TouchableOpacity>
          ) : null}
          {readOnly || account?.removed || account?.open_recharge || account?.combo_lock || !account?.solo_recharge || account?.internet_id || !onOpenRecharge || !canRecharge ? null : (
            // the operator sells IPTV on its own: Recharge here (the window asks the period:
            // match an internet account, or 1 / 3 / 6 / 12 months)
            <TouchableOpacity style={styles.rechargeBtn} onPress={onOpenRecharge}>
              <Feather name={rechargeType === 'advance' ? 'fast-forward' : 'refresh-cw'} size={15} color="#ffffff" />
              <Text style={styles.rechargeBtnText}>{rechargeType === 'advance' ? 'Renew IPTV' : 'Recharge IPTV'}</Text>
            </TouchableOpacity>
          )}
          {account?.internet_id && !account?.removed ? (
            <UnbindLine kind="iptv" account={account} customer={customer} onDone={onRefresh} readOnly={readOnly} />
          ) : null}
          {readOnly || account?.removed || account?.open_recharge || account?.combo_lock || (account?.solo_recharge && !account?.internet_id) ? null : (
            // Recharge / Renewal is on the internet account now (Internet + IPTV, or IPTV)
            <View style={[styles.comboNote, { backgroundColor: '#f5f3ff', borderColor: '#ddd6fe' }]}>
              <Feather name="wifi" size={13} color="#6d28d9" />
              <Text style={[styles.comboNoteText, { color: '#5b21b6' }]}>
                {(() => {
                  const net = (customer?.internet_accounts || []).find((a) => String(a.internet_id) === String(account?.internet_id));
                  return net ? `Recharge from the internet account ${net.username}.` : 'Recharge from the customer\'s internet account.';
                })()}
                {!account?.stb_box ? ' No STB linked yet — it takes the package on its first login.' : ''}
              </Text>
            </View>
          )}

          {/* <View style={styles.linkRow}>
            {onSync ? (
              <TouchableOpacity style={styles.linkBtn} onPress={doSync} disabled={syncing}>
                {syncing ? <ActivityIndicator size="small" color={IPTV} /> : <Feather name="refresh-cw" size={12} color={IPTV} />}
                <Text style={styles.linkBtnText}>Sync STB</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.linkBtn} onPress={() => setInfoOpen(true)}>
              <Feather name="info" size={12} color={IPTV} />
              <Text style={styles.linkBtnText}>STB & Products</Text>
            </TouchableOpacity>
          </View> */}
        </View>

        {/* RIGHT — basic info incl. STB / VC */}
        <View style={[styles.card, { flex: isMobile ? undefined : 1, minWidth: 0 }]}>
          <Text style={styles.cardTitle}>Basic Info</Text>
          <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 0 : 36 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              {leftRows.map((r) => <InfoRow key={r.label} label={r.label} value={r.value} copy={r.copy}>{r.node}</InfoRow>)}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              {rightRows.map((r) => <InfoRow key={r.label} label={r.label} value={r.value}>{r.node}</InfoRow>)}
            </View>
          </View>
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
  stbBtn: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: '#c4b5fd', backgroundColor: '#ffffff', marginTop: 4 },
  stbBtnText: { fontSize: 13.5, fontWeight: '700', color: '#7c3aed' },
  smallBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, backgroundColor: 'rgba(139,92,246,0.08)', borderWidth: 1, borderColor: 'rgba(139,92,246,0.3)' },
  smallBtnText: { fontSize: 11, fontWeight: '700', color: '#7c3aed' },
  container: { flex: 1, width: '100%', backgroundColor: '#f1f5f9' },
  backBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: COLORS.glassBorder, marginBottom: 16 },
  backBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.textMain },

  card: { backgroundColor: '#ffffff', borderRadius: 10, padding: 16, boxShadow: '0px 1px 4px rgba(0,0,0,0.06)' },
  cardTitle: { fontSize: 20, fontWeight: '400', color: IPTV, marginBottom: 12 },

  profileCard: { alignItems: 'center' },
  photo: { width: 110, height: 110, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  photoEmpty: { justifyContent: 'center', alignItems: 'center', backgroundColor: '#f8fafc' },
  name: { fontSize: 17, fontWeight: '700', color: COLORS.textMain, marginTop: 12, textAlign: 'center' },
  mobileRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  mobileText: { fontSize: 14, color: '#475569', fontWeight: '600' },

  statusBlock: { alignSelf: 'stretch', marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9', gap: 10 },
  statusLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  statusLabel: { fontSize: 13, color: '#64748b' },
  expiryDate: { fontSize: 13, fontWeight: '700', color: COLORS.textMain, textAlign: 'right' },
  expiryHint: { fontSize: 11, fontWeight: '700', marginTop: 1 },

  rechargeBtn: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 16, paddingVertical: 11, borderRadius: 8, backgroundColor: IPTV },
  rechargeBtnText: { fontSize: 14, fontWeight: '700', color: '#ffffff' },
  deviceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14, maxWidth: '100%' },
  deviceTitle: { fontSize: 16, fontWeight: '800', color: COLORS.textMain, flexShrink: 1 },
  deviceSub: { fontSize: 12, color: '#64748b', marginTop: 2, textAlign: 'center' },
  renameBtn: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(139,92,246,0.1)' },
  nameEdit: { alignSelf: 'stretch', gap: 8, marginTop: 14 },
  nameInput: { height: 40, borderWidth: 1, borderColor: '#c4b5fd', borderRadius: 8, paddingHorizontal: 10, fontSize: 14, color: COLORS.textMain, backgroundColor: '#ffffff' },
  nameGhost: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.05)' },
  nameGhostText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  nameSave: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8, backgroundColor: IPTV },
  nameSaveText: { fontSize: 12.5, fontWeight: '700', color: '#ffffff' },
  comboNote: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16, padding: 8, borderRadius: 8, backgroundColor: 'rgba(236,72,153,0.08)', borderWidth: 1, borderColor: 'rgba(236,72,153,0.3)' },
  comboNoteText: { flex: 1, fontSize: 11.5, fontWeight: '600', color: '#9d174d' },
  linkRow: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 12 },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  linkBtnText: { fontSize: 12, fontWeight: '700', color: IPTV },

  infoRow: { flexDirection: 'row', alignItems: 'center', minHeight: 45, paddingVertical: 8, paddingHorizontal: 10, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  infoLabel: { width: 130, fontSize: 14, color: '#374151' },
  infoValue: { fontSize: 14, fontWeight: '700', color: '#111827', wordBreak: 'break-all' },

  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4 },
  badgeText: { fontSize: 12, fontWeight: '700' },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  infoModal: { width: '100%', maxWidth: 480, backgroundColor: '#ffffff', borderRadius: 12, padding: 16, boxShadow: '0 4px 12px rgba(0,0,0,0.15)' },
});