// OneBSS API client.
//
// Rules this file follows (do not add exceptions):
//   1. A failed request is NEVER turned into a success. Every function returns
//      { ok, status, duration, url, data } exactly as the server answered, and
//      `ok` is false whenever the HTTP status is not 2xx OR the body says
//      success === false. Screens must check `res.ok` and show `res.data.message`.
//   2. No hard-coded partner IDs, phone numbers or credentials. A missing
//      required argument returns a client-side error instead of falling back
//      to someone else's account.
//   3. Only the logged-in user's own token is ever sent. The original tokens kept
//      during impersonation are used ONLY to return to those accounts.

// const DEFAULT_BASE_URL = 'https://demo.onebss.in/b_bss'; // 'https://crm.polfibernet.in/api';
const getDefaultBaseUrl = () => {
  if (typeof window !== 'undefined' && window.location?.origin) {
    if (window.location.origin.includes('localhost') || window.location.origin.includes('127.0.0.1')) {
      return 'https://crm.polfibernet.in/api';
    }
    return `${window.location.origin}/api`;
  }

  return 'https://crm.polfibernet.in/api';
};

const DEFAULT_BASE_URL = getDefaultBaseUrl();

// Set EXPO_PUBLIC_API_BASE_URL at build time to point at another backend
// (Expo inlines process.env.EXPO_PUBLIC_* — keep this exact expression).
let BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || DEFAULT_BASE_URL;
let AUTH_TOKEN = '';

const TOKEN_KEY = 'onebss_token';
const USER_KEY = 'onebss_user';
// The accounts to switch back to after "Login as". Kept in localStorage next to the login it
// belongs to, so closing and reopening the tab keeps the way back; removed on logout / a new
// login. Never sent with API calls.
const ORIGINAL_SESSION_KEY = 'onebss_original_session';
// Keys used by older builds — removed on login/logout so stale copies don't linger.
const LEGACY_KEYS = ['onebss_impersonate_token', 'onebss_super_admin_session', 'onebss_verified_cust_ids'];

const safeStorage = (kind) => {
  try {
    if (typeof window !== 'undefined' && window[kind]) return window[kind];
  } catch (e) {}
  return null;
};

export const getApiConfig = () => ({ baseUrl: BASE_URL, authToken: AUTH_TOKEN });

let sessionEnded = false; // see notifyUnauthorized
export const setApiConfig = (url, token) => {
  if (url) BASE_URL = url;
  // never step back to an OLDER token of the same login (screens re-apply user.token; the
  // session keeper may already have renewed it)
  if (token && AUTH_TOKEN && token !== AUTH_TOKEN) {
    try {
      const a = decodeJwt(token);
      const b = decodeJwt(AUTH_TOKEN);
      const same = a && b && String(a.partner_id) === String(b.partner_id) && String(a.staff_id || '') === String(b.staff_id || '')
        && !!a.is_impersonation === !!b.is_impersonation;
      if (same && Number(a.iat || 0) < Number(b.iat || 0) && !isJwtExpired(AUTH_TOKEN)) return;
    } catch (e) {}
  }
  if (token && !isJwtExpired(token)) sessionEnded = false; // logged in (again)
  if (token !== undefined) {
    AUTH_TOKEN = token || '';
    const ls = safeStorage('localStorage');
    try {
      if (ls) {
        if (token) ls.setItem(TOKEN_KEY, token);
        else ls.removeItem(TOKEN_KEY);
      }
    } catch (e) {}
  }
};

// ---------------------------------------------------------------------------
// Sliding session: a login ends after 6 hours WITHOUT activity, never while it is being used.
// While the user clicks / types / scrolls, the token is swapped for a fresh one every 10 minutes
// (refresh_token.php). Background API calls do not count as activity. Other open tabs pick the
// new token up through localStorage.
// ---------------------------------------------------------------------------
const IDLE_LOGOUT_MS = 6 * 60 * 60 * 1000;
const REFRESH_EVERY_MS = 10 * 60 * 1000;
const LAST_ACTIVITY_KEY = 'onebss_last_activity';
let sessionKeeperStop = null;
let refreshingToken = false;

const markActivity = () => {
  try { localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now())); } catch (e) {}
};
const lastActivityAt = () => {
  try { return Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || 0; } catch (e) { return 0; }
};

/** Uses a renewed token everywhere: requests, saved login, and the app (event 'onebss:token'). */
export const adoptToken = (token) => {
  if (!token) return;
  setApiConfig(undefined, token);
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (raw) {
      const u = JSON.parse(raw);
      if (u && typeof u === 'object') localStorage.setItem(USER_KEY, JSON.stringify({ ...u, token }));
    }
  } catch (e) {}
  try { window.dispatchEvent(new CustomEvent('onebss:token', { detail: { token } })); } catch (e) {}
};

/** Swaps the current (still valid) token for a fresh one. */
export const refreshSessionToken = async () => {
  if (refreshingToken) return false;
  const cur = (() => { try { return AUTH_TOKEN || localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return AUTH_TOKEN; } })();
  if (!cur || isJwtExpired(cur)) return false;
  refreshingToken = true;
  try {
    const res = await request('/refresh_token.php', { method: 'GET' });
    if (res.ok && res.data?.token) {
      adoptToken(res.data.token);
      return true;
    }
    return false;
  } finally {
    refreshingToken = false;
  }
};

/** Starts watching activity (once). Returns a stop function. */
export const startSessionKeeper = () => {
  if (typeof window === 'undefined') return () => {};
  if (sessionKeeperStop) return sessionKeeperStop;
  markActivity();
  let lastMark = Date.now();
  const tokenInfo = () => decodeJwt((() => { try { return AUTH_TOKEN || localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return AUTH_TOKEN; } })());
  const onActivity = () => {
    const now = Date.now();
    if (now - lastMark < 30000) return; // at most every 30 s
    lastMark = now;
    markActivity();
    // back after a while (laptop woke up): renew at once if the token is close to its end
    const d = tokenInfo();
    if (d?.exp && d.exp * 1000 - now < 15 * 60 * 1000) refreshSessionToken();
  };
  const tick = () => {
    const d = tokenInfo();
    if (!d) return;
    const now = Date.now();
    const last = lastActivityAt() || now;
    if (now - last >= IDLE_LOGOUT_MS) {
      notifyUnauthorized('You were logged out after 6 hours without activity.');
      return;
    }
    // active since this token was made, and it is 10+ minutes old: swap it for a fresh one
    if (d.iat && last > d.iat * 1000 && now - d.iat * 1000 >= REFRESH_EVERY_MS) refreshSessionToken();
  };
  const onStorage = (e) => {
    // another tab renewed the token: use it here too
    if (e.key === TOKEN_KEY && e.newValue && e.newValue !== AUTH_TOKEN) {
      AUTH_TOKEN = e.newValue;
      try { window.dispatchEvent(new CustomEvent('onebss:token', { detail: { token: e.newValue } })); } catch (err) {}
    }
  };
  const evs = ['mousedown', 'keydown', 'touchstart', 'wheel', 'scroll', 'mousemove'];
  evs.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true, capture: true }));
  window.addEventListener('storage', onStorage);
  const iv = setInterval(tick, 60000);
  sessionKeeperStop = () => {
    evs.forEach((ev) => window.removeEventListener(ev, onActivity, { capture: true }));
    window.removeEventListener('storage', onStorage);
    clearInterval(iv);
    sessionKeeperStop = null;
  };
  return sessionKeeperStop;
};

export const clearStoredSession = () => {
  AUTH_TOKEN = '';
  const ls = safeStorage('localStorage');
  const ss = safeStorage('sessionStorage');
  try {
    if (ls) {
      ls.removeItem(TOKEN_KEY);
      ls.removeItem(USER_KEY);
      ls.removeItem(ORIGINAL_SESSION_KEY);
      ls.removeItem('onebss_last_activity');
      LEGACY_KEYS.forEach((k) => ls.removeItem(k));
    }
    if (ss) ss.removeItem(ORIGINAL_SESSION_KEY);
  } catch (e) {}
};

// ---- impersonation: a STACK of the accounts to return to, one level at a time ----
// Super admin -> admin -> operator keeps [super admin, admin]; "Return" pops one level
// (operator -> admin -> super admin), never skipping a level.
const readSessionStack = () => {
  const ls = safeStorage('localStorage');
  const ss = safeStorage('sessionStorage');
  try {
    let raw = ls && ls.getItem(ORIGINAL_SESSION_KEY);
    // older builds kept it in sessionStorage (lost when the tab closed): carry it over
    const old = ss && ss.getItem(ORIGINAL_SESSION_KEY);
    if (old) {
      if (!raw && ls) {
        ls.setItem(ORIGINAL_SESSION_KEY, old);
        raw = old;
      }
      ss.removeItem(ORIGINAL_SESSION_KEY);
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed && parsed.token ? [parsed] : []; // old single-object format
    return list.filter((s) => s && s.token);
  } catch (e) {
    return [];
  }
};
const writeSessionStack = (list) => {
  const ls = safeStorage('localStorage');
  try {
    if (!ls) return;
    if (list.length) ls.setItem(ORIGINAL_SESSION_KEY, JSON.stringify(list));
    else ls.removeItem(ORIGINAL_SESSION_KEY);
  } catch (e) {}
};

/** Push the account we are leaving (call right before switching into another partner). */
export const saveOriginalSession = (token, user) => {
  if (!token) return;
  writeSessionStack([...readSessionStack(), { token, user }]);
};

/** Every saved level, oldest (super admin) first. */
export const getSessionStack = () => readSessionStack();

/** The account one level up (the one "Return" goes back to), or null. */
export const getOriginalSession = () => {
  const list = readSessionStack();
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (!isJwtExpired(list[i].token)) return list[i];
  }
  return null;
};

/** Remove and return the level we go back to (expired levels in between are skipped). */
export const popOriginalSession = () => {
  const list = readSessionStack();
  while (list.length) {
    const top = list.pop();
    if (top && top.token && !isJwtExpired(top.token)) {
      writeSessionStack(list);
      return top;
    }
  }
  writeSessionStack([]);
  return null;
};

export const clearOriginalSession = () => writeSessionStack([]);

/**
 * The accounts "Switch To" offers, nearest first: [{ level, user }] (level = index in the
 * stack). Expired ones are left out.
 */
export const getSwitchBackTargets = () => readSessionStack()
  .map((s, level) => ({ level, user: s.user || {}, token: s.token }))
  .filter((t) => !isJwtExpired(t.token))
  .reverse()
  .map(({ level, user }) => ({ level, user }));

/**
 * Switch straight back to one saved level (e.g. operator -> super admin in one click). The
 * levels above it are dropped. Returns false when that login has expired.
 */
export const switchBackToLevel = (level, hash = 'partners') => {
  const list = readSessionStack();
  const target = list[level];
  if (!target || !target.token || isJwtExpired(target.token)) return false;
  writeSessionStack(list.slice(0, level));
  switchSession(target.token, target.user || {}, hash, (target.user && target.user.partner_name) || '');
  return true;
};

/**
 * Switch the whole app to another account in one step (impersonate, or return one level).
 * The new session is written first and the page reloads straight into it, so the current
 * account's dashboard is never shown in between. `hash` = where to land (e.g. 'dashboard').
 */
export const switchSession = (token, user, hash = 'dashboard', label = '') => {
  if (typeof window === 'undefined') return;
  try {
    // cover the screen at once so nothing of the old account flashes while reloading
    if (typeof document !== 'undefined' && document.body && !document.getElementById('onebss-switching')) {
      const el = document.createElement('div');
      el.id = 'onebss-switching';
      el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;font:600 15px system-ui,sans-serif';
      el.textContent = label ? `Switching to ${label}…` : 'Switching account…';
      document.body.appendChild(el);
    }
  } catch (e) {}
  if (token) {
    setApiConfig(undefined, token);
    try {
      localStorage.setItem('onebss_user', JSON.stringify({ ...user, token }));
    } catch (e) {}
  } else {
    setApiConfig(undefined, '');
    try {
      localStorage.removeItem('onebss_user');
    } catch (e) {}
  }
  try {
    const tab = String(hash || 'dashboard').split('?')[0];
    localStorage.setItem('onebss_active_tab', tab);
    localStorage.removeItem('onebss_filter');
    // replaceState does NOT fire 'hashchange', so the app doesn't re-render the old account
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${hash}`);
  } catch (e) {}
  window.location.reload();
};

let unauthorizedListeners = [];

export const onUnauthorized = (callback) => {
  unauthorizedListeners.push(callback);
  return () => {
    unauthorizedListeners = unauthorizedListeners.filter((cb) => cb !== callback);
  };
};

// A login ends ONCE: the first expired / refused request reports it, the requests still in flight
// after that stay quiet (no pile of "Session expired" toasts). A new login resets it.
export const notifyUnauthorized = (reason = 'Session expired. Please log in again.') => {
  if (sessionEnded) return;
  sessionEnded = true;
  try { window.dispatchEvent(new Event('onebss:session-ended')); } catch (e) {}
  clearStoredSession();
  unauthorizedListeners.forEach((cb) => {
    try {
      cb(reason);
    } catch (e) {}
  });
};

// NOTE: decoding only reads the claims for display. It does NOT verify the
// signature — the server is the only authority on who the user is.
export const decodeJwt = (token) => {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    return null;
  }
};

export const isJwtExpired = (token) => {
  const decoded = decodeJwt(token);
  if (!decoded) return true; // not a JWT -> treat as invalid
  if (!decoded.exp) return false;
  return Math.floor(Date.now() / 1000) >= decoded.exp;
};

const getActiveToken = () => {
  if (AUTH_TOKEN) return AUTH_TOKEN.trim();
  const ls = safeStorage('localStorage');
  try {
    const saved = ls && ls.getItem(TOKEN_KEY);
    if (saved) return saved.trim();
  } catch (e) {}
  return '';
};

/** A client-side failure in the same shape as a server response. */
const clientError = (message, status = 400) => ({
  ok: false,
  status,
  duration: 0,
  url: '',
  data: { success: false, message },
});

const requireArg = (value, name) => (value === undefined || value === null || value === '' ? `${name} is required` : null);

const toNum = (v) => (v !== '' && v !== null && v !== undefined && !Number.isNaN(Number(v)) ? Number(v) : v);

// POSTs that only read, check or sync - they don't change what the screens show
const DATA_EVENT_SKIP = /(login|logout|refresh_token|_sync|sync_|check|lookup|status\.php|quote|preview|options|notifications|activity|search|verify|otp|digilocker|scoreme|quickekyc|kyc_provider|combo_signup|online_session|read_live|ping)/i;

const request = async (endpoint, options = {}) => {
  const url = `${BASE_URL.replace(/\/$/, '')}/${endpoint.replace(/^\//, '')}`;
  const isLoginEndpoint = /(^|\/)login\.php/.test(endpoint);
  const activeToken = isLoginEndpoint ? '' : getActiveToken();

  if (!isLoginEndpoint) {
    if (!activeToken || isJwtExpired(activeToken)) {
      notifyUnauthorized('Session expired. Please log in again.');
      return { ok: false, status: 401, duration: 0, url, data: { success: false, message: 'Session expired. Please log in again.' } };
    }
  }

  // FormData uploads: let the browser set multipart/form-data with its boundary.
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
  };

  const startTime = Date.now();
  try {
    // never served from a browser / proxy cache: always the server's current data
    const res = await fetch(url, { ...options, headers, cache: 'no-store' });
    const duration = Date.now() - startTime;
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      data = {
        success: false,
        server_error: res.status >= 500,
        message: res.status >= 500
          ? `The OneBSS server had an error (HTTP ${res.status}). Please try again; if it keeps happening, contact support.`
          : `Unexpected response from server (HTTP ${res.status}).`,
        raw: text,
      };
    }
    if (data === null || typeof data !== 'object') {
      data = { success: false, message: 'Empty response from server.' };
    }

    // Log out only when OneBSS itself says the login is no longer valid. A 401 passed on from
    // another system (NMS, RADIUS, IPTV…) means that system refused OneBSS's key, not the user.
    const ownSessionError = data.session_expired === true || data.staff_disabled === true
      || /^(Missing Authorization|Invalid or expired token)/i.test(String(data.message || ''));
    if (res.status === 401 && !isLoginEndpoint) {
      if (ownSessionError) {
        notifyUnauthorized(data.message || 'Session expired. Please log in again.');
      } else {
        data.message = `Server error: ${data.message || 'an external service refused the request'}`;
      }
    }

    const ok = res.ok && data.success !== false && data.status !== 'error';
    // a change went through (recharge, edit, add, delete): screens showing that data reload
    const method = String(options.method || 'GET').toUpperCase();
    if (ok && method !== 'GET' && !DATA_EVENT_SKIP.test(endpoint)) {
      try { window.dispatchEvent(new CustomEvent('onebss:data-changed', { detail: { endpoint, method } })); } catch (e) {}
    }
    if (!ok) {
      // make `data.success !== false` checks in screens reliable too
      data.success = false;
      if (!data.message) data.message = `Request failed (HTTP ${res.status}).`;
    }
    return { ok, status: res.status, duration, url, data };
  } catch (err) {
    // fetch() failing doesn't always mean "no internet": a server crash / gateway error without
    // CORS headers looks the same to the browser. Tell them apart before blaming the connection.
    const message = await networkFailureText(url);
    return {
      ok: false,
      status: 0,
      duration: Date.now() - startTime,
      url,
      data: { success: false, network_error: true, message },
    };
  }
};

/** Why a request got no readable answer: offline, server not reachable, or a server error. */
const networkFailureText = async (url) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You are offline. Check your internet connection and try again.';
  }
  try {
    // an opaque (no-cors) request still succeeds when the server answers at all
    await fetch(url, { method: 'GET', mode: 'no-cors', cache: 'no-store' });
    return 'The OneBSS server had an error and did not send a proper answer. Please try again in a minute; if it keeps happening, contact support.';
  } catch (e) {
    return 'Could not reach the OneBSS server. It may be down, or check your internet connection.';
  }
};

const get = (endpoint) => request(endpoint, { method: 'GET' });
const post = (endpoint, body) =>
  request(endpoint, { method: 'POST', body: body === undefined ? '' : JSON.stringify(body) });
const put = (endpoint, body) => request(endpoint, { method: 'PUT', body: JSON.stringify(body || {}) });
const del = (endpoint, body) =>
  request(endpoint, { method: 'DELETE', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
const q = encodeURIComponent;

/** A fresh id for one recharge attempt. */
export const newClientRef = () =>
  `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const tenDigits = (m) => String(m || '').replace(/\D/g, '').slice(-10);

// The server answers a "start" first and keeps working after the reply. When that early reply
// arrives unreadable (HTTP 200 but not JSON: a proxy compressed / cut it), the job was still
// started: report it as started, and the caller reads the real state from the status call.
const startedIfGarbled = (res, message = 'Started — it runs on the server.') => (
  res && res.status === 200 && res.data && res.data.raw !== undefined
    ? { ...res, ok: true, data: { success: true, started: true, garbled: true, message } }
    : res
);

export const OneBssApi = {
  // ---- Networking › NMS (olt/nms_module.php, super admin) ----
  nmsGet: async (op, params = {}) => {
    const qs = Object.entries({ op, ...params }).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
    return get(`/olt/nms_module.php?${qs}`);
  },
  nmsPost: async (op, body = {}) => post('/olt/nms_module.php', { op, ...body }),

  // ------------------------------------------------------------------
  // Authentication
  // ------------------------------------------------------------------
  login: async (username, password) => {
    if (!username || !password) return clientError('Username and password are required.');
    const res = await post('/login.php', { username, password });
    if (res.ok && !res.data?.token) {
      return { ...res, ok: false, data: { success: false, message: 'Login response did not include a token.' } };
    }
    if (res.ok) writeSessionStack([]); // a fresh login never offers someone else's way back
    return res;
  },

  // ------------------------------------------------------------------
  // Staff & roles (office_staff + staff_roles; any partner level manages its own)
  // ------------------------------------------------------------------
  // Activity Log of the logged-in account (activity_log.php): filters { page, limit, from, to, status,
  // q, user ('username' | 'staff:<id>'), account (partner_id), kind ('logins') }
  getActivityLog: async (f = {}) => {
    const params = Object.entries(f).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => `${k}=${q(v)}`);
    return get(`/activity_log.php${params.length ? `?${params.join('&')}` : ''}`);
  },
  // tells the server the user logged out (for the Activity Log); never blocks the logout
  logout: async () => post('/logout.php', {}),

  // the logged-in staff member's current permissions ({ staff: null } for a partner login)
  staffMe: async () => get('/staff_me.php'),

  // ------------------------------------------------------------------
  // Hierarchy onboarding: create operators (RADIUS partner + branch), review, level margins,
  // notifications, own password
  // ------------------------------------------------------------------
  operatorCreateContext: async () => get('/operator_create.php?op=context'),
  operatorRadiusRoles: async (parentId) => get(`/operator_create.php?op=roles&parent_id=${q(parentId)}`),
  createOperator: async (body) => post('/operator_create.php', body),
  myReviewStatus: async () => get('/partner_review.php?op=me'),
  pendingReviews: async () => get('/partner_review.php'),
  approvePartner: async (partnerId, internetToken) => post('/partner_review.php', { partner_id: partnerId, internet_token: internetToken }),
  // the channels of one IPTV pack (iptv_plan_channels.php)
  getIptvChannels: async (subPlanId) => get(`/iptv_plan_channels.php?sub_plan_id=${q(subPlanId)}`),
  // Transactions page: view = all | wallet | recharge (transactions.php)
  getTransactions: async (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined) qs.set(k, String(v)); });
    return get(`/transactions.php?${qs.toString()}`);
  },
  // finance reports (reports.php): type = wallet | renewals | margins | partners
  getReport: async (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined) qs.set(k, String(v)); });
    return get(`/reports.php?${qs.toString()}`);
  },
  getCustomerTransactions: async (internetId, page = 1, limit = 25) => get(`/customer_transactions.php?internet_id=${q(internetId)}&page=${q(page)}&limit=${q(limit)}`),
  getLevelMargins: async (service, topId, adminId) => get(`/plan_level_margins.php?service=${q(service)}${topId ? `&top_id=${q(topId)}` : ''}${adminId ? `&admin_id=${q(adminId)}` : ''}`),
  saveLevelMargins: async (body) => post('/plan_level_margins.php', body),
  // Bulk assign (one plan, many partners): plans; with a plan, its partner tree and prices
  getBulkPackages: async (service, topId, group) => get(`/plan_level_margins.php?bulk=1&service=${q(service)}${topId ? `&top_id=${q(topId)}` : ''}${group ? `&group=${q(group)}` : ''}`),
  getNotifications: async () => get('/notifications.php'),
  markNotificationRead: async (id) => post('/notifications.php', id ? { action: 'read', id } : { action: 'read_all' }),
  changeMyPassword: async (current, next) => post('/change_password.php', { current_password: current, new_password: next }),
  // { catalog: [modules], roles: [...], partner_role, my_permissions }
  getStaffRoles: async () => get('/staff_roles.php'),
  // role = { role_id?, role_name, description, permissions }
  saveStaffRole: async (role) => (role.role_id ? put('/staff_roles.php', role) : post('/staff_roles.php', role)),
  deleteStaffRole: async (roleId) => del(`/staff_roles.php?role_id=${q(roleId)}`),
  // { staff: [...], roles: [{ role_id, role_name }] }
  getStaff: async () => get('/staff.php'),
  // staff = { id?, staff_name, staff_phno, role_id, username, password?, status, scope_mode: 'all'|'custom', scope_partners: [ids] }
  saveStaff: async (staff) => (staff.id ? put('/staff.php', staff) : post('/staff.php', staff)),
  deleteStaff: async (id) => del(`/staff.php?id=${q(id)}`),
  // partners below the logged-in partner, for the staff data-scope picker: { partners: [{ partner_id, parent_id, name, company, username, role }] }
  getStaffScopeTree: async () => get('/staff.php?scope_tree=1'),
  // operator setting "Mobile number change" (super admin / Super Distributor)
  getMobileChangeSetting: async (partnerId) => get(`/mobile_change_settings.php?partner_id=${q(partnerId)}`),
  setMobileChangeSetting: async (partnerIds, allowed) => post('/mobile_change_settings.php', { partner_ids: partnerIds, allowed: allowed ? 1 : 0 }),
  // change an internet account's mobile (RADIUS + OneBSS): check first, then change
  // params { cust_id?, internet_id?, iptv_id? } -> the customer's internet / IPTV / OTT accounts and rules
  checkMobileChange: async (params = {}) => get(`/customer_mobile_change.php?${Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k}=${q(v)}`).join('&')}`),
  // body { cust_id, internet_ids: [], iptv_keys: [], mobile }
  changeCustomerMobile: async (body) => post('/customer_mobile_change.php', body),
  // IPTV branch of a Pioneer customer (operators with 2+ IPTV branches)
  getIptvBranchChange: async (iptvId) => get(`/iptv_branch_change.php?iptv_id=${q(iptvId)}`),
  changeIptvBranch: async (iptvId, branchCode) => post('/iptv_branch_change.php', { iptv_id: iptvId, branch_code: branchCode }),
  // a removed STB's paid months -> the customer's new STB
  // Replace STB (running) / Remove STB (expired) - iptv_stb_change.php
  checkIptvStbChange: async (iptvId, stb) => get(`/iptv_stb_change.php?iptv_id=${q(iptvId)}&check_stb=${q(stb)}`),
  changeIptvStb: async (body) => post('/iptv_stb_change.php', body),
  getIptvStbOptions: async (iptvId) => get(`/iptv_stb_change.php?iptv_id=${q(iptvId)}&options=1`),
  getIptvReplaceStb: async (iptvId) => get(`/iptv_replace_stb.php?iptv_id=${q(iptvId)}`),
  moveIptvToStb: async (iptvId, toIptvId) => post('/iptv_replace_stb.php', { iptv_id: iptvId, to_iptv_id: toIptvId }),
  checkStaffUsername: async (username, exceptId) =>
    get(`/staff.php?check_username=${q(username)}${exceptId ? `&except_id=${q(exceptId)}` : ''}`),

  // ------------------------------------------------------------------
  // Partners
  // ------------------------------------------------------------------
  // GET /partner.php?role=&status= — server scopes the list to what the caller may see.
  // scope 'direct' = only the caller's own level-1 partners (the main Partners table);
  // default = everyone the caller may see (super admin: all; admin: everyone below it).
  // opts: { level: 1|2|3 (Super Distributor / Distributor / Sub Distributor), createdBy: parent id }
  getPartners: async (role = '', status = '', scope = '', opts = {}) => {
    let query = '';
    const params = [];
    if (role) params.push(`role=${q(role)}`);
    if (status) params.push(`status=${q(status)}`);
    if (scope) params.push(`scope=${q(scope)}`);
    if (opts.level) params.push(`level=${q(opts.level)}`);
    if (opts.createdBy) params.push(`created_by=${q(opts.createdBy)}`);
    if (params.length) query = `?${params.join('&')}`;
    const res = await get(`/partner.php${query}`);
    if (res.ok) {
      const d = res.data?.data;
      return { ...res, data: Array.isArray(d) ? d : d && typeof d === 'object' ? [d] : [] };
    }
    return res;
  },

  // The partners one admin created (its operators and sub-admins) — super admin's admin page.
  getPartnersCreatedBy: async (adminId) => {
    const err = requireArg(adminId, 'admin_id');
    if (err) return clientError(err);
    const res = await get(`/partner.php?created_by=${q(adminId)}`);
    if (res.ok) {
      const d = res.data?.data;
      return { ...res, data: Array.isArray(d) ? d : [] };
    }
    return res;
  },

  getPartnerById: async (partnerId) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return get(`/partner.php?id=${q(partnerId)}`);
  },

  createPartner: async (partnerPayload) => post('/partner.php', partnerPayload),

  // updatePartner(id, payload) or updatePartner({ partner_id, ...payload })
  updatePartner: async (partnerIdOrPayload, partnerPayload = null) => {
    let id;
    let payload;
    if (typeof partnerIdOrPayload === 'object' && partnerIdOrPayload !== null) {
      id = partnerIdOrPayload.partner_id || partnerIdOrPayload.id;
      payload = partnerIdOrPayload;
    } else {
      id = partnerIdOrPayload;
      payload = partnerPayload || {};
    }
    const err = requireArg(id, 'partner_id');
    if (err) return clientError(err);
    return put(`/partner.php?id=${q(id)}`, payload);
  },

  // One-time edit of the partner's own details (partner_profile.php)
  getMyProfile: async () => get('/partner_profile.php'),
  saveMyProfile: async (payload) => post('/partner_profile.php', payload || {}),
  // super admin: open / close the one-time edit for a partner
  setProfileEditAccess: async (partnerId, allow) => post('/partner_profile.php', { action: 'grant', partner_id: toNum(partnerId), allow: !!allow }),

  // POST /reset_password.php { partner_id, new_password? } -> { new_password, auto_generated }
  // Leave newPassword empty to let the server generate one.
  resetPartnerPassword: async (partnerId, newPassword = '') => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return post('/reset_password.php', { partner_id: toNum(partnerId), new_password: newPassword || '' });
  },

  impersonatePartner: async (partnerId) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return post('/impersonate.php', { partner_id: toNum(partnerId) });
  },

  deletePartner: async (partnerId) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return del(`/partner.php?id=${q(partnerId)}`);
  },

  // ------------------------------------------------------------------
  // Internet gateway setup
  // ------------------------------------------------------------------
  fetchInternetPartners: async (internetToken, internetBaseUrl) =>
    post('/internet_partners_fetch.php', { internet_token: internetToken, internet_base_url: internetBaseUrl }),

  // IPTV (Pioneer) company + its operators for an IPTV key — fills the Add Operator form's IPTV OPERATOR ID list
  getIptvCompanyInfo: async (iptvBaseUrl, iptvKey) =>
    post('/iptv_company_info.php', { iptv_base_url: iptvBaseUrl || '', iptv_key: iptvKey }),

  fetchInternetBranches: async (internetToken, internetBaseUrl, partnerId) =>
    post('/internet_branches_fetch.php', {
      internet_token: internetToken,
      internet_base_url: internetBaseUrl,
      partner_id: toNum(partnerId),
    }),

  // ------------------------------------------------------------------
  // Internet plan catalog
  // ------------------------------------------------------------------
  syncInternetPlans: async (partnerId) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return post(`/internet_plan_sync.php?partner_id=${q(partnerId)}`);
  },

  getInternetPlans: async (partnerId) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return get(`/internet_plan_mapping.php?partner_id=${q(partnerId)}`);
  },

  mapInternetPlansToOperator: async (partnerId, plans = []) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return post('/internet_plan_mapping.php', { partner_id: toNum(partnerId), plans });
  },

  // ------------------------------------------------------------------
  // IPTV plan catalog
  // ------------------------------------------------------------------
  syncIptvPlans: async (partnerId) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return post(`/iptv_plan_sync.php?partner_id=${q(partnerId)}`);
  },

  getIptvPlans: async (partnerId, type = '') => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return get(`/iptv_plan_mapping.php?partner_id=${q(partnerId)}${type ? `&type=${q(type)}` : ''}`);
  },

  mapIptvPlansToOperator: async (partnerId, plans = []) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return post('/iptv_plan_mapping.php', { partner_id: toNum(partnerId), plans });
  },

  // ------------------------------------------------------------------
  // Combo plans
  // ------------------------------------------------------------------
  getComboPlanOptions: async (partnerId, validity = '') =>
    get(`/combo_plan_options.php?partner_id=${q(partnerId)}${validity ? `&validity=${q(validity)}` : ''}`),

  getComboPlans: async (partnerId, activeOnly = false) =>
    get(`/combo_plans.php?partner_id=${q(partnerId)}${activeOnly ? '&active_only=1' : ''}`),

  getComboPlanDetail: async (comboId) => get(`/combo_plans.php?combo_id=${q(comboId)}`),
  createComboPlan: async (payload) => post('/combo_plans.php', payload),
  updateComboPlan: async (payload) => put('/combo_plans.php', payload),
  deleteComboPlan: async (comboId) => del(`/combo_plans.php?combo_id=${q(comboId)}`),
  // a combo Plan (combo_plan_groups): rename / switch all its Sub plans on-off; delete when empty
  updateComboPlanGroup: async (payload) => put('/combo_plans.php', payload),
  // Settings > Login domains (super admin): who may log in on which website
  // ---- Updates module (super admin): requested changes, their documents and status
  getUpdates: async ({ status = '', q: qs = '', kind = '', page = 1, perPage = 50 } = {}) =>
    get(`/updates.php?status=${q(status)}&kind=${q(kind)}&q=${q(qs)}&page=${q(page)}&per_page=${q(perPage)}`),
  getUpdate: async (id) => get(`/updates.php?id=${q(id)}`),
  // fields: { title, details, module, kind, priority, due_date }; files: File[] (web)
  createUpdate: async (fields, files = []) => {
    const fd = new FormData();
    fd.append('action', 'create');
    Object.entries(fields || {}).forEach(([k, v]) => { if (v !== undefined && v !== null) fd.append(k, String(v)); });
    (files || []).forEach((f) => fd.append('files[]', f, f.name));
    return request('/updates.php', { method: 'POST', body: fd });
  },
  editUpdate: async (id, fields) => post('/updates.php', { action: 'edit', id, ...fields }),
  setUpdateStatus: async (id, status, note = '') => post('/updates.php', { action: 'status', id, status, note }),
  deleteUpdate: async (id) => post('/updates.php', { action: 'delete', id }),
  uploadUpdateFiles: async (id, files = []) => {
    const fd = new FormData();
    fd.append('action', 'upload');
    fd.append('id', String(id));
    (files || []).forEach((f) => fd.append('files[]', f, f.name));
    return request('/updates.php', { method: 'POST', body: fd });
  },
  deleteUpdateFile: async (fileId) => post('/updates.php', { action: 'delete_file', file_id: fileId }),
  // opens a supporting document in a new tab (fetched with the login, never a public link)
  openUpdateFile: async (fileId, name = 'document') => {
    try {
      const url = `${BASE_URL.replace(/\/$/, '')}/updates.php?file_id=${q(fileId)}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${getActiveToken()}` }, cache: 'no-store' });
      if (!res.ok) return { ok: false, data: { success: false, message: `Could not open the file (HTTP ${res.status}).` } };
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const w = window.open(href, '_blank');
      if (!w) {
        const a = document.createElement('a');
        a.href = href;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(href), 60000);
      return { ok: true, data: { success: true } };
    } catch (e) {
      return { ok: false, data: { success: false, message: 'Could not open the file.' } };
    }
  },

  getLoginDomains: async () => get('/login_domains.php'),
  saveLoginDomain: async (rule) => post('/login_domains.php', rule),
  deleteLoginDomain: async (id) => del(`/login_domains.php?id=${q(id)}`),
  deleteComboPlanGroup: async (groupId) => del(`/combo_plans.php?plan_group_id=${q(groupId)}`),

  // ------------------------------------------------------------------
  // KYC (Aadhaar)
  // ------------------------------------------------------------------
  // GET /kyc_provider_mapping.php?partner_id= -> { success, providers: [...] }
  getKycProviderMapping: async (partnerId) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return get(`/kyc_provider_mapping.php?partner_id=${q(partnerId)}`);
  },

  // Alias kept for PartnerScreen
  kycProviders: async (partnerId) => OneBssApi.getKycProviderMapping(partnerId),

  assignKycProviders: async (partnerId, providers = []) =>
    post('/kyc_provider_mapping.php', { partner_id: toNum(partnerId), providers }),

  unassignKycProviders: async (partnerId, providers = []) =>
    del('/kyc_provider_mapping.php', { partner_id: toNum(partnerId), providers }),

  digilockerInitialize: async (operatorId) => post('/digilocker_initialize.php', { operator_id: toNum(operatorId) }),

  digilockerDownloadAadhaar: async (clientId, operatorId, userId = null) => {
    const body = { client_id: clientId, operator_id: toNum(operatorId) };
    if (userId) body.user_id = toNum(userId);
    return post('/digilocker_download_aadhaar.php', body);
  },

  scoremeSendOtp: async (aadhaarNumber, operatorId) => {
    if (!/^\d{12}$/.test(String(aadhaarNumber || ''))) return clientError('Enter the 12-digit Aadhaar number.');
    return post('/scoreme_send_otp.php', { aadhaar_number: String(aadhaarNumber), operator_id: toNum(operatorId) });
  },

  scoremeVerifyOtp: async (aadhaarNumber, otp, operatorId, userId = null) => {
    if (!otp) return clientError('OTP is required.');
    const body = { aadhaar_number: String(aadhaarNumber), otp: String(otp), operator_id: toNum(operatorId) };
    if (userId) body.user_id = toNum(userId);
    return post('/scoreme_verify_otp.php', body);
  },

  // ---- QuickeKYC Aadhaar OTP. who: { operatorId, userId } (new / existing customer) or { internetId } (one account) ----
  quickekycSendOtp: async (aadhaarNumber, who = {}) => {
    if (!/^\d{12}$/.test(String(aadhaarNumber || ''))) return clientError('Enter the 12-digit Aadhaar number.');
    return post('/quickekyc_send_otp.php', { aadhaar_number: String(aadhaarNumber), ...(who.internetId ? { internet_id: toNum(who.internetId) } : { operator_id: toNum(who.operatorId) }) });
  },
  /** otpRef: the otp_ref quickekycSendOtp answered. */
  quickekycVerifyOtp: async (aadhaarNumber, otp, otpRef, who = {}) => {
    if (!otp) return clientError('OTP is required.');
    const body = { aadhaar_number: String(aadhaarNumber), otp: String(otp), otp_ref: otpRef };
    if (who.internetId) body.internet_id = toNum(who.internetId);
    else {
      body.operator_id = toNum(who.operatorId);
      if (who.userId) body.user_id = toNum(who.userId);
    }
    return post('/quickekyc_verify_otp.php', body);
  },

  // ---- Aadhaar verification of ONE existing internet account (operator comes from the account) ----
  accountAadhaarSendOtp: async (internetId, aadhaarNumber) => {
    if (!/^\d{12}$/.test(String(aadhaarNumber || ''))) return clientError('Enter the 12-digit Aadhaar number.');
    return post('/scoreme_send_otp.php', { aadhaar_number: String(aadhaarNumber), internet_id: toNum(internetId) });
  },
  accountAadhaarVerifyOtp: async (internetId, aadhaarNumber, otp) => {
    if (!otp) return clientError('OTP is required.');
    return post('/scoreme_verify_otp.php', { aadhaar_number: String(aadhaarNumber), otp: String(otp), internet_id: toNum(internetId) });
  },
  accountAadhaarDigilockerDownload: async (internetId, clientId) =>
    post('/digilocker_download_aadhaar.php', { client_id: clientId, internet_id: toNum(internetId) }),
  // fold a duplicate customer record (same person) into this one: accounts move, the duplicate is deleted
  mergeCustomers: async (keepCustId, mergeCustId) => post('/merge_customers.php', { keep_cust_id: toNum(keepCustId), merge_cust_id: toNum(mergeCustId) }),

  // name a set-top box ("Hall TV"); '' removes it — shown instead of "STB <id>"
  setIptvDeviceName: async (iptvId, deviceName) => post('/iptv_device_name.php', { iptv_id: toNum(iptvId), device_name: String(deviceName || '') }),

  // send the last verification to RADIUS again (flag / photo / XML that did not go through)
  accountAadhaarPush: async (internetId) => post('/internet_kyc_push.php', { internet_id: toNum(internetId) }),

  // ------------------------------------------------------------------
  // Customers
  // ------------------------------------------------------------------
  addInternetCustomer: async (customerPayload) => post('/add_internet_customer.php', customerPayload),

  // FormData (files) — sent as multipart
  addInternetCustomerManual: async (formData) =>
    request('/add_internet_customer_manual.php', { method: 'POST', body: formData }),

  syncInternetCustomersBulk: async (partnerId) =>
    post(partnerId ? `/internet_customer_sync.php?partner_id=${q(partnerId)}` : '/internet_customer_sync.php'),

  syncInternetCustomerDetail: async (internetId) => {
    const numericId = String(internetId || '').replace(/^[^\d]+/, '');
    if (!numericId) return clientError('internet_id is required');
    return post(`/internet_customer_detail_sync.php?internet_id=${q(numericId)}`);
  },

  // partnerId (optional): the operator of the IPTV account, for an account linked by hand
  syncIptvCustomers: async (mobile, partnerId) => {
    const clean = tenDigits(mobile);
    if (clean.length !== 10) return clientError('A 10-digit mobile number is required.');
    return post('/iptv_customer_sync.php', partnerId ? { mobile: clean, partner_id: Number(partnerId) } : { mobile: clean });
  },

  // ---- Link IPTV accounts that the import / sync could not match (iptv_link.php) ----
  iptvUnlinked: async ({ partnerId = 0, q: search = '', page = 1, pageSize = 25 } = {}) =>
    get(`/iptv_link.php?partner_id=${q(partnerId || 0)}&q=${q(search)}&page=${q(page)}&page_size=${q(pageSize)}`),
  iptvLinkCustomers: async (partnerId, search) =>
    get(`/iptv_link.php?action=customers&partner_id=${q(partnerId)}&q=${q(search)}`),
  iptvLink: async (iptvIds, custId, withGroup = false) => post('/iptv_link.php', { action: 'link', iptv_ids: iptvIds, cust_id: custId, with_group: !!withGroup }),
  iptvUnlink: async (iptvId, custId) => post('/iptv_link.php', { action: 'unlink', iptv_id: iptvId, cust_id: custId }),

  checkInternetUsername: async (username, operatorId) =>
    get(`/check_internet_username.php?username=${q(username)}&operator_id=${q(operatorId)}`),

  // ------------------------------------------------------------------
  // OTT (OTTAggre)
  // ------------------------------------------------------------------
  syncOttPlans: async (partnerId) => post('/ott_plan_sync.php', { partner_id: toNum(partnerId) }),
  getOttPlanMapping: async (partnerId) => get(`/ott_plan_mapping.php?partner_id=${q(partnerId)}`),
  // plans: [{ ott_sub_plan_id, price? }] — full replace
  assignOttPlans: async (partnerId, plans = []) => post('/ott_plan_mapping.php', { partner_id: toNum(partnerId), plans }),
  getOttWalletBalance: async (partnerId) => get(`/ott_wallet_balance.php?partner_id=${q(partnerId)}`),
  getOttRegisterPrefill: async (custId, partnerId) =>
    get(`/ott_add_customer.php?cust_id=${q(custId)}${partnerId ? `&partner_id=${q(partnerId)}` : ''}`),
  // { cust_id, partner_id?, first_name, last_name, email, dob, state, gender }
  addOttCustomer: async (body) => post('/ott_add_customer.php', body),
  // Add Customer with a combo: may this mobile get new IPTV / OTT accounts? (+ IPTV branches, STB check)
  comboSignupCheck: async (operatorId, mobile, needIptv, needOtt) =>
    post('/combo_signup_check.php', { operator_id: toNum(operatorId), mobile: tenDigits(mobile), need_iptv: !!needIptv, need_ott: !!needOtt }),
  comboSignupStb: async (operatorId, stb) =>
    post('/combo_signup_check.php', { operator_id: toNum(operatorId), stb: String(stb || '').toUpperCase(), check_stb: true }),
  syncOttCustomer: async (mobile) => {
    const m = tenDigits(mobile);
    if (m.length !== 10) return clientError('A 10-digit mobile number is required.');
    return post('/ott_customer_sync.php', { mobile: m });
  },
  getOttRechargePlans: async (ottId) => get(`/ott_recharge_plans.php?ott_id=${q(ottId)}`),
  rechargeOtt: async (ottId, subPlanId, clientRef, internetId = null) =>
    post('/ott_recharge.php', { ott_id: toNum(ottId), sub_plan_id: toNum(subPlanId), ...(clientRef ? { client_ref: clientRef } : {}), ...(internetId ? { internet_id: toNum(internetId) } : {}) }),
  // Recharge from an internet account (recharge_menu.php): what it offers, accounts, renewal
  getRechargeMenu: async (internetId) => get(`/recharge_menu.php?internet_id=${q(internetId)}`),
  // Bill cycle (bill_cycle.php): an operator's settings, and the price of a bill-cycle renewal
  getBillCycle: async (partnerId) => get(`/bill_cycle.php?partner_id=${q(partnerId)}`),
  saveBillCycle: async (partnerId, enabled, days, mode) => post('/bill_cycle.php', { partner_id: toNum(partnerId), enabled: enabled ? 1 : 0, days, mode }),
  getBillCycleQuote: async (internetId, subPlanId) => get(`/bill_cycle.php?quote=1&internet_id=${q(internetId)}&sub_plan_id=${q(subPlanId)}`),
  // one internet account's bill cycle (per account): read / change (RADIUS Update Customer)
  getAccountBillCycle: async (internetId) => get(`/bill_cycle.php?internet_id=${q(internetId)}`),
  setAccountBillCycle: async (internetId, enabled, day) => post('/bill_cycle.php', { action: 'customer', internet_id: toNum(internetId), enabled: enabled ? 1 : 0, day: day ? Number(day) : 0 }),
  // MAC / TR-069 of an internet account as last read from RADIUS (refresh = read it again now)
  getInternetDevice: async (internetId, refresh = false) => get(`/internet_device_info.php?internet_id=${q(internetId)}${refresh ? '&refresh=1' : ''}`),
  // live TR-069 details of the account's ONU / router; refresh = ask the device for new values
  getInternetTr069: async (internetId) => get(`/internet_tr069.php?internet_id=${q(internetId)}`),
  // body: { action: 'wifi', key, ssid, password, channel, enabled } | { action: 'wan', username, password, vlan }
  changeInternetTr069: async (internetId, body) => post('/internet_tr069_change.php', { ...body, internet_id: toNum(internetId) }),
  refreshInternetTr069: async (internetId) => post('/internet_tr069.php', { internet_id: toNum(internetId), action: 'refresh' }),
  // an IPTV account for a customer with no STB yet (iptv_pending_account.php)
  // setup: a branch code (string) or { branch_code, has_box, stb }; nothing = ask what is needed
  createPendingIptv: async (internetId, setup = '') => {
    const o = typeof setup === 'string' ? { branch_code: setup } : (setup || {});
    return post('/iptv_pending_account.php', {
      internet_id: toNum(internetId),
      ...(o.branch_code ? { branch_code: o.branch_code } : {}),
      ...(o.has_box === true || o.has_box === false ? { has_box: o.has_box } : {}),
      ...(o.has_box && o.stb ? { stb: String(o.stb).toUpperCase() } : {}),
      ...(o.has_box === false && o.device_name ? { device_name: String(o.device_name).trim() } : {}),
      ...(o.iptv_id ? { iptv_id: toNum(o.iptv_id) } : {}),
    });
  },
  // is this STB free at Pioneer for the operator of this internet account?
  checkIptvStb: async (internetId, stb) =>
    post('/iptv_pending_account.php', { internet_id: toNum(internetId), stb: String(stb || '').toUpperCase(), check_stb: true }),
  // Change plan of an active internet account / combo (change_plan.php)
  // Cancel a running subscription (super admin / Super Distributor): quote, then cancel & refund
  getSubscriptionCancel: async (kind, id) => get(`/subscription_cancel.php?kind=${q(kind)}&id=${q(id)}`),
  cancelSubscription: async (kind, id, reason, expectedRefund) => post('/subscription_cancel.php', { kind, id: toNum(id), reason: String(reason || ''), expected_refund: expectedRefund }),
  getChangePlanOptions: async (internetId) => get(`/change_plan.php?internet_id=${q(internetId)}`),
  changePlan: async (body) => post('/change_plan.php', body),
  deactivateOtt: async (ottId) => post('/ott_deactivate.php', { ott_id: toNum(ottId) }),

  // One customer by its OneBSS id (works on a page reload, when only the id from the URL is known).
  customerLookupById: async (custId) => get(`/customer_lookup.php?cust_id=${q(custId)}`),

  // customer_lookup.php is keyed by mobile. For a cust_id / username we resolve the
  // mobile via the (server-scoped) customers list search first.
  customerLookup: async (query) => {
    const s = String(query || '').trim();
    if (!s) return clientError('Enter a mobile number, customer ID or username.');
    if (/^\d{10}$/.test(s)) return get(`/customer_lookup.php?mobile=${q(s)}`);

    const listRes = await OneBssApi.getCustomersList(1, 20, '', s);
    if (!listRes.ok) return listRes;
    const rows = listRes.data?.data || listRes.data?.customers || [];
    const found = (Array.isArray(rows) ? rows : []).find(
      (r) =>
        String(r.cust_id) === s ||
        String(r.id) === s ||
        String(r.username || '').toLowerCase() === s.toLowerCase()
    );
    const m = tenDigits(found?.mobile);
    if (m.length === 10) return get(`/customer_lookup.php?mobile=${q(m)}`);
    return { ok: true, status: 200, duration: 0, url: '', data: { success: true, data: [], message: 'No matching customer found.' } };
  },

  // customers_list.php — filtering, search, sorting and paging are server-side.
  //   extra: { status, partner_id, sort, dir, range }
  // Combo Subscribers list: { page, limit, status: all|active|expired, search, combo_type }
  getComboUsers: async (q = {}) => {
    const params = new URLSearchParams();
    Object.entries(q || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '' && !(k === 'status' && v === 'all')) params.set(k, String(v)); });
    return get(`/combo_users.php?${params.toString()}`);
  },

  getCustomersList: async (page = 1, limit = 100, type = '', search = '', extra = {}) => {
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('limit', String(limit));
    if (type) params.set('type', type);
    if (search && String(search).trim()) params.set('search', String(search).trim());
    Object.entries(extra || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && !(k === 'status' && v === 'all')) params.set(k, String(v));
    });
    const endpoint = extra && extra.range ? '/customers_by_date.php' : '/customers_list.php';
    return get(`${endpoint}?${params.toString()}`);
  },

  // Options for the list's filter-row dropdowns: { plans: [{value,label}], operators: [{value,label}] }
  getListFacets: async (type = 'internet', partnerId) =>
    get(`/customers_list.php?facets=1&type=${q(type)}${partnerId ? `&partner_id=${q(partnerId)}` : ''}`),

  getCustomersByDateSummary: async (partnerId) =>
    get(`/customers_by_date.php?summary=1${partnerId ? `&partner_id=${q(partnerId)}` : ''}`),

  // Edits the OneBSS customer profile only (name, mobile, email, addresses).
  // Plans / status / STB details are owned by RADIUS & Pioneer — change them via
  // recharge, suspend or sync, not here.
  updateCustomerProfile: async ({ cust_id, ...fields }) => {
    const err = requireArg(cust_id, 'cust_id');
    if (err) return clientError('This subscriber has no OneBSS customer record yet. Sync the account first.');
    return post('/update_customer_profile.php', { cust_id: toNum(cust_id), ...fields });
  },

  // ------------------------------------------------------------------
  // Wallet
  // ------------------------------------------------------------------
  // Wallets: a partner has ONE wallet (wallet_mode 'single') or separate Internet / IPTV / OTT
  // wallets ('split'). Every answer has wallet_balance (= total), wallet_mode and wallets: [{type, label, balance}].
  // walletType: 'Internet' | 'IPTV' | 'OTT' | 'Single' | '' (= all wallets of the partner)
  getWallet: async (partnerId, page = 1, limit = 20, walletType = '') => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return get(`/wallet.php?partner_id=${q(partnerId)}&page=${page}&limit=${limit}${walletType ? `&wallet_type=${q(walletType)}` : ''}`);
  },
  /** Wallet ledger with filters: { page, limit, type: 'credit' | 'debit', q, walletType } */
  getWalletHistory: async (partnerId, { page = 1, limit = 20, type = '', q: search = '', walletType = '' } = {}) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    const qs = new URLSearchParams({ partner_id: String(partnerId), page: String(page), limit: String(limit) });
    if (type) qs.set('type', type);
    if (search) qs.set('q', search);
    if (walletType) qs.set('wallet_type', walletType);
    return get(`/wallet.php?${qs.toString()}`);
  },

  // super admin: credit / debit one wallet (walletType needed when the partner has separate wallets)
  // paymentMode (Cash / Online Transfer / ...): the server writes it into the remark ("<note> · via Cash")
  topupWallet: async (partnerId, amount, remark = 'Wallet top-up', walletType = '', paymentMode = '') => {
    const amt = Number(amount);
    if (!(amt > 0)) return clientError('Enter an amount greater than 0.');
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return post('/wallet_credit_debit.php', { partner_id: toNum(partnerId), amount: amt, type: 'credit', remark: String(remark || (paymentMode ? '' : 'Wallet top-up')), ...(walletType ? { wallet_type: walletType } : {}), ...(paymentMode ? { payment_mode: paymentMode } : {}) });
  },

  debitWallet: async (partnerId, amount, remark = 'Wallet debit', walletType = '', paymentMode = '') => {
    const amt = Number(amount);
    if (!(amt > 0)) return clientError('Enter an amount greater than 0.');
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return post('/wallet_credit_debit.php', { partner_id: toNum(partnerId), amount: amt, type: 'debit', remark: String(remark || (paymentMode ? '' : 'Wallet debit')), ...(walletType ? { wallet_type: walletType } : {}), ...(paymentMode ? { payment_mode: paymentMode } : {}) });
  },
  // a credit / debit made by hand: change its payment mode and note (super admin; the amount stays)
  editWalletEntry: async (partnerId, ledgerId, paymentMode, remark = '') =>
    post('/wallet_credit_debit.php', { action: 'edit', partner_id: toNum(partnerId), ledger_id: toNum(ledgerId), payment_mode: paymentMode, remark: String(remark || '') }),

  // one wallet vs separate Internet / IPTV / OTT wallets (super admin switches; money moves along)
  getWalletMode: async (partnerId) => get(`/wallet_mode.php?partner_id=${q(partnerId)}`),
  setWalletMode: async (partnerId, mode, dryRun = false) =>
    post('/wallet_mode.php', { partner_id: toNum(partnerId), mode, ...(dryRun ? { dry_run: true } : {}) }),

  // Payment gateways per operator and per wallet (super admin › partner › Payment Gateways, like KYC).
  // getPgSettings() = the logged-in operator's wallets + gateways; getPgSettings(partnerId) = super admin:
  // that operator's switches. savePgSettings(partnerId, matrix): only the switches sent change.
  getPgSettings: async (partnerId) => get(`/pg/pg_settings.php${partnerId ? `?partner_id=${q(partnerId)}` : ''}`),
  savePgSettings: async (partnerId, matrix) => post('/pg/pg_settings.php', { partner_id: toNum(partnerId), matrix }),

  // Add / Edit partner: is this RADIUS token free? -> { available, used_by, message }
  // extra: { internet_base_url, internet_partner_id, internet_branch_id } - a token may be shared by
  // operators of one RADIUS partner when their branches differ
  checkInternetToken: async (token, partnerId = null, extra = null) =>
    post('/check_internet_token.php', { internet_token: String(token || '').trim(), ...(partnerId ? { partner_id: toNum(partnerId) } : {}), ...(extra || {}) }),

  // ------------------------------------------------------------------
  // Recharge
  // ------------------------------------------------------------------
  // Same endpoint for Recharge and Renewal. Errors (402 low wallet,
  // 409 in progress, 429 rate limit, 502 gateway failure + refund) come back as-is.
  // clientRef: one id per attempt (newClientRef()). The server never charges the same ref
  // twice, and getRechargeStatus() can find out what happened if the response is lost.
  // opts.bulk: part of a Bulk renew (a staff role needs "Bulk renew" for it)
  rechargeInternetAccount: async (internetId, packageId, subPlanId, clientRef, opts = {}) =>
    post('/internet_recharge.php', {
      internet_id: toNum(internetId),
      package_id: toNum(packageId),
      sub_plan_id: toNum(subPlanId),
      ...(clientRef ? { client_ref: clientRef } : {}),
      ...(opts.bulk ? { bulk: true } : {}),
      // Bulk Renew: an active account on another package moves to it now (no refund)
      ...(opts.bulk && opts.upgradeNow ? { upgrade_now: true } : {}),
    }),

  // subPlanIds: exactly one DPO + any Broadcaster / A-la-carte sub_plan_ids.
  // internetId: the customer's internet account the IPTV dates follow (when it has several)
  // months: 1 / 3 / 6 / 12 -> a fixed 30 / 90 / 180 / 360 days instead of the internet expiry
  rechargeIptvAccount: async (iptvId, subPlanIds, clientRef, internetId = null, months = null, opts = {}) =>
    post('/iptv_recharge.php', {
      iptv_id: toNum(iptvId),
      sub_plan_ids: (subPlanIds || []).map(toNum),
      ...(clientRef ? { client_ref: clientRef } : {}),
      ...(months ? { months: toNum(months) } : internetId ? { internet_id: toNum(internetId) } : {}),
      ...(opts.bulk ? { bulk: true } : {}),
    }),
  // Bulk IPTV Recharge step 1: one STB's current packs, the operator's DPO packs, durations (nothing charged)
  /** Bulk IPTV Recharge with a combo pack: only the IPTV, till the internet's expiry, bound as the combo. */
  rechargeIptvCombo: async (iptvId, comboId, clientRef, internetId = null) =>
    post('/iptv_combo_recharge.php', { iptv_id: toNum(iptvId), combo_id: toNum(comboId), client_ref: clientRef, ...(internetId ? { internet_id: toNum(internetId) } : {}) }),
  /** IPTV paid with no STB (customer wallet hold): what Refresh / Retrack would send. */
  getIptvRetrack: async (iptvId) => get(`/iptv_retrack.php?iptv_id=${toNum(iptvId)}`),
  /** Refresh / Retrack: reads the STB from IPTV again and sends the days left of the paid period. */
  iptvRetrack: async (iptvId, clientRef) => post('/iptv_retrack.php', { iptv_id: toNum(iptvId), client_ref: clientRef }),
  /** Customer Wallet (super admin only): totals + customers, or one customer (custId). */
  getCustomerWallet: async ({ custId = null, search = '', page = 1 } = {}) => get(custId
    ? `/customer_wallet.php?cust_id=${toNum(custId)}`
    : `/customer_wallet.php?page=${toNum(page) || 1}${search ? `&search=${encodeURIComponent(search)}` : ''}`),
  adjustCustomerWallet: async ({ custId, bucket, amount, reason }) =>
    post('/customer_wallet.php', { action: 'adjust', cust_id: toNum(custId), bucket, amount: Number(amount), reason }),
  /** IPTV grace days of a super distributor (default 5, at least 3). */
  getIptvGraceDays: async (partnerId = null) => get(`/iptv_grace_setting.php${partnerId ? `?partner_id=${toNum(partnerId)}` : ''}`),
  saveIptvGraceDays: async (graceDays, partnerId = null) =>
    post('/iptv_grace_setting.php', { grace_days: toNum(graceDays), ...(partnerId ? { partner_id: toNum(partnerId) } : {}) }),
  /** Bulk IPTV Recharge, step 1: every ticked STB in one call (no per-STB checks). */
  getBulkIptvOptions: async (iptvIds) => post('/iptv_bulk_options.php', { iptv_ids: (iptvIds || []).map(toNum) }),
  previewBulkIptvRecharge: async (iptvId) => post('/iptv_bulk_recharge_preview.php', { iptv_id: toNum(iptvId) }),

  // Combo: one internet account + one STB of the same customer, renewed with a combo plan
  // plus optional Broadcaster / A-la-carte add-ons.
  getComboRechargeOptions: async (internetId, iptvId, ottId = null) =>
    get(`/combo_recharge_options.php?internet_id=${q(internetId)}&iptv_id=${q(iptvId)}${ottId ? `&ott_id=${q(ottId)}` : ''}`),

  // Internet + OTT combo: one internet account + one OTT account of the same customer
  getComboOttOptions: async (internetId, ottId) =>
    get(`/combo_ott_recharge.php?internet_id=${q(internetId)}&ott_id=${q(ottId)}`),
  rechargeComboOtt: async ({ internetId, ottId, comboId, clientRef }) =>
    post('/combo_ott_recharge.php', {
      internet_id: toNum(internetId),
      ott_id: toNum(ottId),
      combo_id: toNum(comboId),
      ...(clientRef ? { client_ref: clientRef } : {}),
    }),

  // -> 200 success | 207 partial (internet renewed, IPTV not) | 202 pending | 4xx/5xx
  rechargeCombo: async ({ internetId, iptvId, ottId = null, comboId, addonSubPlanIds = [], clientRef }) =>
    post('/combo_recharge.php', {
      internet_id: toNum(internetId),
      iptv_id: toNum(iptvId),
      ...(ottId ? { ott_id: toNum(ottId) } : {}),
      combo_id: toNum(comboId),
      addon_sub_plan_ids: (addonSubPlanIds || []).map(toNum),
      ...(clientRef ? { client_ref: clientRef } : {}),
    }),

  // -> { state: 'completed' | 'in_progress' | 'not_found', new_expiry_date }
  //    kind 'combo' (id = internet_id) can also answer 'internet_only'
  getRechargeStatus: async (kind, id, clientRef) =>
    get(`/recharge_status.php?kind=${q(kind)}&id=${q(id)}&client_ref=${q(clientRef)}`),

  // A recharge that did not go through (wallet already debited): checks the provider's
  // current expiry and, only if the account did not renew, sends the same renewal again.
  recheckRecharge: async (logId) => post('/recharge_recheck.php', { log_id: toNum(logId) }),
  // a recharge the provider refused: checked again, then refunded (recharge_cancel.php)
  cancelRecharge: async (logId, reason = '') => post('/recharge_cancel.php', { log_id: toNum(logId), reason }),

  // Customer prices of an operator (customer_prices.php): one price per package for all customers.
  getCustomerPrices: async (partnerId) => get(`/customer_prices.php${partnerId ? `?partner_id=${q(partnerId)}` : ''}`),
  // items: [{ service: 'internet'|'iptv'|'combo', ref_id, customer_price | null }]
  saveCustomerPrices: async (partnerId, items = []) =>
    post('/customer_prices.php', { ...(partnerId ? { partner_id: toNum(partnerId) } : {}), items }),
  // Online recharge on/off for one customer of an operator (customer_online_access.php)
  // Payment gateway accounts (pg/pg_accounts.php): secrets are sent once and never come back
  getPgAccounts: async () => get('/pg/pg_accounts.php'),
  savePgAccount: async (body) => post('/pg/pg_accounts.php', { action: 'save', ...body }),
  deletePgAccount: async (id) => post('/pg/pg_accounts.php', { action: 'delete', id: toNum(id) }),
  // Customer app login of one customer + their online payments (customer_login_admin.php)
  getCustomerLogin: async (custId) => get(`/customer_login_admin.php?cust_id=${q(custId)}`),
  setCustomerLoginPassword: async (custId, password) => post('/customer_login_admin.php', { cust_id: toNum(custId), action: 'set', password }),
  // the login uses the portal password this internet account has in RADIUS
  setCustomerPortalPassword: async (custId, internetId) => post('/customer_login_admin.php', { cust_id: toNum(custId), action: 'portal', internet_id: toNum(internetId) }),
  setCustomerLoginEnabled: async (custId, enabled) => post('/customer_login_admin.php', { cust_id: toNum(custId), action: enabled ? 'enable' : 'disable' }),
  retryCustomerPayment: async (paymentId) => post('/customer_login_admin.php', { action: 'retry', payment_id: toNum(paymentId) }),
  assignPgAccountMany: async (partnerIds, purpose, accountId) => post('/pg/pg_accounts.php', { action: 'assign_many', partner_ids: partnerIds.map(toNum), purpose, pg_account_id: toNum(accountId) }),
  getPgAssignmentsFor: async (partnerId) => get(`/pg/pg_accounts.php?op=assign&partner_id=${q(partnerId)}`),
  // Easebuzz Slices (pg/easebuzz_splits.php): split accounts of a gateway account + each operator's split
  getEbSplits: async (accountId, partnerId = 0) => get(`/pg/easebuzz_splits.php?pg_account_id=${q(accountId)}${partnerId ? `&partner_id=${q(partnerId)}` : ''}`),
  saveEbSplitAccount: async (accountId, body) => post('/pg/easebuzz_splits.php', { action: 'account_save', pg_account_id: toNum(accountId), ...body }),
  deleteEbSplitAccount: async (accountId, id) => post('/pg/easebuzz_splits.php', { action: 'account_delete', pg_account_id: toNum(accountId), id: toNum(id) }),
  saveEbOperatorSplit: async (accountId, partnerId, shares) => post('/pg/easebuzz_splits.php', { action: 'operator_save', pg_account_id: toNum(accountId), partner_id: toNum(partnerId), shares }),
  clearEbOperatorSplit: async (accountId, partnerId) => post('/pg/easebuzz_splits.php', { action: 'operator_clear', pg_account_id: toNum(accountId), partner_id: toNum(partnerId) }),
  getPgAssignments: async (topId) => get(`/pg/pg_accounts.php?op=assign${topId ? `&top_id=${q(topId)}` : ''}`),
  assignPgAccount: async (partnerId, purpose, accountId) => post('/pg/pg_accounts.php', { action: 'assign', partner_id: toNum(partnerId), purpose, pg_account_id: toNum(accountId) }),
  // Online recharge per account (customer_online_plans.php): type, account(s), package, customer price.
  getOnlinePlans: async (custId) => get(`/customer_online_plans.php?cust_id=${q(custId)}`),
  getOnlinePlanOptions: async (partnerId, type) => get(`/customer_online_plans.php?op=options&partner_id=${q(partnerId)}&type=${q(type)}`),
  saveOnlinePlan: async (body) => post('/customer_online_plans.php', body),
  turnOffOnlinePlan: async (id) => post('/customer_online_plans.php', { action: 'off', id: toNum(id) }),
  setCustomerOnlineAccess: async (custId, partnerId, enabled) =>
    post('/customer_online_access.php', { cust_id: toNum(custId), partner_id: toNum(partnerId), enabled: !!enabled }),

  getRechargeHistory: async (page = 1, limit = 50) => get(`/recharge_history.php?page=${page}&limit=${limit}`),

  // ------------------------------------------------------------------
  // IPTV
  // ------------------------------------------------------------------
  syncIptvBulkCustomers: async (partnerId) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return startedIfGarbled(await post(`/iptv_bulk_customer_sync.php?partner_id=${q(partnerId)}`), 'IPTV sync started — it runs on the server.');
  },
  // progress / last result of the whole-operator sync (it runs on the server after replying)
  // -> { running, progress: { done, total }, last: { summary, failures, finished_at, error? } }
  iptvBulkSyncStatus: async (partnerId) => get(`/iptv_bulk_customer_sync.php?partner_id=${q(partnerId)}`),
  // checks every 10 s until the background sync ends (max ~3 h); onProgress({ done, total })
  waitIptvBulkSync: async (partnerId, onProgress) => {
    for (let i = 0; i < 1080; i += 1) {
      await new Promise((r) => setTimeout(r, 10000));
      const res = await get(`/iptv_bulk_customer_sync.php?partner_id=${q(partnerId)}`);
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) return res;
        continue; // a network blip: keep waiting
      }
      if (res.data.progress && onProgress) onProgress(res.data.progress);
      if (!res.data.running) return res;
    }
    return { ok: false, status: 0, data: { success: false, message: 'Still running on the server — check again later.' } };
  },

  // OTT: every customer of one operator, looked up one by one (OTTAggre has no list API)
  syncOttBulkCustomers: async (partnerId) => {
    const err = requireArg(partnerId, 'partner_id');
    if (err) return clientError(err);
    return startedIfGarbled(await post(`/ott_bulk_customer_sync.php?partner_id=${q(partnerId)}`), 'OTT sync started — it runs on the server.');
  },
  ottBulkSyncStatus: async (partnerId) => get(`/ott_bulk_customer_sync.php?partner_id=${q(partnerId)}`),
  waitOttBulkSync: async (partnerId, onProgress) => {
    for (let i = 0; i < 1080; i += 1) {
      await new Promise((r) => setTimeout(r, 10000));
      const res = await get(`/ott_bulk_customer_sync.php?partner_id=${q(partnerId)}`);
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) return res;
        continue;
      }
      if (res.data.progress && onProgress) onProgress(res.data.progress);
      if (!res.data.running) return res;
    }
    return { ok: false, status: 0, data: { success: false, message: 'Still running on the server — check again later.' } };
  },

  // Partners › Bulk operations (super admin): the IPTV / OTT catalogs are the same for every
  // operator, so one call syncs them (the server picks an operator that has the credentials)
  syncAllIptvPlans: async () => startedIfGarbled(await post('/iptv_plan_sync.php'), 'Packages synced — the channel lists are being read on the server.'),
  // the channel lists are read after the reply: how that run is going
  getIptvPlanSyncStatus: async () => get('/iptv_plan_sync.php?status=1'),
  syncAllOttPlans: async () => post('/ott_plan_sync.php', {}),
  // every partner's settings in one table; save(action, partnerIds, extra) for one or many
  getPartnerBulkSettings: async () => get('/partner_bulk_settings.php'),
  savePartnerBulkSettings: async (action, partnerIds, extra = {}) =>
    post('/partner_bulk_settings.php', { action, partner_ids: (partnerIds || []).map(toNum), ...extra }),

  // super admin: RADIUS API keys from a CSV, by RADIUS partner id. rows [{line, internet_partner_id, api_key}]
  importRadiusKeys: async (rows, dryRun = true) => post('/radius_token_import.php', { rows, dry_run: !!dryRun }),

  // Partners page: sync every operator one after another (runs on the server). type 'internet' | 'iptv'
  partnersBulkSyncStatus: async (type) => get(`/partners_bulk_sync.php?type=${q(type)}`),
  // action: 'start' | 'stop' | 'resume'
  partnersBulkSync: async (type, action = 'start') => startedIfGarbled(await post('/partners_bulk_sync.php', { type, action }), action === 'stop' ? 'Stopping…' : 'Sync started — it runs on the server.'),

  // IPTV sync for just these mobiles of an operator (max 50 per call) — used after a CSV import
  syncIptvMobiles: async (partnerId, mobiles) => post(`/iptv_bulk_customer_sync.php?partner_id=${q(partnerId)}`, { mobiles }),

  // Pioneer customer export (CSV rows) -> iptv_users + customers. partnerId 0 = operator by Branch column.
  // Max 200 rows per call. -> { summary, results, mobiles_by_operator }
  // opts.byIptvPartner (super admin): each row's operator from its "IPTV Partner ID" column
  importIptvCustomers: async (partnerId, rows, dryRun = false, opts = {}) =>
    post('/iptv_import.php', { partner_id: partnerId ? Number(partnerId) : 0, rows, dry_run: !!dryRun, ...(opts.byIptvPartner ? { by_iptv_partner: true } : {}) }),

  // ------------------------------------------------------------------
  // Hierarchy changes (super admin): move a partner / change a distributor's level
  // ------------------------------------------------------------------
  getPartnerMoveOptions: async (partnerId) => get(`/partner_move.php?partner_id=${q(partnerId)}`),
  // newLevel (admins, optional): 1 Super Distributor, 2 Distributor, 3 Sub Distributor
  movePartner: async (partnerId, newParentId, dryRun = false, newLevel = null) =>
    post('/partner_move.php', { partner_id: Number(partnerId), new_parent_id: Number(newParentId), dry_run: !!dryRun, ...(newLevel ? { new_level: Number(newLevel) } : {}) }),

  // Move internet customers (with their IPTV / OTT) to another operator on the same RADIUS
  getCustomerMigration: async (fromId, toId) =>
    get(`/customer_migrate.php?from=${q(fromId)}${toId ? `&to=${q(toId)}` : ''}`),
  // Bulk Operations: operators that can take customers of several operators at once
  getMigrationTargets: async (sourceIds = []) =>
    get(`/customer_migrate.php?sources=${q(sourceIds.join(','))}`),
  // Bulk Internet Recharge step 1: current plan + price of each account, nothing charged
  // mode 'renew' (Bulk Renew) | 'change' (Bulk Change Package); also returns each operator's packages
  previewBulkInternetRecharge: async (internetIds = [], mode = 'renew') =>
    post('/internet_bulk_recharge_preview.php', { internet_ids: internetIds.map(toNum), mode }),
  // Bulk Change Package (super admin): package + sub plan only, the expiry stays, nothing charged
  bulkChangeInternetPackage: async (internetId, packageId, subPlanId) =>
    post('/internet_bulk_change_package.php', { internet_id: toNum(internetId), package_id: toNum(packageId), sub_plan_id: toNum(subPlanId) }),
  migrateCustomers: async (fromId, toId, internetIds, toBranchId = '') =>
    post('/customer_migrate.php', { from: Number(fromId), to: Number(toId), internet_ids: internetIds, ...(toBranchId ? { to_branch_id: String(toBranchId) } : {}) }),

  // Does the operator (or the operators of a customer) offer IPTV / OTT? -> { iptv, ott }
  getOperatorServices: async ({ partnerId, custId }) =>
    get(`/operator_services.php?${partnerId ? `partner_id=${q(partnerId)}` : `cust_id=${q(custId)}`}`),

  // RADIUS branches of an operator (several allowed; the first is the default).
  // Operators get only their own selected branches — for the Add Internet Customer branch picker.
  getRadiusBranches: async (partnerId) => get(`/partner_radius_branches.php?partner_id=${q(partnerId)}`),
  saveRadiusBranches: async (partnerId, branchIds) =>
    post('/partner_radius_branches.php', { partner_id: Number(partnerId), branch_ids: branchIds.map(String) }),

  // unbind an IPTV / OTT account from its internet account (Super Distributor / super admin)
  // take an EXPIRED account off its running combo (unbinds the STB) so it can be recharged on its own
  comboBreak: async (type, id) => post('/combo_break.php', { type: type === 'internet' ? 'internet' : 'iptv', id: toNum(id) }),
  unbindAccount: async (type, id) => post('/account_unbind.php', { type: type === 'ott' ? 'ott' : 'iptv', id: toNum(id) }),

  getIptvRechargePlans: async (iptvId, internetId = null, months = null) =>
    get(`/iptv_recharge_plans.php?iptv_id=${q(iptvId)}${months ? `&months=${q(months)}` : internetId ? `&internet_id=${q(internetId)}` : ''}`),

  // extra: { iptv_operator_id, preview: true (who the key belongs to, nothing saved), save_mapping: true }
  syncIptvBranches: async (partnerId, key = '', extra = {}) =>
    post('/iptv_branch_sync.php', { partner_id: toNum(partnerId), key: String(key || ''), ...extra }),

  getIptvBranchMapping: async (partnerId, assignedOnly = false) => get(`/iptv_branch_mapping.php?partner_id=${q(partnerId)}${assignedOnly ? '&assigned_only=1' : ''}`),

  assignIptvBranchMapping: async (partnerId, branchIds = []) =>
    post('/iptv_branch_mapping.php', { partner_id: toNum(partnerId), branch_ids: (branchIds || []).map(toNum) }),

  addIptvCustomer: async (payload) => post('/iptv_add_customer.php', payload),

  // ------------------------------------------------------------------
  // Per-account internet actions
  // ------------------------------------------------------------------
  viewInternetPassword: async (internetId) => get(`/internet_view_password.php?internet_id=${q(internetId)}`),

  changeInternetPassword: async (internetId, password) =>
    post('/internet_change_password.php', { internet_id: toNum(internetId), password }),

  // Networking (RADIUS network bindings: MAC, static IP, IP login/bind, NAS Port ID, IPv6 prefix)
  getInternetNetworking: async (internetId) => get(`/internet_get_mac_bindings.php?internet_id=${q(internetId)}`),

  // binding: { type: 0-6, mac?, ip_address?, nas_port_id?, framed_ip_prefix?, delegated_ip_prefix? }
  addInternetNetworking: async (internetId, binding = {}) =>
    post('/internet_add_networking.php', { ...binding, internet_id: toNum(internetId), type: toNum(binding.type) }),

  removeInternetNetworking: async (internetId, bindingId) =>
    post('/internet_remove_mac_binding.php', { internet_id: toNum(internetId), binding_id: toNum(bindingId) }),

  // NAS -> IP pool -> free IP choices for Static IP / IP Login / IP Bind (customer's operator's pools)
  getInternetIpOptions: async (internetId, nasId, ippoolId) => {
    const params = [`internet_id=${q(internetId)}`];
    if (nasId) params.push(`nas_id=${q(nasId)}`);
    if (ippoolId) params.push(`ippool_id=${q(ippoolId)}`);
    return get(`/internet_ip_options.php?${params.join('&')}`);
  },

  // ------------------------------------------------------------------
  // Networking (Superadmin): NAS, IP pools, pool ↔ operator
  // ------------------------------------------------------------------
  getNasList: async () => get('/networking/nas.php'),
  createNas: async (nas) => post('/networking/nas.php', nas),
  updateNas: async (nas) => put('/networking/nas.php', { ...nas, nas_id: toNum(nas.nas_id) }),
  deleteNas: async (nasId) => del('/networking/nas.php', { nas_id: toNum(nasId) }),
  checkNasStatus: async (nasId) => get(`/networking/nas_status.php${nasId ? `?nas_id=${q(nasId)}` : ''}`),

  getIpPools: async (nasId) => get(`/networking/ip_pools.php${nasId ? `?nas_id=${q(nasId)}` : ''}`),
  getIpPoolDetail: async (ippoolId) => get(`/networking/ip_pools.php?ippool_id=${q(ippoolId)}`),
  createIpPool: async (pool) => post('/networking/ip_pools.php', { ...pool, nas_id: toNum(pool.nas_id), partner_ids: (pool.partner_ids || []).map(toNum) }),
  updateIpPool: async (pool) => put('/networking/ip_pools.php', { ...pool, ippool_id: toNum(pool.ippool_id), nas_id: toNum(pool.nas_id) }),
  deleteIpPool: async (ippoolId) => del('/networking/ip_pools.php', { ippool_id: toNum(ippoolId) }),
  addPoolOperator: async (ippoolId, partnerId) => post('/networking/pool_operators.php', { ippool_id: toNum(ippoolId), partner_id: toNum(partnerId) }),
  removePoolOperator: async (ipopid) => del('/networking/pool_operators.php', { ipopid: toNum(ipopid) }),
  // ------------------------------------------------------------------
  // Complaints (tickets) & leads — kept in RADIUS (support/complaints.php, support/leads.php).
  // opId: the operator whose view (admin / super admin); '' = own view.
  // ------------------------------------------------------------------
  complaintsContext: async (opId = '') => get(`/support/complaints.php?context=1${opId ? `&operator_id=${q(opId)}` : ''}`),
  complaintsMeta: async (opId, meta, extra = {}) => {
    const qs = new URLSearchParams({ meta });
    if (opId) qs.set('operator_id', String(opId));
    Object.entries(extra).forEach(([k, v]) => { if (v !== undefined && v !== null && String(v) !== '') qs.set(k, String(v)); });
    return get(`/support/complaints.php?${qs.toString()}`);
  },
  complaintsList: async (opId, { status, page = 0, pageSize = 25 } = {}) => {
    const qs = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
    if (opId) qs.set('operator_id', String(opId));
    if (status) qs.set('status', String(status));
    return get(`/support/complaints.php?${qs.toString()}`);
  },
  // tickets per status (dashboard); the server pages through RADIUS and keeps the result 2 minutes
  complaintsCounts: async (fresh = false, opId = '') => get(`/support/complaints.php?counts=1${fresh ? '&fresh=1' : ''}${opId ? `&operator_id=${q(opId)}` : ''}`),
  complaintTicket: async (opId, id) => get(`/support/complaints.php?id=${q(id)}${opId ? `&operator_id=${q(opId)}` : ''}`),
  customerComplaints: async (internetId) => get(`/support/complaints.php?internet_id=${q(internetId)}`),
  /** action: create | assign | resolve | close | reopen */
  complaintAction: async (opId, action, payload = {}) =>
    post('/support/complaints.php', { ...payload, action, ...(opId ? { operator_id: toNum(opId) } : {}) }),
  leadsContext: async (opId = '') => get(`/support/leads.php?context=1${opId ? `&operator_id=${q(opId)}` : ''}`),
  leadSources: async (opId) => get(`/support/leads.php?meta=sources${opId ? `&operator_id=${q(opId)}` : ''}`),
  leadCustomers: async (opId, search = '') => get(`/support/leads.php?meta=customers&q=${q(search)}${opId ? `&operator_id=${q(opId)}` : ''}`),
  leadsList: async (opId) => get(`/support/leads.php${opId ? `?operator_id=${q(opId)}` : ''}`),
  addLead: async (opId, lead) => post('/support/leads.php', { ...lead, ...(opId ? { operator_id: toNum(opId) } : {}) }),

  // Backups & Google Drive (super admin) — gdrive/gdrive_admin.php
  backupsStatus: async () => get('/gdrive/gdrive_admin.php'),
  /** action: connect | disconnect | retry_failed | backup_now */
  backupsAction: async (action) => post('/gdrive/gdrive_admin.php', { action }),

  // NAS ↔ operators (many-to-many)
  getNasOperators: async (nasId) => get(`/networking/nas_operators.php?nas_id=${q(nasId)}`),
  setNasOperators: async (nasId, partnerIds = []) => put('/networking/nas_operators.php', { nas_id: toNum(nasId), partner_ids: partnerIds.map(toNum) }),
  /**
   * RADIUS auth attempts through one NAS. params: { operator_id, nas_id, customerid, mac,
   * framedipaddress, reason, page (number | 'last'), page_size }. Without nas_id: the NAS (and
   * operators) the caller may pick.
   */
  getNasAuthLogs: async (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v).trim());
    });
    const s = qs.toString();
    return get(`/networking/nas_auth_logs.php${s ? `?${s}` : ''}`);
  },

  // old names, kept so existing callers keep working
  getInternetMacBindings: async (internetId) => OneBssApi.getInternetNetworking(internetId),
  removeInternetMacBinding: async (internetId, bindingId) => OneBssApi.removeInternetNetworking(internetId, bindingId),

  // dates: 'YYYY-MM-DD'
  getInternetAuthLogs: async (internetId) => get(`/internet_auth_logs.php?internet_id=${q(internetId)}`),
  /** Live RADIUS session of an internet account: { online, session } */
  getInternetOnlineSession: async (internetId) => get(`/internet_online_session.php?internet_id=${q(internetId)}`),
  /** Disconnects the account's current RADIUS session. */
  logoutInternetSession: async (internetId) => post('/internet_online_session.php', { internet_id: toNum(internetId), action: 'logout' }),
  // the customer's ONU / router web page (Pioneer observer): is it reachable, and open it
  getDeviceLogin: async (internetId) => get(`/internet_device_login.php?internet_id=${q(internetId)}`),
  openDeviceLogin: async (internetId) => post('/internet_device_login.php', { internet_id: toNum(internetId) }),
  getInternetSessionHistory: async (internetId, startDate, endDate) =>
    get(`/internet_session_history.php?internet_id=${q(internetId)}&start_date=${q(startDate)}&end_date=${q(endDate)}`),

  verifyInternetCustomer: async (internetId) =>
    post('/internet_change_verification.php', { internet_id: toNum(internetId) }),

  // ------------------------------------------------------------------
  // Customer location
  // ------------------------------------------------------------------
  getCustomerLocation: async (mobile) => {
    const m = tenDigits(mobile);
    if (m.length !== 10) return clientError('Invalid mobile number');
    return get(`/customer_location.php?mobile=${q(m)}`);
  },

  saveCustomerLocation: async (mobile, latitude, longitude) => {
    const m = tenDigits(mobile);
    if (m.length !== 10) return clientError('Invalid mobile number');
    return post('/customer_location.php', { mobile: m, latitude: Number(latitude), longitude: Number(longitude) });
  },

  // ------------------------------------------------------------------
  // OLT / NMS
  // ------------------------------------------------------------------
  // sync=true asks the NMS to read the OLT live (slower) instead of its cached copy
  getOnuDetails: async (internetId, sync = false) => {
    const err = requireArg(internetId, 'internet_id');
    if (err) return clientError(err);
    return get(`/olt/internet_get_onu_details.php?internet_id=${q(internetId)}${sync ? '&sync=true' : ''}`);
  },

  getNmsDevices: async (operatorPhone = '') => {
    const p = tenDigits(operatorPhone);
    return get(`/olt/nms_get_devices.php${p ? `?operator_phone=${q(p)}` : ''}`);
  },

  syncNmsDevice: async (deviceId, force = false) => {
    const err = requireArg(deviceId, 'device_id');
    if (err) return clientError(err);
    return post('/olt/nms_device_sync.php', { device_id: toNum(deviceId), force: Boolean(force) });
  },

  getNmsDeviceTerminal: async (deviceId, operatorPhone = '') => {
    const err = requireArg(deviceId, 'device_id');
    if (err) return clientError(err);
    const payload = { device_id: toNum(deviceId) };
    const p = tenDigits(operatorPhone);
    if (p) payload.operator_phone = p;
    return post('/olt/nms_device_terminal.php', payload);
  },

  getNmsDeviceWebUrl: async (deviceId, operatorPhone = '') => {
    const err = requireArg(deviceId, 'device_id');
    if (err) return clientError(err);
    const payload = { device_id: toNum(deviceId) };
    const p = tenDigits(operatorPhone);
    if (p) payload.operator_phone = p;
    return post('/olt/nms_device_web_url.php', payload);
  },

  // ------------------------------------------------------------------
  // Dashboard — partnerId is optional (omit for the caller's own scope).
  // ------------------------------------------------------------------
  getDashboard: async (partnerId) => get(`/dashboard.php${partnerId ? `?partner_id=${q(partnerId)}` : ''}`),

  
  // ------------------------------------------------------------------
  // ONU Inventory — super admin: everything; admins: their tree; operators: their own devices.
  // partnerId: 'all' | '0' (master stock) | a partner_id
  // ------------------------------------------------------------------
  getInventoryStats: async (partnerId) =>
    get(`/inventory/get_inventory_stats.php${partnerId !== undefined && partnerId !== null && partnerId !== 'all' ? `?partner_id=${q(partnerId)}` : ''}`),

  // ------------------------------------------------------------------
  // IPTV auto-renewal monitor (Superadmin)
  // ------------------------------------------------------------------
  getIptvRenewalMonitor: async (params = {}) => {
    const qs = new URLSearchParams();
    if (params.view) qs.set('view', params.view);
    if (params.status !== undefined) qs.set('status', params.status);
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', params.page);
    if (params.limit) qs.set('limit', params.limit);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const s = qs.toString();
    return get(`/iptv_renewal_monitor.php${s ? `?${s}` : ''}`);
  },
  /** One customer (STB): info, recharges with packs, every month and every try. */
  getIptvRenewalCustomer: async (iptvId) => get(`/iptv_renewal_monitor.php?iptv_id=${q(iptvId)}`),
  getIptvRenewalTries: async ({ scheduleId, runId }) =>
    get(`/iptv_renewal_monitor.php?${scheduleId ? `schedule_id=${q(scheduleId)}` : `run_id=${q(runId)}`}`),
  iptvRenewalAction: async (action, id) => post('/iptv_renewal_monitor.php', { action, id }),
  // Internet Auto-Renewals: packages booked for the expiry (internet_renewals.php)
  getInternetRenewals: async (params = {}) => {
    const qs = new URLSearchParams();
    ['status', 'q', 'page', 'limit'].forEach((k) => { if (params[k] !== undefined && params[k] !== '') qs.set(k, params[k]); });
    const s = qs.toString();
    return get(`/internet_renewals.php${s ? `?${s}` : ''}`);
  },
  internetRenewalAction: async (action, id, extra = {}) => post('/internet_renewals.php', { action, id: toNum(id), ...extra }),
  // Operator Usage (operator_usage.php) and recharges below the RADIUS price (price_alerts.php)
  getOperatorUsage: async (params = {}) => {
    const qs = new URLSearchParams();
    ['partner_id', 'usage', 'q', 'page', 'limit'].forEach((k) => { if (params[k] !== undefined && params[k] !== '' && params[k] !== null) qs.set(k, params[k]); });
    const s = qs.toString();
    return get(`/operator_usage.php${s ? `?${s}` : ''}`);
  },
  getPriceAlerts: async (params = {}) => {
    const qs = new URLSearchParams();
    ['days', 'q', 'page', 'limit'].forEach((k) => { if (params[k] !== undefined && params[k] !== '') qs.set(k, params[k]); });
    const s = qs.toString();
    return get(`/price_alerts.php${s ? `?${s}` : ''}`);
  },

  // ------------------------------------------------------------------
  // PayU wallet top-up (pg/). The server makes the order and the hash; the
  // wallet is credited only after the server confirms the payment with PayU.
  // ------------------------------------------------------------------
  // walletType: the wallet that gets the money ('Internet' | 'IPTV' | 'OTT'; '' = the only wallet)
  payuInitiate: async (amount, remark = '', walletType = '') => {
    const amt = Number(amount);
    if (!(amt > 0)) return clientError('Enter an amount greater than 0.');
    return post('/pg/payu_initiate.php', { amount: amt, remark: String(remark || '').trim(), ...(walletType ? { wallet_type: walletType } : {}) });
  },
  /** One payment; check=true asks PayU now if it isn't final yet (and credits once if paid). */
  payuPayment: async (txnid, check = true) =>
    get(`/pg/payu_payments.php?txnid=${q(txnid)}${check ? '&check=1' : ''}`),
  payuPayments: async (params = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', params.page);
    if (params.limit) qs.set('limit', params.limit);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const s = qs.toString();
    return get(`/pg/payu_payments.php${s ? `?${s}` : ''}`);
  },
  payuRecheck: async (txnid) => post('/pg/payu_payments.php', { action: 'recheck', txnid }),

  // ------------------------------------------------------------------
  // Razorpay wallet top-up (pg/razorpay/). Same money rules as PayU: the server creates the
  // order and credits only after Razorpay itself confirms the payment for that order.
  // ------------------------------------------------------------------
  razorpayInitiate: async (amount, remark = '', walletType = '') => {
    const amt = Number(amount);
    if (!(amt > 0)) return clientError('Enter an amount greater than 0.');
    return post('/pg/razorpay/razorpay_initiate.php', { amount: amt, remark: String(remark || '').trim(), ...(walletType ? { wallet_type: walletType } : {}) });
  },
  /** One payment; check=true asks Razorpay now if it isn't final yet (and credits once if paid). */
  razorpayPayment: async (txnid, check = true, payData = null) => {
    let url = `/pg/razorpay/razorpay_payments.php?txnid=${q(txnid)}${check ? '&check=1' : ''}`;
    if (payData?.razorpay_payment_id) url += `&payment_id=${q(payData.razorpay_payment_id)}`;
    if (payData?.razorpay_signature) url += `&signature=${q(payData.razorpay_signature)}`;
    return get(url);
  },
  razorpayPayments: async (params = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', params.page);
    if (params.limit) qs.set('limit', params.limit);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const s = qs.toString();
    return get(`/pg/razorpay/razorpay_payments.php${s ? `?${s}` : ''}`);
  },
  // Provider wallet sync (super admin): separate Internet / IPTV wallet money copied to the RADIUS /
  // IPTV provider wallets. params: { status: open|failed|pending|success|resolved|all, partner_id, q, page, limit }
  getProviderWalletSync: async (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const s = qs.toString();
    return get(`/wallet_provider_sync.php${s ? `?${s}` : ''}`);
  },
  retryProviderWalletSync: async (id) => post('/wallet_provider_sync.php', { action: 'retry', id: toNum(id) }),
  resolveProviderWalletSync: async (id, note) => post('/wallet_provider_sync.php', { action: 'resolve', id: toNum(id), note }),

  razorpayRecheck: async (txnid) => post('/pg/razorpay/razorpay_payments.php', { action: 'recheck', txnid }),

  // ------------------------------------------------------------------
  // HDFC SmartGateway wallet top-up (pg/hdfc/).
  // ------------------------------------------------------------------
  hdfcInitiate: async (amount, remark = '', walletType = '') => {
    const amt = Number(amount);
    if (!(amt > 0)) return clientError('Enter an amount greater than 0.');
    return post('/pg/hdfc_initiate.php', { amount: amt, remark: String(remark || '').trim(), ...(walletType ? { wallet_type: walletType } : {}) });
  },
  /** One payment; check=true asks HDFC now if it isn't final yet (and credits once if paid). */
  hdfcPayment: async (txnid, check = true) =>
    get(`/pg/hdfc_payments.php?txnid=${q(txnid)}${check ? '&check=1' : ''}`),
  hdfcPayments: async (params = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', params.page);
    if (params.limit) qs.set('limit', params.limit);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const s = qs.toString();
    return get(`/pg/hdfc_payments.php${s ? `?${s}` : ''}`);
  },
  hdfcRecheck: async (txnid) => post('/pg/hdfc_payments.php', { action: 'recheck', txnid }),

  // ------------------------------------------------------------------
  // Easebuzz Split Payments Link wallet top-up (pg/easebuzz/).
  // ------------------------------------------------------------------
  easebuzzInitiate: async (amount, remark = '', walletType = '', extra = {}) => {
    const amt = Number(amount);
    if (!(amt > 0)) return clientError('Enter an amount greater than 0.');
    return post('/pg/easebuzz_initiate.php', {
      amount: amt,
      remark: String(remark || '').trim(),
      ...(walletType ? { wallet_type: walletType } : {}),
      ...(extra || {}),
    });
  },
  easebuzzPayment: async (txnid, check = true) =>
    get(`/pg/easebuzz_payments.php?txnid=${q(txnid)}${check ? '&check=1' : ''}`),
  easebuzzPayments: async (params = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', params.page);
    if (params.limit) qs.set('limit', params.limit);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const s = qs.toString();
    return get(`/pg/easebuzz_payments.php${s ? `?${s}` : ''}`);
  },
  easebuzzRecheck: async (txnid) => post('/pg/easebuzz_payments.php', { action: 'recheck', txnid }),
  getInventoryVendorsAndModels: async () => get('/inventory/get_vendors_models.php'),

  // Master stock (super admin): catalog products -> vendors -> models, the office staff who receive
  // consignments, and inward consignments (each ONU belongs to one: onu.batch_id).
  getInventoryMeta: async () => get('/inventory/get_inventory_meta.php'),
  // { action: 'add_product' | 'add_vendor' | 'add_model' | 'add_staff', ...fields }
  manageInventoryCatalog: async (payload) => post('/inventory/manage_catalog.php', payload),
  getInwardShipments: async (params = {}) => {
    const qs = new URLSearchParams();
    ['product_id', 'vendor_id', 'model_id', 'search', 'limit'].forEach((k) => {
      if (params[k]) qs.set(k, params[k]);
    });
    if (params.offset !== undefined) qs.set('offset', params.offset);
    const s = qs.toString();
    return get(`/inventory/inward_stock.php${s ? `?${s}` : ''}`);
  },
  createInwardShipment: async (payload) => post('/inventory/inward_stock.php', payload),
  // { batch_id, devices: [{ serial_no, mac_address }] } -> { inserted: [...], errors: [...] }
  bulkInwardOnus: async (payload) => post('/inventory/bulk_inward_onus.php', payload),

  getInventoryOnus: async (params = {}) => {
    const qs = new URLSearchParams();
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.partner_id !== undefined && params.partner_id !== null && params.partner_id !== 'all') qs.set('partner_id', params.partner_id);
    if (params.vendor_id) qs.set('vendor_id', params.vendor_id);
    if (params.model_id) qs.set('model_id', params.model_id);
    if (params.batch_id) qs.set('batch_id', params.batch_id);
    if (params.type && params.type !== 'all') qs.set('type', params.type);
    if (params.search) qs.set('search', params.search);
    if (params.limit) qs.set('limit', params.limit);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.offset !== undefined) qs.set('offset', params.offset);
    const queryStr = qs.toString();
    return get(`/inventory/get_onus.php${queryStr ? `?${queryStr}` : ''}`);
  },

  // Partners ONUs can be assigned to (super admin: all; admin: itself + below; operator: none)
  getInventoryAssignablePartners: async () => get('/inventory/get_assignable_partners.php'),

  // Move ONUs to a partner; partnerId 0 / 'unassigned' = back to master stock
  assignInventoryOnu: async (onuIds, partnerId, notes = '', extra = {}) =>
    post('/inventory/assign_onu.php', {
      onu_ids: Array.isArray(onuIds) ? onuIds : [onuIds],
      partner_id: partnerId === 0 || partnerId === '0' || partnerId === 'unassigned' ? null : partnerId,
      notes,
      ...(extra || {}),
    }),

  addInventoryOnu: async (payload) => post('/inventory/add_onu.php', payload),

  addInventoryVendor: async (payload) => post('/inventory/add_vendor.php', payload),

  addInventoryModel: async (payload) => post('/inventory/add_model.php', payload),

  updateInventoryOnu: async (id, fields) => post(`/inventory/update_onu.php?id=${id}`, fields),

  deleteInventoryOnu: async (id) => post(`/inventory/delete_onu.php?id=${id}`, {}),

  getInventoryStockRequests: async (status = '') =>
    get(`/inventory/stock_requests.php${status ? `?status=${q(status)}` : ''}`),

  createInventoryStockRequest: async (payload) =>
    post('/inventory/stock_requests.php', { action: 'create', ...payload }),

  updateInventoryStockRequest: async (id, status, adminNotes = '') =>
    post('/inventory/stock_requests.php', { action: 'update_status', id, status, admin_notes: adminNotes }),

  // ------------------------------------------------------------------
  // DHCP Devices (super admin)
  // ------------------------------------------------------------------
  getDhcpClients: async (sync = 1) => get(`/dhcp_devices/dhcp_clients.php?sync=${sync ? 1 : 0}`),

  grantDhcpDeviceAccess: async (id) => {
    const err = requireArg(id, 'id');
    if (err) return clientError(err);
    return post('/dhcp_devices/dhcp_access_grant.php', { id: toNum(id) });
  },
};

