import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, ActivityIndicator, Platform, TouchableOpacity, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from './toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { ModalShell, Btn, Note, sharedStyles } from './internet/shared';
import { MacPhotoScanButton } from './recharge/MacPhotoScanButton';

const fmt = (d) => {
  if (!d) return '';
  const t = new Date(String(d).replace(' ', 'T'));
  return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/**
 * Replace STB (running account) or Remove STB (expired) - iptv_stb_change.php.
 * mode: 'replace' | 'remove'
 */
export const IptvStbChangeModal = ({ account, mode, onClose, onDone }) => {
  const [stb, setStb] = useState('');
  const [chk, setChk] = useState(null); // GET check_stb result
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const timer = useRef(null);
  const [opts, setOpts] = useState(null); // { customer_stbs }

  useEffect(() => {
    if (mode !== 'replace') return undefined;
    let live = true;
    OneBssApi.getIptvStbOptions(account.id).then((res) => {
      if (live) setOpts(res.ok && res.data?.success ? res.data : { customer_stbs: [] });
    });
    return () => { live = false; };
  }, [mode, account.id]);

  useEffect(() => {
    if (mode !== 'replace') return undefined;
    setChk(null);
    if (timer.current) clearTimeout(timer.current);
    const v = stb.trim();
    if (v.length < 6) return undefined;
    timer.current = setTimeout(async () => {
      setChecking(true);
      const res = await OneBssApi.checkIptvStbChange(account.id, v);
      setChecking(false);
      setChk(res.ok ? res.data : { ok: false, message: res.data?.message || 'Could not check the STB' });
    }, 600);
    return () => timer.current && clearTimeout(timer.current);
  }, [stb, mode, account.id]);

  const save = async () => {
    setSaving(true);
    const res = mode === 'replace'
      ? await OneBssApi.changeIptvStb({ action: 'replace', iptv_id: account.id, new_stb: stb.trim() })
      : await OneBssApi.changeIptvStb({ action: 'remove', iptv_id: account.id });
    setSaving(false);
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not change the STB'); return; }
    if (res.data.status === 'waiting') toast.info(res.data.message);
    else toast.success(res.data.message);
    onDone && onDone(res.data);
  };

  const canGo = mode === 'remove' || (chk?.ok && !checking);
  return (
    <ModalShell
      visible
      title={mode === 'replace' ? 'Replace STB' : 'Remove STB'}
      icon={mode === 'replace' ? 'refresh-cw' : 'trash-2'}
      iconColor={mode === 'replace' ? '#7c3aed' : '#dc2626'}
      onClose={onClose}
      maxWidth={560}
      busy={saving}
      footer={(
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={saving} />
          <Btn label={mode === 'replace' ? (saving ? 'Replacing…' : 'Replace') : (saving ? 'Removing…' : 'Yes, remove')}
            icon={mode === 'replace' ? 'refresh-cw' : 'trash-2'} kind={mode === 'remove' ? 'danger' : undefined}
            onPress={save} loading={saving} disabled={!canGo} />
        </>
      )}
    >
      {mode === 'remove' ? (
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 13.5, color: '#0f172a', lineHeight: 20 }}>
            Remove STB <Text style={{ fontWeight: '800' }}>{account.stb_box}</Text> from this customer at IPTV?
          </Text>
          <Note tone="warn" text="The box becomes free at IPTV and this IPTV account leaves the customer page. Its recharges and transactions stay in the history." />
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 13, color: '#475569' }}>
            Current STB <Text style={{ fontWeight: '800', color: '#0f172a' }}>{account.stb_box}</Text>. The new box keeps this account's plan, paid months and combo.
          </Text>
          <View>
            <Text style={sharedStyles.label}>NEW STB NUMBER</Text>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <TextInput style={[sharedStyles.input, { flex: 1 }]} value={stb} onChangeText={(v) => setStb(v.replace(/[\s:-]/g, ''))}
                placeholder={opts?.customer_stbs?.length ? "Pick below, type or scan the new STB" : "Type or scan the new STB number"} placeholderTextColor="#94a3b8" autoCapitalize="none" autoCorrect={false} editable={!saving} />
              {Platform.OS === 'web' ? <MacPhotoScanButton maxLength={20} disabled={saving} onExtracted={(mac) => setStb(String(mac || ''))} /> : null}
            </View>
          </View>
          {/* pick instead of typing: this customer's other boxes (if any) */}
          {!opts ? (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><ActivityIndicator size="small" color="#7c3aed" /><Text style={{ fontSize: 12, color: '#64748b' }}>Loading STBs…</Text></View>
          ) : opts.customer_stbs?.length ? (
            <View>
              <Text style={sharedStyles.label}>THIS CUSTOMER'S OTHER STBS</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {opts.customer_stbs.map((b) => {
                  const sel = stb.toLowerCase() === String(b.stb).toLowerCase();
                  return (
                    <TouchableOpacity key={b.stb} disabled={!b.usable || saving} onPress={() => setStb(b.stb)}
                      style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: sel ? '#7c3aed' : '#e2e8f0', backgroundColor: sel ? '#f5f3ff' : b.usable ? '#fff' : '#f8fafc', opacity: b.usable ? 1 : 0.6 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#0f172a' }}>{b.device_name ? `${b.device_name} · ` : ''}{b.stb}</Text>
                      <Text style={{ fontSize: 11, color: b.usable ? '#64748b' : '#b45309' }}>{b.active ? `Running till ${fmt(b.until)} - can't be used` : `Expired${b.until ? ` ${fmt(b.until)}` : ''} - will be moved here`}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}
          {saving ? (
            <Note tone="warn" text="Please wait - stay on this page and do not press Back." />
          ) : checking ? (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><ActivityIndicator size="small" color="#7c3aed" /><Text style={{ fontSize: 12.5, color: '#64748b' }}>Checking with IPTV…</Text></View>
          ) : chk ? (
            chk.ok ? (
              chk.needs_unmap ? (
                <Note tone="warn" text="This STB is removed from its current account now, and the replace runs by itself 5 minutes later. Until then you can Stop or pick another STB." />
              ) : <Note tone="success" text={chk.message} />
            ) : <Note tone="error" text={chk.message} />
          ) : null}
        </View>
      )}
    </ModalShell>
  );
};

/**
 * A Replace STB waiting for IPTV (or failed) - shown on the IPTV page.
 * After a box is removed from its earlier account the replace runs 5 minutes later by itself:
 * the note counts down, with Stop and Change STB (stop, then pick another box).
 */
export const IptvStbJobNote = ({ job, readOnly, onChanged, onChangeStb, styles }) => {
  const [busy, setBusy] = useState('');
  const [left, setLeft] = useState(null); // seconds until the replace runs
  useEffect(() => {
    if (!job || job.status !== 'waiting' || job.wait_seconds == null) { setLeft(null); return undefined; }
    const end = Date.now() + Number(job.wait_seconds) * 1000;
    let refreshedAt = 0;
    const tick = () => {
      const s = Math.max(0, Math.round((end - Date.now()) / 1000));
      setLeft(s);
      // when it is due, look again every 30 s until the cron has done it
      if (s === 0 && Date.now() - refreshedAt > 30000 && Date.now() - end > 20000) { refreshedAt = Date.now(); onChanged && onChanged(); }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [job?.id, job?.status, job?.wait_seconds]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!job) return null;
  const act = async (action, quiet) => {
    setBusy(action);
    const res = await OneBssApi.changeIptvStb({ action, job_id: job.id });
    setBusy('');
    if (!res.ok || res.data?.success === false) { toast.error(res.data?.message || 'Could not do that'); return false; }
    if (!quiet) toast.success(res.data.message);
    return true;
  };
  const failed = job.status === 'failed';
  const timed = !failed && left != null && left > 0;
  const mmss = left != null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
  const text = failed ? (job.last_error || '')
    : timed ? `STB ${job.new_stb} is being freed at IPTV. Replace runs by itself in ${mmss} - you can leave this page.`
      : (job.last_error || 'Waiting for IPTV.');
  return (
    <View style={[styles?.comboNote, { flexDirection: 'column', alignItems: 'stretch', gap: 8, backgroundColor: failed ? '#fef2f2' : '#f5f3ff', borderColor: failed ? '#fecaca' : '#ddd6fe' }]}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Feather name={failed ? 'alert-triangle' : 'clock'} size={13} color={failed ? '#dc2626' : '#7c3aed'} />
        <Text style={{ flex: 1, fontSize: 12.5, color: failed ? '#991b1b' : '#5b21b6', lineHeight: 18 }}>
          {failed ? 'Replace STB did not finish' : 'Replacing STB'}: {job.old_stb} → <Text style={{ fontWeight: '800' }}>{job.new_stb}</Text>.{' '}
          {text}
        </Text>
      </View>
      {readOnly ? null : (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {timed ? null : <Btn label="Try again" icon="refresh-cw" onPress={async () => { await act('retry'); onChanged && onChanged(); }} loading={busy === 'retry'} disabled={!!busy} />}
          <Btn label="Stop" kind="ghost" onPress={async () => { await act('cancel'); onChanged && onChanged(); }} loading={busy === 'cancel'} disabled={!!busy} />
          {onChangeStb ? (
            <Btn label="Change STB" kind="ghost" icon="repeat" disabled={!!busy}
              onPress={async () => { if (await act('cancel', true)) { onChangeStb(); } }} />
          ) : null}
        </View>
      )}
    </View>
  );
};

export default IptvStbChangeModal;
