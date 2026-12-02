// The Reports tab's own three destinations, in the segmented nav the boards use.
import { Link } from '@tanstack/react-router';

type Where = 'achievements' | 'analysis' | 'history';

const item = (on: boolean) => `slr-segnav__item${on ? ' slr-segnav__item--on' : ''}`;

export function ReportsNav({ current }: { current: Where }) {
  return (
    <nav className="slr-segnav" aria-label="Reports views">
      {current === 'achievements'
        ? <span className={item(true)} aria-current="page">ACHIEVEMENTS</span>
        : <Link to="/reports" className={item(false)}>ACHIEVEMENTS</Link>}
      {current === 'analysis'
        ? <span className={item(true)} aria-current="page">ANALYSIS</span>
        : <Link to="/reports/analysis" className={item(false)}>ANALYSIS</Link>}
      {current === 'history'
        ? <span className={item(true)} aria-current="page">HISTORY</span>
        : <Link to="/history" search={{}} className={item(false)}>HISTORY</Link>}
    </nav>
  );
}
