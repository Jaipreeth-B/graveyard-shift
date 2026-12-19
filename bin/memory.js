#!/usr/bin/env node
import { join } from 'node:path';
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { loadConfig } from '../src/config.js';
import { openCrewMemory } from '../src/crew/memory.js';

async function findStateFiles(dir) {
  const results = [];
  if (!existsSync(dir)) return results;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await findStateFiles(fullPath)));
    } else if (entry.isFile() && entry.name === 'state.json') {
      results.push(fullPath);
    }
  }
  return results;
}

export async function seedFromRuns(config) {
  const crewMemory = await openCrewMemory({ config });
  const stateFiles = await findStateFiles(config.runsDir);
  let totalNew = 0;

  // Sort stateFiles for deterministic processing order
  stateFiles.sort();

  for (const stateFile of stateFiles) {
    try {
      const content = await readFile(stateFile, 'utf8');
      const state = JSON.parse(content);

      // Path format: runs/<shiftId>/<fixId>/state.json
      const parts = stateFile.split('/');
      const fixId = state.runId ?? parts.at(-2);
      const shiftId = parts.length >= 3 ? parts.at(-3) : 'unknown-shift';

      const written = await crewMemory.writeMemoriesFromFixState(state, { shiftId, fixId });
      totalNew += written.length;
    } catch {
      // ignore invalid state files
    }
  }

  const all = crewMemory.getAllRecords();
  console.log(`Seeded ${totalNew} new memories from runs (total records in store: ${all.length}).`);
  return { totalNew, totalRecords: all.length };
}

export async function listMemories(config) {
  const crewMemory = await openCrewMemory({ config });
  const all = crewMemory.getAllRecords();

  const counts = {
    'weak-tests': 0,
    'untested-line': 0,
    'tirion-struggled': 0,
    'proven': 0,
  };

  for (const r of all) {
    const kind = r.metadata?.kind || (Array.isArray(r.tags) ? r.tags[2] : null);
    if (kind && counts[kind] !== undefined) {
      counts[kind]++;
    }
  }

  console.log('Crew memory counts by kind:');
  for (const [k, v] of Object.entries(counts)) {
    console.log(`  ${k.padEnd(16)}: ${v}`);
  }
  console.log(`Total memories: ${all.length}`);
  console.log('');

  const sorted = [...all].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const recent = sorted.slice(0, 10);

  console.log('10 most recent memories:');
  for (const r of recent) {
    const kind = r.metadata?.kind ?? r.tags?.[2] ?? 'unknown';
    const target = r.metadata?.target ?? r.tags?.[0] ?? '-';
    const file = r.metadata?.file ?? r.tags?.[1] ?? '-';
    const sId = r.metadata?.shiftId ?? '-';
    const fId = r.metadata?.fix ?? '-';
    console.log(`- [${kind}] ${target} ${file} (${sId}/${fId}): ${r.content}`);
  }
  return { counts, total: all.length, recent };
}

async function main() {
  const args = process.argv.slice(2);
  const config = loadConfig();

  if (args.includes('--seed-from-runs')) {
    await seedFromRuns(config);
  } else if (args.includes('--list')) {
    await listMemories(config);
  } else {
    console.log('Usage: node bin/memory.js [--seed-from-runs] [--list]');
  }
}

if (process.argv[1]?.endsWith('bin/memory.js')) {
  main().catch((err) => {
    console.error('Error:', err);
    process.exitCode = 1;
  });
}
