import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import Field from '../components/Field.jsx';
import { Footer } from '../components/Layout.jsx';
import { api } from '../api.js';
import { getApiBase, setApiBase } from '../apiBase.js';
import { isNative } from '../device/platform.js';

const unreachable = (base) => `Can't reach the GlucoPal server at ${base || 'this address'}. Check the address and that your phone is on the same Wi-Fi.`;

/** Android app only: where is the GlucoPal server? (The web app is served by it.) */
function ServerAddress() {
  const [address, setAddress] = useState(getApiBase());
  const [status, setStatus] = useState(null);
  async function test() {
    setApiBase(address);
    setStatus({ busy: true });
    try {
      await api('/api/health');
      setStatus({ ok: 'Connected to GlucoPal.' });
    } catch {
      setStatus({ error: unreachable(getApiBase()) });
    }
  }
  return (
    <div className="card soft">
      <Field label="Server address">
        <input className="input" type="url" inputMode="url" autoCapitalize="off" placeholder="http://192.168.1.10:4000"
          value={address} onChange={(e) => { setAddress(e.target.value); setApiBase(e.target.value); setStatus(null); }} />
      </Field>
      <div className="row" style={{ gap: 10 }}>
        <button type="button" className="btn small ghost" onClick={test} disabled={status?.busy}>Test connection</button>
        {status?.ok && <span className="small" role="status">{status.ok}</span>}
      </div>
      {status?.error && <div className="alert small" role="alert" style={{ marginTop: 8 }}>{status.error}</div>}
    </div>
  );
}

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate('/today', { replace: true });
    } catch (err) {
      setError(err.status === 0 && isNative() ? { message: unreachable(getApiBase()) } : err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app" style={{ paddingBottom: 0 }}>
      <div className="auth-hero">
        <img src="/icon.svg" alt="" />
        <h1>GlucoPal</h1>
        <p className="muted">Your personal diabetes habit companion</p>
      </div>
      <form className="page" onSubmit={submit} noValidate>
        {isNative() && <ServerAddress />}
        {error && <div className="alert" role="alert">{error.message}</div>}
        <Field label="Email" error={error?.fields?.email}>
          <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Password" error={error?.fields?.password}>
          <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <button className="btn block" type="submit" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        <p className="muted small" style={{ textAlign: 'center' }}>
          New here? <Link to="/register">Create an account</Link>
        </p>
        <div className="card soft small">
          <strong>Demo accounts</strong> (password <code>demo1234</code>)<br />
          riya@demo.app · type 2, tablets<br />
          arjun@demo.app · type 1, insulin
        </div>
      </form>
      <Footer />
    </div>
  );
}
