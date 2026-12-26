// must stay first: gives Android / iOS a stand-in window.location / history so web-only code can't crash
import './src/utils/browserPolyfill';
import React, { useState } from 'react';
import { StyleSheet, View, SafeAreaView, StatusBar, useWindowDimensions, Text, TouchableOpacity, Platform } from 'react-native';
import { COLORS } from './src/constants/theme';
import { setApiConfig, onUnauthorized, notifyUnauthorized, isJwtExpired, clearStoredSession, OneBssApi, startSessionKeeper } from './src/services/oneBssApi';
import { Sidebar } from './src/components/Sidebar';
import { Header } from './src/components/Header';
import { usePullToRefresh } from './src/components/PullToRefresh';
import { ProfileUpdatePrompt } from './src/components/partners/ProfileUpdatePrompt';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { PartnerScreen } from './src/screens/PartnerScreen';
import { CustomerScreen } from './src/screens/CustomerScreen';
import { OttSubscribersScreen } from './src/screens/OttSubscribersScreen';
import { ComboSubscribersScreen } from './src/screens/ComboSubscribersScreen';
import { InternetRenewalsScreen } from './src/screens/InternetRenewalsScreen';
import { OperatorUsageScreen } from './src/screens/OperatorUsageScreen';
import { InventoryScreen } from './src/screens/InventoryScreen';
import { DhcpDevicesScreen } from './src/screens/DhcpDevicesScreen';
import { IptvRenewalsScreen } from './src/screens/IptvRenewalsScreen';
import { PayuPaymentsScreen } from './src/screens/PayuPaymentsScreen';
import { WalletScreen } from './src/screens/WalletScreen';
import { CustomerWalletScreen, IptvGraceDaysCard } from './src/screens/CustomerWalletScreen';
import { NasScreen } from './src/screens/NasScreen';
import { NmsScreen } from './src/screens/NmsScreen';
import { IpPoolsScreen } from './src/screens/IpPoolsScreen';
import { AuthLogsScreen } from './src/screens/AuthLogsScreen';
import { ComplaintsScreen } from './src/screens/ComplaintsScreen';
import { LeadsScreen } from './src/screens/LeadsScreen';
import { BackupsScreen } from './src/screens/BackupsScreen';
import { UpdatesScreen } from './src/screens/UpdatesScreen';
import { LoginDomainsScreen } from './src/screens/LoginDomainsScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { CustomerPortalScreen } from './src/screens/CustomerPortalScreen';
import { getCustomerSession, onCustomerSessionChange } from './src/services/customerApi';
import { StaffScreen } from './src/screens/StaffScreen';
import { AttendanceScreen } from './src/screens/AttendanceScreen';
import { ActivityLogScreen } from './src/screens/ActivityLogScreen';
import { PaymentGatewaysScreen } from './src/screens/PaymentGatewaysScreen';
import { PlanMarginsScreen } from './src/screens/PlanMarginsScreen';
import { TransactionsScreen } from './src/screens/TransactionsScreen';
import { UnderReviewScreen } from './src/screens/UnderReviewScreen';
import { isStaffUser, tabAllowed, firstAllowedTab, inventoryHome, packagesHome } from './src/services/staffAccess';
import { toast } from './src/components/toast/toast';
import { ToastViewport } from './src/components/toast/ToastViewport';
import { ConfirmHost } from './src/components/confirm/confirmDialog';
import { createPortal } from 'react-dom';

// Web: text fields sit inside their own bordered boxes (search bars, forms), so the browser's
// focus outline drew a second, black border inside them. The box shows the focus instead.
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('onebss-input-focus')) {
  const css = document.createElement('style');
  css.id = 'onebss-input-focus';
  css.textContent = 'input:focus,textarea:focus,input:focus-visible,textarea:focus-visible{outline:none !important;box-shadow:none;}';
  document.head.appendChild(css);
}

// react-native-web renders <Modal> in a portal on <body> (z-index 9999), while every RN View
// is `position:relative; z-index:0` — a stacking context the toasts can't escape from inside
// the app tree. So toasts were drawn BEHIND open modals. Render the toast container in its
// own portal on <body>, above everything.
// OneBSS toasts (src/components/toast): top right, full width on phones, no duplicates.
const ToastHost = () => {
  if (Platform.OS !== 'web') return null;
  return (
    <>
      <ToastViewport />
      <ConfirmHost />
    </>
  );
};

// A crash in any screen shows a message with Retry instead of a blank page.
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('App ErrorBoundary caught an error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <SafeAreaView style={{ flex: 1, backgroundColor: '#0f172a', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: '#ffffff', marginBottom: 12 }}>OneBSS Platform</Text>
          <Text style={{ fontSize: 14, color: '#94a3b8', textAlign: 'center', marginBottom: 20 }}>
            {this.state.error?.message || 'An unexpected error occurred while starting the application.'}
          </Text>
          <TouchableOpacity
            onPress={() => this.setState({ hasError: false, error: null })}
            style={{ backgroundColor: '#0284c7', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 }}
          >
            <Text style={{ color: '#ffffff', fontWeight: '700' }}>Retry</Text>
          </TouchableOpacity>
        </SafeAreaView>
      );
    }
    return this.props.children;
  }
}

const VALID_TABS = [
  'dashboard', 'partners', 'customers', 'iptv_customers', 'ott_customers', 'combo_customers',
  'inventory', 'inventory_devices', 'inventory_inward',
  'inventory_catalog', 'dhcp_devices', 'iptv_renewals', 'internet_renewals', 'operator_usage', 'payu_payments',
  'pay_razorpay', 'pay_payu', 'pay_hdfc', 'pay_easebuzz', 'pay_sync',
  'wallet', 'nas', 'ip_pools', 'nms', 'auth_logs', 'complaints', 'leads',
  'backups', 'login_domains', 'staff', 'attendance', 'activity', 'plan_margins',
  'packages_internet', 'packages_iptv', 'packages_ott', 'packages_combo', 'payment_gateways',
  'transactions', 'txn_margins', 'txn_all', 'txn_statement', 'updates', 'customer_wallet', 'iptv_settings',
];

// The customer's side of the app, for a logged-in customer: #customer, #cpay=... (back from the payment
// page), or a browser no partner uses. Everybody logs in on the same page (LoginScreen).
const customerHash = () => {
  try { return /^#(customer(?=$|[?&/])|cpay=)/.test(String(window.location.hash || '')); } catch (e) { return false; }
};
const startsAsCustomer = () => {
  if (customerHash()) return !!getCustomerSession();
  try { return !localStorage.getItem('onebss_user') && !String(window.location.hash || '').replace(/^#/, '') && !!getCustomerSession(); } catch (e) { return false; }
};

export default function App() {
  const [customer, setCustomer] = useState(startsAsCustomer);
  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.addEventListener) return undefined;
    const onHash = () => { if (customerHash() && getCustomerSession()) setCustomer(true); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const openCustomer = (on) => {
    // (#cpay=... stays: the payment result is shown after logging in again)
    try { if (!/^#cpay=/.test(window.location.hash)) window.history.replaceState(null, '', on ? '#customer' : window.location.pathname + window.location.search); } catch (e) {}
    setCustomer(on);
  };
  return (
    <ErrorBoundary>
      {customer ? <CustomerApp onLeave={() => openCustomer(false)} /> : <MainApp onCustomerLogin={() => openCustomer(true)} />}
    </ErrorBoundary>
  );
}

function CustomerApp({ onLeave }) {
  const [session, setSession] = useState(getCustomerSession);
  React.useEffect(() => onCustomerSessionChange((s) => setSession(s)), []);
  React.useEffect(() => { if (!session) onLeave(); }, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0f172a" />
      {session ? <CustomerPortalScreen /> : null}
      <ToastHost />
    </SafeAreaView>
  );
}

function MainApp({ onCustomerLogin }) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  // Parse initial tab & filter from URL hash or localStorage on page reload
  const getInitialNavigationState = () => {
    try {
      if (typeof window !== 'undefined') {
        const hash = window.location.hash.replace(/^#/, '');
        if (hash) {
          const [routePart] = hash.split('&');
          const [rawTab, rawFilter] = routePart.split('?filter=');
          const tab = rawTab ? rawTab.split('?')[0] : '';
          if (VALID_TABS.includes(tab)) {
            const filter = rawFilter ? rawFilter.split('?')[0].split('&')[0] : 'all';
            const rangeMatch = hash.match(/[?&]range=([a-z0-9_]+)/);
            return { tab, filter, range: rangeMatch ? rangeMatch[1] : '' };
          }
        }
        const savedTab = localStorage.getItem('onebss_active_tab');
        const savedFilter = localStorage.getItem('onebss_filter');
        if (savedTab && VALID_TABS.includes(savedTab)) {
          return { tab: savedTab, filter: savedFilter || 'all', range: '' };
        }
      }
    } catch (e) {}
    return { tab: 'dashboard', filter: 'all', range: '' };
  };

  // Parse initial user role persona from localStorage on page reload
  const getInitialUserState = () => {
    try {
      if (typeof window !== 'undefined') {
        const savedUser = localStorage.getItem('onebss_user');
        const savedToken = localStorage.getItem('onebss_token');
        if (savedUser) {
          const parsed = JSON.parse(savedUser);
          if (parsed && (parsed.role || parsed.partner_id)) {
            const token = parsed.token || savedToken;
            if (token) {
              if (isJwtExpired(token)) {
                localStorage.removeItem('onebss_user');
                localStorage.removeItem('onebss_token');
                setApiConfig(undefined, '');
                return null;
              }
              parsed.token = token;
              setApiConfig(undefined, token);
            }
            return parsed;
          }
        }
      }
    } catch (e) {}
    return null;
  };

  const initialNav = getInitialNavigationState();
  const [activeTab, setActiveTabState] = useState(initialNav.tab);
  const [customerInitialFilter, setCustomerInitialFilter] = useState(initialNav.filter);
  const [customerInitialRange, setCustomerInitialRange] = useState(initialNav.range || ''); // expiry / registration range
  const [customerInitialSearch, setCustomerInitialSearch] = useState('');
  const [globalRefreshKey, setGlobalRefreshKey] = useState(0);
  // bumps after a change went through (recharge, edit, add, delete) or when the user comes back
  // to this tab: read-only screens (dashboard, transactions, OTT list) load again
  const [dataVersion, setDataVersion] = useState(0);
  usePullToRefresh(true); // phones: pull down at the top of a page to reload it
  const [user, setUserState] = useState(getInitialUserState());
  const [partnerCreateRole, setPartnerCreateRole] = useState(null);
  const [partnerInitialRole, setPartnerInitialRole] = useState('');

  // Back from HDFC, Razorpay or PayU checkout (sends the browser to #hdfc=<txnid>, #razorpay=<txnid> or #payu=<txnid>), or
  // the Wallet page reloaded right after leaving (browser Back): the Wallet page checks that
  // payment — success goes to the dashboard, anything else is shown on the Wallet page.
  const [onlineResume, setOnlineResume] = useState(() => {
    try {
      if (typeof window === 'undefined') return null;
      const mRzp = window.location.hash.match(/^#razorpay=([A-Za-z0-9_-]{6,50})/);
      if (mRzp) return { txnid: mRzp[1], gateway: 'razorpay' };
      const mPayu = window.location.hash.match(/^#payu=([A-Za-z0-9]{6,40})/);
      if (mPayu) return { txnid: mPayu[1], gateway: 'payu' };
      const mHdfc = window.location.hash.match(/^#hdfc=([A-Za-z0-9_-]{6,50})/);
      if (mHdfc) return { txnid: mHdfc[1], gateway: 'hdfc' };
      const mEb = window.location.hash.match(/^#easebuzz=([A-Za-z0-9_-]{6,50})/);
      if (mEb) return { txnid: mEb[1], gateway: 'easebuzz' };
      if (/^#wallet/.test(window.location.hash)) {
        // the most recent unfinished payment of the last 30 minutes, whichever gateway
        let best = null;
        [['razorpay', 'onebss_pending_razorpay_txn'], ['payu', 'onebss_pending_payu_txn'], ['hdfc', 'onebss_pending_hdfc_txn'], ['easebuzz', 'onebss_pending_easebuzz_txn']].forEach(([gateway, key]) => {
          try {
            const raw = localStorage.getItem(key);
            const p = raw ? JSON.parse(raw) : null;
            const at = Number(p?.at || 0);
            if (p?.txnid && Date.now() - at < 30 * 60 * 1000 && (!best || at > best.at)) best = { txnid: p.txnid, gateway, at };
          } catch (e) {}
        });
        if (best) return { txnid: best.txnid, gateway: best.gateway };
      }
    } catch (e) {}
    return null;
  });
  React.useEffect(() => {
    if (!onlineResume || typeof window === 'undefined') return;
    window.history.replaceState(null, '', '#wallet');
    setActiveTabState('wallet');
    try {
      localStorage.setItem('onebss_active_tab', 'wallet');
    } catch (e) {}
  }, [onlineResume]);

  const handleNavigateToPartners = (role = '') => {
    setPartnerInitialRole(role || '');
    setActiveTabState('partners');
    try {
      if (typeof window !== 'undefined') {
        window.location.hash = 'partners';
        localStorage.setItem('onebss_active_tab', 'partners');
      }
    } catch (e) {}
  };

  // Initialize base URL hash on first render if missing so browser back history doesn't land on a blank hash
  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const currentHash = window.location.hash.replace(/^#/, '');
      if (!currentHash) {
        window.history.replaceState(null, '', `#${initialNav.tab}`);
      }
    }
  }, []);

  const handleOpenCreateRole = (role) => {
    setPartnerCreateRole(role);
    setActiveTabState('partners');
    try {
      if (typeof window !== 'undefined') {
        window.location.hash = 'partners';
        localStorage.setItem('onebss_active_tab', 'partners');
      }
    } catch (e) {}
  };

  const handleSetUser = (userData) => {
    setUserState(userData);
    try {
      if (typeof window !== 'undefined') {
        if (userData) {
          localStorage.setItem('onebss_user', JSON.stringify(userData));
          if (userData.token) {
            localStorage.setItem('onebss_token', userData.token);
            setApiConfig(undefined, userData.token);
          }
        } else {
          localStorage.removeItem('onebss_user');
          localStorage.removeItem('onebss_token');
          setApiConfig(undefined, '');
        }
      }
    } catch (e) {}
  };

  const handleLogout = () => {
    // recorded in the Activity Log (sent with the current token before it is cleared; never waits)
    try { OneBssApi.logout().catch(() => {}); } catch (e) {}
    clearStoredSession();
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('onebss_active_tab');
        localStorage.removeItem('onebss_filter');
      }
    } catch (e) {}
    setUserState(null);
    setActiveTabState('login');
  };

  // Wrapper to update active tab and sync storage/hash
  const setActiveTab = (tab, filter = 'all', range = '', search = '') => {
    setActiveTabState(tab);
    setCustomerInitialFilter(filter);
    setCustomerInitialRange(range || '');
    setCustomerInitialSearch(search || '');
    setPartnerCreateRole(null);
    setPartnerInitialRole('');
    try {
      if (typeof window !== 'undefined') {
        const parts = [];
        if (filter && filter !== 'all') parts.push(`filter=${filter}`);
        if (range) parts.push(`range=${range}`);
        const hashVal = parts.length ? `${tab}?${parts.join('&')}` : tab;
        const currentHash = window.location.hash.replace(/^#/, '');
        if (currentHash !== hashVal) {
          window.location.hash = hashVal;
        }
        localStorage.setItem('onebss_active_tab', tab);
        if (filter && filter !== 'all') {
          localStorage.setItem('onebss_filter', filter);
        } else {
          localStorage.removeItem('onebss_filter');
        }
      }
    } catch (e) {}
  };

  // Staff login: refresh its permissions from the server (a role change applies without logging in again)
  const staffIdForRefresh = user && user.staff ? user.staff.staff_id : null;
  React.useEffect(() => {
    if (!staffIdForRefresh) return;
    let gone = false;
    OneBssApi.staffMe().then((res) => {
      if (gone || !res.ok || !res.data?.staff) return;
      setUserState((prev) => {
        if (!prev || !prev.staff) return prev;
        const next = { ...prev, staff: { ...prev.staff, ...res.data.staff } };
        try { localStorage.setItem('onebss_user', JSON.stringify(next)); } catch (e) {}
        return next;
      });
    });
    return () => { gone = true; };
  }, [staffIdForRefresh, globalRefreshKey]);

  // Super-admin-only pages (Auth Logs): anyone else opening the link lands on the dashboard
  React.useEffect(() => {
    if (!user || isStaffUser(user) || activeTab === 'login') return;
    if (!tabAllowed(user, activeTab)) setActiveTab('dashboard');
  }, [activeTab, user]);

  // Staff: a page its role doesn't allow (typed link, old saved tab) goes to the first allowed one
  React.useEffect(() => {
    if (!user || !isStaffUser(user) || activeTab === 'login') return;
    if (!tabAllowed(user, activeTab === 'networking' ? 'nas' : activeTab)) {
      const first = firstAllowedTab(user);
      if (first && first !== activeTab) setActiveTab(first);
    }
  }, [activeTab, user]);

  // Operators have no Partners page: a typed or old #partners link lands on the dashboard
  React.useEffect(() => {
    if (activeTab === 'partners' && user && String(user.role || '').toLowerCase() === 'operator') {
      setActiveTab('dashboard');
    }
  }, [activeTab, user]);

  // Sync hash changes if user hits browser back/forward (left arrow in web)
  React.useEffect(() => {
    const handleHashChange = () => {
      const nav = getInitialNavigationState();
      if (nav && nav.tab) {
        setActiveTabState(nav.tab);
        setCustomerInitialFilter(nav.filter);
        setCustomerInitialRange(nav.range || '');
        try {
          if (typeof window !== 'undefined') {
            localStorage.setItem('onebss_active_tab', nav.tab);
            if (nav.filter && nav.filter !== 'all') {
              localStorage.setItem('onebss_filter', nav.filter);
            } else {
              localStorage.removeItem('onebss_filter');
            }
          }
        } catch (e) {}
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', handleHashChange);
      return () => window.removeEventListener('hashchange', handleHashChange);
    }
  }, []);

  // Listen for API 401/403 or session expiration events to log out and show login screen
  React.useEffect(() => {
    const unsubscribe = onUnauthorized((reason) => {
      // one message only (oneBssApi reports the end of a login once)
      toast.add({ type: 'error', title: 'Session ended', description: reason || 'Please log in again.', session: true, timeout: 8000 });
      handleLogout();
    });
    return () => unsubscribe();
  }, []);

  // A change went through (oneBssApi 'onebss:data-changed'): wallet + read-only screens reload.
  // Back on this tab after 2+ minutes away: the same, and the customer screen re-reads too.
  React.useEffect(() => {
    let t = null;
    const onChanged = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        setDataVersion((v) => v + 1);
        try { window.dispatchEvent(new Event('onebss:wallet-changed')); } catch (e) {}
      }, 700);
    };
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt >= 2 * 60 * 1000) {
        try { window.dispatchEvent(new CustomEvent('onebss:data-changed', { detail: { reason: 'focus' } })); } catch (e) {}
      }
      hiddenAt = 0;
    };
    window.addEventListener('onebss:data-changed', onChanged);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(t);
      window.removeEventListener('onebss:data-changed', onChanged);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Sliding session: while the user is active the token is renewed (refresh_token.php), so the
  // login ends only after 6 hours without activity. A renewed token replaces the one in `user`.
  const loggedIn = !!user?.token;
  React.useEffect(() => {
    if (!loggedIn) return undefined;
    const stop = startSessionKeeper();
    const onToken = (e) => {
      const t = e?.detail?.token;
      if (t) setUserState((prev) => (prev && prev.token !== t ? { ...prev, token: t } : prev));
    };
    window.addEventListener('onebss:token', onToken);
    return () => {
      window.removeEventListener('onebss:token', onToken);
      stop();
    };
  }, [loggedIn]);

  // Periodically check if active user session token has expired (the newest token, renewed or not)
  React.useEffect(() => {
    if (!user?.token) return;

    const checkTokenExpiry = () => {
      let latest = user.token;
      try { latest = localStorage.getItem('onebss_token') || user.token; } catch (e) {}
      if (isJwtExpired(latest)) {
        notifyUnauthorized('Your session expired. Please log in again.');
      }
    };

    checkTokenExpiry();
    const interval = setInterval(checkTokenExpiry, 15000);
    return () => clearInterval(interval);
  }, [user]);

  // Global offline detector (spec item 22): banner + toast when the browser loses connectivity
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' && navigator.onLine === false
  );
  React.useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const goOffline = () => {
      setIsOffline(true);
      toast.warn('You are offline. Changes will not be saved until the connection is back.');
    };
    const goOnline = () => {
      setIsOffline(false);
      toast.success('Back online.');
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  // Sidebar Auto-Closing / Collapsible State (Defaults to collapsed, expands on hover)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [sidebarOpenMobile, setSidebarOpenMobile] = useState(false);

  const toggleSidebarCollapse = () => {
    if (isDesktop) {
      setSidebarCollapsed((prev) => !prev);
    } else {
      setSidebarOpenMobile((prev) => !prev);
    }
  };

  // range: optional expiry / registration range key (customers_by_date.php), search: optional search query
  const handleNavigateToCustomers = (filterKey = 'all', range = '', search = '') => {
    setCustomerInitialFilter(filterKey);
    setCustomerInitialRange(range);
    setCustomerInitialSearch(search || '');
    // pass the search term through — setActiveTab resets it otherwise (dashboard search + Enter)
    if (filterKey === 'ott' || filterKey.startsWith('ott_')) {
      setActiveTab('ott_customers', 'all', range);
      return;
    }
    if (filterKey.startsWith('iptv') || filterKey === 'iptv') {
      const cleanFilter = (filterKey === 'iptv' || filterKey === 'iptv_all') ? 'all' : filterKey.replace('iptv_', '');
      setActiveTab('iptv_customers', cleanFilter, range, search);
    } else {
      setActiveTab('customers', filterKey, range, search);
    }
  };

  // If user is not logged in, render full screen LoginScreen
  if (!user) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0f172a" />
        <LoginScreen
          onLoginSuccess={(userData) => {
            handleSetUser(userData);
            setActiveTab(firstAllowedTab(userData) || 'dashboard');
          }}
          onCustomerLogin={onCustomerLogin}
        />
        <ToastHost />
      </SafeAreaView>
    );
  }

  // a new operator waiting for review sees only the "Under review" page
  if (user.review === 'pending' && String(user.role || '').toLowerCase() === 'operator') {
    return (
      <SafeAreaView style={styles.container}>
        <UnderReviewScreen
          user={user}
          onApproved={() => handleSetUser({ ...user, review: undefined })}
          onLogout={handleLogout}
        />
        <ToastHost />
      </SafeAreaView>
    );
  }

  const renderActiveScreen = () => {
    if (isStaffUser(user) && !firstAllowedTab(user)) {
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }}>
          <Text style={{ fontSize: 16, fontWeight: '800', color: '#0f172a' }}>No pages in your role yet</Text>
          <Text style={{ fontSize: 13, color: '#64748b', marginTop: 6, textAlign: 'center' }}>Your role "{user.staff.role_name || '—'}" has no permissions. Ask your admin to tick what you need.</Text>
        </View>
      );
    }
    if (isStaffUser(user) && !tabAllowed(user, activeTab)) {
      return null; // redirected to the first allowed page (effect above)
    }
    switch (activeTab) {
      case 'dashboard':
        return (
          <DashboardScreen
            user={user}
            refreshSignal={globalRefreshKey}
            dataSignal={dataVersion}
            onNavigateToCustomers={handleNavigateToCustomers}
            onNavigateToPartners={handleNavigateToPartners}
          />
        );
      case 'partners':
        // operators have no partners below them (a typed #partners link goes to the dashboard)
        if (String(user?.role || '').toLowerCase() === 'operator') {
          return null;
        }
        return (
          <PartnerScreen
            refreshSignal={globalRefreshKey}
            initialCreateRole={partnerCreateRole}
            initialRoleFilter={partnerInitialRole}
            onOpenCreate={(r) => setPartnerCreateRole(r)}
            user={user}
          />
        );
      case 'customers':
        return <CustomerScreen key="customers" refreshSignal={globalRefreshKey} user={user} isIptvMode={false} initialFilter={customerInitialFilter} initialRange={customerInitialRange} initialSearch={customerInitialSearch} onSwitchMode={(mode) => setActiveTab(mode)} onAutoCloseSidebar={() => setSidebarCollapsed(true)} />;
      case 'iptv_customers':
        return <CustomerScreen key="iptv" refreshSignal={globalRefreshKey} user={user} isIptvMode={true} initialFilter={customerInitialFilter} initialRange={customerInitialRange} initialSearch={customerInitialSearch} onSwitchMode={(mode) => setActiveTab(mode)} onAutoCloseSidebar={() => setSidebarCollapsed(true)} />;
      case 'combo_customers':
        return <ComboSubscribersScreen user={user} refreshSignal={globalRefreshKey + dataVersion} />;
      case 'ott_customers':
        return <OttSubscribersScreen user={user} refreshSignal={globalRefreshKey + dataVersion} initialRange={customerInitialRange} />;
      case 'inventory':
      case 'inventory_inward':
      case 'inventory_devices':
      case 'inventory_catalog': {
        // master stock (Inward Stock, Vendors & Models) is the super admin's; admins and
        // operators only see their own devices. Staff get the first page their role allows.
        const isSuperInv = String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') === 'superadmin';
        const home = inventoryHome(user, isSuperInv).replace('inventory_', '');
        const subTabMap = {
          inventory: home,
          inventory_inward: 'inward',
          inventory_devices: 'devices',
          inventory_catalog: 'catalog',
        };
        let currentSubTab = subTabMap[activeTab] || home;
        if (!isSuperInv || !tabAllowed(user, `inventory_${currentSubTab}`)) currentSubTab = home;
        return (
          <InventoryScreen
            key={`inv_${currentSubTab}`}
            user={user}
            refreshSignal={globalRefreshKey}
            initialTab={currentSubTab}
            onTabChange={(newTab) => {
              setActiveTab(`inventory_${newTab}`);
            }}
          />
        );
      }
      case 'dhcp_devices':
        // super admin only
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') {
          return <DashboardScreen user={user} refreshSignal={globalRefreshKey} dataSignal={dataVersion} onNavigateToCustomers={handleNavigateToCustomers} onNavigateToPartners={handleNavigateToPartners} />;
        }
        return <DhcpDevicesScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'internet_renewals':
        return <InternetRenewalsScreen refreshSignal={globalRefreshKey} user={user} />;
      case 'operator_usage':
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') === 'operator') {
          return <DashboardScreen user={user} refreshSignal={globalRefreshKey} dataSignal={dataVersion} onNavigateToCustomers={handleNavigateToCustomers} onNavigateToPartners={handleNavigateToPartners} />;
        }
        return <OperatorUsageScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'iptv_renewals':
        // super admin only (the API answers 403 to everyone else)
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') {
          return <DashboardScreen user={user} refreshSignal={globalRefreshKey} dataSignal={dataVersion} onNavigateToCustomers={handleNavigateToCustomers} onNavigateToPartners={handleNavigateToPartners} />;
        }
        return <IptvRenewalsScreen refreshSignal={globalRefreshKey} />;
      case 'nms':
        // Networking › NMS — super admin (and its staff) only
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') {
          return <DashboardScreen user={user} refreshSignal={globalRefreshKey} dataSignal={dataVersion} onNavigateToCustomers={handleNavigateToCustomers} onNavigateToPartners={handleNavigateToPartners} />;
        }
        return <NmsScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'nas':
      case 'ip_pools':
        // Networking — super admin only (the API answers 403 to everyone else)
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') {
          return <DashboardScreen user={user} refreshSignal={globalRefreshKey} dataSignal={dataVersion} onNavigateToCustomers={handleNavigateToCustomers} onNavigateToPartners={handleNavigateToPartners} />;
        }
        return activeTab === 'nas'
          ? <NasScreen refreshSignal={globalRefreshKey} onOpenPools={() => setActiveTab('ip_pools')} />
          : <IpPoolsScreen refreshSignal={globalRefreshKey} />;
      case 'complaints':
        return <ComplaintsScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'leads':
        return <LeadsScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'backups':
        // super admin only (the API checks it too)
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') return null;
        return <BackupsScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'updates':
        // super admin only (the API checks it too)
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') return null;
        return <UpdatesScreen refreshSignal={globalRefreshKey} />;
      case 'login_domains':
        // super admin only (the API checks it too)
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') return null;
        return <LoginDomainsScreen key={`ld${globalRefreshKey}`} />;
      case 'auth_logs':
        // super admin (and its staff) only — the API enforces it too
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') return null;
        return <AuthLogsScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'customer_wallet':
        // super admin only (and its staff with customer_wallet.view)
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') {
          return <DashboardScreen user={user} refreshSignal={globalRefreshKey} dataSignal={dataVersion} onNavigateToCustomers={handleNavigateToCustomers} onNavigateToPartners={handleNavigateToPartners} />;
        }
        return <CustomerWalletScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'iptv_settings':
        return (
          <View style={{ padding: 24, maxWidth: 720 }}>
            <IptvGraceDaysCard />
          </View>
        );
      case 'payu_payments':
      case 'pay_razorpay':
      case 'pay_payu':
      case 'pay_hdfc':
      case 'pay_easebuzz':
      case 'pay_sync':
        // super admin only
        if (String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') !== 'superadmin') {
          return <DashboardScreen user={user} refreshSignal={globalRefreshKey} dataSignal={dataVersion} onNavigateToCustomers={handleNavigateToCustomers} onNavigateToPartners={handleNavigateToPartners} />;
        }
        // the sidebar's sub-pages open one gateway (Online Payments › Razorpay / PayU / HDFC / Easebuzz / Partner Wallet Sync)
        return <PayuPaymentsScreen refreshSignal={globalRefreshKey} user={user} view={activeTab.startsWith('pay_') ? activeTab.slice(4) : null} />;
      case 'wallet':
        // operator's own wallet: add money (PayU) + transactions
        if (String(user?.role || '').toLowerCase() !== 'operator') {
          return <DashboardScreen user={user} refreshSignal={globalRefreshKey} dataSignal={dataVersion} onNavigateToCustomers={handleNavigateToCustomers} onNavigateToPartners={handleNavigateToPartners} />;
        }
        return (
          <WalletScreen
            user={user}
            refreshSignal={globalRefreshKey}
            resumeTxnid={onlineResume?.txnid}
            resumeGateway={onlineResume?.gateway}
            onResumeHandled={() => setOnlineResume(null)}
            onPaid={() => setActiveTab('dashboard')}
          />
        );
      case 'plan_margins':
      case 'packages_internet':
      case 'packages_iptv':
      case 'packages_ott':
      case 'packages_combo':
        // operators too: their packages and what they pay (read-only)
        return (
          <PlanMarginsScreen
            user={user}
            refreshSignal={globalRefreshKey}
            service={(activeTab === 'plan_margins' ? packagesHome(user) : activeTab).replace('packages_', '')}
            onService={(svc) => setActiveTab(`packages_${svc}`)}
          />
        );
      case 'transactions':
      case 'txn_margins':
      case 'txn_all':
      case 'txn_statement':
        // Transactions group: Renewals / Margins / All transactions / Partner statements
        return <TransactionsScreen user={user} page={{ transactions: 'renewals', txn_margins: 'margins', txn_all: 'all', txn_statement: 'statement' }[activeTab]} refreshSignal={globalRefreshKey + dataVersion} />;
      case 'payment_gateways':
        // the super admin and the Super Distributors: their PayU / Razorpay / HDFC accounts, given to operators
        if (String(user?.role || '').toLowerCase() === 'operator') return null;
        return <PaymentGatewaysScreen key={`pg_${globalRefreshKey}`} user={user} />;
      case 'staff':
        return <StaffScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'attendance':
        return <AttendanceScreen user={user} refreshSignal={globalRefreshKey} />;
      case 'activity':
        return <ActivityLogScreen user={user} refreshSignal={globalRefreshKey} />;
      default:
        return <DashboardScreen user={user} refreshSignal={globalRefreshKey} dataSignal={dataVersion} onNavigateToCustomers={handleNavigateToCustomers} onNavigateToPartners={handleNavigateToPartners} />;
    }
  };

  const getPageMeta = () => {
    switch (activeTab) {
      case 'dashboard':
        return {
          title: 'Dashboard',
          subtitle: user.partner_id ? `${user.partner_name || 'Account'} (#${user.partner_id})` : (user.partner_name || 'Account'),
        };
      case 'partners':
        return { title: 'Partners' };
      case 'customers':
        return { title: 'Internet Subscribers'};
      case 'iptv_customers':
        return { title: 'IPTV Subscribers'};
      case 'ott_customers':
        return { title: 'OTT Subscribers' };
      case 'combo_customers':
        return { title: 'Combo Subscribers' };
      case 'inventory':
        return { title: 'Inventory', subtitle: 'ONU stock, vendors and models' };
      case 'dhcp_devices':
        return { title: 'DHCP Devices' };
      case 'internet_renewals':
        return { title: 'Internet Auto-Renewals', subtitle: 'Packages booked for the expiry — RADIUS renews them at that moment' };
      case 'operator_usage':
        return { title: 'Operator Usage', subtitle: 'Onboarded operators — logins, recharges and wallet' };
      case 'iptv_renewals':
        return { title: 'IPTV Auto-Renewals' };
      case 'payu_payments':
        return { title: 'Online Payments', subtitle: 'Operator wallet top-ups (Razorpay, PayU, HDFC, Easebuzz) and gateway settings' };
      case 'pay_razorpay':
      case 'pay_payu':
      case 'pay_hdfc':
      case 'pay_easebuzz':
        return { title: `Online Payments · ${{ pay_razorpay: 'Razorpay', pay_payu: 'PayU', pay_hdfc: 'HDFC', pay_easebuzz: 'Easebuzz' }[activeTab]}`, subtitle: 'Operator wallet top-ups' };
      case 'pay_sync':
        return { title: 'Online Payments · Partner Wallet Sync', subtitle: 'Money sent to the provider wallets (Internet / IPTV) after a top-up' };
      case 'nas':
        return { title: 'NAS' };
      case 'ip_pools':
        return { title: 'IP Pools' };
      case 'nms':
        return { title: 'NMS', subtitle: 'OLTs, switches, ONUs, alerts and monitors' };
      case 'complaints':
        return { title: 'Complaints', subtitle: 'Customer tickets — raise, assign, resolve and close' };
      case 'leads':
        return { title: 'Leads', subtitle: 'Prospective customers' };
      case 'backups':
        return { title: 'Backups', subtitle: 'KYC documents and database backups on Google Drive' };
      case 'updates':
        return { title: 'Updates', subtitle: 'Changes and fixes asked for - documents, status and dates' };
      case 'login_domains':
        return { title: 'Login Domains', subtitle: 'Who can log in on which website' };
      case 'auth_logs':
        return { title: 'Auth Logs', subtitle: 'RADIUS login attempts (accept / reject) through a NAS' };
      case 'wallet':
        return { title: 'Wallet', subtitle: 'Add money and see your transactions' };
      case 'customer_wallet':
        return { title: 'Customer Wallet', subtitle: 'Super admin only - recharge money after the margins, until it reaches the provider' };
      case 'iptv_settings':
        return { title: 'IPTV Grace Days', subtitle: 'For Refresh / Retrack of IPTV paid before the STB was added' };
      case 'transactions':
        return { title: 'Renewals', subtitle: 'Every recharge, as it was when it was paid' };
      case 'txn_margins':
        return { title: 'Distributor Shares', subtitle: 'What your wallet earned on the recharges below you' };
      case 'txn_all':
        return { title: 'All transactions', subtitle: '' };
      case 'txn_statement':
        return { title: user?.role === 'operator' ? 'Wallet statement' : 'Partner statements', subtitle: 'Like a bank statement - newest first' };
      case 'plan_margins':
      case 'packages_internet':
      case 'packages_iptv':
      case 'packages_ott':
      case 'packages_combo': {
        const svc = { packages_iptv: 'IPTV', packages_ott: 'OTT', packages_combo: 'Combo' }[activeTab] || 'Internet';
        return { title: `${svc} Packages`, subtitle: '' };
      }
      case 'payment_gateways':
        return { title: 'Payment Gateways', subtitle: 'Your gateway accounts and which operator uses which' };
      case 'staff':
        return { title: 'Staff & Roles', subtitle: 'Your office staff, their logins and what each role may do' };
      case 'attendance':
        return { title: 'Attendance', subtitle: 'Biometric face check-in, live logs, leaves, and office geofencing' };
      case 'activity':
        return { title: 'Activity Log', subtitle: 'Who did what, and when' };
      default:
        return { title: 'OneBSS Platform', subtitle: 'Management Portal' };
    }
  };

  const meta = getPageMeta();

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />

      {isOffline && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineBannerText}>No internet connection — showing the last loaded data. Actions will fail until you are back online.</Text>
        </View>
      )}

      <View style={styles.layout}>
        {/* Desktop Sidebar (Inline flex layout) */}
        {isDesktop && (
          <Sidebar
            activeTab={activeTab}
            onSelectTab={(tab) => setActiveTab(tab)}
            user={user}
            onLogout={handleLogout}
            isCollapsed={sidebarCollapsed}
            onToggleCollapse={toggleSidebarCollapse}
            onMouseEnter={() => setSidebarCollapsed(false)}
            onMouseLeave={() => setSidebarCollapsed(true)}
          />
        )}

        {/* Mobile Sidebar Drawer (Opens OVER the screen with backdrop overlay) */}
        {!isDesktop && sidebarOpenMobile && (
          <View style={styles.mobileDrawerOverlay}>
            <TouchableOpacity
              style={styles.mobileBackdrop}
              activeOpacity={1}
              onPress={() => setSidebarOpenMobile(false)}
            />
            <View style={styles.mobileDrawerContainer}>
              <Sidebar
                activeTab={activeTab}
                onSelectTab={(tab) => {
                  setActiveTab(tab);
                  setSidebarOpenMobile(false);
                }}
                user={user}
                onLogout={() => {
                  setSidebarOpenMobile(false);
                  handleLogout();
                }}
                isCollapsed={false}
                inDrawer
                onToggleCollapse={() => setSidebarOpenMobile(false)}
              />
            </View>
          </View>
        )}

        {/* Main Display Area */}
        <View style={styles.main}>
          <Header
            title={meta.title}
            subtitle={meta.subtitle}
            activeView={activeTab}
            onViewChange={setActiveTab}
            onRefresh={() => {
              setGlobalRefreshKey((k) => k + 1);
              try {
                window.dispatchEvent(new Event('onebss:wallet-changed'));
              } catch (e) {}
            }}
            onOpenCreate={() => handleOpenCreateRole('operator')}
            onToggleSidebar={toggleSidebarCollapse}
            onOpenWallet={() => setActiveTab('wallet')}
            onNavigateToCustomers={handleNavigateToCustomers}
            onNavigateToPartners={handleNavigateToPartners}
            user={user}
          />

          <ProfileUpdatePrompt key={`pp-${user?.partner_id || ''}-${user?.staff?.staff_id || ''}`} user={user} />
          <View style={styles.contentArea}>
            {renderActiveScreen()}
          </View>
        </View>
      </View>


      <ToastHost />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: COLORS.bgPrimary,
  },
  offlineBanner: {
    width: '100%',
    backgroundColor: '#b91c1c',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  offlineBannerText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  roleBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0f172a',
    paddingHorizontal: '3%',
    paddingVertical: 8,
    flexWrap: 'wrap',
    gap: 8,
  },
  roleBannerText: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  switchRoleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.4)',
  },
  switchRoleBtnText: {
    color: '#4ade80',
    fontSize: 11,
    fontWeight: '700',
  },
  layout: {
    flex: 1,
    width: '100%',
    flexDirection: 'row',
    position: 'relative',
  },
  mobileDrawerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    flexDirection: 'row',
  },
  mobileBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
  },
  mobileDrawerContainer: {
    position: 'relative',
    width: 270,
    height: '100%',
    zIndex: 10000,
    backgroundColor: COLORS.bgSecondary,
    boxShadow: '4px 0px 15px rgba(0, 0, 0, 0.3)',
    elevation: 10,
  },
  main: {
    flex: 1,
    width: '100%',
    minWidth: 0,
    backgroundColor: COLORS.bgPrimary,
  },
  contentArea: {
    flex: 1,
    width: '100%',
  },
});
