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
  const c = tone === 'info' ? { bg: '#eff6ff', bd: '#bfdbfe', fg: '#1e40af' }
    : tone === 'error' ? { bg: '#fef2f2', bd: '#fecaca', fg: '#b91c1c' }
    : { bg: '#fffbeb', bd: '#fde68a', fg: '#92400e' };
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

/** Another package booked for the current expiry. */
export const ScheduleNote = ({ style }) => (
  <BilingualNote
    style={style}
    en="Scheduled: it starts when the current package ends - it can't be changed or cancelled after it is scheduled."
    te="షెడ్యూల్: ప్రస్తుత ప్యాకేజీ ముగిసినప్పుడు ఇది ప్రారంభమవుతుంది - షెడ్యూల్ చేసిన తర్వాత దీనిని మార్చలేరు లేదా రద్దు చేయలేరు."
  />
);

/** Change plan now: the unused days of the current package are taken off the price. */
export const ChangePlanNote = ({ style }) => (
  <BilingualNote
    style={style}
    en="Change plan: the new plan starts now and the unused days of the current package are taken off - it can't be undone after it is done."
    te="ప్లాన్ మార్పు: కొత్త ప్లాన్ ఇప్పుడే ప్రారంభమవుతుంది, ప్రస్తుత ప్యాకేజీలో వాడని రోజుల మొత్తం తగ్గించబడుతుంది - మార్చిన తర్వాత దీనిని రద్దు చేయడం సాధ్యం కాదు."
  />
);

/** Another running combo, the expiry kept. */
export const ComboChangeNote = ({ style }) => (
  <BilingualNote
    style={style}
    en="Combo change: the new combo starts now and the expiry stays the same; the unused value of the current combo is taken off - it can't be undone after it is done."
    te="కాంబో మార్పు: కొత్త కాంబో ఇప్పుడే ప్రారంభమవుతుంది, గడువు తేదీ మారదు; ప్రస్తుత కాంబోలో వాడని మొత్తం తగ్గించబడుతుంది - మార్చిన తర్వాత దీనిని రద్దు చేయడం సాధ్యం కాదు."
  />
);

/** One "IPTV – no STB yet" per customer: it is with another internet account. */
export const NoStbNote = ({ withAccount, stb, other, style }) => (stb && other ? (
  <BilingualNote
    style={style}
    tone="error"
    en={`This customer already has STB ${stb} under another operator, so IPTV cannot be recharged without an STB here. Recharge that STB with its own operator, or ask the admin which operator it belongs to.`}
    te={`ఈ కస్టమర్‌కు ఇప్పటికే వేరే ఆపరేటర్ దగ్గర STB ${stb} ఉంది, కాబట్టి ఇక్కడ STB లేకుండా IPTV రీఛార్జ్ చేయలేరు. ఆ STB ని దాని ఆపరేటర్ దగ్గరే రీఛార్జ్ చేయండి, లేదా అది ఏ ఆపరేటర్‌కు చెందిందో అడ్మిన్‌ను అడగండి.`}
  />
) : stb ? (
  <BilingualNote
    style={style}
    tone="error"
    en={`This customer already has STB ${stb}${withAccount ? ` with the internet account ${withAccount}` : ''}. IPTV cannot be recharged without an STB — add the new STB at IPTV first, press Refresh, then recharge.`}
    te={`ఈ కస్టమర్‌కు ఇప్పటికే STB ${stb} ఉంది${withAccount ? ` (ఇంటర్నెట్ అకౌంట్ ${withAccount})` : ''}. STB లేకుండా IPTV రీఛార్జ్ చేయలేరు — ముందుగా కొత్త STB ని IPTV లో జోడించి, Refresh నొక్కి, ఆ తర్వాత రీఛార్జ్ చేయండి.`}
  />
) : (
  <BilingualNote
    style={style}
    tone="error"
    en={`No STB for a combo: this customer's "IPTV – no STB yet" is already with the internet account ${withAccount || 'another account'}. A customer can have only one IPTV waiting for its STB — add the STB first, then renew.`}
    te={`కాంబో కోసం STB లేదు: ఈ కస్టమర్ యొక్క "IPTV – STB ఇంకా లేదు" ఇప్పటికే ఇంటర్నెట్ అకౌంట్ ${withAccount || 'వేరే అకౌంట్'} తో ఉంది. ఒక కస్టమర్‌కు STB కోసం వేచి ఉన్న ఒకే ఒక IPTV ఉండవచ్చు — ముందుగా STB ని జోడించి, ఆ తర్వాత రీన్యూ చేయండి.`}
  />
));

const s = StyleSheet.create({
  box: { marginTop: 10, padding: 10, borderRadius: 10, borderWidth: 1, gap: 6 },
  en: { fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  te: { fontSize: 13, lineHeight: 22, fontFamily: TELUGU_FONT },
});
