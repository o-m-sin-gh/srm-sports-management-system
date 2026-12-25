import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { api, downloadFile } from '../lib/api';
import { ErrorNote, Loading } from '../components/ui';
import './analytics.css';

type Item = { id: string; name: string };
type Row = Record<string, string | number | null>;
type Table = { title: string; subtitle: string[]; columns: { key: string; header: string }[]; rows: Row[] };
type Snapshot = {
  year: string;
  options: Record<string, (Item | string)[]>;
  tables: Record<string, Table>;
  totals: Record<string, number | null>;
  prior?: Record<string, number | null>;
  previous: string | null;
  days: { date: string; value: number | null }[];
  od: Record<string, number>;
};
const path = '/reports/analytics';
const label = (v: string) => v.replaceAll('_', ' ');
function Bars({ table, index = 1 }: { table: Table; index?: number }) {
  const max = Math.max(1, ...table.rows.map((r) => Number(r[index])));
  return (
    <article>
      <h3>{table.title}</h3>
      {!table.rows.length && <p>No records in this period.</p>}
      {table.rows.slice(0, 6).map((r, i) => (
        <div className="ax-bar" key={i}>
          <span>{r[0]}</span>
          <div>
            <i style={{ width: (100 * Number(r[index])) / max + '%' }} />
          </div>
          <b>{r[index]}</b>
        </div>
      ))}
    </article>
  );
}
function Ring({ title, counts }: { title: string; counts: Record<string, number> }) {
  const sum = Object.values(counts).reduce((a, b) => a + b, 0);
  const colors =
    title === 'Medal distribution'
      ? ['#e3ad32', '#9caec2', '#c67c48']
      : ['#185ac6', '#039baa', '#7459bf', '#ed8751', '#a95893', '#526782', '#799939'];
  let start = 0;
  const stops = Object.values(counts).map((v, i) => {
    const old = start;
    start += (100 * v) / (sum || 1);
    return colors[i] + ' ' + old + '% ' + start + '%';
  });
  return (
    <article>
      <h3>{title}</h3>
      <div className="ax-ring">
        <div style={{ background: sum ? 'conic-gradient(' + stops.join(',') + ')' : '#e9eff8' }}>
          <b>{sum}</b>
        </div>
        <section>
          {Object.entries(counts).map(([k, v], i) => (
            <p key={k}>
              <i style={{ background: colors[i] }} />
              {label(k)} · {v}
            </p>
          ))}
          {!sum && <p>No records</p>}
        </section>
      </div>
    </article>
  );
}
function Trend({ data }: { data: Snapshot }) {
  const rows = data.tables.monthly.rows.filter((r) => r[1] != null);
  const x = (i: number) => 20 + (360 * i) / Math.max(1, rows.length - 1);
  return (
    <article>
      <h3>Monthly attendance</h3>
      {!rows.length ? (
        <p>No counted attendance.</p>
      ) : (
        <svg viewBox="0 0 400 135" role="img" aria-label="Monthly attendance percentages">
          {[10, 60, 110].map((y) => (
            <path key={y} d={'M 10 ' + y + ' H390'} stroke="#d9e4f5" />
          ))}
          <polyline
            points={rows.map((r, i) => x(i) + ',' + (110 - Number(r[1]))).join(' ')}
            fill="none"
            stroke="#1762cf"
            strokeWidth="3"
          />
          {rows.map((r, i) => (
            <g key={i}>
              <circle cx={x(i)} cy={110 - Number(r[1])} r="4" fill="#117ac4">
                <title>
                  {r[0]} · {r[1]}%
                </title>
              </circle>
              <text fontSize="10" x={x(i)} y={128} textAnchor="middle">
                {String(r[0]).slice(5)}
              </text>
            </g>
          ))}
        </svg>
      )}
      <p>Daily attendance · darker blue means higher attendance</p>
      <div className="ax-heat">
        {data.days.map((d) => (
          <span
            key={d.date}
            title={d.date + ' · ' + (d.value === null ? 'Excused' : d.value + '%')}
            style={{
              background: d.value === null ? '#ddd' : 'rgba(0,86,185,' + (0.1 + (0.9 * d.value) / 100) + ')',
            }}
          />
        ))}
      </div>
    </article>
  );
}

export default function Analytics() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  const { user } = useAuth();
  const [filters, set] = useState<Record<string, string>>({});
  const [tab, select] = useState('annual');
  const [page, turn] = useState(0);
  const [error, fail] = useState<unknown>();
  const [busy, wait] = useState(false);
  const own = user?.role === 'STUDENT',
    gym = user?.role === 'GYM_TRAINER';
  const {
    data: d,
    error: problem,
    isLoading,
  } = useQuery({
    queryKey: ['analytics', user?.id, filters],
    queryFn: () => api<Snapshot>(path, { query: filters }),
    retry: false,
  });
  function change(key: string, value: string) {
    const next = { ...filters };
    if (key === 'year') {
      delete next.student;
      delete next.from;
      delete next.to;
      delete next.half;
      delete next.department;
      delete next.gender;
    }
    if (key === 'half') {
      delete next.from;
      delete next.to;
    }
    if (key === 'from' || key === 'to') delete next.half;
    if (key === 'sport') delete next.coach;
    if (key === 'coach') delete next.sport;
    if (value) next[key] = value;
    else delete next[key];
    set(next);
    turn(0);
    fail(null);
  }
  const field = (key: string, title: string, items: (string | Item)[] = []) => (
    <label>
      {title}
      <select
        value={filters[key] ?? (key === 'year' ? d?.year : '') ?? ''}
        onChange={(e) => change(key, e.target.value)}
      >
        {key !== 'year' && <option value="">All</option>}
        {items.map((item) => {
          const v = typeof item === 'string' ? { name: label(item), id: item } : item;
          return (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          );
        })}
      </select>
    </label>
  );
  async function save(format: string) {
    wait(true);
    fail(null);
    try {
      await downloadFile(
        path,
        { ...filters, year: d?.year, table: tab, format },
        'SRM-' + tab + '.' + format,
      );
    } catch (e) {
      fail(e);
    } finally {
      wait(false);
    }
  }
  const t = d?.tables[tab];
  const o = d?.options;
  const reset = () => {
    set({});
    select('annual');
    turn(0);
    fail(null);
  };
  const student = o?.students.find((s) => typeof s !== 'string' && s.id === filters.student);
  return (
    <div className="ax">
      <header>
        <div>
          <small>SRM SPORTS / {d?.tables.annual.subtitle[0] ?? 'PERFORMANCE'}</small>
          <h1>{own ? 'My performance' : gym ? 'Gym analytics' : 'Sports analytics'}</h1>
          <p>
            {student && typeof student !== 'string'
              ? student.name
              : own
                ? user?.fullName
                : 'Participation, attendance and results'}
          </p>
        </div>
        <button onClick={reset}>Reset filters</button>
      </header>
      {isLoading && <Loading />}
      {problem && <ErrorNote error={problem} />}
      {d && o && t && (
        <>
          <article className="ax-filters">
            {field('year', 'Academic year', o.years)}
            {field('half', 'Year segment', [
              { id: '1', name: 'First half' },
              { id: '2', name: 'Second half' },
            ])}
            {['from', 'to'].map((k) => (
              <label key={k}>
                {k === 'from' ? 'From' : 'To'}
                <input type="date" value={filters[k] ?? ''} onChange={(e) => change(k, e.target.value)} />
              </label>
            ))}
            {field('sport', 'Sport', o.sports)}
            {!own && (
              <>
                {field('department', 'Department', o.departments)}
                {field('gender', 'Gender', o.genders)}
                {field('student', 'Athlete', o.students)}
              </>
            )}
            {!gym && !own && field('coach', 'Coach', o.coaches)}
            {!gym && field('level', 'Competition level', o.levels)}
          </article>
          <p>
            Roster counts cover the academic year. Dates filter activities.{' '}
            {!gym &&
              'Level filters competitions. Attendance includes late arrivals and excludes excused absences.'}{' '}
            {filters.coach && 'Coach filters assigned sports and sessions led.'}
          </p>
          <section className="ax-metrics">
            {Object.entries(d.totals).map(([k, v]) => (
              <article key={k}>
                <small>{k}</small>
                <strong>{v ?? '—'}</strong>
                {d.previous && (
                  <p>
                    {d.previous} · {d.prior?.[k] ?? '—'}
                  </p>
                )}
              </article>
            ))}
          </section>
          {!gym && (
            <section className="ax-grid">
              <Bars table={d.tables.sports} />
              <Trend data={d} />
              <Ring
                title="Medal distribution"
                counts={{
                  Gold: d.totals.Gold ?? 0,
                  Silver: d.totals.Silver ?? 0,
                  Bronze: d.totals.Bronze ?? 0,
                }}
              />
              {d.tables.od && <Ring title="On-duty applications" counts={d.od} />}
              {!own && (
                <>
                  <Bars table={{ ...d.tables.athletes, title: 'Athletes by medals' }} index={6} />
                  <Bars table={d.tables.teams} />
                </>
              )}
            </section>
          )}
          <article className="ax-report">
            <div className="ax-tools">
              <label>
                Report
                <select
                  value={tab}
                  onChange={(e) => {
                    select(e.target.value);
                    turn(0);
                    fail(null);
                  }}
                >
                  {Object.entries(d.tables).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.title}
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={busy} onClick={() => save('xlsx')}>
                Excel
              </button>
              <button disabled={busy} onClick={() => save('pdf')}>
                PDF
              </button>
              <button onClick={() => window.print()}>Print</button>
            </div>
            {!!error && <ErrorNote error={error} />}
            <h3>{t.title}</h3>
            <p>{t.subtitle.join(' · ')}</p>
            <div className="ax-scroll">
              <table>
                <thead>
                  <tr>
                    {t.columns.map((c) => (
                      <th key={c.key}>{c.header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(printing ? t.rows : t.rows.slice(page * 25, page * 25 + 25)).map((r, i) => (
                    <tr key={i}>
                      {t.columns.map((c) => (
                        <td key={c.key}>{r[c.key] ?? '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!t.rows.length && <p>No matching records.</p>}
            <footer>
              <button disabled={!page} onClick={() => turn(page - 1)}>
                Previous
              </button>{' '}
              Page {page + 1} of {Math.max(1, Math.ceil(t.rows.length / 25))}{' '}
              <button disabled={(page + 1) * 25 >= t.rows.length} onClick={() => turn(page + 1)}>
                Next
              </button>
            </footer>
          </article>
        </>
      )}
    </div>
  );
}
