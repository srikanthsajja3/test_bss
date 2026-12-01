import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { subscribeToasts, close } from './toast';

// Top-right stack of toasts (full width at the top on phones). Web only - rendered into <body>.

const CSS = `
.ob-toasts{position:fixed;top:16px;right:16px;z-index:2147483000;display:flex;flex-direction:column;gap:10px;width:380px;max-width:calc(100vw - 32px);pointer-events:none;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}
@media (max-width:600px){.ob-toasts{top:calc(10px + env(safe-area-inset-top,0px));left:10px;right:10px;width:auto;max-width:none;gap:8px}}
.ob-toast{pointer-events:auto;display:flex;align-items:flex-start;gap:12px;background:#fff;color:#0f172a;border:1px solid rgba(15,23,42,.08);border-radius:14px;padding:14px 14px 14px 14px;box-shadow:0 10px 30px -8px rgba(15,23,42,.22),0 2px 6px rgba(15,23,42,.06);animation:ob-in .26s cubic-bezier(.2,.9,.3,1.2) both;position:relative;overflow:hidden}
.ob-toast.leaving{animation:ob-out .2s ease-in both}
.ob-toast.bump{animation:ob-bump .35s ease}
@keyframes ob-in{from{opacity:0;transform:translateY(-10px) scale(.97)}to{opacity:1;transform:none}}
@keyframes ob-out{to{opacity:0;transform:translateX(24px) scale(.97)}}
@keyframes ob-bump{0%{transform:scale(1)}40%{transform:scale(1.025)}100%{transform:scale(1)}}
@media (max-width:600px){@keyframes ob-out{to{opacity:0;transform:translateY(-14px)}}}
.ob-icon{flex:0 0 auto;width:28px;height:28px;border-radius:9px;display:flex;align-items:center;justify-content:center;margin-top:1px}
.ob-body{flex:1;min-width:0}
.ob-title{font-size:14px;font-weight:700;line-height:1.35;word-break:break-word}
.ob-desc{font-size:13px;color:#64748b;line-height:1.45;margin-top:2px;word-break:break-word}
.ob-count{display:inline-block;margin-left:6px;font-size:11px;font-weight:700;color:#64748b;background:#f1f5f9;border-radius:999px;padding:1px 7px;vertical-align:1px}
.ob-action{flex:0 0 auto;align-self:center;border:1px solid #e2e8f0;background:#fff;color:#0f172a;font-weight:600;font-size:13px;border-radius:9px;padding:6px 12px;cursor:pointer;font-family:inherit}
.ob-toast *{font-family:inherit}
.ob-action:hover{background:#f8fafc}
.ob-close{flex:0 0 auto;border:0;background:transparent;color:#94a3b8;cursor:pointer;width:24px;height:24px;border-radius:7px;display:flex;align-items:center;justify-content:center;margin:-2px -4px 0 0;padding:0}
.ob-close:hover{background:#f1f5f9;color:#475569}
.ob-bar{position:absolute;left:0;top:0;bottom:0;width:3px}
@media (prefers-color-scheme:dark){html.ob-dark .ob-toast{background:#0f172a;color:#f8fafc;border-color:rgba(255,255,255,.08)}}
`;

const TYPES = {
  success: { color: '#059669', bg: '#d1fae5', path: 'M20 6L9 17l-5-5' },
  error: { color: '#dc2626', bg: '#fee2e2', path: 'M12 8v5M12 16.5v.5M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z' },
  warning: { color: '#d97706', bg: '#fef3c7', path: 'M12 9v4M12 16.5v.5M12 3a9 9 0 100 18 9 9 0 000-18z' },
  info: { color: '#2563eb', bg: '#dbeafe', path: 'M12 11v6M12 7.5v.5M12 3a9 9 0 100 18 9 9 0 000-18z' },
  default: { color: '#0f766e', bg: '#ccfbf1', path: 'M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0' },
};

const Icon = ({ type }) => {
  const t = TYPES[type] || TYPES.default;
  return (
    <div className="ob-icon" style={{ background: t.bg }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={t.color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d={t.path} /></svg>
    </div>
  );
};

export const ToastViewport = () => {
  const [list, setList] = useState([]);
  useEffect(() => {
    if (typeof document !== 'undefined' && !document.getElementById('ob-toast-css')) {
      const st = document.createElement('style');
      st.id = 'ob-toast-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    return subscribeToasts((t) => setList([...t]));
  }, []);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="ob-toasts" role="region" aria-label="Notifications">
      {list.map((t) => {
        const ty = TYPES[t.type] || TYPES.default;
        return (
          <div key={`${t.id}:${t.bump || 0}`} className={`ob-toast${t.leaving ? ' leaving' : t.bump ? ' bump' : ''}`} role={t.type === 'error' ? 'alert' : 'status'}>
            <span className="ob-bar" style={{ background: ty.color }} />
            <Icon type={t.type} />
            <div className="ob-body">
              <div className="ob-title">{t.title || t.description}{t.count > 1 ? <span className="ob-count">×{t.count}</span> : null}</div>
              {t.title && t.description ? <div className="ob-desc">{t.description}</div> : null}
            </div>
            {t.actionProps ? (
              <button type="button" className="ob-action" onClick={() => { try { t.actionProps.onClick && t.actionProps.onClick(); } finally { close(t.id); } }}>
                {t.actionProps.children || 'OK'}
              </button>
            ) : null}
            <button type="button" className="ob-close" aria-label="Close" onClick={() => close(t.id)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
};

export default ToastViewport;
