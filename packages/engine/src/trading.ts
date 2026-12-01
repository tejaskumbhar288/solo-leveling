// Session classification and risk process (PRD 5.1–5.4, D24, D32, D33, A3).
// P&L and actual loss never influence classification, XP, ranks or eligibility.
import type { SessionOutcome, SessionStatus } from './types';

export type RuleId = 'R1' | 'R2' | 'R3a' | 'R3b' | 'R3c' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'J';
export interface RuleDef { id: RuleId; severity: 'major' | 'minor'; group: 'schedule' | 'strategy' | 'risk' | 'behaviour' | 'journal' }

export const DEFAULT_RULES: RuleDef[] = [
  { id: 'R1', severity: 'major', group: 'schedule' },
  { id: 'R2', severity: 'major', group: 'strategy' },
  { id: 'R3a', severity: 'major', group: 'risk' },
  { id: 'R3b', severity: 'major', group: 'risk' },
  { id: 'R3c', severity: 'major', group: 'risk' },
  { id: 'R4', severity: 'major', group: 'behaviour' },
  { id: 'R5', severity: 'major', group: 'behaviour' },
  { id: 'R6', severity: 'major', group: 'risk' },
  { id: 'R7', severity: 'minor', group: 'behaviour' },
  { id: 'R8', severity: 'minor', group: 'behaviour' },
  { id: 'J', severity: 'minor', group: 'journal' },
];

export interface Trade {
  plannedDollarSlCents: number;
  actualLossCents?: number | null; // optional (OD-3)
  exitType: 'stop' | 'target' | 'manual';
  enteredAfterOverrun?: boolean;   // set by the API when entry is after the day's risk overrun
  pnlCents?: number | null;        // never used in any check
}

export type NoTradeReason = 'no_valid_setup' | 'criteria_not_met' | 'conditions_unclear' | 'daily_loss_limit' | 'other';
const PATIENT_REASONS: NoTradeReason[] = ['no_valid_setup', 'criteria_not_met', 'conditions_unclear'];

export interface SessionReport {
  trades: Trade[];
  answers: Partial<Record<RuleId, boolean>>; // Yes = rule followed
  journal: boolean;
  noTrade?: { reason: NoTradeReason; note?: string; hesitation: boolean; checkInInWindow: boolean };
  riskControlBypass?: boolean; // D33: traded while a risk review was outstanding
}

export interface Classification {
  status: SessionStatus;
  outcome: SessionOutcome;
  brokenMajor: RuleId[];
  brokenMinor: RuleId[];
  riskViolation: boolean; // R3a–R3c, R6 or a risk-control bypass
  revenge: boolean;
  patientCredit: boolean;
}

/** First match wins (Stage 5 section 7). `report` null on an eligible day = Unverified. */
export function classifySession(report: SessionReport | null, approvedDollarSlCents: number, maxDailyLossSet: boolean, rules: RuleDef[] = DEFAULT_RULES): Classification {
  if (!report) {
    return { status: 'unverified', outcome: 'unverified', brokenMajor: [], brokenMinor: [], riskViolation: false, revenge: false, patientCredit: false };
  }
  const sev = new Map(rules.map((r) => [r.id, r]));
  const broken = new Set<RuleId>();
  for (const [id, yes] of Object.entries(report.answers) as [RuleId, boolean][]) {
    if (yes === false && sev.has(id)) broken.add(id);
  }
  if (!maxDailyLossSet) broken.delete('R3c'); // R3c inactive until set (5.2)
  // R3a is auto-checked on the planned Dollar SL; slippage never fails it (D24).
  if (report.trades.some((t) => t.plannedDollarSlCents > approvedDollarSlCents)) broken.add('R3a');
  if (report.trades.some((t) => t.enteredAfterOverrun)) broken.add('R6');
  const noTrade = report.trades.length === 0 && report.noTrade;
  if (noTrade && report.noTrade!.hesitation) broken.add('R8');
  if (!report.journal && !(noTrade && report.noTrade!.note)) broken.add('J');

  const brokenMajor = [...broken].filter((id) => sev.get(id)?.severity === 'major');
  const brokenMinor = [...broken].filter((id) => sev.get(id)?.severity === 'minor');
  const riskViolation = !!report.riskControlBypass || brokenMajor.some((id) => sev.get(id)?.group === 'risk');
  const revenge = broken.has('R5');

  if (brokenMajor.length > 0 || report.riskControlBypass) {
    return { status: 'violation', outcome: 'violation', brokenMajor, brokenMinor, riskViolation, revenge, patientCredit: false };
  }
  if (brokenMinor.length > 0) {
    return { status: 'disciplined', outcome: 'minor', brokenMajor, brokenMinor, riskViolation: false, revenge: false, patientCredit: false };
  }
  if (noTrade) {
    const nt = report.noTrade!;
    const patientCredit = PATIENT_REASONS.includes(nt.reason) && nt.checkInInWindow;
    return { status: 'disciplined', outcome: 'abstention', brokenMajor, brokenMinor, riskViolation: false, revenge: false, patientCredit };
  }
  return { status: 'disciplined', outcome: 'clean', brokenMajor, brokenMinor, riskViolation: false, revenge: false, patientCredit: false };
}

/** Daily actual loss (A3): reported actual losses; a stop exit with none entered counts at its planned Dollar SL. */
export function dailyActualLossCents(trades: Trade[]): number {
  return trades.reduce((s, t) => {
    if (t.actualLossCents != null) return s + Math.max(0, t.actualLossCents);
    return s + (t.exitType === 'stop' ? t.plannedDollarSlCents : 0);
  }, 0);
}

export interface Overrun { amountOverCents: number; slippageContributed: boolean }
/** Risk overrun (D32): actual daily loss above the max daily loss. Not a violation by itself. */
export function detectOverrun(trades: Trade[], maxDailyLossCents: number | null): Overrun | null {
  if (maxDailyLossCents == null) return null;
  const loss = dailyActualLossCents(trades);
  if (loss <= maxDailyLossCents) return null;
  const slippageContributed = trades.some((t) => t.actualLossCents != null && t.actualLossCents > t.plannedDollarSlCents);
  return { amountOverCents: loss - maxDailyLossCents, slippageContributed };
}

export const slippageCents = (t: Trade): number =>
  t.actualLossCents != null ? Math.max(0, t.actualLossCents - t.plannedDollarSlCents) : 0;
