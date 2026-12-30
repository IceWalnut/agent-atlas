import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { threadIdSchema, binding, threadInfo, type Binding, type Connection, type ThreadInfo } from '../src/thread-types.ts'

const execute = promisify(execFile)
export async function inspectThreadState(id:string):Promise<unknown> {
  const { stdout } = await execute('t3', ['thread','show',threadIdSchema.parse(id),'--messages','0','--json'],
    { timeout: 6500, maxBuffer: 256 * 1024 })
  const state:unknown = JSON.parse(stdout).thread
  const info: ThreadInfo = threadInfo.parse(state)
  if (info.threadId !== id) throw Error('Thread ID 不匹配')
  return state
}

export async function inspectThread(id:string):Promise<ThreadInfo> {
  return threadInfo.parse(await inspectThreadState(id))
}

export async function readBindings(file: string): Promise<Binding[]> {
  try { return z.array(binding).parse(JSON.parse(await readFile(file,'utf8'))) }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
    throw error
  }
}

// Serialize only the final compare-and-replace across the dashboard and CLI processes.
export async function replaceBindings(file:string, before:Binding[], rows:Binding[]):Promise<void> {
  const lock:string = file+'.lock'
  const temp:string = file+'.'+randomUUID()
  await writeFile(lock,String(process.pid),{flag:'wx',mode:0o600})
  try {
    if (JSON.stringify(await readBindings(file)) !== JSON.stringify(before)) throw Error('绑定已变化，请重新检查')
    await writeFile(temp,JSON.stringify(rows,null,2),{flag:'wx',mode:0o600})
    try { await rename(temp,file) }
    catch (cause) { await unlink(temp); throw cause }
  } finally { await unlink(lock) }
}

type Observation = Omit<Connection, keyof Binding>
export function threadStore(directory: string, inspect = inspectThread) {
  const cache: Map<string, { until: number, value: Promise<Observation> }> = new Map()
  function observe(id: string): Promise<Observation> {
    const previous = cache.get(id)
    if (previous && previous.until > Date.now()) return previous.value
    const value: Promise<Observation> = inspect(id).then(info => ({ info, checkedAt:new Date().toISOString() }))
      .catch(async () => ({ error:'T3 不可用或找不到此对话', checkedAt:(await previous?.value)?.checkedAt }))
    cache.set(id,{until:Date.now()+8000,value})
    return value
  }

  let queue: Promise<void> = Promise.resolve()
  return async function entries(project: string, edit?: Binding & {remove:boolean}): Promise<Connection[]> {
    if (project !== 'atlas') z.uuid().parse(project)
    const file: string = join(directory,project + '.json')
    if (edit) {
      const change: Promise<void> = queue.then(async () => {
        const before:Binding[] = await readBindings(file)
        const rows: Binding[] = structuredClone(before).filter(row => (row.stream ?? 'main') !== (edit.stream ?? 'main') || row.stage !== edit.stage || row.threadId !== edit.threadId)
        if (!edit.remove) {
          const {info} = await observe(edit.threadId)
          if (!info) throw Error('无法读取该 Thread，请确认链接来自本机且 T3 已运行')
          if (edit.stage === null) {
            for (const row of rows) if (row.stage === null && (row.stream ?? 'main') === (edit.stream ?? 'main')) row.past = true
          }
          rows.push(binding.parse({stream:edit.stream,stage:edit.stage,threadId:edit.threadId,
            bookmark:edit.stage === null ? { title:info.title,link:info.link } : undefined}))
        }
        await mkdir(directory,{recursive:true,mode:0o700})
        await replaceBindings(file,before,rows)
      })
      queue = change.then(() => undefined, () => undefined)
      await change
    }
    const rows: Binding[] = await readBindings(file)
    const results: Connection[] = []
    for (let i: number = 0; i < rows.length; i += 3) {
      results.push(...await Promise.all(rows.slice(i,i+3).map(async row => row.past ? row : ({ ...row, ...await observe(row.threadId) }))))
    }
    return results
  }
}
