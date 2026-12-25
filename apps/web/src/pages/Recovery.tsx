import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { Button, Field, ErrorNote, inputCls } from '../components/ui';

export default function Recovery() {
  const { pathname, hash } = useLocation();
  const reset = pathname === '/reset-password';
  const token = hash.slice(1);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setBusy(true);
    try {
      const password = String(form.get('password'));
      if (reset && password !== form.get('confirm')) throw new Error('Passwords must match.');
      if (reset && password.trim().length < 12) throw new Error('Use at least 12 characters.');
      await api(
        '/auth' + pathname,
        { method: 'POST', body: reset ? { token, password } : { email: form.get('email') } },
        false,
      );
      setDone(true);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-blue-50 grid place-items-center p-5">
      <section className="w-full max-w-md bg-white p-8 rounded-2xl shadow-lg space-y-5 text-slate-900">
        <img className="h-16 object-contain" src="/srm-ist.png" alt="SRM IST" />
        <h1 className="text-2xl font-bold">
          {done
            ? reset
              ? 'Password updated'
              : 'Check your email'
            : reset
              ? 'Choose a new password'
              : 'Forgot your password?'}
        </h1>
        {done ? (
          <p role="status">
            {reset
              ? 'Your previous sessions have ended. Sign in with your new password.'
              : 'If your account is active, a link will arrive at your registered email address. It expires in 30 minutes.'}
          </p>
        ) : reset && !token ? (
          <p>Open the complete link from your email.</p>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {reset ? (
              <>
                <Field label="New password (12 or more characters)">
                  <input
                    name="password"
                    className={inputCls}
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={12}
                    maxLength={128}
                  />
                </Field>
                <Field label="Confirm new password">
                  <input
                    name="confirm"
                    type="password"
                    className={inputCls}
                    autoComplete="new-password"
                    required
                  />
                </Field>
              </>
            ) : (
              <Field label="Registered email address">
                <input type="email" name="email" autoComplete="email" className={inputCls} required />
              </Field>
            )}
            {!!error && <ErrorNote error={error} />}
            <Button disabled={busy} className="w-full">
              {busy ? 'Please wait…' : reset ? 'Update password' : 'Send reset link'}
            </Button>
          </form>
        )}
        {reset && !done && (
          <Link className="block text-blue-700" to="/forgot-password">
            Request another link
          </Link>
        )}
        <Link className="block text-blue-700" to="/login">
          Back to sign in
        </Link>
      </section>
    </main>
  );
}
