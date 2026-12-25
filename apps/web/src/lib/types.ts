export type Role = 'ADMIN' | 'STUDENT' | 'COACH' | 'GYM_TRAINER' | 'HOD' | 'DIRECTOR';
export type ApplicationStatus =
  | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'DECLINED'
  | 'MEETING_REQUESTED' | 'CUSTOM_RESPONSE' | 'WITHDRAWN';
export type ApplicationType = 'MEDICAL_LEAVE' | 'ON_DUTY' | 'HOLIDAY' | 'OTHER';
export type DirectorAction = 'APPROVE' | 'DECLINE' | 'CALL_FOR_MEETING' | 'CUSTOM_RESPONSE';

export interface User { id: string; email: string; fullName: string; role: Role }

export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }

export interface ApplicationSummary {
  id: string;
  referenceNo: string;
  type: ApplicationType;
  subject: string;
  fromDate: string;
  toDate: string;
  status: ApplicationStatus;
  submittedAt: string;
  decidedAt: string | null;
  student: { registerNo: string; user: { fullName: string } };
}

export interface ApplicationDetail extends Omit<ApplicationSummary, 'student'> {
  reason: string;
  student: {
    id: string; registerNo: string; program: string; department: string; yearOfStudy: number;
    user: { fullName: string; email: string };
  };
  documents: { id: string; fileName: string; mimeType: string; sizeBytes: number; uploadedAt: string }[];
  actions: { id: string; action: DirectorAction; message: string | null; meetingAt: string | null; createdAt: string }[];
}

export interface AppNotification {
  id: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string;
}

// ───────── sports, sessions, attendance ─────────
export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
export type SessionType = 'PRACTICE' | 'FITNESS' | 'MATCH_PREP' | 'TRIAL';
export type EnrollmentStatus = 'ACTIVE' | 'PAUSED' | 'WITHDRAWN';

export interface Coach { staffId: string; fullName: string }

export interface SportSummary {
  id: string; name: string; category: string | null; isActive: boolean; activeAthletes: number; coaches: Coach[];
}
export interface SportDetail {
  id: string; name: string; category: string | null; isActive: boolean; coaches: Coach[];
  currentYear: { id: string; label: string } | null; canManage: boolean; isDirector: boolean;
}

export interface AttendanceStats { present: number; late: number; absent: number; excused: number; counted: number; percentage: number | null }

export interface RosterEnrollment {
  id: string; status: EnrollmentStatus; position: string | null; enrolledAt: string; attendance: AttendanceStats;
  student: { id: string; registerNo: string; program: string; department: string; yearOfStudy: number; user: { fullName: string } };
}

export interface SessionSummary {
  id: string; title: string; type: SessionType; venue: string | null; startsAt: string; endsAt: string;
  sport: { id: string; name: string }; coachName: string; attendanceMarked: number; myAttendance: AttendanceStatus | null;
}
export interface SessionDetail extends SessionSummary { plan: string | null; notes: string | null; canManage: boolean }

export interface RosterRow {
  studentId: string; registerNo: string; fullName: string; inactive: boolean;
  status: AttendanceStatus | null; remarks: string | null; leaveHint: 'ON_DUTY' | 'LEAVE' | null;
}
export interface AttendancePayload {
  session: { id: string; title: string; type: SessionType; startsAt: string; endsAt: string; venue: string | null; sport: { id: string; name: string } };
  canEdit: boolean; markingOpensAt: string; roster: RosterRow[];
}

export interface MySportsProfile {
  profile: { fullName: string; email: string; registerNo: string; program: string; department: string; yearOfStudy: number };
  enrollments: {
    id: string; status: EnrollmentStatus; position: string | null; enrolledAt: string;
    sport: { id: string; name: string; category: string | null }; coaches: string[];
    academicYear: { label: string; isCurrent: boolean }; attendance: AttendanceStats;
  }[];
  upcoming: { id: string; title: string; type: SessionType; venue: string | null; startsAt: string; endsAt: string; sport: { name: string } }[];
  recent: { status: AttendanceStatus; remarks: string | null; session: { id: string; title: string; type: SessionType; startsAt: string; sportName: string } }[];
}

// ───────── competitions and intelligence ─────────
export type CompetitionLevel = 'INTRA_UNIVERSITY' | 'INTER_UNIVERSITY' | 'STATE' | 'NATIONAL' | 'INTERNATIONAL';
export type CompetitionStatus = 'PLANNED' | 'REGISTRATION_OPEN' | 'ONGOING' | 'COMPLETED' | 'CANCELLED';
export type Medal = 'GOLD' | 'SILVER' | 'BRONZE' | 'NONE';
export type FixtureStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'POSTPONED' | 'CANCELLED';

export interface CompetitionSummary {
  id: string; name: string; level: CompetitionLevel; status: CompetitionStatus; startDate: string; endDate: string;
  venue: string | null; city: string | null; sport: { id: string; name: string }; academicYear: { label: string }; entryCount: number;
}
export interface EntryRow {
  id: string; eventName: string; teamName: string;
  student: { id: string; registerNo: string; program: string; user: { fullName: string } };
  result: { rank: number | null; medal: Medal; score: string | null; remarks: string | null; verifiedAt: string | null } | null;
}
export interface FixtureRow {
  id: string; round: string | null; opponent: string | null; venue: string | null; scheduledAt: string; status: FixtureStatus;
  ourScore: string | null; opponentScore: string | null; outcome: 'WON' | 'LOST' | 'DRAW' | null;
}
export interface CompetitionDetail {
  id: string; name: string; level: CompetitionLevel; status: CompetitionStatus; host: string | null; venue: string | null; city: string | null;
  startDate: string; endDate: string; sport: { id: string; name: string }; academicYear: { id: string; label: string };
  entries: EntryRow[]; fixtures: FixtureRow[]; canManage: boolean; isDirector: boolean;
  nextStatuses: CompetitionStatus[]; entriesOpen: boolean; resultsOpen: boolean;
}

export interface MedalCounts { gold: number; silver: number; bronze: number; total: number }
export interface GroupRow { key: string; label: string; competitions: number; athletes: number; entries: number; medals: MedalCounts }
export interface IntelSummary {
  verifiedOnly: boolean;
  totals: { competitions: number; athletes: number; entries: number; medals: MedalCounts };
  bySport: GroupRow[]; byLevel: GroupRow[]; byYear: GroupRow[];
  topAthletes: { id: string; name: string; registerNo: string; sports: string[]; entries: number; medals: MedalCounts; points: number }[];
}
export interface FlatResult {
  id: string; competition: { id: string; name: string; level: CompetitionLevel; date: string }; sport: string; academicYear: string;
  athlete: { id: string; name: string; registerNo: string }; eventName: string; teamName: string;
  rank: number | null; medal: Medal; score: string | null; verified: boolean;
}
export interface AthleteIntel {
  athlete: { id: string; fullName: string; email: string; registerNo: string; program: string; department: string; yearOfStudy: number };
  medals: MedalCounts;
  enrollments: { id: string; sport: string; year: string; status: EnrollmentStatus; position: string | null }[];
  attendance: ({ sport: string } & AttendanceStats)[];
  entries: {
    id: string; eventName: string; teamName: string;
    competition: { id: string; name: string; level: CompetitionLevel; startDate: string; sport: { name: string }; academicYear: { label: string } };
    result: null | { verified: boolean; rank?: number | null; medal?: Medal; score?: string | null };
  }[];
  achievements: { id: string; title: string; achievedOn: string }[];
}
export interface MyCompetitions {
  entries: {
    id: string; eventName: string; teamName: string;
    competition: { id: string; name: string; level: CompetitionLevel; status: CompetitionStatus; startDate: string; endDate: string; venue: string | null; city: string | null; sport: { name: string } };
    result: null | { status: 'PENDING' } | { status: 'VERIFIED'; rank: number | null; medal: Medal; score: string | null };
  }[];
  achievements: { id: string; title: string; achievedOn: string }[];
}

// ───────── overview dashboard ─────────
export interface Overview {
  year: { label: string } | null; threshold: number; isDirector: boolean;
  kpis: { activeAthletes: number; sports: number; sessions30d: number; attendanceRate30d: number | null; belowThreshold: number; medals: MedalCounts };
  attention: { id: string; tone: 'warn' | 'info'; text: string; link: string }[];
  weekly: { weekStart: string; sessions: number; rate: number | null }[];
  lowAttendance: { studentId: string; name: string; registerNo: string; sport: string; percentage: number; counted: number }[];
  sports: { id: string; name: string; athletes: number; sessions30d: number; rate30d: number | null; belowThreshold: number; medals: MedalCounts }[];
  staff: { staffId: string; name: string; sports: string[]; sessions30d: number; missingAttendance: number }[];
  upcomingCompetitions: { id: string; name: string; level: CompetitionLevel; status: CompetitionStatus; startDate: string; endDate: string; sport: string; entries: number }[];
  applications: { pending: number; meetings: number; oldestPendingDays: number | null } | null;
}

// ───────── gym ─────────
export interface ExerciseLite { id: string; name: string; muscleGroup: string | null; tracksWeight: boolean; tracksReps: boolean; tracksDuration: boolean; tracksDistance: boolean }
export interface LibraryExercise extends ExerciseLite { equipment: string | null; isArchived: boolean; createdBy: string; timesLogged: number; inPlans: number; canEdit: boolean }
export interface PlanItem { id: string; dayOfWeek: number | null; targetSets: number | null; targetReps: number | null; targetWeight: number | null; restSeconds: number | null; exercise: ExerciseLite }
export interface GymPlan { id: string; title: string; goal: string | null; startDate: string; endDate: string | null; trainerName: string; active: boolean; items: PlanItem[] }
export interface GymSessionLite { id: string; scheduledAt: string; completedAt: string | null; durationMin: number | null; notes: string | null; plan: { id: string; title: string } | null; setCount: number }
export interface SessionPoint { date: string; topWeightKg: number | null; repsAtTop: number | null; est1RM: number | null; volumeKg: number | null; totalReps: number | null; bestDurationSec: number | null; bestDistanceM: number | null }
export interface ExerciseProgress {
  exerciseId: string; name: string; tracksWeight: boolean; tracksReps: boolean; tracksDuration: boolean; tracksDistance: boolean; sessions: SessionPoint[];
  best: { weightKg: number | null; weightDate: string | null; est1RM: number | null; est1RMDate: string | null; durationSec: number | null; distanceM: number | null };
}
export interface AthleteGymView { plans: GymPlan[]; upcoming: GymSessionLite[]; recent: GymSessionLite[]; progress: ExerciseProgress[] }
export interface GymAthleteDetail extends AthleteGymView {
  athlete: { id: string; name: string; registerNo: string; program: string; department: string; yearOfStudy: number; sports: string[] }; canEdit: boolean;
}
export interface GymAthleteRow { id: string; name: string; registerNo: string; program: string; sports: string[]; activePlan: string | null; lastSession: string | null }
export interface GymSessionRow { id: string; scheduledAt: string; completedAt: string | null; planTitle: string | null; athlete: { id: string; name: string; registerNo: string }; setCount: number }
export interface GymSetRow { exerciseId: string; setNumber: number; reps: number | null; weightKg: number | null; durationSec: number | null; distanceM: number | null }
export interface GymSessionDetail {
  id: string; studentId: string; athlete: { name: string; registerNo: string }; scheduledAt: string; completedAt: string | null; durationMin: number | null; notes: string | null;
  plan: { id: string; title: string; items: { id: string; exerciseId: string; dayOfWeek: number | null; targetSets: number | null; targetReps: number | null; targetWeight: number | null; restSeconds: number | null }[] } | null;
  exercises: ExerciseLite[]; sets: GymSetRow[]; canEdit: boolean;
}
export interface PlanDetail {
  id: string; studentId: string; athlete: { name: string; registerNo: string }; title: string; goal: string | null; startDate: string; endDate: string | null;
  items: { id: string; exerciseId: string; dayOfWeek: number | null; targetSets: number | null; targetReps: number | null; targetWeight: number | null; restSeconds: number | null }[];
  sessionCount: number; canEdit: boolean;
}
