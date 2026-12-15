import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Button, ErrorNote, Loading } from '../components/ui';
import { api } from '../lib/api';

type Photo = { id: string; name: string; sport: string; url: string };

export default function Gallery({ competitionId, manage }: { competitionId?: string; manage?: boolean }) {
  const [page, setPage] = useState(1);
  const [active, setActive] = useState<Photo>();
  const dialog = useRef<HTMLDialogElement>(null);
  const qc = useQueryClient();
  const photos = useQuery({
    queryKey: ['gallery', competitionId, page],
    queryFn: () => api<{ items: Photo[]; more: boolean }>('/competitions/gallery', { query: { competitionId, page } }),
    refetchInterval: 600000,
  });
  const change = useMutation({
    mutationFn: async (value: File[] | string) => {
      const path = '/competitions/' + competitionId + '/photos';
      if (typeof value === 'string') return api(path + '/' + value, { method: 'DELETE' });
      if (value.length > 10 || value.some(f => f.size > 5242880)) throw new Error('Choose up to 10 photos, 5 MB each.');
      const body = new FormData();
      value.forEach(f => body.append('photos', f));
      return api(path, { body });
    },
    onSuccess: async () => {
      setPage(1);
      await qc.invalidateQueries({ queryKey: ['gallery'] });
    },
  });
  return <section className="space-y-5">
    {!competitionId && <h1 className="text-4xl">Tournament gallery</h1>}
    {manage && <label className="block rounded-xl border border-line bg-white p-5 text-sm">
      <strong>Add photos to the shared gallery</strong>
      <p className="mb-3 text-muted">All signed-in users can see these photos. Choose up to 10 JPEG or PNG files, 5 MB each.</p>
      <input className="max-w-full file:mr-3 file:rounded-md file:border-0 file:bg-pitch file:px-4 file:py-2 file:text-white"
        type="file" multiple accept="image/jpeg,image/png" disabled={change.isPending}
        onChange={e => {
          if (e.target.files?.length) change.mutate(Array.from(e.target.files));
          e.target.value = '';
        }} />
    </label>}
    {change.isPending && <p role="status">Updating gallery...</p>}
    {(change.error || photos.error) && <ErrorNote error={change.error || photos.error} />}
    {photos.isLoading && <Loading />}
    {photos.data?.items.length === 0 && <p className="text-muted">No tournament photos yet.</p>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {photos.data?.items.map(p => <article className="overflow-hidden rounded-xl border border-line bg-white" key={p.id}>
        <button className="block w-full text-left" onClick={() => { setActive(p); dialog.current?.showModal(); }}>
          <img loading="lazy" className="aspect-[4/3] w-full object-cover" src={p.url} alt={p.name} />
          <span className="block px-4 py-3 font-semibold"><small className="block text-pitch">{p.sport}</small>{p.name}</span>
        </button>
        {manage && <Button variant="ghost" disabled={change.isPending} onClick={() => {
          if (window.confirm('Delete this photo from the tournament and gallery?')) change.mutate(p.id);
        }}>Delete photo</Button>}
      </article>)}
    </div>
    <div className="flex justify-between">
      {page > 1 && <Button variant="secondary" onClick={() => setPage(page - 1)}>Previous</Button>}
      {photos.data?.more && <Button onClick={() => setPage(page + 1)}>Next</Button>}
    </div>
    <dialog ref={dialog} aria-label="Photo viewer" className="m-auto max-h-screen max-w-full bg-transparent text-white backdrop:bg-black/95" onClose={() => setActive(undefined)}>
      {active && <><img className="max-h-[85vh] w-screen object-contain" src={active.url} alt={active.name} />
        <div className="flex items-center justify-between px-5 py-2">{active.name}<Button onClick={() => dialog.current?.close()}>Close</Button></div></>}
    </dialog>
  </section>;
}
