import { Lanes, ThemeSwitch, useAppearance } from './Appearance';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import type { Overview } from '../lib/types';
import { useQuery } from '@tanstack/react-query';
import { Bell, LogOut, Menu, X } from 'lucide-react';
import { currentTab, navigation } from './navigation';
import { useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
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
  const { modern } = useAppearance();
  const { pathname } = useLocation();
  const overview = useQuery({
    queryKey: ['overview'], queryFn: () => api<Overview>('/dashboard/overview'),
    enabled: modern && (user?.role === 'DIRECTOR' || user?.role === 'HOD'),
    refetchInterval: 120000,
  });
  const pending = modern && user?.role === 'DIRECTOR' ? overview.data?.applications?.pending : 0;

  if (!user) return null;
  const nav = navigation(user.role);
  const active = currentTab(nav, pathname);
  const section = nav.find(item => active && item.tabs.includes(active));
  const title = pathname === '/' ? ROLE_LABEL[user.role] + ' dashboard'
    : pathname === '/notifications' ? 'Notifications' : section?.label ?? 'SRM Sports';
  const alerts = <Link to="/notifications" onClick={() => setOpen(false)}
    aria-label={'Notifications, '+unread+' unread'} className="alert-link">
    <Bell size={21}/>{unread > 0 && <i/>}
  </Link>;

  return (
    <div className="portal min-h-screen md:grid md:grid-cols-[248px_1fr]">
      <header className="flex items-center justify-between bg-pitch px-4 py-3 text-white md:hidden">
        <span className="flex items-center gap-3 font-display text-xl font-semibold"><img src="/srm-sports.png" alt="" className="size-10 rounded-full" />SRM Sports</span>
        <div className="ml-auto mr-3">{alerts}</div>
        <button aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)} className="rounded p-1 hover:bg-white/10">
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </header>

      <aside className={cx('side flex-col bg-pitch text-white md:sticky md:top-0 md:flex md:h-screen', open ? 'flex' : 'hidden')}>
        <div className="mast hidden px-4 py-5 text-center md:block">
          <img src="/srm-sports.png" alt="Directorate of Sports, SRM IST" className="mx-auto mb-3 size-20 rounded-full" />
          <p className="font-display text-3xl font-semibold leading-none">SRM Sports</p>
          <p className="mt-1 text-xs text-white/70">Department of Sports, Kattankulathur</p>
        </div>
        <nav className="flex-1 px-3 py-2 md:overflow-y-auto" aria-label="Main">
          {nav.map(item => {
            const Icon = item.icon;
            const to = item.tabs[0][0];
            return <Link key={to} to={to} aria-current={section === item ? 'location' : undefined}
              onClick={() => setOpen(false)}
              className={cx('mb-1 flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium',
                section === item ? 'bg-white/15 text-white' : 'text-white/80 hover:bg-white/10')}>
              <Icon size={18}/><span className="flex-1">{item.label}</span>
              {to === '/applications' && !!pending && <span className="rounded-full bg-whistle px-2 py-0.5 text-xs font-bold text-ink">{pending}</span>}
            </Link>;
          })}
        </nav>
        {modern && <Lanes/>}
        <div className="side-bottom border-t border-white/15 px-6 py-4">
          <div className="mb-2"><ThemeSwitch /></div>
          <p className="truncate text-sm font-semibold">{user.fullName}</p>
          <p className="mb-3 text-xs text-white/70">{ROLE_LABEL[user.role]}</p>
          <button onClick={() => void signOut()} className="flex items-center gap-2 text-sm text-white/80 hover:text-white">
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>

      <div className="min-w-0">
        {!modern && <div className="hidden md:flex justify-end px-8 pt-4">{alerts}</div>}
        {modern && <header className="portal-bar">
          <strong>{title}</strong>
          {overview.data?.year && <span className="year">{overview.data.year.label}</span>}
          <div className="hidden md:block">{alerts}</div>
          <details key={pathname}>
            <summary><span className="avatar">{user.fullName.split(' ').slice(0,2).map(n=>n[0]).join('').toUpperCase()}</span>
              <span className="hidden lg:inline">{ROLE_LABEL[user.role]}</span><ChevronDown size={16}/></summary>
            <div className="profile-menu"><b>{user.fullName}</b><small>{user.email}</small><ThemeSwitch/>
              <button onClick={()=>void signOut()}>Sign out</button>
            </div>
          </details>
        </header>}
        <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-10">
          {section && section.tabs.length > 1 && <nav aria-label={section.label} className="section-links">
            {section.tabs.map(([to,label]) => <Link key={to} to={to}
              aria-current={active?.[0] === to ? 'page' : undefined}>{label}</Link>)}
          </nav>}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  if (user?.role !== 'DIRECTOR') return <Navigate to="/" replace/>;
  return <section className="rounded-xl border border-line bg-white p-6">
    <h1 className="text-2xl">Profile &amp; appearance</h1>
    <p className="mt-6 font-semibold">{user.fullName}</p>
    <p className="text-sm text-muted">{user.email} · {ROLE_LABEL[user.role]}</p>
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-pitch p-4 text-white">
      <span>Portal appearance</span><ThemeSwitch/>
    </div>
  </section>;
}
