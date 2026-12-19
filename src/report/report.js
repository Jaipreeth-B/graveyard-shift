import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultGit } from '../crew/surgeon.js';
import { chronicle, createChroniclerTraceEvents } from '../crew/chronicler.js';
import { collectFacts } from './facts.js';
import { factCheck } from './fact-check.js';
import { FACTS_BLOCK_START, renderReport } from './render.js';
import { mergeTraces, runTeamworkCheck, runTeamworkPerFix } from './teamwork.js';
import { openHandoverPr } from './handover.js';

const message = (err) => err?.message ?? String(err);

/**
 * Builds the morning report for a finished shift: collectFacts → teamwork check → render → fact-check →
 * <shift>/report.md + <shift>/report-facts.json → handover PR (unless off) → report.* log lines.
 * Each step's failure is logged and never throws, so a report problem never undoes the shift.
 * @param {{config: object, shiftDir: string, shiftId: string, log: (event: string, message: string, details?: object) => void,
 *   deps?: {git?: Function, gh?: Function, runOmega?: Function}, openPr?: boolean}} args
 * @returns {Promise<{reportPath: string|null, facts?: object, teamwork?: object, factCheck?: object, pr?: object}>}
 */
export async function writeShiftReport({ config, shiftDir, shiftId, log, deps = {}, openPr = config.openPr !== false, chronicler }) {
  const git = deps.git ?? defaultGit(config);
  const { gh, runner, runOmega } = deps;
  let facts;
  try {
    facts = await collectFacts(shiftDir, { git, maxChangedLines: config.maxChangedLines, config });
  } catch (err) {
    log('report.failed', `Morning report not written: could not collect facts (${message(err)})`, { step: 'facts' });
    return { reportPath: null };
  }

  const useChronicler = chronicler ?? (config.tirionProviderProfile ? true : false);
  let chroniclerResult = null;
  const mergedTraceRes = mergeTraces(shiftDir);
  const tracePath = mergedTraceRes.path;

  if (useChronicler) {
    try {
      chroniclerResult = await chronicle({ facts, config, runner });
      if (chroniclerResult.rejected) {
        log('chronicler.rejected', `Chronicler story rejected (${chroniclerResult.reason ?? 'validation failed'}), used template`, {
          offending: chroniclerResult.offending,
          reason: chroniclerResult.reason,
        });
      } else {
        log('chronicler.written', 'Chronicler morning story written', { length: chroniclerResult.story.length });
      }

      // Add chronicler trace events to the shift's merged trace before teamwork check runs
      const chroniclerEvents = createChroniclerTraceEvents({ story: chroniclerResult.story, facts });
      let traceList = [];
      if (existsSync(tracePath)) {
        try {
          traceList = JSON.parse(readFileSync(tracePath, 'utf8'));
        } catch {
          traceList = [];
        }
      }
      const seenIds = new Set(traceList.map((e) => e.id).filter(Boolean));
      for (const event of chroniclerEvents) {
        if (!event.id || !seenIds.has(event.id)) {
          traceList.push(event);
          if (event.id) seenIds.add(event.id);
        }
      }
      writeFileSync(tracePath, `${JSON.stringify(traceList, null, 2)}\n`);
    } catch (err) {
      log('chronicler.failed', `Chronicler execution failed (${message(err)}), used template`);
    }
  }

  if (chroniclerResult) {
    facts.chronicler = chroniclerResult;
  }

  const teamwork = await runTeamworkCheck({ shiftDir, omegaBin: config.omegaBin, tracePath, ...(runOmega ? { run: runOmega } : {}) });
  const teamworkPerFix = await runTeamworkPerFix({ shiftDir, omegaBin: config.omegaBin, ...(runOmega ? { run: runOmega } : {}) });
  facts.teamworkPerFix = teamworkPerFix;

  const renderOpts = {
    stagingBranch: config.stagingBranch,
    mainBranch: config.targetMainBranch,
    targetRepo: config.targetRepo,
    teamwork,
    teamworkPerFix,
    chronicler: chroniclerResult,
  };

  const reportPath = join(shiftDir, 'report.md');
  let fc;
  let markdown;
  try {
    const draft = renderReport(facts, renderOpts);
    try {
      fc = await factCheck(draft, shiftDir, { git, stagingBranch: config.stagingBranch, config });
    } catch (err) {
      fc = { passed: false, checked: 0, mismatches: [{ fact: 'fact-check crashed', report: null, saved: message(err) }] };
    }
    markdown = renderReport(facts, { ...renderOpts, factCheck: fc });
    writeFileSync(reportPath, markdown);
    const { raw, ...teamworkSummary } = teamwork;
    writeFileSync(join(shiftDir, 'report-facts.json'), `${JSON.stringify({ facts, teamwork: teamworkSummary, factCheck: fc }, null, 2)}\n`);
  } catch (err) {
    log('report.failed', `Morning report not written: ${message(err)}`, { step: 'render' });
    return { reportPath: null, facts, teamwork };
  }

  const pr = openPr
    ? await openHandoverPr({ config, reportPath, shiftId, ...(gh ? { gh } : {}) })
    : { url: null, action: 'skipped', reason: 'turned off (OPEN_PR=0 or --no-pr)' };
  if (pr.url) {
    const at = markdown.lastIndexOf(FACTS_BLOCK_START);
    const line = `Handover pull request (${pr.action}): ${pr.url}\n\n`;
    try {
      writeFileSync(reportPath, `${markdown.slice(0, at)}${line}${markdown.slice(at)}`);
    } catch {
      // the PR link is a convenience; the report itself is already saved
    }
  }

  log('report.written', `Morning report written: ${reportPath}`, { path: reportPath });
  let teamworkMsg;
  if (teamwork.notApplicable || teamwork.status === 'n/a') {
    teamworkMsg = 'Teamwork check: not applicable (no crew handoffs tonight)';
  } else if (teamwork.error) {
    teamworkMsg = `Teamwork check not available: ${teamwork.error}`;
  } else {
    teamworkMsg = `Teamwork check ${teamwork.passed ? 'PASS' : 'FAIL'}: ${teamwork.status ?? '?'}, score ${teamwork.score ?? '?'}`;
  }
  log('report.teamwork', teamworkMsg, {
    status: teamwork.status ?? null,
    score: teamwork.score ?? null,
    passed: teamwork.passed,
    error: teamwork.error ?? null,
  });
  log('report.fact_check', `Fact-check ${fc.passed ? 'PASS' : 'FAIL'} (${fc.checked} numbers checked against saved state)`, {
    passed: fc.passed, checked: fc.checked, mismatches: fc.mismatches,
  });
  log('report.pr', pr.url ? `Handover pull request ${pr.action}: ${pr.url}` : `No handover pull request: ${pr.reason}`, pr);
  return { reportPath, facts, teamwork, factCheck: fc, pr };
}
