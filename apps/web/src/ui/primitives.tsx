// Design-system primitives built from the Stage 4 boards. Every value comes from tokens.css;
// no component invents a colour, a radius or a tap target.
import type { CSSProperties, ReactNode } from 'react';
import './primitives.css';
import './forms.css';
import './blocks.css';

type Div = { children?: ReactNode; className?: string; style?: CSSProperties };

/** The `[ SYSTEM ] …` monospace label that heads every board. */
export function Eyebrow({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="slr-eyebrow-row">
      <span className="slr-eyebrow">{children}</span>
      {right ? <span className="slr-eyebrow-right">{right}</span> : null}
    </div>
  );
}

/**
 * A System window panel. `tone` picks the approved border and glow:
 * quiet = standard, strong = highlighted, primary = Discipline, event = weekly quest,
 * warn = a violation or overrun (a calm notice, never a penalty), dashed = a notice.
 */
export function Panel({
  children, tone = 'quiet', as: As = 'section', className = '', style, ...rest
}: Div & { tone?: 'quiet' | 'strong' | 'primary' | 'event' | 'warn' | 'dashed' | 'muted'; as?: 'section' | 'article' | 'div'; 'aria-label'?: string }) {
  return (
    <As className={`slr-panel slr-panel--${tone} ${className}`} style={style} {...rest}>
      {children}
    </As>
  );
}

export function PanelTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="slr-panel-title">
      <span className="slr-panel-title__text">{children}</span>
      {right ? <span className="slr-panel-title__right">{right}</span> : null}
    </div>
  );
}

/** A monospace number with its label underneath, as used across the dashboards. */
export function Stat({ value, label, tone }: { value: ReactNode; label: ReactNode; tone?: 'bright' | 'warn' }) {
  return (
    <div className="slr-stat">
      <span className={`slr-stat__value${tone ? ` slr-stat__value--${tone}` : ''}`}>{value}</span>
      <span className="slr-stat__label">{label}</span>
    </div>
  );
}

/** The boxed rank letter. `earned` distinguishes the Hunter Rank from a cosmetic title. */
export function RankBadge({ rank, size = 'md', label, caption }: { rank: string; size?: 'sm' | 'md' | 'lg'; label?: string; caption?: string }) {
  return (
    <div className={`slr-rank slr-rank--${size}`}>
      {label ? <span className="slr-rank__label">{label}</span> : null}
      <span className="slr-rank__letter">{rank}</span>
      {caption ? <span className="slr-rank__caption">{caption}</span> : null}
    </div>
  );
}

export function Bar({ percent, height = 8, tone = 'accent' }: { percent: number; height?: number; tone?: 'accent' | 'warn' }) {
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div className="slr-bar" style={{ height }} role="presentation">
      <div className={`slr-bar__fill slr-bar__fill--${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Pending values are always labelled, never shown as credited (D23). */
export function PendingNote({ children }: { children: ReactNode }) {
  return <p className="slr-pending">{children}</p>;
}

export function Button({
  children, variant = 'primary', ref, ...rest
}: {
  children: ReactNode;
  variant?: 'primary' | 'ghost' | 'cta' | 'warn';
  /** React 19 passes a ref as a plain prop; a dialog needs one to take focus. */
  ref?: React.Ref<HTMLButtonElement>;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button ref={ref} type="button" className={`slr-btn slr-btn--${variant}`} {...rest}>
      {children}
    </button>
  );
}

export function Screen({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <main className="slr-screen" aria-label={label}>
      {children}
    </main>
  );
}

/** A full-width informational strip, used for Arise, Return, non-trading and risk notices. */
export function Notice({ tone = 'info', title, children }: { tone?: 'info' | 'warn'; title?: ReactNode; children: ReactNode }) {
  return (
    <div className={`slr-notice slr-notice--${tone}`} role="status">
      {title ? <strong className="slr-notice__title">{title}</strong> : null}
      <span>{children}</span>
    </div>
  );
}
