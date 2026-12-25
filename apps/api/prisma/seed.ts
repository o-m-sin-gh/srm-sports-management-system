import 'dotenv/config';
import argon2 from 'argon2';
import { PrismaClient, Role } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data in production');
  const passwordHash = await argon2.hash(process.env.SEED_PASSWORD ?? 'ChangeMe@123');

  for (const name of ['Sports', 'Computer Science']) {
    await prisma.department.upsert({ where: { name }, update: {}, create: { name } });
  }
  const year = await prisma.academicYear.upsert({
    where: { label: '2026-27' },
    update: {},
    create: { label: '2026-27', startDate: new Date('2026-07-01'), endDate: new Date('2027-06-30'), isCurrent: true },
  });

  const sports = await Promise.all(
    [['Cricket', 'Team'], ['Football', 'Team'], ['Athletics', 'Track & Field']].map(([name, category]) =>
      prisma.sport.upsert({ where: { name }, update: {}, create: { name, category } }),
    ),
  );
  const [cricket, football] = sports;

  const mkUser = (email: string, fullName: string, role: Role) =>
    prisma.user.upsert({ where: { email }, update: {}, create: { email, fullName, role, passwordHash } });

  const staff = async (email: string, fullName: string, role: Role, employeeId: string) => {
    const u = await mkUser(email, fullName, role);
    return prisma.staffProfile.upsert({ where: { userId: u.id }, update: {}, create: { userId: u.id, employeeId } });
  };

  await staff('admin@srmsports.test', 'Demo Administrator', Role.ADMIN, 'EMP-ADMIN');
  const director = await staff('director@srmsports.test', 'Director of Sports', Role.DIRECTOR, 'EMP-0001');
  const hod = await staff('hod@srmsports.test', 'Demo HOD', Role.HOD, 'EMP-0002');
  const coach = await staff('coach@srmsports.test', 'Demo Coach', Role.COACH, 'EMP-0003');
  const trainer = await staff('trainer@srmsports.test', 'Demo Gym Trainer', Role.GYM_TRAINER, 'EMP-0004');

  for (const s of [cricket, football]) {
    await prisma.hodScope.upsert({ where: { hodId_sportId: { hodId: hod.id, sportId: s.id } }, update: {}, create: { hodId: hod.id, sportId: s.id } });
  }
  await prisma.coachAssignment.upsert({ where: { coachId_sportId: { coachId: coach.id, sportId: cricket.id } }, update: {}, create: { coachId: coach.id, sportId: cricket.id } });

  const students = [
    ['student1@srmsports.test', 'Arun Kumar', 'RA2611001010001', cricket],
    ['student2@srmsports.test', 'Meera Nair', 'RA2611001010002', football],
  ] as const;
  for (const [email, name, registerNo, sport] of students) {
    const u = await mkUser(email, name, Role.STUDENT);
    const sp = await prisma.studentProfile.upsert({
      where: { userId: u.id },
      update: {},
      create: { userId: u.id, registerNo, program: 'B.Tech', department: 'Computer Science', yearOfStudy: 2 },
    });
    await prisma.sportEnrollment.upsert({
      where: { studentId_sportId_academicYearId: { studentId: sp.id, sportId: sport.id, academicYearId: year.id } },
      update: {},
      create: { studentId: sp.id, sportId: sport.id, academicYearId: year.id },
    });
  }
  // Sample sessions so attendance can be tried immediately (only when none exist yet)
  if ((await prisma.trainingSession.count({ where: { sportId: cricket.id } })) === 0) {
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const data = [
      { title: 'Batting nets', startsAt: new Date(now - hour), endsAt: new Date(now + hour), venue: 'Main ground, nets 1-3' },
      { title: 'Fielding drills', startsAt: new Date(now + 7 * 24 * hour), endsAt: new Date(now + 7 * 24 * hour + 2 * hour), venue: 'Main ground' },
    ];
    for (const d of data) await prisma.trainingSession.create({ data: { ...d, sportId: cricket.id, coachId: coach.id, type: 'PRACTICE' } });
  }

  // Sample competitions with verified results, so Competition Intelligence has data (only when none exist)
  if ((await prisma.competition.count()) === 0) {
    const students = await prisma.studentProfile.findMany({ orderBy: { registerNo: 'asc' }, select: { id: true, registerNo: true } });
    const [s1, s2] = students;
    const seedComp = async (name: string, sportId: string, level: 'INTRA_UNIVERSITY' | 'INTER_UNIVERSITY', start: string, studentId: string, medal: 'GOLD' | 'SILVER' | 'BRONZE', rank: number, team: string) => {
      const c = await prisma.competition.create({
        data: { name, sportId, academicYearId: year.id, level, venue: 'SRM-KTR', city: 'Kattankulathur', startDate: new Date(start), endDate: new Date(start), status: 'COMPLETED', createdById: director.userId },
      });
      const e = await prisma.competitionEntry.create({ data: { competitionId: c.id, studentId, teamName: team } });
      const r = await prisma.result.create({ data: { entryId: e.id, rank, medal, submittedById: coach.userId, verifiedById: director.userId, verifiedAt: new Date() } });
      await prisma.achievement.create({ data: { studentId, title: `${medal[0]}${medal.slice(1).toLowerCase()} medal, ${name}`, achievedOn: new Date(start), resultId: r.id } });
    };
    if (s1) await seedComp('SRM Inter-Department Cricket Cup', cricket.id, 'INTRA_UNIVERSITY', '2026-09-12', s1.id, 'GOLD', 1, 'CSE A');
    if (s2) await seedComp('South Zone Inter-University Football', football.id, 'INTER_UNIVERSITY', '2026-10-05', s2.id, 'SILVER', 2, 'SRM Football XI');
  }

  // Gym: exercise library, a plan and four logged sessions for the first student (only when the library is empty)
  if ((await prisma.exercise.count()) === 0) {
    const mk = (name: string, muscleGroup: string, f: { w?: boolean; r?: boolean; t?: boolean; d?: boolean }) =>
      prisma.exercise.create({ data: { name, muscleGroup, createdById: trainer.id, tracksWeight: !!f.w, tracksReps: !!f.r, tracksDuration: !!f.t, tracksDistance: !!f.d } });
    const squat = await mk('Back squat', 'Legs', { w: true, r: true });
    const bench = await mk('Bench press', 'Chest', { w: true, r: true });
    await mk('Plank', 'Core', { t: true });
    const run = await mk('Treadmill run', 'Cardio', { t: true, d: true });
    const first = (await prisma.studentProfile.findMany({ orderBy: { registerNo: 'asc' }, take: 1 }))[0];
    if (first) {
      const day = 24 * 60 * 60 * 1000;
      const plan = await prisma.workoutPlan.create({
        data: {
          studentId: first.id, trainerId: trainer.id, title: 'Strength block', goal: 'Build lower-body strength before the season', startDate: new Date(Date.now() - 30 * day),
          items: { create: [
            { exerciseId: squat.id, targetSets: 4, targetReps: 5, targetWeight: 70, restSeconds: 150, orderIndex: 0 },
            { exerciseId: bench.id, targetSets: 3, targetReps: 8, targetWeight: 45, restSeconds: 120, orderIndex: 1 },
            { exerciseId: run.id, targetSets: 1, orderIndex: 2 },
          ] },
        },
      });
      for (let i = 0; i < 4; i++) {
        const at = new Date(Date.now() - (21 - i * 7) * day);
        const sess = await prisma.gymSession.create({ data: { studentId: first.id, planId: plan.id, scheduledAt: at, completedAt: at, durationMin: 60, recordedById: trainer.userId } });
        const sets = [
          ...[1, 2, 3, 4].map((n) => ({ exerciseId: squat.id, setNumber: n, reps: 5, weightKg: 60 + i * 5 })),
          ...[1, 2, 3].map((n) => ({ exerciseId: bench.id, setNumber: n, reps: 8, weightKg: 40 + i * 2.5 })),
          { exerciseId: run.id, setNumber: 1, durationSec: 900 + i * 60, distanceM: 2400 + i * 150 },
        ];
        await prisma.gymSetLog.createMany({ data: sets.map((x) => ({ sessionId: sess.id, ...x })) });
      }
    }
  }

  console.log('Seeded. Demo logins: director@ / admin@ / hod@ / coach@ / trainer@ / student1@ / student2@srmsports.test');
}

main().finally(() => prisma.$disconnect());
