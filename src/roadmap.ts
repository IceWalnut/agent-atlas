import { parse } from 'yaml'
import { z } from 'zod'

const label = z.string().trim().min(1)
export const decision = z.enum(['approve','rework','comment'])
export const artifact = z.strictObject({
  title: label, type: z.enum(['markdown','image','video','html']), path: label
})
export type Artifact = z.infer<typeof artifact>
const history = z.strictObject({
  at: z.iso.datetime(), decision, comment: z.string(), checked: z.array(label),
  revision: label, author: z.literal('human')
})
const status = z.enum(['rework','planned', 'in_progress', 'implemented', 'validated', 'blocked', 'needs_review'])
const task = z.strictObject({ id: label, title: label, status, dependsOn: z.array(label).optional(), evidence: label.optional() })
const stage = z.strictObject({
  id: label, title: label, dependsOn: z.array(label),
  artifacts: z.array(artifact).optional(),
  checklist: z.array(label).min(1).optional(),
  reviews: z.array(history).optional(),
  assessments: z.array(z.strictObject({ reviewer: label, summary: label, evidence: label })).optional(),
  status, tasks: z.array(task).optional(),
  outcome: label, acceptance: label, evidence: label.optional(), note: label.optional()
})
const streamId = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/)
const stream = z.strictObject({id:streamId, name:label, owner:label.optional()})
export const projectManifest = z.strictObject({project:label, goal:label, streams:z.array(stream).min(1)})
export const handoffs = z.array(z.strictObject({
  from:label, to:label, kind:z.enum(['hard','soft']), title:label,
  fromTask:label.optional(), toTask:label.optional()
}))
export type Handoff = z.infer<typeof handoffs>[number]
const summary = stream.extend({goal:label,next:label})
export type Stream = z.infer<typeof summary>
export const localSchema = z.strictObject({ project: label, goal: label, next: label, stages: z.array(stage).min(1) })
const schema = localSchema.extend({streams:z.array(summary).optional(), links:handoffs.optional()})
export type Task = z.infer<typeof task>
export type Stage = z.infer<typeof stage> & { validationIssue?: string }
export type Roadmap = z.infer<typeof schema> & { layers: Stage[][] }

export function readRoadmap(source: string, mode: 'strict' | 'display' = 'strict'): Roadmap {
  const data: z.infer<typeof schema> = schema.parse(parse(source, { maxAliasCount: 50 }))
  for (const item of data.stages) {
    const ids: Set<string> = new Set()
    for (const task of item.tasks ?? []) {
      if (ids.has(task.id)) throw Error(item.id + ' 重复子任务 ' + task.id)
      if (task.status === 'validated' && !task.evidence) throw Error(task.id + ' 缺少验收证据')
      ids.add(task.id)
    }
    if (['blocked', 'needs_review'].includes(item.status) && !item.note) throw Error(item.id + ' 缺少说明 note')
    if (item.tasks) dependencyLayers(item.tasks)
  }
  const layers: Stage[][] = dependencyLayers(data.stages, mode)
  // Check prerequisites in dependency order, even when YAML entries are out of order.
  const accepted: Set<string> = new Set()
  for (const item of layers.flat()) {
    if (item.status !== 'validated') continue
    const gaps: string[] = []
    if (!item.evidence) gaps.push('缺少验收证据字段 evidence')
    const waiting: string[] = item.dependsOn.filter(id => !accepted.has(id))
    if (waiting.length) gaps.push('前置阶段未验收：' + waiting.join('、'))
    if (!gaps.length) { accepted.add(item.id); continue }
    if (mode === 'strict') throw Error(item.id + ' ' + gaps.join('，'))
    item.validationIssue = '原记录已通过，' + gaps.join('，') + '。暂不解锁后续依赖。'
    item.status = 'needs_review'
  }
  return { ...data, layers }
}

export function dependencyLayers<T extends Task>(items: T[], mode: 'strict' | 'display' = 'strict'): T[][] {
  const index: Map<string, T> = new Map()
  for (const item of items) {
    if (index.has(item.id)) throw Error('重复阶段 ' + item.id)
    index.set(item.id, item)
  }
  const depths: Map<string, number> = new Map()
  const visiting: Set<string> = new Set()
  function depth(item: T): number {
    const known: number | undefined = depths.get(item.id)
    if (known !== undefined) return known
    if (visiting.has(item.id)) throw Error('循环依赖涉及 ' + item.id)
    visiting.add(item.id)
    let level: number = 0
    for (const id of item.dependsOn ?? []) {
      const parent: T | undefined = index.get(id)
      if (!parent) throw Error(item.id + ' 引用了不存在的阶段 ' + id)
      if (mode === 'strict' && item.status === 'validated' && parent.status !== 'validated') throw Error(item.id + ' 的前置阶段尚未验证 ' + id)
      level = Math.max(level, depth(parent) + 1)
    }
    visiting.delete(item.id)
    depths.set(item.id, level)
    return level
  }
  const layers: T[][] = []
  for (const item of items) (layers[depth(item)] ??= []).push(item)
  return layers
}

export type DisplayStatus = Exclude<Task['status'], 'planned'> | 'ready' | 'waiting'
export type Readiness = { status: DisplayStatus, waitingFor: string[] }

export function readiness(items: Task[], inherited: string[] = []): Map<string, Readiness> {
  const validated: Set<string> = new Set(items.filter(item => item.status === 'validated').map(item => item.id))
  const result: Map<string, Readiness> = new Map()
  for (const item of items) {
    const waitingFor: string[] = [...inherited, ...(item.dependsOn ?? []).filter(id => !validated.has(id))]
    const status: DisplayStatus = item.status === 'planned'
      ? (waitingFor.length ? 'waiting' : 'ready')
      : item.status
    result.set(item.id, { status, waitingFor })
  }
  return result
}

export function streamOf(id:string):string {
  return id.split('/')[0]
}
export function shortId(id:string):string {
  return id.slice(id.indexOf('/') + 1)
}

export function isPending(stage: Stage): boolean {
  return stage.status === 'implemented' || stage.status === 'needs_review'
}
export function criteria(stage: Stage): string[] {
  return stage.checklist ?? [stage.acceptance]
}

// A task handoff gates final sign-off but does not block unrelated work in the stage.
export function stageStates(plan:Roadmap):Map<string,Readiness> {
  const gates = plan.links?.filter(link => link.kind === 'hard' && link.toTask) ?? []
  return readiness(plan.stages.map(stage => ({...stage, dependsOn:stage.dependsOn.filter(id =>
    !gates.some(link => link.to === stage.id && link.from === id))})))
}

export function taskStates(plan:Roadmap, stage:Stage, inherited:string[]):Map<string,Readiness> {
  const states = readiness(stage.tasks ?? [],inherited)
  for (const link of plan.links ?? []) {
    if (link.kind !== 'hard' || !link.toTask || link.to !== stage.id) continue
    if (plan.stages.find(s => s.id === link.from)?.status === 'validated') continue
    const item = states.get(link.toTask)
    if (!item) continue
    item.waitingFor.push(link.from)
    if (item.status === 'ready') item.status = 'waiting'
  }
  return states
}
