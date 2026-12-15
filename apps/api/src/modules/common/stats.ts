import type { AttendanceStatus } from '@prisma/client';

export interface AttendanceStats {
  present: number; late: number; absent: number; excused: number;
  /** Sessions that count toward the percentage: present + late + absent (excused sessions are left out). */
  counted: number;
  /** (present + late) / counted, rounded; null until at least one counted session exists. */
  percentage: number | null;
}

export const emptyStats = (): AttendanceStats => ({ present: 0, late: 0, absent: 0, excused: 0, counted: 0, percentage: null });

export function addStatus(s: AttendanceStats, status: AttendanceStatus, n = 1) {
  if (status === 'PRESENT') s.present += n;
  else if (status === 'LATE') s.late += n;
  else if (status === 'ABSENT') s.absent += n;
  else s.excused += n;
}

export function finishStats(s: AttendanceStats): AttendanceStats {
  s.counted = s.present + s.late + s.absent;
  s.percentage = s.counted > 0 ? Math.round(((s.present + s.late) / s.counted) * 100) : null;
  return s;
}
