import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
  ScrollView,
  Image,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../constants/theme';
import { OneBssApi, setApiConfig } from '../services/oneBssApi';
import { toast } from '../components/toast/toast';
import { DottedWavesBackground } from '../components/login/DottedWavesBackground';
import { BorderGlow } from '../components/login/BorderGlow';

export const LoginScreen = ({ onLoginSuccess }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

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

  return (
    <View style={styles.container}>
      <DottedWavesBackground
        colors={['#0f766e', '#38bdf8']}
        backgroundColor="#060b16"
        pattern="noise"
        spacing={20}
        size={4}
        jump={3}
        speed={0.25}
        frequency={0.08}
        turbulence={0.25}
        drift={0.06}
        direction={30}
        shrink={0.92}
      />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <BorderGlow
          backgroundColor="#0f172a"
          borderRadius={20}
          glowColor="160 84 60"
          glowRadius={40}
          glowIntensity={1.1}
          coneSpread={25}
          animated={true}
          colors={['#10b981', '#38bdf8', '#818cf8']}
          fillOpacity={0.45}
          style={{ width: '100%', maxWidth: 410 }}
          fallbackStyle={[styles.loginCardFallback, isMobile && styles.loginCardMobile]}
        >
          <View style={[styles.loginCardInner, isMobile && styles.loginCardMobile]}>
            {/* Brand Header */}
            <View style={styles.brandHeader}>
              <View style={styles.logoBadge}>
                <Image
                  source={require('../../assets/polfibernet-logo.png')}
                  style={styles.logoImage}
                  resizeMode="contain"
                />
              </View>
              <Text style={styles.brandTitle}>OneBSS Platform</Text>
              <Text style={styles.brandSubtitle}>Sign in to your telecom operations account</Text>
            </View>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Feather name="info" size={14} color={COLORS.accentRose} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* Username Field */}
            <View style={styles.formGroup}>
              <Text style={styles.fieldLabel}>USERNAME</Text>
              <View style={styles.inputWrapper}>
                <Feather name="user" size={15} color="#64748b" />
                <TextInput
                  style={styles.input}
                  value={username}
                  onChangeText={setUsername}
                  placeholder="Enter username"
                  placeholderTextColor="#64748b"
                  autoCapitalize="none"
                  autoComplete="username"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => passwordRef.current && passwordRef.current.focus()}
                />
              </View>
            </View>

            {/* Password Field */}
            <View style={styles.formGroup}>
              <Text style={styles.fieldLabel}>PASSWORD</Text>
              <View style={styles.inputWrapper}>
                <Feather name="lock" size={15} color="#64748b" />
                <TextInput
                  ref={passwordRef}
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  placeholder="Enter password"
                  placeholderTextColor="#64748b"
                  autoComplete="current-password"
                  returnKeyType="go"
                  onSubmitEditing={handleLogin}
                />
                <TouchableOpacity onPress={() => setShowPassword((prev) => !prev)}>
                  <Feather name={showPassword ? 'eye-off' : 'eye'} size={15} color="#64748b" />
                </TouchableOpacity>
              </View>
            </View>

            {/* Submit Button */}
            <TouchableOpacity
              style={[styles.submitBtn, loading && styles.submitBtnDisabled]}
              onPress={handleLogin}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <Feather name="log-in" size={16} color="#ffffff" />
                  <Text style={styles.submitBtnText}>Sign In</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </BorderGlow>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#060b16',
  },
  scrollView: {
    flex: 1,
    zIndex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  loginCardFallback: {
    width: '100%',
    maxWidth: 410,
    backgroundColor: '#0f172a',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
    elevation: 10,
  },
  loginCardInner: {
    width: '100%',
    padding: 28,
  },
  loginCardMobile: {
    padding: 20,
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoBadge: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
    boxShadow: '0 4px 14px rgba(0, 0, 0, 0.25)',
  },
  logoImage: {
    width: 210,
    height: 62,
  },
  brandTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#f8fafc',
    letterSpacing: 0.5,
  },
  brandSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 4,
    textAlign: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(244, 63, 94, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.35)',
    padding: 10,
    borderRadius: 8,
    marginBottom: 14,
  },
  errorText: {
    fontSize: 12,
    color: '#fda4af',
    fontWeight: '600',
  },
  formGroup: {
    marginBottom: 16,
    gap: 6,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#94a3b8',
    letterSpacing: 0.6,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 41, 59, 0.85)',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 13,
    color: '#f8fafc',
    outlineStyle: 'none',
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    height: 46,
    borderRadius: 10,
    marginTop: 6,
    boxShadow: '0 4px 16px rgba(16, 185, 129, 0.35)',
    elevation: 3,
  },
  submitBtnDisabled: {
    opacity: 0.7,
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 18,
  },
  footerNoteText: {
    fontSize: 11,
    color: '#94a3b8',
  },
});
