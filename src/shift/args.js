import { assertRunId, makeRunId } from '../run/run-dir.js';

export const SHIFT_USAGE =
  'Usage: node bin/shift.js [--shift-id ID] [--hours 6.5] [--max-fixes N] [--retry-refused] [--adaptive-scout] [--no-staging-scan] [--drill full|quick|off]';

function positiveNumber(name, value, integer) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || (integer && !Number.isInteger(n))) {
    throw new Error(`${name} needs a positive ${integer ? 'whole number' : 'number'}, got ${JSON.stringify(value)}`);
  }
  return n;
}

/**
 * Parses shift arguments (shared by bin/shift.js and bin/night-shift.js).
 * @returns {{shiftId: string, options: {hours?: number, maxFixes?: number, retryRefused: boolean, stagingScan: boolean}}}
 */
export function parseShiftArgs(argv, now = () => new Date()) {
  let shiftId;
  const options = { retryRefused: false, stagingScan: true, drill: 'full' };
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    const eq = raw.indexOf('=');
    const name = raw.startsWith('--') && eq !== -1 ? raw.slice(0, eq) : raw;
    const value = () => (eq !== -1 && raw.startsWith('--') ? raw.slice(eq + 1) : argv[++i]);
    if (name === '--shift-id') shiftId = value();
    else if (name === '--hours') options.hours = positiveNumber('--hours', value(), false);
    else if (name === '--max-fixes') options.maxFixes = positiveNumber('--max-fixes', value(), true);
    else if (raw === '--retry-refused') options.retryRefused = true;
    else if (raw === '--adaptive-scout') options.adaptiveScout = true;
    else if (raw === '--no-staging-scan') options.stagingScan = false;
    else if (name === '--drill') {
      const v = value();
      if (!['full', 'quick', 'off'].includes(v)) {
        throw new Error(`--drill needs full, quick, or off, got ${JSON.stringify(v)}\n${SHIFT_USAGE}`);
      }
      options.drill = v;
    }
    else throw new Error(`Unknown argument: ${raw}\n${SHIFT_USAGE}`);
  }
  return { shiftId: assertRunId(shiftId ?? makeRunId(now(), 'shift')), options };
}

/** Turns parsed shift arguments back into argv, always with an explicit --shift-id. */
export function shiftArgv({ shiftId, options = {} }) {
  const argv = ['--shift-id', shiftId];
  if (options.hours !== undefined) argv.push('--hours', String(options.hours));
  if (options.maxFixes !== undefined) argv.push('--max-fixes', String(options.maxFixes));
  if (options.retryRefused) argv.push('--retry-refused');
  if (options.adaptiveScout) argv.push('--adaptive-scout');
  if (options.stagingScan === false) argv.push('--no-staging-scan');
  if (options.drill !== undefined && options.drill !== 'full') argv.push('--drill', options.drill);
  return argv;
}
