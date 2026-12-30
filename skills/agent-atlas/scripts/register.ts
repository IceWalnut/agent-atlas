import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { inspectThreadState, readBindings, replaceBindings } from '../../../server/threads.ts'
import { threadIdSchema, threadInfo, type Binding } from '../../../src/thread-types.ts'
import { routeMode } from '../../agent-communication/scripts/protocol.ts'

const state = threadInfo.extend({
  parentThreadId:z.string().nullable(), relationshipToParent:z.string().nullable(),
  pendingRequestCount:z.number(), activeRunId:z.string().nullable(),
  archived:z.boolean(), settled:z.boolean(), snoozed:z.boolean(),
  blockedOnThreadWait:z.boolean().optional(), pendingBackgroundTasks:z.array(z.unknown()).nullish()
})

type Options = {
  directory:string, project:string, streams:string[], stream?:string,
  self?:string, replace?:string, inspect?:typeof inspectThreadState
}

export async function register(options:Options) {
  const {directory,project,streams,stream,replace,inspect=inspectThreadState} = options
  if (project !== 'atlas') z.uuid().parse(project)
  const file:string = join(directory,project+'.json')
  const before:Binding[] = await readBindings(file)
  const rows:Binding[] = structuredClone(before)
  const active:Binding[] = rows.filter(r=>!r.past && r.stage===null)
  async function observe(id:string) {
    const info = state.parse(await inspect(id))
    if (info.threadId !== id) throw Error('T3 返回的对话身份不符')
    return info
  }
  let action:string = 'probe'
  if (stream !== undefined) {
    if (!streams.includes(stream)) throw Error('工作线不存在：'+stream)
    if (!options.self) throw Error('缺少 T3CODE_THREAD_ID，不能自动绑定')
    const self:string = threadIdSchema.parse(options.self)
    const candidates:Binding[] = active.filter(r=>(r.stream ?? 'main')===stream)
    if (candidates.length > 1) throw Error('工作线已有多个主对话，请先检查绑定')
    if (active.some(r=>r.threadId===self && (r.stream ?? 'main')!==stream)) throw Error('当前对话已负责其他工作线')
    const old:Binding | undefined = candidates[0]
    if (old?.threadId===self) action='unchanged'
    else {
      if (replace && replace!==old?.threadId) throw Error('旧主对话已变化，不能接续')
      const current = await observe(self)
      if (current.parentThreadId || current.relationshipToParent || current.archived || current.settled ||
          current.snoozed || current.pendingRequestCount || current.blockedOnThreadWait ||
          !['running','completed','idle'].includes(current.status)) throw Error('当前不是可注册的独立主对话')
      if (old) {
        const previous = await observe(old.threadId)
        if (routeMode(previous,'normal')!=='auto' || previous.pendingBackgroundTasks?.length) {
          throw Error('旧主对话仍在工作、待回答或不可接续，已保留绑定：'+previous.title)
        }
        if (!replace) return {action:'confirm',stream,previous:previous.title,expected:old.threadId,candidate:current.title}
        old.past=true
      }
      const next:Binding[] = rows.filter(r=>!(r.past && (r.stream ?? 'main')===stream && r.threadId===self))
      next.push({stream,stage:null,threadId:self,bookmark:{title:current.title,link:current.link}})
      await mkdir(directory,{recursive:true,mode:0o700})
      await replaceBindings(file,before,next)
      action=old ? 'replaced' : 'registered'
    }
  }
  const owners:Binding[] = (await readBindings(file)).filter(r=>!r.past && r.stage===null)
  const routes = await Promise.all(streams.map(async name => {
    const matches:Binding[] = owners.filter(r=>(r.stream ?? 'main')===name)
    if (!matches.length) return {stream:name,status:'unbound'}
    const id:string = matches[0].threadId
    if (matches.length!==1 || owners.filter(r=>r.threadId===id).length!==1) return {stream:name,status:'ambiguous'}
    try {
      const info = await observe(id)
      return {stream:name,title:info.title,status:info.status,normal:routeMode(info,'normal'),urgent:routeMode(info,'urgent')}
    } catch (error) {
      return {stream:name,status:'unavailable',reason:error instanceof Error ? error.message.split('\n')[0] : String(error)}
    }
  }))
  return {action,stream,routes}
}
