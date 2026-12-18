#!/usr/bin/env node
// Kill-test helper: a 2-step Omega workflow built like the one-fix workflow (defineWorkflow + AgentWorkflowRunner +
// checkpoint saver + OMEGA_TOOL_JOURNAL_DIR). Step 2 appends a line to a file and then SIGKILLs this process on its
// first run, leaving a "started" record in Omega's tool journal.
// Usage: node kill-workflow.js <workDir> <step2: once|idempotent> <run|resume>
// Prints one JSON line on completion: { status, statusReason, indeterminateRefusal, error }.
import { existsSync, appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [workDir, step2Kind, phase] = process.argv.slice(2);
// `node --test` also loads every .js file under test/; without arguments this is that load, not a kill run.
if (!workDir) process.exit(0);
mkdirSync(workDir, { recursive: true });
process.env.OMEGA_TOOL_JOURNAL_DIR = join(workDir, 'journal');
mkdirSync(process.env.OMEGA_TOOL_JOURNAL_DIR, { recursive: true });

const {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, defineWorkflow, inputStep, outputStep, tool, toolStep,
} = await import('@future-agi/omega-core');
const { describeWorkflowFailure, isIndeterminateRefusal } = await import('../../src/workflow/one-fix.js');

const log = join(workDir, 'effects.log');
const killedMark = join(workDir, 'killed');
const checkpointFile = join(workDir, 'checkpoint.json');

const tools = new ToolRegistry();
tools.register(tool({
  name: 'step_one',
  description: 'Records that step one ran.',
  inputSchema: { runId: 'string' },
  execute: async () => {
    appendFileSync(log, 'step_one\n');
    return { one: true };
  },
}));
tools.register(tool({
  name: 'step_two',
  description: 'Records that step two ran, and dies on its first run.',
  inputSchema: { runId: 'string' },
  ...(step2Kind === 'idempotent' ? { annotations: { idempotent: true } } : {}),
  execute: async () => {
    appendFileSync(log, 'step_two\n');
    if (!existsSync(killedMark)) {
      writeFileSync(killedMark, 'x');
      process.kill(process.pid, 'SIGKILL');
    }
    return { two: true };
  },
}));

const workflow = defineWorkflow({
  id: 'kill-test',
  name: 'kill test',
  steps: [
    inputStep(),
    toolStep('step_one', 'step_one', { arguments: { runId: '{{input.runId}}' } }),
    toolStep('step_two', 'step_two', { arguments: { runId: '{{input.runId}}' } }),
    outputStep('final', { inputFrom: 'nodes.step_two.content' }),
  ],
}).workflow;

const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry() });
const onEvent = (event) => {
  if (event.kind === 'workflow.checkpointed' && event.checkpoint) {
    writeFileSync(checkpointFile, JSON.stringify({ workflowRunId: event.workflowRunId, checkpoint: event.checkpoint }));
  }
};
const runner = new AgentWorkflowRunner({ runtime, agents: [], onEvent });
const input = { input: { runId: 'kill-run' } };

let out;
if (phase === 'resume') {
  const saved = JSON.parse(readFileSync(checkpointFile, 'utf8'));
  out = await runner.resume(workflow, input, { checkpoint: saved.checkpoint, runId: saved.workflowRunId });
} else {
  out = await runner.run(workflow, input);
}
console.log(JSON.stringify({
  status: out.status,
  statusReason: out.statusReason ?? null,
  error: describeWorkflowFailure(out),
  indeterminateRefusal: isIndeterminateRefusal(out, 'step_two'),
}));
