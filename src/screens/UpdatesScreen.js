// UpdatesScreen — the Updates module (super admin): every addition / change / fix the client asks
// for, with its supporting documents, its status and its dates (requested, started, completed),
// and the status history. Server: updates.php (files kept outside the web root).
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, TextInput, useWindowDimensions, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toast } from '../components/toast/toast';
import { OneBssApi } from '../services/oneBssApi';
import { ModalShell, Btn, Note } from '../components/internet/shared';
import { confirmDialog } from '../components/confirm/confirmDialog';
import { formatApiDate } from '../components/CustomerAccountsOverview';

export const UPDATE_STATUS = {
  requested: { label: 'Requested', fg: '#1d4ed8', bg: '#dbeafe', icon: 'inbox' },
  in_progress: { label: 'In progress', fg: '#b45309', bg: '#fef3c7', icon: 'loader' },
  testing: { label: 'Testing', fg: '#7c3aed', bg: '#ede9fe', icon: 'check-square' },
  completed: { label: 'Completed', fg: '#15803d', bg: '#dcfce7', icon: 'check-circle' },
  on_hold: { label: 'On hold', fg: '#475569', bg: '#e2e8f0', icon: 'pause-circle' },
  rejected: { label: 'Rejected', fg: '#b91c1c', bg: '#fee2e2', icon: 'x-circle' },
};
const KIND = { new: 'New feature', change: 'Modification', bug: 'Bug / fix' };
const PRIORITY = {
  low: { label: 'Low', fg: '#64748b' },
  normal: { label: 'Normal', fg: '#0f766e' },
  high: { label: 'High', fg: '#ea580c' },
  urgent: { label: 'Urgent', fg: '#dc2626' },
};
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.zip,.mp4,.mov,.webm';

const when = (v) => (v ? formatApiDate(v) : '—');
const sizeOf = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Opens the browser's file picker; resolves with the chosen File objects. */
const pickFiles = () => new Promise((resolve) => {
  if (Platform.OS !== 'web' || typeof document === 'undefined') { resolve([]); return; }
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.multiple = true;
  inp.accept = ACCEPT;
  inp.onchange = () => resolve(Array.from(inp.files || []));
  inp.click();
});

const Pill = ({ status }) => {
  const st = UPDATE_STATUS[status] || UPDATE_STATUS.requested;
  return (
    <View style={[s.pill, { backgroundColor: st.bg }]}>
      <Feather name={st.icon} size={11} color={st.fg} />
      <Text style={[s.pillText, { color: st.fg }]}>{st.label}</Text>
    </View>
  );
};

const Field = ({ label, children, hint }) => (
  <View style={{ gap: 6 }}>
    <Text style={s.label}>{label}</Text>
    {children}
    {hint ? <Text style={s.hint}>{hint}</Text> : null}
  </View>
);

const Choice = ({ value, onChange, options }) => (
  <View style={s.choices}>
    {options.map(([v, l, c]) => {
      const on = value === v;
      return (
        <TouchableOpacity key={v} onPress={() => onChange(v)} style={[s.choice, on && { backgroundColor: c || '#0f766e', borderColor: c || '#0f766e' }]}>
          <Text style={[s.choiceText, on && { color: '#fff' }]}>{l}</Text>
        </TouchableOpacity>
      );
    })}
  </View>
);

const FileList = ({ files, onRemove, onOpen }) => (
  <View style={{ gap: 6 }}>
    {files.map((f, i) => (
      <View key={f.id || `${f.name}-${i}`} style={s.fileRow}>
        <Feather name="paperclip" size={14} color="#475569" />
        <TouchableOpacity style={{ flex: 1, minWidth: 0 }} onPress={onOpen ? () => onOpen(f) : undefined} disabled={!onOpen}>
          <Text style={[s.fileName, onOpen && { color: '#1d4ed8', textDecorationLine: 'underline' }]} numberOfLines={1}>{f.file_name || f.name}</Text>
          <Text style={s.hint}>{sizeOf(Number(f.size) || 0)}{f.uploaded_at ? ` · ${when(f.uploaded_at)}${f.uploaded_by ? ` · ${f.uploaded_by}` : ''}` : ''}</Text>
        </TouchableOpacity>
        {onRemove ? (
          <TouchableOpacity onPress={() => onRemove(f, i)} style={s.iconBtn} accessibilityLabel="Remove">
            <Feather name="trash-2" size={14} color="#dc2626" />
          </TouchableOpacity>
        ) : null}
      </View>
    ))}
  </View>
);

/** New update / edit details. */
const UpdateForm = ({ visible, initial, onClose, onSaved }) => {
  const [f, setF] = useState({});
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setF({
      title: initial?.title || '', details: initial?.details || '', module: initial?.module || '',
      kind: initial?.kind || 'change', priority: initial?.priority || 'normal', remarks: initial?.remarks || '',
    });
    setFiles([]);
  }, [visible, initial?.id]);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => {
    if (!String(f.title || '').trim()) { toast.error('Write what the update is.'); return; }
    setBusy(true);
    const res = initial ? await OneBssApi.editUpdate(initial.id, f) : await OneBssApi.createUpdate(f, files);
    setBusy(false);
    if (!res.ok) { toast.error(res.data?.message || 'Could not save.'); return; }
    if (res.data?.refused?.length) toast.warning(res.data.message, { autoClose: 9000 }); else toast.success(res.data?.message || 'Saved.');
    onSaved(res.data?.data);
  };
  return (
    <ModalShell visible={visible} title={initial ? `Edit update #${initial.id}` : 'New update'} icon="edit-3" onClose={onClose} maxWidth={640}
      footer={(
        <>
          <Btn label="Cancel" kind="ghost" onPress={onClose} disabled={busy} />
          <Btn label={initial ? 'Save' : 'Save update'} icon="check" onPress={save} loading={busy} />
        </>
      )}>
      <View style={{ gap: 14 }}>
        <Field label="WHAT IS THE UPDATE / MODIFICATION *">
          <TextInput placeholderTextColor="#94a3b8" value={f.title} onChangeText={set('title')} placeholder="e.g. Show combo plans in Renewal" style={s.input} maxLength={200} />
        </Field>
        <Field label="DETAILS" hint="What should change, where, and how it should work.">
          <TextInput placeholderTextColor="#94a3b8" value={f.details} onChangeText={set('details')} placeholder="Describe the update…" style={[s.input, s.area]} multiline />
        </Field>
        <Field label="MODULE / PAGE">
          <TextInput placeholderTextColor="#94a3b8" value={f.module} onChangeText={set('module')} placeholder="e.g. Renewal, Wallet, IPTV" style={s.input} maxLength={80} />
        </Field>
        <Field label="TYPE">
          <Choice value={f.kind} onChange={set('kind')} options={Object.entries(KIND).map(([k, l]) => [k, l])} />
        </Field>
        <Field label="PRIORITY">
          <Choice value={f.priority} onChange={set('priority')} options={Object.entries(PRIORITY).map(([k, p]) => [k, p.label, p.fg])} />
        </Field>
        {initial ? (
          <Field label="REMARKS">
            <TextInput placeholderTextColor="#94a3b8" value={f.remarks} onChangeText={set('remarks')} placeholder="Notes for this update" style={[s.input, s.area]} multiline />
          </Field>
        ) : (
          <Field label="SUPPORTING DOCUMENTS" hint="Screenshots, PDFs, Word / Excel, videos - up to 15 MB each.">
            {files.length ? <FileList files={files} onRemove={(x, i) => setFiles((p) => p.filter((_, j) => j !== i))} /> : null}
            <View style={{ flexDirection: 'row' }}>
              <Btn label="Add documents" kind="ghost" icon="paperclip" onPress={async () => { const picked = await pickFiles(); if (picked.length) setFiles((p) => [...p, ...picked]); }} />
            </View>
          </Field>
        )}
      </View>
    </ModalShell>
  );
};

/** One update: details, documents, status change, history. */
const UpdateDetail = ({ id, onClose, onChanged }) => {
  const [u, setU] = useState(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);
  const load = useCallback(async () => {
    const res = await OneBssApi.getUpdate(id);
    if (res.ok) setU(res.data.data); else toast.error(res.data?.message || 'Could not load.');
  }, [id]);
  useEffect(() => { setU(null); setNote(''); if (id) load(); }, [id]);
  const done = (res) => {
    if (!res.ok) { toast.error(res.data?.message || 'Could not save.'); return; }
    if (res.data?.refused?.length) toast.warning(res.data.message, { autoClose: 9000 }); else toast.success(res.data?.message || 'Saved.');
    if (res.data?.data) setU(res.data.data);
    onChanged();
  };
  const setStatus = async (st) => {
    if (st === u.status) return;
    setBusy(st);
    const res = await OneBssApi.setUpdateStatus(u.id, st, note);
    setBusy('');
    if (res.ok) setNote('');
    done(res);
  };
  const addFiles = async () => {
    const picked = await pickFiles();
    if (!picked.length) return;
    setBusy('upload');
    const res = await OneBssApi.uploadUpdateFiles(u.id, picked);
    setBusy('');
    done(res);
  };
  const removeFile = async (f) => {
    const ok = await confirmDialog({ title: 'Remove this document?', description: f.file_name, confirmLabel: 'Remove', tone: 'danger' });
    if (!ok) return;
    done(await OneBssApi.deleteUpdateFile(f.id));
  };
  const remove = async () => {
    const ok = await confirmDialog({ title: `Delete update #${u.id}?`, description: 'The update and its documents are deleted.', confirmLabel: 'Delete', tone: 'danger' });
    if (!ok) return;
    const res = await OneBssApi.deleteUpdate(u.id);
    if (!res.ok) { toast.error(res.data?.message || 'Could not delete.'); return; }
    toast.success('Deleted.');
    onChanged();
    onClose();
  };
  return (
    <>
      <ModalShell visible={!!id && !editing} title={u ? `Update #${u.id}` : 'Update'} icon="git-pull-request" onClose={onClose} maxWidth={760}
        footer={u ? (
          <>
            {u.status === 'requested' ? <Btn label="Delete" kind="ghost" icon="trash-2" onPress={remove} /> : null}
            <Btn label="Edit details" kind="ghost" icon="edit-3" onPress={() => setEditing(true)} />
            <Btn label="Close" onPress={onClose} />
          </>
        ) : null}>
        {!u ? <ActivityIndicator color="#0f766e" /> : (
          <View style={{ gap: 14 }}>
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Pill status={u.status} />
                <Text style={[s.tag, { color: PRIORITY[u.priority]?.fg }]}>{PRIORITY[u.priority]?.label} priority</Text>
                <Text style={s.tag}>{KIND[u.kind]}</Text>
                {u.module ? <Text style={s.tag}>{u.module}</Text> : null}
              </View>
              <Text style={s.title}>{u.title}</Text>
              {u.details ? <Text style={s.body} selectable>{u.details}</Text> : <Text style={s.hint}>No details written.</Text>}
            </View>

            <View style={s.dates}>
              {[['REQUESTED', when(u.requested_at), u.requested_by], ['STARTED', when(u.started_at)],
                [u.status === 'rejected' ? 'REJECTED' : 'COMPLETED', when(u.completed_at)]].map(([l, v, sub]) => (
                <View key={l} style={s.dateCol}>
                  <Text style={s.label}>{l}</Text>
                  <Text style={s.dateVal}>{v}</Text>
                  {sub ? <Text style={s.hint}>by {sub}</Text> : null}
                </View>
              ))}
            </View>

            <View style={{ gap: 8 }}>
              <Text style={s.section}>Status</Text>
              <TextInput placeholderTextColor="#94a3b8" value={note} onChangeText={setNote} placeholder="Note with the status change (optional)" style={s.input} />
              <View style={s.choices}>
                {Object.entries(UPDATE_STATUS).map(([k, st]) => {
                  const on = u.status === k;
                  return (
                    <TouchableOpacity key={k} onPress={() => setStatus(k)} disabled={!!busy} style={[s.choice, on && { backgroundColor: st.fg, borderColor: st.fg }]}>
                      {busy === k ? <ActivityIndicator size="small" color={st.fg} /> : <Feather name={st.icon} size={12} color={on ? '#fff' : st.fg} />}
                      <Text style={[s.choiceText, on && { color: '#fff' }]}>{st.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={s.section}>Supporting documents ({u.files.length})</Text>
                <Btn label="Add" kind="ghost" icon="paperclip" onPress={addFiles} loading={busy === 'upload'} disabled={!!busy} />
              </View>
              {u.files.length ? (
                <FileList files={u.files} onOpen={async (f) => { const r = await OneBssApi.openUpdateFile(f.id, f.file_name); if (!r.ok) toast.error(r.data.message); }} onRemove={removeFile} />
              ) : <Text style={s.hint}>No documents.</Text>}
            </View>

            {u.remarks ? (
              <View style={{ gap: 4 }}>
                <Text style={s.section}>Remarks</Text>
                <Text style={s.body} selectable>{u.remarks}</Text>
              </View>
            ) : null}

            <View style={{ gap: 8 }}>
              <Text style={s.section}>History</Text>
              {u.history.map((h, i) => (
                <View key={i} style={s.histRow}>
                  <View style={s.histDot} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.histText}>
                      {h.to_status ? (h.from_status ? `${UPDATE_STATUS[h.from_status]?.label || h.from_status} → ${UPDATE_STATUS[h.to_status]?.label || h.to_status}` : UPDATE_STATUS[h.to_status]?.label || h.to_status) : ''}
                      {h.to_status && h.note ? ' · ' : ''}{h.note || ''}
                    </Text>
                    <Text style={s.hint}>{when(h.at)}{h.by_user ? ` · ${h.by_user}` : ''}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}
      </ModalShell>
      <UpdateForm visible={editing} initial={u} onClose={() => setEditing(false)} onSaved={(d) => { setEditing(false); if (d) setU(d); onChanged(); }} />
    </>
  );
};

export const UpdatesScreen = ({ refreshSignal }) => {
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [notReady, setNotReady] = useState('');
  const [status, setStatus] = useState('open');
  const [search, setSearch] = useState('');
  const [qs, setQs] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState(null);
  const perPage = 50;

  const load = useCallback(async () => {
    setLoading(true);
    const res = await OneBssApi.getUpdates({ status: status === 'all' ? '' : status, q: qs, page, perPage });
    setLoading(false);
    if (res.data?.ready === false) { setNotReady(res.data.message); return; }
    if (!res.ok) { toast.error(res.data?.message || 'Could not load updates.'); return; }
    setNotReady('');
    setRows(res.data.data || []);
    setCounts(res.data.counts || {});
    setTotal(res.data.total || 0);
  }, [status, qs, page]);
  useEffect(() => { load(); }, [load, refreshSignal]);
  useEffect(() => { const t = setTimeout(() => { setQs(search.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [search]);

  const all = Object.values(counts).reduce((a, b) => a + b, 0);
  const open = ['requested', 'in_progress', 'testing', 'on_hold'].reduce((a, k) => a + (counts[k] || 0), 0);
  const tabs = [['open', 'Open', open], ['all', 'All', all], ...Object.entries(UPDATE_STATUS).map(([k, st]) => [k, st.label, counts[k] || 0])];
  const pages = Math.max(1, Math.ceil(total / perPage));

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: wide ? 24 : 12, gap: 14 }}>
      {notReady ? <Note tone="error" text={notReady} /> : null}
      <View style={s.stats}>
        {[['requested', counts.requested], ['in_progress', counts.in_progress], ['testing', counts.testing], ['completed', counts.completed]].map(([k, n]) => (
          <TouchableOpacity key={k} onPress={() => { setStatus(k); setPage(1); }} style={[s.stat, { borderColor: UPDATE_STATUS[k].bg }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Feather name={UPDATE_STATUS[k].icon} size={14} color={UPDATE_STATUS[k].fg} />
              <Text style={[s.statLabel, { color: UPDATE_STATUS[k].fg }]}>{UPDATE_STATUS[k].label.toUpperCase()}</Text>
            </View>
            <Text style={[s.statNum, { color: UPDATE_STATUS[k].fg }]}>{n || 0}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={s.card}>
        <View style={[s.toolbar, !wide && { flexDirection: 'column', alignItems: 'stretch' }]}>
          <View style={s.choices}>
            {tabs.map(([k, l, n]) => {
              const on = status === k;
              return (
                <TouchableOpacity key={k} onPress={() => { setStatus(k); setPage(1); }} style={[s.choice, on && { backgroundColor: '#0f172a', borderColor: '#0f172a' }]}>
                  <Text style={[s.choiceText, on && { color: '#fff' }]}>{l} {n}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <View style={s.searchBox}>
              <Feather name="search" size={14} color="#94a3b8" />
              <TextInput placeholderTextColor="#94a3b8" value={search} onChangeText={setSearch} placeholder="Search update, module, #id" style={s.searchInput} />
            </View>
            <Btn label="New update" icon="plus" onPress={() => setAdding(true)} disabled={!!notReady} />
          </View>
        </View>

        {loading ? <View style={{ padding: 30 }}><ActivityIndicator color="#0f766e" /></View> : !rows.length ? (
          <View style={{ padding: 30, alignItems: 'center', gap: 6 }}>
            <Feather name="inbox" size={22} color="#94a3b8" />
            <Text style={s.hint}>No updates here.</Text>
          </View>
        ) : (
          <ScrollView horizontal contentContainerStyle={{ minWidth: '100%' }}>
            <View style={{ minWidth: 980, flex: 1 }}>
              <View style={[s.tr, s.th]}>
                {[['#', 0.4], ['UPDATE / MODIFICATION', 3], ['TYPE', 1], ['PRIORITY', 0.8], ['STATUS', 1], ['DOCS', 0.5], ['REQUESTED AT', 1.3], ['COMPLETED AT', 1.3]].map(([h, f]) => (
                  <Text key={h} style={[s.thText, { flex: f }]}>{h}</Text>
                ))}
              </View>
              {rows.map((r) => (
                <TouchableOpacity key={r.id} onPress={() => setOpenId(r.id)} style={s.tr}>
                  <Text style={[s.td, { flex: 0.4, color: '#64748b' }]}>{r.id}</Text>
                  <View style={{ flex: 3, paddingRight: 10 }}>
                    <Text style={[s.td, { fontWeight: '700' }]} numberOfLines={1}>{r.title}</Text>
                    <Text style={s.hint} numberOfLines={1}>{[r.module, r.details].filter(Boolean).join(' · ') || '—'}</Text>
                  </View>
                  <Text style={[s.td, { flex: 1 }]}>{KIND[r.kind]}</Text>
                  <Text style={[s.td, { flex: 0.8, fontWeight: '700', color: PRIORITY[r.priority]?.fg }]}>{PRIORITY[r.priority]?.label}</Text>
                  <View style={{ flex: 1 }}><Pill status={r.status} /></View>
                  <Text style={[s.td, { flex: 0.5 }]}>{Number(r.file_count) ? `📎 ${r.file_count}` : '—'}</Text>
                  <Text style={[s.td, { flex: 1.3 }]}>{when(r.requested_at)}</Text>
                  <Text style={[s.td, { flex: 1.3 }]}>{r.status === 'completed' ? when(r.completed_at) : r.status === 'rejected' ? `Rejected ${when(r.completed_at)}` : '—'}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        )}
        {pages > 1 ? (
          <View style={s.pager}>
            <Btn label="Previous" kind="ghost" onPress={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} />
            <Text style={s.hint}>Page {page} of {pages}</Text>
            <Btn label="Next" kind="ghost" onPress={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages} />
          </View>
        ) : null}
      </View>

      <UpdateForm visible={adding} initial={null} onClose={() => setAdding(false)} onSaved={(d) => { setAdding(false); load(); if (d?.id) setOpenId(d.id); }} />
      {openId ? <UpdateDetail id={openId} onClose={() => setOpenId(null)} onChanged={load} /> : null}
    </ScrollView>
  );
};

const s = StyleSheet.create({
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stat: { flexGrow: 1, minWidth: 170, padding: 14, borderRadius: 12, borderWidth: 1, backgroundColor: '#fff', gap: 6 },
  statLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  statNum: { fontSize: 24, fontWeight: '900' },
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 14, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', flexWrap: 'wrap' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#fff' },
  choiceText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 10, height: 38, minWidth: 220 },
  searchInput: { flex: 1, fontSize: 13, outlineStyle: 'none' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  th: { backgroundColor: '#f8fafc', paddingVertical: 9 },
  thText: { fontSize: 10.5, fontWeight: '800', color: '#64748b', letterSpacing: 0.4 },
  td: { fontSize: 13, color: '#0f172a' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: '800' },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10, padding: 12 },
  label: { fontSize: 10.5, fontWeight: '800', color: '#64748b', letterSpacing: 0.5 },
  hint: { fontSize: 11.5, color: '#64748b' },
  input: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 11, paddingVertical: 9, fontSize: 13.5, color: '#0f172a', backgroundColor: '#fff' },
  area: { minHeight: 96, textAlignVertical: 'top' },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9, borderRadius: 9, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc' },
  fileName: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  iconBtn: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#fecaca' },
  tag: { fontSize: 11.5, fontWeight: '700', color: '#475569', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: '#f1f5f9' },
  title: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  body: { fontSize: 13.5, color: '#334155', lineHeight: 20 },
  dates: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 12, borderRadius: 12, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' },
  dateCol: { flex: 1, minWidth: 140, gap: 2 },
  dateVal: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  section: { fontSize: 13.5, fontWeight: '800', color: '#0f172a' },
  histRow: { flexDirection: 'row', gap: 10 },
  histDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#0f766e', marginTop: 5 },
  histText: { fontSize: 13, color: '#0f172a' },
});
