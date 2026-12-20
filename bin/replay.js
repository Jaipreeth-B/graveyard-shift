#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  const { runsDir, workspace, repoRoot, home, shiftId } = opts;

  const recordedSonar = JSON.parse(readFileSync(join(repoRoot, 'drill', 'replay', 'recorded-sonar.json'), 'utf8'));
  const recordedFix = JSON.parse(readFileSync(join(repoRoot, 'drill', 'replay', 'recorded-fix.json'), 'utf8'));

  const replayConfig = createReplayConfig({ workspace, runsDir, repoRoot, home });
  const git = defaultGit(replayConfig);
  const sonarClient = createRecordedSonarClient(recordedSonar, { issueKey: recordedFix.issueKey });
  const surgeon = createRecordedSurgeon(recordedFix, { git });

  const targetIssue = recordedSonar.issues.find((i) => i.key === recordedFix.issueKey);
  const scout = async () => ({
    issue: targetIssue,
    source: 'recorded',
    candidates: 1,
    skippedPaths: 0,
    totalChecked: 10,
  });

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
  const exec = async (cmd, args, execOpts) => {
    const isMocha = cmd === 'node_modules/.bin/mocha' || (args && args.includes('node_modules/.bin/mocha'));
    if (isMocha) {
      const rd = openRunDir({ runsDir: shiftDir, runId: 'fix-01' });
      rd.log('prover', 'prover.tests_started', 'Prover starting test suite');
    }
    return realSpawnExec(cmd, args, execOpts);
  };

  const scan = async () => ({ ok: true, ceTaskId: 'replay-ce-task', seconds: 0 });
  const proveFn = (pOpts) => realProve({ scan, exec, ...pOpts });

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
      report: false,
    },
    shiftId,
    options: { hours: 1, maxFixes: 1, stagingScan: false, drill: 'off' },
  });

  return res;
}

async function runSupervisor(keep) {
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

    console.log('Installing proving-ground test tools (mocha, Stryker)...');
    execFileSync('npm', ['install', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: workspace, stdio: 'inherit' });

    const shiftId = 'replay';
    const workerOpts = { tempDir, runsDir, workspace, repoRoot: REPO_ROOT, home: tempDir, shiftId };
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
        if (hasSurgeonFixed && hasProverStarted) {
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
    const summary = summaryText(state, {
      tirionCalls: 0,
      spendUsd: 0,
      elapsedSeconds,
      successfulLanding,
    });
    console.log('\n' + summary);

    const ok = successfulLanding && killed && code === 0;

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
  return runSupervisor(keep);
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
