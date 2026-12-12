// BilingualNote — a warning in English with the same line in Telugu under it (recharge pages).
// The Telugu line uses Noto Sans Telugu (loaded once from Google Fonts on the web), falling back
// to the system's Telugu font.
import React from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';

const TELUGU_FONT_URL = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Telugu:wght@400;600&display=swap';
let fontAsked = false;
const ensureTeluguFont = () => {
  if (fontAsked || Platform.OS !== 'web' || typeof document === 'undefined') return;
  fontAsked = true;
  try {
    if (document.querySelector(`link[href="${TELUGU_FONT_URL}"]`)) return;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = TELUGU_FONT_URL;
    document.head.appendChild(l);
  } catch (e) {}
};
export const TELUGU_FONT = Platform.OS === 'web' ? "'Noto Sans Telugu', 'Nirmala UI', 'Gautami', sans-serif" : undefined;

export const BilingualNote = ({ en, te, tone = 'warn', children, style }) => {
  ensureTeluguFont();
  const c = tone === 'info' ? { bg: '#eff6ff', bd: '#bfdbfe', fg: '#1e40af' } : { bg: '#fffbeb', bd: '#fde68a', fg: '#92400e' };
  return (
    <View style={[s.box, { backgroundColor: c.bg, borderColor: c.bd }, style]}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Feather name="alert-triangle" size={14} color={c.fg} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[s.en, { color: c.fg }]}>{en}</Text>
          <Text style={[s.te, { color: c.fg }]}>{te}</Text>
        </View>
      </View>
      {children}
    </View>
  );
};

/** Every recharge / renewal / change plan page: check before paying - it can't be cancelled. */
export const NoCancelNote = ({ style }) => (
  <BilingualNote
    style={style}
    en="Check the account and the package before you pay - a recharge can't be cancelled after it is done."
    te="రీఛార్జ్ చేసే ముందు ప్యాకేజీని మరియు అకౌంట్ను సరిచూసుకోండి - రీఛార్జ్ చేసిన తర్వాత దానిని రద్దు చేయడం సాధ్యం కాదు."
  />
);

const s = StyleSheet.create({
  box: { marginTop: 10, padding: 10, borderRadius: 10, borderWidth: 1, gap: 6 },
  en: { fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  te: { fontSize: 13, lineHeight: 22, fontFamily: TELUGU_FONT },
});
