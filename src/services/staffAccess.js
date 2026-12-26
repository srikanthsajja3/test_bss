// Staff logins (office_staff): the app shows a staff member only what their role allows.
// The server checks the same permissions on every request (staff_permissions.php) — this file
// only hides pages and buttons that would be refused anyway.
//
// user.staff = { staff_id, staff_name, role_name, permissions: { "<key>": ["view","add",...] | ["allow"] } }
// A partner login (no user.staff) can do everything its partner role allows: can() is always true.

export const isStaffUser = (user) => !!(user && user.staff && user.staff.staff_id);

/** can(user, 'internet.recharge') / can(user, 'partners.list', 'add') */
export const can = (user, key, action = 'allow') => {
  if (!isStaffUser(user)) return true;
  const acts = (user.staff.permissions || {})[key];
  return Array.isArray(acts) && acts.includes(action);
};

export const canAny = (user, pairs) => pairs.some(([k, a]) => can(user, k, a || 'allow'));

// Partners › Bulk Operations: one switch per button (card id -> permission key)
export const BULK_PERMS = {
  internet: 'bulk.internet_customers',
  iptv: 'bulk.iptv_customers',
  ott: 'bulk.ott_customers',
  branches: 'bulk.branches',
  set_kyc: 'bulk.kyc',
  set_pg: ['pg.assign', 'edit'], // gateway accounts per wallet (plan syncs moved to the Packages page)
  set_aadhaar: 'bulk.aadhaar_recharge',
  set_profile: 'bulk.profile_edit',
  keys: 'bulk.radius_keys',
};
const bulkPair = (v) => (Array.isArray(v) ? v : [v, 'allow']);
export const canBulk = (user, cardId) => !!BULK_PERMS[cardId] && can(user, ...bulkPair(BULK_PERMS[cardId]));
export const canAnyBulk = (user) => Object.keys(BULK_PERMS).some((id) => canBulk(user, id));

/**
 * 'search' for staff whose role has "Search By Username" (internet.search_only): a page with only
 * a search bar — this account's customers by full mobile / email / username or 3+ letters of the
 * name; view details and reset MAC only (the server enforces it: staff_customer_scope.php).
 * 'all' for everyone else.
 */
export const staffCustomerScope = (user) => {
  if (!isStaffUser(user)) return 'all';
  const perm = (user.staff.permissions || {})['internet.search_only'];
  return user.staff.customer_scope === 'search' || (Array.isArray(perm) && perm.includes('allow')) ? 'search' : 'all';
};
export const isLimitedStaff = (user) => staffCustomerScope(user) !== 'all';

// sidebar pages -> what a staff member needs to open them
const TAB_NEEDS = {
  dashboard: [['dashboard.view', 'allow']],
  customer_wallet: [['customer_wallet.view', 'view']],
  customers: [['internet.customers', 'view']],
  subscribers: [['internet.customers', 'view'], ['iptv.customers', 'view'], ['ott.customers', 'view']], // the sidebar group
  iptv_customers: [['iptv.customers', 'view']],
  ott_customers: [['ott.customers', 'view']],
  combo_customers: [['internet.customers', 'view']],
  partners: [...Object.values(BULK_PERMS).map(bulkPair), ['partners.list', 'view'], ['partners.wallet_credit', 'allow'], ['partners.wallet_debit', 'allow'], ['partners.wallet_type', 'allow'], ['partners.plans', 'allow'], ['partners.branches', 'allow'], ['partners.kyc', 'allow'], ['pg.assign', 'view'], ['partners.operator_create', 'allow'], ['partners.review', 'allow']],
  transactions: [['wallet.view', 'allow']],
  txn_margins: [['wallet.view', 'allow']],
  txn_all: [['wallet.view', 'allow']],
  txn_statement: [['wallet.view', 'allow']],
  plan_margins: [['packages.internet', 'view'], ['packages.iptv', 'view'], ['packages.ott', 'view'], ['packages.combo', 'view']],
  packages_internet: [['packages.internet', 'view']],
  packages_iptv: [['packages.iptv', 'view']],
  packages_ott: [['packages.ott', 'view']],
  packages_combo: [['packages.combo', 'view']],
  inventory: [['inventory.devices', 'view'], ['inventory.inward', 'view'], ['inventory.catalog', 'view']],
  inventory_inward: [['inventory.inward', 'view']],
  inventory_devices: [['inventory.devices', 'view']],
  inventory_catalog: [['inventory.catalog', 'view']],
  wallet: [['wallet.view', 'allow']],
  networking: [['networking.nas', 'view'], ['networking.ip_pools', 'view'], ['networking.auth_logs', 'allow'], ['nms.dashboard', 'allow'], ['nms.devices', 'view'], ['nms.onus', 'view'], ['nms.alerts', 'view'], ['nms.events', 'view'], ['nms.netwatch', 'view']], // Networking is in the super admin's menu only
  auth_logs: [['networking.auth_logs', 'allow']],
  complaints: [['support.complaints', 'view']],
  backups: [['system.backups', 'view']],
  leads: [['support.leads', 'view']],
  nas: [['networking.nas', 'view']],
  nms: [['nms.dashboard', 'allow'], ['nms.devices', 'view'], ['nms.assign', 'allow'], ['nms.onus', 'view'], ['nms.alerts', 'view'], ['nms.events', 'view'], ['nms.netwatch', 'view']],
  ip_pools: [['networking.ip_pools', 'view']],
  dhcp_devices: [['networking.dhcp', 'view']],
  iptv_renewals: [['iptv.renewals', 'view']],
  internet_renewals: [['internet.customers', 'view']],
  operator_usage: [['partners.usage', 'allow']],
  payment_gateways: [['pg.accounts', 'view'], ['pg.assign', 'view']],
  payu_payments: [['payments.razorpay', 'view'], ['payments.payu', 'view'], ['payments.hdfc', 'view'], ['payments.easebuzz', 'view'], ['partners.provider_sync', 'view']],
  pay_razorpay: [['payments.razorpay', 'view']],
  pay_payu: [['payments.payu', 'view']],
  pay_hdfc: [['payments.hdfc', 'view']],
  pay_easebuzz: [['payments.easebuzz', 'view']],
  pay_sync: [['partners.provider_sync', 'view']],
  staff: [['staff.users', 'view'], ['staff.roles', 'view']],
};

const isSuperRole = (user) => String(user?.role || '').toLowerCase().replace(/[\s_-]/g, '') === 'superadmin';
// pages only the super admin (and its staff) may open
const SUPER_ONLY_TABS = ['login_domains', 'auth_logs', 'updates', 'customer_wallet'];

export const tabAllowed = (user, tab) => {
  if (SUPER_ONLY_TABS.includes(tab) && !isSuperRole(user)) return false;
  if (!isStaffUser(user)) return true;
  if (tab === 'attendance') return true;
  if (tab === 'activity') return !isLimitedStaff(user); // everyone sees their own activity (not technicians)
  const need = TAB_NEEDS[tab];
  return need ? canAny(user, need) : false;
};

const TAB_ORDER = ['dashboard', 'customers', 'iptv_customers', 'ott_customers', 'combo_customers', 'partners', 'plan_margins', 'wallet', 'transactions', 'inventory', 'inventory_inward', 'inventory_devices', 'inventory_catalog', 'complaints', 'leads', 'nas', 'auth_logs', 'dhcp_devices', 'internet_renewals', 'iptv_renewals', 'operator_usage', 'payu_payments', 'payment_gateways', 'backups', 'staff', 'attendance', 'activity'];

/**
 * The Inventory page to open: the super admin (and super admin staff) gets Inward Stock,
 * Devices Stock or Vendors & Models — the first one their role allows; everyone else has
 * only their own devices.
 */
export const inventoryHome = (user, isSuper) => {
  if (!isSuper) return 'inventory_devices';
  return ['inventory_inward', 'inventory_devices', 'inventory_catalog'].find((t) => tabAllowed(user, t)) || 'inventory_devices';
};

/** The first Packages page (internet / iptv / ott / combo) this login may open. */
export const packagesHome = (user) => ['packages_internet', 'packages_iptv', 'packages_ott', 'packages_combo'].find((t) => tabAllowed(user, t)) || 'packages_internet';

/** Where a staff member lands (null = nothing allowed). */
export const firstAllowedTab = (user) => TAB_ORDER.find((t) => tabAllowed(user, t)) || null;

/** The Subscribers page of a staff member without Internet access opens on IPTV / OTT instead. */
export const customersTabFor = (user) => {
  if (can(user, 'internet.customers', 'view')) return 'customers';
  if (can(user, 'iptv.customers', 'view')) return 'iptv_customers';
  if (can(user, 'ott.customers', 'view')) return 'ott_customers';
  return 'customers';
};
