import { z } from 'zod'
import type { Binding } from '../../../src/thread-types.ts'

export const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/)
export const message = z.strictObject({
  id:key, to:key, kind:z.enum(['request','question','review_request','notice','reply','blocked']),
  summary:z.string().trim().min(1).max(1600), replyTo:key.optional(),
  priority:z.enum(['normal','urgent']).default('normal')
})
export type Message = z.infer<typeof message>
export const decision = z.enum(['CONTINUE','DEFER','MERGE','REPLAN','PREEMPT','ESCALATE'])
export const delivery = z.object({
  delivery:z.enum(['steered','queued','started']), messageId:z.string().min(1),
  runId:z.string().min(1), read:z.boolean().nullish(), threadId:z.string()
})
const state = z.object({
  status:z.string(), pendingRequestCount:z.number(), activeRunId:z.string().nullable(),
  archived:z.boolean(), snoozed:z.boolean(), settled:z.boolean(), blockedOnThreadWait:z.boolean().optional()
})
export function routeMode(raw:unknown,priority:Message['priority']):'auto'|'queue'|'steer'|'hold' {
  const parsed = state.safeParse(raw)
  if (!parsed.success) return 'hold'
  const t = parsed.data
  if (t.pendingRequestCount !== 0 || t.archived || t.snoozed || t.settled || t.blockedOnThreadWait) return 'hold'
  if (t.status === 'running' && t.activeRunId) return priority === 'urgent' ? 'steer' : 'queue'
  if (['idle','completed'].includes(t.status) && !t.activeRunId) return 'auto'
  return 'hold'
}

export function endpoints(bindings:Binding[], self:string, to:string) {
  const active:Binding[] = bindings.filter(b => b.stage === null && !b.past)
  const source:Binding[] = active.filter(b => b.threadId === self)
  const dest:Binding[] = active.filter(b => (b.stream ?? 'main') === to)
  if (source.length !== 1 || dest.length !== 1) throw Error('当前或目标工作线主对话不唯一，请核对 Atlas 绑定')
  const from:string = source[0].stream ?? 'main'
  const target:string = dest[0].threadId
  if (from === to || self === target || active.filter(b => (b.stream ?? 'main') === from).length !== 1 ||
      active.filter(b => b.threadId === target).length !== 1) throw Error('不能向自己或身份不明的对话投递')
  return {from,target}
}

export function needsReply(kind:Message['kind']):boolean {
  return ['request','question','review_request'].includes(kind)
}
