import { z } from 'zod'
const label = z.string().trim().min(1)
export const researchTask = z.object({
  id:label,title:label,group:label,branch:label,priority:z.enum(['P0','P1','P2']),
  dependsOn:z.array(label),milestones:z.array(label),source:label,acceptance:label,progress:label,
  status:z.enum(['planned','in_progress','implemented','needs_review','rework','blocked','validated']),
  evidence:label.optional()
})
export type ResearchTask = z.infer<typeof researchTask>
export function metrics(tasks:ResearchTask[]) {
  const groups = new Map(tasks.map(t=>[t.id,t.group]))
  const links = tasks.flatMap(t=>t.dependsOn.map(id=>groups.get(id)!==t.group))
  return {branches:new Set(groups.values()).size,tasks:tasks.length,links:links.length,cross:links.filter(Boolean).length}
}
