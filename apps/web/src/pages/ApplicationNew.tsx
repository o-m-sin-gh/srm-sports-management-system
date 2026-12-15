import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, ErrorNote, Field, PageHeader, inputCls } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { TYPE_LABEL, fmtBytes } from '../lib/format';
import type { ApplicationType } from '../lib/types';

const MAX_FILES = 5;
const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = ['application/pdf', 'image/jpeg', 'image/png'];

export default function ApplicationNew() {
  const { user } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [type, setType] = useState<ApplicationType>('ON_DUTY');
  const [subject, setSubject] = useState('');
  const [reason, setReason] = useState('');
  const [fromDate, setFrom] = useState('');
  const [toDate, setTo] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState('');

  const submit = useMutation({
    mutationFn: (fd: FormData) => api<{ id: string }>('/applications', { body: fd }),
    onSuccess: (a) => { void qc.invalidateQueries({ queryKey: ['applications'] }); void qc.invalidateQueries({ queryKey: ['recent'] }); nav(`/applications/${a.id}`); },
  });

  if (user?.role !== 'STUDENT') return <Navigate to="/applications" replace />;

  const issues = (submit.error instanceof ApiError ? submit.error.issues : []);
  const err = (path: string) => issues.find((i) => i.path === path)?.message;

  function pick(list: FileList | null) {
    const next = [...files, ...Array.from(list ?? [])];
    const bad = next.find((f) => !ACCEPT.includes(f.type) || f.size > MAX_BYTES);
    if (next.length > MAX_FILES) return setFileError(`You can attach up to ${MAX_FILES} files.`);
    if (bad) return setFileError(`“${bad.name}” must be a PDF, JPG or PNG under 5 MB.`);
    setFileError('');
    setFiles(next);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (type === 'MEDICAL_LEAVE' && files.length === 0) return setFileError('Attach a medical certificate or other supporting document.');
    const fd = new FormData();
    Object.entries({ type, subject, reason, fromDate, toDate }).forEach(([k, v]) => fd.append(k, v));
    files.forEach((f) => fd.append('documents', f));
    submit.mutate(fd);
  }

  return (
    <>
      <PageHeader title="New application" />
      <form onSubmit={onSubmit} className="max-w-2xl space-y-5">
        {submit.isError && issues.length === 0 ? <ErrorNote error={submit.error} /> : null}

        <Field label="Application type">
          <select className={inputCls} value={type} onChange={(e) => setType(e.target.value as ApplicationType)}>
            {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Subject" error={err('subject')}>
          <input className={inputCls} required minLength={3} maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="For example: Inter-university cricket trials" />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="From" error={err('fromDate')}><input className={inputCls} type="date" required value={fromDate} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To" error={err('toDate')}><input className={inputCls} type="date" required min={fromDate} value={toDate} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <Field label="Reason" hint="At least 10 characters." error={err('reason')}>
          <textarea className={inputCls} rows={5} required minLength={10} maxLength={4000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>

        <Field
          label={type === 'MEDICAL_LEAVE' ? 'Supporting documents (required)' : 'Supporting documents'}
          hint={`PDF, JPG or PNG, up to ${MAX_FILES} files of 5 MB each.`}
          error={fileError}
        >
          <input className={inputCls} type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
        </Field>
        {files.length > 0 && (
          <ul className="divide-y divide-line rounded-md border border-line bg-white text-sm">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center justify-between px-3 py-2">
                <span>{f.name} <span className="text-muted">({fmtBytes(f.size)})</span></span>
                <button type="button" className="font-semibold text-brick" onClick={() => setFiles(files.filter((_, j) => j !== i))}>Remove</button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex gap-3">
          <Button type="submit" disabled={submit.isPending}>{submit.isPending ? 'Submitting…' : 'Submit application'}</Button>
          <Button type="button" variant="secondary" onClick={() => nav(-1)}>Cancel</Button>
        </div>
      </form>
    </>
  );
}
