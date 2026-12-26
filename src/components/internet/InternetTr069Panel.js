import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { toast } from '../toast/toast';
import { confirmDialog } from '../confirm/confirmDialog';
import { ModalShell, Btn as FormBtn, Note, SearchSelect, sharedStyles } from './shared';
import { BcToggle } from '../partners/BillCycleTile';

// Internet account page > TR069: live details of the customer's ONU / router, read from RADIUS each
// time (internet_tr069.php; nothing is saved). Shown only for accounts with a TR-069 id.
// Wi-Fi and WAN (PPPoE) changes go through internet_tr069_change.php; RADIUS only queues them, the
// device takes them within about 10 minutes.
const isNum = (v) => v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v));
const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const when = (v) => {
  const r = /^(\d{1,2}) ([A-Z][a-z]{2}),? (\d{4}) (\d{2}):(\d{2})/.exec(String(v || '')); // "24 Dec, 2026 23:38:23"
  if (r) return `${r[1].padStart(2, '0')} ${r[2]} ${r[3]}, ${Number(r[4]) % 12 || 12}:${r[5]} ${Number(r[4]) < 12 ? 'am' : 'pm'}`;
  if (!v || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(String(v))) return v; // RADIUS's own wording
  const d = new Date(String(v).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return v;
  return `${String(d.getDate()).padStart(2, '0')} ${M[d.getMonth()]} ${d.getFullYear()}, ${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
};
// plain numbers get a readable form; a value RADIUS already formatted is shown as it is
const bytes = (v) => {
  if (!isNum(v)) return v;
  let n = Number(v); let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i += 1; }
  return `${i ? n.toFixed(2) : n} ${['B', 'KB', 'MB', 'GB', 'TB'][i]}`;
};
const uptime = (v) => {
  if (!isNum(v)) return v;
  const s = Number(v);
  return [[Math.floor(s / 86400), 'd'], [Math.floor((s % 86400) / 3600), 'h'], [Math.floor((s % 3600) / 60), 'm']].filter(([n], i) => n || i === 2).map(([n, u]) => `${n}${u}`).join(' ');
};
const count = (v) => (isNum(v) ? Number(v).toLocaleString('en-IN') : v);
const unit = (v, u) => (isNum(v) ? `${v} ${u}` : v);
const rxColor = (v) => { const n = parseFloat(v); return Number.isNaN(n) ? undefined : n < -27 ? '#ef4444' : n < -24 ? '#f59e0b' : '#10b981'; };

const Card = ({ icon, title, rows, isMobile, action, note }) => {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!shown.length) return null;
  return (
    <View style={{ flex: isMobile ? undefined : 1, flexBasis: isMobile ? 'auto' : 300, minWidth: isMobile ? 0 : 280, backgroundColor: '#ffffff', borderRadius: 14, padding: isMobile ? 14 : 20, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
        <Feather name={icon} size={16} color="#000000" />
        <Text style={{ fontSize: 15, fontWeight: '700', color: '#000000', flex: 1 }}>{title}</Text>
        {action || null}
      </View>
      {shown.map(([label, value, color]) => (
        <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <Text style={{ fontSize: 12, color: '#64748b' }}>{label}</Text>
          <Text selectable style={{ fontSize: 13, fontWeight: color ? '700' : '500', color: color || '#000000', flexShrink: 1, textAlign: 'right' }}>{String(value)}</Text>
        </View>
      ))}
      {note || null}
    </View>
  );
};

const Pill = ({ text, on }) => (
  <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 20, backgroundColor: on ? '#dcfce7' : '#f1f5f9' }}>
    <Text style={{ fontSize: 11, fontWeight: '800', color: on ? '#15803d' : '#64748b' }}>{text}</Text>
  </View>
);
const EditBtn = ({ label, onPress }) => (
  <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 7, borderWidth: 1, borderColor: '#bfdbfe', backgroundColor: '#eff6ff' }}>
    <Feather name="edit-2" size={12} color="#1d4ed8" />
    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1d4ed8' }}>Update</Text>
  </TouchableOpacity>
);
const SECURITY = { 'wpa-wpa2': 'WPA / WPA2', wpa2: 'WPA2', wpa3: 'WPA3', 'wpa2-wpa3': 'WPA2 / WPA3', none: 'Open' };
const speed = (v) => (isNum(v) && Number(v) > 0 ? (Number(v) >= 1000 ? `${Math.round(Number(v) / 1000)} Mbps` : `${v} Kbps`) : '');
const isActive = (x) => /^(active|online|1|true)$/i.test(String(x.status ?? '').trim());

// one Wi-Fi of the device
const WifiCard = ({ w, isMobile, canEdit, onEdit }) => {
  const [show, setShow] = useState(false);
  const rows = [['Band', w.rf_band], ['Channel', w.channel], ['Security', SECURITY[w.security] || w.security || w.encryption], ['Standard', w.standard ? `802.11 ${w.standard}` : null],
    ['Power', isNum(w.power) ? `${w.power}%` : null], ['Hidden', w.hidden ? 'Yes' : null]].filter(([, v]) => v !== null && v !== undefined && v !== '');
  return (
    <View style={{ flex: isMobile ? undefined : 1, flexBasis: isMobile ? 'auto' : 260, minWidth: isMobile ? 0 : 250, maxWidth: isMobile ? undefined : 420, borderRadius: 12, borderWidth: 1, borderColor: w.enabled ? '#bbf7d0' : '#e2e8f0', backgroundColor: w.enabled ? '#ffffff' : '#f8fafc', padding: 14, gap: 9 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Feather name="wifi" size={15} color={w.enabled ? '#15803d' : '#94a3b8'} />
        <Text selectable style={{ flex: 1, fontSize: 13.5, fontWeight: '800', color: '#0f172a' }}>{w.ssid || '(no name)'}</Text>
        <Pill text={w.enabled ? 'On' : 'Off'} on={w.enabled} />
      </View>
      {rows.map(([l, v]) => (
        <View key={l} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text style={{ fontSize: 12, color: '#64748b' }}>{l}</Text><Text style={{ fontSize: 12.5, fontWeight: '500', color: '#0f172a' }}>{String(v)}</Text>
        </View>
      ))}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontSize: 12, color: '#64748b' }}>Password</Text>
        {w.password ? (
          <TouchableOpacity onPress={() => setShow((v) => !v)} accessibilityLabel={show ? 'Hide Wi-Fi password' : 'Show Wi-Fi password'} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
            <Text selectable={show} style={{ fontSize: 12.5, fontWeight: '600', color: '#0f172a', flexShrink: 1 }}>{show ? w.password : '••••••••'}</Text>
            <Feather name={show ? 'eye-off' : 'eye'} size={13} color="#1d4ed8" />
          </TouchableOpacity>
        ) : <Text style={{ fontSize: 12, color: '#94a3b8' }}>{w.has_password ? 'Not allowed for your role' : 'Not sent by the device'}</Text>}
      </View>
      {canEdit ? <View style={{ alignItems: 'flex-end', marginTop: 'auto' }}><EditBtn label={`Update Wi-Fi ${w.ssid || w.key}`} onPress={onEdit} /></View> : null}
    </View>
  );
};

const Field = ({ label, hint, children }) => (
  <View style={{ gap: 5 }}>
    <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>{label}</Text>
    {children}
    {hint ? <Text style={{ fontSize: 11.5, color: '#64748b' }}>{hint}</Text> : null}
  </View>
);
const PasswordInput = ({ value, onChange, placeholder }) => {
  const [show, setShow] = useState(false);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <TextInput style={[sharedStyles.input, { flex: 1 }]} value={value} onChangeText={onChange} secureTextEntry={!show} placeholder={placeholder} placeholderTextColor="#94a3b8" autoCapitalize="none" autoCorrect={false} autoComplete="new-password" />
      <TouchableOpacity onPress={() => setShow((v) => !v)} accessibilityLabel={show ? 'Hide password' : 'Show password'} style={{ padding: 8 }}><Feather name={show ? 'eye-off' : 'eye'} size={16} color="#475569" /></TouchableOpacity>
    </View>
  );
};

const send = async (internetId, body) => {
  const res = await OneBssApi.changeInternetTr069(internetId, body);
  if (res.ok && res.data?.success) { toast.success(res.data.message); return true; }
  toast.error(res.data?.message || 'The change could not be sent.');
  return false;
};

const WifiForm = ({ wifi, internetId, username, online, onClose, onSent }) => {
  const [ssid, setSsid] = useState(wifi.ssid || '');
  const [pw, setPw] = useState(wifi.password || '');
  const [channel, setChannel] = useState(String(wifi.channel || ''));
  const [on, setOn] = useState(!!wifi.enabled);
  const [busy, setBusy] = useState(false);
  const channels = wifi.channels?.length ? wifi.channels : [wifi.channel].filter(Boolean);
  const pwBad = pw && !/^[\x20-\x7e]{8,63}$/.test(pw);
  const ready = ssid.trim() && ssid.trim().length <= 32 && pw && !pwBad && channel;
  const save = async () => {
    const ok = await confirmDialog({
      title: 'Update this Wi-Fi?',
      description: on ? 'If the name or password changes, every phone and TV must connect again with the new one.' : 'This Wi-Fi will be turned OFF. Devices using it will be disconnected.',
      lines: [['Customer', username || ''], ['Wi-Fi name', ssid.trim()], ['Channel', channel], ['Wi-Fi', on ? 'On' : 'Off']],
      confirmLabel: 'Yes, update',
    });
    if (!ok) return;
    setBusy(true);
    const done = await send(internetId, { action: 'wifi', key: wifi.key, ssid: ssid.trim(), password: pw, channel: Number(channel), enabled: on ? 1 : 0 });
    setBusy(false);
    if (done) onSent();
  };
  return (
    <ModalShell visible title={`Update Wi-Fi · ${wifi.rf_band || ''}`} icon="wifi" onClose={onClose} maxWidth={460} busy={busy}
      footer={<><FormBtn label="Cancel" kind="ghost" onPress={onClose} disabled={busy} /><FormBtn label="Update Wi-Fi" icon="check" onPress={save} disabled={!ready} loading={busy} /></>}>
      <View style={{ gap: 14 }}>
        {!online ? <Note text="The device is offline. The change is applied when it comes back online." /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a' }}>Wi-Fi {on ? 'on' : 'off'}</Text>
          <BcToggle value={on} onChange={setOn} disabled={busy} />
        </View>
        <Field label="Wi-Fi name (SSID)"><TextInput style={sharedStyles.input} value={ssid} onChangeText={setSsid} maxLength={32} autoCapitalize="none" autoCorrect={false} /></Field>
        <Field label="Password" hint={pwBad ? 'Use 8 to 63 characters: English letters, numbers and symbols.' : wifi.password ? '8 to 63 characters.' : 'Always needed. The device does not tell us the present one, so what you type here becomes the password.'}>
          <PasswordInput value={pw} onChange={setPw} placeholder="8 to 63 characters" />
        </Field>
        <Field label="Channel"><SearchSelect value={channel} onChange={(v) => setChannel(String(v))} options={channels.map((c) => ({ value: String(c), label: `Channel ${c}` }))} placeholder="Choose a channel" accent="#1d4ed8" /></Field>
      </View>
    </ModalShell>
  );
};

const WanForm = ({ wan, internetId, username, online, onClose, onSent }) => {
  const [user, setUser] = useState(username || wan.username || '');
  const [pw, setPw] = useState('');
  const [vlan, setVlan] = useState(wan.vlan ? String(wan.vlan) : '');
  const [busy, setBusy] = useState(false);
  const own = user.trim().toLowerCase() === String(username || '').trim().toLowerCase();
  const vlanOk = /^\d{1,4}$/.test(vlan) && Number(vlan) >= 1 && Number(vlan) <= 4094;
  const ready = user.trim() && vlanOk && (pw || own);
  const save = async () => {
    const ok = await confirmDialog({
      title: 'Update WAN (PPPoE)?',
      description: 'With a wrong username, password or VLAN the customer loses internet, and the device may then not be reachable to correct it from here.',
      lines: [['Customer', username || ''], ['PPPoE username', user.trim()], ['Password', pw ? 'As typed' : 'The account\'s own password'], ['VLAN', vlan]],
      confirmLabel: 'Yes, update', tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    const done = await send(internetId, { action: 'wan', username: user.trim(), password: pw, vlan: Number(vlan) });
    setBusy(false);
    if (done) onSent();
  };
  return (
    <ModalShell visible title="Update WAN (PPPoE)" icon="globe" onClose={onClose} maxWidth={460} busy={busy}
      footer={<><FormBtn label="Cancel" kind="ghost" onPress={onClose} disabled={busy} /><FormBtn label="Update WAN" icon="check" onPress={save} disabled={!ready} loading={busy} /></>}>
      <View style={{ gap: 14 }}>
        {!online ? <Note text="The device is offline. The change is applied when it comes back online." /> : null}
        <Field label="PPPoE username" hint={wan.username ? `On the device now: ${wan.username}` : null}>
          <TextInput style={sharedStyles.input} value={user} onChangeText={setUser} maxLength={64} autoCapitalize="none" autoCorrect={false} />
        </Field>
        <Field label="PPPoE password" hint={own ? 'Leave empty to use this account\'s own password (the one in the Password tab).' : 'Needed: this is not the account\'s own username.'}>
          <PasswordInput value={pw} onChange={setPw} placeholder={own ? 'Account\'s own password' : 'PPPoE password'} />
        </Field>
        <Field label="VLAN" hint={wan.vlan ? `On the device now: ${wan.vlan}` : 'The device does not tell us its VLAN. Enter the right one for this area (1 to 4094).'}>
          <TextInput style={sharedStyles.input} value={vlan} onChangeText={(t) => setVlan(t.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" placeholder="e.g. 100" placeholderTextColor="#94a3b8" />
        </Field>
      </View>
    </ModalShell>
  );
};

const Btn = ({ icon, label, onPress, busy, disabled, primary }) => (
  <TouchableOpacity onPress={onPress} disabled={busy || disabled} accessibilityRole="button" accessibilityLabel={label}
    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 8, borderWidth: 1, borderColor: primary ? '#0f766e' : '#99f6e4', backgroundColor: primary ? '#0f766e' : '#f0fdfa', opacity: busy || disabled ? 0.6 : 1 }}>
    {busy ? <ActivityIndicator size="small" color={primary ? '#fff' : '#0f766e'} /> : <Feather name={icon} size={13} color={primary ? '#fff' : '#0f766e'} />}
    <Text style={{ fontSize: 12.5, fontWeight: '700', color: primary ? '#fff' : '#0f766e' }}>{label}</Text>
  </TouchableOpacity>
);

const box = (isMobile) => ({ backgroundColor: '#ffffff', borderRadius: 14, padding: isMobile ? 14 : 20, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', gap: 12 });
const Title = ({ icon, text, sub }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
    <Feather name={icon} size={16} color="#000000" />
    <Text style={{ fontSize: 15, fontWeight: '700', color: '#000000', flex: 1 }}>{text}</Text>
    {sub ? <Text style={{ fontSize: 12, color: '#64748b' }}>{sub}</Text> : null}
  </View>
);
const link = (x) => [x.connection_type || x.ethernet, x.band].filter(Boolean).join(' · ');
const signal = (x) => (isNum(x.signal) && Number(x.signal) !== 0 ? `${x.signal} dBm` : '');
const TRow = ({ cells, head }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9, gap: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
    {cells.map((c, i) => (
      <View key={i} style={{ flex: [1.3, 1.1, 1.4, 1, 0.8, 0.8, 1][i], minWidth: 0, alignItems: 'flex-start' }}>
        {c && typeof c === 'object' ? c : <Text selectable={!head} numberOfLines={1} style={{ fontSize: head ? 11.5 : 12.5, fontWeight: head ? '700' : i ? '500' : '700', color: head ? '#64748b' : '#0f172a' }}>{c || '—'}</Text>}
      </View>
    ))}
  </View>
);

export const InternetTr069Panel = ({ internetId, username, isMobile = false, canWifi = false, canWan = false }) => {
  const [st, setSt] = useState(null); // { registered, device, message, read_at } | { error }
  const [busy, setBusy] = useState('');
  const [edit, setEdit] = useState(null); // { wifi } | { wan: true }
  const [sent, setSent] = useState('');   // a change was sent: when
  const cur = useRef(internetId);
  cur.current = internetId;

  const load = async () => {
    const id = internetId;
    setBusy('load');
    const res = await OneBssApi.getInternetTr069(id);
    if (cur.current !== id) return; // another account was opened meanwhile
    setBusy('');
    if (res.ok && res.data?.success) setSt(res.data);
    else setSt({ error: res.data?.message || 'Could not read the TR069 details from RADIUS.' });
  };
  useEffect(() => { setSt(null); setEdit(null); setSent(''); if (internetId) load(); }, [internetId]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchDevice = async () => {
    setBusy('fetch');
    const res = await OneBssApi.refreshInternetTr069(internetId);
    setBusy('');
    if (res.ok && res.data?.success) toast.success(res.data.message);
    else toast.error(res.data?.message || 'The device could not be asked for new values.');
  };

  const d = st?.device || null;
  const online = String(d?.status || '').toUpperCase() === 'ONLINE';
  const wan = d?.wan || {};
  const opt = d?.optical || {};
  const lan = d?.lan || {};
  const tf = d?.traffic || {};
  const wifi = [...(d?.wifi || [])].sort((a, b) => Number(b.enabled) - Number(a.enabled));
  const devices = [...(d?.devices || [])].sort((a, b) => Number(isActive(b)) - Number(isActive(a)));
  const activeCount = devices.filter(isActive).length;
  const acct = st?.account_username || username || '';
  const wanUser = wan.username || d?.username || '';
  const otherUser = wanUser && acct && String(wanUser).toLowerCase() !== String(acct).toLowerCase();
  const rx = opt.rx ?? d?.rxPower;
  const rxText = isNum(rx) ? `${Number(Number(rx).toFixed(2))} dBm${opt.level ? ` · ${opt.level}` : ''}` : rx;
  const onSent = () => { const n = new Date(); setEdit(null); setSent(`${n.getHours() % 12 || 12}:${String(n.getMinutes()).padStart(2, '0')} ${n.getHours() < 12 ? 'am' : 'pm'}`); };
  return (
    <View style={{ gap: 16 }}>
      <View style={{ backgroundColor: '#ffffff', borderRadius: 14, padding: isMobile ? 14 : 18, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
          <Feather name="cpu" size={18} color="#0f766e" />
          <View style={{ flexShrink: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a' }}>TR069</Text>
            <Text style={{ fontSize: 11.5, color: '#64748b' }}>{st?.read_at ? `Live from RADIUS · ${when(st.read_at)}` : 'Live from RADIUS'}</Text>
          </View>
          {d?.status ? (
            <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, backgroundColor: online ? '#dcfce7' : '#fee2e2' }}>
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: online ? '#15803d' : '#b91c1c' }}>{String(d.status).toUpperCase()}</Text>
            </View>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Btn icon="refresh-cw" label="Refresh" onPress={load} busy={busy === 'load'} disabled={!!busy} />
          <Btn icon="download-cloud" label="Get new values from device" onPress={fetchDevice} busy={busy === 'fetch'} disabled={!!busy} primary />
        </View>
      </View>

      {!st ? (
        <View style={{ padding: 40, alignItems: 'center' }}><ActivityIndicator color="#0f766e" /></View>
      ) : st.error || !d ? (
        <View style={{ backgroundColor: st.error ? '#fef2f2' : '#ffffff', borderRadius: 14, padding: 24, borderWidth: 1, borderColor: st.error ? '#fecaca' : 'rgba(0,0,0,0.08)', alignItems: 'center', gap: 8 }}>
          <Feather name={st.error ? 'alert-circle' : 'hard-drive'} size={20} color={st.error ? '#b91c1c' : '#94a3b8'} />
          <Text style={{ fontSize: 13, color: st.error ? '#b91c1c' : '#64748b', textAlign: 'center' }}>{st.error || st.message || 'No TR069 data.'}</Text>
        </View>
      ) : (
        <>
          {sent ? <Note tone="info" text={`Change sent at ${sent}. The device takes it within about 10 minutes - press Refresh after that to see it.`} /> : null}
          <View style={{ flexDirection: isMobile ? 'column' : 'row', flexWrap: isMobile ? 'nowrap' : 'wrap', gap: 16 }}>
            <Card isMobile={isMobile} icon="hard-drive" title="Device" rows={[
              ['Manufacturer', d.manufacturer], ['Model', d.productClass], ['Serial number', d.serialnumber], ['OUI', d.oui], ['MAC', d.macAddress],
              ['Software version', d.softwareVersion], ['Hardware version', d.hardwareVersion], ['Uptime', uptime(d.uptime)], ['Last contact', when(d.lastInform)],
              ['Contact interval', unit(d.interval, 'sec')], ['Last boot', when(d.lastBoost)], ['Registered', when(d.registered)]]} />
            <Card isMobile={isMobile} icon="globe" title="WAN" action={canWan ? <EditBtn label="Update WAN" onPress={() => setEdit({ wan: true })} /> : null}
              note={otherUser ? <Note text={`The device logs in as "${wanUser}", but this account's username is "${acct}".`} /> : null}
              rows={[
                ['Status', wan.status ? String(wan.status).replace(/^./, (c) => c.toUpperCase()) : null, wan.status ? (/^connected$/i.test(String(wan.status)) ? '#10b981' : '#ef4444') : undefined],
                ['Mode', wan.mode], ['Connection type', wan.connectionType], ['PPPoE username', wanUser], ['IP address', wan.ipv4 || d.ip], ['IPv6', wan.ipv6], ['Gateway', wan.gateway], ['DNS', wan.dns],
                ['MAC', wan.mac], ['VLAN', wan.vlan], ['VLAN priority', wan.vlanPriority], ['Connected for', uptime(wan.connectedFor)], ['Last error', wan.lastError]]} />
            <Card isMobile={isMobile} icon="activity" title="Optical power" rows={[
              ['Rx power', rxText, rxColor(rx)], ['Tx power', unit(opt.tx, 'dBm')], ['Temperature', unit(opt.temperature, '°C')], ['Voltage', opt.voltage], ['Bias', opt.bias]]} />
            <Card isMobile={isMobile} icon="share-2" title="LAN" rows={[
              ['Router IP', lan.ip], ['Subnet mask', lan.subnetMask], ['DHCP', lan.dhcpEnabled === null || lan.dhcpEnabled === undefined ? null : Number(lan.dhcpEnabled) ? 'On' : 'Off'],
              ['DHCP from', lan.dhcpStart], ['DHCP to', lan.dhcpEnd]]} />
            <Card isMobile={isMobile} icon="bar-chart-2" title="Traffic" rows={[
              ['Data sent', bytes(tf.bytesSent ?? d.byteSent)], ['Data received', bytes(tf.bytesReceived ?? d.byteReceived)],
              ['Packets sent', count(tf.packetsSent ?? d.packetSent)], ['Packets received', count(tf.packetsReceived ?? d.packetReceived)],
              ['Errors sent', count(tf.errorsSent)], ['Errors received', count(tf.errorsReceived)], ['Dropped sent', count(tf.dropsSent)], ['Dropped received', count(tf.dropsReceived)]]} />
            <Card isMobile={isMobile} icon="thermometer" title="Health" rows={[
              ['CPU', unit(d.cpuUsage, '%')], ['Temperature', isNum(d.temprature) && Number(d.temprature) < 150 ? `${d.temprature} °C` : d.temprature], ['Voltage', d.voltage],
              ['Memory total', d.memoryTotal], ['Memory used', d.memoryUsed], ['Memory free', d.memoryFree]]} />
          </View>

          {wifi.length ? (
            <View style={box(isMobile)}>
              <Title icon="wifi" text="Wi-Fi" sub={`${wifi.filter((w) => w.enabled).length} on of ${wifi.length}`} />
              <View style={{ flexDirection: isMobile ? 'column' : 'row', flexWrap: isMobile ? 'nowrap' : 'wrap', gap: 12 }}>
                {wifi.map((w) => <WifiCard key={String(w.key)} w={w} isMobile={isMobile} canEdit={canWifi} onEdit={() => setEdit({ wifi: w })} />)}
              </View>
            </View>
          ) : null}

          <View style={box(isMobile)}>
            <Title icon="smartphone" text="Devices on this router" sub={devices.length ? `${activeCount} connected now · ${devices.length - activeCount} seen before` : null} />
            {!devices.length ? <Text style={{ fontSize: 12.5, color: '#64748b' }}>No devices reported.</Text> : isMobile ? devices.map((x, i) => (
              <View key={`${x.mac || ''}${i}`} style={{ paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: '#f1f5f9', gap: 3 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a', flexShrink: 1 }}>{x.name || 'Unknown'}</Text>
                  <Pill text={isActive(x) ? 'Connected' : 'Not connected'} on={isActive(x)} />
                </View>
                <Text selectable style={{ fontSize: 12, color: '#64748b' }}>{[x.ip, x.mac, link(x), signal(x), speed(x.rate)].filter(Boolean).join(' · ')}</Text>
              </View>
            )) : (
              <View>
                <TRow head cells={['Name', 'IP address', 'MAC', 'Connection', 'Signal', 'Speed', 'Status']} />
                {devices.map((x, i) => (
                  <TRow key={`${x.mac || ''}${i}`} cells={[x.name || 'Unknown', x.ip, x.mac, link(x), signal(x), speed(x.rate), <Pill key="s" text={isActive(x) ? 'Connected' : 'Not connected'} on={isActive(x)} />]} />
                ))}
              </View>
            )}
          </View>
        </>
      )}
      {edit?.wifi ? <WifiForm wifi={edit.wifi} internetId={internetId} username={acct} online={online} onClose={() => setEdit(null)} onSent={onSent} /> : null}
      {edit?.wan ? <WanForm wan={{ ...wan, username: wanUser }} internetId={internetId} username={acct} online={online} onClose={() => setEdit(null)} onSent={onSent} /> : null}
    </View>
  );
};
