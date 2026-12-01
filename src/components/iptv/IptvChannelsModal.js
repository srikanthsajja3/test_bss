import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TextInput, ActivityIndicator, ScrollView, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell } from '../internet/shared';

/**
 * "Channels" of one IPTV pack (iptv_plan_channels.php): the pack (type, HD / SD / total) and its
 * channels with their bouquet, HD / SD and PAY / FTA. Pioneer gives no language / category.
 * Props: pack { sub_plan_id, name }, onClose
 */
export const IptvChannelsModal = ({ pack, onClose }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 640;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('all'); // all | hd | sd | fta

  useEffect(() => {
    let alive = true;
    setData(null);
    setError('');
    OneBssApi.getIptvChannels(pack.sub_plan_id).then((res) => {
      if (!alive) return;
      if (!res.ok || res.data?.success === false) setError(res.data?.message || 'Could not load the channels');
      else setData(res.data);
    });
    return () => { alive = false; };
  }, [pack.sub_plan_id]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.channels || []).filter((c) => {
      if (only === 'hd' && !c.hd) return false;
      if (only === 'sd' && c.hd) return false;
      if (only === 'fta' && c.kind !== 'FTA') return false;
      return !t || `${c.name} ${c.bouquet || ''}`.toLowerCase().includes(t);
    });
  }, [data, q, only]);

  const pk = data?.package;
  return (
    <ModalShell visible title="Channels" icon="tv" iconColor="#7c3aed" onClose={onClose} maxWidth={760}>
      <View style={s.pkg}>
        {[['Package', pk?.name || pack.name, 2.4], ['Type', pk?.type || '—', 1], ['HD', pk ? String(pk.hd) : '—', 0.7], ['SD', pk ? String(pk.sd) : '—', 0.7], ['Total', pk ? String(pk.total) : '—', 0.9]].map(([k, v, f]) => (
          <View key={k} style={[s.pkgCell, { flex: wide ? f : undefined, minWidth: wide ? 0 : '45%' }]}>
            <Text style={s.pkgKey}>{k}</Text>
            <Text style={s.pkgVal} numberOfLines={2}>{v}</Text>
          </View>
        ))}
      </View>

      <View style={s.tools}>
        <View style={s.search}>
          <Feather name="search" size={14} color="#94a3b8" />
          <TextInput style={s.searchIn} value={q} onChangeText={setQ} placeholder="Search channel or bouquet" placeholderTextColor="#94a3b8" />
        </View>
        <View style={s.chips}>
          {[['all', 'All'], ['hd', 'HD'], ['sd', 'SD'], ['fta', 'FTA']].map(([k, l]) => (
            <TouchableOpacity key={k} style={[s.chip, only === k && s.chipOn]} onPress={() => setOnly(k)}>
              <Text style={[s.chipText, only === k && s.chipTextOn]}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {error ? <Text style={s.err}>{error}</Text> : null}
      {!data && !error ? <ActivityIndicator style={{ marginVertical: 30 }} color="#7c3aed" /> : null}
      {data ? (
        <View style={s.table}>
          <View style={[s.tr, s.th]}>
            <Text style={[s.thText, { flex: 2.2 }]}>Channel</Text>
            {wide ? <Text style={[s.thText, { flex: 2 }]}>Bouquet</Text> : null}
            <Text style={[s.thText, { width: 44, textAlign: 'center' }]}>HD</Text>
            <Text style={[s.thText, { width: 56, textAlign: 'right' }]}>Type</Text>
          </View>
          <ScrollView style={{ maxHeight: 380 }}>
            {list.map((c) => (
              <View key={c.id} style={s.tr}>
                <View style={{ flex: 2.2, minWidth: 0 }}>
                  <Text style={s.td} numberOfLines={1}>{c.name}</Text>
                  {!wide && c.bouquet ? <Text style={s.sub} numberOfLines={1}>{c.bouquet}</Text> : null}
                </View>
                {wide ? <Text style={[s.td, s.muted, { flex: 2 }]} numberOfLines={1}>{c.bouquet || '—'}</Text> : null}
                <Text style={[s.td, { width: 44, textAlign: 'center', fontWeight: '700', color: c.hd ? '#7c3aed' : '#94a3b8' }]}>{c.hd ? 'HD' : 'SD'}</Text>
                <Text style={[s.td, { width: 56, textAlign: 'right', fontWeight: '700', color: c.kind === 'FTA' ? '#047857' : '#b45309' }]}>{c.kind}</Text>
              </View>
            ))}
            {!list.length ? <Text style={[s.muted, { padding: 16, textAlign: 'center' }]}>{data.channels?.length ? 'No channel matches.' : 'No channel list for this pack yet — run the IPTV plan sync.'}</Text> : null}
          </ScrollView>
        </View>
      ) : null}
      <Text style={s.foot}>
        {pk?.fta_added ? `Includes ${pk.fta_added} channels of ${pk.fta_name} (FTA goes with every DPO). ` : ''}HD = the name says HD. FTA = a free-to-air channel. From Pioneer's package list.
      </Text>
    </ModalShell>
  );
};

const s = StyleSheet.create({
  pkg: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, overflow: 'hidden', marginBottom: 12 },
  pkgCell: { padding: 10, borderRightWidth: 1, borderRightColor: '#f1f5f9', backgroundColor: '#f8fafc' },
  pkgKey: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.4, textTransform: 'uppercase' },
  pkgVal: { fontSize: 14, fontWeight: '700', color: '#0f172a', marginTop: 2 },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 },
  search: { flex: 1, minWidth: 200, flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, paddingHorizontal: 10, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, backgroundColor: '#fff' },
  searchIn: { flex: 1, fontSize: 13, color: '#0f172a', outlineStyle: 'none' },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { paddingHorizontal: 12, height: 32, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  chipOn: { backgroundColor: '#7c3aed', borderColor: '#7c3aed' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  chipTextOn: { color: '#fff' },
  table: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  th: { backgroundColor: '#f8fafc' },
  thText: { fontSize: 12, fontWeight: '800', color: '#334155' },
  td: { fontSize: 13, color: '#0f172a' },
  sub: { fontSize: 11, color: '#94a3b8' },
  muted: { color: '#64748b', fontSize: 12.5 },
  err: { color: '#dc2626', fontSize: 13, marginVertical: 10 },
  foot: { fontSize: 11, color: '#94a3b8', marginTop: 10 },
});
