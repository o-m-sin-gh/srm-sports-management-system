import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { Palette } from 'lucide-react';

const key = 'srm.appearance';
const Appearance = createContext({ modern: true, toggle: () => {} });
export const useAppearance = () => useContext(Appearance);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [modern, setModern] = useState(() => {
    try { return localStorage.getItem(key) !== 'classic'; } catch { return true; }
  });
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('modern', modern);
    try { localStorage.setItem(key, modern ? 'modern' : 'classic'); } catch { /* Session only */ }
  }, [modern]);
  return <Appearance.Provider value={{ modern, toggle: () => setModern(v => !v) }}>{children}</Appearance.Provider>;
}

export function ThemeSwitch() {
  const { modern, toggle } = useAppearance();
  return <button type="button" onClick={toggle} className="inline-flex items-center gap-2 py-1 text-xs font-semibold hover:underline">
    <Palette size={15} />Switch to {modern ? 'Classic' : 'Modern'}
  </button>;
}

export function Lanes() {
  return <svg aria-hidden="true" className="lanes" viewBox="0 0 400 130" fill="none" stroke="currentColor" strokeWidth="2">
    {[0,14,28].map(d => <path key={d} transform={'translate(0 '+d+')'} d="M-5 96 C255 96 210 0 405 0" />)}
  </svg>;
}
