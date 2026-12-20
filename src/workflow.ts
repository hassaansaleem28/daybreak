import { AgentWorkflowRunner, defineWorkflow, toolStep, type AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { createOmega, tool } from '@future-agi/omega-sdk';

type Stage = () => Promise<unknown>;
type Stages = Record<'discovery'|'investigate'|'handoff', Stage> | Record<'authenticate'|'contracts'|'observe'|'reconcile',Stage> | Record<'impact'|'verification'|'review', Stage> |
  Record<'eligibility'|'proposal'|'validation'|'retest'|'handoff', Stage>;
export async function runStages(key: string, stages: Stages, checkpoint: AgentWorkflowCheckpoint | undefined,
  save: (checkpoint: AgentWorkflowCheckpoint, omegaRunId: string) => void) {
  const steps = Object.entries(stages).map(([name, work]) => toolStep(name, tool({
    name, description: `Run ${name} for this review`, execute: async () => {
      await work();
      return { content: `${key}:${name}` };
    },
  }), { arguments: {} }));
  const workflow = defineWorkflow({ name: 'discovery' in stages ? 'DaybreakShiftV1' : 'authenticate' in stages ? 'DaybreakVerifyV1' : 'proposal' in stages ? 'DaybreakRepairV1' : 'Daybreak', steps });
  const runner = new AgentWorkflowRunner({
    runtime: createOmega({ tools: workflow.tools }).runtime, journal: false, durability: 'sync',
    onCheckpoint: (point, ctx) => save(point,ctx.workflowRunId),
  });
  const input = { input: key };
  return checkpoint ? runner.resume(workflow.workflow, input, { checkpoint }) : runner.run(workflow.workflow, input);
}
