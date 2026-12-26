// Easebuzz Split Payments (EasyCollect Link) wallet top-up — browser side.

import { OneBssApi } from './oneBssApi';

const PENDING_KEY = 'onebss_pending_easebuzz_txn';

export const redirectToEasebuzz = (paymentUrl) => {
  if (typeof window === 'undefined' || !paymentUrl) return false;
  window.location.href = paymentUrl;
  return true;
};

export const rememberPendingEasebuzz = (txnid, amount) => {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ txnid, amount, at: Date.now() }));
  } catch (e) {}
};

export const forgetPendingEasebuzz = () => {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch (e) {}
};

export const easebuzzErrorText = (res, fallback) => {
  const msg = String(res?.data?.message || '');
  if (res?.status === 0) return 'No internet connection. Check your connection and try again.';
  if (/not configured/i.test(msg)) return 'Easebuzz is not configured right now. Please contact your administrator.';
  if (res?.status >= 500) return 'The payment service is busy. Please try again in a minute.';
  return msg || fallback;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const waitForEasebuzzResult = async (txnid, { tries = 4, gapMs = 3000 } = {}) => {
  let last = null;
  for (let i = 0; i < tries; i += 1) {
    if (i > 0) await sleep(gapMs);
    const res = await OneBssApi.easebuzzPayment(txnid, true);
    if (!res.ok) {
      last = { ok: false, payment: null, walletBalance: null, message: easebuzzErrorText(res, 'Could not check the payment.') };
      if (res.status === 404 || res.status === 401 || res.status === 403) break;
      continue;
    }
    const order = res.data?.order || null;
    const status = order?.status || 'pending';
    if (status === 'success') {
      return { ok: true, payment: order, walletBalance: null, message: 'Payment credited.' };
    }
    if (status === 'failed') {
      return { ok: false, payment: order, walletBalance: null, message: 'Payment was not completed.' };
    }
    last = { ok: false, payment: order, walletBalance: null, message: 'Payment is still pending confirmation.' };
  }
  return last || { ok: false, payment: null, walletBalance: null, message: 'Could not confirm payment status.' };
};
