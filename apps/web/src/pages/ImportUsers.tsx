import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, downloadFile } from '../lib/api';
import { Button, Field, inputCls } from '../components/ui';
import {
  Credentials,
  Grid,
  saveCsv,
  useWork,
  type Summary,
  type Credential,
  type Batch,
} from './Administration';

type Preview = {
  fingerprint: string;
  rows: {
    row: number;
    fullName: string;
    email: string;
    identifier: string;
    result: string;
    message: string;
    data?: {
      role: string;
      department: string;
      sports: string[];
      program?: string;
      academicYear?: string;
      yearOfStudy?: number;
    };
  }[];
};
export default function ImportUsers({ data }: { data: Summary }) {
  const [kind, setKind] = useState('students');
  const [file, setFile] = useState<File>();
  const [update, setUpdate] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [receipt, setReceipt] = useState<{ credentials: Credential[]; batch: Batch }>();
  const { feedback, busy, run } = useWork();
  const root = '/admin/imports/';
  const eligible = preview?.rows.filter((r) => ['Create', 'Update'].includes(r.result)).length ?? 0;
  function send(confirming: boolean) {
    if (!file) return;
    const body = new FormData();
    body.append('file', file);
    body.append('update', String(update));
    if (confirming && preview) {
      if (!confirm('Commit ' + eligible + ' eligible rows? All other rows will be skipped.')) return;
      body.append('fingerprint', preview.fingerprint);
      void run(async () => {
        setReceipt(
          await api<{ credentials: Credential[]; batch: Batch }>(root + kind + '/confirm', { body }),
        );
        setPreview(undefined);
        setFile(undefined);
        setUpdate(false);
      }, 'Import complete.');
    } else void run(async () => setPreview(await api<Preview>(root + kind + '/preview', { body })));
  }
  if (receipt)
    return (
      <>
        {feedback}
        <section className="admin-box">
          <h2>{receipt.batch.fileName}</h2>
          <p>
            {receipt.batch.created} created · {receipt.batch.updated} updated · {receipt.batch.rejected}{' '}
            skipped
          </p>
          <Button
            variant="secondary"
            onClick={() =>
              void run(() => downloadFile(root + receipt.batch.id + '/report', {}, 'SRM-Import-Report.xlsx'))
            }
          >
            Download report
          </Button>
          {receipt.credentials.length ? (
            <Credentials items={receipt.credentials} close={() => setReceipt(undefined)} />
          ) : (
            <Button onClick={() => setReceipt(undefined)}>Done</Button>
          )}
        </section>
      </>
    );
  return (
    <>
      <section className="admin-box">
        <h2>1. Prepare your Excel file</h2>
        <div className="actions">
          {['students', 'staff'].map((k) => (
            <Button
              key={k}
              disabled={busy}
              variant={k === kind ? 'primary' : 'secondary'}
              onClick={() => {
                setKind(k);
                setFile(undefined);
                setPreview(undefined);
                setUpdate(false);
              }}
            >
              {k === 'students' ? 'Students' : 'Staff'}
            </Button>
          ))}
          <Button
            disabled={busy}
            variant="secondary"
            onClick={() =>
              void run(() => downloadFile(root + 'template/' + kind, {}, 'SRM_' + kind + '_Import.xlsx'))
            }
          >
            Download template
          </Button>
        </div>
        <p>
          Keep the original headings. Use one sheet, up to 500 rows and 2 MB. Enter plain values without
          formulas.
        </p>
        <p>
          {kind === 'students'
            ? 'Required fields are register number, full name, email, department, programme and year of study. Blank academic years use the current year.'
            : 'Required fields are employee ID, full name, email, role and department. Use COACH, HOD or GYM_TRAINER. Sports apply to coaches and HODs only.'}
        </p>
        <details>
          <summary>Accepted values</summary>
          <p>
            Departments ·{' '}
            {data.departments
              .filter((d) => d.active)
              .map((d) => d.name)
              .join(', ')}
          </p>
          <p>Sports · {data.sports.map((s) => s.name).join(', ')}. Separate multiple sports with commas.</p>
          <p>
            Academic years · {data.years.map((y) => y.label + (y.isCurrent ? ' (current)' : '')).join(', ')}
          </p>
          <Link to="/admin/setup">Manage departments and years →</Link>
        </details>
      </section>
      <section className="admin-box">
        <h2>2. Validate records</h2>
        <Field label="Excel workbook">
          <input
            className={inputCls}
            key={kind}
            disabled={busy}
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              setFile(e.target.files?.[0]);
              setPreview(undefined);
            }}
          />
        </Field>
        <label className="block">
          <input
            type="checkbox"
            disabled={busy}
            checked={update}
            onChange={(e) => {
              setUpdate(e.target.checked);
              setPreview(undefined);
            }}
          />{' '}
          Update matching accounts and add or reactivate listed sports
        </label>
        <p>
          Updates require the same email, ID and role. Existing passwords, account status, unlisted sports and
          blank optional fields are preserved.
        </p>
        <Button disabled={!file || busy} onClick={() => send(false)}>
          Preview records
        </Button>
      </section>
      {feedback}
      {preview && (
        <section className="admin-box">
          <h2>3. Review {preview.rows.length} rows</h2>
          <div className="actions">
            {['Create', 'Update', 'Invalid', 'Duplicate'].map((k) => (
              <b key={k}>
                {k} · {preview.rows.filter((r) => r.result === k).length}
              </b>
            ))}
          </div>
          <div className="max-h-96 overflow-auto">
            <Grid head={['Row', 'ID', 'Name / email', 'Role / department', 'Fields', 'Result', 'Message']}>
              {preview.rows.map((r) => (
                <tr key={r.row}>
                  <td>{r.row}</td>
                  <td>{r.identifier}</td>
                  <td>
                    {r.fullName}
                    <small className="block">{r.email}</small>
                  </td>
                  <td>
                    {r.data?.role} {r.data?.department}
                  </td>
                  <td>
                    {r.data && (
                      <details>
                        <summary>Details</summary>
                        {Object.entries(r.data).map(([k, v]) => (
                          <p key={k}>
                            {k} · {String(v)}
                          </p>
                        ))}
                      </details>
                    )}
                  </td>
                  <td className={r.message ? 'text-brick' : 'text-emerald-800'}>{r.result}</td>
                  <td>{r.message}</td>
                </tr>
              ))}
            </Grid>
          </div>
          <div className="actions">
            <Button disabled={!eligible || busy} onClick={() => send(true)}>
              Import {eligible} eligible rows
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                saveCsv('Import-errors.csv', [
                  ['Row', 'ID', 'Email', 'Reason'],
                  ...preview.rows
                    .filter((r) => r.message)
                    .map((r) => [String(r.row), r.identifier, r.email, r.message]),
                ])
              }
            >
              Download errors
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setPreview(undefined)}>
              Cancel
            </Button>
          </div>
          {busy && (
            <p>
              Generating credentials may take several minutes. Keep this page open until the passwords appear.
            </p>
          )}
        </section>
      )}
    </>
  );
}
