// "All Operators (n)" button with a searchable list (as on the Internet / IPTV subscribers page).
// Opens BELOW and to the RIGHT of the button, so it never goes under the sidebar.
import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';

export const OperatorFilterButton = ({ value, options = [], onChange, accent = '#2563eb' }) => {
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const sel = options.find((o) => String(o.value) === String(value));
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => String(o.label || '').toLowerCase().includes(t) || String(o.sub || '').toLowerCase().includes(t)) : options;
  }, [options, q]);
  const pick = (v) => { onChange(v); setOpen(false); setQ(''); };
  const on = !!value;
  return (
    <View style={{ position: 'relative', zIndex: 10000 }}>
      <TouchableOpacity
        onPress={() => setOpen((o) => !o)}
        activeOpacity={0.7}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, minWidth: 170, maxWidth: 320, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: on ? accent : '#cbd5e1', backgroundColor: '#fff', justifyContent: 'space-between' }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, overflow: 'hidden' }}>
          <Feather name="filter" size={14} color={on ? accent : '#64748b'} />
          <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: on ? accent : '#0f172a' }}>{sel ? sel.label : `All Operators (${options.length})`}</Text>
        </View>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={14} color="#64748b" />
      </TouchableOpacity>
      {open ? (
        <>
          <TouchableOpacity style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 9998 }} activeOpacity={1} onPress={() => { setOpen(false); setQ(''); }} />
          <View style={{ position: 'absolute', top: 44, left: 0, width: Math.min(380, width - 32), backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', padding: 8, zIndex: 10000, boxShadow: '0 12px 28px -4px rgba(0,0,0,0.2)' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6, paddingHorizontal: 10, height: 38, marginBottom: 8 }}>
              <Feather name="search" size={14} color="#64748b" />
              <TextInput style={{ flex: 1, fontSize: 13, color: '#0f172a', outlineStyle: 'none' }} placeholder="Search operator or company..." placeholderTextColor="#94a3b8" value={q} onChangeText={setQ} autoFocus />
              {q ? <TouchableOpacity onPress={() => setQ('')}><Feather name="x" size={13} color="#64748b" /></TouchableOpacity> : null}
            </View>
            <ScrollView style={{ maxHeight: 260 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
              {!q.trim() ? (
                <TouchableOpacity onPress={() => pick('')} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 6, backgroundColor: !on ? 'rgba(59,130,246,0.12)' : 'transparent' }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: !on ? '#2563eb' : '#1e293b' }}>All Operators ({options.length})</Text>
                  {!on ? <Feather name="check" size={14} color="#2563eb" /> : null}
                </TouchableOpacity>
              ) : null}
              {list.map((o) => {
                const s = String(o.value) === String(value);
                return (
                  <TouchableOpacity key={String(o.value)} onPress={() => pick(String(o.value))} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 6, backgroundColor: s ? 'rgba(59,130,246,0.12)' : 'transparent' }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: s ? '700' : '600', color: s ? '#2563eb' : '#1e293b' }}>{o.label}</Text>
                      {o.sub ? <Text numberOfLines={1} style={{ fontSize: 11, color: '#64748b' }}>{o.sub}</Text> : null}
                    </View>
                    {s ? <Feather name="check" size={14} color="#2563eb" /> : null}
                  </TouchableOpacity>
                );
              })}
              {!list.length ? <Text style={{ padding: 12, fontSize: 12.5, color: '#64748b', textAlign: 'center' }}>No operator matches</Text> : null}
            </ScrollView>
          </View>
        </>
      ) : null}
    </View>
  );
};

export default OperatorFilterButton;
