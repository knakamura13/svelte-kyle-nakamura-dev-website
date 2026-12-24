/**
 * Runs `playwright test` with the given arguments, after waiting for a turn. Several sessions run tests of several
 * repositories on one Mac, and whole runs at the same time fail because they run out of time. So they share one queue:
 * whoever listens on 127.0.0.1:5189 has the turn. Other repositories use the same port, so don't change it here alone.
 *
 * The turn can't be taken in a `globalSetup`, because Playwright starts the `webServer` (a build) before that.
 * Playwright runs inside this process, so the port is free again as soon as the run ends, also when it is killed.
 */

import { readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 5189;
const LOOK_AGAIN_MS = 3000;

/** The options that take the next argument as their value, so `--project webkit` names no spec file. */
const TAKES_VALUE =
	/^(-c|-j|-G|--(add-reporter|browser|config|global-timeout|grep-invert|last-failed-file|max-failures|output|project|repeat-each|reporter|retries|shard|test-list|test-list-invert|timeout|trace|tsconfig|workers))$/;

/**
 * A run of some spec files, or of tests by name, is short and doesn't wait. `--grep-invert` leaves most tests in, and
 * a filter such as `tests/solver` can match every spec file, so those are whole runs.
 * @param {string[]} args
 */
function isWholeRun(args) {
	if (args.some((arg) => /^(-g.*|--grep(=.*)?|--last-failed|--list|--help|-h)$/.test(arg)))
		return false;
	const suite = /playwright\.(solver|gpu)\.config\.ts/.exec(args.join(' '))?.[1] ?? '';
	const folder = resolve('tests', suite);
	const specs = readdirSync(folder)
		.filter((name) => /\.(spec|gpu)\.ts$/.test(name))
		.map((name) => resolve(folder, name));
	// Playwright reads a filter as a regular expression on the absolute path, with an optional `:line:column`.
	const named = args
		.filter((arg, index) => !arg.startsWith('-') && !TAKES_VALUE.test(args[index - 1] ?? ''))
		.map((arg) => new RegExp(arg.replace(/(:\d+){1,2}$/, ''), 'i'));
	const chosen = specs.filter((path) => named.some((filter) => filter.test(path)));
	return chosen.length === 0 || chosen.length === specs.length;
}

/** Resolves once this process listens on the port. */
async function takeTurn() {
	for (let isFirst = true; ; isFirst = false) {
		const server = createServer();
		const isMine = await new Promise((done, fail) => {
			server.once('listening', () => done(true));
			server.once('error', (/** @type {NodeJS.ErrnoException} */ error) =>
				error.code === 'EADDRINUSE' ? done(false) : fail(error)
			);
			server.listen({ port: PORT, host: '127.0.0.1' });
		});
		if (isMine) return void server.unref();
		// On stderr, so that a reporter that writes JSON to stdout stays readable.
		if (isFirst)
			console.error(
				`Another whole test run has the turn (127.0.0.1:${PORT}). This one starts after it.`
			);
		await sleep(LOOK_AGAIN_MS);
	}
}

// Each CI job has a machine of its own.
if (!process.env.CI && isWholeRun(process.argv.slice(2))) await takeTurn();

process.argv.splice(2, 0, 'test');
await import('@playwright/test/cli');
