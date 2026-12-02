import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
  ScrollView,
  ImageBackground,
  Platform,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../constants/theme';
import { OneBssApi, setApiConfig } from '../services/oneBssApi';
import { toast } from '../components/toast/toast';
import ShapeGrid from '../components/login/ShapeGrid';

export const LoginScreen = ({ onLoginSuccess }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [focus, setFocus] = useState('');

  const passwordRef = useRef(null);

  const handleLogin = async () => {
    if (loading) return; // Enter pressed again while signing in
    setErrorMsg('');
    setLoading(true);

    try {
      const u = username.trim();
      const p = password.trim();

      if (!u || !p) {
        toast.error('Please enter both username and password.');
        setErrorMsg('Please enter both username and password.');
        setLoading(false);
        return;
      }

      const res = await OneBssApi.login(u, p);
      const data = res.data || {};

      if (!res.ok || !data.token) {
        toast.error(data.message || 'Invalid username or password. Access denied.');
        setErrorMsg(`❌ ${data.message || 'Invalid username or password. Access denied.'}`);
        setLoading(false);
        return;
      }

      const token = data.token;

      let decoded = null;
      try {
        const base64Url = token.split('.')[1];
        if (base64Url) {
          const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
          const jsonPayload = decodeURIComponent(
            atob(base64)
              .split('')
              .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
              .join('')
          );
          decoded = JSON.parse(jsonPayload);
        }
      } catch (e) {}

      // Role and partner come ONLY from the server-issued token. If they are missing
      // we refuse the login instead of guessing (an old fallback made such users Super Admin).
      const role = String(decoded?.role || '').toLowerCase().replace(/[\s_-]+/g, '');
      const partnerId = decoded?.partner_id || null;
      if (!['superadmin', 'admin', 'operator'].includes(role) || (role !== 'superadmin' && !partnerId)) {
        toast.error('Your account has no valid role assigned. Contact the administrator.');
        setErrorMsg('❌ Your account has no valid role assigned. Contact the administrator.');
        setLoading(false);
        return;
      }
      setApiConfig(undefined, token);
      const partnerName = decoded?.partner_name || decoded?.username || u;
      // staff login (office_staff): works as its partner, limited by its role's permissions
      const staff = decoded?.staff_id && data.staff ? { ...data.staff, staff_id: decoded.staff_id } : null;

      toast.success(`Welcome back, ${staff ? staff.staff_name : partnerName}!`);

      onLoginSuccess({
        username: u,
        role: role,
        partner_name: partnerName,
        company_name: decoded?.company_name || '',
        partner_id: partnerId,
        token: token,
        is_top: !!decoded?.is_top, // a Super Distributor
        ...(staff ? { staff } : {}),
        // a new operator waits for the super admin / Super Distributor review
        ...(data.review_status === 'pending' && !staff ? { review: 'pending' } : {}),
      });
    } catch (e) {
      toast.error('Invalid username or password. Authentication failed.');
      setErrorMsg('❌ Invalid username or password. Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const form = (
    <View style={[styles.loginCard, isMobile && styles.loginCardMobile]}>
      <View style={styles.cardHead}>
        <View style={styles.logoBadge}>
          <MaterialCommunityIcons name="shield-check" size={30} color={COLORS.primary} />
        </View>
        <Text style={styles.cardTitle}>OneBSS Platform</Text>
        <Text style={styles.cardSubtitle}>Log in to your business operation panel</Text>
      </View>

      {errorMsg ? (
        <View style={styles.errorBox}>
          <Feather name="alert-circle" size={14} color={COLORS.accentRose} />
          <Text style={styles.errorText}>{errorMsg.replace(/^❌\s*/, '')}</Text>
        </View>
      ) : null}

      <View style={styles.formGroup}>
        <Text style={styles.fieldLabel}>USERNAME</Text>
        <View style={[styles.inputWrapper, focus === 'u' && styles.inputFocus]}>
          <Feather name="user" size={15} color={focus === 'u' ? COLORS.primary : COLORS.textDim} />
          <TextInput
            style={styles.input}
            value={username}
            onChangeText={setUsername}
            onFocus={() => setFocus('u')}
            onBlur={() => setFocus('')}
            placeholder="Enter username"
            placeholderTextColor={COLORS.textDim}
            autoCapitalize="none"
            autoComplete="username"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => passwordRef.current && passwordRef.current.focus()}
          />
        </View>
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.fieldLabel}>PASSWORD</Text>
        <View style={[styles.inputWrapper, focus === 'p' && styles.inputFocus]}>
          <Feather name="lock" size={15} color={focus === 'p' ? COLORS.primary : COLORS.textDim} />
          <TextInput
            ref={passwordRef}
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            onFocus={() => setFocus('p')}
            onBlur={() => setFocus('')}
            secureTextEntry={!showPassword}
            placeholder="Enter password"
            placeholderTextColor={COLORS.textDim}
            autoComplete="current-password"
            returnKeyType="go"
            onSubmitEditing={handleLogin}
          />
          <TouchableOpacity onPress={() => setShowPassword((prev) => !prev)} accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
            <Feather name={showPassword ? 'eye-off' : 'eye'} size={15} color={COLORS.textDim} />
          </TouchableOpacity>
        </View>
      </View>

      <TouchableOpacity style={[styles.submitBtn, loading && styles.submitBtnDisabled]} onPress={handleLogin} disabled={loading} activeOpacity={0.85}>
        {loading ? (
          <ActivityIndicator size="small" color="#ffffff" />
        ) : (
          <>
            <Feather name="log-in" size={17} color="#ffffff" />
            <Text style={styles.submitBtnText}>Sign In</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={styles.container}>
      {/* background: a plain <img> on the web (always drawn, scales like CSS cover) */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {Platform.OS === 'web'
          ? (LOGIN_BG
              ? React.createElement('img', { src: LOGIN_BG, alt: '', style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: 0.55 } })
              : React.createElement('div', { style: { position: 'absolute', inset: 0, overflow: 'hidden' } },
                  React.createElement('img', { src: BG_SVG, alt: '', style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' } }),
                  React.createElement('div', { style: { position: 'absolute', inset: 0 } },
                    <ShapeGrid {...GRID} />)))
          : LOGIN_BG ? <ImageBackground source={{ uri: LOGIN_BG }} style={StyleSheet.absoluteFill} imageStyle={{ opacity: 0.55 }} /> : null}
      </View>
      {LOGIN_BG ? <View style={styles.photoShade} pointerEvents="none" /> : null}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.scrollContent, isMobile && { padding: 16 }]} keyboardShouldPersistTaps="handled">
        <View style={[styles.shell, { justifyContent: 'center' }, isMobile && styles.shellMobile]}>
          {form}
        </View>
      </ScrollView>
    </View>
  );
};


// The square grid over the background (React Bits ShapeGrid), kept calm: it does not drift
// (speed 0), only the square under the pointer lights (with a soft short trail), a click / tap
// sends one ripple out. On phones it lights where the finger touches and goes out on lift.
// ShapeGrid itself turns all motion off for "reduce motion".
const GRID = {
  shape: 'square',
  direction: 'none',
  speed: 0,
  cellSize: 56,
  lineWidth: 1,
  lineColor: 'rgba(255,255,255,0.06)',
  hoverColor: '#6ee7b7',
  hoverFillColor: '#34d399',
  fillOpacity: 0.08,
  rainbow: false,
  radius: 1,
  trail: 0.45,
  glow: 0.3,
  twinkle: 0,
  fade: 0.6,
  clickCascade: true,
  intro: false,
  tiltX: 0,
  tiltY: 0,
};

const BG_SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#06121f"/><stop offset="0.55" stop-color="#0b1b2e"/><stop offset="1" stop-color="#0a2a26"/>
    </linearGradient>
    <radialGradient id="g1" cx="0.18" cy="0.22" r="0.45"><stop offset="0" stop-color="#10b981" stop-opacity="0.35"/><stop offset="1" stop-color="#10b981" stop-opacity="0"/></radialGradient>
    <radialGradient id="g2" cx="0.85" cy="0.85" r="0.5"><stop offset="0" stop-color="#3b82f6" stop-opacity="0.28"/><stop offset="1" stop-color="#3b82f6" stop-opacity="0"/></radialGradient>
    <radialGradient id="g3" cx="0.7" cy="0.1" r="0.35"><stop offset="0" stop-color="#8b5cf6" stop-opacity="0.18"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></radialGradient>
    <linearGradient id="fib" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#10b981" stop-opacity="0"/><stop offset="0.5" stop-color="#34d399" stop-opacity="0.5"/><stop offset="1" stop-color="#60a5fa" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#g1)"/>
  <rect width="1600" height="1000" fill="url(#g2)"/>
  <rect width="1600" height="1000" fill="url(#g3)"/>
  <g fill="none" stroke="url(#fib)" stroke-width="1.4">
    <path d="M-50 780 C 300 640, 520 900, 860 720 S 1400 560, 1700 640"/>
    <path d="M-50 820 C 280 700, 560 960, 900 770 S 1380 620, 1700 700" stroke-opacity="0.6"/>
    <path d="M-50 860 C 320 760, 600 1000, 940 820 S 1420 680, 1700 760" stroke-opacity="0.35"/>
    <path d="M-50 180 C 260 260, 520 60, 900 170 S 1380 300, 1700 200" stroke-opacity="0.35"/>
  </g>
</svg>`);

// Background: a photo when set - its web address, e.g. '/login-bg.jpg' (a file put next to
// index.html on the server) - shown dimmed under a navy shade; else BG_SVG (navy, soft glows,
// fibre curves) under the ShapeGrid square grid (GRID).
const LOGIN_BG = null;


const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#07131f' },
  photoShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(6,18,31,0.55)' },
  scrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  shell: { width: '100%', maxWidth: 1080, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 56 },
  shellMobile: { flexDirection: 'column', gap: 18, maxWidth: 420 },
  hero: { flex: 1, maxWidth: 520, gap: 18 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  brandMark: { width: 46, height: 46, borderRadius: 13, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 24px rgba(16,185,129,0.35)' },
  brandName: { fontSize: 26, fontWeight: '800', color: '#ffffff', letterSpacing: 0.3 },
  heroTitle: { fontSize: 40, lineHeight: 48, fontWeight: '800', color: '#ffffff', letterSpacing: -0.5 },
  heroAccent: { color: '#34d399' },
  heroText: { fontSize: 15, lineHeight: 23, color: 'rgba(226,232,240,0.78)', maxWidth: 470 },
  features: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6 },
  feature: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, width: '47%', minWidth: 210, padding: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.045)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  featureIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  featureTitle: { fontSize: 13, fontWeight: '700', color: '#ffffff' },
  featureText: { fontSize: 11.5, lineHeight: 16, color: 'rgba(203,213,225,0.75)', marginTop: 2 },
  mobileBrand: { alignItems: 'center', gap: 2 },
  mobileTag: { fontSize: 12, color: 'rgba(203,213,225,0.8)', letterSpacing: 1 },
  loginCard: {
    width: '100%', maxWidth: 410, backgroundColor: '#ffffff', borderRadius: 20, padding: 32,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', boxShadow: '0 30px 60px rgba(2,6,23,0.45)', elevation: 12,
  },
  loginCardMobile: { padding: 22, borderRadius: 16 },
  cardHead: { marginBottom: 24, gap: 6, alignItems: 'center' },
  logoBadge: { width: 64, height: 64, borderRadius: 16, backgroundColor: 'rgba(16, 185, 129, 0.12)', justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  cardTitle: { fontSize: 24, fontWeight: '800', color: COLORS.textMain, letterSpacing: -0.2, textAlign: 'center' },
  cardSubtitle: { fontSize: 13.5, lineHeight: 19, color: COLORS.textMuted, textAlign: 'center' },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(244, 63, 94, 0.08)', borderWidth: 1, borderColor: 'rgba(244, 63, 94, 0.25)', padding: 10, borderRadius: 10, marginBottom: 14 },
  errorText: { flex: 1, fontSize: 12.5, color: COLORS.accentRose, fontWeight: '600' },
  formGroup: { marginBottom: 16, gap: 7 },
  fieldLabel: { fontSize: 10.5, fontWeight: '800', color: COLORS.textMuted, letterSpacing: 0.7 },
  inputWrapper: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 11, paddingHorizontal: 13, height: 46, gap: 9 },
  inputFocus: { borderColor: COLORS.primary, backgroundColor: '#ffffff', boxShadow: '0 0 0 3px rgba(16,185,129,0.15)' },
  input: { flex: 1, fontSize: 14, color: COLORS.textMain, outlineStyle: 'none' },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.primary, height: 48, borderRadius: 11, marginTop: 8, boxShadow: '0 10px 22px rgba(16, 185, 129, 0.32)', elevation: 3 },
  submitBtnDisabled: { opacity: 0.7 },
  submitBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  secureRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 18 },
  secureText: { fontSize: 11, color: COLORS.textMuted },
  footer: { marginTop: 28, fontSize: 11, color: 'rgba(203,213,225,0.55)', textAlign: 'center' },
});
