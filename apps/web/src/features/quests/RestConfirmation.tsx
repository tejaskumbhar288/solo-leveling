// Board 11 · the rest-day confirmation sheet.
//
// Declaring a rest day freezes every streak, so it is never one tap away. The sheet
// states exactly what freezes and what does not count as failed, both of which the
// Hunter is entitled to know before the day is spent.
import { useEffect, useRef } from 'react';
import { Button } from '../../ui/primitives';
import '../system/system.css';

export function RestConfirmation({ remaining, isTradingDay, pending, onCancel, onConfirm }: {
  remaining: number;
  isTradingDay: boolean;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); };
  }, [onCancel]);

  return (
    <div className="slr-sysbackdrop" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="slr-rest-title"
        className="slr-sw slr-sw--calm"
        onClick={(e) => { e.stopPropagation(); }}
      >
        <span className="slr-sw__tag slr-sw__tag--calm">REST DAY · CONFIRMATION</span>
        <h2 id="slr-rest-title" className="slr-sw__title">Declare today a rest day?</h2>
        <ul className="slr-rest__points">
          <li>All streaks freeze: Hunter, Discipline and attribute streaks, and the scaling run.</li>
          <li>No quest Hunter XP or AXP today, and the day doesn’t count as failed.</li>
          <li>{remaining === 1 ? 'You have 1 left' : `You have ${remaining} left`} this week (Mon–Sun).</li>
          <li>Declare it before today resets at 03:00, and before you log anything today.</li>
          {isTradingDay ? (
            <li>On a trading day: no session is expected. If you trade anyway, report it as normal.</li>
          ) : null}
        </ul>
        <div className="slr-rest__actions">
          <Button ref={first} variant="ghost" onClick={onCancel}>CANCEL</Button>
          <Button variant="primary" disabled={pending} onClick={onConfirm}>DECLARE REST</Button>
        </div>
      </div>
    </div>
  );
}
