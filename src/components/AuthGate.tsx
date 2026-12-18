import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { EASE, quick } from './ui/motion';
import type { Session } from '@supabase/supabase-js';
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, RefreshCw, ShieldCheck, UserPlus } from 'lucide-react';
import { BRAND, BrandMark, HoopArt, StitchLoader, Wordmark } from './Brand';
import { demoMode, supabase, supabaseConfigured } from '../lib/supabase';
import { buildSeed } from '../data/seed';
import { hydrate, loadAll, startSync, stopSync } from '../store/cloud';
import { emptyDB, useStore } from '../store/store';
import { LiveRefresh } from './layout/LiveRefresh';

type Phase = 'checking' | 'signedOut' | 'loading' | 'ready' | 'loadError';

/** Factory name entered on the "create owner account" screen, saved right after login. */
let pendingFactoryName: string | null = null;

/**
 * Shows the owner login (or first-time "create owner account") screen,
 * then loads all records from Supabase before showing the app.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('checking');
  const [loadError, setLoadError] = useState('');
  const loadedFor = useRef<string | null>(null);

  const load = useCallback(async (session: Session) => {
    if (loadedFor.current === session.user.id) return;
    loadedFor.current = session.user.id;
    setPhase('loading');
    try {
      const db = await loadAll();
      hydrate(db);
      startSync();
      // factory name typed while creating the owner account
      if (pendingFactoryName) {
        useStore.getState().updateSettings({ factoryName: pendingFactoryName });
        pendingFactoryName = null;
      }
      setPhase('ready');
    } catch (e) {
      loadedFor.current = null;
      setLoadError(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
      setPhase('loadError');
    }
  }, []);

  useEffect(() => {
    if (demoMode) {
      // local demo: sample data in memory, nothing is saved
      hydrate(buildSeed());
      setPhase('ready');
      return;
    }
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // run outside the auth callback (recommended by supabase-js)
      setTimeout(() => {
        if (session && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) load(session);
        else if (!session) {
          loadedFor.current = null;
          stopSync();
          useStore.setState({ ...emptyDB() });
          setPhase('signedOut');
        }
      }, 0);
    });
    return () => data.subscription.unsubscribe();
  }, [load]);

  // demo only: look at the login / loading screens without a database (#/?preview=login or loading)
  if (demoMode && /preview=login/.test(window.location.hash)) return <LoginScreen preview />;
  if (demoMode && /preview=loading/.test(window.location.hash)) return <Splash status="Loading your records…" />;
  if (demoMode)
    return phase === 'ready' ? (
      <>
        <div className="demo-bar">Local demo mode — sample data only, nothing is saved. (Started with <code>npm run dev:demo</code>.)</div>
        {children}
        <LiveRefresh />
      </>
    ) : null;
  if (!supabaseConfigured) {
    return (
      <Splash title="Database not connected">
        <p className="splash-msg">
          Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> to the <code>.env</code> file (or the hosting settings) and restart.
        </p>
      </Splash>
    );
  }
  if (phase === 'checking' || phase === 'loading')
    return (
      <Splash status={phase === 'loading' ? 'Loading your records…' : 'Opening…'} />
    );
  if (phase === 'loadError')
    return (
      <Splash title="Could not load your records">
        <p className="splash-msg">{loadError || 'Please check the internet connection.'}</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn btn-primary" onClick={async () => { const { data } = await supabase!.auth.getSession(); if (data.session) load(data.session); }}><RefreshCw size={16} /> Try again</button>
          <button className="btn" onClick={() => supabase!.auth.signOut()}>Log out</button>
        </div>
      </Splash>
    );
  if (phase === 'signedOut') return <LoginScreen />;
  return (
    <>
      {children}
      <LiveRefresh />
    </>
  );
}

/** Loading / message screen: wordmark, a running stitch and one line of status */
function Splash({ status, title, children }: { status?: string; title?: string; children?: ReactNode }) {
  return (
    <div className="splash">
      <motion.div className="splash-inner" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }}>
        <BrandMark size={58} />
        <Wordmark size="xl" />
        {title ? (
          <div className="splash-box">
            <h2>{title}</h2>
            {children}
          </div>
        ) : (
          <>
            <StitchLoader />
            <p className="splash-status" role="status">{status}</p>
          </>
        )}
      </motion.div>
      <footer className="splash-foot">Stock · Orders · Production · Accounts</footer>
    </div>
  );
}

/* ---------- login / first-time setup ---------- */
function LoginScreen({ preview = false }: { preview?: boolean }) {
  const [mode, setMode] = useState<'checking' | 'login' | 'setup'>(preview ? 'login' : 'checking');
  const [show, setShow] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [factory, setFactory] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (preview) return;
    supabase!.rpc('owner_exists').then(({ data, error: e }) => {
      if (e) {
        setMode('login');
        setError('Could not reach the database. Check the internet connection.');
      } else setMode(data ? 'login' : 'setup');
    });
  }, []);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setError('');
    if (preview) return setError('Preview only — no database in demo mode.');
    if (mode === 'setup') {
      if (password.length < 8) return setError('Password must be at least 8 characters.');
      if (password !== confirm) return setError('The two passwords do not match.');
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        const { error: e } = await supabase!.auth.signInWithPassword({ email: email.trim(), password });
        if (e) setError(e.message === 'Invalid login credentials' ? 'Wrong email or password.' : e.message);
      } else {
        pendingFactoryName = factory.trim() || null;
        const { data, error: e } = await supabase!.auth.signUp({ email: email.trim(), password });
        if (e) {
          if (/owner account|database error/i.test(e.message)) {
            setMode('login');
            setError('An owner account already exists. Please log in.');
          } else setError(e.message);
        } else if (!data.session) {
          setError('Account created. Please log in.');
          setMode('login');
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <aside className="login-art">
        <div className="login-art-top">
          <BrandMark size={40} light />
          <span>Owner access</span>
        </div>
        <HoopArt />
        <div className="login-art-text">
          <Wordmark size="xl" light />
          <p>Stock, machines, orders, production and accounts of the factory — kept in one place, saved online.</p>
        </div>
      </aside>

      <main className="login-main">
        <div className="login-brand-sm">
          <BrandMark size={40} />
          <Wordmark size="sm" />
        </div>
        <motion.form className="login-form" onSubmit={submit} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE, delay: 0.05 }}>
          <span className="login-kicker">{BRAND.full}</span>
          <h1>{mode === 'setup' ? 'Create the owner account' : 'Welcome back'}</h1>
          <p className="login-lead">
            {mode === 'setup'
              ? 'First time here. Choose the email and password the owner will use. Only one account can be created.'
              : 'Log in to open the factory records.'}
          </p>
          {mode === 'checking' ? (
            <div className="login-checking"><StitchLoader /></div>
          ) : (
            <div className="login-fields">
              {mode === 'setup' && (
                <label className="field">
                  <span className="field-label">Factory name</span>
                  <input className="input" value={factory} onChange={(e) => setFactory(e.target.value)} placeholder={BRAND.full} />
                </label>
              )}
              <label className="field">
                <span className="field-label">Email</span>
                <span className="login-input">
                  <Mail size={17} />
                  <input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@example.com" />
                </span>
              </label>
              <label className="field">
                <span className="field-label">Password</span>
                <span className="login-input">
                  <LockKeyhole size={17} />
                  <input className="input" type={show ? 'text' : 'password'} autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} required value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" className="login-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </span>
              </label>
              {mode === 'setup' && (
                <label className="field">
                  <span className="field-label">Password again</span>
                  <input className="input" type={show ? 'text' : 'password'} autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </label>
              )}
              {error && (
                <motion.div className="auth-error" role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={quick}>
                  {error}
                </motion.div>
              )}
              <button className="btn btn-primary login-submit" disabled={busy}>
                {busy ? 'Please wait…' : mode === 'setup' ? <><UserPlus size={17} /> Create account</> : <>Log in <ArrowRight size={17} /></>}
              </button>
            </div>
          )}
          <p className="login-foot"><ShieldCheck size={14} /> Private to the factory owner · records are saved securely online</p>
        </motion.form>
      </main>
    </div>
  );
}
