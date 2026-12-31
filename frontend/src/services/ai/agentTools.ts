// services/ai/agentTools.ts — every tool the agent has, and the one door they run through.
//
// The Workspace tools (tools.ts) and the Files/settings tools (appTools.ts) are
// declared separately; this module joins them into the list sent with every
// agent request, and validates each call against its schema before running it.

import { APP_DEFS, APP_READ_ONLY, APP_RUNNERS } from './appTools'
import { validate } from './schema'
import {
  WORKSPACE_DEFS, WORKSPACE_READ_ONLY, WORKSPACE_RUNNERS, fail, stopped, workspaceFailure,
  type Input, type ToolContext, type ToolOutcome,
} from './tools'
import type { WireTool } from './types'

const DEFS = [...WORKSPACE_DEFS, ...APP_DEFS]
const RUNNERS = { ...WORKSPACE_RUNNERS, ...APP_RUNNERS }

/** The tool list sent with every agent request. Fixed for the whole conversation. */
export const AGENT_TOOLS: WireTool[] = DEFS.map((d) => ({
  name: d.name,
  description: d.description,
  input_schema: d.schema as unknown as Record<string, unknown>,
}))

/** Tools that only read: several of these may run at the same time. */
export const READ_ONLY_TOOLS = new Set([...WORKSPACE_READ_ONLY, ...APP_READ_ONLY])

export function isAgentTool(name: string): boolean {
  return DEFS.some((d) => d.name === name)
}

/**
 * Runs one tool call. `invalidJson` is the raw input when it did not parse
 * (usually a call cut off by the output limit): the model is told so and asked
 * to try again, and nothing runs.
 */
export async function runTool(name: string, input: unknown, invalidJson: string | undefined, ctx: ToolContext): Promise<ToolOutcome> {
  if (ctx.signal.aborted) return stopped(ctx)
  const def = DEFS.find((d) => d.name === name)
  const runner = RUNNERS[name]
  if (!def || !runner) return fail(`There is no tool named "${name}".`, ctx.t('ai.tool.unknown', { name }))
  if (invalidJson !== undefined) {
    return fail('The input for this call was not complete JSON (it may have been cut off because it was too long). Nothing was done. Make the call again with complete input; for long content, split it into smaller edits.', ctx.t('ai.tool.badInput'))
  }
  const errors = validate(input, def.schema)
  if (errors.length) {
    return fail(`The input does not match the tool's schema, so nothing was done:\n- ${errors.slice(0, 8).join('\n- ')}`, ctx.t('ai.tool.badInput'))
  }
  try {
    return await runner(input as Input, ctx)
  } catch (err) {
    if (ctx.signal.aborted) return stopped(ctx)
    return workspaceFailure(ctx, err, 'ai.tool.failed')
  }
}
