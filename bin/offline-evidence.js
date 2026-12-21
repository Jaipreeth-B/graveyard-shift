#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { morningReviewWindows, nightlyMetrics, receiptForExperiment, recurringMutationGroups, syntheticReportTamperChecks, validateReceipt, verifyReceiptOnDisk } from '../src/offline/evidence.js';

function main(argv) {
  if (argv[0] === '--verify') {
    const receiptPath = argv[1];
    const roots = argv.slice(2).flatMap((value) => value === '--trusted-root' ? [] : [value]);
    if (!receiptPath || !roots.length) throw new Error('Usage: node bin/offline-evidence.js --verify <receipt.json> <trusted-root>');
    process.stdout.write(`${JSON.stringify(verifyReceiptOnDisk({ receiptPath: resolve(receiptPath), trustedRoots: roots.map((root) => resolve(root)) }), null, 2)}\n`);
    return;
  }
  const factsPath = argv[0];
  if (!factsPath) throw new Error('Usage: node bin/offline-evidence.js <report-facts.json> [out.json]');
  const input = JSON.parse(readFileSync(resolve(factsPath), 'utf8'));
  const facts = input.facts ?? input;
  const receipt = receiptForExperiment({
    command: `node bin/offline-evidence.js ${argv.join(' ')}`,
    evidence: {
      metrics: nightlyMetrics(facts),
      recurringMutationGroups: recurringMutationGroups(facts.fixes ?? []),
      morningReview: morningReviewWindows(facts.fixes ?? []),
      syntheticReportTamperChecks: syntheticReportTamperChecks(facts),
    },
    policy: facts.policy ?? { source: 'saved facts only' },
    provenance: { factsPath: resolve(factsPath), sourceRevision: facts.sourceRevision ?? null },
    rawPointers: (facts.fixes ?? []).map((fix) => fix.runId ? `${fix.runId}/state.json` : null).filter(Boolean),
    historicalLimitations: ['offline analysis does not clear historical holds', 'missing raw mutation reports remain unknown'],
  });
  const checked = { ...receipt, validation: validateReceipt(receipt, { facts }) };
  if (!checked.validation.valid) throw new Error(`receipt validation failed: ${checked.validation.missing.join(', ')}`);
  const output = JSON.stringify(checked, null, 2) + '\n';
  if (argv[1]) writeFileSync(resolve(argv[1]), output); else process.stdout.write(output);
}

try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
