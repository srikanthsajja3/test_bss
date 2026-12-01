// OneBSS toasts — a drop-in for react-toastify's `toast` (success / error / warn / warning / info /
// dismiss / isActive) plus `toast.add({ title, description, type, actionProps, timeout })` and
// `toast.close(id)`.
//
// - stacked top-right, full width at the top on phones (ToastViewport)
// - a toast with the same text as one already showing is not shown twice (it is refreshed instead)
// - at most 4 at once: the oldest goes
// - once the login ended ('onebss:session-ended'), error toasts are held back for a few seconds:
//   the screens' "Invalid or expired token" errors do not pile up on the login page

const listeners = new Set();
let toasts = [];
let seq = 0;
let errorsMutedUntil = 0;
const MAX = 4;
const timers = new Map();

const emit = () => listeners.forEach((l) => { try { l(toasts); } catch (e) {} });

export const subscribeToasts = (fn) => {
  listeners.add(fn);
  fn(toasts);
  return () => listeners.delete(fn);
};

const SESSION_RE = /(invalid or expired token|session expired|please log in again|logged out)/i;

if (typeof window !== 'undefined') {
  window.addEventListener('onebss:session-ended', () => {
    errorsMutedUntil = Date.now() + 8000;
    // keep only one session message
    toasts = toasts.filter((t) => !(t.type === 'error' && SESSION_RE.test(`${t.title} ${t.description || ''}`)) || t.session);
    emit();
  });
}

const textOf = (content) => {
  if (content === null || content === undefined) return '';
  if (typeof content === 'string' || typeof content === 'number') return String(content);
  return '';
};

const schedule = (id, ms) => {
  clearTimeout(timers.get(id));
  if (ms === false || ms === 0 || ms === Infinity) return;
  timers.set(id, setTimeout(() => close(id), ms));
};

export const close = (id) => {
  clearTimeout(timers.get(id));
  timers.delete(id);
  const t = toasts.find((x) => x.id === id);
  if (!t || t.leaving) return;
  // a short exit animation, then it is removed
  toasts = toasts.map((x) => (x.id === id ? { ...x, leaving: true } : x));
  emit();
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== id);
    emit();
  }, 220);
};

/**
 * add({ title, description, type: 'success'|'error'|'warning'|'info'|'default', timeout,
 *       actionProps: { children, onClick }, id, session })  -> id
 */
export const add = (opts = {}) => {
  const type = opts.type || 'default';
  const title = textOf(opts.title);
  const description = textOf(opts.description);
  if (!title && !description) return null;
  const isSession = !!opts.session || (type === 'error' && SESSION_RE.test(`${title} ${description}`));
  if (type === 'error' && Date.now() < errorsMutedUntil && !opts.session) return null;
  if (isSession && toasts.some((t) => t.session && !t.leaving)) return toasts.find((t) => t.session).id;
  // the same text already showing: refresh it instead of stacking a copy
  const dupe = toasts.find((t) => !t.leaving && t.type === type && t.title === title && t.description === description);
  const timeout = opts.timeout ?? (type === 'error' ? 6000 : 4000);
  if (dupe) {
    toasts = toasts.map((t) => (t.id === dupe.id ? { ...t, count: (t.count || 1) + 1, bump: Date.now() } : t));
    emit();
    schedule(dupe.id, timeout);
    return dupe.id;
  }
  const id = opts.id !== undefined && opts.id !== null ? String(opts.id) : `t${++seq}`;
  toasts = [...toasts.filter((t) => t.id !== id), { id, type, title, description, actionProps: opts.actionProps || null, session: isSession, created: Date.now() }];
  // too many: drop the oldest
  const live = toasts.filter((t) => !t.leaving);
  if (live.length > MAX) live.slice(0, live.length - MAX).forEach((t) => close(t.id));
  emit();
  schedule(id, timeout);
  return id;
};

// react-toastify style: toast.error('text', { autoClose: 9000, toastId })
// A long message becomes title (first sentence) + description (the rest).
const split = (text) => {
  const s = textOf(text).trim();
  if (s.length <= 70) return { title: s, description: '' };
  const m = s.match(/^(.{12,90}?[.:!?])\s+(.+)$/s);
  return m ? { title: m[1], description: m[2] } : { title: s, description: '' };
};
const typed = (type) => (content, options = {}) => {
  const { title, description } = split(content);
  return add({
    type,
    title,
    description,
    timeout: options.autoClose === false ? false : options.autoClose,
    id: options.toastId,
    actionProps: options.actionProps,
  });
};

export const toast = (content, options) => typed('default')(content, options);
toast.success = typed('success');
toast.error = typed('error');
toast.warn = typed('warning');
toast.warning = typed('warning');
toast.info = typed('info');
toast.add = add;
toast.close = close;
toast.dismiss = (id) => {
  if (id === undefined || id === null) toasts.forEach((t) => close(t.id));
  else close(String(id));
};
toast.isActive = (id) => toasts.some((t) => t.id === String(id) && !t.leaving);

export default toast;
