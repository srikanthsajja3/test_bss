// Attendance frontend store (persisted in localStorage until MySQL backend endpoints are wired).
// Face Recognition & Health use live GsrApi (http://103.99.109.76:7080/api/faces).

const STORAGE_KEY = 'onebss_attendance_store_v1';

const DEFAULT_DATA = {
  departments: [
    { id: 1, department_name: 'Field Operations', description: 'Fiber installation & maintenance', status: 'active' },
    { id: 2, department_name: 'NOC & Support', description: 'Network monitoring & customer care', status: 'active' },
    { id: 3, department_name: 'Billing & Accounts', description: 'Payments & partner settlements', status: 'active' },
  ],
  offices: [
    {
      id: 1,
      office_name: 'Head Office',
      address: 'Main Operations Center',
      latitude: 16.3067,
      longitude: 80.4365,
      allowed_radius_meters: 150,
      status: 'active',
    },
  ],
  holidays: [
    { id: 1, holiday_name: 'Republic Day', holiday_date: '2026-01-26', description: 'National Holiday' },
    { id: 2, holiday_name: 'Independence Day', holiday_date: '2026-08-15', description: 'National Holiday' },
  ],
  settings: {
    organization_name: 'OneBSS Operations',
    office_start_time: '09:30',
    office_end_time: '18:30',
    late_entry_grace_minutes: 15,
    minimum_working_minutes: 480,
    gps_verification_enabled: false,
    default_office_radius_meters: 150,
    working_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  },
  records: [], // { id, emp_id, emp_name, attendance_date, check_in_time, check_out_time, total_working_minutes, attendance_status, check_in_face_score, check_out_face_score, check_in_location_distance, remarks }
  leaves: [], // { id, emp_id, emp_name, leave_type, from_date, to_date, reason, status, admin_remarks, created_at }
  assignments: {}, // { [emp_id]: office_id }
};

export function loadAttendanceStore() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_DATA,
          ...parsed,
          settings: { ...DEFAULT_DATA.settings, ...(parsed.settings || {}) },
        };
      }
    }
  } catch (e) {}
  return JSON.parse(JSON.stringify(DEFAULT_DATA));
}

export function saveAttendanceStore(next) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch (e) {}
  return next;
}

// Haversine distance in meters between two lat/lng coordinates
export function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function todayIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatTimeShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

export function formatMinutes(mins) {
  const n = Number(mins || 0);
  if (!n) return '—';
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
