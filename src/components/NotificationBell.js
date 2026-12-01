// Bell in the top bar: partner_notifications (new operators waiting for review, approvals).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../services/oneBssApi';

const ago = (ts) => {
  const t = Date.parse(String(ts || '').replace(' ', 'T'));
  if (!t) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export const NotificationBell = ({ isMobile, onOpenPartners }) => {
  const [data, setData] = useState({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState(null);
  const ref = useRef(null);

  const load = useCallback(() => {
    OneBssApi.getNotifications().then((res) => { if (res.ok) setData({ unread: res.data.unread || 0, items: res.data.items || [] }); });
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  const show = () => {
    const el = ref.current;
    if (el && typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      setAnchor({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right - 4) });
    }
    setOpen(true);
    load();
  };
  const readAll = () => OneBssApi.markNotificationRead(null).then(load);
  const openItem = (n) => {
    if (!n.read) OneBssApi.markNotificationRead(n.id).then(load);
    if (n.kind === 'operator_created' && onOpenPartners) { setOpen(false); onOpenPartners(); }
  };

  return (
    <>
      <TouchableOpacity ref={ref} style={[s.btn, open && s.btnOn]} onPress={show} accessibilityLabel={`Notifications${data.unread ? `, ${data.unread} unread` : ''}`}>
        <Feather name="bell" size={17} color={open ? '#0f766e' : '#0f172a'} />
        {data.unread ? <View style={s.badge}><Text style={s.badgeText}>{data.unread > 9 ? '9+' : data.unread}</Text></View> : null}
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1 }} onPress={() => setOpen(false)}>
          <Pressable style={[s.menu, anchor && !isMobile ? { top: anchor.top, right: anchor.right } : s.menuMobile]} onPress={() => {}}>
            <View style={s.head}>
              <Text style={s.title}>Notifications</Text>
              {data.unread ? <TouchableOpacity onPress={readAll}><Text style={s.link}>Mark all read</Text></TouchableOpacity> : null}
            </View>
            <ScrollView style={{ maxHeight: 380 }}>
              {!data.items.length ? <Text style={s.empty}>Nothing new.</Text> : null}
              {data.items.map((n) => (
                <TouchableOpacity key={n.id} style={[s.item, !n.read && s.itemNew]} onPress={() => openItem(n)}>
                  <View style={[s.icon, { backgroundColor: n.kind === 'operator_created' ? '#fef3c7' : '#dcfce7' }]}>
                    <Feather name={n.kind === 'operator_created' ? 'user-plus' : 'check-circle'} size={14} color={n.kind === 'operator_created' ? '#b45309' : '#15803d'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemTitle}>{n.title}</Text>
                    {n.body ? <Text style={s.itemBody}>{n.body}</Text> : null}
                    <Text style={s.itemTime}>{ago(n.created_at)}</Text>
                  </View>
                  {!n.read ? <View style={s.dot} /> : null}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
};

const s = StyleSheet.create({
  btn: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.04)' },
  btnOn: { backgroundColor: '#ecfdf5' },
  badge: { position: 'absolute', top: 3, right: 3, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: '#ef4444', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, borderWidth: 1.5, borderColor: '#fff' },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  menu: { position: 'absolute', width: 360, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e8edf3', boxShadow: '0px 16px 40px rgba(15,23,42,0.18)', overflow: 'hidden' },
  menuMobile: { top: 64, left: 12, right: 12, width: 'auto' },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  title: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  link: { fontSize: 12, fontWeight: '700', color: '#0f766e' },
  empty: { padding: 24, textAlign: 'center', color: '#94a3b8', fontSize: 13 },
  item: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#f8fafc', alignItems: 'flex-start' },
  itemNew: { backgroundColor: '#f8fffc' },
  icon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  itemTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  itemBody: { fontSize: 12, color: '#475569', marginTop: 2, lineHeight: 17 },
  itemTime: { fontSize: 11, color: '#94a3b8', marginTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10b981', marginTop: 6 },
});
