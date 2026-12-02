// Board 4a · Log sheets. There are no tier buttons: the tier and the AXP are calculated
// from what you enter, and the sheet only ever sends a log.
import { useState } from 'react';
import type { CommandBody } from '@slr/contracts';
import { Button } from '../../ui/primitives';
import { newId, useBoardCommand } from './useBoard';

type Category = 'STR' | 'COM' | 'INT' | 'ANA';

const TITLE: Record<Category, string> = {
  STR: 'LOG ACTIVITY', COM: 'ENGLISH PRACTICE', INT: 'LOG PROBLEM', ANA: 'LOG APTITUDE',
};
const TAG: Record<Category, string> = {
  STR: 'STRENGTH', COM: 'COMMUNICATION', INT: 'INTELLIGENCE', ANA: 'ANALYTICAL',
};

export function LogSheet({ category, day, onClose }: { category: Category; day: string; onClose: () => void }) {
  const create = useBoardCommand('createLog', day);
  const [error, setError] = useState<string | null>(null);

  const send = async (payload: CommandBody<'createLog'>['payload']) => {
    setError(null);
    try {
      await create.mutateAsync({
        body: { id: newId(), occurredAt: new Date().toISOString(), payload },
      });
      onClose();
    } catch (e) {
      const p = (e as { problem?: { detail?: string; title?: string } })?.problem;
      setError(p?.detail ?? p?.title ?? 'That could not be saved.');
    }
  };

  return (
    <div className="slr-sheet__scrim" role="presentation" onClick={onClose}>
      <section
        className="slr-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={TITLE[category]}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="slr-sheet__grip" />
        <div className="slr-sheet__head">
          <span className="slr-sheet__title">{TITLE[category]}</span>
          <span className="slr-sheet__tag">{TAG[category]}</span>
        </div>

        {category === 'STR' ? <StrengthForm onSubmit={send} busy={create.isPending} /> : null}
        {category === 'COM' ? <EnglishForm onSubmit={send} busy={create.isPending} /> : null}
        {category === 'INT' ? <ProblemForm onSubmit={send} busy={create.isPending} /> : null}
        {category === 'ANA' ? <AptitudeForm onSubmit={send} busy={create.isPending} /> : null}

        {error ? <p className="slr-sheet__error" role="alert">{error}</p> : null}
        <button type="button" className="slr-sheet__close" onClick={onClose}>CLOSE</button>
      </section>
    </div>
  );
}

type Submit = (payload: CommandBody<'createLog'>['payload']) => void | Promise<void>;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="slr-field"><span className="slr-field__label">{label}</span>{children}</label>;
}

function Chips<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly T[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <div className="slr-chips" role="group" aria-label={label}>
      <span className="slr-field__label">{label}</span>
      <div className="slr-chips__row">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            className={`slr-chip${o === value ? ' slr-chip--on' : ''}`}
            onClick={() => onChange(o)}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

function StrengthForm({ onSubmit, busy }: { onSubmit: Submit; busy: boolean }) {
  const [minutes, setMinutes] = useState('45');
  const [activity, setActivity] = useState<'planned' | 'extra' | 'walk_light' | 'stretching'>('planned');
  const [intensity, setIntensity] = useState<'light' | 'moderate' | 'hard'>('moderate');
  const mins = Number(minutes) || 0;

  return (
    <form
      className="slr-form"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit(activity === 'stretching' || activity === 'walk_light'
          ? { kind: 'recovery', category: 'STR', minutes: mins, intensity }
          : { kind: 'workout', category: 'STR', activity, minutes: mins, intensity });
      }}
    >
      <Field label="Minutes">
        <input className="slr-input" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} required />
      </Field>
      <Chips label="Activity" options={['planned', 'extra', 'walk_light', 'stretching'] as const} value={activity} onChange={setActivity} />
      <Chips label="Intensity" options={['light', 'moderate', 'hard'] as const} value={intensity} onChange={setIntensity} />
      <Calculated>
        {mins >= 15
          ? `MIN ✓ (≥15 min)${activity === 'planned' ? ' · STD ✓ (planned workout)' : ''}`
          : `${mins} min — Minimum needs 15`}
      </Calculated>
      <Button variant="cta" type="submit" disabled={busy || mins <= 0}>{busy ? 'SAVING…' : 'SAVE'}</Button>
    </form>
  );
}

function EnglishForm({ onSubmit, busy }: { onSubmit: Submit; busy: boolean }) {
  const [tab, setTab] = useState<'new_word' | 'word_review' | 'grammar' | 'rewrite'>('new_word');
  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [usage, setUsage] = useState('');
  const [correct, setCorrect] = useState(true);
  const [topic, setTopic] = useState('');
  const [attempted, setAttempted] = useState('10');
  const [right, setRight] = useState('8');
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState('');

  return (
    <form
      className="slr-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (tab === 'new_word') void onSubmit({ kind: 'new_word', category: 'COM', word, meaning, usage });
        else if (tab === 'word_review') void onSubmit({ kind: 'word_review', category: 'COM', word, correct });
        else if (tab === 'grammar') void onSubmit({ kind: 'grammar', category: 'COM', topic, attempted: Number(attempted) || 0, correct: Number(right) || 0 });
        else void onSubmit({ kind: 'rewrite', category: 'COM', before, after });
      }}
    >
      <Chips label="What are you logging?" options={['new_word', 'word_review', 'grammar', 'rewrite'] as const} value={tab} onChange={setTab} />

      {tab === 'new_word' ? (
        <>
          <Field label="New word"><input className="slr-input" value={word} onChange={(e) => setWord(e.target.value)} required /></Field>
          <Field label="Meaning"><input className="slr-input" value={meaning} onChange={(e) => setMeaning(e.target.value)} required /></Field>
          <Field label="Example usage"><input className="slr-input" value={usage} onChange={(e) => setUsage(e.target.value)} required /></Field>
          <Calculated>It enters the review schedule today, and comes back tomorrow.</Calculated>
        </>
      ) : null}

      {tab === 'word_review' ? (
        <>
          <Field label="Word"><input className="slr-input" value={word} onChange={(e) => setWord(e.target.value)} required /></Field>
          <Chips label="Did you get it right?" options={['yes', 'no'] as const} value={correct ? 'yes' : 'no'} onChange={(v) => setCorrect(v === 'yes')} />
          <Calculated>Five reviewed words reach the Minimum tier.</Calculated>
        </>
      ) : null}

      {tab === 'grammar' ? (
        <>
          <Field label="Topic"><input className="slr-input" value={topic} onChange={(e) => setTopic(e.target.value)} required /></Field>
          <Field label="Attempted"><input className="slr-input" inputMode="numeric" value={attempted} onChange={(e) => setAttempted(e.target.value)} /></Field>
          <Field label="Correct"><input className="slr-input" inputMode="numeric" value={right} onChange={(e) => setRight(e.target.value)} /></Field>
          <Calculated>Grammar accuracy feeds Communication AXP and the rank gates.</Calculated>
        </>
      ) : null}

      {tab === 'rewrite' ? (
        <>
          <Field label="Before"><input className="slr-input" value={before} onChange={(e) => setBefore(e.target.value)} required /></Field>
          <Field label="After"><input className="slr-input" value={after} onChange={(e) => setAfter(e.target.value)} required /></Field>
          <Calculated>Three rewrites are part of the Standard tier.</Calculated>
        </>
      ) : null}

      <Button variant="cta" type="submit" disabled={busy}>{busy ? 'SAVING…' : 'SAVE'}</Button>
    </form>
  );
}

function ProblemForm({ onSubmit, busy }: { onSubmit: Submit; busy: boolean }) {
  const [name, setName] = useState('');
  const [difficulty, setDifficulty] = useState<'E' | 'M' | 'H'>('M');
  const [independence, setIndependence] = useState<'independent' | 'hint' | 'solution'>('independent');
  const [isRevision, setIsRevision] = useState(false);

  return (
    <form
      className="slr-form"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit({ kind: 'problem', category: 'INT', name, difficulty, independence, isRevision });
      }}
    >
      <Field label="Problem"><input className="slr-input" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
      <Chips label="Difficulty" options={['E', 'M', 'H'] as const} value={difficulty} onChange={setDifficulty} />
      <Chips label="How did you solve it?" options={['independent', 'hint', 'solution'] as const} value={independence} onChange={setIndependence} />
      <Chips label="Type" options={['new', 'revision'] as const} value={isRevision ? 'revision' : 'new'} onChange={(v) => setIsRevision(v === 'revision')} />
      <Calculated>
        {independence === 'independent'
          ? 'Solved independently pays full Attribute XP.'
          : independence === 'hint'
            ? 'A hint pays 60% of the Attribute XP, and is honest.'
            : 'Reading the solution still counts, at 25%.'}
      </Calculated>
      <Button variant="cta" type="submit" disabled={busy || !name}>{busy ? 'SAVING…' : 'SAVE'}</Button>
    </form>
  );
}

function AptitudeForm({ onSubmit, busy }: { onSubmit: Submit; busy: boolean }) {
  const [attempted, setAttempted] = useState('10');
  const [correct, setCorrect] = useState('7');
  const [minutes, setMinutes] = useState('14');
  const [area, setArea] = useState<'quant' | 'logical' | 'patterns' | 'verbal' | 'puzzles' | 'critical'>('logical');
  const [level, setLevel] = useState<'1' | '2' | '3'>('1');
  const [timed, setTimed] = useState(false);
  const a = Number(attempted) || 0;
  const c = Number(correct) || 0;

  return (
    <form
      className="slr-form"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit({
          kind: 'aptitude', category: 'ANA', area,
          level: Number(level) as 1 | 2 | 3,
          attempted: a, correct: c, minutes: Number(minutes) || 0, timedTest: timed,
        });
      }}
    >
      <Field label="Questions attempted"><input className="slr-input" inputMode="numeric" value={attempted} onChange={(e) => setAttempted(e.target.value)} /></Field>
      <Field label="Correct"><input className="slr-input" inputMode="numeric" value={correct} onChange={(e) => setCorrect(e.target.value)} /></Field>
      <Field label="Time (min)"><input className="slr-input" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></Field>
      <Chips label="Area" options={['quant', 'logical', 'patterns', 'verbal', 'puzzles', 'critical'] as const} value={area} onChange={setArea} />
      <Chips label="Level" options={['1', '2', '3'] as const} value={level} onChange={setLevel} />
      <Chips label="Timed test?" options={['no', 'yes'] as const} value={timed ? 'yes' : 'no'} onChange={(v) => setTimed(v === 'yes')} />
      <Calculated>
        {a > 0
          ? `${c}/${a} = ${Math.round((c / a) * 100)}% accuracy. The ×1.2 Attribute XP bonus needs ≥80%.`
          : 'Enter how many you attempted.'}
      </Calculated>
      <Button variant="cta" type="submit" disabled={busy || a <= 0 || c > a}>{busy ? 'SAVING…' : 'SAVE'}</Button>
    </form>
  );
}

function Calculated({ children }: { children: React.ReactNode }) {
  return (
    <div className="slr-calculated">
      <span className="slr-calculated__label">CALCULATED</span>
      <span className="slr-calculated__text">{children}</span>
    </div>
  );
}
