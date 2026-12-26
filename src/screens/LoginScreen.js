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
  Image,
  Platform,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../constants/theme';
import { OneBssApi, setApiConfig } from '../services/oneBssApi';
import { GsrApi } from '../services/gsrApi';
import { saveCustomerSession } from '../services/customerApi';
import { toast } from '../components/toast/toast';
import ShapeGrid from '../components/login/ShapeGrid';
import { AttendanceCameraCapture } from '../components/attendance/AttendanceCameraModal';

// One login page for everybody: partners, staff and customers. The server says who it is (login.php);
// a customer gets the customer page (onCustomerLogin).
export const LoginScreen = ({ onLoginSuccess, onCustomerLogin = null }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [focus, setFocus] = useState('');

  // Staff Face Enrollment (first login) & Face Verification (subsequent logins)
  const [pendingStaffSession, setPendingStaffSession] = useState(null); // { userObj, empId, staffName, mode: 'enroll' | 'verify' }
  const [faceBusy, setFaceBusy] = useState(false);
  const [faceError, setFaceError] = useState('');
  const [enrollImages, setEnrollImages] = useState([]);
  const [verifyPreview, setVerifyPreview] = useState('');

  const passwordRef = useRef(null);

  const completeStaffLogin = (session) => {
    setApiConfig(undefined, session.userObj.token);
    toast.success(`Welcome back, ${session.staffName}!`);
    onLoginSuccess(session.userObj);
  };

  const handleEnrollAndLogin = async () => {
    if (!pendingStaffSession || !enrollImages.length) return;
    setFaceBusy(true);
    setFaceError('');
    const res = await GsrApi.registerFace(
      pendingStaffSession.empId,
      pendingStaffSession.staffName,
      enrollImages
    );
    setFaceBusy(false);
    if (!res.ok) {
      const msg = res?.data?.detail || res?.data?.message || 'Face enrollment failed. Please try clearer photos.';
      setFaceError(msg);
      toast.error(msg);
      return;
    }
    toast.success(`Face enrolled (${res.data?.registered_angles ?? enrollImages.length} angle(s))!`);
    completeStaffLogin(pendingStaffSession);
  };

  const handleVerifyCapture = async (dataUrl) => {
    if (!pendingStaffSession || !dataUrl) return;
    setVerifyPreview(dataUrl);
    setFaceBusy(true);
    setFaceError('');
    const res = await GsrApi.verifyFace(pendingStaffSession.empId, dataUrl);
    setFaceBusy(false);
    if (!res.ok && res.status !== 200) {
      const msg = res?.data?.detail || res?.data?.message || 'Face verification failed';
      setFaceError(msg);
      toast.error(msg);
      return;
    }
    if (res.data?.match) {
      toast.success(res.data.reason || 'Biometric Face Verified!');
      completeStaffLogin(pendingStaffSession);
    } else {
      const msg = res.data?.reason || 'Face did not match. Please try again.';
      setFaceError(msg);
      toast.warning(msg);
    }
  };

  const cancelFaceStep = () => {
    setPendingStaffSession(null);
    setFaceError('');
    setEnrollImages([]);
    setVerifyPreview('');
  };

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
      if (role === 'customer' && onCustomerLogin) {
        saveCustomerSession({ token, customer: data.customer });
        setPassword('');
        onCustomerLogin();
        return;
      }
      const partnerId = decoded?.partner_id || null;
      if (!['superadmin', 'admin', 'operator'].includes(role) || (role !== 'superadmin' && !partnerId)) {
        toast.error('Your account has no valid role assigned. Contact the administrator.');
        setErrorMsg('❌ Your account has no valid role assigned. Contact the administrator.');
        setLoading(false);
        return;
      }
      const partnerName = decoded?.partner_name || decoded?.username || u;
      // staff login (office_staff): works as its partner, limited by its role's permissions
      const staff = decoded?.staff_id && data.staff ? { ...data.staff, staff_id: decoded.staff_id } : null;

      const userObj = {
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
      };

      // Staff login: first time -> Face Enrollment; subsequent logins -> Face Verification
      if (staff) {
        const empId = u || `STAFF-${staff.staff_id}`;
        const stRes = await GsrApi.getFaceStatus(empId);
        if (stRes.ok) {
          setPendingStaffSession({
            userObj,
            empId,
            staffName: staff.staff_name || partnerName,
            mode: stRes.data?.registered ? 'verify' : 'enroll',
          });
          setFaceError('');
          setEnrollImages([]);
          setVerifyPreview('');
          setLoading(false);
          return;
        }
        toast.info('Face recognition server unreachable — signed in with password.');
      }

      setApiConfig(undefined, token);
      toast.success(`Welcome back, ${staff ? staff.staff_name : partnerName}!`);
      onLoginSuccess(userObj);
    } catch (e) {
      toast.error('Invalid username or password. Authentication failed.');
      setErrorMsg('❌ Invalid username or password. Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const faceStepCard = pendingStaffSession ? (
    <View style={[styles.loginCard, isMobile && styles.loginCardMobile]}>
      <View style={styles.cardHead}>
        <View style={styles.logoBadge}>
          <Feather name={pendingStaffSession.mode === 'enroll' ? 'user-plus' : 'camera'} size={28} color={COLORS.primary} />
        </View>
        <Text style={styles.cardTitle}>
          {pendingStaffSession.mode === 'enroll' ? 'First-Time Face Enrollment' : 'Face Verification'}
        </Text>
        <Text style={styles.cardSubtitle}>
          {pendingStaffSession.mode === 'enroll'
            ? `Hi ${pendingStaffSession.staffName} — capture 1 to 5 clear photos to enroll your face (${pendingStaffSession.empId}). Next time you will verify with your face.`
            : `Hi ${pendingStaffSession.staffName} — capture or upload your live photo to sign in (${pendingStaffSession.empId}).`}
        </Text>
      </View>

      {faceError ? (
        <View style={styles.errorBox}>
          <Feather name="alert-circle" size={14} color={COLORS.accentRose} />
          <Text style={styles.errorText}>{faceError}</Text>
        </View>
      ) : null}

      <AttendanceCameraCapture
        multiple={pendingStaffSession.mode === 'enroll'}
        maxCount={5}
        currentCount={enrollImages.length}
        busy={faceBusy}
        autoStart={true}
        onCapture={(payload) => {
          if (pendingStaffSession.mode === 'enroll') {
            setEnrollImages((prev) => [...prev, ...payload].slice(0, 5));
            setFaceError('');
          } else {
            handleVerifyCapture(payload);
          }
        }}
      />

      {pendingStaffSession.mode === 'enroll' ? (
        <View style={{ marginTop: 12, gap: 10 }}>
          {enrollImages.length > 0 ? (
            <View style={styles.thumbRow}>
              {enrollImages.map((u, idx) => (
                <View key={idx} style={styles.thumbWrap}>
                  <Image source={{ uri: u }} style={{ width: '100%', height: '100%' }} />
                  <TouchableOpacity
                    style={styles.thumbRemove}
                    onPress={() => setEnrollImages((p) => p.filter((_, i) => i !== idx))}
                    disabled={faceBusy}
                  >
                    <Feather name="x" size={11} color="#ffffff" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.submitBtn, (faceBusy || enrollImages.length === 0) && styles.submitBtnDisabled]}
            onPress={handleEnrollAndLogin}
            disabled={faceBusy || enrollImages.length === 0}
          >
            {faceBusy ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <>
                <Feather name="check-circle" size={16} color="#ffffff" />
                <Text style={styles.submitBtnText}>Enroll & Sign In ({enrollImages.length}/5)</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      ) : verifyPreview ? (
        <View style={styles.verifyRow}>
          <Image source={{ uri: verifyPreview }} style={styles.verifyThumb} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: COLORS.textMain }}>
              {faceBusy ? 'Verifying your face…' : 'Last captured photo'}
            </Text>
            {faceBusy ? <ActivityIndicator size="small" color={COLORS.primary} style={{ alignSelf: 'flex-start', marginTop: 6 }} /> : null}
          </View>
        </View>
      ) : null}

      <TouchableOpacity style={styles.backLoginBtn} onPress={cancelFaceStep} disabled={faceBusy}>
        <Feather name="arrow-left" size={14} color="#64748b" />
        <Text style={styles.backLoginText}>Back to Login</Text>
      </TouchableOpacity>
    </View>
  ) : null;

  const form = (
    <View style={[styles.loginCard, isMobile && styles.loginCardMobile]}>
      <View style={styles.cardHead}>
        <View style={styles.logoBadge}>
          <MaterialCommunityIcons name="shield-check" size={30} color={COLORS.primary} />
        </View>
        <Text style={styles.cardTitle}>OneBSS Platform</Text>
        <Text style={styles.cardSubtitle}>Sign in to your account</Text>
      </View>

      {errorMsg ? (
        <View style={styles.errorBox}>
          <Feather name="alert-circle" size={14} color={COLORS.accentRose} />
          <Text style={styles.errorText}>{errorMsg.replace(/^❌\s*/, '')}</Text>
        </View>
      ) : null}

      <View style={styles.formGroup}>
        <Text style={styles.fieldLabel}>USERNAME OR MOBILE NUMBER</Text>
        <View style={[styles.inputWrapper, focus === 'u' && styles.inputFocus]}>
          <Feather name="user" size={15} color={focus === 'u' ? COLORS.primary : COLORS.textDim} />
          <TextInput
            style={styles.input}
            value={username}
            onChangeText={setUsername}
            onFocus={() => setFocus('u')}
            onBlur={() => setFocus('')}
            placeholder="Enter username or mobile number"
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
          {pendingStaffSession ? faceStepCard : form}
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
  thumbRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumbWrap: { position: 'relative', width: 64, height: 64, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: '#cbd5e1' },
  thumbRemove: { position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(15,23,42,0.75)', alignItems: 'center', justifyContent: 'center' },
  verifyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
  verifyThumb: { width: 56, height: 56, borderRadius: 8, backgroundColor: '#e2e8f0' },
  backLoginBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14, paddingVertical: 8 },
  backLoginText: { fontSize: 12.5, fontWeight: '700', color: '#64748b' },
});
