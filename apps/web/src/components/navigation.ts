import { BarChart3, Dumbbell, FileText, Images, LayoutDashboard, Medal, Settings, Trophy, Users, type LucideIcon } from 'lucide-react';
import type { Role } from '../lib/types';

type Tab = [path: string, label: string];
type Section = { label: string; icon: LucideIcon; tabs: Tab[] };

export function navigation(role: Role) {
  const director = role === 'DIRECTOR';
  const admin = role === 'ADMIN';
  const student = role === 'STUDENT';
  const trainer = role === 'GYM_TRAINER';
  const sections: Section[] = [];
  function add(label: string, icon: LucideIcon, first: Tab, ...extras: (Tab | false)[]) {
    const tabs = [first, ...extras.filter((t): t is Tab => !!t)];
    sections.push({ label, icon, tabs });
  }
  add('Dashboard', LayoutDashboard, ['/', 'Dashboard']);
  if (admin || director) {
    add('Administration', Users, ['/admin/users', 'Users'], ['/admin/import', 'Bulk import'],
      ['/admin/history', 'Import history'], ['/admin/setup', 'Departments & years'], ['/admin/summary', 'Summary']);
  }
  if (admin) add('OD status', FileText, ['/admin/od', 'OD status']);
  else if (!trainer) {
    add(student ? 'My applications' : 'Applications', FileText, ['/applications', 'Applications'],
      director && ['/admin/od', 'OD status']);
  }
  if (student) {
    add('My sports', Trophy, ['/my-sports', 'My sports'], ['/my-gym', 'My gym'], ['/gallery', 'Gallery']);
    add('My performance', BarChart3, ['/analytics', 'My performance']);
  } else {
    if (trainer) {
      add('Athletes', Dumbbell, ['/gym', 'Athletes'], ['/gym/exercises', 'Exercise library']);
      add('Gallery', Images, ['/gallery', 'Gallery']);
    } else {
      add('Sports', Trophy, ['/sports', 'Sports'], !admin && ['/gym', 'Gym'],
        director && ['/gym/exercises', 'Exercise library']);
      add('Competitions', Medal, ['/competitions', 'Competitions'], ['/gallery', 'Gallery']);
    }
    add('Reports & analytics', BarChart3, ['/analytics', 'Analytics'], ['/reports', 'Reports'],
      (director || role === 'HOD') && ['/intelligence', 'Competition intelligence'],
      (director || role === 'HOD') && ['/overview', 'Department overview']);
  }
  if (director) {
    const [administration] = sections.splice(1, 1);
    sections.push(administration);
    add('Settings', Settings, ['/settings', 'Profile & appearance'], ['/admin/audit', 'Audit log']);
  }
  return sections;
}

export function currentTab(sections: Section[], pathname: string) {
  const path = pathname.startsWith('/sessions/') ? '/sports' : pathname;
  return sections.flatMap(s => s.tabs)
    .filter(([to]) => path === to || path.startsWith(to + '/'))
    .sort(([a], [b]) => b.length - a.length)[0];
}
