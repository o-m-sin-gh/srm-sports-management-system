import { uploadLimit, validateUpload } from '../../lib/uploads';
import { randomUUID } from 'crypto';
import multer from 'multer';
import { putObject, deleteObject, signedDownloadUrl } from '../../lib/storage';
import { Router } from 'express';
import { z } from 'zod';
import { CompetitionLevel, CompetitionStatus, FixtureStatus, Medal, Prisma } from '@prisma/client';
import { audit } from '../../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { notifyMany } from '../../lib/notify';
import { prisma } from '../../lib/prisma';
import { asyncHandler, authenticate } from '../../middleware/auth';
import { currentYear, yearFor } from '../common/academic';
import { sportAccess, visibleSportIds, type U } from '../common/access';

const router = Router();
router.use(authenticate);

// The shared gallery exposes only tournament labels and signed images.
router.get('/gallery', asyncHandler(async (req, res) => {
  const { competitionId, page } = z.object({
    competitionId: z.string().uuid().optional(),
    page: z.coerce.number().int().positive().default(1),
  }).parse(req.query);
  const photos = await prisma.competitionPhoto.findMany({
    where: { competitionId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 25, skip: (page - 1) * 24,
    include: { competition: { select: { name: true, sport: { select: { name: true } } } } },
  });
  res.json({ more: photos.length > 24, items: await Promise.all(photos.slice(0, 24).map(async p => ({
    id: p.id, name: p.competition.name, sport: p.competition.sport.name,
    url: await signedDownloadUrl(p.storageKey, p.storageKey.split('/').pop()!, 900),
  }))) });
}));

router.use( (req, _res, next) => {
  if (!['DIRECTOR', 'ADMIN', 'HOD', 'COACH'].includes(req.user!.role)) throw forbidden();
  next();
});
const idParam = z.string().uuid();

const TRANSITIONS: Record<CompetitionStatus, CompetitionStatus[]> = {
  PLANNED: ['REGISTRATION_OPEN', 'ONGOING', 'CANCELLED'],
  REGISTRATION_OPEN: ['PLANNED', 'ONGOING', 'CANCELLED'],
  ONGOING: ['COMPLETED', 'CANCELLED'],
  COMPLETED: ['ONGOING'],
  CANCELLED: ['PLANNED'],
};
const MEDAL_LABEL: Record<Medal, string> = { GOLD: 'Gold', SILVER: 'Silver', BRONZE: 'Bronze', NONE: '' };
const ENTRY_OPEN: CompetitionStatus[] = ['PLANNED', 'REGISTRATION_OPEN', 'ONGOING'];
const RESULT_OPEN: CompetitionStatus[] = ['ONGOING', 'COMPLETED'];

async function loadComp(user: U, id: string, need: 'read' | 'write') {
  const c = await prisma.competition.findUnique({
    where: { id },
    include: { sport: { select: { id: true, name: true } }, academicYear: { select: { id: true, label: true } } },
  });
  if (!c) throw notFound('Competition not found');
  const access = await sportAccess(user, c.sportId);
  if (!access.read) throw notFound('Competition not found');
  if (need === 'write' && !access.write) throw forbidden('You can view this competition but not change it');
  return { c, access };
}

/** Keep the student's Achievement in step with a result: exists only for verified medals. */
async function syncAchievement(
  tx: Prisma.TransactionClient,
  r: { id: string; medal: Medal; verified: boolean },
  studentId: string,
  title: string,
  achievedOn: Date,
) {
  const existing = await tx.achievement.findFirst({ where: { resultId: r.id } });
  if (r.verified && r.medal !== 'NONE') {
    if (existing) await tx.achievement.update({ where: { id: existing.id }, data: { title, achievedOn } });
    else await tx.achievement.create({ data: { studentId, title, achievedOn, resultId: r.id } });
  } else if (existing) {
    await tx.achievement.delete({ where: { id: existing.id } });
  }
}

const achievementTitle = (medal: Medal, eventName: string, sportName: string, compName: string) =>
  `${MEDAL_LABEL[medal]} medal, ${eventName || sportName}, ${compName}`;

const resultText = (medal: Medal, rank: number | null) =>
  medal !== 'NONE' ? `${MEDAL_LABEL[medal]} medal` : rank ? `Rank ${rank}` : 'Participation recorded';

// ───────── list / create ─────────
const listSchema = z.object({
  sportId: z.string().uuid().optional(),
  status: z.nativeEnum(CompetitionStatus).optional(),
  level: z.nativeEnum(CompetitionLevel).optional(),
  academicYearId: z.string().uuid().optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const f = listSchema.parse(req.query);
    const ids = await visibleSportIds(req.user!);
    const where: Prisma.CompetitionWhereInput = {
      AND: [
        ids ? { sportId: { in: ids } } : {},
        f.sportId ? { sportId: f.sportId } : {},
        f.status ? { status: f.status } : {},
        f.level ? { level: f.level } : {},
        f.academicYearId ? { academicYearId: f.academicYearId } : {},
        f.q ? { name: { contains: f.q, mode: 'insensitive' } } : {},
      ],
    };
    const [total, items] = await Promise.all([
      prisma.competition.count({ where }),
      prisma.competition.findMany({
        where,
        orderBy: { startDate: 'desc' },
        skip: (f.page - 1) * f.pageSize,
        take: f.pageSize,
        select: {
          id: true, name: true, level: true, status: true, startDate: true, endDate: true, venue: true, city: true,
          sport: { select: { id: true, name: true } }, academicYear: { select: { label: true } },
          _count: { select: { entries: true } },
        },
      }),
    ]);
    res.json({ items: items.map((c) => ({ ...c, entryCount: c._count.entries, _count: undefined })), total, page: f.page, pageSize: f.pageSize });
  }),
);

const baseBody = z.object({
  name: z.string().trim().min(3).max(150),
  level: z.nativeEnum(CompetitionLevel),
  host: z.string().trim().max(120).optional(),
  venue: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
});
const createSchema = baseBody
  .extend({ sportId: z.string().uuid(), academicYearId: z.string().uuid().optional() })
  .refine((d) => d.endDate >= d.startDate, { message: 'endDate must be on or after startDate', path: ['endDate'] });

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const d = createSchema.parse(req.body);
    const a = await sportAccess(req.user!, d.sportId);
    if (!a.read) throw notFound('Sport not found');
    if (!a.write) throw forbidden('You can view this sport but not change it');
    const sport = await prisma.sport.findUniqueOrThrow({ where: { id: d.sportId } });
    if (!sport.isActive) throw conflict('This sport is inactive');

    const year = d.academicYearId
      ? await prisma.academicYear.findUnique({ where: { id: d.academicYearId } })
      : ((await yearFor(d.startDate)) ?? (await currentYear()));
    if (!year) throw conflict('No academic year covers this competition. Ask the Director to configure one.');

    const c = await prisma.competition.create({
      data: {
        name: d.name, sportId: d.sportId, academicYearId: year.id, level: d.level,
        host: d.host || null, venue: d.venue || null, city: d.city || null,
        startDate: d.startDate, endDate: d.endDate, createdById: req.user!.id,
      },
    });
    await audit(prisma, { action: 'competition.create', entityType: 'Competition', entityId: c.id, req });
    res.status(201).json(c);
  }),
);

// ───────── detail ─────────
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { c, access } = await loadComp(req.user!, idParam.parse(req.params.id), 'read');
    const [entries, fixtures] = await Promise.all([
      prisma.competitionEntry.findMany({
        where: { competitionId: c.id },
        orderBy: [{ eventName: 'asc' }, { teamName: 'asc' }, { student: { user: { fullName: 'asc' } } }],
        select: {
          id: true, eventName: true, teamName: true,
          student: { select: { id: true, registerNo: true, program: true, user: { select: { fullName: true } } } },
          result: { select: { rank: true, medal: true, score: true, remarks: true, verifiedAt: true } },
        },
      }),
      prisma.fixture.findMany({ where: { competitionId: c.id }, orderBy: { scheduledAt: 'asc' } }),
    ]);
    res.json({
      ...c, entries, fixtures,
      canManage: access.write,
      isDirector: req.user!.role === 'DIRECTOR',
      nextStatuses: access.write ? TRANSITIONS[c.status] : [],
      entriesOpen: ENTRY_OPEN.includes(c.status),
      resultsOpen: RESULT_OPEN.includes(c.status),
    });
  }),
);

// ───────── edit / delete ─────────
const patchSchema = baseBody
  .partial()
  .extend({
    host: z.string().trim().max(120).nullable().optional(),
    venue: z.string().trim().max(120).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    status: z.nativeEnum(CompetitionStatus).optional(),
  });

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const b = patchSchema.parse(req.body);
    const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
    if ((b.endDate ?? c.endDate) < (b.startDate ?? c.startDate)) throw badRequest('endDate must be on or after startDate');
    if (b.status && b.status !== c.status && !TRANSITIONS[c.status].includes(b.status)) {
      throw conflict(`A ${c.status.toLowerCase().replace('_', ' ')} competition cannot move to ${b.status.toLowerCase().replace('_', ' ')}`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.competition.update({ where: { id: c.id }, data: b });
      if (b.status === 'CANCELLED' && c.status !== 'CANCELLED') {
        const entered = await tx.competitionEntry.findMany({ where: { competitionId: c.id }, select: { student: { select: { userId: true } } } });
        await notifyMany(tx, [...new Set(entered.map((e) => e.student.userId))], {
          type: 'COMPETITION', title: 'Competition cancelled', body: `${c.name} has been cancelled.`, link: '/my-sports',
        });
      }
      await audit(tx, { action: 'competition.update', entityType: 'Competition', entityId: c.id, metadata: { from: c.status, ...b }, req });
      return u;
    });
    res.json(updated);
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
    if ((await prisma.competitionEntry.count({ where: { competitionId: c.id } })) > 0) {
      throw conflict('This competition has entries. Cancel it instead of deleting it.');
    }
    if (await prisma.competitionPhoto.count({ where: { competitionId: c.id } }))
      throw conflict('Remove the tournament photos before deleting this competition.');
    await prisma.competition.delete({ where: { id: c.id } });
    await audit(prisma, { action: 'competition.delete', entityType: 'Competition', entityId: c.id, req });
    res.status(204).end();
  }),
);

// ───────── entries ─────────
const entryBody = z.object({
  registerNo: z.string().trim().min(3).max(30),
  eventName: z.string().trim().max(80).default(''),
  teamName: z.string().trim().max(80).default(''),
});

router.post(
  '/:id/entries',
  asyncHandler(async (req, res) => {
    const b = entryBody.parse(req.body);
    const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
    if (!ENTRY_OPEN.includes(c.status)) throw conflict('Entries are closed for this competition');

    const student = await prisma.studentProfile.findUnique({ where: { registerNo: b.registerNo.toUpperCase() }, include: { user: { select: { id: true, status: true } } } });
    if (!student || student.user.status !== 'ACTIVE') throw notFound('No active student has this register number');

    const enrolled = await prisma.sportEnrollment.findFirst({
      where: { studentId: student.id, sportId: c.sportId, academicYearId: c.academicYearId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!enrolled) throw conflict(`This student must be actively enrolled in ${c.sport.name} for ${c.academicYear.label} first`);

    const dup = await prisma.competitionEntry.findUnique({
      where: { competitionId_studentId_eventName: { competitionId: c.id, studentId: student.id, eventName: b.eventName } },
    });
    if (dup) throw conflict('This student is already entered for that event');

    const entry = await prisma.$transaction(async (tx) => {
      const e = await tx.competitionEntry.create({ data: { competitionId: c.id, studentId: student.id, eventName: b.eventName, teamName: b.teamName } });
      await notifyMany(tx, [student.user.id], {
        type: 'COMPETITION', title: `Selected for ${c.name}`,
        body: `You have been entered in ${c.name}${b.eventName ? ` (${b.eventName})` : ''}.`, link: '/my-sports',
      });
      await audit(tx, { action: 'competition.entry_add', entityType: 'CompetitionEntry', entityId: e.id, req });
      return e;
    });
    res.status(201).json(entry);
  }),
);

router.delete(
  '/:id/entries/:entryId',
  asyncHandler(async (req, res) => {
    const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
    const entryId = idParam.parse(req.params.entryId);
    const e = await prisma.competitionEntry.findFirst({ where: { id: entryId, competitionId: c.id }, include: { result: { select: { id: true } } } });
    if (!e) throw notFound('Entry not found');
    if (e.result) throw conflict('A result has been recorded for this entry, so it cannot be removed');
    await prisma.competitionEntry.delete({ where: { id: entryId } });
    await audit(prisma, { action: 'competition.entry_remove', entityType: 'CompetitionEntry', entityId: entryId, req });
    res.status(204).end();
  }),
);

// ───────── results: submitted by coach, verified by Director ─────────
const resultsBody = z.object({
  results: z
    .array(z.object({
      entryId: z.string().uuid(),
      rank: z.number().int().min(1).max(999).nullable().optional(),
      medal: z.nativeEnum(Medal),
      score: z.string().trim().max(60).nullable().optional(),
      remarks: z.string().trim().max(300).nullable().optional(),
    }))
    .min(1)
    .max(300),
});
const MEDAL_RANK: Partial<Record<Medal, number>> = { GOLD: 1, SILVER: 2, BRONZE: 3 };

router.put(
  '/:id/results',
  asyncHandler(async (req, res) => {
    const { results } = resultsBody.parse(req.body);
    const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
    if (!RESULT_OPEN.includes(c.status)) throw conflict('Results can be recorded once the competition is ongoing or completed');
    if (new Set(results.map((r) => r.entryId)).size !== results.length) throw badRequest('Each entry can appear only once');

    for (const r of results) {
      const want = MEDAL_RANK[r.medal];
      if (want && r.rank != null && r.rank !== want) throw badRequest(`A ${MEDAL_LABEL[r.medal].toLowerCase()} medal needs rank ${want}`);
    }

    const entries = await prisma.competitionEntry.findMany({
      where: { competitionId: c.id },
      select: { id: true, studentId: true, eventName: true, student: { select: { userId: true } } },
    });
    const byId = new Map(entries.map((e) => [e.id, e]));
    if (results.some((r) => !byId.has(r.entryId))) throw badRequest('One or more entries do not belong to this competition');

    const isDirector = req.user!.role === 'DIRECTOR';
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const toNotify: { userId: string; text: string }[] = [];
      for (const r of results) {
        const e = byId.get(r.entryId)!;
        const data = {
          rank: r.rank ?? null, medal: r.medal, score: r.score || null, remarks: r.remarks || null,
          submittedById: req.user!.id, submittedAt: now,
          // A Director's own entry is final; anyone else's edit (including to a verified result) goes back for verification
          verifiedById: isDirector ? req.user!.id : null, verifiedAt: isDirector ? now : null,
        };
        const saved = await tx.result.upsert({ where: { entryId: r.entryId }, update: data, create: { entryId: r.entryId, ...data } });
        await syncAchievement(tx, { id: saved.id, medal: saved.medal, verified: isDirector }, e.studentId, achievementTitle(r.medal, e.eventName, c.sport.name, c.name), c.endDate);
        if (isDirector) toNotify.push({ userId: e.student.userId, text: resultText(r.medal, r.rank ?? null) });
      }
      for (const n of toNotify) {
        await notifyMany(tx, [n.userId], { type: 'RESULT', title: `Result: ${c.name}`, body: n.text, link: '/my-sports' });
      }
      if (!isDirector) {
        const directors = await tx.user.findMany({ where: { role: 'DIRECTOR', status: 'ACTIVE' }, select: { id: true } });
        await notifyMany(tx, directors.map((d) => d.id), {
          type: 'RESULT', title: 'Results awaiting verification', body: `${c.name} (${c.sport.name}): ${results.length} result(s) submitted.`, link: `/competitions/${c.id}?tab=results`,
        });
      }
      await audit(tx, { action: 'competition.results_save', entityType: 'Competition', entityId: c.id, metadata: { count: results.length, verified: isDirector }, req });
    });
    res.status(204).end();
  }),
);

router.post(
  '/:id/results/verify',
  asyncHandler(async (req, res) => {
    if (req.user!.role !== 'DIRECTOR') throw forbidden('Only the Director can verify results');
    const id = idParam.parse(req.params.id);
    const { entryIds } = z.object({ entryIds: z.array(z.string().uuid()).max(300).optional() }).parse(req.body ?? {});
    const { c } = await loadComp(req.user!, id, 'read');

    const pending = await prisma.result.findMany({
      where: { verifiedAt: null, entry: { competitionId: id }, ...(entryIds ? { entryId: { in: entryIds } } : {}) },
      include: { entry: { select: { studentId: true, eventName: true, student: { select: { userId: true } } } } },
    });
    if (!pending.length) throw conflict('There are no results waiting for verification');

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      for (const r of pending) {
        await tx.result.update({ where: { id: r.id }, data: { verifiedAt: now, verifiedById: req.user!.id } });
        await syncAchievement(tx, { id: r.id, medal: r.medal, verified: true }, r.entry.studentId, achievementTitle(r.medal, r.entry.eventName, c.sport.name, c.name), c.endDate);
        await notifyMany(tx, [r.entry.student.userId], { type: 'RESULT', title: `Result: ${c.name}`, body: resultText(r.medal, r.rank), link: '/my-sports' });
      }
      await audit(tx, { action: 'competition.results_verify', entityType: 'Competition', entityId: id, metadata: { count: pending.length }, req });
    });
    res.json({ verified: pending.length });
  }),
);

// ───────── fixtures ─────────
const fixtureBody = z.object({
  round: z.string().trim().max(60).nullable().optional(),
  opponent: z.string().trim().max(120).nullable().optional(),
  venue: z.string().trim().max(120).nullable().optional(),
  scheduledAt: z.coerce.date(),
  status: z.nativeEnum(FixtureStatus).optional(),
  ourScore: z.string().trim().max(30).nullable().optional(),
  opponentScore: z.string().trim().max(30).nullable().optional(),
  outcome: z.enum(['WON', 'LOST', 'DRAW']).nullable().optional(),
});

router.post(
  '/:id/fixtures',
  asyncHandler(async (req, res) => {
    const b = fixtureBody.parse(req.body);
    const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
    if (c.status === 'CANCELLED') throw conflict('This competition is cancelled');
    const f = await prisma.fixture.create({ data: { competitionId: c.id, ...b } });
    await audit(prisma, { action: 'fixture.create', entityType: 'Fixture', entityId: f.id, req });
    res.status(201).json(f);
  }),
);

router.patch(
  '/:id/fixtures/:fixtureId',
  asyncHandler(async (req, res) => {
    const b = fixtureBody.partial().parse(req.body);
    const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
    const fixtureId = idParam.parse(req.params.fixtureId);
    if (!(await prisma.fixture.findFirst({ where: { id: fixtureId, competitionId: c.id }, select: { id: true } }))) throw notFound('Fixture not found');
    const f = await prisma.fixture.update({ where: { id: fixtureId }, data: b });
    await audit(prisma, { action: 'fixture.update', entityType: 'Fixture', entityId: fixtureId, req });
    res.json(f);
  }),
);

router.delete(
  '/:id/fixtures/:fixtureId',
  asyncHandler(async (req, res) => {
    const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
    const fixtureId = idParam.parse(req.params.fixtureId);
    const r = await prisma.fixture.deleteMany({ where: { id: fixtureId, competitionId: c.id } });
    if (r.count === 0) throw notFound('Fixture not found');
    await audit(prisma, { action: 'fixture.delete', entityType: 'Fixture', entityId: fixtureId, req });
    res.status(204).end();
  }),
);


const upload = multer({ limits: { fields: 0, parts: 11, files: 10, fileSize: 5 * 1024 * 1024 } });
router.post('/:id/photos', asyncHandler(async (req, _res, next) => {
  await loadComp(req.user!, idParam.parse(req.params.id), 'write');
  next();
}), uploadLimit, upload.array('photos', 10), asyncHandler(async (req, res) => {
  const files = req.files as Express.Multer.File[];
  if (!files?.length) throw badRequest('Choose photos to upload');
  const photos = [];
  for (const file of files) {
    const mime = await validateUpload(file);
    const storageKey = 'gallery/' + req.params.id + '/' + randomUUID() + (mime === 'image/jpeg' ? '.jpg' : '.png');
    photos.push({ storageKey, buffer: file.buffer, mime });
  }
  const stored: string[] = [];
  try {
    for (const p of photos) {
      await putObject(p.storageKey, p.buffer, p.mime);
      stored.push(p.storageKey);
    }
    await prisma.$transaction(async tx => {
      await tx.competitionPhoto.createMany({ data: stored.map(storageKey => ({
        storageKey, competitionId: req.params.id, uploadedById: req.user!.id,
      })) });
      await audit(tx, { req, action: 'competition.photos_added', entityType: 'Competition',
        entityId: req.params.id, metadata: { count: stored.length } });
    });
  } catch (error) {
    await Promise.allSettled(stored.map(deleteObject));
    throw error;
  }
  res.status(204).end();
}));

router.delete('/:id/photos/:photoId', asyncHandler(async (req, res) => {
  const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
  const where = { id: idParam.parse(req.params.photoId), competitionId: c.id };
  const photo = await prisma.competitionPhoto.findFirst({ where });
  if (!photo) throw notFound('Photo not found');
  await deleteObject(photo.storageKey);
  await prisma.$transaction(async tx => {
    await tx.competitionPhoto.deleteMany({ where });
    await audit(tx, { req, action: 'competition.photo_removed', entityType: 'CompetitionPhoto', entityId: photo.id });
  });
  res.status(204).end();
}));

router.get('/:id/od', asyncHandler(async (req, res) => {
  const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
  res.json(await prisma.application.findMany({
    where: { competitionId: c.id, type: 'ON_DUTY' }, orderBy: { submittedAt: 'desc' },
    select: { batchId: true, referenceNo: true, fromDate: true, toDate: true, status: true,
      student: { select: { registerNo: true, user: { select: { fullName: true } } } } },
  }));
}));

router.post('/:id/od', asyncHandler(async (req, res) => {
  if (req.user!.role !== 'COACH') throw forbidden();
  const { c } = await loadComp(req.user!, idParam.parse(req.params.id), 'write');
  if (c.status === 'CANCELLED') throw conflict('This competition is cancelled');
  const { studentIds, fromDate, toDate, reason } = z.object({
    studentIds: z.array(idParam).min(1).max(300), fromDate: z.coerce.date(), toDate: z.coerce.date(),
    reason: z.string().trim().min(10).max(4000),
  }).parse(req.body);
  if (fromDate > toDate) throw badRequest('Check the OD dates');
  const batchId = randomUUID();
  await prisma.$transaction(async tx => {
    const entries = await tx.competitionEntry.findMany({
      where: { competitionId: c.id, studentId: { in: studentIds } },
      distinct: ['studentId'], select: { studentId: true, student: { select: { userId: true } } },
    });
    if (entries.length !== studentIds.length) throw badRequest('Select distinct registered participants');
    const duplicate = await tx.application.findFirst({ where: {
      competitionId: c.id, studentId: { in: studentIds }, status: { notIn: ['DECLINED', 'WITHDRAWN'] },
      fromDate: { lte: toDate }, toDate: { gte: fromDate },
    }, include: { student: { select: { registerNo: true } } } });
    if (duplicate) throw conflict('Overlapping team OD for ' + duplicate.student.registerNo + '. Deselect this player.');
    await tx.application.createMany({ data: studentIds.map((studentId, i) => ({
      referenceNo: 'SRMS-' + new Date().getFullYear() + '-' + batchId.slice(0,8) + '-' + (i+1),
      studentId, batchId, competitionId: c.id, type: 'ON_DUTY' as const, subject: c.name, reason, fromDate, toDate,
    })) });
    const directors = await tx.user.findMany({ where: { role: 'DIRECTOR', status: 'ACTIVE' } });
    await notifyMany(tx, [...directors.map(d => d.id), ...entries.map(e => e.student.userId)], {
      type: 'APPLICATION_UPDATE', title: 'Team OD submitted', body: c.name, link: '/applications',
    });
    await audit(tx, { action: 'competition.team_od', entityType: 'Competition', entityId: c.id, metadata: { batchId, studentIds }, req });
  }, { isolationLevel: 'Serializable' });
  res.status(201).json({ batchId });
}));

export default router;
