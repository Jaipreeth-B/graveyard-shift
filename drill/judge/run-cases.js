#!/usr/bin/env node
// Fire-drill judge child: reads { file, exportName, cases } (encoded) on stdin, requires the module from the
// workspace given as argv[2] and prints one JSON line { failures: [...] }.
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { inspect, isDeepStrictEqual } from 'node:util';
import { decode } from './judge.js';

const workspace = process.argv[2];
// `node --test` never loads this file (it is not under test/); without arguments do nothing.
if (!workspace) process.exit(0);

let input = '';
for await (const chunk of process.stdin) input += chunk;
const { file, exportName, cases } = JSON.parse(input);
const show = (v) => inspect(v, { depth: 4, breakLength: Infinity });
const failures = [];

let fn;
try {
  fn = createRequire(join(workspace, 'package.json'))(resolve(workspace, file))[exportName];
} catch (err) {
  failures.push(`could not load ${file}: ${err?.message ?? err}`);
}
if (!failures.length && typeof fn !== 'function') failures.push(`${file} does not export a function ${exportName}`);

for (const c of failures.length ? [] : cases) {
  const args = decode(c.args);
  const call = `${exportName}(${args.map(show).join(', ')})`;
  const before = structuredClone(args);
  try {
    const result = fn(...args);
    if (c.throws) failures.push(`${call} returned ${show(result)}; expected a ${c.throws}`);
    else if (!isDeepStrictEqual(result, decode(c.expect))) {
      failures.push(`${call} returned ${show(result)}; expected ${show(decode(c.expect))}`);
    }
  } catch (err) {
    if (!c.throws || err?.name !== c.throws) {
      failures.push(`${call} threw ${err?.name ?? 'error'}: ${err?.message ?? err}${c.throws ? `; expected a ${c.throws}` : ''}`);
    }
  }
  if (!isDeepStrictEqual(args, before)) failures.push(`${call} changed its input`);
}

process.stdout.write(`${JSON.stringify({ failures })}\n`);
