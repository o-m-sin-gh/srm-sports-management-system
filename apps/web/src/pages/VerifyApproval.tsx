import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { fmtDate } from '../lib/format';
import { Button, Loading } from '../components/ui';

type RecordDetails = {
  referenceNo: string; registerEnding: string; fromDate: string; toDate: string;
  approvedAt: string; onDuty: boolean; digest: string;
};

function FileCheck({ digest }: { digest: string }) {
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  async function check(file?: File) {
    setResult('');
    if (!file) return;
    setBusy(true);
    try {
      const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const hex = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
      setResult(hex === digest ? 'Exact match with the issued PDF.' : 'File mismatch. Request the original PDF from the student.');
    } catch {
      setResult('Unable to compare this file. Open the secure HTTPS version of this page and try again.');
    } finally {
      setBusy(false);
    }
  }
  return <section className="space-y-2 border-t border-line pt-4">
    <label className="block font-semibold">Check the original PDF
      <input type="file" accept="application/pdf" className="mt-2 block w-full text-sm" disabled={busy}
        onChange={e => void check(e.target.files?.[0])} />
    </label>
    <p className="text-sm text-muted">Your browser compares the file locally. Nothing is uploaded.</p>
    <p role="status" className="font-semibold">{busy ? 'Comparing...' : result}</p>
  </section>;
}

export default function VerifyApproval() {
  const token = useLocation().hash.slice(1);
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['verify', token], retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: true,
    queryFn: () => api<RecordDetails>('/applications/verify', { body: { token } }),
  });
  return <main className="mx-auto max-w-xl p-5 sm:py-12">
    <article className="space-y-5 rounded-xl border border-line bg-white p-6 shadow-sm">
      <header className="flex items-center gap-4">
        <img src="/srm-sports.png" alt="" className="size-16" />
        <div><p className="text-sm text-pitch">SRM IST · Department of Sports</p>
          <h1 className="text-3xl">Approval verification</h1></div>
      </header>
      {isFetching ? <Loading /> : error ? <div role="alert" className="space-y-3">
        <p className="text-brick">{error instanceof ApiError && error.status === 404
          ? 'No current approval matches this code.' : 'Unable to contact the verification service.'}</p>
        <Button onClick={() => void refetch()}>Check again</Button>
      </div> : data && <>
        <h2 className="rounded-lg bg-emerald-50 p-3 text-xl text-emerald-800">
          {data.onDuty ? 'On-Duty' : 'Application'} approval confirmed</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-3 text-sm">
          <dt>Reference</dt><dd className="break-all">{data.referenceNo}</dd>
          <dt>Register number</dt><dd>Ending in {data.registerEnding}</dd>
          <dt>Period</dt><dd>{fmtDate(data.fromDate)} to {fmtDate(data.toDate)}</dd>
          <dt>Approved on</dt><dd>{fmtDate(data.approvedAt)}</dd>
        </dl>
        <p>Compare these details with the letter. A QR code can be copied, so check the original PDF to confirm the entire document.</p>
        <FileCheck key={data.digest} digest={data.digest} />
      </>}
    </article>
  </main>;
}
