import { createHash, randomUUID } from 'node:crypto'
import { lstat, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import { artifact, readRoadmap, readiness, type Stage, type Roadmap } from '../../../src/roadmap.ts'
import { confined, localPath, readText, registry } from '../../../server/projects.ts'
import { inspectArtifact } from '../../../server/reviews.ts'

const filename = '.atlas/roadmap.yaml'
const text = z.string().trim().min(1)
const progress = z.enum(['planned','in_progress','implemented','blocked','needs_review'])
const patch = z.strictObject({
  project:text, stage:text, revision:text,
  next:text.optional(), note:text.optional(), evidence:text.optional(), status:progress.optional(),
  tasks:z.array(z.strictObject({id:text,status:progress,evidence:text.optional()})).optional(),
  addArtifacts:z.array(artifact).optional()
})

function digest(input:string):string {
  return createHash('sha256').update(input).digest('hex')
}

async function sourceAt(root:string):Promise<string> {
  if (await confined(root,filename) !== join(root,filename)) throw Error('路线图不能通过符号链接写入')
  return readText(root,filename)
}

async function problems(root:string, stage:Stage):Promise<string[]> {
  const errors:string[] = []
  if (stage.validationIssue) errors.push(stage.validationIssue)
  for (const entry of stage.artifacts ?? []) {
    try { await inspectArtifact(root,entry) }
    catch (error) { errors.push(entry.path + ' · ' + String(error)) }
  }
  return errors
}

async function check(root:string, plan:Roadmap, revision:string):Promise<void> {
  const states = readiness(plan.stages)
  const stages: {id:string,title:string,status:string,waitingFor:string[],issues:string[]}[] = []
  for (const stage of plan.stages) {
    const issues:string[] = await problems(root,stage)
    if (issues.length) process.exitCode = 1
    stages.push({id:stage.id,title:stage.title,...states.get(stage.id)!,issues})
  }
  console.log(JSON.stringify({root,project:plan.project,revision,next:plan.next,stages},null,2))
}

async function sync(root:string,source:string,plan:Roadmap,json:string,apply:boolean):Promise<void> {
  const change = patch.parse(JSON.parse(json))
  if (change.project !== plan.project || change.revision !== digest(source)) throw Error('项目或版本不一致，重新 check 并核对最新进度')
  const index:number = plan.stages.findIndex(s => s.id === change.stage)
  const before:Stage | undefined = plan.stages[index]
  if (!before) throw Error('不存在的阶段 ' + change.stage)
  if (before.status === 'validated' || before.validationIssue) throw Error('不能改写已验收阶段或存在验收冲突的阶段')
  if (change.status === 'planned' && before.status !== 'planned') throw Error('不能用进度同步重置阶段')
  if ((change.status === 'blocked' || change.status === 'needs_review') && !change.note) throw Error('请在 note 写明阻塞或待决事项')
  const doc = parseDocument(source)
  const base:(number|string)[] = ['stages',index]
  if (change.next) doc.set('next',change.next)
  for (const key of ['status','note','evidence'] as const) {
    if (change[key]) doc.setIn([...base,key],change[key])
  }
  const seen:Set<string> = new Set()
  for (const edit of change.tasks ?? []) {
    const i:number = before.tasks?.findIndex(t => t.id === edit.id) ?? -1
    const task = before.tasks?.[i]
    if (!task || seen.has(edit.id)) throw Error('不存在或重复的子任务 ' + edit.id)
    if (task.status === 'validated' || (edit.status === 'planned' && task.status !== 'planned')) throw Error('不能重置子任务 ' + edit.id)
    seen.add(edit.id)
    doc.setIn([...base,'tasks',i,'status'],edit.status)
    if (edit.evidence) doc.setIn([...base,'tasks',i,'evidence'],edit.evidence)
  }
  const paths:Set<string> = new Set(before.artifacts?.map(a => a.path))
  for (const entry of change.addArtifacts ?? []) {
    if (paths.has(entry.path)) throw Error('重复材料 ' + entry.path)
    paths.add(entry.path)
    if (!doc.hasIn([...base,'artifacts'])) doc.setIn([...base,'artifacts'],doc.createNode([]))
    doc.addIn([...base,'artifacts'],entry)
  }
  const output:string = doc.toString({lineWidth:0})
  const updated:string = source.includes('\r\n') ? output.replaceAll('\n','\r\n') : output
  if (Buffer.byteLength(updated) > 2097152) throw Error('路线图超过 2 MiB')
  const result:Roadmap = readRoadmap(updated,'display')
  const after:Stage = result.stages[index]
  const errors:string[] = await problems(root,after)
  if (errors.length) throw Error(errors.join('\n'))
  if (JSON.stringify(plan.stages) === JSON.stringify(result.stages) && plan.next === result.next) throw Error('没有进度变化')
  const summary = {root,stage:before.id,from:before.status,to:after.status,next:result.next,
    note:after.note,evidence:after.evidence,tasks:change.tasks,addArtifacts:change.addArtifacts}
  if (!apply) { console.log(JSON.stringify({preview:true,...summary},null,2)); return }
  const target:string = join(root,filename)
  const temporary:string = target + '.' + randomUUID()
  await writeFile(temporary,updated,{flag:'wx',mode:(await lstat(target)).mode})
  try {
    if (await sourceAt(root) !== source) throw Error('写入前路线图已变化，停止同步')
    await rename(temporary,target)
  } catch (error) {
    await unlink(temporary)
    throw error
  }
  console.log(JSON.stringify({applied:true,...summary,revision:digest(updated)},null,2))
}

async function main(args:string[]):Promise<void> {
  const [command,path,json,flag] = args
  if (command === 'list' && args.length === 1) {
    const home:string = fileURLToPath(new URL('../../../',import.meta.url))
    const projects = await registry(home,join(homedir(),'.config/agent-atlas/projects.json')).list()
    console.log(JSON.stringify(projects,null,2))
    return
  }
  if (!path || !((command === 'check' && args.length === 2) ||
    (command === 'sync' && (args.length === 3 || (args.length === 4 && flag === '--apply'))))) {
    throw Error('用法：atlas.ts list | check ROOT | sync ROOT JSON [--apply]')
  }
  const root:string = await realpath(localPath(path))
  const source:string = await sourceAt(root)
  const plan:Roadmap = readRoadmap(source,'display')
  if (command === 'check') await check(root,plan,digest(source))
  else await sync(root,source,plan,json,flag === '--apply')
}
main(process.argv.slice(2)).catch(error => {
  console.error('Agent Atlas：' + String(error))
  process.exitCode = 1
})
