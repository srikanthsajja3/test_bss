// GSR Attendance & Device Recognition API client (v1.1.0)
// Base URLs:
//   Production (Nginx :80): http://<server-ip-or-domain>/api/faces | /api/devices
//   SSH Tunnel (Local Test): http://127.0.0.1:8081/api/faces | /api/devices

const GSR_URL_STORAGE_KEY = 'onebss_gsr_api_base';

const DEFAULT_GSR_URL = 'https://hottest-december-automotive-keyboard.trycloudflare.com';

const getDefaultGsrBaseUrl = () => {
  if (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_GSR_API_URL) {
    return String(process.env.EXPO_PUBLIC_GSR_API_URL).replace(/\/+$/, '');
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(GSR_URL_STORAGE_KEY);
      if (saved && saved.trim()) return saved.trim().replace(/\/+$/, '');
    }
  } catch (e) {}
  return DEFAULT_GSR_URL;
};

export const getGsrBaseUrl = () => getDefaultGsrBaseUrl();

export const setGsrBaseUrl = (url) => {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (clean) window.localStorage.setItem(GSR_URL_STORAGE_KEY, clean);
      else window.localStorage.removeItem(GSR_URL_STORAGE_KEY);
    }
  } catch (e) {}
  return getGsrBaseUrl();
};

async function request(method, path, body = null, isFormData = false) {
  const base = getGsrBaseUrl();
  const url = `${base}${path}`;
  const headers = {};
  const opts = { method, headers };

  if (body !== null) {
    if (isFormData) {
      // Do not set Content-Type manually for multipart/form-data so browser sets boundary
      opts.body = body;
    } else {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }

  try {
    const res = await fetch(url, opts);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch (e) {
      data = { detail: text || `HTTP ${res.status}` };
    }
    const ok = res.ok && data?.success !== false;
    return { ok, status: res.status, url, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      data: { detail: err?.message || 'Network error reaching GSR API server' },
    };
  }
}

export const GsrApi = {
  // 1. Health Check -> { status: "ok", registered_vectors: 3 }
  health: () => request('GET', '/api/faces/health'),

  // 2. Check Employee Face Status -> { emp_id, registered, angles }
  getFaceStatus: (empId) => request('GET', `/api/faces/status/${encodeURIComponent(String(empId))}`),

  // 3. Register / Update Employee Face (1 to 5 base64 images)
  registerFace: (empId, name, images) =>
    request('POST', '/api/faces/register', {
      emp_id: String(empId),
      name: String(name || empId),
      images: Array.isArray(images) ? images : [images],
    }),

  // 4. Verify Live Face -> { match, score, distance, reason }
  verifyFace: (empId, image) =>
    request('POST', '/api/faces/verify', {
      emp_id: String(empId),
      image,
    }),

  // 5. Delete Employee Face Vectors -> { success, emp_id, deleted }
  deleteFace: (empId) => request('DELETE', `/api/faces/${encodeURIComponent(String(empId))}`),

  // 6. Extract Device MAC & Serial Number (multipart/form-data, field name: files)
  extractDeviceMac: (files) => {
    const fd = new FormData();
    (Array.isArray(files) ? files : [files]).forEach((f) => {
      if (f) fd.append('files', f);
    });
    return request('POST', '/api/devices/extract-mac', fd, true);
  },
};
