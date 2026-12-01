import { useState } from 'react';
import { Button, Eyebrow, Panel, Screen } from '../ui/primitives';
import { useAuth } from './auth';

export function SignIn() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('sending');
    const r = await signIn(email.trim());
    if (r.sent) {
      setState('sent');
      setMessage(null);
    } else {
      setState('error');
      setMessage(r.error);
    }
  };

  return (
    <Screen label="Sign in">
      <Eyebrow>[ SYSTEM ] AWAITING HUNTER</Eyebrow>
      <h1 style={{ fontSize: 'var(--fs-h2)' }}>ARISE</h1>
      <Panel tone="strong">
        {state === 'sent' ? (
          <>
            <p style={{ margin: 0 }}>Check your inbox. The link signs you in on this device.</p>
            <p className="slr-pending">It expires in 15 minutes. You can close this page.</p>
          </>
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-lg)' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-xs)', fontSize: 'var(--fs-small)', color: 'var(--text-muted)' }}>
              Email
              <input
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{
                  minHeight: 'var(--tap)', background: 'var(--bg-bar)', color: 'var(--text)',
                  border: '1px solid var(--line-strong)', borderRadius: 'var(--r)', padding: '0 10px',
                }}
              />
            </label>
            <Button variant="cta" type="submit" disabled={state === 'sending'}>
              {state === 'sending' ? 'SENDING…' : 'SEND MAGIC LINK'}
            </Button>
            {state === 'error' ? (
              <p className="slr-pending" role="alert">
                That didn’t work. This System has one Hunter.{message ? ` (${message})` : ''}
              </p>
            ) : (
              <p className="slr-pending">This System has one Hunter. Sign-ups are closed.</p>
            )}
          </form>
        )}
      </Panel>
    </Screen>
  );
}
