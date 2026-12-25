import { uploadLimit } from '../../lib/uploads';
import { Router, type Response } from 'express';
import { createHash } from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import type { Db } from '../../lib/db';
import { badRequest, conflict, HttpError, notFound } from '../../lib/errors';
import { asyncHandler as wrap } from '../../middleware/auth';
import { account, catalogs, ordinary, resolve, save, temporary, type Input } from './accounts';

const router = Router();
const kind = z.enum(['students', 'staff']);
type Kind = z.infer<typeof kind>;
const columns = {
  students: [
    'Register Number',
    'Full Name',
    'Email',
    'Department',
    'Programme',
    'Year',
    'Sport',
    'Academic Year',
    'Mobile',
    'Section',
    'Gender',
    'Position',
  ],
  staff: [
    'Employee ID',
    'Full Name',
    'Email',
    'Role',
    'Department',
    'Assigned Sport',
    'Mobile',
    'Designation',
  ],
};
export async function workbook(res: Response, title: string, headers: string[], rows: unknown[][]) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = headers.map((header) => ({
    header,
    width: header === 'Message' ? 55 : 26,
    style: { numFmt: '@' },
  }));
  sheet.getRow(1).eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0054A6' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  });
  rows.forEach((row) => sheet.addRow(row.map((v) => (v == null ? '' : String(v)))));
  res.attachment('SRM_' + title + '.xlsx').send(Buffer.from(await book.xlsx.writeBuffer()));
}

router.get(
  '/template/:kind',
  wrap(async (req, res) => {
    const k = kind.parse(req.params.kind);
    await workbook(res, k === 'students' ? 'Student_Import' : 'Staff_Import', columns[k], []);
  }),
);
const upload = multer({ limits: { files: 1, fileSize: 2 * 1024 * 1024, fields: 4, fieldSize: 256 } });
type Row = {
  row: number;
  identifier: string;
  email: string;
  fullName: string;
  result: 'Create' | 'Update' | 'Duplicate' | 'Invalid';
  message: string;
  data?: Input;
  id?: string;
  revision?: string;
};
async function parse(file: Express.Multer.File | undefined, k: Kind) {
  if (!file || !file.originalname.toLowerCase().endsWith('.xlsx'))
    throw badRequest('Choose an .xlsx workbook.');
  const book = new ExcelJS.Workbook();
  try {
    const archive = await JSZip.loadAsync(file.buffer);
    const files = Object.values(archive.files);
    if (
      files.length > 100 ||
      files.some((f) => /vbaProject|^xl\/(media|embeddings|externalLinks)\//i.test(f.name))
    )
      throw Error();
    let bytes = 0;
    for (const f of files) {
      if (f.dir) continue;
      await new Promise<void>((resolve, reject) => {
        const stream = f.nodeStream();
        stream.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 12 * 1024 * 1024) {
            stream.pause();
            reject(new Error('Workbook too large'));
          }
        });
        stream.once('end', resolve);
        stream.once('error', reject);
      });
    }
    await book.xlsx.load(Uint8Array.from(file.buffer).buffer);
  } catch {
    throw badRequest('Invalid or oversized workbook. Use the template without embedded files.');
  }
  const sheet = book.worksheets[0];
  const headers = columns[k];
  if (
    !sheet ||
    book.worksheets.length !== 1 ||
    sheet.rowCount > 501 ||
    sheet.columnCount > headers.length ||
    headers.some(
      (h, i) =>
        sheet
          .getRow(1)
          .getCell(i + 1)
          .text.trim() !== h,
    )
  )
    throw badRequest('Use one sheet with the original template headings and at most 500 data rows.');
  const rows: Row[] = [];
  sheet.eachRow((row, n) => {
    if (n === 1) return;
    const values = headers.map((_, i) => row.getCell(i + 1));
    const fields = values.map((c) => c.text.trim());
    if (fields.every((v) => !v) && !values.some((v) => v.formula)) return;
    const [identifier, fullName, email] = fields;
    const entry: Row = {
      row: n,
      identifier: identifier.slice(0, 80).toUpperCase(),
      fullName: fullName.slice(0, 100),
      email: email.slice(0, 254).toLowerCase(),
      result: 'Invalid',
      message: '',
    };
    rows.push(entry);
    if (
      values.some(
        (c) => c.value != null && typeof c.value === 'object' && c.type !== ExcelJS.ValueType.Hyperlink,
      )
    ) {
      entry.message = 'Only plain text and numbers are allowed. Remove formulas.';
      return;
    }
    const sports = (v: string) =>
      v
        .split(/[,;|]/)
        .map((x) => x.trim())
        .filter(Boolean);
    const input =
      k === 'students'
        ? {
            role: 'STUDENT',
            department: fields[3],
            program: fields[4],
            yearOfStudy: fields[5],
            sports: sports(fields[6]),
            academicYear: fields[7],
            phone: fields[8] || undefined,
            section: fields[9] || undefined,
            gender: fields[10] || undefined,
            position: fields[11] || undefined,
          }
        : {
            role: fields[3].toUpperCase(),
            department: fields[4],
            sports: sports(fields[5]),
            phone: fields[6] || undefined,
            designation: fields[7] || undefined,
          };
    if (k === 'staff' && !['COACH', 'HOD', 'GYM_TRAINER'].includes(input.role)) {
      entry.message = 'Allowed staff roles: COACH, HOD, GYM_TRAINER';
      return;
    }
    const parsed = account.safeParse({ identifier, fullName, email, ...input });
    if (!parsed.success)
      entry.message = parsed.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', ');
    else entry.data = parsed.data;
  });
  if (!rows.length) throw badRequest('No data rows found.');
  return rows;
}

async function plan(db: Db, source: Row[], update: boolean) {
  const c = await catalogs(db);
  const ids = source.map((r) => r.identifier);
  const existing = await db.user.findMany({
    where: {
      OR: [
        { email: { in: source.map((r) => r.email), mode: 'insensitive' } },
        { student: { registerNo: { in: ids, mode: 'insensitive' } } },
        { staff: { employeeId: { in: ids, mode: 'insensitive' } } },
      ],
    },
    select: {
      id: true,
      email: true,
      role: true,
      updatedAt: true,
      student: { select: { registerNo: true } },
      staff: { select: { employeeId: true } },
    },
  });
  const rows = source.map((raw) => {
    const row = { ...raw };
    const d = row.data;
    if (!d) return row;
    try {
      resolve(d, c);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      row.message = e.message;
      return row;
    }
    if (source.some((x) => x.row !== row.row && (x.identifier === d.identifier || x.email === d.email))) {
      row.result = 'Duplicate';
      row.message = 'Repeated email or ID in workbook';
      return row;
    }
    const matches = existing.filter(
      (u) =>
        u.email.toLowerCase() === d.email ||
        (u.student?.registerNo ?? u.staff?.employeeId)?.toUpperCase() === d.identifier,
    );
    if (!matches.length) {
      row.result = 'Create';
      return row;
    }
    const u = matches[0];
    if (
      update &&
      matches.length === 1 &&
      ordinary.includes(u.role) &&
      u.email === d.email &&
      u.role === d.role &&
      (u.student?.registerNo ?? u.staff?.employeeId) === d.identifier
    ) {
      row.result = 'Update';
      row.id = u.id;
      row.revision = u.updatedAt.toISOString();
      return row;
    }
    row.result = 'Duplicate';
    row.message = update ? 'ID, email and role must all match' : 'Email or ID already exists';
    return row;
  });
  const fingerprint = createHash('sha256').update(JSON.stringify({ rows, c, update })).digest('hex');
  return { rows, fingerprint, c };
}

router.post(
  '/:kind/preview',
  uploadLimit,
  upload.single('file'),
  wrap(async (req, res) => {
    const source = await parse(req.file, kind.parse(req.params.kind));
    const { rows, fingerprint } = await plan(prisma, source, req.body.update === 'true');
    res.json({ fingerprint, rows: rows.map(({ id, revision, ...row }) => row) });
  }),
);

router.post(
  '/:kind/confirm',
  uploadLimit,
  upload.single('file'),
  wrap(async (req, res) => {
    const k = kind.parse(req.params.kind);
    const source = await parse(req.file, k);
    const update = req.body.update === 'true';
    const preview = await plan(prisma, source, update);
    const stale = () => conflict('Data changed since preview. Preview the workbook again.');
    if (req.body.fingerprint !== preview.fingerprint) throw stale();
    if (!preview.rows.some((r) => ['Create', 'Update'].includes(r.result)))
      throw badRequest('No eligible records.');
    // Hash outside the transaction, sequentially to bound Argon2 memory.
    const credentials = new Map<number, Awaited<ReturnType<typeof temporary>>>();
    for (const row of preview.rows) if (row.result === 'Create') credentials.set(row.row, await temporary());
    const result = await prisma.$transaction(
      async (tx) => {
        const { rows, c, fingerprint } = await plan(tx, source, update);
        if (fingerprint !== preview.fingerprint) throw stale();
        const created = credentials.size,
          updated = rows.filter((r) => r.result === 'Update').length;
        const batch = await tx.importBatch.create({
          data: {
            actorId: req.user!.id,
            fileName: req.file!.originalname.slice(0, 180),
            kind: k,
            created,
            updated,
            rejected: rows.length - created - updated,
            records: {
              create: rows.map(({ row, identifier, result, message }) => ({
                row,
                identifier,
                result,
                message,
              })),
            },
          },
        });
        const issued = [];
        for (const row of rows) {
          if (!row.data || !['Create', 'Update'].includes(row.result)) continue;
          const cred = credentials.get(row.row);
          await save(tx, req, row.data, c, cred, row.id, true);
          if (cred) issued.push({ email: row.data.email, password: cred.password });
        }
        await audit(tx, {
          req,
          action: 'import.confirm',
          entityType: 'ImportBatch',
          entityId: batch.id,
          metadata: { created, updated, rejected: batch.rejected },
        });
        return { batch, credentials: issued };
      },
      { timeout: 120000, isolationLevel: 'Serializable' },
    );
    res.status(201).json(result);
  }),
);

router.get(
  '/',
  wrap(async (req, res) => {
    const page = z.coerce.number().int().positive().max(100000).default(1).parse(req.query.page);
    const where = req.user!.role === 'DIRECTOR' ? {} : { actorId: req.user!.id };
    const items = await prisma.importBatch.findMany({
      where,
      include: { actor: { select: { fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 25,
      skip: (page - 1) * 25,
    });
    res.json({ items, total: await prisma.importBatch.count({ where }), page, pageSize: 25 });
  }),
);
router.get(
  '/:id/report',
  wrap(async (req, res) => {
    const batch = await prisma.importBatch.findFirst({
      where: {
        id: z.string().uuid().parse(req.params.id),
        actorId: req.user!.role === 'DIRECTOR' ? undefined : req.user!.id,
      },
      include: { records: { orderBy: { row: 'asc' } } },
    });
    if (!batch) throw notFound('Import not found');
    await workbook(
      res,
      'Import_Report',
      ['Row', 'ID', 'Result', 'Message'],
      batch.records.map((r) => [r.row, r.identifier, r.result, r.message]),
    );
  }),
);
export default router;
