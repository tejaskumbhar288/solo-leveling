import { useState } from 'react';
import { Button, Eyebrow, Panel, Screen } from '../ui/primitives';
import { useAuth } from './auth';

export function SignIn() {
  const { signIn } = useAuth();
  const [passphrase, setPassphrase] = useState('');
  const [state, setState] = useState<'idle' | 'checking' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('checking');
    const r = await signIn(passphrase);
    if (r.ok) return; // the shell swaps to the app; this screen unmounts
    setState('error');
    setMessage(r.error);
    setPassphrase('');
  };

  return (
    <Screen label="Sign in">
      <Eyebrow>[ SYSTEM ] AWAITING HUNTER</Eyebrow>
      <h1 style={{ fontSize: 'var(--fs-h2)' }}>ARISE</h1>
      <Panel tone="strong">
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-lg)' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-xs)', fontSize: 'var(--fs-small)', color: 'var(--text-muted)' }}>
            Passphrase
            <input
              type="password"
              required
              autoComplete="current-password"
              autoFocus
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              style={{
                minHeight: 'var(--tap)', background: 'var(--bg-bar)', color: 'var(--text)',
                border: '1px solid var(--line-strong)', borderRadius: 'var(--r)', padding: '0 10px',
              }}
            />
          </label>
          <Button variant="cta" type="submit" disabled={state === 'checking' || passphrase.length === 0}>
            {state === 'checking' ? 'CHECKING…' : 'ENTER'}
          </Button>
          {state === 'error' ? (
            <p className="slr-pending" role="alert">{message}</p>
          ) : (
            <p className="slr-pending">
              This System has one Hunter. The session lasts a year on this device.
            </p>
          )}
        </form>
      </Panel>
    </Screen>
  );
}
