import { ApiError } from '../lib/api';
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from 'lucide-react';
import { Lanes, ThemeSwitch, useAppearance } from '../components/Appearance';
import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, ErrorNote, Field, inputCls } from '../components/ui';

export default function Login() {
  const { modern } = useAppearance();
  const [visible, setVisible] = useState(false);
  const { user, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [setup,setSetup] = useState(false);
  const [next,setNext] = useState('');
  const [confirm,setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (setup && (next !== confirm || next.trim().length < 12 || next === password))
        throw new Error('Enter the same new password twice. Use at least 12 characters and avoid the temporary password.');
      await signIn(email,password,setup?next:undefined);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CHANGE_PASSWORD') setSetup(true);
      else setError(err);
    } finally { setBusy(false); }
  }

  if (setup) return <main className="mx-auto max-w-md px-5 py-16">
    <form className="space-y-5 rounded-xl border border-line bg-white p-6" onSubmit={submit}>
      <h1 className="text-3xl">Set your password</h1>
      <p>{email} · Choose at least 12 characters.</p>
      <Field label="New password"><input type="password" className={inputCls} autoComplete="new-password" required minLength={12} maxLength={128} value={next} onChange={e=>setNext(e.target.value)}/></Field>
      <Field label="Confirm password"><input type="password" className={inputCls} autoComplete="new-password" required value={confirm} onChange={e=>setConfirm(e.target.value)}/></Field>
      {!!error && <ErrorNote error={error}/>}
      <Button disabled={busy}>Set password and sign in</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={()=>{setSetup(false);setNext('');setConfirm('');setPassword('');setError(null);}}>Cancel</Button>
    </form>
  </main>;

  if (modern) return <main className="login-screen">
    <section className="login-poster" aria-label="SRM Sports">
      <div className="wordmark"><i aria-hidden="true" />SRM Sports</div>
      <div className="campaign">One campus.<br/>One team<span>.</span></div>
      <p>Directorate of Sports &nbsp; / &nbsp; SRM IST</p>
      <Lanes />
    </section>
    <section className="login-panel">
      <form onSubmit={submit}>
        <div className="seals"><img src="/srm-ist.png" alt="SRM IST" /><i/><img src="/srm-sports.png" alt="Directorate of Sports" /></div>
        <h1>Welcome back</h1>
        <p>Sign in to your SRM Sports account.</p>
        {error ? <ErrorNote error={error} /> : null}
        <label htmlFor="email">Email address</label>
        <div className="login-input"><Mail/><input id="email" type="email" autoComplete="username" required placeholder="Enter your email" value={email} onChange={e=>setEmail(e.target.value)} /></div>
        <label htmlFor="password">Password</label>
        <div className="login-input"><LockKeyhole/><input id="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required placeholder="••••••••" value={password} onChange={e=>setPassword(e.target.value)} />
          <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={()=>setVisible(!visible)}>{visible ? <EyeOff/> : <Eye/>}</button>
        </div>
        <Link className="block text-right text-sm font-medium text-blue-700 mt-3" to="/forgot-password">Forgot password?</Link>
        <button className="sign-in" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={21}/></button>
        <footer>SRM IST &nbsp; • &nbsp; Kattankulathur<br/><ThemeSwitch/></footer>
      </form>
    </section>
  </main>;

  return (
    <div className="grid min-h-screen md:grid-cols-[1fr_minmax(420px,520px)]">
      <section
        className="relative hidden flex-col justify-end bg-pitch p-12 text-white md:flex"
        style={{ backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 95px, rgba(255,255,255,.09) 95px 96px)' }}
      >
        <h1 className="font-display text-6xl font-semibold leading-[0.95]">SRM Sports</h1>
        <p className="mt-4 max-w-sm text-lg text-white/85">
          Applications, training and competitions for the Department of Sports, SRM-KTR.
        </p>
      </section>

      <section className="flex items-center px-6 py-12 md:px-14">
        <form onSubmit={submit} className="w-full space-y-5">
          <div className="flex items-center gap-5">
            <img src="/srm-ist.png" alt="SRM Institute of Science and Technology" className="size-20 rounded-full md:size-24" />
            <span className="h-14 w-px bg-line" aria-hidden="true" />
            <img src="/srm-sports.png" alt="Directorate of Sports, SRM IST" className="size-20 rounded-full md:size-24" />
          </div>
          <h2 className="text-3xl">Sign in</h2>
          {error ? <ErrorNote error={error} /> : null}
          <Field label="Email">
            <input className={inputCls} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <input className={inputCls} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Link className="block text-right text-sm text-blue-700" to="/forgot-password">Forgot password?</Link>
          <Button type="submit" disabled={busy} className="w-full">{busy ? 'Signing in…' : 'Sign in'}</Button>
          <ThemeSwitch />
          {import.meta.env.DEV && (
            <p className="text-xs text-muted">Development: seeded accounts such as student1@srmsports.test and director@srmsports.test.</p>
          )}
        </form>
      </section>
    </div>
  );
}
