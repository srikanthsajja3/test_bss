// Cancel a RUNNING subscription (subscription_cancel.php) - super admin and Super Distributor only.
// Shows what the running paid recharges give back (paid x unused days / days, today counted as
// used), asks the reason, then cancels at the provider (RADIUS expiry today / Pioneer cancel) and
// refunds in OneBSS. An Internet + IPTV combo is cancelled together, with one refund. OTT: refused.
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, ActivityIndicator } from 'react-native';
import { toast } from '../toast/toast';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Btn, Note } from '../internet/shared';
import { formatApiDate } from '../CustomerAccountsOverview';

const RED = '#dc2626';
const inr = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const partsDiffer = (r) => (r.parts || []).length > 1 && new Set(r.parts.map((x) => `${x.unused_days}/${x.days}`)).size > 1;

// target: { kind: 'internet' | 'iptv', id, label }
export const CancelSubscriptionModal = ({ target, onClose, onDone }) => {
  const [quote, setQuote] = useState(null);
  const [err, setErr] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => {
    setQuote(null); setErr('');
    OneBssApi.getSubscriptionCancel(target.kind, target.id).then((res) => {
      if (!res.ok || res.data?.success === false) { setErr(res.data?.message || 'Could not work out the refund.'); return; }
      setQuote(res.data.data);
    });
  };
  useEffect(() => {
    if (!target) return;
    setReason('');
    load();
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  const what = quote?.what === 'combo' ? 'Internet + IPTV combo' : quote?.what === 'iptv' ? 'IPTV' : 'Internet';
  const run = async () => {
    setBusy(true);
    const res = await OneBssApi.cancelSubscription(target.kind, target.id, reason.trim(), quote.refund);
    setBusy(false);
    if (!res.ok || res.data?.success === false) {
      toast.error(res.data?.message || 'Could not cancel.');
      if (res.status === 409 && res.data?.data) setQuote(res.data.data); // the refund changed: show the new one
      return;
    }
    toast.success(res.data.message || 'Cancelled.');
    onDone?.(res.data);
    onClose(true);
  };

  return (
    <ModalShell visible={!!target} title="Cancel subscription" icon="x-octagon" iconColor={RED} onClose={() => onClose(false)} maxWidth={640} busy={busy}
      footer={(
        <>
          <Btn label="Close" kind="ghost" onPress={() => onClose(false)} disabled={busy} />
          {quote && !quote.blocked ? (
            <Btn label={busy ? 'Cancelling…' : `Cancel & refund ${inr(quote.refund)}`} icon="x-circle" kind="danger" onPress={run} loading={busy}
              disabled={busy || reason.trim().length < 3} />
          ) : null}
        </>
      )}>
      <View style={{ gap: 10 }}>
        <Text style={st.sub}>{target?.label}</Text>
        {err ? <Note tone="error" text={err} /> : null}
        {!quote && !err ? <ActivityIndicator color={RED} /> : null}
        {quote ? (
          <>
            <Text style={st.what}>{what}{quote.internet ? ` · ${quote.internet.username}` : ''}{quote.iptv?.stb_box ? ` · STB ${quote.iptv.stb_box}` : ''}</Text>
            {quote.what === 'combo' ? <Note text="This is a combo: the Internet and the IPTV are cancelled together, with one refund." /> : null}
            {quote.blocked ? <Note tone="error" text={quote.blocked} /> : null}
            {quote.recharges?.length ? (
              <View>
                <View style={st.table}>
                  <View style={[st.tr, st.thRow]}>
                    <Text style={[st.th, { width: 84 }]}>Paid on</Text>
                    <Text style={[st.th, { flex: 1 }]}>Plan</Text>
                    <Text style={[st.th, { width: 78, textAlign: 'right' }]}>Paid</Text>
                    <Text style={[st.th, { width: 70, textAlign: 'right' }]}>Unused</Text>
                    <Text style={[st.th, { width: 82, textAlign: 'right' }]}>Refund</Text>
                  </View>
                  {quote.recharges.map((r) => (
                    <View key={r.log_id} style={st.tr}>
                      <Text style={[st.td, { width: 84 }]}>{formatApiDate(r.date, false)}</Text>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[st.td, { fontWeight: '700' }]} numberOfLines={2}>{r.plan}</Text>
                        <Text style={st.muted}>till {formatApiDate(r.until, false)}</Text>
                        {/* Internet and IPTV with different days: each one's own refund */}
                        {partsDiffer(r) ? r.parts.map((x) => (
                          <Text key={x.part} style={st.muted}>{x.part === 'iptv' ? 'IPTV' : 'Internet'}: {x.unused_days} / {x.days} d · {inr(x.refund)} of {inr(x.paid)}</Text>
                        )) : null}
                      </View>
                      <Text style={[st.td, { width: 78, textAlign: 'right' }]}>{inr(r.paid)}</Text>
                      <Text style={[st.td, { width: 70, textAlign: 'right' }]}>{partsDiffer(r) ? '' : `${r.unused_days} / ${r.days} d`}</Text>
                      <Text style={[st.td, { width: 82, textAlign: 'right', fontWeight: '800' }]}>{inr(r.refund)}</Text>
                    </View>
                  ))}
                  <View style={[st.tr, { backgroundColor: '#fef2f2' }]}>
                    <Text style={[st.td, { flex: 1, fontWeight: '800' }]}>Refund to the operator's wallet</Text>
                    <Text style={[st.td, { width: 100, textAlign: 'right', fontWeight: '900', color: RED }]}>{inr(quote.refund)}</Text>
                  </View>
                </View>
              </View>
            ) : null}
            {quote.margins_back > 0 ? <Text style={st.muted}>Includes {inr(quote.margins_back)} taken back from upper-level margins.</Text> : null}
            {!quote.blocked ? (
              <>
                <View>
                  <Text style={st.label}>Reason *</Text>
                  <TextInput style={st.input} value={reason} onChangeText={setReason} placeholder="e.g. customer shifted, asked to stop" placeholderTextColor="#94a3b8" maxLength={200} editable={!busy} />
                </View>
              </>
            ) : null}
          </>
        ) : null}
      </View>
    </ModalShell>
  );
};

const st = StyleSheet.create({
  sub: { fontSize: 12, color: '#64748b' },
  what: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  muted: { fontSize: 11.5, color: '#64748b' },
  label: { fontSize: 12, fontWeight: '800', color: '#334155', marginBottom: 6 },
  input: { height: 42, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', fontSize: 14, color: '#0f172a', backgroundColor: '#ffffff', outlineStyle: 'none' },
  table: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  thRow: { backgroundColor: '#f8fafc', borderTopWidth: 0 },
  th: { fontSize: 10.5, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 },
  td: { fontSize: 12.5, color: '#0f172a' },
});
