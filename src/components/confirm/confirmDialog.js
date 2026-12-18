import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

// "Are you sure?" before a step that spends money (recharge, change plan).
//   const ok = await confirmDialog({ title, description, confirmLabel });
//   Optional: notes: [{ title, text }] (highlighted boxes, e.g. the same warning in English and
//   Telugu); altLabel: a third button - the promise then resolves 'alt' for it;
//   primary: 'cancel' - the Cancel button is the highlighted (dark) one and Enter picks it.
// One <ConfirmHost /> is mounted in App.js. Looks like the shadcn AlertDialog: dimmed page,
// centred card, title + description, Cancel (outline) and Continue (dark) bottom-right
// (stacked full width on phones). Esc = Cancel, Enter = Continue.

let host = null;
const queue = [];

export const confirmDialog = (opts = {}) =>
  new Promise((resolve) => {
    const req = { ...opts, resolve };
    if (host) host(req);
    else queue.push(req);
  });

export const ConfirmHost = () => {
  const [req, setReq] = useState(null);
  const anim = useRef(new Animated.Value(0)).current;
  const { width } = useWindowDimensions();
  const phone = width < 560;

  useEffect(() => {
    host = (r) => setReq((cur) => {
      if (cur) cur.resolve(false); // a second request replaces an open one
      return r;
    });
    if (queue.length) host(queue.splice(0).pop());
    return () => { host = null; };
  }, []);

  useEffect(() => {
    if (!req) return undefined;
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }).start();
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
      if (e.key === 'Enter') { e.preventDefault(); close(req.primary !== 'cancel'); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [req]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = (ok) => {
    setReq((cur) => {
      if (cur) cur.resolve(ok === 'alt' ? 'alt' : !!ok);
      return null;
    });
  };

  if (!req) return null;
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] });
  const danger = req.tone === 'danger';
  const stayFirst = req.primary === 'cancel'; // the safe choice is the highlighted one

  return (
    <Modal transparent visible animationType="none" onRequestClose={() => close(false)}>
      <Animated.View style={[st.overlay, { opacity: anim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => close(false)} accessibilityLabel="Cancel" />
        <Animated.View style={[st.card, phone && st.cardPhone, { opacity: anim, transform: [{ scale }] }]} accessibilityRole="alert">
          <Text style={st.title}>{req.title || 'Are you absolutely sure?'}</Text>
          {req.description ? <Text style={st.desc}>{req.description}</Text> : null}
          {Array.isArray(req.lines) && req.lines.length ? (
            <View style={st.lines}>
              {req.lines.map(([k, v], i) => (
                <View key={i} style={st.line}>
                  <Text style={st.lineK}>{k}</Text>
                  <Text style={[st.lineV, i === req.lines.length - 1 && st.lineLast]} numberOfLines={2}>{v}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {Array.isArray(req.notes) && req.notes.length ? (
            <View style={{ gap: 8, marginTop: 4 }}>
              {req.notes.map((n, i) => (
                <View key={i} style={st.note}>
                  {n.title ? <Text style={st.noteTitle}>{n.title}</Text> : null}
                  <Text style={st.noteText}>{n.text}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <View style={[st.footer, phone && st.footerPhone]}>
            <Pressable autoFocus={stayFirst} onPress={() => close(false)} style={({ hovered, pressed }) => (stayFirst
              ? [st.btn, st.action, phone && st.btnPhone, (hovered || pressed) && { opacity: 0.9 }]
              : [st.btn, st.cancel, phone && st.btnPhone, (hovered || pressed) && st.cancelHover])}>
              <Text style={stayFirst ? st.actionText : st.cancelText}>{req.cancelLabel || 'Cancel'}</Text>
            </Pressable>
            {req.altLabel ? (
              <Pressable onPress={() => close('alt')} style={({ hovered, pressed }) => [st.btn, st.cancel, phone && st.btnPhone, (hovered || pressed) && st.cancelHover]}>
                <Text style={st.cancelText}>{req.altLabel}</Text>
              </Pressable>
            ) : null}
            <Pressable autoFocus={!stayFirst} onPress={() => close(true)} style={({ hovered, pressed }) => (stayFirst
              ? [st.btn, st.cancel, phone && st.btnPhone, (hovered || pressed) && st.cancelHover]
              : [st.btn, danger ? st.danger : st.action, phone && st.btnPhone, (hovered || pressed) && { opacity: 0.9 }])}>
              <Text style={stayFirst ? st.cancelText : st.actionText}>{req.confirmLabel || 'Continue'}</Text>
            </Pressable>
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
};

const FONT = Platform.OS === 'web' ? { fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' } : {};

const st = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: {
    width: '100%', maxWidth: 512, backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e5e5e5',
    padding: 24, gap: 8, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 12,
  },
  cardPhone: { padding: 20 },
  title: { ...FONT, fontSize: 18, fontWeight: '600', color: '#0a0a0a', lineHeight: 26 },
  desc: { ...FONT, fontSize: 14, color: '#737373', lineHeight: 21 },
  lines: { marginTop: 6, borderWidth: 1, borderColor: '#f0f0f0', borderRadius: 10, paddingVertical: 4, paddingHorizontal: 12, backgroundColor: '#fafafa' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 6 },
  lineK: { ...FONT, fontSize: 13, color: '#737373' },
  lineV: { ...FONT, fontSize: 13, color: '#0a0a0a', fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  lineLast: { fontSize: 15, fontWeight: '700' },
  note: { borderWidth: 1, borderColor: '#fde68a', backgroundColor: '#fffbeb', borderRadius: 10, padding: 10, gap: 3 },
  noteTitle: { ...FONT, fontSize: 11, fontWeight: '800', color: '#92400e', letterSpacing: 0.4 },
  noteText: { ...FONT, fontSize: 13, color: '#78350f', lineHeight: 20 },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 },
  footerPhone: { flexDirection: 'column-reverse', alignItems: 'stretch' },
  btn: { height: 36, paddingHorizontal: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  btnPhone: { height: 40 },
  cancel: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e5e5e5' },
  cancelHover: { backgroundColor: '#f5f5f5' },
  cancelText: { ...FONT, fontSize: 14, fontWeight: '500', color: '#0a0a0a' },
  action: { backgroundColor: '#171717' },
  danger: { backgroundColor: '#dc2626' },
  actionText: { ...FONT, fontSize: 14, fontWeight: '500', color: '#fafafa' },
});

export default confirmDialog;
