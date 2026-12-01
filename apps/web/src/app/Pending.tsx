// A route that exists in the shell but whose screen arrives in a later phase.
// It names its approved board and its roadmap phase, so nothing looks finished that is not.
import { Eyebrow, Panel, Screen } from '../ui/primitives';

export function Pending({ board, phase }: { board: string; phase: string }) {
  return (
    <Screen label={board}>
      <Eyebrow right={phase}>[ SYSTEM ] NOT YET BUILT</Eyebrow>
      <h1 style={{ fontSize: 'var(--fs-h3)' }}>{board.toUpperCase()}</h1>
      <Panel tone="muted">
        <p style={{ margin: 0, fontSize: 'var(--fs-body)' }}>
          This screen is specified on Stage 4 board <strong>{board}</strong> and is built in phase {phase}.
        </p>
        <p className="slr-pending">
          The route, the tab bar and the design tokens are in place, so the screen drops in here
          without moving anything else.
        </p>
      </Panel>
    </Screen>
  );
}
