import { parse } from 'yaml'
import { z } from 'zod'

const label = z.string().trim().min(1)
const stage = z.strictObject({
  id: label, title: label, dependsOn: z.array(label),
  status: z.enum(['planned', 'in_progress', 'implemented', 'validated', 'blocked', 'needs_review']),
  outcome: label, acceptance: label, evidence: label.optional(), note: label.optional()
})
const schema = z.strictObject({ project: label, goal: label, next: label, stages: z.array(stage).min(1) })
export type Stage = z.infer<typeof stage>
export type Roadmap = z.infer<typeof schema> & { layers: Stage[][] }

export function readRoadmap(source: string): Roadmap {
  const data: z.infer<typeof schema> = schema.parse(parse(source, { maxAliasCount: 50 }))
  const index: Map<string, Stage> = new Map()
  for (const item of data.stages) {
    if (index.has(item.id)) throw Error('重复阶段 ' + item.id)
    if (item.status === 'validated' && !item.evidence) throw Error(item.id + ' 缺少验收证据')
    if (['blocked', 'needs_review'].includes(item.status) && !item.note) throw Error(item.id + ' 缺少说明 note')
    index.set(item.id, item)
  }
  const depths: Map<string, number> = new Map()
  const visiting: Set<string> = new Set()
  function depth(item: Stage): number {
    const known: number | undefined = depths.get(item.id)
    if (known !== undefined) return known
    if (visiting.has(item.id)) throw Error('循环依赖涉及 ' + item.id)
    visiting.add(item.id)
    let level: number = 0
    for (const id of item.dependsOn) {
      const parent: Stage | undefined = index.get(id)
      if (!parent) throw Error(item.id + ' 引用了不存在的阶段 ' + id)
      if (item.status === 'validated' && parent.status !== 'validated') throw Error(item.id + ' 的前置阶段尚未验证 ' + id)
      level = Math.max(level, depth(parent) + 1)
    }
    visiting.delete(item.id)
    depths.set(item.id, level)
    return level
  }
  const layers: Stage[][] = []
  for (const item of data.stages) (layers[depth(item)] ??= []).push(item)
  return { ...data, layers }
}
