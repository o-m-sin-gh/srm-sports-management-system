import { useQuery } from '@tanstack/react-query';
import { BarChart3, Bell, Dumbbell, FileSpreadsheet, FileText, LayoutDashboard, Library, Images, LogOut, Medal, Menu, Trophy, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { api } from '../lib/api';
import { ROLE_LABEL } from '../lib/format';
import { cx } from './ui';

function useUnread() {
  const q = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => api<{ unread: number }>('/notifications', { query: { unreadOnly: 'true', pageSize: 1 } }),
    refetchInterval: 30_000,
  });
  return q.data?.unread ?? 0;
}

export default function Layout() {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const unread = useUnread();

  if (!user) return null;
  const nav = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true, show: true },
    { to: '/my-sports', label: 'My sports', icon: Trophy, end: false, show: user.role === 'STUDENT' },
    { to: '/sports', label: 'Sports', icon: Trophy, end: false, show: ['DIRECTOR', 'HOD', 'COACH'].includes(user.role) },
    { to: '/my-gym', label: 'My gym', icon: Dumbbell, end: false, show: user.role === 'STUDENT' },
    { to: '/gym', label: user.role === 'GYM_TRAINER' ? 'Athletes' : 'Gym', icon: Dumbbell, end: true, show: ['DIRECTOR', 'HOD', 'COACH', 'GYM_TRAINER'].includes(user.role) },
    { to: '/gym/exercises', label: 'Exercise library', icon: Library, end: false, show: ['DIRECTOR', 'GYM_TRAINER'].includes(user.role) },
    { to: '/competitions', label: 'Competitions', icon: Medal, end: false, show: ['DIRECTOR', 'HOD', 'COACH'].includes(user.role) },
    { to: '/gallery', label: 'Gallery', icon: Images, end: true, show: true },
    { to: '/intelligence', label: 'Competition intelligence', icon: BarChart3, end: false, show: ['DIRECTOR', 'HOD'].includes(user.role) },
    { to: '/reports', label: 'Reports', icon: FileSpreadsheet, end: false, show: ['DIRECTOR', 'HOD', 'COACH', 'GYM_TRAINER'].includes(user.role) },
    { to: '/applications', label: user.role === 'STUDENT' ? 'My applications' : 'Applications', icon: FileText, end: false, show: user.role !== 'GYM_TRAINER' },
    { to: '/notifications', label: 'Notifications', icon: Bell, end: false, show: true },
  ].filter((n) => n.show);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[248px_1fr]">
      <header className="flex items-center justify-between bg-pitch px-4 py-3 text-white md:hidden">
        <span className="flex items-center gap-3 font-display text-xl font-semibold"><img src="/srm-sports.png" alt="" className="size-10 rounded-full" />SRM Sports</span>
        <button aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)} className="rounded p-1 hover:bg-white/10">
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </header>

      <aside className={cx('flex-col bg-pitch text-white md:sticky md:top-0 md:flex md:h-screen', open ? 'flex' : 'hidden')}>
        <div className="hidden px-4 py-5 text-center md:block">
          <img src="/srm-sports.png" alt="Directorate of Sports, SRM IST" className="mx-auto mb-3 size-20 rounded-full" />
          <p className="font-display text-3xl font-semibold leading-none">SRM Sports</p>
          <p className="mt-1 text-xs text-white/70">Department of Sports, Kattankulathur</p>
        </div>
        <nav className="flex-1 px-3 py-2 md:overflow-y-auto" aria-label="Main">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cx('mb-1 flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium', isActive ? 'bg-white/15 text-white' : 'text-white/80 hover:bg-white/10')
              }
            >
              <Icon size={18} />
              <span className="flex-1">{label}</span>
              {to === '/notifications' && unread > 0 && (
                <span className="rounded-full bg-whistle px-2 py-0.5 text-xs font-bold text-ink" aria-label={`${unread} unread`}>{unread}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/15 px-6 py-4">
          <p className="truncate text-sm font-semibold">{user.fullName}</p>
          <p className="mb-3 text-xs text-white/70">{ROLE_LABEL[user.role]}</p>
          <button onClick={() => void signOut()} className="flex items-center gap-2 text-sm text-white/80 hover:text-white">
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-10">
        <Outlet />
      </main>
    </div>
  );
}
