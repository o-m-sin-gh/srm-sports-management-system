import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api, downloadFile } from '../lib/api';
import { fmtDateTime, ROLE_LABEL } from '../lib/format';
import type { Paged, Role } from '../lib/types';
import { Button, ErrorNote, Field, inputCls, Loading } from '../components/ui';
import { Pagination } from '../components/Pagination';
import { Credentials, Grid, useWork, type Credential, type Summary } from './Administration';

type Row = {
  id: string;
  fullName: string;
  identifier: string;
  email: string;
  role: Role;
  status: string;
  phone: string | null;
  department: string | null;
  program?: string;
  yearOfStudy?: number;
  section?: string;
  gender?: string;
  designation?: string;
  updatedAt: string;
  temporaryUntil: string | null;
  lastLoginAt: string | null;
  sports: string[];
  enrollments?: { year: string; sport: string; position: string | null }[];
};
const staff: Role[] = ['COACH', 'HOD', 'GYM_TRAINER'];
const options = (director: boolean): Role[] =>
  director ? ['STUDENT', ...staff, 'ADMIN', 'DIRECTOR'] : ['STUDENT', ...staff];

function Editor({
  row,
  data,
  initial,
  director,
  onSave,
  close,
  busy,
}: {
  row?: Row;
  data: Summary;
  initial: Role;
  director: boolean;
  onSave: (body: Record<string, unknown>) => void;
  close: () => void;
  busy: boolean;
}) {
  const [role, setRole] = useState(row?.role ?? initial);
  const [year, setYear] = useState(data.years.find((y) => y.isCurrent)?.label ?? '');
  const student = role === 'STUDENT';
  const allowed = row ? (staff.includes(row.role) ? staff : [row.role]) : options(director);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const values: Record<string, unknown> = { role, updatedAt: row?.updatedAt };
    form.forEach((v, k) => {
      values[k] = v;
    });
    values.sports = form.getAll('sports');
    if (!form.get('position')) delete values.position;
    if (row && !confirm('Save changes to ' + row.fullName + '?')) return;
    onSave(values);
  }
  return (
    <form className="admin-box" onSubmit={submit}>
      <h2>{row ? 'Edit account' : 'Create account'}</h2>
      <div className="admin-fields">
        <Field label="Account type">
          <select
            className={inputCls}
            name="role"
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
          >
            {allowed.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={student ? 'Register number' : 'Employee ID'}>
          <input
            className={inputCls}
            name="identifier"
            required
            maxLength={60}
            defaultValue={row?.identifier}
          />
        </Field>
        <Field label="Full name">
          <input className={inputCls} name="fullName" required minLength={2} defaultValue={row?.fullName} />
        </Field>
        <Field label="Email">
          <input className={inputCls} name="email" type="email" required defaultValue={row?.email} />
        </Field>
        <Field label="Phone (optional)">
          <input className={inputCls} name="phone" defaultValue={row?.phone ?? ''} />
        </Field>
        <Field label="Department">
          <select className={inputCls} name="department" required defaultValue={row?.department ?? ''}>
            <option value="">Choose department</option>
            {data.departments
              .filter((d) => d.active)
              .map((d) => (
                <option key={d.name}>{d.name}</option>
              ))}
          </select>
        </Field>
        {student ? (
          <>
            <Field label="Programme">
              <input className={inputCls} name="program" required defaultValue={row?.program} />
            </Field>
            <Field label="Year of study">
              <input
                className={inputCls}
                name="yearOfStudy"
                type="number"
                min={1}
                max={12}
                required
                defaultValue={row?.yearOfStudy}
              />
            </Field>
            <Field label="Section">
              <input className={inputCls} name="section" defaultValue={row?.section ?? ''} />
            </Field>
            <Field label="Gender (optional)">
              <input className={inputCls} name="gender" defaultValue={row?.gender ?? ''} />
            </Field>
            <Field label="Academic year">
              <select
                className={inputCls}
                name="academicYear"
                value={year}
                onChange={(e) => setYear(e.target.value)}
              >
                {!year && <option value="">Choose year</option>}
                {data.years.map((y) => (
                  <option key={y.id}>{y.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Position for selected sports">
              <input className={inputCls} name="position" placeholder="Keep existing" />
            </Field>
          </>
        ) : (
          <Field label="Designation">
            <input className={inputCls} name="designation" defaultValue={row?.designation ?? ''} />
          </Field>
        )}
      </div>
      {['STUDENT', 'HOD', 'COACH'].includes(role) && (
        <fieldset key={role + year}>
          <legend className="font-bold">
            {student ? 'Add or reactivate enrollments' : 'Assigned sports'}
          </legend>
          <p>
            {student
              ? 'Remove or pause enrollments from the sport roster.'
              : 'Saving replaces this staff member’s sport assignments.'}
          </p>
          <div className="actions">
            {data.sports.map((s) => (
              <label key={s.id}>
                <input
                  type="checkbox"
                  name="sports"
                  value={s.name}
                  defaultChecked={!student && role === row?.role && row.sports.includes(s.name)}
                />{' '}
                {s.name}
              </label>
            ))}
          </div>
          {student &&
            row?.enrollments?.map((e) => (
              <small className="block" key={e.year + e.sport}>
                {e.year} · {e.sport} {e.position}
              </small>
            ))}
        </fieldset>
      )}
      <div className="actions">
        <Button disabled={busy}>{row ? 'Save changes' : 'Create and issue password'}</Button>
        <Button disabled={busy} type="button" variant="secondary" onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export default function Directory({ data }: { data: Summary }) {
  const { user } = useAuth();
  const director = user?.role === 'DIRECTOR';
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [edit, setEdit] = useState<Row>();
  const [detail, setDetail] = useState<Row>();
  const [secret, setSecret] = useState<Credential>();
  const { busy, run, feedback } = useWork();
  const q = useQuery({
    queryKey: ['admin', 'users', filters, page],
    queryFn: () => api<Paged<Row>>('/admin/users', { query: { ...filters, page } }),
  });
  const initial = options(director).find((x) => x === params.get('new'));
  const close = () => {
    setParams({});
    setEdit(undefined);
    setDetail(undefined);
  };
  const filter = (k: string, v: string) => {
    setFilters({ ...filters, [k]: v });
    setPage(1);
    setSelected([]);
  };
  const eligible = q.data?.items.filter((x) => x.id !== user?.id) ?? [];
  const change = (status: string) => {
    if (
      confirm(
        'Set ' + selected.length + ' selected account(s) to ' + status + ' and end their current sessions?',
      )
    )
      void run(async () => {
        await api('/admin/status', { body: { ids: selected, status } });
        setSelected([]);
      }, 'Account status updated.');
  };
  const select = (key: string, label: string, values: string[][]) => (
    <select
      aria-label={label}
      className={inputCls}
      value={filters[key] ?? ''}
      onChange={(e) => filter(key, e.target.value)}
    >
      <option value="">{label}</option>
      {values.map(([value, text]) => (
        <option value={value} key={value}>
          {text}
        </option>
      ))}
    </select>
  );
  return (
    <>
      {feedback}
      {secret ? (
        <Credentials items={[secret]} close={() => setSecret(undefined)} />
      ) : edit || initial ? (
        <Editor
          key={edit?.id ?? initial}
          row={edit}
          initial={initial ?? 'STUDENT'}
          data={data}
          director={director}
          busy={busy}
          close={close}
          onSave={(body) =>
            void run(
              async () => {
                if (edit) await api('/admin/users/' + edit.id, { method: 'PATCH', body });
                else setSecret(await api<Credential>('/admin/users', { body }));
                close();
                setSelected([]);
              },
              edit ? 'Account updated.' : 'Account created.',
            )
          }
        />
      ) : detail ? (
        <section className="admin-box">
          <h2>{detail.fullName}</h2>
          <div className="admin-fields">
            {Object.entries({
              ID: detail.identifier,
              Email: detail.email,
              Phone: detail.phone,
              Role: ROLE_LABEL[detail.role],
              Status: detail.status,
              Department: detail.department,
              Designation: detail.designation,
              Programme: detail.program,
              Year: detail.yearOfStudy,
              Section: detail.section,
              Gender: detail.gender,
              Sports: detail.sports.join(', '),
              'Last login': detail.lastLoginAt ? fmtDateTime(detail.lastLoginAt) : 'Never',
              'Temporary password expires': detail.temporaryUntil ? fmtDateTime(detail.temporaryUntil) : null,
            }).map(([k, v]) =>
              v ? (
                <div key={k}>
                  <small className="block">{k}</small>
                  {v}
                </div>
              ) : null,
            )}
          </div>
          {detail.enrollments?.map((e) => (
            <p key={e.year + e.sport}>
              {e.year} · {e.sport} {e.position}
            </p>
          ))}
          <div className="actions">
            {detail.id !== user?.id && (
              <>
                <Button onClick={() => setEdit(detail)}>Edit</Button>
                <Button
                  variant="secondary"
                  disabled={busy || detail.status !== 'ACTIVE'}
                  onClick={() => {
                    if (confirm('Reset the password and sign ' + detail.email + ' out on all devices?'))
                      void run(async () => {
                        setSecret(
                          await api<Credential>('/admin/users/' + detail.id + '/reset', { method: 'POST' }),
                        );
                        close();
                      }, 'New temporary password issued.');
                  }}
                >
                  Reset password
                </Button>
              </>
            )}
            {director && <Link to={'/admin/audit?actorId=' + detail.id}>View activity</Link>}
            <Button variant="ghost" onClick={close}>
              Back to users
            </Button>
          </div>
        </section>
      ) : (
        <section className="admin-box">
          <div className="actions">
            <Button onClick={() => setParams({ new: 'STUDENT' })}>Add student</Button>
            <Button onClick={() => setParams({ new: 'COACH' })}>Add staff</Button>
            {director && <Button onClick={() => setParams({ new: 'ADMIN' })}>Add Administrator</Button>}
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  downloadFile('/admin/users', { ...filters, export: 'xlsx' }, 'SRM-Directory.xlsx'),
                )
              }
            >
              Export filtered Excel
            </Button>
          </div>
          <div className="admin-fields">
            <input
              aria-label="Search directory"
              className={inputCls}
              placeholder="Name, ID or email"
              value={filters.q ?? ''}
              onChange={(e) => filter('q', e.target.value)}
            />
            {select('role', 'All roles', [
              ['STAFF', 'All staff'],
              ...options(director).map((r) => [r, ROLE_LABEL[r]]),
            ])}
            {select(
              'department',
              'All departments',
              data.departments.map((d) => [d.name, d.name]),
            )}
            {select(
              'status',
              'All statuses',
              ['ACTIVE', 'INACTIVE', 'SUSPENDED'].map((s) => [s, s]),
            )}
            {select(
              'sport',
              'All sports',
              data.sports.map((s) => [s.id, s.name]),
            )}
            {select(
              'year',
              'All enrollment years',
              data.years.map((y) => [y.id, y.label]),
            )}
          </div>
          <div className="actions">
            <strong>{q.data?.total ?? '…'} accounts</strong>
            <Button
              variant="ghost"
              onClick={() => {
                setFilters({});
                setPage(1);
                setSelected([]);
              }}
            >
              Clear filters
            </Button>
            {!!selected.length && (
              <>
                <span>{selected.length} selected</span>
                <Button disabled={busy} onClick={() => change('ACTIVE')}>
                  Activate
                </Button>
                <Button disabled={busy} variant="danger" onClick={() => change('INACTIVE')}>
                  Deactivate
                </Button>
              </>
            )}
          </div>
          {q.isLoading ? (
            <Loading />
          ) : q.error ? (
            <ErrorNote error={q.error} />
          ) : (
            q.data && (
              <>
                <Grid
                  head={[
                    <input
                      type="checkbox"
                      aria-label="Select page"
                      checked={!!eligible.length && eligible.every((x) => selected.includes(x.id))}
                      onChange={(e) => setSelected(e.target.checked ? eligible.map((x) => x.id) : [])}
                    />,
                    'Name / ID',
                    'Role',
                    'Department',
                    'Status',
                    'Last login',
                    'Actions',
                  ]}
                >
                  {q.data.items.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={'Select ' + u.fullName}
                          disabled={u.id === user?.id}
                          checked={selected.includes(u.id)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked ? [...selected, u.id] : selected.filter((id) => id !== u.id),
                            )
                          }
                        />
                      </td>
                      <td>
                        <b>{u.fullName}</b>
                        <small className="block">
                          {u.identifier} · {u.email}
                        </small>
                      </td>
                      <td>{ROLE_LABEL[u.role]}</td>
                      <td>{u.department ?? '–'}</td>
                      <td>
                        <span className={u.status === 'ACTIVE' ? 'text-emerald-800' : 'text-brick'}>
                          {u.status}
                        </span>
                        {u.temporaryUntil && <small className="block">Setup pending</small>}
                      </td>
                      <td>{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never'}</td>
                      <td>
                        <Button variant="ghost" onClick={() => setDetail(u)}>
                          View
                        </Button>
                        {u.id !== user?.id && (
                          <Button variant="ghost" onClick={() => setEdit(u)}>
                            Edit
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </Grid>
                <Pagination
                  {...q.data}
                  onChange={(p) => {
                    setPage(p);
                    setSelected([]);
                  }}
                />
              </>
            )
          )}
        </section>
      )}
    </>
  );
}
