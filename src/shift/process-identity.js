import { readFileSync } from 'node:fs';

function hasScript(args, script) {
  return args.some((arg) => arg === script || arg.endsWith(`/${script}`));
}

function shiftIdFromArgs(args) {
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--shift-id') return args[i + 1] ?? null;
    if (args[i]?.startsWith('--shift-id=')) return args[i].slice('--shift-id='.length);
  }
  return null;
}

/**
 * Returns whether a live pid belongs to the expected crew command. An unreadable /proc entry is
 * deliberately treated as alive so environments without process inspection remain conservative.
 */
export function isCrewPidAlive(pid, script, shiftId) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (err) {
    return err?.code === 'EPERM';
  }
  try {
    const args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean);
    return hasScript(args, script) && shiftIdFromArgs(args) === shiftId;
  } catch {
    return true;
  }
}

export const isPidAlive = (pid, script = null, shiftId = null) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (!script) {
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      return err?.code === 'EPERM';
    }
  }
  return isCrewPidAlive(pid, script, shiftId);
};
