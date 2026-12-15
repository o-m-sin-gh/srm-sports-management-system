import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button, Empty, ErrorNote, Loading, PageHeader, cx } from '../components/ui';
import { api } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import type { AppNotification, Paged } from '../lib/types';

export default function Notifications() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () => api<Paged<AppNotification> & { unread: number }>('/notifications', { query: { pageSize: 50 } }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const markAll = useMutation({ mutationFn: () => api('/notifications/read-all', { method: 'POST' }), onSuccess: refresh });
  const markOne = useMutation({ mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: 'POST' }), onSuccess: refresh });

  function open(n: AppNotification) {
    if (!n.readAt) markOne.mutate(n.id);
    if (n.link) nav(n.link);
  }

  return (
    <>
      <PageHeader title="Notifications">
        {!!q.data?.unread && <Button variant="secondary" onClick={() => markAll.mutate()} disabled={markAll.isPending}>Mark all as read</Button>}
      </PageHeader>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorNote error={q.error} /> : !q.data?.items.length ? (
        <Empty title="You’re all caught up">Updates on your applications appear here.</Empty>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {q.data.items.map((n) => (
            <li key={n.id}>
              <button onClick={() => open(n)} className={cx('flex w-full gap-3 px-5 py-4 text-left hover:bg-pitch-soft', !n.readAt && 'bg-whistle-soft/40')}>
                <span className={cx('mt-2 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-whistle')} aria-hidden />
                <span>
                  <span className={cx('block', n.readAt ? 'font-medium' : 'font-bold')}>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span>
                  <span className="block text-sm">{n.body}</span>
                  <span className="mt-1 block text-xs text-muted">{fmtDateTime(n.createdAt)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
