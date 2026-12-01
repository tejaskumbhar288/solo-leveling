// application/problem+json with a stable code. Each code maps one-to-one to the calm
// wording on a Stage 4 screen (Stage 5 section 4).
import { z } from 'zod';

export const ProblemCode = z.enum([
  'DAY_FINALIZED',
  'SCALING_REQUIRED',
  'RISK_REVIEW_OUTSTANDING',
  'REST_DAY_UNAVAILABLE',
  'OUTSIDE_WINDOW',
  'NOT_ELIGIBLE',
  'COOLING_OFF_ACTIVE',
  'VALIDATION_FAILED',
  'CONFLICT',
  'NOT_FOUND',
  'UNAUTHORIZED',
  'EMAIL_NOT_ALLOWED',
  'RATE_LIMITED',
  'ACCOUNT_NOT_EMPTY',
  'TRIAL_COOLDOWN',
  'ALREADY_SUBMITTED',
  'INTERNAL',
]);
export type ProblemCode = z.infer<typeof ProblemCode>;

export const Problem = z.object({
  type: z.string().default('about:blank'),
  title: z.string(),
  status: z.int().min(400).max(599),
  code: ProblemCode,
  detail: z.string().optional(),
  /** NOT_ELIGIBLE lists the failed checks, so the screen can show them unchanged. */
  failed: z.array(z.string()).optional(),
  /** VALIDATION_FAILED lists the field paths. */
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});
export type Problem = z.infer<typeof Problem>;

export const PROBLEM_STATUS: Record<ProblemCode, number> = {
  DAY_FINALIZED: 409,
  SCALING_REQUIRED: 409,
  RISK_REVIEW_OUTSTANDING: 409,
  REST_DAY_UNAVAILABLE: 409,
  OUTSIDE_WINDOW: 409,
  NOT_ELIGIBLE: 409,
  COOLING_OFF_ACTIVE: 409,
  VALIDATION_FAILED: 422,
  CONFLICT: 409,
  NOT_FOUND: 404,
  UNAUTHORIZED: 401,
  EMAIL_NOT_ALLOWED: 403,
  RATE_LIMITED: 429,
  ACCOUNT_NOT_EMPTY: 409,
  TRIAL_COOLDOWN: 409,
  ALREADY_SUBMITTED: 409,
  INTERNAL: 500,
};

/** The wording each code shows, taken from the approved boards. */
export const PROBLEM_TITLE: Record<ProblemCode, string> = {
  DAY_FINALIZED: 'That day has finalized',
  SCALING_REQUIRED: 'Raising the Dollar SL goes through the scaling flow',
  RISK_REVIEW_OUTSTANDING: 'Complete the risk review first',
  REST_DAY_UNAVAILABLE: 'No rest day available',
  OUTSIDE_WINDOW: 'Outside the trading window',
  NOT_ELIGIBLE: 'Not eligible yet',
  COOLING_OFF_ACTIVE: 'Cooling-off is still running',
  VALIDATION_FAILED: "That doesn't look right",
  CONFLICT: 'Not saved: day closed',
  NOT_FOUND: 'Not found',
  UNAUTHORIZED: 'Please sign in again',
  EMAIL_NOT_ALLOWED: 'This System has one Hunter',
  RATE_LIMITED: 'Too many requests',
  ACCOUNT_NOT_EMPTY: 'Import needs an empty account',
  TRIAL_COOLDOWN: 'The trial can be retried after 7 days',
  ALREADY_SUBMITTED: 'Already submitted this week',
  INTERNAL: 'The System hit an error',
};

export const problem = (code: ProblemCode, detail?: string, extra?: Partial<Problem>): Problem => ({
  type: 'about:blank',
  title: PROBLEM_TITLE[code],
  status: PROBLEM_STATUS[code],
  code,
  ...(detail ? { detail } : {}),
  ...extra,
});
