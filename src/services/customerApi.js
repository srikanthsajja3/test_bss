// Customer login (customer mode of the app) — its own token, kept apart from the partner / staff
// login. The server signs it with another key, so it only works on the customer endpoints:
//   customer_login.php, customer_portal.php, pg/customer_pay.php
import { getApiConfig, decodeJwt, isJwtExpired } from './oneBssApi';

const KEY = 'onebss_customer';
const listeners = new Set();

const store = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch (e) {
    return null;
  }
};

/** { token, customer } of the logged-in customer, or null. */
export const getCustomerSession = () => {
  try {
    const raw = store()?.getItem(KEY);
    const s = raw ? JSON.parse(raw) : null;
    if (!s?.token || isJwtExpired(s.token) || decodeJwt(s.token)?.role !== 'customer') return null;
    return s;
  } catch (e) {
    return null;
  }
};

export const saveCustomerSession = (session) => {
  try {
    if (session) store()?.setItem(KEY, JSON.stringify(session));
    else store()?.removeItem(KEY);
  } catch (e) {
    // storage blocked: the session lasts until the page is closed
  }
  listeners.forEach((cb) => cb(session || null));
};

export const onCustomerSessionChange = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

const call = async (endpoint, { method = 'GET', body, auth = true } = {}) => {
  const url = `${getApiConfig().baseUrl.replace(/\/$/, '')}/${endpoint.replace(/^\//, '')}`;
  const s = getCustomerSession();
  const headers = { 'Content-Type': 'application/json' };
  if (auth) {
    if (!s) {
      saveCustomerSession(null);
      return { ok: false, status: 401, data: { success: false, message: 'Please log in again.' } };
    }
    headers.Authorization = `Bearer ${s.token}`;
  }
  try {
    const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    let data;
    try {
      data = JSON.parse(await res.text());
    } catch (e) {
      data = { success: false, message: `Unexpected response from server (HTTP ${res.status}).` };
    }
    if (!data || typeof data !== 'object') data = { success: false, message: 'Empty response from server.' };
    if (res.status === 401 && auth && data.session_expired) saveCustomerSession(null);
    const ok = res.ok && data.success !== false;
    if (!ok && !data.message) data.message = `Request failed (HTTP ${res.status}).`;
    return { ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { success: false, message: 'Could not reach the server. Check your internet connection.' } };
  }
};

export const CustomerApi = {
  login: (login, password) => call('customer_login.php', { method: 'POST', body: { login, password }, auth: false }),
  portal: () => call('customer_portal.php'),
  changePassword: (current, next) => call('customer_portal.php', { method: 'POST', body: { action: 'password', current, new: next } }),
  pay: (planId) => call('pg/customer_pay.php', { method: 'POST', body: { plan_id: planId } }),
  paymentStatus: (ref, payData = null) => (payData
    ? call('pg/customer_pay.php', { method: 'POST', body: { action: 'check', ref, pay_data: payData } })
    : call(`pg/customer_pay.php?ref=${encodeURIComponent(ref)}`)),
  retry: (id) => call('pg/customer_pay.php', { method: 'POST', body: { action: 'retry', id } }),
};
