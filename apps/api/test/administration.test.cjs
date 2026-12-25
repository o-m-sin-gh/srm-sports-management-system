// Run from apps/api after building. Uses a fresh, randomly named local schema.
require('dotenv/config');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { PrismaClient } = require('@prisma/client');
const Excel = require('exceljs');
const argon = require('argon2');

test('administration, role boundaries, onboarding and Excel workflow', { timeout: 150000 }, async (t) => {
  const db = new URL(process.env.DATABASE_URL);
  assert(['localhost', '127.0.0.1'].includes(db.hostname) && process.env.NODE_ENV !== 'production');
  const schema = 'admin_test_' + randomUUID().replaceAll('-', '');
  const root = new PrismaClient();
  await root.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
  let server, prisma;
  t.after(async () => {
    server?.close();
    await prisma?.$disconnect();
    await root.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE');
    await root.$disconnect();
  });
  db.searchParams.set('schema', schema);
  process.env.DATABASE_URL = db.href;
  process.env.NODE_ENV = 'test';
  process.env.MAIL_MODE = 'preview';
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
    stdio: 'pipe',
  });
  prisma = require('../dist/src/lib/prisma').prisma;
  assert.equal((await prisma.$queryRawUnsafe('SELECT current_schema() AS name'))[0].name, schema);
  const password = randomUUID();
  const passwordHash = await argon.hash(password);
  const mk = (role) =>
    prisma.user.create({
      data: { role, fullName: role, email: role.toLowerCase() + '@example.org', passwordHash },
    });
  const director = await mk('DIRECTOR');
  const admin = await mk('ADMIN');
  await mk('COACH');
  await prisma.sport.create({ data: { name: 'Cricket' } });
  server = require('../dist/src/app').createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  async function call(path, token, body, status = 200, method = body ? 'POST' : 'GET') {
    const headers = {};
    if (token) headers.authorization = 'Bearer ' + token;
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const r = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/' + path, {
      headers,
      method,
      body,
    });
    if (r.status !== status)
      assert.fail(
        path +
          ' returned ' +
          r.status +
          ' instead of ' +
          status +
          ' ' +
          (r.ok ? '' : (await r.text()).slice(0, 250)),
      );
    if (status === 204) return;
    return r.headers.get('content-type')?.includes('json') ? r.json() : Buffer.from(await r.arrayBuffer());
  }
  const login = async (email, pass = password, newPassword, status = 200) =>
    (await call('auth/login', null, { email, password: pass, newPassword }, status)).accessToken;
  const a = await login(admin.email),
    d = await login(director.email),
    c = await login('coach@example.org');
  await call('admin/users', c, null, 403);
  for (const role of ['HOD', 'GYM_TRAINER']) {
    const staff = await mk(role);
    await call('admin/users', await login(staff.email), null, 403);
  }
  await call('admin/summary', a);
  await call('admin/summary', d);
  const { drain } = require('../dist/src/lib/mail');
  const { notifyMany } = require('../dist/src/lib/notify');
  const inbox = [];
  const capture = async (message) => {
    inbox.push(message);
  };
  const forgot = (address) => call('auth/forgot-password', null, { email: address }, 202);
  assert.deepEqual(await forgot('missing@example.org'), await forgot('coach@example.org'));
  await forgot('coach@example.org');
  await drain(capture);
  assert.equal(inbox.length, 1);
  const recovery = inbox[0].text.split('#')[1];
  const fresh = randomUUID();
  const redeem = (token, status) => call('auth/reset-password', null, { token, password: fresh }, status);
  await redeem(recovery.slice(0, -1) + (recovery.endsWith('0') ? '1' : '0'), 400);
  await redeem(recovery, 200);
  await redeem(recovery, 400);
  await call('auth/me', c, null, 401);
  await login('coach@example.org', fresh);
  await notifyMany(prisma, [admin.id], { type: 'RESULT', title: 'Private', body: 'Secret details' });
  await drain(capture);
  assert.equal(inbox.length, 3);
  const expired = await prisma.emailJob.create({
    data: {
      userId: admin.id,
      kind: 'RESET',
      version: admin.sessionVersion,
      createdAt: new Date(Date.now() - 31 * 60000),
    },
  });
  await redeem(expired.id + '.' + require('../dist/src/lib/mail').signature(expired), 400);
  await drain(capture);
  assert.equal(inbox.length, 3);
  assert(inbox.some((m) => m.to === admin.email && !m.text.includes('Secret details')));
  await call('admin/audit', a, null, 403);
  await call('admin/users/' + director.id + '/reset', a, {}, 403);
  await call('admin/status', a, { ids: [director.id], status: 'INACTIVE' }, 403);
  await call('applications', a, null, 403);
  await call('applications/' + randomUUID() + '/decision', a, { action: 'APPROVE' }, 403);
  await call('competitions/' + randomUUID() + '/results/verify', a, {}, 403);
  await call('admin/departments', a, { name: 'CSE', active: true }, 204);
  await call(
    'admin/years',
    a,
    { label: '2026-27', startDate: '2026-07-01', endDate: '2027-06-30', isCurrent: true },
    204,
  );
  const input = {
    email: 'second@example.org',
    identifier: 'EMP002',
    fullName: 'Second Admin',
    role: 'ADMIN',
    department: 'Sports',
  };
  await call('admin/users', a, input, 403);
  const other = await call('admin/users', d, input, 201);
  const directory = await call('admin/users', a);
  assert(!directory.items.some((u) => ['ADMIN', 'DIRECTOR'].includes(u.role)));
  assert(!JSON.stringify(directory).includes(passwordHash));
  await call('admin/users/' + other.id + '/reset', a, {}, 403);
  async function upload(kind, rows, update = false) {
    const book = new Excel.Workbook();
    await book.xlsx.load(await call('admin/imports/template/' + kind, a));
    book.worksheets[0].addRows(rows);
    const bytes = await book.xlsx.writeBuffer();
    const submit = (fingerprint, status) => {
      const f = new FormData();
      f.append('file', new Blob([bytes]), 'test.xlsx');
      f.append('update', String(update));
      if (fingerprint) f.append('fingerprint', fingerprint);
      return call('admin/imports/' + kind + (fingerprint ? '/confirm' : '/preview'), a, f, status);
    };
    return { preview: await submit(), submit };
  }
  const student = ['RA01', 'Test Student', 'student@example.org', 'CSE', 'B.Tech', 2, 'Cricket'];
  const { preview, submit } = await upload('students', [
    student,
    ['RA02', 'Invalid', 'bad', 'CSE', 'B.Tech', 2],
    student.map((v, i) => (i === 0 ? 'RA03' : i === 2 ? 's3@example.org' : v)),
  ]);
  assert.deepEqual(
    preview.rows.map((r) => r.result),
    ['Create', 'Invalid', 'Create'],
  );
  assert.equal(await prisma.studentProfile.count(), 0);
  await submit('wrong', 409);
  const { credentials, batch } = await submit(preview.fingerprint, 201);
  assert.equal(credentials.length, 2);
  assert.notEqual(credentials[0].password, credentials[1].password);
  assert.equal(await prisma.sportEnrollment.count(), 2);
  await submit(preview.fingerprint, 409);
  assert.equal((await upload('students', [student])).preview.rows[0].result, 'Duplicate');
  const change = await upload('students', [[student[0], 'Updated Name', ...student.slice(2)]], true);
  assert.equal(change.preview.rows[0].result, 'Update');
  await change.submit(change.preview.fingerprint, 201);
  const staff = await upload('staff', [
    ['E01', 'Head', 'head@example.org', 'HOD', 'Sports', 'Cricket'],
    ['E02', 'Blocked', 'blocked@example.org', 'DIRECTOR', 'Sports'],
  ]);
  assert.deepEqual(
    staff.preview.rows.map((r) => r.result),
    ['Create', 'Invalid'],
  );
  await staff.submit(staff.preview.fingerprint, 201);
  assert.equal(await prisma.hodScope.count(), 1);
  assert((await call('admin/imports/' + batch.id + '/report', d)).length > 100);
  assert((await call('admin/users?export=xlsx&role=STUDENT', a)).length > 100);
  const { email, password: tmp } = credentials[0];
  await login(email, tmp, undefined, 403);
  const token = await login(email, tmp, password);
  await call('admin/users', token, null, 403);
  await login(email, tmp, undefined, 401);
  const me = await call('auth/me', token);
  assert.equal(me.fullName, 'Updated Name');
  const analytics = 'reports/analytics';
  const snapshot = await call(analytics, d);
  assert.equal(snapshot.totals.Athletes, 2);
  assert.equal(snapshot.totals['Attendance %'], null);
  assert.equal((await call(analytics, a)).tables.athletes.rows.length, 2);
  const sportId = snapshot.options.sports[0].id;
  const coachId = (await prisma.staffProfile.findFirstOrThrow()).id;
  const startDate = new Date('2026-08-01T12:00:00Z');
  const endDate = new Date(+startDate + 3600000);
  const cup = await prisma.competition.create({
    data: {
      name: 'College Cup',
      sportId,
      startDate,
      endDate,
      academicYearId: snapshot.year,
      createdById: director.id,
      level: 'INTER_UNIVERSITY',
    },
  });
  for (const player of snapshot.options.students) {
    const entry = await prisma.competitionEntry.create({
      data: { studentId: player.id, competitionId: cup.id, teamName: 'Blue' },
    });
    await prisma.result.create({
      data: {
        entryId: entry.id,
        medal: 'GOLD',
        verifiedAt: endDate,
        submittedById: director.id,
        verifiedById: director.id,
      },
    });
  }
  for (const status of ['LATE', 'ABSENT', 'EXCUSED']) {
    const session = await prisma.trainingSession.create({
      data: { sportId, coachId, title: status, startsAt: startDate, endsAt: endDate },
    });
    await prisma.attendanceRecord.create({
      data: { studentId: me.student.id, sessionId: session.id, status, markedById: director.id },
    });
  }
  const summary = await call(analytics, d);
  assert.equal(summary.totals.Gold, 1);
  assert.equal(summary.totals['Attendance %'], 50);
  assert.equal(summary.tables.athletes.rows.filter((r) => r[6] === 1).length, 2);
  assert.equal((await call(analytics, token)).tables.results.rows.length, 1);
  assert.equal((await call(analytics + '?student=someone-else', token)).totals.Athletes, 0);
  assert.equal((await call(analytics, token)).tables.athletes.rows[0][0], me.fullName);
  assert.equal((await call(analytics + '?half=2', d)).tables.annual.subtitle[0].includes('2027-01-01'), true);
  await call(analytics + '?from=2025-01-01', d, null, 400);
  for (const staffToken of [await login('coach@example.org', fresh), await login('hod@example.org')]) {
    assert.equal((await call(analytics, staffToken)).totals.Athletes, 0);
    await call(analytics + '?sport=' + snapshot.options.sports[0].id, staffToken, null, 403);
    await call(analytics + '?table=od&format=pdf', staffToken, null, 403);
  }
  const trainer = await login('gym_trainer@example.org');
  assert.deepEqual(Object.keys((await call(analytics, trainer)).tables), ['annual', 'gym']);
  const pdf = await call(analytics + '?table=annual&format=pdf', d);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  const book = new Excel.Workbook();
  await book.xlsx.load(await call(analytics + '?table=athletes&format=xlsx', token));
  assert.ok(book.worksheets[0].rowCount > 1);
  const hod = await prisma.user.findUniqueOrThrow({ where: { email: 'hod@example.org' } });
  await prisma.staffProfile.create({
    data: { userId: hod.id, employeeId: 'HOD-CURRENT', hodScopes: { create: { sportId } } },
  });
  const hodToken = await login(hod.email);
  const application = { studentId: me.student.id, subject: 'Test', reason: 'Test request',
    fromDate: startDate, toDate: endDate };
  await prisma.application.createMany({ data: [
    { ...application, referenceNo: 'TEST-OD', type: 'ON_DUTY' },
    { ...application, referenceNo: 'TEST-PRIVATE', type: 'MEDICAL_LEAVE' },
  ] });
  assert.equal((await call('applications', token)).total, 2);
  assert.equal((await call('applications', d)).total, 2);
  await call('applications', a, null, 403);
  const visible = await call('applications', hodToken);
  assert.equal(visible.total, 1);
  assert.equal(visible.items[0].type, 'ON_DUTY');
  await prisma.academicYear.update({ where: { id: snapshot.year }, data: { isCurrent: false } });
  await call('applications/' + visible.items[0].id, hodToken, null, 404);
  await prisma.academicYear.update({ where: { id: snapshot.year }, data: { isCurrent: true } });
  await call('admin/users', token, null, 403);
  await call('admin/status', a, { ids: [me.id], status: 'INACTIVE' }, 204);
  await call('auth/me', token, null, 401);
  await call('admin/status', a, { ids: [me.id], status: 'ACTIVE' }, 204);
  await call('auth/me', token, null, 401);
  const reset = await call('admin/users/' + me.id + '/reset', a, {});
  await login(email, password, undefined, 401);
  await login(email, reset.password, undefined, 403);
  // Exercise the same transport as the browser against this disposable schema.
  const post = (path, body, headers = {}) => fetch('http://127.0.0.1:' + server.address().port + '/api/v1/' + path,
    { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body });
  assert.equal((await post('auth/login', '{')).status, 400);
  assert.equal((await post('auth/login', '{}', { Origin: 'https://untrusted.invalid' })).status, 403);
  assert.equal((await post('auth/login', JSON.stringify({ text: 'x'.repeat(1048576) }))).status, 413);
  const signedIn = await post('auth/login', JSON.stringify({ email: admin.email, password }));
  const cookie = signedIn.headers.get('set-cookie').split(';')[0];
  const refreshed = await post('auth/refresh', '{}', { cookie });
  assert.equal(refreshed.status, 200);
  const access = (await refreshed.json()).accessToken;
  await call('auth/me', access);
  assert.equal((await post('auth/refresh', '{}', { cookie })).status, 401);
  await call('auth/me', access, null, 401);
  await call('applications', trainer, null, 403);
  const session = await post('auth/login', JSON.stringify({ email: admin.email, password }));
  const signOut = await post('auth/logout', '{}', { cookie: session.headers.get('set-cookie').split(';')[0] });
  assert.equal(signOut.status, 204);
  assert.equal(await prisma.auditLog.count({ where: { action: 'auth.logout', actorId: admin.id } }), 1);
  const logs = await call('admin/audit', d);
  assert(logs.items.some((l) => l.action === 'import.confirm'));
  assert(!JSON.stringify(logs).includes(tmp));
});
