import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Image,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../components/toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { GsrApi } from '../services/gsrApi';
import { isStaffUser } from '../services/staffAccess';
import {
  loadAttendanceStore,
  saveAttendanceStore,
  haversineMeters,
  todayIsoDate,
  formatTimeShort,
  formatMinutes,
} from '../services/attendanceStore';
import { AttendanceCameraCapture } from '../components/attendance/AttendanceCameraModal';
import { Btn, Note, Dropdown, ModalShell } from '../components/internet/shared';

const STATUS_META = {
  present: { label: 'Present', fg: '#047857', bg: '#d1fae5' },
  late: { label: 'Late', fg: '#b45309', bg: '#fef3c7' },
  half_day: { label: 'Half Day', fg: '#0284c7', bg: '#e0f2fe' },
  absent: { label: 'Absent', fg: '#b91c1c', bg: '#fee2e2' },
  on_leave: { label: 'On Leave', fg: '#6d28d9', bg: '#ede9fe' },
};

const LEAVE_META = {
  pending: { label: 'Pending', fg: '#b45309', bg: '#fef3c7' },
  approved: { label: 'Approved', fg: '#047857', bg: '#d1fae5' },
  rejected: { label: 'Rejected', fg: '#b91c1c', bg: '#fee2e2' },
  cancelled: { label: 'Cancelled', fg: '#475569', bg: '#f1f5f9' },
};

const empIdOf = (m) => (m?.username ? String(m.username) : `STAFF-${m?.id || m?.staff_id}`);

export const AttendanceScreen = ({ user, refreshSignal }) => {
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const isStaff = isStaffUser(user);
  const myStaff = user?.staff || null;
  const myEmpId = myStaff ? empIdOf({ username: user.username, staff_id: myStaff.staff_id }) : null;

  const [tab, setTab] = useState(isStaff ? 'mark' : 'history');
  const [store, setStore] = useState(() => loadAttendanceStore());
  const [staffList, setStaffList] = useState([]);
  const [faceStatuses, setFaceStatuses] = useState({}); // { [empId]: { registered, angles } }
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);

  // Mark Attendance state
  const [selectedEmpId, setSelectedEmpId] = useState(myEmpId || '');
  const [markImage, setMarkImage] = useState('');
  const [marking, setMarking] = useState(false);
  const [checkingGps, setCheckingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState(null); // { lat, lng, accuracy, distance, allowed, allowedRadius, officeName, error }
  const [lastVerifyInfo, setLastVerifyInfo] = useState(null);

  // History filter
  const [historyDate, setHistoryDate] = useState(todayIsoDate());
  const [historySearch, setHistorySearch] = useState('');

  // Face Registration Modal
  const [regMember, setRegMember] = useState(null);
  const [regImages, setRegImages] = useState([]);
  const [regBusy, setRegBusy] = useState(false);

  // Leave Modal
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveType, setLeaveType] = useState('casual');
  const [leaveFrom, setLeaveFrom] = useState(todayIsoDate());
  const [leaveTo, setLeaveTo] = useState(todayIsoDate());
  const [leaveReason, setLeaveReason] = useState('');

  // Office / Department / Holiday forms
  const [officeName, setOfficeName] = useState('');
  const [officeAddr, setOfficeAddr] = useState('');
  const [officeLat, setOfficeLat] = useState('');
  const [officeLng, setOfficeLng] = useState('');
  const [officeRadius, setOfficeRadius] = useState('50');
  const [deptName, setDeptName] = useState('');
  const [holName, setHolName] = useState('');
  const [holDate, setHolDate] = useState(todayIsoDate());

  const updateStore = useCallback((updater) => {
    setStore((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveAttendanceStore(next);
      return next;
    });
  }, []);

  const refreshFaceHealthAndStatuses = useCallback(async (members) => {
    const hRes = await GsrApi.health();
    setHealth(hRes.ok ? hRes.data : { error: hRes.data?.detail || 'Offline' });

    if (!members?.length) return;
    const entries = await Promise.all(
      members.map(async (m) => {
        const eid = empIdOf(m);
        const r = await GsrApi.getFaceStatus(eid);
        return [eid, r.ok ? r.data : { emp_id: eid, registered: false, angles: 0 }];
      })
    );
    setFaceStatuses(Object.fromEntries(entries));
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    const staffRes = await OneBssApi.getStaff();
    const list = staffRes.ok && Array.isArray(staffRes.data?.staff) ? staffRes.data.staff : [];
    const effectiveList =
      list.length > 0
        ? list
        : myStaff
        ? [{ id: myStaff.staff_id, staff_name: myStaff.staff_name, username: user.username, role_name: myStaff.role_name }]
        : [];
    setStaffList(effectiveList);
    if (!selectedEmpId && effectiveList.length > 0) {
      setSelectedEmpId(myEmpId || empIdOf(effectiveList[0]));
    }
    setLoading(false);
    refreshFaceHealthAndStatuses(effectiveList);
  }, [myEmpId, myStaff, refreshFaceHealthAndStatuses, selectedEmpId, user?.username]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  const activeEmp = useMemo(
    () => staffList.find((m) => empIdOf(m) === selectedEmpId) || null,
    [staffList, selectedEmpId]
  );

  const todayStr = todayIsoDate();
  const todayRecord = useMemo(
    () => store.records.find((r) => r.emp_id === selectedEmpId && r.attendance_date === todayStr) || null,
    [store.records, selectedEmpId, todayStr]
  );

  const checkGpsLocation = useCallback(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus({ error: 'Geolocation is not supported in this browser.' });
      return;
    }
    setCheckingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const assignedOfficeId = store.assignments[selectedEmpId];
        const office =
          store.offices.find((o) => o.id === assignedOfficeId) ||
          store.offices.find((o) => o.status === 'active') ||
          store.offices[0];
        if (office) {
          const allowedRadius = Number(office.allowed_radius_meters || store.settings.default_office_radius_meters || 50);
          const dist = haversineMeters(latitude, longitude, Number(office.latitude), Number(office.longitude));
          const allowed = dist <= allowedRadius;
          setGpsStatus({
            lat: latitude.toFixed(6),
            lng: longitude.toFixed(6),
            accuracy: Math.round(accuracy || 0),
            distance: dist,
            allowed,
            allowedRadius,
            officeName: office.office_name,
          });
        } else {
          setGpsStatus({ lat: latitude.toFixed(6), lng: longitude.toFixed(6), accuracy: Math.round(accuracy || 0) });
        }
        setCheckingGps(false);
      },
      (err) => {
        setGpsStatus({ error: err?.message || 'Location permission denied.' });
        setCheckingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [selectedEmpId, store.assignments, store.offices, store.settings.default_office_radius_meters]);

  useEffect(() => {
    if (tab === 'mark' && store.settings.gps_verification_enabled) {
      checkGpsLocation();
    }
  }, [tab, store.settings.gps_verification_enabled, checkGpsLocation]);

  const handleMarkAttendance = async (action) => {
    if (!selectedEmpId) {
      toast.warning('Select a staff member first');
      return;
    }
    if (!markImage) {
      toast.warning('Capture or upload a live face photo first');
      return;
    }
    if (store.settings.gps_verification_enabled) {
      if (!gpsStatus || gpsStatus.error || gpsStatus.distance === undefined) {
        toast.error(gpsStatus?.error || 'GPS location is required. Click Refresh GPS and allow location.');
        return;
      }
      if (gpsStatus.allowed === false) {
        toast.error(`Outside ${gpsStatus.officeName} geofence (${gpsStatus.distance}m away, max ${gpsStatus.allowedRadius}m).`);
        return;
      }
    }

    setMarking(true);
    const vRes = await GsrApi.verifyFace(selectedEmpId, markImage);
    setMarking(false);

    if (!vRes.ok && vRes.status !== 200) {
      toast.error(vRes.data?.detail || vRes.data?.message || 'Face verification API error');
      return;
    }

    setLastVerifyInfo(vRes.data);
    if (!vRes.data?.match) {
      toast.error(vRes.data?.reason || 'Face did not match — attendance not marked.');
      return;
    }

    const nowIso = new Date().toISOString();
    const empName = activeEmp?.staff_name || selectedEmpId;

    updateStore((prev) => {
      const idx = prev.records.findIndex((r) => r.emp_id === selectedEmpId && r.attendance_date === todayStr);
      const nextRecords = [...prev.records];

      if (action === 'check_in') {
        const [sh, sm] = String(prev.settings.office_start_time || '09:30').split(':').map(Number);
        const startMins = (sh || 9) * 60 + (sm || 30) + Number(prev.settings.late_entry_grace_minutes || 15);
        const nowD = new Date();
        const nowMins = nowD.getHours() * 60 + nowD.getMinutes();
        const status = nowMins > startMins ? 'late' : 'present';

        const rec = {
          id: Date.now(),
          emp_id: selectedEmpId,
          emp_name: empName,
          attendance_date: todayStr,
          check_in_time: nowIso,
          check_out_time: null,
          total_working_minutes: 0,
          attendance_status: status,
          check_in_face_score: vRes.data.score ?? null,
          check_in_face_distance: vRes.data.distance ?? null,
          check_in_location_distance: gpsStatus?.distance ?? null,
          remarks: `Verified via Face API (${vRes.data.score ?? '—'}%)`,
        };
        if (idx >= 0) nextRecords[idx] = { ...nextRecords[idx], ...rec };
        else nextRecords.unshift(rec);
      } else if (idx >= 0) {
        const existing = nextRecords[idx];
        const mins = existing.check_in_time
          ? Math.max(1, Math.round((Date.now() - new Date(existing.check_in_time).getTime()) / 60000))
          : 0;
        nextRecords[idx] = {
          ...existing,
          check_out_time: nowIso,
          total_working_minutes: mins,
          check_out_face_score: vRes.data.score ?? null,
          check_out_face_distance: vRes.data.distance ?? null,
        };
      }
      return { ...prev, records: nextRecords };
    });

    toast.success(
      action === 'check_in'
        ? `Checked in ${empName} (${vRes.data.score}% face match)`
        : `Checked out ${empName} (${vRes.data.score}% face match)`
    );
    setMarkImage('');
  };

  // Face Registration handlers
  const submitFaceRegistration = async () => {
    if (!regMember || !regImages.length) return;
    const eid = empIdOf(regMember);
    setRegBusy(true);
    const res = await GsrApi.registerFace(eid, regMember.staff_name || eid, regImages);
    setRegBusy(false);
    if (!res.ok) {
      toast.error(res.data?.detail || res.data?.message || 'Registration failed');
      return;
    }
    toast.success(`Registered ${res.data?.registered_angles ?? regImages.length} angle(s) for ${regMember.staff_name}`);
    setRegMember(null);
    setRegImages([]);
    refreshFaceHealthAndStatuses(staffList);
  };

  const deleteFaceVectors = async (member) => {
    const eid = empIdOf(member);
    const res = await GsrApi.deleteFace(eid);
    if (!res.ok) {
      toast.error(res.data?.detail || 'Could not delete face vectors');
      return;
    }
    toast.success(`Removed ${res.data?.deleted ?? 0} face vector(s) for ${member.staff_name}`);
    refreshFaceHealthAndStatuses(staffList);
  };

  // Leave request handlers
  const submitLeave = () => {
    if (!leaveReason.trim()) {
      toast.warning('Enter a leave reason');
      return;
    }
    const eid = selectedEmpId || myEmpId || 'STAFF';
    const empName = activeEmp?.staff_name || myStaff?.staff_name || eid;
    updateStore((prev) => ({
      ...prev,
      leaves: [
        {
          id: Date.now(),
          emp_id: eid,
          emp_name: empName,
          leave_type: leaveType,
          from_date: leaveFrom,
          to_date: leaveTo,
          reason: leaveReason.trim(),
          status: 'pending',
          created_at: new Date().toISOString(),
        },
        ...prev.leaves,
      ],
    }));
    toast.success('Leave request submitted');
    setLeaveOpen(false);
    setLeaveReason('');
  };

  const setLeaveStatus = (id, status) => {
    updateStore((prev) => ({
      ...prev,
      leaves: prev.leaves.map((l) => (l.id === id ? { ...l, status } : l)),
    }));
    toast.success(`Leave ${status}`);
  };

  // Setup handlers
  const addOffice = () => {
    if (!officeName.trim() || !officeLat || !officeLng) {
      toast.warning('Enter office name, latitude, and longitude');
      return;
    }
    updateStore((prev) => ({
      ...prev,
      offices: [
        ...prev.offices,
        {
          id: Date.now(),
          office_name: officeName.trim(),
          address: officeAddr.trim() || 'Branch Office',
          latitude: Number(officeLat),
          longitude: Number(officeLng),
          allowed_radius_meters: Number(officeRadius) || 150,
          status: 'active',
        },
      ],
    }));
    setOfficeName('');
    setOfficeAddr('');
    setOfficeLat('');
    setOfficeLng('');
    toast.success('Office location added');
  };

  const addDepartment = () => {
    if (!deptName.trim()) return;
    updateStore((prev) => ({
      ...prev,
      departments: [...prev.departments, { id: Date.now(), department_name: deptName.trim(), status: 'active' }],
    }));
    setDeptName('');
    toast.success('Department added');
  };

  const addHoliday = () => {
    if (!holName.trim() || !holDate) return;
    updateStore((prev) => ({
      ...prev,
      holidays: [...prev.holidays, { id: Date.now(), holiday_name: holName.trim(), holiday_date: holDate }],
    }));
    setHolName('');
    toast.success('Holiday added');
  };

  const filteredRecords = useMemo(() => {
    return store.records.filter((r) => {
      if (historyDate && r.attendance_date !== historyDate) return false;
      if (historySearch.trim()) {
        const q = historySearch.toLowerCase();
        return (
          String(r.emp_name || '').toLowerCase().includes(q) ||
          String(r.emp_id || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [store.records, historyDate, historySearch]);

  const todaySummary = useMemo(() => {
    const todays = store.records.filter((r) => r.attendance_date === todayStr);
    return {
      totalStaff: staffList.length,
      present: todays.filter((r) => r.attendance_status === 'present').length,
      late: todays.filter((r) => r.attendance_status === 'late').length,
      registeredFaces: Object.values(faceStatuses).filter((f) => f?.registered).length,
    };
  }, [store.records, todayStr, staffList.length, faceStatuses]);

  const TABS = [
    { id: 'mark', label: 'Mark Attendance', icon: 'camera' },
    { id: 'history', label: 'Live & History', icon: 'clock' },
    ...(!isStaff ? [{ id: 'faces', label: 'Face Setup', icon: 'user-check' }] : []),
    { id: 'leaves', label: 'Leaves', icon: 'calendar' },
    ...(!isStaff ? [{ id: 'setup', label: 'Offices & Setup', icon: 'settings' }] : []),
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#f8fafc' }} contentContainerStyle={{ padding: isMobile ? 12 : 24, gap: 14 }}>
      {/* Top Status Strip */}
      <View style={s.topRow}>
        <View style={s.tabsRow}>
          {TABS.map((t) => (
            <TouchableOpacity key={t.id} onPress={() => setTab(t.id)} style={[s.tab, tab === t.id && s.tabOn]}>
              <Feather name={t.icon} size={14} color={tab === t.id ? '#047857' : '#64748b'} />
              <Text style={[s.tabText, tab === t.id && { color: '#047857' }]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={[s.healthPill, health?.status === 'ok' ? s.healthOk : s.healthBad]}>
          <View style={[s.dot, { backgroundColor: health?.status === 'ok' ? '#10b981' : '#ef4444' }]} />
          <Text style={s.healthText}>
            {health?.status === 'ok' ? `Face API Online (${health.registered_vectors ?? 0} vectors)` : 'Face API Offline'}
          </Text>
        </View>
      </View>

      {/* Summary KPI Cards */}
      <View style={s.kpiGrid}>
        <View style={s.kpiCard}>
          <Text style={s.kpiLabel}>TOTAL STAFF</Text>
          <Text style={s.kpiVal}>{todaySummary.totalStaff}</Text>
        </View>
        <View style={s.kpiCard}>
          <Text style={[s.kpiLabel, { color: '#047857' }]}>PRESENT TODAY</Text>
          <Text style={[s.kpiVal, { color: '#047857' }]}>{todaySummary.present}</Text>
        </View>
        <View style={s.kpiCard}>
          <Text style={[s.kpiLabel, { color: '#b45309' }]}>LATE TODAY</Text>
          <Text style={[s.kpiVal, { color: '#b45309' }]}>{todaySummary.late}</Text>
        </View>
        <View style={s.kpiCard}>
          <Text style={[s.kpiLabel, { color: '#0284c7' }]}>FACES REGISTERED</Text>
          <Text style={[s.kpiVal, { color: '#0284c7' }]}>{todaySummary.registeredFaces}</Text>
        </View>
      </View>

      <Note
        tone="info"
        text="Face recognition runs live against http://103.99.109.76:7080/api/faces. Attendance logs, leaves, offices, and shift settings are currently stored locally in browser storage until the MySQL tables are connected."
      />

      {loading ? <ActivityIndicator color="#10b981" style={{ marginVertical: 24 }} /> : null}

      {/* ============================================================ */}
      {/* TAB 1: MARK ATTENDANCE (BIOMETRIC CHECK-IN / CHECK-OUT)      */}
      {/* ============================================================ */}
      {!loading && tab === 'mark' ? (
        <View style={[s.grid2, isMobile && { flexDirection: 'column' }]}>
          <View style={[s.card, { flex: 1.2 }]}>
            <Text style={s.cardTitle}>Biometric Check-In / Check-Out</Text>

            {!isStaff && staffList.length > 0 ? (
              <View style={{ marginTop: 8 }}>
                <Text style={s.label}>SELECT STAFF MEMBER</Text>
                <Dropdown
                  value={selectedEmpId}
                  onChange={(v) => {
                    setSelectedEmpId(v);
                    setLastVerifyInfo(null);
                  }}
                  options={staffList.map((m) => ({ value: empIdOf(m), label: `${m.staff_name} (${empIdOf(m)})` }))}
                />
              </View>
            ) : (
              <Text style={s.sub}>Employee: {activeEmp?.staff_name || selectedEmpId || '—'}</Text>
            )}

            {selectedEmpId && faceStatuses[selectedEmpId] && !faceStatuses[selectedEmpId].registered ? (
              <View style={{ marginTop: 10 }}>
                <Note tone="warn" text={`No face vectors registered for ${selectedEmpId}. Register in Face Setup first.`} />
              </View>
            ) : null}

            <View style={{ marginTop: 12 }}>
              <AttendanceCameraCapture
                multiple={false}
                busy={marking}
                onCapture={(url) => {
                  setMarkImage(url);
                  setLastVerifyInfo(null);
                }}
              />
            </View>

            {markImage ? (
              <View style={s.previewRow}>
                <Image source={{ uri: markImage }} style={s.previewImg} />
                <View style={{ flex: 1, gap: 8 }}>
                  <Text style={s.name}>Snapshot Ready</Text>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {!todayRecord?.check_in_time ? (
                      <Btn
                        label={marking ? 'Verifying...' : 'Check In Now'}
                        icon="log-in"
                        onPress={() => handleMarkAttendance('check_in')}
                        loading={marking}
                        disabled={marking}
                      />
                    ) : !todayRecord?.check_out_time ? (
                      <Btn
                        label={marking ? 'Verifying...' : 'Check Out Now'}
                        icon="log-out"
                        onPress={() => handleMarkAttendance('check_out')}
                        loading={marking}
                        disabled={marking}
                      />
                    ) : (
                      <Note tone="ok" text="Checked in and checked out for today." />
                    )}
                  </View>
                </View>
              </View>
            ) : null}

            {lastVerifyInfo ? (
              <View style={{ marginTop: 10 }}>
                <Note
                  tone={lastVerifyInfo.match ? 'ok' : 'error'}
                  text={`${lastVerifyInfo.reason || 'Checked'} (Score: ${lastVerifyInfo.score ?? '—'}%, Distance: ${lastVerifyInfo.distance ?? '—'})`}
                />
              </View>
            ) : null}
          </View>

          <View style={[s.card, { flex: 0.9 }]}>
            <Text style={s.cardTitle}>Today's Status ({todayStr})</Text>
            <View style={s.kvList}>
              <View style={s.kv}><Text style={s.kvK}>Shift</Text><Text style={s.kvV}>{store.settings.office_start_time} – {store.settings.office_end_time}</Text></View>
              <View style={s.kv}><Text style={s.kvK}>Check-In</Text><Text style={s.kvV}>{formatTimeShort(todayRecord?.check_in_time)}</Text></View>
              <View style={s.kv}><Text style={s.kvK}>Check-Out</Text><Text style={s.kvV}>{formatTimeShort(todayRecord?.check_out_time)}</Text></View>
              <View style={s.kv}><Text style={s.kvK}>Working Time</Text><Text style={s.kvV}>{formatMinutes(todayRecord?.total_working_minutes)}</Text></View>
              <View style={s.kv}>
                <Text style={s.kvK}>Face Match</Text>
                <Text style={s.kvV}>{todayRecord?.check_in_face_score ? `${todayRecord.check_in_face_score}%` : '—'}</Text>
              </View>
            </View>

            <View style={{ marginTop: 14, gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text style={s.label}>
                  GPS GEOFENCING ({store.settings.gps_verification_enabled ? `ENFORCED · ${store.settings.default_office_radius_meters || 50}m` : 'OPTIONAL'})
                </Text>
                <Btn
                  label={checkingGps ? 'Checking…' : 'Refresh GPS'}
                  icon="map-pin"
                  kind="ghost"
                  onPress={checkGpsLocation}
                  loading={checkingGps}
                  disabled={checkingGps}
                />
              </View>
              {gpsStatus?.error ? (
                <Note tone="error" text={gpsStatus.error} />
              ) : gpsStatus ? (
                <Note
                  tone={gpsStatus.allowed === false ? 'error' : 'ok'}
                  text={
                    gpsStatus.officeName
                      ? `${gpsStatus.officeName}: ${gpsStatus.distance}m away / ${gpsStatus.allowedRadius}m max (${gpsStatus.allowed ? 'Inside geofence' : 'Outside geofence'})`
                      : `GPS: ${gpsStatus.lat}, ${gpsStatus.lng} (±${gpsStatus.accuracy}m)`
                  }
                />
              ) : null}
            </View>
          </View>
        </View>
      ) : null}

      {/* ============================================================ */}
      {/* TAB 2: LIVE ATTENDANCE & HISTORY                             */}
      {/* ============================================================ */}
      {!loading && tab === 'history' ? (
        <View style={s.card}>
          <View style={s.filterBar}>
            <View style={{ flex: 1, minWidth: 180 }}>
              <Text style={s.label}>DATE (YYYY-MM-DD)</Text>
              <TextInput style={s.input} value={historyDate} onChangeText={setHistoryDate} placeholder="YYYY-MM-DD" />
            </View>
            <View style={{ flex: 1.5, minWidth: 200 }}>
              <Text style={s.label}>SEARCH STAFF</Text>
              <TextInput style={s.input} value={historySearch} onChangeText={setHistorySearch} placeholder="Name or employee ID..." />
            </View>
          </View>

          {filteredRecords.length === 0 ? (
            <View style={s.empty}>
              <Feather name="clock" size={26} color="#94a3b8" />
              <Text style={s.emptyTitle}>No attendance records for {historyDate}</Text>
              <Text style={s.sub}>Use the Mark Attendance tab to check in with Face Recognition.</Text>
            </View>
          ) : (
            <View style={{ marginTop: 10 }}>
              {filteredRecords.map((r) => {
                const st = STATUS_META[r.attendance_status] || STATUS_META.present;
                return (
                  <View key={r.id} style={[s.tr, isMobile && { flexDirection: 'column', alignItems: 'flex-start' }]}>
                    <View style={{ flex: 1.5 }}>
                      <Text style={s.name}>{r.emp_name}</Text>
                      <Text style={s.sub}>{r.emp_id}</Text>
                    </View>
                    <Text style={[s.cell, { flex: 1 }]}>In: {formatTimeShort(r.check_in_time)}</Text>
                    <Text style={[s.cell, { flex: 1 }]}>Out: {formatTimeShort(r.check_out_time)}</Text>
                    <Text style={[s.cell, { flex: 0.9 }]}>{formatMinutes(r.total_working_minutes)}</Text>
                    <Text style={[s.cell, { flex: 0.9 }]}>{r.check_in_face_score ? `${r.check_in_face_score}%` : '—'}</Text>
                    <View style={[s.badge, { backgroundColor: st.bg }]}>
                      <Text style={[s.badgeText, { color: st.fg }]}>{st.label}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      ) : null}

      {/* ============================================================ */}
      {/* TAB 3: FACE REGISTRATION (GSR API)                           */}
      {/* ============================================================ */}
      {!loading && tab === 'faces' ? (
        <View style={s.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Text style={s.cardTitle}>Staff Biometric Face Setup</Text>
            <Btn label="Refresh Status" icon="refresh-cw" kind="ghost" onPress={() => refreshFaceHealthAndStatuses(staffList)} />
          </View>
          {staffList.map((m) => {
            const eid = empIdOf(m);
            const fs = faceStatuses[eid];
            return (
              <View key={m.id || eid} style={[s.tr, isMobile && { flexDirection: 'column', alignItems: 'flex-start' }]}>
                <View style={{ flex: 1.6 }}>
                  <Text style={s.name}>{m.staff_name}</Text>
                  <Text style={s.sub}>{eid} · {m.role_name || 'Staff'}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={[s.badge, { backgroundColor: fs?.registered ? '#d1fae5' : '#fef3c7' }]}>
                    <Text style={[s.badgeText, { color: fs?.registered ? '#047857' : '#b45309' }]}>
                      {fs?.registered ? `Registered (${fs.angles} angles)` : 'Not Registered'}
                    </Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Btn
                    label={fs?.registered ? 'Update Face' : 'Register Face'}
                    icon="camera"
                    kind="ghost"
                    onPress={() => {
                      setRegMember(m);
                      setRegImages([]);
                    }}
                  />
                  {fs?.registered ? (
                    <TouchableOpacity style={s.iconBtn} onPress={() => deleteFaceVectors(m)}>
                      <Feather name="trash-2" size={14} color="#dc2626" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {/* ============================================================ */}
      {/* TAB 4: LEAVES                                                */}
      {/* ============================================================ */}
      {!loading && tab === 'leaves' ? (
        <View style={s.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Text style={s.cardTitle}>Leave Requests</Text>
            <Btn label="Apply Leave" icon="plus" onPress={() => setLeaveOpen(true)} />
          </View>
          {store.leaves.length === 0 ? (
            <View style={s.empty}>
              <Feather name="calendar" size={26} color="#94a3b8" />
              <Text style={s.emptyTitle}>No leave requests yet</Text>
            </View>
          ) : (
            store.leaves.map((l) => {
              const lm = LEAVE_META[l.status] || LEAVE_META.pending;
              return (
                <View key={l.id} style={[s.tr, isMobile && { flexDirection: 'column', alignItems: 'flex-start' }]}>
                  <View style={{ flex: 1.5 }}>
                    <Text style={s.name}>{l.emp_name} · {l.leave_type.toUpperCase()}</Text>
                    <Text style={s.sub}>{l.from_date} to {l.to_date} — {l.reason}</Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: lm.bg }]}>
                    <Text style={[s.badgeText, { color: lm.fg }]}>{lm.label}</Text>
                  </View>
                  {!isStaff && l.status === 'pending' ? (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <Btn label="Approve" icon="check" onPress={() => setLeaveStatus(l.id, 'approved')} />
                      <Btn label="Reject" icon="x" kind="danger" onPress={() => setLeaveStatus(l.id, 'rejected')} />
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </View>
      ) : null}

      {/* ============================================================ */}
      {/* TAB 5: OFFICES, DEPARTMENTS, HOLIDAYS & SETTINGS             */}
      {/* ============================================================ */}
      {!loading && tab === 'setup' ? (
        <View style={{ gap: 14 }}>
          <View style={s.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <Text style={s.cardTitle}>Office Locations (Geofencing)</Text>
              <TouchableOpacity
                style={[s.badge, { backgroundColor: store.settings.gps_verification_enabled ? '#d1fae5' : '#f1f5f9', paddingVertical: 6, paddingHorizontal: 12 }]}
                onPress={() =>
                  updateStore((prev) => ({
                    ...prev,
                    settings: { ...prev.settings, gps_verification_enabled: !prev.settings.gps_verification_enabled },
                  }))
                }
              >
                <Text style={[s.badgeText, { color: store.settings.gps_verification_enabled ? '#047857' : '#475569' }]}>
                  GPS Enforcement: {store.settings.gps_verification_enabled ? 'ON (50m)' : 'OFF'}
                </Text>
              </TouchableOpacity>
            </View>
            {store.offices.map((o) => (
              <View key={o.id} style={s.tr}>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{o.office_name}</Text>
                  <Text style={s.sub}>{o.address} · {o.latitude}, {o.longitude} · Radius {o.allowed_radius_meters}m</Text>
                </View>
              </View>
            ))}
            <View style={s.filterBar}>
              <TextInput style={[s.input, { flex: 1.2, minWidth: 140 }]} placeholder="Office Name" value={officeName} onChangeText={setOfficeName} />
              <TextInput style={[s.input, { flex: 1.4, minWidth: 160 }]} placeholder="Address" value={officeAddr} onChangeText={setOfficeAddr} />
              <TextInput style={[s.input, { flex: 0.9, minWidth: 100 }]} placeholder="Latitude" value={officeLat} onChangeText={setOfficeLat} />
              <TextInput style={[s.input, { flex: 0.9, minWidth: 100 }]} placeholder="Longitude" value={officeLng} onChangeText={setOfficeLng} />
              <TextInput style={[s.input, { width: 90 }]} placeholder="Radius (m)" value={officeRadius} onChangeText={setOfficeRadius} />
              <Btn label="Add Office" icon="plus" onPress={addOffice} />
            </View>
          </View>

          <View style={[s.grid2, isMobile && { flexDirection: 'column' }]}>
            <View style={[s.card, { flex: 1 }]}>
              <Text style={s.cardTitle}>Departments</Text>
              {store.departments.map((d) => (
                <View key={d.id} style={s.tr}><Text style={s.name}>{d.department_name}</Text></View>
              ))}
              <View style={s.filterBar}>
                <TextInput style={[s.input, { flex: 1 }]} placeholder="New Department" value={deptName} onChangeText={setDeptName} />
                <Btn label="Add" icon="plus" onPress={addDepartment} />
              </View>
            </View>

            <View style={[s.card, { flex: 1 }]}>
              <Text style={s.cardTitle}>Holidays</Text>
              {store.holidays.map((h) => (
                <View key={h.id} style={s.tr}>
                  <Text style={[s.name, { flex: 1 }]}>{h.holiday_name}</Text>
                  <Text style={s.sub}>{h.holiday_date}</Text>
                </View>
              ))}
              <View style={s.filterBar}>
                <TextInput style={[s.input, { flex: 1 }]} placeholder="Holiday Name" value={holName} onChangeText={setHolName} />
                <TextInput style={[s.input, { width: 120 }]} placeholder="YYYY-MM-DD" value={holDate} onChangeText={setHolDate} />
                <Btn label="Add" icon="plus" onPress={addHoliday} />
              </View>
            </View>
          </View>
        </View>
      ) : null}

      {/* Face Registration Modal */}
      <ModalShell
        visible={!!regMember}
        title={`Register Face · ${regMember?.staff_name || ''}`}
        icon="camera"
        iconColor="#0284c7"
        onClose={() => { setRegMember(null); setRegImages([]); }}
        maxWidth={560}
        busy={regBusy}
        footer={
          <>
            <Btn label="Cancel" kind="ghost" onPress={() => { setRegMember(null); setRegImages([]); }} disabled={regBusy} />
            <Btn
              label={regBusy ? 'Registering...' : `Save ${regImages.length}/5 Photos`}
              icon="check-circle"
              onPress={submitFaceRegistration}
              loading={regBusy}
              disabled={regBusy || regImages.length === 0}
            />
          </>
        }
      >
        <View style={{ gap: 12 }}>
          <Text style={s.sub}>Capture or upload 1 to 5 clear photos of {regMember?.staff_name} ({regMember ? empIdOf(regMember) : ''}).</Text>
          <AttendanceCameraCapture
            multiple
            maxCount={5}
            currentCount={regImages.length}
            busy={regBusy}
            onCapture={(urls) => setRegImages((prev) => [...prev, ...urls].slice(0, 5))}
          />
          {regImages.length > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {regImages.map((u, idx) => (
                <View key={idx} style={s.thumbWrap}>
                  <Image source={{ uri: u }} style={{ width: '100%', height: '100%' }} />
                  <TouchableOpacity style={s.thumbX} onPress={() => setRegImages((p) => p.filter((_, i) => i !== idx))}>
                    <Feather name="x" size={12} color="#fff" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </ModalShell>

      {/* Apply Leave Modal */}
      <ModalShell
        visible={leaveOpen}
        title="Apply for Leave"
        icon="calendar"
        iconColor="#7c3aed"
        onClose={() => setLeaveOpen(false)}
        maxWidth={460}
        footer={
          <>
            <Btn label="Cancel" kind="ghost" onPress={() => setLeaveOpen(false)} />
            <Btn label="Submit Request" icon="check" onPress={submitLeave} />
          </>
        }
      >
        <View style={{ gap: 10 }}>
          <Text style={s.label}>LEAVE TYPE</Text>
          <Dropdown
            value={leaveType}
            onChange={setLeaveType}
            options={[
              { value: 'casual', label: 'Casual Leave' },
              { value: 'sick', label: 'Sick Leave' },
              { value: 'personal', label: 'Personal Leave' },
              { value: 'other', label: 'Other' },
            ]}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>FROM (YYYY-MM-DD)</Text>
              <TextInput style={s.input} value={leaveFrom} onChangeText={setLeaveFrom} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>TO (YYYY-MM-DD)</Text>
              <TextInput style={s.input} value={leaveTo} onChangeText={setLeaveTo} />
            </View>
          </View>
          <Text style={s.label}>REASON</Text>
          <TextInput
            style={[s.input, { height: 74, paddingTop: 8, textAlignVertical: 'top' }]}
            multiline
            value={leaveReason}
            onChangeText={setLeaveReason}
            placeholder="Reason for leave..."
          />
        </View>
      </ModalShell>
    </ScrollView>
  );
};

const s = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 },
  tabsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 10, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0' },
  tabOn: { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' },
  tabText: { fontSize: 12.5, fontWeight: '700', color: '#64748b' },
  healthPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, borderWidth: 1 },
  healthOk: { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' },
  healthBad: { backgroundColor: '#fef2f2', borderColor: '#fecaca' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  healthText: { fontSize: 11.5, fontWeight: '700', color: '#0f172a' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: { flex: 1, minWidth: 140, backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', padding: 14 },
  kpiLabel: { fontSize: 10.5, fontWeight: '800', color: '#64748b', letterSpacing: 0.5 },
  kpiVal: { fontSize: 24, fontWeight: '800', color: '#0f172a', marginTop: 4 },
  grid2: { flexDirection: 'row', gap: 14 },
  card: { backgroundColor: '#ffffff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', padding: 16, gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  label: { fontSize: 10.5, fontWeight: '800', color: '#64748b', letterSpacing: 0.4, marginBottom: 4 },
  input: { height: 40, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 9, paddingHorizontal: 10, backgroundColor: '#ffffff', fontSize: 13, color: '#0f172a' },
  filterBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end', marginTop: 6 },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  name: { fontSize: 13.5, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b' },
  cell: { fontSize: 12.5, color: '#334155', fontWeight: '600' },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 12 },
  badgeText: { fontSize: 11, fontWeight: '800' },
  iconBtn: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 30 },
  emptyTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
  previewImg: { width: 78, height: 78, borderRadius: 8, backgroundColor: '#e2e8f0' },
  kvList: { gap: 8, marginTop: 8 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  kvK: { fontSize: 12.5, color: '#64748b', fontWeight: '600' },
  kvV: { fontSize: 12.5, color: '#0f172a', fontWeight: '700' },
  thumbWrap: { position: 'relative', width: 74, height: 74, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: '#cbd5e1' },
  thumbX: { position: 'absolute', top: 3, right: 3, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(15,23,42,0.75)', alignItems: 'center', justifyContent: 'center' },
});
