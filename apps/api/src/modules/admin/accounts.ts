import type { Request } from 'express';
import { Prisma, Role } from '@prisma/client';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { audit } from '../../lib/audit';
import type { Db } from '../../lib/db';

export const ordinary: Role[] = ['STUDENT', 'COACH', 'HOD', 'GYM_TRAINER'];
export const roles = (actor: Role): Role[] =>
  actor === 'DIRECTOR' ? [...ordinary, 'ADMIN', 'DIRECTOR'] : ordinary;
const clean = z.string().trim().max(100);
export const account = z
  .object({
    fullName: clean.min(2),
    email: z.string().trim().toLowerCase().email().max(254),
    identifier: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9._/-]{0,59}$/, 'Invalid ID'),
    role: z.nativeEnum(Role),
    department: clean.min(1),
    phone: clean.max(25).optional(),
    program: clean.optional(),
    yearOfStudy: z.coerce.number().int().min(1).max(12).optional(),
    section: clean.optional(),
    gender: clean.optional(),
    position: clean.max(60).optional(),
    designation: clean.optional(),
    sports: z.array(clean.min(1)).max(50).default([]),
    academicYear: clean.optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.role === 'STUDENT' && (!d.program || !d.yearOfStudy))
      ctx.addIssue({ code: 'custom', message: 'Programme and year of study are required' });
    if (!['STUDENT', 'HOD', 'COACH'].includes(d.role) && d.sports.length)
      ctx.addIssue({ code: 'custom', message: 'Only students, coaches and HODs may be assigned sports' });
  });
export type Input = z.infer<typeof account>;
export const directory = {
  id: true,
  fullName: true,
  email: true,
  status: true,
  role: true,
  phone: true,
  lastLoginAt: true,
  temporaryUntil: true,
  updatedAt: true,
  student: {
    select: {
      registerNo: true,
      program: true,
      department: true,
      yearOfStudy: true,
      section: true,
      gender: true,
      enrollments: {
        where: { status: 'ACTIVE' },
        select: {
          position: true,
          sport: { select: { name: true } },
          academicYear: { select: { label: true, isCurrent: true } },
        },
      },
    },
  },
  staff: {
    select: {
      employeeId: true,
      department: true,
      designation: true,
      coachAssignments: { select: { sport: { select: { name: true } } } },
      hodScopes: { select: { sport: { select: { name: true } } } },
    },
  },
} satisfies Prisma.UserSelect;
export type Entry = Prisma.UserGetPayload<{ select: typeof directory }>;
export function flatten(u: Entry) {
  const { student: s, staff: f, ...base } = u;
  const current = s?.enrollments.filter((e) => e.academicYear.isCurrent);
  return {
    ...base,
    identifier: s?.registerNo ?? f?.employeeId,
    department: s?.department ?? f?.department,
    program: s?.program,
    yearOfStudy: s?.yearOfStudy,
    section: s?.section,
    gender: s?.gender,
    designation: f?.designation,
    sports: (current ?? [...(f?.coachAssignments ?? []), ...(f?.hodScopes ?? [])]).map((e) => e.sport.name),
    enrollments: s?.enrollments.map((e) => ({
      sport: e.sport.name,
      year: e.academicYear.label,
      position: e.position,
    })),
  };
}
export async function catalogs(db: Db) {
  const [departments, years, sports] = await Promise.all([
    db.department.findMany({ orderBy: { name: 'asc' } }),
    db.academicYear.findMany({ orderBy: { startDate: 'desc' } }),
    db.sport.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  ]);
  return { departments, years, sports };
}
export type Catalogs = Awaited<ReturnType<typeof catalogs>>;
export function resolve(d: Input, c: Catalogs) {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const dep = c.departments.find((x) => x.active && same(d.department, x.name));
  if (!dep) throw badRequest('Unknown or inactive department');
  const sports = [
    ...new Set(
      d.sports.map((name) => {
        const sport = c.sports.find((s) => same(name, s.name));
        if (!sport) throw badRequest('Unknown or inactive sport: ' + name);
        return sport.id;
      }),
    ),
  ];
  const year = c.years.find((y) => (d.academicYear ? same(d.academicYear, y.label) : y.isCurrent));
  if (d.role === 'STUDENT' && (sports.length || d.academicYear) && !year)
    throw badRequest('Unknown or missing academic year');
  return { department: dep.name, sports, year: year?.id };
}

export async function temporary() {
  const password = 'T' + randomBytes(18).toString('base64url');
  return {
    password,
    fields: {
      passwordHash: await argon2.hash(password),
      temporaryUntil: new Date(Date.now() + 72 * 3600000),
    },
  };
}
export async function target(tx: Prisma.TransactionClient, req: Request, id: string) {
  const u = await tx.user.findUnique({ where: { id }, select: directory });
  if (!u) throw notFound('User not found');
  if (id === req.user!.id || !roles(req.user!.role).includes(u.role))
    throw forbidden('This account is protected');
  return u;
}
export async function revoke(tx: Prisma.TransactionClient, userId: string) {
  await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}
export async function save(
  tx: Prisma.TransactionClient,
  req: Request,
  d: Input,
  c: Catalogs,
  credential: Awaited<ReturnType<typeof temporary>> | undefined,
  id?: string,
  bulk = false,
) {
  if (!roles(req.user!.role).includes(d.role) || (bulk && !ordinary.includes(d.role))) throw forbidden();
  const old = id ? await target(tx, req, id) : null;
  if (
    old &&
    old.role !== d.role &&
    [old.role, d.role].some((r) => ['STUDENT', 'ADMIN', 'DIRECTOR'].includes(r))
  )
    throw conflict('Student, Director and Administrator account types are fixed. Create a separate account.');
  if (
    bulk &&
    old &&
    (old.email !== d.email ||
      old.role !== d.role ||
      (old.student?.registerNo ?? old.staff?.employeeId) !== d.identifier)
  )
    throw conflict('Existing identity changed. Preview again.');
  const resolved = resolve(d, c);
  const duplicate = await tx.user.findFirst({
    where: {
      ...(old ? { id: { not: old.id } } : {}),
      OR: [
        { email: { equals: d.email, mode: 'insensitive' } },
        { student: { registerNo: { equals: d.identifier, mode: 'insensitive' } } },
        { staff: { employeeId: { equals: d.identifier, mode: 'insensitive' } } },
      ],
    },
    select: { id: true },
  });
  if (duplicate) throw conflict('Email or ID already exists.');
  const identity = { fullName: d.fullName, email: d.email, role: d.role, phone: d.phone };
  const changed = old && (old.email !== d.email || old.role !== d.role);
  const user = old
    ? await tx.user.update({
        where: { id: old.id },
        data: { ...identity, ...(changed ? { sessionVersion: { increment: 1 } } : {}) },
        select: { id: true },
      })
    : await tx.user.create({ data: { ...identity, ...credential!.fields }, select: { id: true } });
  if (changed) await revoke(tx, user.id);
  const userId = user.id;
  if (d.role === 'STUDENT') {
    const data = {
      registerNo: d.identifier,
      program: d.program!,
      department: resolved.department,
      yearOfStudy: d.yearOfStudy!,
      gender: d.gender,
      section: d.section,
    };
    const student = await tx.studentProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    for (const sportId of resolved.sports) {
      const key = { sportId, studentId: student.id, academicYearId: resolved.year! };
      await tx.sportEnrollment.upsert({
        where: { studentId_sportId_academicYearId: key },
        create: { ...key, position: d.position },
        update: { status: 'ACTIVE', position: d.position },
      });
    }
  } else {
    const data = { employeeId: d.identifier, department: resolved.department, designation: d.designation };
    const staff = await tx.staffProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    if (old && !bulk) {
      await tx.coachAssignment.deleteMany({ where: { coachId: staff.id } });
      await tx.hodScope.deleteMany({ where: { hodId: staff.id } });
    }
    if (d.role === 'HOD')
      await tx.hodScope.createMany({
        data: resolved.sports.map((sportId) => ({ hodId: staff.id, sportId })),
        skipDuplicates: true,
      });
    if (d.role === 'COACH')
      await tx.coachAssignment.createMany({
        data: resolved.sports.map((sportId) => ({ coachId: staff.id, sportId })),
        skipDuplicates: true,
      });
  }
  await audit(tx, {
    req,
    action: old ? 'account.update' : 'account.create',
    entityType: 'User',
    entityId: userId,
    metadata: {
      identifier: d.identifier,
      role: d.role,
      previousRole: old?.role ?? null,
      sports: d.sports,
      bulk,
    },
  });
  return userId;
}
