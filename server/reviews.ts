import { workspace, compose } from './workstreams.ts'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, lstat, rename, writeFile, realpath, unlink } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import { criteria, decision, streamOf, shortId, isPending, readRoadmap, type Artifact, type Stage } from '../src/roadmap.ts'
import { confined } from './projects.ts'

const formats: Record<Artifact['type'], Record<string,string>> = {
  image:{'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'},
  video:{'.mp4':'video/mp4','.webm':'video/webm'},
  markdown:{'.md':'text/plain','.markdown':'text/plain'}, html:{'.html':'text/plain','.htm':'text/plain'}
}
export const submission = z.strictObject({
  stage:z.string(), revision:z.string(), decision, comment:z.string().trim().max(4000),
  checked:z.array(z.number().int().nonnegative())
})

export async function inspectArtifact(root:string, artifact:Artifact) {
  const name: string = artifact.path
  const mime: string | undefined = formats[artifact.type][extname(name).toLowerCase()]
  if (!mime || /(^[a-z]:|^\/|\\|(^|\/)\.{1,2}(\/|$))/i.test(name)) throw Error('材料路径或文件类型不正确：' + name)
  const path: string = await confined(root,name)
  if (path !== join(root,name)) throw Error('材料不允许符号链接：' + name)
  const info = await lstat(path,{bigint:true})
  const limit: number = artifact.type === 'video' ? 256 : artifact.type === 'html' ? 128 : artifact.type === 'image' ? 24 : 2
  if (!info.isFile() || !info.size || info.size > BigInt(limit * 1024 * 1024)) throw Error(name + ' 需要 0～' + limit + ' MiB 的非空普通文件')
  return { path, mime, downloadOnly:artifact.type === 'html' && info.size > 2097152n, version:[info.size,info.mtimeNs,info.ctimeNs].join(':') }
}

export async function reviewState(root:string, id:string, writingReview = false) {
  if (await realpath(root) !== root) throw Error('项目路径已改变')
  const data = await workspace(root,writingReview ? undefined : [])
  const line = data.lines.find(row => row.id === (data.multi ? streamOf(id) : 'main'))
  if (!line || !data.roadmap) throw Error('工作线或路线图不存在')
  const {source,filename} = line
  const plan = readRoadmap(data.roadmap,'display')
  const local = readRoadmap(source,'display')
  const position:number = local.stages.findIndex(item => item.id === (data.multi ? shortId(id) : id))
  const stage: Stage | undefined = plan.stages.find(s => s.id === id)
  if (!stage || position < 0) throw Error('未知阶段 ' + id)
  const files = await Promise.all((stage.artifacts ?? []).map(async item => {
    try { return await inspectArtifact(root,item) }
    catch (cause) { return {error:String(cause)} }
  }))
  const revision: string = createHash('sha256').update(JSON.stringify([stage,files.map(f => 'version' in f ? f.version : f.error)])).digest('hex')
  return { source, plan, stage, files, revision, filename, position, data }
}

export async function artifactBytes(root:string, id:string, index:number, revision:string) {
  const state = await reviewState(root,id)
  if (revision !== state.revision) throw Error('材料已变化，请刷新验收页')
  const file = state.files[index]
  if (!file) throw Error('材料不存在')
  if ('error' in file) throw Error(file.error)
  const bytes: Buffer = await readFile(file.path)
  return { bytes, mime:file.mime, downloadOnly:file.downloadOnly }
}

const writing: Set<string> = new Set()
export async function saveReview(root:string, input:unknown): Promise<string> {
  const action = submission.parse(input)
  if (writing.has(root)) throw Error('该项目正在保存，请刷新后重试')
  writing.add(root)
  try {
    const {source, plan, stage, files, revision, filename, position, data} = await reviewState(root,action.stage,true)
    if (action.revision !== revision) throw Error('阶段或材料已变更，请重新核对')
    const checks: string[] = criteria(stage)
    const checked: string[] = checks.filter((_,i) => action.checked.includes(i))
    if (action.decision !== 'approve' && !action.comment) throw Error('请填写意见')
    if (action.decision !== 'comment' && !isPending(stage)) throw Error('仅能处理待验收阶段')
    const doc = parseDocument(source)
    const base: (number|string)[] = ['stages',position]
    if (action.decision === 'approve') {
      if (checked.length !== checks.length) throw Error('请核对所有验收条件')
      if (files.some(f => 'error' in f)) throw Error('验收材料不可用')
      if (stage.dependsOn.some(id => !plan.stages.some(s => s.id === id && s.status === 'validated'))) throw Error('前置阶段尚未验收')
      if (!stage.evidence && !files.length && !action.comment) throw Error('请填写验收依据')
      if (!stage.evidence) doc.setIn([...base,'evidence'],stage.artifacts?.map(a => a.path).join('、') || action.comment)
      doc.setIn([...base,'status'],'validated')
    } else if (action.decision === 'rework') doc.setIn([...base,'status'],'rework')
    const record = { at:new Date().toISOString(), author:'human', decision:action.decision, comment:action.comment, checked, revision }
    if (stage.reviews) doc.addIn([...base,'reviews'],record)
    else doc.setIn([...base,'reviews'],[record])
    const updated: string = doc.toString({lineWidth:0})
    readRoadmap(updated, 'display')
    const response:string = data.multi ? compose(data.config,data.dependencies,
      data.lines.map(row => row.filename === filename ? {...row,source:updated} : row)) : updated
    if (Buffer.byteLength(updated) > 2 * 1024 * 1024) throw Error('路线图超过 2 MiB，无法保存')
    const target: string = join(root,filename)
    const temp: string = target + '.' + randomUUID()
    await writeFile(temp,updated,{flag:'wx',mode:(await lstat(target)).mode})
    try {
      const latest = await reviewState(root,action.stage,true)
      if (source !== latest.source || latest.revision !== revision || latest.data.roadmap !== data.roadmap) throw Error('保存时项目发生变化，请刷新后重试')
      await rename(temp,target)
    } catch (cause) {
      await unlink(temp)
      throw cause
    }
    return response
  } finally { writing.delete(root) }
}
