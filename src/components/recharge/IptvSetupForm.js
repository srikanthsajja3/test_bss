import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OneBssApi } from '../../services/oneBssApi';
import { ModalShell } from '../internet/shared';
import { MacPhotoScanButton } from './MacPhotoScanButton';

/**
 * New IPTV account from a recharge: the questions iptv_pending_account.php asks first.
 *   - IPTV branch (only the operator's own branches; only for a customer new to Pioneer)
 *   - Has an IPTV box?  Yes -> STB number (fixed length, capitals), checked with Pioneer's
 *     available-STB list as it is typed. Not available -> said right there, can't continue.
 *
 * Shown as a pop-up (ModalShell). Branch: a dropdown; one branch = picked by itself.
 *
 * Props: setup { ask_branch, branches, ask_box, stb_length, stb_error, message },
 *        internetId, busy, onSubmit({ branch_code, has_box, stb, device_name }), onCancel
 */
export const IptvSetupForm = ({ setup, internetId, busy = false, onSubmit, onCancel }) => {
  const [open, setOpen] = useState(false); // branch dropdown
  const branches = setup?.branches || [];
  const askBranch = !!setup?.ask_branch;
  const len = Number(setup?.stb_length) || 12;
  const [branch, setBranch] = useState(branches.length === 1 ? branches[0].branch_code : '');
  const [hasBox, setHasBox] = useState(null);
  const [stb, setStb] = useState('');
  const [tvName, setTvName] = useState(''); // no Pioneer box: the Android / Smart TV, optional
  const [check, setCheck] = useState(setup?.stb_error ? { state: 'no', message: setup.stb_error } : null);
  const seq = useRef(0);

  useEffect(() => {
    if (setup?.stb_error) setCheck({ state: 'no', message: setup.stb_error });
  }, [setup?.stb_error]);

  const onStb = (v) => {
    const clean = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, len);
    setStb(clean);
    setCheck(null);
    if (clean.length === len) runCheck(clean);
  };

  const runCheck = async (value) => {
    const my = ++seq.current;
    setCheck({ state: 'checking' });
    const res = await OneBssApi.checkIptvStb(internetId, value);
    if (my !== seq.current) return; // typed on since
    const d = res.data || {};
    if (!res.ok && d.available === undefined) {
      setCheck({ state: 'error', message: d.message || `Could not check the STB (HTTP ${res.status}).` });
    } else {
      setCheck(d.available ? { state: 'ok', message: 'Available' } : { state: 'no', message: d.message || `STB ${value} is not available` });
    }
  };

  const branchOk = !askBranch || !!branch;
  const boxOk = hasBox === false || (hasBox === true && stb.length === len && check?.state === 'ok');
  const ready = branchOk && boxOk && !busy;

  const submit = () => {
    if (!ready) return;
    onSubmit && onSubmit({ branch_code: askBranch ? branch : '', has_box: hasBox, stb: hasBox ? stb : '', device_name: hasBox === false ? tvName.trim() : '' });
  };

  return (
    <ModalShell visible title="New IPTV account" icon="tv" iconColor="#7c3aed" onClose={() => onCancel && onCancel()} busy={busy} maxWidth={460}>
    <View style={s.box}>
      {setup?.message && !setup?.stb_error && setup.message !== 'Choose the IPTV setup for this customer.' ? <Text style={s.warn}>{setup.message}</Text> : null}

      {askBranch ? (
        <>
          <Text style={s.label}>IPTV BRANCH</Text>
          {branches.length ? (
            <View>
              <TouchableOpacity
                style={[s.select, open && s.selectOpen]}
                disabled={branches.length === 1}
                onPress={() => setOpen((o) => !o)}
              >
                <Feather name="map-pin" size={14} color="#7c3aed" />
                <Text style={[s.selectText, !branch && { color: '#94a3b8' }]} numberOfLines={1}>
                  {branch ? (branches.find((b) => String(b.branch_code) === String(branch))?.branch_name || 'Branch') : 'Select the branch'}
                </Text>
                {branches.length > 1 ? <Feather name={open ? 'chevron-up' : 'chevron-down'} size={16} color="#64748b" /> : null}
              </TouchableOpacity>
              {open ? (
                <ScrollView style={s.menu} nestedScrollEnabled>
                  {branches.map((b) => {
                    const on = String(branch) === String(b.branch_code);
                    return (
                      <TouchableOpacity key={b.branch_code} style={[s.menuItem, on && s.menuItemOn]} onPress={() => { setBranch(b.branch_code); setOpen(false); }}>
                        <Text style={[s.menuText, on && { color: '#6d28d9', fontWeight: '700' }]} numberOfLines={1}>{b.branch_name || `Branch ${b.branch_code}`}</Text>
                        {on ? <Feather name="check" size={14} color="#6d28d9" /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : null}
            </View>
          ) : (
            <Text style={s.warn}>No IPTV branch is assigned to this operator. Assign one in Partners › IPTV branches first.</Text>
          )}
        </>
      ) : null}

      <View style={s.qRow}>
        <Text style={[s.label, s.qLabel]}>DOES THE CUSTOMER HAVE A</Text>
        <View style={s.pioneerPill}><Text style={s.pioneerText}>PIONEER IPTV BOX</Text></View>
        <Text style={[s.label, s.qLabel]}>?</Text>
      </View>
      <View style={s.boxRow}>
        {[[true, 'Yes', 'Pioneer box', 'hard-drive'], [false, 'No', 'Android / Smart TV', 'monitor']].map(([v, title, sub, icon]) => {
          const on = hasBox === v;
          return (
            <TouchableOpacity key={String(v)} style={[s.boxBtn, on && s.chipOn]} onPress={() => setHasBox(v)} activeOpacity={0.8}>
              <Feather name={icon} size={16} color={on ? '#ffffff' : '#7c3aed'} />
              <View style={{ flexShrink: 1 }}>
                <Text style={[s.boxTitle, on && s.chipTextOn]}>{title}</Text>
                <Text style={[s.boxSub, on && { color: '#ede9fe' }]} numberOfLines={1}>{sub}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      {hasBox === true ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, marginBottom: 4 }}>
            <Text style={[s.label, { marginTop: 0, marginBottom: 0 }]}>STB / MAC NUMBER ({len} CHARACTERS)</Text>
            <MacPhotoScanButton maxLength={len} disabled={busy} onExtracted={(mac) => onStb(mac)} />
          </View>
          <View style={[s.inputRow, check?.state === 'ok' && s.inputOk, (check?.state === 'no' || check?.state === 'error') && s.inputBad]}>
            <TextInput
              value={stb}
              onChangeText={onStb}
              placeholder={'B4E265879EAA'.padEnd(len, '0').slice(0, len)}
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={len + 8 /* room for pasted ':' / '-' / spaces, removed on change */}
              style={s.input}
            />
            <Text style={s.count}>{stb.length}/{len}</Text>
          </View>
          {check?.state === 'checking' ? (
            <View style={s.msgRow}><ActivityIndicator size="small" color="#7c3aed" /><Text style={s.muted}>Checking with Pioneer…</Text></View>
          ) : check?.state === 'ok' ? (
            <View style={s.msgRow}><Feather name="check" size={14} color="#16a34a" /><Text style={s.ok}>Available — it is mapped to the customer when the account is made.</Text></View>
          ) : check ? (
            <View style={s.msgRow}><Feather name="alert-circle" size={14} color="#dc2626" /><Text style={s.bad}>{check.message}</Text></View>
          ) : stb.length && stb.length < len ? (
            <Text style={s.muted}>{len - stb.length} more character{len - stb.length > 1 ? 's' : ''}</Text>
          ) : null}
        </>
      ) : hasBox === false ? (
        <>
          <Text style={s.label}>TV NAME <Text style={s.optional}>(optional)</Text></Text>
          <View style={s.inputRow}>
            <TextInput
              value={tvName}
              onChangeText={(t) => setTvName(String(t || '').slice(0, 60))}
              placeholder="e.g. Hall TV, Bedroom Smart TV"
              placeholderTextColor="#94a3b8"
              style={[s.input, s.inputPlain]}
            />
          </View>
        </>
      ) : null}

      <View style={s.actions}>
        {onCancel ? (
          <TouchableOpacity style={s.btnGhost} onPress={onCancel} disabled={busy}>
            <Text style={s.btnGhostText}>Back</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[s.btn, !ready && { opacity: 0.45 }]} onPress={submit} disabled={!ready}>
          {busy ? <ActivityIndicator size="small" color="#ffffff" /> : <Feather name="arrow-right" size={14} color="#ffffff" />}
          <Text style={s.btnText}>Create IPTV account</Text>
        </TouchableOpacity>
      </View>
    </View>
    </ModalShell>
  );
};

/**
 * "Which STB goes with this internet account?" — the customer has several free STBs.
 * Props: accounts [{ id, label, stb_box, expiration, is_active }], busy, onPick(id), onCancel
 */
export const IptvStbPicker = ({ accounts = [], username = '', busy = false, onPick, onCancel }) => {
  const [sel, setSel] = useState(null);
  return (
    <ModalShell visible title="Choose the STB" icon="tv" iconColor="#7c3aed" onClose={() => onCancel && onCancel()} busy={busy} maxWidth={460}>
      <View style={s.box}>
        <Text style={s.muted}>The customer has several STBs. Choose the one that goes with {username ? `internet account ${username}` : 'this internet account'} — it stays with it.</Text>
        <View style={{ gap: 8, marginTop: 8 }}>
          {accounts.map((a) => {
            const on = sel === a.id;
            return (
              <TouchableOpacity key={a.id} style={[s.stbRow, on && s.stbRowOn]} onPress={() => setSel(a.id)} disabled={busy}>
                <View style={[s.radio, on && { borderColor: '#7c3aed' }]}>{on ? <View style={s.radioDot} /> : null}</View>
                <Feather name="tv" size={16} color="#7c3aed" />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.stbTitle} numberOfLines={1}>{a.label}</Text>
                  {a.stb_box && a.label !== `STB ${a.stb_box}` ? <Text style={s.muted} numberOfLines={1}>STB {a.stb_box}</Text> : null}
                </View>
                <Text style={[s.stbState, { color: a.is_active ? '#16a34a' : '#b45309' }]}>{a.is_active ? 'Active' : 'Expired'}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={s.actions}>
          <TouchableOpacity style={s.btnGhost} onPress={onCancel} disabled={busy}>
            <Text style={s.btnGhostText}>Back</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.btn, (!sel || busy) && { opacity: 0.45 }]} onPress={() => sel && onPick && onPick(sel)} disabled={!sel || busy}>
            {busy ? <ActivityIndicator size="small" color="#ffffff" /> : <Feather name="check" size={14} color="#ffffff" />}
            <Text style={s.btnText}>Use this STB</Text>
          </TouchableOpacity>
        </View>
      </View>
    </ModalShell>
  );
};

const s = StyleSheet.create({
  stbRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  stbRowOn: { borderColor: '#7c3aed', backgroundColor: '#f5f3ff' },
  stbTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  stbState: { fontSize: 12, fontWeight: '700' },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#7c3aed' },
  box: { gap: 6 },
  select: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: '#c4b5fd', backgroundColor: '#ffffff' },
  selectOpen: { borderColor: '#7c3aed' },
  selectText: { flex: 1, fontSize: 14, fontWeight: '600', color: '#0f172a' },
  menu: { marginTop: 4, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff', overflow: 'hidden', maxHeight: 220 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  menuItemOn: { backgroundColor: '#f5f3ff' },
  menuText: { flex: 1, fontSize: 13, color: '#0f172a' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  title: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  label: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.6, marginTop: 10, marginBottom: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: '#c4b5fd', backgroundColor: '#ffffff', maxWidth: 260 },
  chipOn: { backgroundColor: '#7c3aed', borderColor: '#7c3aed' },
  chipText: { fontSize: 13, fontWeight: '600', color: '#4c1d95' },
  chipTextOn: { color: '#ffffff' },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#c4b5fd', borderRadius: 10, backgroundColor: '#ffffff', paddingHorizontal: 12, height: 44 },
  inputOk: { borderColor: '#16a34a' },
  inputBad: { borderColor: '#dc2626' },
  input: { flex: 1, fontSize: 15, fontWeight: '700', letterSpacing: 1.5, color: '#0f172a', outlineStyle: 'none', fontFamily: 'monospace' },
  count: { fontSize: 11, color: '#94a3b8', fontWeight: '700' },
  msgRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  muted: { fontSize: 12, color: '#64748b' },
  ok: { fontSize: 12, color: '#16a34a', fontWeight: '600' },
  bad: { fontSize: 12, color: '#dc2626', fontWeight: '600', flexShrink: 1 },
  warn: { fontSize: 12, color: '#b45309' },
  qRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 14 },
  qLabel: { marginTop: 0, marginBottom: 0 },
  pioneerPill: { backgroundColor: '#ede9fe', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, borderWidth: 1, borderColor: '#c4b5fd' },
  pioneerText: { fontSize: 11, fontWeight: '800', color: '#6d28d9', letterSpacing: 0.5 },
  boxRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  boxBtn: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: '#c4b5fd', backgroundColor: '#ffffff' },
  boxTitle: { fontSize: 14, fontWeight: '800', color: '#4c1d95' },
  boxSub: { fontSize: 11.5, color: '#6d28d9', marginTop: 1 },
  optional: { color: '#94a3b8', fontWeight: '600', letterSpacing: 0 },
  inputPlain: { fontFamily: undefined, letterSpacing: 0, fontWeight: '600', fontSize: 14 },
  tvNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#f5f3ff', borderWidth: 1, borderColor: '#ddd6fe', marginTop: 8 },
  tvNoteText: { flex: 1, fontSize: 12, color: '#4c1d95', lineHeight: 17 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 10 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, backgroundColor: '#7c3aed' },
  btnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  btnGhost: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#ffffff' },
  btnGhostText: { color: '#334155', fontWeight: '700', fontSize: 13 },
});
