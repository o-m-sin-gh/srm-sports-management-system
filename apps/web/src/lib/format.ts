import type { ApplicationStatus, ApplicationType, DirectorAction, Role } from './types';

const d = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const dt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export const fmtDate = (v: string | Date) => d.format(new Date(v));
export const fmtDateTime = (v: string | Date) => dt.format(new Date(v));
export const fmtRange = (a: string, b: string) => (a.slice(0, 10) === b.slice(0, 10) ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`);
export const fmtBytes = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export const TYPE_LABEL: Record<ApplicationType, string> = {
  MEDICAL_LEAVE: 'Medical leave', ON_DUTY: 'On-duty (OD)', HOLIDAY: 'Holiday', OTHER: 'Other',
};
export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  SUBMITTED: 'Submitted', UNDER_REVIEW: 'Under review', APPROVED: 'Approved', DECLINED: 'Declined',
  MEETING_REQUESTED: 'Meeting requested', CUSTOM_RESPONSE: 'Response sent', WITHDRAWN: 'Withdrawn',
};
export const ACTION_LABEL: Record<DirectorAction, string> = {
  APPROVE: 'Approved', DECLINE: 'Declined', CALL_FOR_MEETING: 'Meeting requested', CUSTOM_RESPONSE: 'Response sent',
};
export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Administrator', STUDENT: 'Student', COACH: 'Coach', GYM_TRAINER: 'Gym trainer', HOD: 'HOD', DIRECTOR: 'Director of Sports',
};
export const OPEN_STATUSES: ApplicationStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'MEETING_REQUESTED', 'CUSTOM_RESPONSE'];

import type { AttendanceStatus, EnrollmentStatus, SessionType } from './types';

export const SESSION_TYPE_LABEL: Record<SessionType, string> = {
  PRACTICE: 'Practice', FITNESS: 'Fitness', MATCH_PREP: 'Match preparation', TRIAL: 'Trial',
};
export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = {
  PRESENT: 'Present', LATE: 'Late', ABSENT: 'Absent', EXCUSED: 'Excused',
};
export const ENROLLMENT_LABEL: Record<EnrollmentStatus, string> = {
  ACTIVE: 'Active', PAUSED: 'Paused', WITHDRAWN: 'Withdrawn',
};

const day = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });
export const fmtDay = (v: string | Date) => day.format(new Date(v));
export const fmtTime = (v: string | Date) => time.format(new Date(v));
export const fmtSessionWhen = (a: string, b: string) => `${fmtDay(a)}, ${fmtTime(a)} to ${fmtTime(b)}`;
/** Value for <input type="datetime-local"> in the browser's local time. */
export const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

import type { CompetitionLevel, CompetitionStatus, FixtureStatus, Medal } from './types';

export const LEVEL_LABEL: Record<CompetitionLevel, string> = {
  INTRA_UNIVERSITY: 'Intra-university', INTER_UNIVERSITY: 'Inter-university', STATE: 'State', NATIONAL: 'National', INTERNATIONAL: 'International',
};
export const COMP_STATUS_LABEL: Record<CompetitionStatus, string> = {
  PLANNED: 'Planned', REGISTRATION_OPEN: 'Registration open', ONGOING: 'Ongoing', COMPLETED: 'Completed', CANCELLED: 'Cancelled',
};
export const MEDAL_LABEL: Record<Medal, string> = { GOLD: 'Gold', SILVER: 'Silver', BRONZE: 'Bronze', NONE: 'No medal' };
export const FIXTURE_STATUS_LABEL: Record<FixtureStatus, string> = {
  SCHEDULED: 'Scheduled', LIVE: 'Live', COMPLETED: 'Completed', POSTPONED: 'Postponed', CANCELLED: 'Cancelled',
};

/** Plan days: 0 = Monday through 6 = Sunday. */
export const DAY_LABEL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const fmtDuration = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
export const fmtKg = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} kg`;
export function fmtTarget(i: { targetSets: number | null; targetReps: number | null; targetWeight: number | null; restSeconds: number | null }) {
  const sr = i.targetSets && i.targetReps ? `${i.targetSets} × ${i.targetReps}` : i.targetSets ? `${i.targetSets} sets` : i.targetReps ? `${i.targetReps} reps` : '';
  return [sr, i.targetWeight != null ? `@ ${fmtKg(i.targetWeight)}` : '', i.restSeconds ? `rest ${i.restSeconds} s` : ''].filter(Boolean).join(', ') || 'No targets set';
}
