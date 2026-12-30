import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table'
import { gfmTable } from 'micromark-extension-gfm-table'
import { toString } from 'mdast-util-to-string'
import { parse } from 'yaml'
import { z } from 'zod'
import { dependencyLayers, localSchema } from '../src/roadmap.ts'
import { researchTask, type ResearchTask } from '../src/research.ts'
import { resolveReference } from '../src/reference.ts'
import { atlasFile, type Line } from './workstreams.ts'

const label = z.string().trim().min(1)
const config = z.strictObject({
  groups:z.array(z.strictObject({id:label,name:label,file:label,milestones:z.array(label)})).min(1),
  overrides:z.record(label,z.array(label)).optional()
})
const statuses = new Map<string,ResearchTask['status']>([
  ['待办','planned'],['进行中','in_progress'],['原型已测','implemented'],['已实现','implemented'],
  ['待验','needs_review'],['待评审','needs_review'],['通过','validated'],['已通过','validated'],
  ['受阻','blocked'],['需返工','rework'],['返工','rework']
])

function checkPath(path:string):string {
  if (!/\.md$/i.test(path) || path.includes('\\') ||
      path.split('/').some(p=>!p || p.startsWith('.') || p==='node_modules')) throw Error('非法任务文档路径 '+path)
  return path
}

export async function research(root:string,line:Line):Promise<ResearchTask[] | null> {
  const filename:string = line.filename.replace(/roadmap\.yaml$/,'tasks.yaml')
  let source:string
  try { source = await atlasFile(root,filename) }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code==='ENOENT') return null
    throw error
  }
  const {groups,overrides} = config.parse(parse(source))
  const stages = new Set(localSchema.parse(parse(line.source)).stages.map(s=>s.id))
  const tasks:ResearchTask[] = []
  const ids:Set<string> = new Set()
  if (new Set(groups.map(g=>g.id)).size!==groups.length) throw Error('重复的研发分支')
  for (const group of groups) {
    const text:string = await atlasFile(root,checkPath(group.file))
    const tree = fromMarkdown(text,{extensions:[gfmTable()],mdastExtensions:[gfmTableFromMarkdown()]})
    const start:number = tasks.length
    for (const table of tree.children) {
      if (table.type!=='table') continue
      const columns:string[] = table.children[0].children.map(cell=>toString(cell).trim())
      if (columns[0]!=='编号' || !columns.includes('直接前置')) continue
      if (columns.join('|')!=='编号|子树 / 交付项|优先级|直接前置|进度|验收标准') throw Error(group.file+' 任务表列不匹配')
      for (const row of table.children.slice(1)) {
        const [id,title,priority,deps,progress,acceptance] = row.children.map(cell=>toString(cell).trim())
        const where:string = group.file+':'+row.position?.start.line+' '+id
        if (ids.has(id)) throw Error(where+' 重复编号')
        ids.add(id)
        if (row.children.length!==6 || !deps) throw Error(where+' 缺少列或直接前置（无依赖请写 —）')
        const dependsOn:string[] = /^[-—]$/.test(deps) ? [] : deps.split(/[\s,，、]+/)
        const status = statuses.get(progress.split(/[，,（(]/)[0].trim())
        if (!status) throw Error(where+' 未识别进度 '+progress)
        const link = row.children[4].children.find(node=>node.type==='link')
        const evidence:string | undefined = link ? checkPath(resolveReference(group.file,link.url).path) : undefined
        if (status==='validated' && !evidence) throw Error(where+' 通过需附证据')
        const milestones:string[] = overrides?.[id] ?? group.milestones
        if (milestones.some(m=>!stages.has(m))) throw Error(where+' 未知验收阶段')
        const result = researchTask.safeParse({id,title,priority,progress,acceptance,dependsOn,status,evidence,
          group:group.id,branch:group.name,source:group.file,milestones})
        if (!result.success) throw Error(where+' '+result.error.message)
        if (new Set(dependsOn).size!==dependsOn.length) throw Error(where+' 重复依赖')
        tasks.push(result.data)
      }
    }
    if (tasks.length===start) throw Error(group.file+' 未找到研发任务表')
  }
  for (const key of Object.keys(overrides ?? {})) if (!ids.has(key)) throw Error('任务映射不存在 '+key)
  dependencyLayers(tasks,'display')
  return tasks
}
