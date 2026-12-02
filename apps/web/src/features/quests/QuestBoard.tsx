// Board 4 · Daily quest board (and 7a Saturday, 7b Sunday — the same board, different
// template). Nothing here is tickable: every tier state comes from the server.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BoardView, QuestView } from '@slr/contracts';
import { get } from '../../lib/api';
import { Button, Eyebrow, Notice, Panel, Screen } from '../../ui/primitives';
import { LogSheet } from './LogSheet';
import { RestConfirmation } from './RestConfirmation';
import { boardKey, useBoardCommand } from './useBoard';
import './quests.css';

const WEEKDAY = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dateLabel = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return `${WEEKDAY[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`;
};

export function QuestBoard() {
  // The server decides which day "today" is, under the 03:00 reset; the screen asks for
  // it rather than computing a date from the device clock.
  const status = useQuery({ queryKey: ['status'], queryFn: () => get('status'), staleTime: 30_000 });
  const day = status.data?.today.day;

  const board = useQuery({
    queryKey: boardKey(day ?? ''),
    queryFn: () => get('board', { params: { date: day! } }),
    enabled: !!day,
    staleTime: 30_000,
  });

  const [sheet, setSheet] = useState<string | null>(null);
  const [confirmRest, setConfirmRest] = useState(false);
  const declareRest = useBoardCommand('declareRest', day ?? '');

  if (status.isPending || board.isPending) {
    return (
      <Screen label="Quest board">
        <Eyebrow>[ SYSTEM ] QUEST BOARD</Eyebrow>
        <Panel tone="muted"><p className="slr-pending">Loading today’s board…</p></Panel>
      </Screen>
    );
  }
  if (status.isError || board.isError || !board.data) {
    return (
      <Screen label="Quest board">
        <Eyebrow>[ SYSTEM ] QUEST BOARD</Eyebrow>
        <Panel tone="muted">
          <p style={{ margin: 0 }}>The System cannot reach the server.</p>
          <p className="slr-pending">Anything you log is kept on this device and sent when you reconnect.</p>
          <Button onClick={() => void board.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  const b = board.data as BoardView;
  const mult = (b.pending.multiplierBp / 100).toFixed(2);

  return (
    <Screen label="Quest board">
      <div className="slr-qb__head">
        <Eyebrow>[ SYSTEM ] {dateLabel(b.day)}</Eyebrow>
        <div className="slr-qb__title-row">
          <h1 className="slr-qb__title">{b.heading}</h1>
          <span className="slr-qb__reset">resets 03:00</span>
        </div>
      </div>

      {b.banners.map((banner) => (
        <Notice key={banner.kind} tone={banner.kind === 'finalized' ? 'warn' : 'info'} title={banner.title}>
          {banner.body}
        </Notice>
      ))}

      {b.quests.length > 0 ? (
        <Panel tone="strong">
          <div className="slr-qb__summary">
            <span className="slr-qb__summary-label">Base Hunter XP · pending</span>
            <span className="slr-qb__summary-label">At Min or better</span>
            <span className="slr-qb__summary-label">Streak · finalized</span>
            <span className="slr-qb__summary-value">{b.pending.baseXp}</span>
            <span className="slr-qb__summary-value">{b.pending.atMinOrBetter} / {b.pending.questCount}</span>
            <span className="slr-qb__summary-value slr-qb__mult">×{mult}</span>
          </div>
          <p className="slr-pending">
            Tiers are checked automatically from what you log; nothing is ticked by hand. Tier
            values are base Hunter XP and stay pending until the day finalizes (end of tomorrow).
            Then today’s streak is updated, its multiplier is applied once to the day’s quest
            total and the result is rounded half up. Daily Clear: +15 when all {b.pending.questCount} reach
            MIN, +30 when all reach STD. Attribute XP is separate and depends on quality.
          </p>
        </Panel>
      ) : null}

      {b.quests.map((q) => (
        <QuestCard key={q.attribute} quest={q} onAct={() => setSheet(q.action.sheet)} disabled={b.finalized} />
      ))}

      {b.quests.length > 0 ? (
        <div className="slr-qb__rest">
          <span>Rest day: {b.rest.remainingThisWeek} left this week</span>
          <Button
            variant="ghost"
            disabled={!b.rest.declarable || declareRest.isPending}
            onClick={() => setConfirmRest(true)}
          >
            DECLARE REST
          </Button>
        </div>
      ) : null}

      {declareRest.isError ? (
        <Notice tone="warn" title="Not available">
          {(declareRest.error as { problem?: { detail?: string; title?: string } })?.problem?.detail
            ?? 'That rest day is not available.'}
        </Notice>
      ) : null}

      {confirmRest ? (
        <RestConfirmation
          remaining={b.rest.remainingThisWeek}
          isTradingDay={b.dayType === 'trading'}
          pending={declareRest.isPending}
          onCancel={() => setConfirmRest(false)}
          onConfirm={() => {
            setConfirmRest(false);
            declareRest.mutate({ body: {}, params: { date: b.day } });
          }}
        />
      ) : null}

      {sheet && sheet !== 'session' ? (
        <LogSheet category={sheet as 'STR' | 'COM' | 'INT' | 'ANA'} day={b.day} onClose={() => setSheet(null)} />
      ) : null}
    </Screen>
  );
}

function QuestCard({ quest, onAct, disabled }: { quest: QuestView; onAct: () => void; disabled: boolean }) {
  const primary = quest.attribute === 'DIS';
  return (
    <Panel as="article" tone={primary ? 'primary' : 'quiet'}>
      <div className="slr-quest__head">
        <div className="slr-quest__id">
          <span className="slr-quest__tag">[{quest.attribute}]</span>
          <span className="slr-quest__name">{quest.title}</span>
          <span className="slr-quest__sub">{quest.subtitle}</span>
        </div>
        <span className={`slr-quest__badge${quest.tier > 0 ? ' slr-quest__badge--on' : ''}`}>{quest.badge}</span>
      </div>

      <div className="slr-quest__tiers">
        {quest.tiers.map((t) => (
          <div key={t.label} className={`slr-tier${t.met ? ' slr-tier--met' : ''}`}>
            <span className={`slr-tier__pill${t.met ? ' slr-tier__pill--met' : ''}`}>{t.label} {t.baseXp}</span>
            <span className="slr-tier__req">{t.requirement}</span>
            <span className={`slr-tier__progress${t.met ? ' slr-tier__progress--met' : ''}`}>{t.progress}</span>
          </div>
        ))}
      </div>

      <Button onClick={onAct} disabled={disabled}>{quest.action.label}</Button>
    </Panel>
  );
}
