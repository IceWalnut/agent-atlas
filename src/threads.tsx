import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Bot, ExternalLink, Unlink } from 'lucide-react'
import { forStage, connection, threadIdFrom, type Connection } from './thread-types.ts'
import { request } from './projects.tsx'

export function useThreads(project?: string, stream?:string, multi = false) {
  const [rows,setRows] = useState<Connection[]>([])
  const [error,setError] = useState('')
  const [saving,setSaving] = useState(false)
  const generation = useRef(0)
  const endpoint: string = '?threads=1&id=' + encodeURIComponent(project ?? '')
  useEffect(() => {
    if (!project) return
    const controller: AbortController = new AbortController()
    let timer: number
    async function poll(): Promise<void> {
      const version: number = generation.current
      try {
        if (saving || document.hidden) return
        const data: Connection[] = await request(connection.array(),endpoint,{signal:controller.signal})
        if (version === generation.current && !controller.signal.aborted) {
          setRows(data)
          setError('')
        }
      } catch (cause) {
        if (!controller.signal.aborted && version === generation.current) {
          setRows([])
          setError('无法刷新 Thread 状态：' + String(cause))
        }
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll,10000)
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  },[project,endpoint,saving])

  async function change(stage: string | null, value: string, remove: boolean): Promise<void> {
    const thread: string = threadIdFrom(value)
    generation.current++
    setSaving(true)
    try {
      const params: URLSearchParams = new URLSearchParams({...(stage === null ? {scope:'project'} : {stage}),thread,remove:remove ? '1':'0'})
      if (stream) {
        params.set('stream',stream)
        if (stage !== null) params.set('stage',stage.slice(stream.length+1))
      }
      setRows(await request(connection.array(),endpoint + '&' + params,{method:'POST'}))
      setError('')
    } finally { setSaving(false) }
  }
  const all:Connection[] = multi ? rows.map(row => row.stage === null ? row :
    {...row,stage:(row.stream ?? 'main')+'/'+row.stage}) : rows.filter(row => !row.stream || row.stream === 'main')
  return { all, rows:stream ? all.filter(row => (row.stream ?? 'main') === stream) : all, stream, change, saving, error }
}

const states: Record<string,string> = {
  running:'运行中', queued:'排队中', preparing:'准备中', starting:'启动中', waiting:'等待输入',
  idle:'空闲', completed:'本轮结束', interrupted:'已中断', failed:'失败', cancelled:'已取消', rolled_back:'已回退'
}

export function runtime(row: Connection): string {
  if (!row.info) return '不可用'
  if (row.info.archived) return '已归档'
  if (row.info.pendingRequestCount) return '等待输入'
  return states[row.info.status] ?? row.info.status
}

export function ThreadPanel({stage,threads}: {stage:string | null, threads:ReturnType<typeof useThreads>}): ReactElement {
  const [input,setInput] = useState('')
  const [error,setError] = useState('')
  async function edit(value:string, remove:boolean): Promise<void> {
    try {
      setError('')
      await threads.change(stage,value,remove)
      setInput('')
    } catch (cause) { setError(String(cause)) }
  }
  const rows: Connection[] = stage === null ? threads.rows.filter(row => row.stage === null && !row.past) : forStage(threads.rows,stage)
  const inherited: boolean = stage !== null && rows[0]?.stage === null
  const past: Connection[] = stage === null ? threads.rows.filter(row => row.past).reverse() : []
  return <div className="threadPanel">
    <h4><Bot/>{stage === null ? (threads.stream ? '工作线主 Thread' : '项目主 Thread') : inherited ? (threads.stream ? '继承工作线主 Thread' : '继承项目主 Thread') : '阶段 Thread'} <small>只读</small></h4>
    {rows.map(row => <div className="threadRow" key={row.threadId}>
      <div>{row.info?.link ? <a href={row.info.link} target="_blank" rel="noreferrer">{row.info.title} <ExternalLink/></a>
        : row.info?.title ?? row.threadId.slice(0,8)}
        {!inherited && <button disabled={threads.saving} aria-label="解除关联" onClick={() => edit(row.threadId,true)}><Unlink/></button>}
      </div>
      <b>{runtime(row)}</b> {row.info?.model}
      <small>{row.error} {row.checkedAt && '上次读取 ' + new Date(row.checkedAt).toLocaleString()}</small>
    </div>)}
    <form onSubmit={event => { event.preventDefault(); void edit(input,false) }}>
      <input aria-label="T3 Thread 链接或 ID" placeholder="粘贴 T3 链接或 ID" value={input} onChange={e => setInput(e.target.value)}/>
      <button disabled={threads.saving || !input.trim()}>{stage === null && rows.length ? '更换' : '关联'}</button>
    </form>
    {(error || threads.error) && <p role="alert">{error || threads.error}</p>}
    <small>{stage === null ? '更换主对话会保留历史链接。历史不轮询，不计入运行数。' : inherited ? '此处显示继承的对话状态。单独绑定后优先使用阶段对话。' : '对话运行状态独立于阶段验收。'}</small>
    {past.length > 0 && <details className="past"><summary>历史对话 · {past.length}</summary>
      {past.map(row => <div key={row.threadId}>
        <a href={row.bookmark?.link ?? undefined} target="_blank" rel="noreferrer">{row.bookmark?.title ?? row.threadId}<ExternalLink/></a>
        <button disabled={threads.saving} aria-label="移除历史链接" onClick={() => edit(row.threadId,true)}><Unlink/></button>
      </div>)}
    </details>}
  </div>
}

export function MainThread({threads}:{threads:ReturnType<typeof useThreads>}):ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const main = threads.rows.find(row => row.stage === null && !row.past)
  return <>
    <button className="mainThread" onClick={() => dialog.current?.showModal()}><Bot/><span>{threads.stream ? '工作线主对话' : '项目主对话'}
      <small>{main ? (main.info?.title ?? main.bookmark?.title) + ' · ' + runtime(main) : '设置主 Thread'}</small>
    </span></button>
    <dialog ref={dialog} aria-label={threads.stream ? '工作线主对话' : '项目主对话'} onKeyDown={e => e.stopPropagation()}>
      <div className="dialogTitle">{threads.stream ? '工作线主对话' : '项目主对话'}<button onClick={() => dialog.current?.close()}>关闭</button></div>
      <ThreadPanel stage={null} threads={threads}/>
    </dialog>
  </>
}

export function ThreadOverview({ rows, select }: {
  rows: Connection[], select: (stage: string) => void
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const groups: Map<string, Connection[]> = new Map()
  for (const row of rows) {
    if (!groups.has(row.threadId)) groups.set(row.threadId, [])
    groups.get(row.threadId)!.push(row)
  }
  const unique: Connection[][] = [...groups.values()]
  const running: number = unique.filter(([row]) => row.info?.status === 'running'
    && !row.info.pendingRequestCount && !row.info.archived).length
  return <>
    <button className="parallel" onClick={() => dialog.current?.showModal()}>
      <Bot/>并行概览<small>{running} / {unique.length} 运行中</small>
    </button>
    <dialog ref={dialog} onKeyDown={e => e.stopPropagation()} aria-label="并行概览">
      <div className="dialogTitle">并行概览<button aria-label="关闭概览" onClick={() => dialog.current?.close()}>关闭</button></div>
      <p>按关联的 Thread 去重。阶段标签仅表示关联，无法判断当前一轮具体在做哪个阶段。</p>
      {unique.map(([row,...others]) => <div key={row.threadId} className="threadRow">
        <b>{runtime(row)} · {row.info?.title ?? row.threadId.slice(0,8)}</b>
        <small>{row.info?.model} {row.error} {row.checkedAt && '上次读取 ' + new Date(row.checkedAt).toLocaleString()}</small>
        <div>{[row,...others].map(entry => {
          const stage: string | null = entry.stage
          if (stage === null) return <a key={entry.stream ?? 'main'} href={entry.info?.link ?? entry.bookmark?.link ?? undefined}
            target="_blank" rel="noreferrer">{entry.stream ?? '主对话'} <ExternalLink/></a>
          return <button key={stage} onClick={() => {
            dialog.current?.close()
            select(stage)
          }}>{stage}</button>
        })}</div>
      </div>)}
    </dialog>
  </>
}
