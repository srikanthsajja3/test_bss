import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../../constants/theme';
import { parseApiDate, formatApiDate } from '../CustomerAccountsOverview';
import { UnbindLine } from '../UnbindLine';

const OTT = '#0284c7';
const clean = (v) => (v === null || v === undefined || v === 'null' || String(v).trim() === '' ? '' : String(v).trim());

/** "Zee5, SonyLIV | Hotstar" -> ['Zee5', 'SonyLIV', 'Hotstar'] */
export const ottAppNames = (list) => {
  const t = clean(list);
  if (!t) return [];
  let arr = null;
  if (t.startsWith('[')) {
    try {
      const j = JSON.parse(t);
      if (Array.isArray(j)) arr = j.map((x) => (typeof x === 'string' ? x : x?.name || x?.provider_name || '')).filter(Boolean);
    } catch (e) {
      arr = null;
    }
  }
  if (!arr) arr = t.split(/[,|;\n]+/);
  return [...new Set(arr.map((x) => String(x).trim()).filter(Boolean))];
};

/**
 * One OTT account's page (opened from its card): package, expiry, the OTT apps it renews
 * (logos to come later), and its own Recharge when the operator sells OTT on its own.
 *
 * Props: customer, account (raw ott_accounts[i]), onBack, backLabel, topSlot, bottomSlot,
 *        onOpenRecharge() (Recharge / Recheck), onCancelRecharge(), readOnly
 */
export const OttAccountDetails = ({ customer, account, onBack, backLabel = 'Back to Accounts', topSlot = null, bottomSlot = null, onOpenRecharge = null, onCancelRecharge = null, onRefresh = null, readOnly = false, rechargeHere = false }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 760;
  if (!customer || !account) return null;

  const exp = parseApiDate(account.expiration);
  const active = !!exp && exp.getTime() > Date.now() && account.status !== 'deactivated';
  const days = exp ? Math.ceil((exp.getTime() - Date.now()) / 86400000) : null;
  const statusText = clean(account.status_text) || (active ? 'Active' : exp ? 'Expired' : 'New');
  const tone = active ? { bg: '#ecfdf5', fg: '#047857' } : exp ? { bg: '#fef2f2', fg: '#b91c1c' } : { bg: '#f1f5f9', fg: '#475569' };
  const apps = ottAppNames(account.providers_list);
  const name = clean(customer.full_name) || [customer.first_name, customer.last_name].map(clean).filter(Boolean).join(' ') || '—';
  const open = account.open_recharge;

  const rows = [
    ['Subscriber ID', clean(account.subscriber_id) || `#${account.id}`],
    ['Customer', name],
    ['Mobile', clean(customer.mobile) || '—'],
    ['Package', clean(account.package_name) || 'No package yet'],
    ['Duration', clean(account.duration) || (account.validity_days ? `${account.validity_days} days` : '—')],
    ['Started', account.start_date ? formatApiDate(account.start_date) : '—'],
    ['Operator', clean(account.partner_name) || '—'],
  ];

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingHorizontal: isMobile ? 12 : 24, paddingVertical: isMobile ? 14 : 24, width: '100%' }}>
      <TouchableOpacity style={styles.backBtn} onPress={onBack}>
        <Feather name="arrow-left" size={16} color={COLORS.textMain} />
        <Text style={styles.backBtnText}>{backLabel}</Text>
      </TouchableOpacity>

      {topSlot}

      <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 20, alignItems: isMobile ? 'stretch' : 'flex-start' }}>
        {/* LEFT: status, expiry, recharge */}
        <View style={[styles.card, isMobile ? null : { width: 300 }]}>
          <View style={styles.head}>
            <View style={styles.headIcon}><Feather name="play-circle" size={22} color={OTT} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1}>OTT {clean(account.subscriber_id) || `#${account.id}`}</Text>
              <Text style={styles.sub} numberOfLines={1}>{clean(account.package_name) || 'No package yet'}</Text>
            </View>
          </View>
          <View style={styles.line}>
            <Text style={styles.label}>Status</Text>
            <View style={[styles.pill, { backgroundColor: tone.bg }]}><Text style={[styles.pillText, { color: tone.fg }]}>{statusText}</Text></View>
          </View>
          <View style={styles.line}>
            <Text style={styles.label}>Expiry</Text>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.value}>{exp ? formatApiDate(account.expiration) : '—'}</Text>
              {days !== null ? (
                <Text style={[styles.hint, { color: active ? '#047857' : '#b91c1c' }]}>
                  {active ? `${days} day${days === 1 ? '' : 's'} left` : days === 0 ? 'Expired today' : `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago`}
                </Text>
              ) : null}
            </View>
          </View>

          {readOnly ? null : open ? (
            <>
              <TouchableOpacity style={[styles.btn, { backgroundColor: '#d97706' }]} onPress={onOpenRecharge} title={open.message || ''}>
                <Feather name="rotate-ccw" size={15} color="#ffffff" />
                <Text style={styles.btnText}>Recheck Recharge · ₹{Number(open.amount || 0).toFixed(2)}</Text>
              </TouchableOpacity>
              {onCancelRecharge ? (
                <TouchableOpacity style={[styles.btn, { backgroundColor: '#fff1f2', borderWidth: 1, borderColor: '#fecdd3', marginTop: 8 }]} onPress={onCancelRecharge}>
                  <Feather name="x-circle" size={15} color="#e11d48" />
                  <Text style={[styles.btnText, { color: '#e11d48' }]}>Cancel & refund</Text>
                </TouchableOpacity>
              ) : null}
            </>
          ) : (account.solo_recharge || account.internet_id || rechargeHere) && onOpenRecharge && account.status !== 'deactivated' ? (
            <TouchableOpacity style={styles.btn} onPress={onOpenRecharge}>
              <Feather name={active ? 'fast-forward' : 'refresh-cw'} size={15} color="#ffffff" />
              <Text style={styles.btnText}>{active ? 'Renew OTT' : 'Recharge OTT'}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.note}>
              <Feather name="wifi" size={13} color={OTT} />
              <Text style={styles.noteText}>Recharge this OTT from the customer's internet account.</Text>
            </View>
          )}
          <UnbindLine kind="ott" account={account} customer={customer} onDone={onRefresh} readOnly={readOnly} />
        </View>

        {/* RIGHT: the OTT apps + details */}
        <View style={{ flex: isMobile ? undefined : 1, minWidth: 0, gap: 20 }}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>OTT apps{apps.length ? ` (${apps.length})` : ''}</Text>
            {apps.length ? (
              <View style={styles.apps}>
                {apps.map((a) => (
                  <View key={a} style={[styles.app, { width: isMobile ? '47%' : 150 }]}>
                    {/* logo comes here later */}
                    <View style={styles.appLogo}><Text style={styles.appLetter}>{a.slice(0, 1).toUpperCase()}</Text></View>
                    <Text style={styles.appName} numberOfLines={2}>{a}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.sub}>{account.package_name ? 'The app list of this package is not synced yet.' : 'No package yet - the apps show after the first recharge.'}</Text>
            )}
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Details</Text>
            {rows.map(([l, v]) => (
              <View key={l} style={styles.row}>
                <Text style={styles.rowLabel}>{l}</Text>
                <Text style={styles.rowValue} numberOfLines={2}>{v}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>

      {bottomSlot}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', backgroundColor: '#f1f5f9' },
  backBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: COLORS.glassBorder, marginBottom: 16 },
  backBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.textMain },
  card: { backgroundColor: '#ffffff', borderRadius: 10, padding: 16, boxShadow: '0px 1px 4px rgba(0,0,0,0.06)' },
  cardTitle: { fontSize: 18, fontWeight: '500', color: OTT, marginBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  headIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: 'rgba(14,165,233,0.12)', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '800', color: COLORS.textMain },
  sub: { fontSize: 12.5, color: '#64748b', marginTop: 2 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingTop: 12, marginTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  label: { fontSize: 13, color: '#64748b' },
  value: { fontSize: 13, fontWeight: '700', color: COLORS.textMain },
  hint: { fontSize: 11, fontWeight: '700', marginTop: 1 },
  pill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 6 },
  pillText: { fontSize: 12, fontWeight: '700' },
  btn: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 16, paddingVertical: 11, borderRadius: 8, backgroundColor: OTT },
  btnText: { fontSize: 14, fontWeight: '700', color: '#ffffff' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16, padding: 8, borderRadius: 8, backgroundColor: 'rgba(14,165,233,0.06)', borderWidth: 1, borderColor: 'rgba(14,165,233,0.25)' },
  noteText: { flex: 1, fontSize: 11.5, fontWeight: '600', color: '#075985' },
  apps: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  app: { alignItems: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  appLogo: { width: 52, height: 52, borderRadius: 14, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  appLetter: { fontSize: 22, fontWeight: '800', color: OTT },
  appName: { fontSize: 12.5, fontWeight: '700', color: COLORS.textMain, textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  rowLabel: { fontSize: 13, color: '#64748b' },
  rowValue: { fontSize: 13, fontWeight: '700', color: COLORS.textMain, textAlign: 'right', flexShrink: 1 },
});

export default OttAccountDetails;
