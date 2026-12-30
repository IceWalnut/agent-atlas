import { research } from '../../../server/research.ts'
import { metrics } from '../../../src/research.ts'
import { register } from './register.ts'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import { artifact, readRoadmap, stageStates, type Stage, type Roadmap } from '../../../src/roadmap.ts'
import { atlasFile, workspace, compose, type Line } from '../../../server/workstreams.ts'
import { localPath, registry } from '../../../server/projects.ts'
import { inspectArtifact } from '../../../server/reviews.ts'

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

function version(line:Line):string {
  return digest(line.id === 'main' ? line.source : line.id+'\0'+line.source)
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

async function check(root:string, plan:Roadmap, lines:Line[], stream?:string):Promise<void> {
  const states = stageStates(plan)
  const selected:Line | undefined = lines.find(line => line.id === stream)
  const summary = plan.streams?.find(line => line.id === stream)
  const graphs = []
  for (const line of lines) {
    if (stream && line.id !== stream) continue
    const tasks = await research(root,line)
    if (tasks) graphs.push({stream:line.id,...metrics(tasks)})
  }
  const stages: {id:string,title:string,status:string,waitingFor:string[],issues:string[]}[] = []
  for (const stage of plan.stages) {
    if (summary && !stage.id.startsWith(summary.id+'/')) continue
    const issues:string[] = await problems(root,stage)
    if (issues.length) process.exitCode = 1
    stages.push({id:summary ? stage.id.slice(summary.id.length+1) : stage.id,title:stage.title,...states.get(stage.id)!,issues})
  }
  console.log(JSON.stringify({root,project:plan.project,stream,research:graphs,
    streams:plan.streams?.map(line => ({id:line.id,name:line.name,next:line.next})),
    revision:selected ? version(selected) : undefined,next:summary?.next ?? plan.next,stages},null,2))
}

async function sync(root:string,line:Line,data:Awaited<ReturnType<typeof workspace>>,json:string,apply:boolean):Promise<void> {
  const {filename,source} = line
  const plan:Roadmap = readRoadmap(source,'display')
  const change = patch.parse(JSON.parse(json))
  if (change.project !== plan.project || change.revision !== version(line)) throw Error('项目或版本不一致，重新 check 并核对最新进度')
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
  if (data.multi) compose(data.config,data.dependencies,data.lines.map(row => row.id === line.id ? {...row,source:updated} : row))
  const after:Stage = result.stages[index]
  const errors:string[] = await problems(root,after)
  if (errors.length) throw Error(errors.join('\n'))
  if (JSON.stringify(plan.stages) === JSON.stringify(result.stages) && plan.next === result.next) throw Error('没有进度变化')
  const summary = {root,stream:line.id,stage:before.id,from:before.status,to:after.status,next:result.next,
    note:after.note,evidence:after.evidence,tasks:change.tasks,addArtifacts:change.addArtifacts}
  if (!apply) { console.log(JSON.stringify({preview:true,...summary},null,2)); return }
  const target:string = join(root,filename)
  const temporary:string = target + '.' + randomUUID()
  await writeFile(temporary,updated,{flag:'wx',mode:(await lstat(target)).mode})
  try {
    if (await atlasFile(root,filename) !== source) throw Error('写入前路线图已变化，停止同步')
    await rename(temporary,target)
  } catch (error) {
    await unlink(temporary)
    throw error
  }
  console.log(JSON.stringify({applied:true,...summary,revision:version({...line,source:updated})},null,2))
}

async function main(args:string[]):Promise<void> {
  const at:number = args.indexOf('--stream')
  let requested:string | undefined
  if (at >= 0) {
    requested = args[at+1]
    if (!requested) throw Error('--stream 需要指定工作线')
    args.splice(at,2)
  }
  const [command,path,json,flag] = args
  if (command === 'register' || command === 'routes') {
    if (!path || (command === 'routes' ? args.length !== 2 || requested :
      !(args.length === 2 || (args.length === 4 && json === '--replace' && flag)))) {
      throw Error('用法：atlas.ts routes ROOT | register ROOT --stream ID [--replace OLD_ID]')
    }
    const root:string = await realpath(localPath(path))
    const home:string = await realpath(fileURLToPath(new URL('../../../',import.meta.url)))
    const config:string = join(homedir(),'.config/agent-atlas')
    const projects = (await registry(home,join(config,'projects.json')).list()).filter(p=>p.root===root)
    if (projects.length !== 1) throw Error('请先在 Atlas 唯一登记项目目录')
    const data = await workspace(root)
    if (!data.roadmap) throw Error('未找到路线图')
    if (command === 'register' && data.multi && !requested) throw Error('多工作线注册必须指定 --stream ID')
    const result = await register({directory:join(config,'threads'),project:projects[0].id,
      streams:data.lines.map(line=>line.id),stream:command==='routes' ? undefined : requested ?? 'main',
      self:process.env.T3CODE_THREAD_ID,replace:flag})
    console.log(JSON.stringify(result,null,2))
    return
  }
  if (command === 'list' && args.length === 1) {
    const home:string = fileURLToPath(new URL('../../../',import.meta.url))
    const projects = await registry(home,join(homedir(),'.config/agent-atlas/projects.json')).list()
    console.log(JSON.stringify(projects,null,2))
    return
  }
  if (!path || !((command === 'check' && args.length === 2) ||
    (command === 'sync' && (args.length === 3 || (args.length === 4 && flag === '--apply'))))) {
    throw Error('用法：atlas.ts list | check ROOT [--stream ID] | sync ROOT [--stream ID] JSON [--apply]')
  }
  const root:string = await realpath(localPath(path))
  const data = await workspace(root)
  if (!data.roadmap) throw Error('未找到项目路线图')
  const plan:Roadmap = readRoadmap(data.roadmap,'display')
  const stream:string | undefined = requested ?? (data.multi ? undefined : 'main')
  const line = data.lines.find(row => row.id === stream)
  if (stream && !line) throw Error('未知工作线：' + stream)
  if (command === 'check') return check(root,plan,data.lines,stream)
  if (!line) throw Error('多工作线写入必须指定 --stream ID，请先对该线执行 check')
  await sync(root,line,data,json,flag === '--apply')
}
main(process.argv.slice(2)).catch(error => {
  console.error('Agent Atlas：' + String(error))
  process.exitCode = 1
})
