import { lstat, readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { handoffs, localSchema, projectManifest, readRoadmap, streamOf, type Stage, type Stream } from '../src/roadmap.ts'

export const mainFile = '.atlas/roadmap.yaml'
const manifestFile = '.atlas/project.yaml'
export type Line = { id:string, filename:string, source:string }

export async function atlasFile(root:string, filename:string):Promise<string> {
  const file:string = join(root,filename)
  const info = await lstat(file)
  if (await realpath(file) !== file) throw Error('路径超出项目范围或包含符号链接：' + filename)
  if (!info.isFile() || info.size > 2097152) throw Error(filename + ' 必须是项目内不超过 2 MiB 的普通文件')
  return readFile(file,'utf8')
}

async function optional(root:string,name:string):Promise<string | undefined> {
  try { return await atlasFile(root,name) }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
    throw error
  }
}

export function compose(config:string, dependencies:string, lines:Line[]):string {
  const manifest = projectManifest.parse(parse(config))
  const links = handoffs.parse(parse(dependencies))
  const stages:Stage[] = []
  const streams:Stream[] = []
  for (const entry of manifest.streams) {
    const line:Line | undefined = lines.find(row => row.id === entry.id)
    if (!line || streams.some(item => item.id === entry.id)) throw Error('工作线缺失或重复：' + entry.id)
    const local = localSchema.parse(parse(line.source))
    if (local.project !== manifest.project) throw Error(entry.id + ' 的 project 与项目清单不符')
    streams.push({...entry,goal:local.goal,next:local.next})
    for (const stage of local.stages) {
      if ([stage.id,...stage.dependsOn].some(key => key.includes('/'))) throw Error('工作线内的阶段编号不能含 /')
      stages.push({...stage,id:entry.id+'/'+stage.id, dependsOn:stage.dependsOn.map(id => entry.id+'/'+id)})
    }
  }
  const index:Map<string,Stage> = new Map(stages.map(stage => [stage.id,stage]))
  for (const link of links) {
    const from:Stage | undefined = index.get(link.from)
    const to:Stage | undefined = index.get(link.to)
    if (!from || !to || streamOf(link.from) === streamOf(link.to) ||
        (link.fromTask && !from.tasks?.some(task => task.id === link.fromTask)) ||
        (link.toTask && !to.tasks?.some(task => task.id === link.toTask))) {
      throw Error('跨线交接引用无效：' + link.title)
    }
    if (link.kind === 'hard') {
      if (link.fromTask) throw Error('强依赖须由上游里程碑验收解除：' + link.title)
      if (!to.dependsOn.includes(from.id)) to.dependsOn.push(from.id)
    }
  }
  const output:string = JSON.stringify({project:manifest.project,goal:manifest.goal,next:streams[0].next,streams,links,stages})
  readRoadmap(output,'display')
  return output
}

export async function workspace(root:string, warnings?:string[]) {
  const config:string | undefined = await optional(root,manifestFile)
  const main:string | undefined = await optional(root,mainFile)
  if (config === undefined) {
    const lines:Line[] = main === undefined ? [] : [{id:'main',filename:mainFile,source:main}]
    return {lines,roadmap:main ?? null,multi:false,config:'',dependencies:''}
  }
  const manifest = projectManifest.parse(parse(config))
  if (!main || manifest.streams[0].id !== 'main') throw Error('首条工作线必须为 main，且需存在主线路线图')
  const dependencies:string = await optional(root,'.atlas/dependencies.yaml') ?? '[]'
  const loaded = await Promise.all(manifest.streams.map(async entry => {
    const filename:string = entry.id === 'main' ? mainFile : '.atlas/workstreams/'+entry.id+'/roadmap.yaml'
    const source:string | undefined = entry.id === 'main' ? main : await optional(root,filename)
    if (source === undefined) {
      if (!warnings) throw Error('工作线路线图尚未创建：'+filename)
      warnings.push(entry.name+' · 等待 '+filename+'，文件就绪后自动加载。')
      return undefined
    }
    return {id:entry.id, filename, source}
  }))
  const lines:Line[] = loaded.filter((row):row is Line => row !== undefined)
  if (loaded.length !== lines.length) {
    const missing:Set<string> = new Set(manifest.streams.filter((_,i) => !loaded[i]).map(s => s.id))
    const available = manifest.streams.filter(s => !missing.has(s.id))
    const links = handoffs.parse(parse(dependencies))
    const visible = links.filter(link => !missing.has(streamOf(link.from)) && !missing.has(streamOf(link.to)))
    const partialConfig:string = JSON.stringify({...manifest,streams:available})
    const partialDependencies:string = JSON.stringify(visible)
    // Never turn a missing prerequisite into a ready milestone. Only project the
    // block onto the read model, leaving source files and review records intact.
    const projected:Line[] = lines.map(line => {
      const gates = links.filter(link => link.kind === 'hard' && missing.has(streamOf(link.from)) && streamOf(link.to) === line.id)
      if (!gates.length) return line
      const local = localSchema.parse(parse(line.source))
      for (const gate of gates) {
        const stage = local.stages.find(s => line.id+'/'+s.id === gate.to)
        if (!stage) throw Error('跨线交接引用无效：'+gate.title)
        stage.status = 'blocked'
        stage.note = '等待上游路线图 '+gate.from+'。'+(stage.note ?? '')
      }
      return {...line,source:JSON.stringify(local)}
    })
    return {lines,roadmap:compose(partialConfig,partialDependencies,projected),multi:true,config,dependencies}
  }
  return {lines,roadmap:compose(config,dependencies,lines),multi:true,config,dependencies}
}
