import { env } from '../../config/env';
import { createHash, randomBytes, randomInt, randomUUID } from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  ApplicationStatus,
  ApplicationType,
  DirectorAction,
  Prisma,
  Role,
} from '@prisma/client';
import { audit } from '../../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { notifyMany } from '../../lib/notify';
import { generateApprovalPdf } from '../../lib/pdf';
import { fmtIST } from '../../lib/time';
import { prisma } from '../../lib/prisma';
import { deleteObject, putObject, signedDownloadUrl } from '../../lib/storage';
import { asyncHandler, authenticate, requireRole } from '../../middleware/auth';
import { applicationScope, studentProfileId } from './applications.scope';

const router = Router();
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

// Possession of the opaque QR link grants access only to these verification fields.
router.post('/verify', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/).safeParse(req.body?.token);
  const invalid = () => notFound('No current approval matches this code.');
  if (!token.success) throw invalid();
  const record = await prisma.application.findUnique({
    where: { verificationHash: digest(token.data) },
    select: {
      status: true, approvalPdfKey: true, approvalDigest: true, referenceNo: true,
      fromDate: true, toDate: true, decidedAt: true, type: true,
      student: { select: { registerNo: true } },
    },
  });
  if (record?.status !== 'APPROVED' || !record.approvalPdfKey || !record.approvalDigest) throw invalid();
  res.json({
    referenceNo: record.referenceNo, registerEnding: record.student.registerNo.slice(-4),
    fromDate: record.fromDate, toDate: record.toDate, approvedAt: record.decidedAt,
    onDuty: record.type === 'ON_DUTY', digest: record.approvalDigest,
  });
}));

router.use(authenticate);

const TYPE_LABEL: Record<ApplicationType, string> = {
  MEDICAL_LEAVE: 'Medical Leave',
  ON_DUTY: 'On-Duty (OD)',
  HOLIDAY: 'Holiday',
  OTHER: 'Other',
};

// Statuses in which a decision can still be made / the student may still withdraw
const OPEN: ApplicationStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'MEETING_REQUESTED', 'CUSTOM_RESPONSE'];

// ───────── upload handling ─────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
});

const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };

/** Verify the real file signature; the client-declared mimetype cannot be trusted. */
function sniffMime(b: Buffer): string | null {
  if (b.length > 4 && b.subarray(0, 4).toString() === '%PDF') return 'application/pdf';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 4 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  return null;
}

const safeName = (n: string) => n.replace(/[^\w.\- ]/g, '_').slice(0, 100);

// ───────── schemas ─────────
const createSchema = z
  .object({
    type: z.nativeEnum(ApplicationType),
    subject: z.string().trim().min(3).max(150),
    reason: z.string().trim().min(10).max(4000),
    fromDate: z.coerce.date(),
    toDate: z.coerce.date(),
  })
  .refine((d) => d.toDate >= d.fromDate, { message: 'toDate must be on or after fromDate', path: ['toDate'] });

const listSchema = z.object({
  status: z.nativeEnum(ApplicationStatus).optional(),
  type: z.nativeEnum(ApplicationType).optional(),
  q: z.string().trim().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const decisionSchema = z
  .object({
    action: z.nativeEnum(DirectorAction),
    message: z.string().trim().max(2000).optional(),
    meetingAt: z.coerce.date().optional(),
  })
  .superRefine((d, ctx) => {
    if (d.action === 'CUSTOM_RESPONSE' && !d.message)
      ctx.addIssue({ code: 'custom', path: ['message'], message: 'A message is required for a custom response' });
    if (d.action === 'CALL_FOR_MEETING' && !d.meetingAt)
      ctx.addIssue({ code: 'custom', path: ['meetingAt'], message: 'meetingAt is required when calling for a meeting' });
    if (d.action === 'CALL_FOR_MEETING' && d.meetingAt && d.meetingAt < new Date())
      ctx.addIssue({ code: 'custom', path: ['meetingAt'], message: 'meetingAt must be in the future' });
  });

const idParam = z.string().uuid();

const detailInclude = {
  student: {
    select: {
      id: true,
      registerNo: true,
      program: true,
      department: true,
      yearOfStudy: true,
      user: { select: { fullName: true, email: true } },
    },
  },
  documents: {
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true, uploadedAt: true },
  },
  actions: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ApplicationInclude;

async function loadScoped(req: Express.Request, id: string) {
  const scope = await applicationScope(req.user!);
  const app = await prisma.application.findFirst({ where: { AND: [{ id }, scope] }, include: detailInclude });
  if (!app) throw notFound('Application not found'); // 404 (not 403) so IDs outside scope are not revealed
  return app;
}

// ───────── student: submit ─────────
router.post(
  '/',
  requireRole(Role.STUDENT),
  upload.array('documents', 5),
  asyncHandler(async (req, res) => {
    const data = createSchema.parse(req.body);
    const studentId = await studentProfileId(req.user!.id);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];

    if (data.type === 'MEDICAL_LEAVE' && files.length === 0)
      throw badRequest('Medical leave applications require at least one supporting document');

    // Validate every file before storing anything
    for (const f of files) {
      const real = sniffMime(f.buffer);
      if (!real) throw badRequest(`"${f.originalname}" is not a supported file (PDF, JPG or PNG only)`);
      f.mimetype = real;
    }

    const uploaded: { storageKey: string; fileName: string; mimeType: string; sizeBytes: number }[] = [];
    try {
      for (const f of files) {
        const storageKey = `applications/${studentId}/${randomUUID()}.${EXT[f.mimetype]}`;
        await putObject(storageKey, f.buffer, f.mimetype);
        uploaded.push({ storageKey, fileName: safeName(f.originalname), mimeType: f.mimetype, sizeBytes: f.size });
      }

      const year = new Date().getFullYear();
      const application = await prisma.$transaction(async (tx) => {
        const created = await tx.application.create({
          data: {
            referenceNo: `SRMS-${year}-${String(randomInt(0, 1_000_000)).padStart(6, '0')}`,
            studentId,
            ...data,
            documents: { create: uploaded },
          },
          include: { documents: { select: { id: true, fileName: true } } },
        });
        const directors = await tx.user.findMany({ where: { role: 'DIRECTOR', status: 'ACTIVE' }, select: { id: true } });
        await notifyMany(tx, directors.map((d) => d.id), {
          type: 'APPLICATION_UPDATE',
          title: 'New application received',
          body: `${TYPE_LABEL[data.type]}: ${data.subject} (${created.referenceNo})`,
          link: `/applications/${created.id}`,
        });
        await audit(tx, { action: 'application.submit', entityType: 'Application', entityId: created.id, req });
        return created;
      });

      res.status(201).json(application);
    } catch (e) {
      // Do not leave orphaned files behind if the DB write failed
      await Promise.allSettled(uploaded.map((u) => deleteObject(u.storageKey)));
      throw e;
    }
  }),
);

// ───────── list (scoped) ─────────
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const f = listSchema.parse(req.query);
    const scope = await applicationScope(req.user!);

    const where: Prisma.ApplicationWhereInput = {
      AND: [
        scope,
        f.status ? { status: f.status } : {},
        f.type ? { type: f.type } : {},
        f.from || f.to ? { submittedAt: { gte: f.from, lte: f.to } } : {},
        f.q
          ? {
              OR: [
                { referenceNo: { contains: f.q, mode: 'insensitive' } },
                { subject: { contains: f.q, mode: 'insensitive' } },
                { student: { registerNo: { contains: f.q, mode: 'insensitive' } } },
                { student: { user: { fullName: { contains: f.q, mode: 'insensitive' } } } },
              ],
            }
          : {},
      ],
    };

    const [total, items] = await Promise.all([
      prisma.application.count({ where }),
      prisma.application.findMany({
        where,
        orderBy: { submittedAt: 'desc' },
        skip: (f.page - 1) * f.pageSize,
        take: f.pageSize,
        select: {
          id: true,
          referenceNo: true,
          type: true,
          subject: true,
          fromDate: true,
          toDate: true,
          status: true,
          submittedAt: true,
          decidedAt: true,
          student: { select: { registerNo: true, user: { select: { fullName: true } } } },
        },
      }),
    ]);
    res.json({ items, total, page: f.page, pageSize: f.pageSize });
  }),
);

// ───────── detail ─────────
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const app = await loadScoped(req, idParam.parse(req.params.id));
    // Opening a pending application moves it to UNDER_REVIEW so the student sees progress
    if (req.user!.role === 'DIRECTOR' && app.status === 'SUBMITTED') {
      await prisma.application.updateMany({ where: { id: app.id, status: 'SUBMITTED' }, data: { status: 'UNDER_REVIEW' } });
      app.status = 'UNDER_REVIEW';
    }
    res.json(app);
  }),
);

// ───────── signed document / approval PDF links ─────────
router.get(
  '/:id/documents/:docId/url',
  asyncHandler(async (req, res) => {
    const app = await loadScoped(req, idParam.parse(req.params.id));
    const docId = idParam.parse(req.params.docId);
    const doc = await prisma.applicationDocument.findFirst({ where: { id: docId, applicationId: app.id } });
    if (!doc) throw notFound('Document not found');
    await audit(prisma, { action: 'application.document_access', entityType: 'ApplicationDocument', entityId: doc.id, req });
    res.json({ url: await signedDownloadUrl(doc.storageKey, doc.fileName), expiresInSeconds: 300 });
  }),
);

router.get(
  '/:id/approval-pdf',
  asyncHandler(async (req, res) => {
    const app = await loadScoped(req, idParam.parse(req.params.id));
    const full = await prisma.application.findUnique({ where: { id: app.id }, select: { approvalPdfKey: true } });
    if (app.status !== 'APPROVED' || !full?.approvalPdfKey) throw notFound('No approval document available');
    res.json({ url: await signedDownloadUrl(full.approvalPdfKey, `${app.referenceNo}-approval.pdf`), expiresInSeconds: 300 });
  }),
);

// ───────── student: withdraw ─────────
router.post(
  '/:id/withdraw',
  requireRole(Role.STUDENT),
  asyncHandler(async (req, res) => {
    const app = await loadScoped(req, idParam.parse(req.params.id));
    const r = await prisma.application.updateMany({
      where: { id: app.id, status: { in: OPEN } },
      data: { status: 'WITHDRAWN', decidedAt: new Date() },
    });
    if (r.count === 0) throw conflict('This application can no longer be withdrawn');
    await audit(prisma, { action: 'application.withdraw', entityType: 'Application', entityId: app.id, req });
    res.json({ status: 'WITHDRAWN' });
  }),
);

// ───────── Director: the four quick actions ─────────
const STATUS_FOR: Record<DirectorAction, ApplicationStatus> = {
  APPROVE: 'APPROVED',
  DECLINE: 'DECLINED',
  CALL_FOR_MEETING: 'MEETING_REQUESTED',
  CUSTOM_RESPONSE: 'CUSTOM_RESPONSE',
};

router.post(
  '/:id/decision',
  requireRole(Role.DIRECTOR),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const d = decisionSchema.parse(req.body);

    const app = await prisma.application.findUnique({
      where: { id },
      include: { student: { include: { user: true } }, competition: { select: { venue: true, city: true } } },
    });
    if (!app) throw notFound('Application not found');
    if (!OPEN.includes(app.status)) throw conflict(`Application is already ${app.status.toLowerCase()}`);

    const director = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    const now = new Date();

    // Generate and store the approval document first; only linked if the transaction succeeds
    let pdfKey: string | undefined;
    let verificationHash: string | undefined;
    let approvalDigest: string | undefined;
    if (d.action === 'APPROVE') {
      pdfKey = `approvals/${app.studentId}/${app.referenceNo}-${randomBytes(6).toString('hex')}.pdf`;
      const token = randomBytes(32).toString('base64url');
      verificationHash = digest(token);
      const origin = env.PUBLIC_WEB_URL ?? env.CORS_ORIGIN.split(',')[0].trim();
      const pdf = await generateApprovalPdf({
        verificationUrl: new URL('/verify#' + token, origin).href,
        onDuty: app.type === 'ON_DUTY',
        venue: app.competition?.venue || app.competition?.city,
        signature: env.APPROVAL_DIRECTOR_EMAIL?.toLowerCase() === director.email.toLowerCase()
          ? env.APPROVAL_SIGNATURE_PATH : undefined,
        stamp: env.APPROVAL_STAMP_PATH,
        referenceNo: app.referenceNo,
        studentName: app.student.user.fullName,
        registerNo: app.student.registerNo,
        program: app.student.program,
        department: app.student.department,
        typeLabel: TYPE_LABEL[app.type],
        subject: app.subject,
        fromDate: app.fromDate,
        toDate: app.toDate,
        approvedBy: director.fullName,
        approvedAt: now,
        remarks: d.message,
      });
      approvalDigest = digest(pdf);
      await putObject(pdfKey, pdf, 'application/pdf');
    }

    const newStatus = STATUS_FOR[d.action];
    try {
      await prisma.$transaction(async (tx) => {
        // Compare-and-set on status guards against two concurrent decisions
        const claimed = await tx.application.updateMany({
          where: { id, status: { in: OPEN } },
          data: {
            status: newStatus,
            // Meeting / custom response keep the thread open; approve / decline are final
            decidedAt: d.action === 'APPROVE' || d.action === 'DECLINE' ? now : null,
            approvalPdfKey: pdfKey, verificationHash, approvalDigest,
          },
        });
        if (claimed.count !== 1) throw conflict('Application was updated by someone else, please reload');

        await tx.applicationAction.create({
          data: { applicationId: id, actorId: req.user!.id, action: d.action, message: d.message, meetingAt: d.meetingAt },
        });

        const notice = {
          APPROVE: { title: 'Application approved', body: `Your ${TYPE_LABEL[app.type]} application ${app.referenceNo} has been approved. You can download the approval document.` },
          DECLINE: { title: 'Application declined', body: `Your ${TYPE_LABEL[app.type]} application ${app.referenceNo} was declined.${d.message ? ` Note: ${d.message}` : ''}` },
          CALL_FOR_MEETING: { title: 'Meeting requested', body: `The Director has asked to meet you about application ${app.referenceNo} on ${d.meetingAt ? fmtIST(d.meetingAt) : ''}.${d.message ? ` Note: ${d.message}` : ''}` },
          CUSTOM_RESPONSE: { title: 'Response to your application', body: `Application ${app.referenceNo}: ${d.message}` },
        }[d.action];

        await notifyMany(tx, [app.student.userId], {
          type: 'APPLICATION_UPDATE',
          ...notice,
          link: `/applications/${id}`,
        });
        await audit(tx, {
          action: `application.${d.action.toLowerCase()}`,
          entityType: 'Application',
          entityId: id,
          metadata: { from: app.status, to: newStatus },
          req,
        });
      });
    } catch (e) {
      if (pdfKey) await deleteObject(pdfKey).catch(() => undefined);
      throw e;
    }

    res.json(await prisma.application.findUnique({ where: { id }, include: detailInclude }));
  }),
);

export default router;
