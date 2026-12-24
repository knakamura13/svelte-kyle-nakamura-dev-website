import type { MassBalance } from './solver/types';
import { UNIT_SPACE } from './units';

/**
 * Does the smoke add up? The solver counts every milligram of PM2.5 that enters the Home (what was in the air when the run began,
 * what the visitor released, what outdoor air carried in) and every milligram that leaves the books (what is in the air now,
 * what went out through Openings, what purifiers removed, what settled or stuck to a surface). At every moment
 * initial + emitted + inflow = inAir + outflow + removed + deposited (`MassBalance` in solver/types.ts). This file is the one
 * place that says how far apart the two sides may be: the Physics panel's verdict and the tests that check each backend read it.
 */

/**
 * How far apart the two sides may be, as a share of the smoke that has come in: 0.1 %.
 *
 * Why this number. It was set at 20 times what the WebGPU solver was out by on the page's own Studio run (tests/solver/massBalanceScenario.ts:
 * smoke in the air at the start, smoke carried in by a west wind and out through three Openings, a release at a point, a purifier,
 * deposition, then the Openings shut), and 8 times smaller than the smallest term of the books in that run (deposition, 0.8 % of what came
 * in), so a term that is counted wrong by an eighth is seen. Taking out the tally of deposition, on either backend, fails both tests
 * within 20 simulated seconds. Since both solvers carry what a store rounds off into the next step, the worst of 900 snapshots is 6.9e-8 and 3.3e-8
 * on the WebGPU solver (0.15 m and 0.1 m cells), and a sealed, still Home whose only loss is deposition stays within 4e-8 for 30 simulated
 * minutes at 0.3 m cells, where it used to reach 1.6e-3 (status doc, known issue 17). The number stays where it was: it is the size of
 * mistake worth telling a visitor about, with room for other graphics chips.
 */
export const MASS_BALANCE_TOLERANCE = 1e-3;

/** Mass that has come into the Home since the run began, mg. */
export const massGained = (mass: MassBalance) => mass.initial + mass.emitted + mass.inflow;

/** Mass that is accounted for, mg: in the air, carried out, cleaned or settled. */
export const massAccounted = (mass: MassBalance) => mass.inAir + mass.outflow + mass.removed + mass.deposited;

/**
 * |gained − accounted| / gained: how much of the smoke that came in the books cannot place. Null while nothing has come in, because
 * there is nothing to balance. A total that is not a number is as far from balancing as it can be, so it reads Infinity.
 */
export function massBalanceError(mass: MassBalance): number | null {
	const terms = [mass.initial, mass.emitted, mass.inflow, mass.inAir, mass.outflow, mass.removed, mass.deposited];
	if (!terms.every(Number.isFinite)) return Infinity;
	const gained = massGained(mass);
	if (!(gained > 0)) return null;
	return Math.abs(gained - massAccounted(mass)) / gained;
}

/** `waiting`: no smoke has come in, so there is nothing to balance. `balanced`: the two sides agree to within the tolerance. `off`: they do not. */
export type BalanceState = 'waiting' | 'balanced' | 'off';

export interface BalanceVerdict {
	state: BalanceState;
	/** |gained − accounted| / gained, or null while there is nothing to balance. */
	error: number | null;
	/** One sentence for the panel. */
	text: string;
}

const percentFormat = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 2, maximumFractionDigits: 20 });

/** The smallest error the panel prints as a number, a millionth of the smoke: below it the books are as good as the 32-bit fields can keep them. */
const FLOOR = 1e-6;

/** A fraction as a percentage to two significant digits, "0.019 %", and "< 0.0001 %" for what is below `FLOOR`. */
export function formatErrorPercent(error: number): string {
	if (!Number.isFinite(error)) return '—';
	if (error < FLOOR) return `<${UNIT_SPACE}0.0001${UNIT_SPACE}%`;
	return `${percentFormat.format(error * 100)}${UNIT_SPACE}%`;
}

/**
 * What to say to a screen reader when the books change state, or null to say nothing. Only a change that matters is said: going out of
 * balance, and coming back. The panel starting to have something to balance (`waiting` to `balanced`), and starting over (back to
 * `waiting`), are not, and nor is a verdict that stays as it is while its number moves.
 */
export function balanceAnnouncement(before: BalanceState, after: BalanceVerdict): string | null {
	if (after.state === before) return null;
	if (after.state === 'off') {
		return after.error !== null && Number.isFinite(after.error)
			? `The smoke books are out by ${formatErrorPercent(after.error)}, more than the solver is held to. The Physics panel has the numbers.`
			: 'The smoke totals are not numbers any more. The Physics panel has them.';
	}
	return after.state === 'balanced' && before === 'off' ? 'The smoke books balance again.' : null;
}

/**
 * Where the books stand, for the Physics panel. `mass` is what the solver last reported, or null before its first step; `previous` is
 * the state the panel was in, which gives it some memory: once it has gone `off`, it comes back to `balanced` only when the error is
 * under half the tolerance, so a figure that sits on the line does not flip the verdict and its announcement back and forth.
 */
export function balanceVerdict(mass: MassBalance | null, previous: BalanceState = 'waiting', tolerance = MASS_BALANCE_TOLERANCE): BalanceVerdict {
	const error = mass ? massBalanceError(mass) : null;
	if (error === null) return { state: 'waiting', error: null, text: 'No smoke yet, so there is nothing to balance.' };
	if (!Number.isFinite(error)) return { state: 'off', error, text: 'The smoke totals are not numbers any more, so the books cannot balance.' };
	const state: BalanceState = error > tolerance || (previous === 'off' && error > tolerance / 2) ? 'off' : 'balanced';
	if (state === 'balanced') return { state, error, text: error < FLOOR ? `The books balance to better than 0.0001${UNIT_SPACE}%.` : `The books balance to ${formatErrorPercent(error)}.` };
	return { state, error, text: `The books are out by ${formatErrorPercent(error)}, more than the ${formatErrorPercent(tolerance)} the solver is held to.` };
}
