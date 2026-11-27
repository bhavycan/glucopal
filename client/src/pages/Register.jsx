import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import Field from '../components/Field.jsx';
import { Footer } from '../components/Layout.jsx';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', diabetesType: 'type2' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target ? e.target.value : e });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await register({ ...form, timezone: zone() });
      navigate('/meds?new=1', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app" style={{ paddingBottom: 0 }}>
      <div className="auth-hero">
        <img src="/icon.svg" alt="" />
        <h1>Create your account</h1>
        <p className="muted">GlucoPal learns your routine to help you stay on track.</p>
      </div>
      <form className="page" onSubmit={submit} noValidate>
        {error && <div className="alert" role="alert">{error.message}</div>}
        <Field label="Your name" error={error?.fields?.name}>
          <input className="input" value={form.name} onChange={set('name')} autoComplete="name" />
        </Field>
        <Field label="Email" error={error?.fields?.email}>
          <input className="input" type="email" value={form.email} onChange={set('email')} autoComplete="email" />
        </Field>
        <Field label="Password" error={error?.fields?.password}>
          <input className="input" type="password" value={form.password} onChange={set('password')} autoComplete="new-password" />
        </Field>
        <div className="field">
          <span>Which type of diabetes do you have?</span>
          <div className="segmented" role="group" aria-label="Diabetes type">
            {[['type1', 'Type 1'], ['type2', 'Type 2']].map(([v, l]) => (
              <button type="button" key={v} aria-pressed={form.diabetesType === v} onClick={() => setForm({ ...form, diabetesType: v })}>{l}</button>
            ))}
          </div>
        </div>
        <button className="btn block" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
        <p className="muted small" style={{ textAlign: 'center' }}>Already have an account? <Link to="/login">Log in</Link></p>
      </form>
      <Footer />
    </div>
  );
}
