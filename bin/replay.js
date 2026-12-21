#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ensureRepoDeps } from '../src/drill/replay-deps.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

ensureRepoDeps({
  repoRoot: REPO_ROOT,
  exists: existsSync,
  runNpm: (args, cwd) => execFileSync('npm', args, { cwd, stdio: 'inherit' }),
  log: console.log,
});

async function loadModules() {
  const { prove: realProve, spawnExec } = await import('../src/crew/prover.js');
  const { defaultGit } = await import('../src/crew/surgeon.js');
  const { openRunDir } = await import('../src/run/run-dir.js');
  const { runShift } = await import('../src/shift/shift.js');
  const { superviseShift } = await import('../src/shift/supervisor.js');
  const {
    createRecordedSonarClient,
    createRecordedSurgeon,
    createReplayConfig,
    resumeLine,
    summaryText,
  } = await import('../src/drill/replay.js');

  return {
    realProve,
    spawnExec,
    defaultGit,
    openRunDir,
    runShift,
    superviseShift,
    createRecordedSonarClient,
    createRecordedSurgeon,
    createReplayConfig,
    resumeLine,
    summaryText,
  };
}

async function runWorker(optsJson) {
  const {
    realProve,
    spawnExec,
    defaultGit,
    openRunDir,
    runShift,
    createRecordedSonarClient,
    createRecordedSurgeon,
    createReplayConfig,
    resumeLine,
  } = await loadModules();

  const opts = JSON.parse(optsJson);
  const {
    runsDir, workspace, repoRoot, home, shiftId,
    mode = 'none', afterPush = false, afterReceipt = false,
    receiptPath, pushAuditPath, killMarkerPath, receiptKillMarkerPath,
  } = opts;

  const recordedSonar = JSON.parse(readFileSync(join(repoRoot, 'drill', 'replay', 'recorded-sonar.json'), 'utf8'));
  const recordedFix = JSON.parse(readFileSync(join(repoRoot, 'drill', 'replay', 'recorded-fix.json'), 'utf8'));

  const replayConfig = createReplayConfig({
    workspace,
    runsDir,
    repoRoot,
    home,
    pushStaging: afterPush || afterReceipt,
  });
  const killOnce = (marker, message) => {
    if (existsSync(marker)) return;
    writeFileSync(marker, `${JSON.stringify({ event: mode, at: new Date().toISOString() })}\n`);
    console.log(message);
    process.kill(process.pid, 'SIGKILL');
  };
  const realGit = defaultGit(replayConfig);
  const git = (args) => {
    if (args[0] === 'push' && pushAuditPath) appendFileSync(pushAuditPath, `${JSON.stringify({ args, at: new Date().toISOString() })}\n`);
    return realGit(args);
  };
  const receiptWriteHook = afterReceipt ? () => {
    if (existsSync(receiptKillMarkerPath)) return;
    writeFileSync(receiptKillMarkerPath, `${JSON.stringify({ event: 'after-receipt-kill' })}\n`);
    console.log('PLANNED DRILL: SIGKILL immediately after first persistent receipt write, before workflow checkpoint');
    process.kill(process.pid, 'SIGKILL');
  } : undefined;
  const sonarClient = createRecordedSonarClient(recordedSonar, {
    issueKey: recordedFix.issueKey,
    receiptPath,
    onReceiptWrite: receiptWriteHook,
  });
  const baseSurgeon = createRecordedSurgeon(recordedFix, { git });
  const surgeon = async (args) => {
    const result = await baseSurgeon(args);
    return result;
  };

  const targetIssue = recordedSonar.issues.find((i) => i.key === recordedFix.issueKey);
  const scout = async () => {
    if (mode === 'issue-selection') killOnce(killMarkerPath, 'PLANNED DRILL: SIGKILL during issue selection');
    return {
      issue: targetIssue,
      source: 'recorded',
      candidates: 1,
      skippedPaths: 0,
      totalChecked: 10,
    };
  };

  const shiftDir = join(runsDir, shiftId);
  mkdirSync(shiftDir, { recursive: true });
  writeFileSync(join(shiftDir, 'worker.pid'), `${process.pid}\n`);

  const fix01StatePath = join(shiftDir, 'fix-01', 'state.json');
  if (existsSync(fix01StatePath)) {
    try {
      const fix01State = JSON.parse(readFileSync(fix01StatePath, 'utf8'));
      const line = resumeLine(fix01State);
      if (line) {
        console.log(line);
      }
    } catch {
      // Ignore read error
    }
  }

  const realSpawnExec = spawnExec;
  const exec = async (cmd, args, execOpts = {}) => {
    const isMocha = cmd === 'node_modules/.bin/mocha' || (args && args.includes('node_modules/.bin/mocha'));
    if (isMocha) {
      const rd = openRunDir({ runsDir: shiftDir, runId: 'fix-01' });
      rd.log('prover', 'prover.tests_started', 'Prover starting test suite');
    }
    const onStart = (event) => {
      execOpts.onStart?.(event);
      // A spawn callback is positive evidence that the mutation worker exists. Kill its
      // process group first; only then kill this worker, so the drill cannot leave a
      // mutation process running after the planned crash.
      if (mode === 'during-mutation' && cmd === 'node_modules/.bin/stryker') {
        const childPid = event?.child?.pid;
        if (!existsSync(killMarkerPath)) setTimeout(() => {
          if (childPid) {
            try { process.kill(-childPid, 'SIGKILL'); } catch { try { event.child.kill('SIGKILL'); } catch {} }
          }
          killOnce(killMarkerPath, 'PLANNED DRILL: SIGKILL during mutation testing after spawn');
        }, 100);
      }
    };
    const replayArgs = cmd === 'node_modules/.bin/stryker' && !(args ?? []).includes('--tempDirName')
      ? [...args, '--tempDirName', `.stryker-tmp/gs-replay-${process.pid}-${Date.now()}`, '--cleanTempDir', 'always']
      : args;
    let execution = await realSpawnExec(cmd, replayArgs, { ...execOpts, onStart });
    // A SIGKILL can leave the first detached CLI wrapper in its close race. The
    // recovery worker is allowed to retry the real command once when that race
    // produces an empty exit-1 result; no evidence is fabricated.
    if (cmd === 'node_modules/.bin/stryker' && execution.code === 1 && !execution.stdout && !execution.stderr && existsSync(killMarkerPath)) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 750));
      execution = await realSpawnExec(cmd, replayArgs, { ...execOpts, onStart });
    }
    if (cmd === 'node_modules/.bin/stryker' && execution.code !== 0) {
      openRunDir({ runsDir: shiftDir, runId: 'fix-01' }).log('prover', 'replay.mutation_error', 'Replay mutation command failed', { code: execution.code, stderr: execution.stderr, stdout: execution.stdout });
    }
    return execution;
  };

  const scan = async (scanOpts = {}) => ({
    ok: true, ceTaskId: `replay-ce-task-${scanOpts.branch ?? scanOpts.pullRequest?.key ?? 'staging'}`,
    seconds: 0, recorded: true, label: scanOpts.branch === 'staging' ? 'recorded staging scan' : 'recorded SonarQube scan',
  });
  const proveFn = async (pOpts) => {
    const result = await realProve({ scan, exec, ...pOpts });
    // This is deliberately after the complete real proof, not inside scan(): the
    // boundary proves that Sonar returned successfully and that prove() accepted it,
    // while still occurring before the workflow persists prover_prove.
    if (mode === 'after-sonar' && result?.proven === true) {
      killOnce(killMarkerPath, 'PLANNED DRILL: SIGKILL after proven Sonar verification');
    }
    return result;
  };
  const afterPushHook = afterPush ? async ({ commit }) => {
    if (existsSync(killMarkerPath)) return;
    writeFileSync(killMarkerPath, `${JSON.stringify({ commit, event: 'after-push-kill' })}\n`);
    console.log(`PLANNED DRILL: SIGKILL immediately after push of ${commit}, before landing receipt`);
    process.kill(process.pid, 'SIGKILL');
  } : undefined;

  const res = await runShift({
    config: replayConfig,
    deps: {
      scout,
      surgeon,
      sonarClient,
      scan,
      prove: proveFn,
      token: 'replay-recorded-results',
      exec,
      git,
      ...(afterPushHook ? { afterPush: afterPushHook } : {}),
      afterSurgeon: mode === 'after-surgeon' ? async () => killOnce(killMarkerPath, 'PLANNED DRILL: SIGKILL after durable Surgeon step') : undefined,
      report: false,
    },
    shiftId,
    options: { hours: 1, maxFixes: 1, stagingScan: false, drill: 'off' },
  });

  return res;
}

async function runSupervisor(keep, mode = 'none') {
  const afterPush = mode === 'after-push';
  const afterReceipt = mode === 'after-receipt';
  const recoveryModes = new Set(['issue-selection', 'after-surgeon', 'during-mutation', 'after-sonar', 'after-push', 'after-receipt']);
  if (mode !== 'none' && !recoveryModes.has(mode)) throw new Error(`Unknown replay mode: ${mode}`);
  const recoveryDrill = mode !== 'none';
  console.log('=== GRAVEYARD SHIFT — JUDGE REPLAY ===');
  console.log(
    "REPLAY (recorded SonarQube results) — no Tirion calls, no tokens, no SonarQube/GitHub/Gemini network. Only network use: npm install of this repo's dependencies if missing, and of the proving-ground test tools (mocha + Stryker) from the npm registry.",
  );

  const { superviseShift, summaryText } = await loadModules();

  const startTime = Date.now();
  const tempDir = mkdtempSync(join(tmpdir(), 'gs-replay-'));
  const workspace = join(tempDir, 'proving-ground');
  const runsDir = join(tempDir, 'runs');

  try {
    mkdirSync(workspace, { recursive: true });
    mkdirSync(runsDir, { recursive: true });

    cpSync(join(REPO_ROOT, 'drill', 'proving-ground', 'src'), join(workspace, 'src'), { recursive: true });
    cpSync(join(REPO_ROOT, 'drill', 'proving-ground', 'test'), join(workspace, 'test'), { recursive: true });
    cpSync(join(REPO_ROOT, 'drill', 'proving-ground', 'package.json'), join(workspace, 'package.json'));
    writeFileSync(join(workspace, '.gitignore'), 'node_modules\nreports\n.stryker-tmp\n.scannerwork\ncoverage\n');

    execFileSync('git', ['init', '-q'], { cwd: workspace });
    execFileSync('git', ['checkout', '-b', 'staging'], { cwd: workspace });
    execFileSync('git', ['config', 'user.name', 'Graveyard Shift Replay'], { cwd: workspace });
    execFileSync('git', ['config', 'user.email', 'replay@graveyard-shift.invalid'], { cwd: workspace });
    execFileSync('git', ['add', '-A'], { cwd: workspace });
    execFileSync('git', ['commit', '-q', '-m', 'proving ground template'], { cwd: workspace });

    const receiptPath = join(tempDir, 'recorded-sonar-receipt.json');
    const pushAuditPath = join(tempDir, 'push-audit.jsonl');
    const killMarkerPath = join(tempDir, 'after-push-kill.json');
    const receiptKillMarkerPath = join(tempDir, 'after-receipt-kill.json');
    if (recoveryDrill) {
      const bareRemote = join(tempDir, 'remote.git');
      execFileSync('git', ['init', '--bare', '-q', bareRemote], { cwd: tempDir });
      execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: workspace });
      execFileSync('git', ['push', '-q', '-u', 'origin', 'staging'], { cwd: workspace });
      console.log(`${mode.toUpperCase()} DRILL: temporary local bare remote enabled`);
    }

    console.log('Installing proving-ground test tools (mocha, Stryker)...');
    execFileSync('npm', ['install', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: workspace, stdio: 'inherit' });

    const shiftId = 'replay';
    const workerOpts = {
      tempDir, runsDir, workspace, repoRoot: REPO_ROOT, home: tempDir, shiftId,
      mode, afterPush, afterReceipt,
      receiptPath, pushAuditPath, killMarkerPath, receiptKillMarkerPath,
    };
    const binPath = fileURLToPath(import.meta.url);

    const supervisor = superviseShift({
      runsDir,
      shiftId,
      childArgv: [binPath, '--worker', JSON.stringify(workerOpts)],
      delaysMs: [100, 200],
      maxRestarts: 5,
    });

    for (const sig of ['SIGINT', 'SIGTERM']) {
      process.on(sig, () => supervisor.stop(sig));
    }

    let killed = false;
    const fix01LogPath = join(runsDir, shiftId, 'fix-01', 'log.jsonl');
    const workerPidPath = join(runsDir, shiftId, 'worker.pid');

    const pollTimer = setInterval(() => {
      if (killed || !existsSync(fix01LogPath)) return;
      try {
        const lines = readFileSync(fix01LogPath, 'utf8').split('\n');
        let hasSurgeonFixed = false;
        let hasProverStarted = false;
        for (const l of lines) {
          if (!l.trim()) continue;
          try {
            const ev = JSON.parse(l);
            if (ev.event === 'surgeon.fixed') hasSurgeonFixed = true;
            if (ev.event === 'prover.tests_started' || ev.event === 'prover.started' || ev.event === 'prover.tests') {
              hasProverStarted = true;
            }
          } catch {
            // Ignore parse errors on partial lines
          }
        }
        if (mode === 'mid-proof' && hasSurgeonFixed && hasProverStarted) {
          killed = true;
          clearInterval(pollTimer);
          let targetPid = supervisor.child?.pid;
          if (!targetPid && existsSync(workerPidPath)) {
            try {
              targetPid = Number.parseInt(readFileSync(workerPidPath, 'utf8').trim(), 10);
            } catch {
              // Ignore pid read error
            }
          }
          if (targetPid && targetPid > 0) {
            console.log(`PLANNED DRILL: SIGKILL of the crew mid-proof (pid ${targetPid}) — restarting`);
            try {
              process.kill(targetPid, 'SIGKILL');
            } catch {
              // Ignore kill error
            }
          }
        }
      } catch {
        // Ignore file read error
      }
    }, 50);

    const code = await supervisor.done;
    clearInterval(pollTimer);

    const fix01StatePath = join(runsDir, shiftId, 'fix-01', 'state.json');
    const donePath = join(runsDir, shiftId, 'done.json');
    let state = {};
    if (existsSync(fix01StatePath)) {
      try {
        state = JSON.parse(readFileSync(fix01StatePath, 'utf8'));
      } catch {
        // Ignore read error
      }
    }

    const elapsedSeconds = (Date.now() - startTime) / 1000;
    const hasDone = existsSync(donePath);
    const isProven = state?.steps?.prover_prove?.proven === true && state?.steps?.prover_land?.outcome === 'proven';
    const successfulLanding = isProven && hasDone;
    const pushBoundary = afterPush || afterReceipt;
    const audit = existsSync(pushAuditPath)
      ? readFileSync(pushAuditPath, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
      : [];
    const receipt = existsSync(receiptPath) ? JSON.parse(readFileSync(receiptPath, 'utf8')) : { receipts: [] };
    const remoteSha = pushBoundary ? execFileSync('git', ['rev-parse', 'origin/staging'], { cwd: workspace, encoding: 'utf8' }).trim() : null;
    const stagingCommit = state?.steps?.prover_land?.stagingCommit ?? null;
    const landedShas = pushBoundary ? [...new Set([stagingCommit, remoteSha].filter(Boolean))] : [];
    const receiptTexts = receipt.receipts?.map((item) => item.text ?? '') ?? [];
    const receiptHasLandedSha = pushBoundary && landedShas.length === 1 &&
      receiptTexts.length === 1 && receiptTexts[0].includes(stagingCommit) && receiptTexts[0].includes(remoteSha);
    const surgeonExecutions = recoveryDrill
      ? Math.max(readFileSync(fix01LogPath, 'utf8').split('\n').filter((line) => line.includes('"event":"surgeon.fixed"')).length, state?.steps?.surgeon_fix?.commit ? 1 : 0)
      : 0;
    if (recoveryDrill) {
      console.log(`${mode.toUpperCase()} AUDIT: landed SHAs=${landedShas.length}, receipts=${receipt.receipts?.length ?? 0}, Surgeon executions=${surgeonExecutions}, pushes=${audit.length}`);
    }
    const killObserved = existsSync(killMarkerPath) || existsSync(receiptKillMarkerPath);
    const recoveryDrillOk = !recoveryDrill || (killObserved && (!pushBoundary || (stagingCommit && remoteSha === stagingCommit && receiptHasLandedSha && audit.length === 1)) && surgeonExecutions === 1);
    const summary = summaryText(state, {
      tirionCalls: 0,
      spendUsd: 0,
      elapsedSeconds,
      successfulLanding,
    });
    console.log('\n' + summary);
    const evidenceDir = join(REPO_ROOT, 'runs', 'replay-evidence', mode);
    mkdirSync(evidenceDir, { recursive: true });
    writeFileSync(join(evidenceDir, 'receipt.json'), `${JSON.stringify({ mode, interrupted: recoveryDrill, killObserved, code, successfulLanding, recoveryDrillOk, pushes: audit.length, receipts: receipt.receipts?.length ?? 0, surgeonExecutions, stagingCommit, remoteSha, summary }, null, 2)}\n`);
    for (const name of ['log.jsonl', 'state.json', 'done.json', 'checkpoint.json']) {
      const source = name === 'log.jsonl' ? join(runsDir, shiftId, 'fix-01', name) : join(runsDir, shiftId, name);
      if (existsSync(source)) cpSync(source, join(evidenceDir, name));
    }
    if (existsSync(pushAuditPath)) cpSync(pushAuditPath, join(evidenceDir, 'push-audit.jsonl'));
    if (existsSync(receiptPath)) cpSync(receiptPath, join(evidenceDir, 'sonar-receipt.json'));

    const ok = successfulLanding && (recoveryDrill ? (killObserved && recoveryDrillOk) : true) && code === 0;

    return ok ? 0 : 1;
  } finally {
    if (!keep) {
      rmSync(tempDir, { recursive: true, force: true });
    } else {
      console.log(`Kept temp dir: ${tempDir}`);
    }
  }
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === '--worker') {
    await runWorker(argv[1]);
    return 0;
  }
  const keep = argv.includes('--keep');
  const modeArg = argv.find((arg) => arg.startsWith('--mode='));
  const mode = modeArg ? modeArg.slice('--mode='.length) : argv.includes('--after-receipt') ? 'after-receipt' : argv.includes('--after-push') ? 'after-push' : 'none';
  return runSupervisor(keep, mode);
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(`replay failed: ${err?.message ?? err}`);
    process.exitCode = 1;
  },
);
