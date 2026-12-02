// Activity logs: the ONLY thing the user creates. Quest tiers are a view over logs,
// never ticked by hand (FR-05, Stage 5 section 8, Quest Board wording).
import { z } from 'zod';
import {
  AptitudeArea, AptitudeLevel, Cents, Difficulty, Independence, Instant, Intensity,
  LocalDay, LongText, ShortText, Uuid,
} from './primitives';

/** STR · a workout or a recovery session. Minutes are capped at 90 per day across logs (A11). */
export const WorkoutLog = z.object({
  kind: z.literal('workout'),
  category: z.literal('STR'),
  activity: z.enum(['planned', 'extra', 'walk_light', 'stretching']),
  minutes: z.int().min(1).max(600),
  intensity: Intensity,
  note: ShortText.optional(),
});

export const RecoveryLog = z.object({
  kind: z.literal('recovery'),
  category: z.literal('STR'),
  minutes: z.int().min(1).max(600),
  intensity: Intensity.default('light'),
  note: ShortText.optional(),
});

/** STR · the 4-weekly Strength Assessment that drives the Improvement Index (PRD 4.3). */
export const StrengthAssessmentLog = z.object({
  kind: z.literal('strength_assessment'),
  category: z.literal('STR'),
  pushups: z.int().min(0).max(1000),
  plankSeconds: z.int().min(0).max(7200),
  squats: z.int().min(0).max(2000),
  run2kmSeconds: z.int().min(1).max(14400),
});

/** COM · a new word with meaning and usage. Enters the Leitner box 1 (1/3/7/21 days). */
export const NewWordLog = z.object({
  kind: z.literal('new_word'),
  category: z.literal('COM'),
  word: z.string().trim().min(1).max(80),
  meaning: ShortText,
  usage: ShortText,
});

/** COM · one review answer. Feeds the revision quiz, retention and the COM gates. */
export const WordReviewLog = z.object({
  kind: z.literal('word_review'),
  category: z.literal('COM'),
  wordId: Uuid.optional(),
  word: z.string().trim().min(1).max(80),
  correct: z.boolean(),
});

export const GrammarLog = z.object({
  kind: z.literal('grammar'),
  category: z.literal('COM'),
  topic: ShortText,
  attempted: z.int().min(1).max(200),
  correct: z.int().min(0).max(200),
}).refine((d) => d.correct <= d.attempted, { message: 'correct cannot exceed attempted', path: ['correct'] });

export const RewriteLog = z.object({
  kind: z.literal('rewrite'),
  category: z.literal('COM'),
  before: ShortText,
  after: ShortText,
});

export const WritingLog = z.object({
  kind: z.literal('writing'),
  category: z.literal('COM'),
  text: LongText,
  /** Self-graded rubric, 1–4 each (PRD 4.3). Only the Sunday Bonus tier asks for it. */
  rubric: z.object({
    grammar: z.int().min(1).max(4),
    clarity: z.int().min(1).max(4),
    vocabulary: z.int().min(1).max(4),
    sentenceConstruction: z.int().min(1).max(4),
  }).optional(),
});

/** INT · one problem attempt. The topic is derived server-side when it is left out. */
export const ProblemLog = z.object({
  kind: z.literal('problem'),
  category: z.literal('INT'),
  name: ShortText,
  url: z.url().optional(),
  difficulty: Difficulty,
  topic: ShortText.optional(),
  independence: Independence,
  isRevision: z.boolean().default(false),
  minutes: z.int().min(1).max(600).optional(),
});

/** ANA · one aptitude practice session. */
export const AptitudeLog = z.object({
  kind: z.literal('aptitude'),
  category: z.literal('ANA'),
  area: AptitudeArea,
  level: AptitudeLevel,
  attempted: z.int().min(1).max(500),
  correct: z.int().min(0).max(500),
  minutes: z.int().min(1).max(600),
  timedTest: z.boolean().default(false),
}).refine((d) => d.correct <= d.attempted, { message: 'correct cannot exceed attempted', path: ['correct'] });

/** DIS · Saturday / holiday Discipline Study. Pays DIS AXP once per day. */
export const StudyLog = z.object({
  kind: z.literal('study'),
  category: z.literal('DIS'),
  minutes: z.int().min(1).max(600),
  takeaways: z.array(ShortText).max(10).default([]),
  linkedJournalDay: LocalDay.optional(),
});

export const LogPayload = z.discriminatedUnion('kind', [
  WorkoutLog, RecoveryLog, StrengthAssessmentLog,
  NewWordLog, WordReviewLog, GrammarLog, RewriteLog, WritingLog,
  ProblemLog, AptitudeLog, StudyLog,
]);
export type LogPayload = z.infer<typeof LogPayload>;
export const LOG_KINDS = [
  'workout', 'recovery', 'strength_assessment', 'new_word', 'word_review',
  'grammar', 'rewrite', 'writing', 'problem', 'aptitude', 'study',
] as const;

/** POST /logs — the id is client-generated so the offline outbox can retry safely. */
export const CreateLog = z.object({
  id: Uuid,
  /** When it happened. The API maps it to its local day with the tz and reset time in effect. */
  occurredAt: Instant,
  payload: LogPayload,
});
export type CreateLog = z.infer<typeof CreateLog>;

/** PATCH /logs/:id — a full replacement of the payload; last write wins by clientUpdatedAt. */
export const UpdateLog = z.object({ occurredAt: Instant.optional(), payload: LogPayload });
export type UpdateLog = z.infer<typeof UpdateLog>;

/** POST /days/:date/rest — the floating rest day (PRD 6.3): one a week, before any log that day. */
export const DeclareRest = z.object({ note: ShortText.optional() });

/** A log as a read model returns it. */
export const LogView = z.object({
  id: Uuid,
  day: LocalDay,
  occurredAt: Instant,
  payload: LogPayload,
  /** Hidden once the day is finalized; shown in history. */
  editable: z.boolean(),
  axpContribution: Cents.optional(),
});
export type LogView = z.infer<typeof LogView>;

// Inferred types for every schema the API and the app bind to.
export type WorkoutLog = z.infer<typeof WorkoutLog>;
export type ProblemLog = z.infer<typeof ProblemLog>;
export type AptitudeLog = z.infer<typeof AptitudeLog>;
export type DeclareRest = z.infer<typeof DeclareRest>;
