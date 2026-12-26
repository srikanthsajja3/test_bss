import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Platform } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../constants/theme';
import { isSuperAdmin } from './internet/shared';
import { isStaffUser, tabAllowed, customersTabFor, inventoryHome, packagesHome } from '../services/staffAccess';
import { decodeJwt } from '../services/oneBssApi';
import { ChangePasswordModal } from './ChangePasswordModal';

// Networking group (super admin): NAS and IP Pools pages
const NETWORKING_TABS = ['nas', 'ip_pools', 'nms', 'auth_logs'];

// Packages group: Internet, IPTV, OTT, Combo (which packages each partner gets + margins)
const PACKAGE_TABS = ['plan_margins', 'packages_internet', 'packages_iptv', 'packages_ott', 'packages_combo'];
const PACKAGE_SUBS = [
  { id: 'packages_internet', label: 'Internet', icon: 'wifi', color: '#0284c7' },
  { id: 'packages_iptv', label: 'IPTV', icon: 'tv', color: '#7c3aed' },
  { id: 'packages_ott', label: 'OTT', icon: 'play-circle', color: '#0ea5e9' },
  { id: 'packages_combo', label: 'Combo', icon: 'layers', color: '#db2777' },
];

// Transactions group: Renewals, Distributor Shares (admin levels), All transactions, Partner statements
const TXN_TABS = ['transactions', 'txn_margins', 'txn_all', 'txn_statement'];
const txnSubs = (isOperator) => [
  { id: 'transactions', label: 'Renewals', icon: 'refresh-cw' },
  ...(isOperator ? [] : [{ id: 'txn_margins', label: 'Distributor Shares', icon: 'percent' }]),
  { id: 'txn_all', label: 'All transactions', icon: 'list' },
  { id: 'txn_statement', label: isOperator ? 'Wallet statement' : 'Partner statements', icon: 'file-text' },
];

// Online Payments group (super admin): one sub-page per gateway + Provider Wallet Sync
const PAY_SUBS = [
  { id: 'pay_razorpay', label: 'Razorpay', icon: 'shield', color: '#0284c7' },
  { id: 'pay_payu', label: 'PayU', icon: 'credit-card', color: '#059669' },
  { id: 'pay_hdfc', label: 'HDFC', icon: 'shield', color: '#1d4ed8' },
  { id: 'pay_easebuzz', label: 'Easebuzz', icon: 'credit-card', color: '#7c3aed' },
  { id: 'pay_sync', label: 'Partner Wallet Sync', icon: 'repeat', color: '#0f172a' },
];
const PAY_TABS = ['payu_payments', ...PAY_SUBS.map((x) => x.id)];

// Inventory group: Inward Stock, Devices Stock, Vendors & Models
const INVENTORY_TABS = [
  'inventory',
  'inventory_inward',
  'inventory_devices',
  'inventory_catalog',
];

// groups opened in the menu: kept for the whole visit (the phone drawer is made again every time
// it opens), gone after a page reload
let OPEN_GROUPS = new Set();

// inDrawer: the phone menu - a group's option only opens / closes its sub-pages (a sub-page
// is what opens a page and closes the drawer)
export const Sidebar = ({ activeTab, onSelectTab, user, onLogout, isCollapsed, onToggleCollapse, onMouseEnter, onMouseLeave, inDrawer = false }) => {
  const [pwOpen, setPwOpen] = React.useState(false);
  const isOperator = user?.role === 'operator';
  const isSuper = isSuperAdmin(user);
  // a Super Distributor (admin directly under the super admin); older sessions: read the token
  // company name: the saved user, else the login token (it carries company_name)
  const companyName = user?.company_name || decodeJwt(user?.token || '')?.company_name || '';
  const isTopAdmin = user?.role === 'admin' && !!(user?.is_top ?? decodeJwt(user?.token || '')?.is_top);
  const allItems = isOperator
    ? [
        { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
        { id: 'customers', label: 'Subscribers', icon: 'users' },
        // the packages given to the operator and what it pays (read-only)
        { id: 'packages', label: 'Packages', icon: 'package' },
        // internet packages booked for the expiry (Renewal with another package)
        { id: 'internet_renewals', label: 'Internet Auto-Renewals', icon: 'calendar' },
        { id: 'inventory', label: 'Inventory', icon: 'box' },
        { id: 'wallet', label: 'Wallet', icon: 'credit-card' },
        { id: 'transactions', label: 'Transactions', icon: 'list' },
        { id: 'complaints', label: 'Complaints', icon: 'alert-circle' },
        { id: 'leads', label: 'Leads', icon: 'user-plus' },
        { id: 'staff', label: 'Staff & Roles', icon: 'user-check' },
        { id: 'attendance', label: 'Attendance', icon: 'check-square' },
        { id: 'activity', label: 'Activity Log', icon: 'clock' },
      ]
    : [
        { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
        { id: 'customers', label: 'Subscribers', icon: 'users' },
        { id: 'partners', label: 'Partners', icon: 'briefcase' },
        // onboarded operators: do they use BSS (logins, recharges, wallet); below-RADIUS-price log
        { id: 'operator_usage', label: 'Operator Usage', icon: 'activity' },
        { id: 'packages', label: 'Packages', icon: 'package' },
        // every wallet entry and recharge of this login and everyone below it
        { id: 'transactions', label: 'Transactions', icon: 'list' },
        ...(isSuper ? [{ id: 'networking', label: 'Networking', icon: 'share-2' }] : []),
        { id: 'complaints', label: 'Complaints', icon: 'alert-circle' },
        { id: 'leads', label: 'Leads', icon: 'user-plus' },
        { id: 'inventory', label: 'Inventory', icon: 'box' },
        ...(isSuper ? [{ id: 'dhcp_devices', label: 'DHCP-devices', icon: 'server' }] : []),
        // Auto Renewals: Internet and IPTV under one option (the super admin has both)
        ...(isSuper ? [{ id: 'auto_renewals', label: 'Auto Renewals', icon: 'calendar' }] : [{ id: 'internet_renewals', label: 'Internet Auto-Renewals', icon: 'calendar' }]),
        ...(isSuper ? [{ id: 'payu_payments', label: 'Online Payments', icon: 'credit-card' }] : []),
        // money of each recharge after the margins until it reaches the provider (super admin only)
        ...(isSuper ? [{ id: 'customer_wallet', label: 'Customer Wallet', icon: 'archive' }] : []),
        // a Super Distributor: IPTV grace days for Refresh / Retrack
        ...(isTopAdmin ? [{ id: 'iptv_settings', label: 'IPTV Grace Days', icon: 'sliders' }] : []),
        // gateway accounts: the super admin and Super Distributors (is_top in the login token)
        ...(isSuper || isTopAdmin ? [{ id: 'payment_gateways', label: 'Payment Gateways', icon: 'key' }] : []),
        { id: 'staff', label: 'Staff & Roles', icon: 'user-check' },
        { id: 'attendance', label: 'Attendance', icon: 'check-square' },
        { id: 'activity', label: 'Activity Log', icon: 'clock' },
        ...(isSuper ? [{ id: 'backups', label: 'Backups', icon: 'database' }] : []),
        ...(isSuper ? [{ id: 'login_domains', label: 'Login Domains', icon: 'globe' }] : []),
        // changes / fixes the client asks for: documents, status, dates
        ...(isSuper ? [{ id: 'updates', label: 'Updates', icon: 'git-pull-request' }] : []),
      ];
  // a staff login sees only the pages its role allows
  const menuItems = allItems.filter((it) => (it.id === 'auto_renewals'
    ? tabAllowed(user, 'internet_renewals') || tabAllowed(user, 'iptv_renewals')
    : tabAllowed(user, it.id === 'customers' ? 'subscribers' : it.id === 'packages' ? 'plan_margins' : it.id)));
  const renewalSubs = [
    { id: 'internet_renewals', label: 'Internet', icon: 'wifi' },
    { id: 'iptv_renewals', label: 'IPTV', icon: 'tv' },
  ].filter((sub) => tabAllowed(user, sub.id));
  // Networking opens the first of its pages this login may see
  const networkingSubs = [
    { id: 'nas', label: 'NAS', icon: 'server' },
    { id: 'ip_pools', label: 'IP Pools', icon: 'layers' },
    // NMS: OLTs / switches, ONUs, alerts, netwatch (super admin)
    ...(isSuper ? [{ id: 'nms', label: 'NMS', icon: 'cpu' }] : []),
    // Auth Logs: super admin (and super admin staff with "Auth logs by NAS") only
    ...(isSuper ? [{ id: 'auth_logs', label: 'Auth Logs', icon: 'log-in' }] : []),
  ].filter((sub) => tabAllowed(user, sub.id));
  const networkingHome = networkingSubs[0]?.id || 'nas';
  const staff = isStaffUser(user) ? user.staff : null;
  // groups with sub-pages: closed until their option is clicked; they stay open till it is
  // clicked again or the page is reloaded (not remembered)
  const [openGroups, setOpenGroupsState] = React.useState(() => new Set(OPEN_GROUPS));
  const setOpenGroups = (fn) => setOpenGroupsState((prev) => {
    const n = typeof fn === 'function' ? fn(prev) : fn;
    OPEN_GROUPS = new Set(n);
    return n;
  });
  const GROUPS = ['packages', 'transactions', 'networking', 'customers', 'inventory', 'auto_renewals', 'payu_payments'];
  const paySubs = PAY_SUBS.filter((sub) => tabAllowed(user, sub.id));

  return (
    <View 
      style={[styles.sidebarContainer, Platform.OS === 'web' && { maxHeight: '100vh' }, isCollapsed && styles.sidebarCollapsed]}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {/* Brand Logo & Collapse Toggle */}
      <View style={[styles.logoSection, isCollapsed && styles.logoSectionCollapsed]}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <MaterialCommunityIcons name="shield-check-outline" size={26} color={COLORS.primary} />
          {!isCollapsed && (
            <View style={{ marginLeft: 8 }}>
              <Text style={styles.logoText}>OneBSS</Text>
            </View>
          )}
        </View>

        <TouchableOpacity style={styles.collapseToggleBtn} onPress={onToggleCollapse}>
          <Feather name={isCollapsed ? 'chevron-right' : 'chevron-left'} size={18} color={COLORS.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Navigation Links (scroll on their own; logo and user badge stay put) */}
      {/* scrollbar always visible: users without a mouse wheel drag it */}
      <ScrollView style={styles.menuScroll} contentContainerStyle={styles.menuList} showsVerticalScrollIndicator dataSet={{ sidebarMenu: '1' }}>
        {menuItems.map((item) => {
          const isActive = item.id === 'customers'
            ? (activeTab === 'customers' || activeTab === 'iptv_customers' || activeTab === 'ott_customers' || activeTab === 'combo_customers')
            : item.id === 'networking'
              ? NETWORKING_TABS.includes(activeTab)
              : item.id === 'inventory'
                ? INVENTORY_TABS.includes(activeTab)
                : item.id === 'packages'
                  ? PACKAGE_TABS.includes(activeTab)
                  : item.id === 'transactions'
                    ? TXN_TABS.includes(activeTab)
                    : item.id === 'auto_renewals'
                      ? ['internet_renewals', 'iptv_renewals'].includes(activeTab)
                      : item.id === 'payu_payments'
                        ? PAY_TABS.includes(activeTab)
                        : activeTab === item.id;
          return (
            <React.Fragment key={item.id}>
              <TouchableOpacity
                style={[
                  styles.menuItem,
                  isCollapsed && styles.menuItemCollapsed,
                  isActive && styles.menuItemActive,
                ]}
                onPress={() => {
                  if (GROUPS.includes(item.id) && isCollapsed) {
                    // the narrow menu (tablets): widen it and show the group's sub-pages
                    if (onMouseEnter) onMouseEnter();
                    setOpenGroups((prev) => new Set(prev).add(item.id));
                    return;
                  }
                  const isGroup = GROUPS.includes(item.id) && !isCollapsed;
                  if (isGroup && inDrawer) {
                    // phone menu: open / close the sub-pages only
                    setOpenGroups((prev) => { const n = new Set(prev); if (n.has(item.id)) n.delete(item.id); else n.add(item.id); return n; });
                    return;
                  }
                  if (isGroup && openGroups.has(item.id)) {
                    // open: clicking it again only closes its sub-pages
                    setOpenGroups((prev) => { const n = new Set(prev); n.delete(item.id); return n; });
                    return;
                  }
                  if (isGroup) setOpenGroups((prev) => new Set(prev).add(item.id));
                  onSelectTab(
                  item.id === 'networking'
                    ? networkingHome
                    : item.id === 'customers'
                      ? customersTabFor(user)
                      : item.id === 'inventory'
                        ? inventoryHome(user, isSuper)
                        : item.id === 'packages'
                          ? packagesHome(user)
                          : item.id === 'auto_renewals'
                            ? (renewalSubs[0] ? renewalSubs[0].id : 'internet_renewals')
                            : item.id === 'payu_payments'
                              ? (paySubs[0] ? paySubs[0].id : 'payu_payments')
                              : item.id
                  );
                }}
                title={item.label}
              >
                <Feather
                  name={item.icon}
                  size={18}
                  color={isActive ? '#ffffff' : COLORS.textMuted}
                />
                {!isCollapsed && (
                  <Text style={[styles.menuText, isActive && styles.menuTextActive]}>
                    {item.label}
                  </Text>
                )}
                {!isCollapsed && GROUPS.includes(item.id) ? (
                  <Feather name={openGroups.has(item.id) ? 'chevron-up' : 'chevron-down'} size={15} color={isActive ? '#ffffff' : COLORS.textMuted} style={{ marginLeft: 'auto' }} />
                ) : null}
              </TouchableOpacity>

              {item.id === 'packages' && !isCollapsed && openGroups.has('packages') && (
                <View style={styles.treeContainer}>
                  {PACKAGE_SUBS.filter((sub) => tabAllowed(user, sub.id)).map((sub) => {
                    const on = activeTab === sub.id || (sub.id === 'packages_internet' && activeTab === 'plan_margins');
                    return (
                      <TouchableOpacity
                        key={sub.id}
                        style={[styles.treeSubItem, on && { backgroundColor: `${sub.color}14` }]}
                        onPress={() => onSelectTab(sub.id)}
                      >
                        <Feather name={sub.icon} size={13} color={on ? sub.color : COLORS.textMuted} />
                        <Text style={[styles.treeSubText, on && { color: sub.color, fontWeight: '700' }]}>{sub.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {item.id === 'auto_renewals' && !isCollapsed && openGroups.has('auto_renewals') && (
                <View style={styles.treeContainer}>
                  {renewalSubs.map((sub) => {
                    const on = activeTab === sub.id;
                    return (
                      <TouchableOpacity
                        key={sub.id}
                        style={[styles.treeSubItem, on && { backgroundColor: '#0f766e14' }]}
                        onPress={() => onSelectTab(sub.id)}
                      >
                        <Feather name={sub.icon} size={13} color={on ? '#0f766e' : COLORS.textMuted} />
                        <Text style={[styles.treeSubText, on && { color: '#0f766e', fontWeight: '700' }]}>{sub.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {item.id === 'payu_payments' && !isCollapsed && openGroups.has('payu_payments') && (
                <View style={styles.treeContainer}>
                  {paySubs.map((sub) => {
                    const on = activeTab === sub.id;
                    return (
                      <TouchableOpacity
                        key={sub.id}
                        style={[styles.treeSubItem, on && { backgroundColor: `${sub.color}14` }]}
                        onPress={() => onSelectTab(sub.id)}
                      >
                        <Feather name={sub.icon} size={13} color={on ? sub.color : COLORS.textMuted} />
                        <Text style={[styles.treeSubText, on && { color: sub.color, fontWeight: '700' }]}>{sub.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {item.id === 'transactions' && !isCollapsed && openGroups.has('transactions') && (
                <View style={styles.treeContainer}>
                  {txnSubs(isOperator).filter((sub) => tabAllowed(user, sub.id)).map((sub) => {
                    const on = activeTab === sub.id;
                    return (
                      <TouchableOpacity
                        key={sub.id}
                        style={[styles.treeSubItem, on && { backgroundColor: '#0f766e14' }]}
                        onPress={() => onSelectTab(sub.id)}
                      >
                        <Feather name={sub.icon} size={13} color={on ? '#0f766e' : COLORS.textMuted} />
                        <Text style={[styles.treeSubText, on && { color: '#0f766e', fontWeight: '700' }]}>{sub.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {item.id === 'networking' && !isCollapsed && openGroups.has('networking') && (
                <View style={styles.treeContainer}>
                  {networkingSubs.map((sub) => {
                    const on = activeTab === sub.id;
                    return (
                      <TouchableOpacity
                        key={sub.id}
                        style={[styles.treeSubItem, on && styles.treeSubItemActiveNetworking]}
                        onPress={() => onSelectTab(sub.id)}
                      >
                        <Feather name={sub.icon} size={13} color={on ? '#4f46e5' : COLORS.textMuted} />
                        <Text style={[styles.treeSubText, on && styles.treeSubTextActiveNetworking]}>{sub.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {item.id === 'customers' && !isCollapsed && openGroups.has('customers') && (
                <View style={styles.treeContainer}>
                  {/* Tree branch 1: Network Users (Regular) */}
                  {tabAllowed(user, 'customers') ? (
                  <TouchableOpacity
                    style={[
                      styles.treeSubItem,
                      activeTab === 'customers' && styles.treeSubItemActiveBroadband,
                    ]}
                    onPress={() => onSelectTab('customers')}
                  >
                    <Feather
                      name="wifi"
                      size={13}
                      color={activeTab === 'customers' ? '#2563eb' : COLORS.textMuted}
                    />
                    <Text
                      style={[
                        styles.treeSubText,
                        activeTab === 'customers' && styles.treeSubTextActiveBroadband,
                      ]}
                    >
                      Internet Users
                    </Text>
                  </TouchableOpacity>
                  ) : null}

                  {/* Tree branch 2: IPTV Users (STB) */}
                  {tabAllowed(user, 'iptv_customers') ? (
                  <TouchableOpacity
                    style={[
                      styles.treeSubItem,
                      activeTab === 'iptv_customers' && styles.treeSubItemActiveIPTV,
                    ]}
                    onPress={() => onSelectTab('iptv_customers')}
                  >
                    <Feather
                      name="tv"
                      size={13}
                      color={activeTab === 'iptv_customers' ? '#8b5cf6' : COLORS.textMuted}
                    />
                    <Text
                      style={[
                        styles.treeSubText,
                        activeTab === 'iptv_customers' && styles.treeSubTextActiveIPTV,
                      ]}
                    >
                      IPTV Users
                    </Text>
                  </TouchableOpacity>
                  ) : null}

                  {/* Tree branch 3: OTT Users */}
                  {tabAllowed(user, 'ott_customers') ? (
                  <TouchableOpacity
                    style={[styles.treeSubItem, activeTab === 'ott_customers' && { backgroundColor: 'rgba(14,165,233,0.1)' }]}
                    onPress={() => onSelectTab('ott_customers')}
                  >
                    <Feather name="play-circle" size={13} color={activeTab === 'ott_customers' ? '#0ea5e9' : COLORS.textMuted} />
                    <Text style={[styles.treeSubText, activeTab === 'ott_customers' && { color: '#0ea5e9', fontWeight: '700' }]}>
                      OTT Users
                    </Text>
                  </TouchableOpacity>
                  ) : null}

                  {/* Tree branch 4: Combo Users */}
                  {tabAllowed(user, 'combo_customers') ? (
                  <TouchableOpacity
                    style={[styles.treeSubItem, activeTab === 'combo_customers' && { backgroundColor: 'rgba(234,88,12,0.1)' }]}
                    onPress={() => onSelectTab('combo_customers')}
                  >
                    <Feather name="layers" size={13} color={activeTab === 'combo_customers' ? '#ea580c' : COLORS.textMuted} />
                    <Text style={[styles.treeSubText, activeTab === 'combo_customers' && { color: '#ea580c', fontWeight: '700' }]}>
                      Combo Users
                    </Text>
                  </TouchableOpacity>
                  ) : null}
                </View>
              )}

              {item.id === 'inventory' && !isCollapsed && openGroups.has('inventory') && (
                <View style={styles.treeContainer}>
                  {/* Tree branch 1: Inward Stock (FIRST OPTION) */}
                  {isSuper && tabAllowed(user, 'inventory_inward') ? (
                    <TouchableOpacity
                      style={[
                        styles.treeSubItem,
                        (activeTab === 'inventory_inward' || (isSuper && activeTab === 'inventory' && inventoryHome(user, isSuper) === 'inventory_inward')) && styles.treeSubItemActiveInventory,
                      ]}
                      onPress={() => onSelectTab('inventory_inward')}
                    >
                      <MaterialCommunityIcons
                        name="truck-delivery"
                        size={14}
                        color={(activeTab === 'inventory_inward' || (isSuper && activeTab === 'inventory' && inventoryHome(user, isSuper) === 'inventory_inward')) ? '#0284c7' : COLORS.textMuted}
                      />
                      <Text
                        style={[
                          styles.treeSubText,
                          (activeTab === 'inventory_inward' || (isSuper && activeTab === 'inventory' && inventoryHome(user, isSuper) === 'inventory_inward')) && styles.treeSubTextActiveInventory,
                        ]}
                      >
                        Inward Stock
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {/* Tree branch 2: Devices Stock */}
                  {tabAllowed(user, 'inventory_devices') ? (
                    <TouchableOpacity
                      style={[
                        styles.treeSubItem,
                        (activeTab === 'inventory_devices' || (activeTab === 'inventory' && inventoryHome(user, isSuper) === 'inventory_devices')) && styles.treeSubItemActiveInventory,
                      ]}
                      onPress={() => onSelectTab('inventory_devices')}
                    >
                      <Feather
                        name="box"
                        size={13}
                        color={(activeTab === 'inventory_devices' || (activeTab === 'inventory' && inventoryHome(user, isSuper) === 'inventory_devices')) ? '#0284c7' : COLORS.textMuted}
                      />
                      <Text
                        style={[
                          styles.treeSubText,
                          (activeTab === 'inventory_devices' || (activeTab === 'inventory' && inventoryHome(user, isSuper) === 'inventory_devices')) && styles.treeSubTextActiveInventory,
                        ]}
                      >
                        {isSuper ? 'Devices Stock' : 'My Devices'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {/* Tree branch 3: Vendors & Models */}
                  {isSuper && tabAllowed(user, 'inventory_catalog') ? (
                    <TouchableOpacity
                      style={[
                        styles.treeSubItem,
                        activeTab === 'inventory_catalog' && styles.treeSubItemActiveInventory,
                      ]}
                      onPress={() => onSelectTab('inventory_catalog')}
                    >
                      <Feather
                        name="layers"
                        size={13}
                        color={activeTab === 'inventory_catalog' ? '#0284c7' : COLORS.textMuted}
                      />
                      <Text
                        style={[
                          styles.treeSubText,
                          activeTab === 'inventory_catalog' && styles.treeSubTextActiveInventory,
                        ]}
                      >
                        Vendors & Models
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
            </React.Fragment>
          );
        })}
      </ScrollView>

      <ChangePasswordModal visible={pwOpen} onClose={() => setPwOpen(false)} />
      {/* Footer User Badge */}
      <View style={[styles.footerSection, isCollapsed && styles.footerSectionCollapsed]}>
        <View style={[styles.userBadge, isCollapsed && styles.userBadgeCollapsed]}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {String((staff ? staff.staff_name : (companyName || user?.partner_name || user?.username)) || 'A').charAt(0).toUpperCase()}
            </Text>
          </View>

          {!isCollapsed && (
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.username} numberOfLines={1}>
                {staff ? staff.staff_name : (companyName || user?.partner_name || user?.username || 'Operator Account')}
              </Text>
              <Text style={[styles.userrole, !staff && user?.username && { textTransform: 'none', fontSize: 11 }]} numberOfLines={1}>
                {staff
                  ? `STAFF · ${String(staff.role_name || '').toUpperCase()} · ${companyName || user?.partner_name || ''}`
                  : (user?.username ? `@${user.username}` : (user?.role ? user.role.toUpperCase() : 'OPERATOR'))}
              </Text>
            </View>
          )}

          {!isCollapsed && !user?.is_impersonation && (
            <TouchableOpacity style={styles.pwBtn} onPress={() => setPwOpen(true)} accessibilityLabel="Change password">
              <Feather name="key" size={15} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}
          {!isCollapsed && (
            <TouchableOpacity style={styles.logoutBtn} onPress={onLogout || (() => onSelectTab && onSelectTab('login'))}>
              <Feather name="log-out" size={16} color={COLORS.accentRose} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

// slim, always-visible scrollbar for the menu (web)
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('onebss-sidebar-scroll')) {
  const css = document.createElement('style');
  css.id = 'onebss-sidebar-scroll';
  css.textContent = `
    [data-sidebar-menu="1"] { overflow-y: scroll !important; scrollbar-width: thin; scrollbar-color: #cbd5e1 transparent; }
    [data-sidebar-menu="1"]::-webkit-scrollbar { width: 8px; display: block; }
    [data-sidebar-menu="1"]::-webkit-scrollbar-track { background: transparent; }
    [data-sidebar-menu="1"]::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
    [data-sidebar-menu="1"]::-webkit-scrollbar-thumb:hover { background: #94a3b8; background-clip: padding-box; }
  `;
  document.head.appendChild(css);
}

const styles = StyleSheet.create({
  sidebarContainer: {
    width: 260,
    backgroundColor: COLORS.bgSecondary,
    borderRightWidth: 1,
    borderRightColor: COLORS.glassBorder,
    padding: 16,
    height: '100%',
    overflow: 'hidden',
    transitionDuration: '0.2s',
  },
  sidebarCollapsed: {
    width: 68,
    paddingHorizontal: 10,
  },
  logoSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  logoSectionCollapsed: {
    justifyContent: 'center',
    flexDirection: 'column',
    gap: 12,
  },
  collapseToggleBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.05)',
  },
  logoText: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.primary,
  },
  logoSubtext: {
    fontSize: 8,
    fontWeight: '700',
    color: COLORS.textMuted,
    letterSpacing: 0.5,
  },
  menuScroll: {
    flex: 1,
    minHeight: 0,
    marginHorizontal: -4,
  },
  menuList: {
    gap: 8,
    paddingHorizontal: 4,
    paddingBottom: 12,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    gap: 12,
  },
  menuItemCollapsed: {
    justifyContent: 'center',
    paddingHorizontal: 0,
  },
  menuItemActive: {
    backgroundColor: COLORS.primary,
    boxShadow: '0px 4px 10px rgba(16, 185, 129, 0.3)',
    elevation: 4,
  },
  menuText: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.textMuted,
  },
  menuTextActive: {
    color: '#ffffff',
    fontWeight: '600',
  },
  treeContainer: {
    paddingLeft: 10,
    marginTop: 4,
    marginBottom: 6,
    borderLeftWidth: 2,
    borderLeftColor: '#cbd5e1',
    marginLeft: 22,
    gap: 4,
  },
  treeSubItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  treeSubItemActiveBroadband: {
    backgroundColor: 'rgba(37, 99, 235, 0.1)',
  },
  treeSubItemActiveIPTV: {
    backgroundColor: 'rgba(139, 92, 246, 0.1)',
  },
  treeSubItemActiveNetworking: {
    backgroundColor: 'rgba(79, 70, 229, 0.1)',
  },
  treeSubTextActiveNetworking: {
    color: '#4f46e5',
    fontWeight: '700',
  },
  treeSubItemActiveInventory: {
    backgroundColor: 'rgba(2, 132, 199, 0.12)',
  },
  treeSubTextActiveInventory: {
    color: '#0284c7',
    fontWeight: '700',
  },
  treeSubText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  treeSubTextActiveBroadband: {
    color: '#2563eb',
    fontWeight: '700',
  },
  treeSubTextActiveIPTV: {
    color: '#8b5cf6',
    fontWeight: '700',
  },
  footerSection: {
    flexShrink: 0,
    backgroundColor: COLORS.bgSecondary,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.glassBorder,
  },
  footerSectionCollapsed: {
    alignItems: 'center',
  },
  userBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  userBadgeCollapsed: {
    justifyContent: 'center',
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  username: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMain,
  },
  userrole: {
    fontSize: 9,
    color: COLORS.textMuted,
    textTransform: 'uppercase',
  },
  pwBtn: {
    padding: 6,
    borderRadius: 8,
    marginRight: 6,
    backgroundColor: 'rgba(0,0,0,0.04)',
  },
  logoutBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.1)',
  },
});
