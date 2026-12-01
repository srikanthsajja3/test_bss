import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell, Note, Btn } from '../internet/shared';
import { formatApiDate } from '../CustomerAccountsOverview';
import { IptvSetupForm, IptvStbPicker } from './IptvSetupForm';

/**
 * Recharge — opened from an INTERNET account only. Lists what the operator was given:
 * Internet, Internet + IPTV, Internet + OTT, Internet + IPTV + OTT, IPTV, OTT.
 * The IPTV / OTT account used is the one bound to this internet account; a customer without one
 * gets it made here (IPTV without an STB: Pioneer renews by mobile, the STB takes the package on
 * its first login; OTT through the usual OTT registration).
 * While the internet is active it shows Renewal of the current package only, plus Change plan.
 *
 * Props: visible, onClose, account (raw internet account),
 *        onPick({ kind, mode, iptvId, ottId, created }) — kind: internet | iptv_combo | ott_combo | tri_combo | iptv | ott
 *        onNeedOtt(callback)  — no OTT account: open the OTT registration, then callback()
 *        onChangePlan()        — open Change plan
 */
const KINDS = {
  internet:   { label: 'Internet', sub: 'Internet plan only', icon: 'wifi', color: '#ea580c', count: 'internet' },
  iptv_combo: { label: 'Internet + IPTV', sub: 'Combo', icon: 'tv', color: '#db2777', count: 'iptv_combo', iptv: true },
  ott_combo:  { label: 'Internet + OTT', sub: 'Combo', icon: 'play-circle', color: '#0284c7', count: 'ott_combo', ott: true },
  tri_combo:  { label: 'Internet + IPTV + OTT', sub: 'Combo', icon: 'layers', color: '#7c3aed', count: 'tri_combo', iptv: true, ott: true },
  iptv:       { label: 'IPTV', sub: 'IPTV packs only', icon: 'tv', color: '#8b5cf6', count: 'iptv', iptv: true },
  ott:        { label: 'OTT', sub: 'OTT package only', icon: 'play-circle', color: '#0891b2', count: 'ott', ott: true },
};
const COMBO_KIND = { iptv: 'iptv_combo', ott: 'ott_combo', iptv_ott: 'tri_combo' };

export const RechargeHubModal = ({ visible, inline = false, onClose, account, onPick, onNeedOtt, onChangePlan, canChangePlan = true, allowed = null }) => {
  // staff roles: only the kinds they may recharge (internet / combo / iptv / ott)
  const may = (kind) => !allowed || !!allowed[kind === 'internet' ? 'internet' : kind.endsWith('_combo') ? 'combo' : kind];
  const { width } = useWindowDimensions();
  const grid = inline && width >= 1000; // in the page: two tiles per row
  const [menu, setMenu] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [chooseStb, setChooseStb] = useState(null); // { kind, list }
  const [chooseOtt, setChooseOtt] = useState(null);
  const [branches, setBranches] = useState(null); // new IPTV account: { kind, then, setup }

  const load = async () => {
    if (!account?.internet_id) return null;
    setLoading(true);
    setError('');
    const res = await OneBssApi.getRechargeMenu(account.internet_id);
    setLoading(false);
    if (!res.ok || res.data?.success === false) {
      setError(res.data?.message || `Could not load the recharge options (HTTP ${res.status}).`);
      return null;
    }
    setMenu(res.data.data);
    return res.data.data;
  };

  useEffect(() => {
    if (!visible) return;
    setMenu(null);
    setChooseStb(null);
    setChooseOtt(null);
    setBranches(null);
    setBusy('');
    load();
  }, [visible, account?.internet_id]);

  const autoRef = React.useRef(false);
  const finish = (kind, iptvId, ottId, created = false) => {
    onPick && onPick({
      kind, mode: menu?.mode || 'recharge', iptvId: iptvId || null, ottId: ottId || null, created,
      auto: autoRef.current, // Renewal went straight on (no choice shown)
      renewalAvailable: menu?.renewal ? menu.renewal.available !== false : true,
    });
  };

  // the IPTV account for this internet account (bound / the only free one / pick / create)
  const withIptv = async (kind, then, answers = null) => {
    const tv = menu.iptv;
    if (tv.account) return then(tv.account.id, false);
    if (tv.free.length > 1) {
      setChooseStb({ kind, list: tv.free, then });
      return null;
    }
    if (!tv.can_create) {
      setError('IPTV is not set up for this operator, so an IPTV account cannot be made for this customer.');
      return null;
    }
    setBusy(kind);
    const res = await OneBssApi.createPendingIptv(account.internet_id, answers || {});
    setBusy('');
    const d = res.data || {};
    if (d.needs_setup || d.choose_branch) {
      // branch / "has an IPTV box?" / STB first (an STB not available is shown in the form)
      setBranches({ kind, then, setup: { ...d, ask_branch: d.ask_branch ?? !!d.choose_branch, ask_box: d.ask_box ?? true } });
      return null;
    }
    setBranches(null);
    if (d.choose_account && (d.accounts || []).length) {
      setChooseStb({ kind, list: d.accounts, then });
      return null;
    }
    if (!res.ok || d.success === false) {
      setError(d.message || 'Could not make the IPTV account.');
      return null;
    }
    return then(d.iptv_id, true);
  };

  const withOtt = (kind, then) => {
    const o = menu.ott;
    if (o.account) return then(o.account.id, false);
    if (o.free.length > 1) {
      setChooseOtt({ kind, list: o.free, then });
      return null;
    }
    if (!o.can_create) {
      setError('OTT is not set up for this operator, so an OTT account cannot be made for this customer.');
      return null;
    }
    // registration needs the customer's details: the usual OTT form, then back here
    onNeedOtt && onNeedOtt(async () => {
      const m = await load();
      if (m?.ott?.account) then(m.ott.account.id, true);
    });
    return null;
  };

  const pick = (kind) => {
    if (!menu || busy) return;
    setError('');
    const k = KINDS[kind];
    const afterTv = (iptvId, tvCreated) => {
      if (k.ott) return withOtt(kind, (ottId, ottCreated) => finish(kind, iptvId, ottId, tvCreated || ottCreated));
      return finish(kind, iptvId, null, tvCreated);
    };
    if (k.iptv) return withIptv(kind, afterTv);
    if (k.ott) return withOtt(kind, (ottId, created) => finish(kind, null, ottId, created));
    return finish(kind, null, null);
  };

  const net = menu?.internet;
  const renewal = menu?.mode === 'renewal' ? menu.renewal : null;
  const renewalKind = renewal ? (renewal.kind === 'combo' ? COMBO_KIND[renewal.combo_type] || 'iptv_combo' : 'internet') : null;
  // on a combo the IPTV / OTT go with it; otherwise they can be recharged on their own too
  const extras = menu ? (renewal && renewal.kind === 'combo' ? [] : ['iptv', 'ott'].filter((x) => menu.counts[x] > 0 && may(x))) : [];
  const list = menu ? (renewal ? extras : Object.keys(KINDS).filter((x) => menu.counts[KINDS[x].count] > 0 && may(x))) : [];
  const ottOnCombo = renewal?.kind === 'combo' && (renewal.combo_type === 'ott' || renewal.combo_type === 'iptv_ott');

  // Renewal with nothing else to choose: straight to the current package's renewal
  useEffect(() => {
    autoRef.current = false;
    if (!menu || menu.mode !== 'renewal' || !renewal || extras.length || !may(renewalKind)) return;
    autoRef.current = true;
    pick(renewalKind);
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoGoing = !!menu && menu.mode === 'renewal' && !!renewal && !extras.length && may(renewalKind);

  const tile = (kind, opts = {}) => {
    const k = KINDS[kind];
    const n = menu.counts[k.count];
    const needsNew = (k.iptv && !menu.iptv.account && !menu.iptv.free.length) || (k.ott && !menu.ott.account && !menu.ott.free.length);
    return (
      <TouchableOpacity key={kind + (opts.big ? '-r' : '')} style={[st.tile, opts.big && st.tileBig, { borderColor: `${k.color}55` }, opts.off && { opacity: 0.55 }]} onPress={() => !opts.off && pick(kind)} disabled={!!busy || !!opts.off} activeOpacity={0.7}>
        <View style={[st.tileIcon, { backgroundColor: `${k.color}18` }]}>
          {busy === kind ? <ActivityIndicator size="small" color={k.color} /> : <Feather name={opts.big ? 'fast-forward' : k.icon} size={18} color={k.color} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.tileTitle} numberOfLines={1}>{opts.title || k.label}</Text>
          <Text style={st.tileSub} numberOfLines={2}>
            {opts.sub || `${n} plan${n === 1 ? '' : 's'}${needsNew ? ` · a new ${k.iptv && !menu.iptv.account ? 'IPTV' : 'OTT'} account will be made` : ''}`}
          </Text>
        </View>
        <Feather name="chevron-right" size={18} color="#94a3b8" />
      </TouchableOpacity>
    );
  };

  return (
    <ModalShell inline={inline} visible={visible} title={renewal ? 'Renewal' : 'Recharge'} icon={renewal ? 'fast-forward' : 'refresh-cw'} iconColor="#ea580c" onClose={onClose} maxWidth={520}
      footer={inline ? <Btn label="Back" kind="ghost" onPress={onClose} /> : null}>
      {loading && !menu ? (
        <View style={st.center}><ActivityIndicator color="#ea580c" /><Text style={st.muted}>Loading…</Text></View>
      ) : null}
      {error ? <Note tone="error" text={error} /> : null}
      {menu && autoGoing && !error ? (
        <View style={st.center}><ActivityIndicator color="#ea580c" /></View>
      ) : menu ? (
        <ScrollView style={inline ? null : { maxHeight: 560 }}>
          {inline ? null : (
          <View style={st.head}>
            <Feather name="wifi" size={16} color="#ea580c" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.headTitle} numberOfLines={1}>{net.username}</Text>
              <Text style={st.tileSub} numberOfLines={1}>
                {net.combo ? `Combo ${net.combo.combo_name}` : net.plan_name || 'No package'} · {net.is_active ? `Valid till ${formatApiDate(net.expiration)}` : `Expired ${formatApiDate(net.expiration)}`}
              </Text>
            </View>
            <View style={[st.pill, { backgroundColor: net.is_active ? '#dcfce7' : '#fee2e2' }]}>
              <Text style={[st.pillText, { color: net.is_active ? '#15803d' : '#b91c1c' }]}>{net.is_active ? 'ACTIVE' : 'EXPIRED'}</Text>
            </View>
          </View>
          )}

          {chooseStb ? (
            <IptvStbPicker
              accounts={chooseStb.list}
              username={net.username}
              busy={!!busy}
              onCancel={() => setChooseStb(null)}
              onPick={(id) => { const c = chooseStb; setChooseStb(null); c.then(id, false); }}
            />
          ) : null}
          {chooseOtt ? (
            <View style={st.pickBox}>
              <Text style={st.section}>WHICH OTT ACCOUNT GOES WITH {net.username}?</Text>
              {chooseOtt.list.map((a) => (
                <TouchableOpacity key={a.id} style={st.option} onPress={() => { const c = chooseOtt; setChooseOtt(null); c.then(a.id, false); }}>
                  <Feather name="play-circle" size={14} color="#0284c7" />
                  <Text style={st.optionText} numberOfLines={1}>{a.label}</Text>
                  <Text style={st.tileSub}>{a.is_active ? 'Active' : 'Expired'}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          {branches ? (
            <IptvSetupForm
              setup={branches.setup}
              internetId={account.internet_id}
              busy={busy === branches.kind}
              onCancel={() => setBranches(null)}
              onSubmit={(a) => withIptv(branches.kind, branches.then, a)}
            />
          ) : null}

          {renewal ? (
            <>
              <Text style={st.section}>RENEW THE CURRENT PACKAGE</Text>
              {may(renewalKind) ? tile(renewalKind, { big: true, title: renewal.kind === 'combo' ? `${KINDS[renewalKind].label} · ${renewal.name}` : renewal.name || 'Current package', sub: renewal.available === false ? `Not in the plan list — choose a new package; it starts when the current one ends (${formatApiDate(net.expiration)})` : `Next period starts after ${formatApiDate(net.expiration)}` }) : null}
              {canChangePlan ? (
                <TouchableOpacity style={[st.changeBtn, ottOnCombo && { opacity: 0.5 }]} onPress={() => !ottOnCombo && onChangePlan && onChangePlan()} disabled={ottOnCombo}>
                  <Feather name="trending-up" size={16} color="#0f766e" />
                  <View style={{ flex: 1 }}>
                    <Text style={st.changeTitle}>Change plan</Text>
                    <Text style={st.tileSub}>{ottOnCombo ? 'Not possible while the OTT package is running (OTT can\'t be changed).' : 'Move to a higher plan now — the unused days are adjusted in the price.'}</Text>
                  </View>
                  <Feather name="chevron-right" size={18} color="#94a3b8" />
                </TouchableOpacity>
              ) : null}
              {list.length ? <Text style={st.section}>ALSO</Text> : null}
            </>
          ) : (
            <Text style={st.section}>CHOOSE WHAT TO RECHARGE</Text>
          )}
          <View style={grid ? { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' } : null}>
            {list.map((kind) => <View key={kind} style={grid ? { width: '49.3%' } : null}>{tile(kind)}</View>)}
          </View>
          {!renewal && !list.length ? <Note text="No plans are assigned to this operator yet." /> : null}
          {menu.iptv.bound_elsewhere > 0 || menu.ott.bound_elsewhere > 0 ? (
            <Text style={[st.muted, { marginTop: 10 }]}>
              The customer's other {menu.iptv.bound_elsewhere ? 'STBs' : ''}{menu.iptv.bound_elsewhere && menu.ott.bound_elsewhere ? ' / ' : ''}{menu.ott.bound_elsewhere ? 'OTT accounts' : ''} belong to their other internet accounts.
            </Text>
          ) : null}
        </ScrollView>
      ) : null}
    </ModalShell>
  );
};

const st = StyleSheet.create({
  center: { alignItems: 'center', gap: 8, padding: 24 },
  muted: { fontSize: 12, color: '#64748b' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa', marginBottom: 6 },
  headTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 10, fontWeight: '800' },
  section: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.6, marginTop: 14, marginBottom: 8 },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, backgroundColor: '#ffffff', marginBottom: 8 },
  tileBig: { padding: 14, backgroundColor: '#fffaf5' },
  tileIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tileTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  tileSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  changeBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#99f6e4', backgroundColor: '#f0fdfa', marginBottom: 8 },
  changeTitle: { fontSize: 14, fontWeight: '700', color: '#0f766e' },
  pickBox: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#ddd6fe', backgroundColor: '#faf5ff', marginTop: 10, gap: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e9d5ff' },
  optionText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#0f172a' },
});
