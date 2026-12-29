import { lazy, Suspense } from 'react'
import { isPending } from './roadmap.ts'
import { useThreads, MainThread, ThreadPanel, ThreadOverview, runtime } from './threads.tsx'
import { Projects } from './projects.tsx'
import { useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MapIcon, Network, List, Search, PanelLeft, PanelRight, X, LockKeyhole, CirclePlay, BadgeCheck, PackageCheck, OctagonAlert, ClipboardClock, Activity, ClipboardCheck, Lightbulb, Files, ArrowUpRight, Flag, FileText, Layers, ChevronRight, GitBranch, type LucideIcon } from 'lucide-react'
import '@fontsource-variable/inter'
import { readiness, type Readiness, type DisplayStatus, dependencyLayers, type Task, readRoadmap, type Roadmap, type Stage } from './roadmap.ts'
import './style.css'
import './document.css'

const ReviewCenter = lazy(async () => ({ default:(await import('./review.tsx')).ReviewCenter }))
type Status = DisplayStatus
const labels: Record<Status, string> = {
  rework: '需返工', ready: '可开始', waiting: '等待中', in_progress: '进行中', implemented: '已实现',
  validated: '已验证', blocked: '受阻', needs_review: '待评审'
}
const icons: Record<Status, LucideIcon> = {
  rework: OctagonAlert, ready: CirclePlay, waiting: LockKeyhole, in_progress: Activity, implemented: PackageCheck,
  validated: BadgeCheck, blocked: OctagonAlert, needs_review: ClipboardClock
}
function StatusIcon({ status }: { status: Status }): ReactElement {
  const Icon: LucideIcon = icons[status]
  return <Icon className={status} aria-label={labels[status]}/>
}
function Connections({ stages }: { stages: Task[] }): ReactElement {
  const arrow: string = useId()
  const ref = useRef<SVGSVGElement>(null)
  const [paths, setPaths] = useState<string[]>([])
  useLayoutEffect(() => {
    const canvas: HTMLElement = ref.current!.parentElement!
    const nodes: NodeListOf<HTMLElement> = canvas.querySelectorAll('.tile')
    function draw(): void {
      const bounds: DOMRect = canvas.getBoundingClientRect()
      const boxes: Map<string, DOMRect> = new Map()
      nodes.forEach((node, i) => boxes.set(stages[i].id, node.getBoundingClientRect()))
      const lines: string[] = []
      for (const stage of stages) {
        const end: DOMRect = boxes.get(stage.id)!
        for (const id of stage.dependsOn ?? []) {
          const start: DOMRect | undefined = boxes.get(id)
          if (!start) continue
          const x: number = start.left + start.width / 2 - bounds.left
          const y: number = start.bottom - bounds.top
          const endX: number = end.left + end.width / 2 - bounds.left
          const endY: number = end.top - bounds.top
          const rail: number = x > bounds.width / 2 ? bounds.width - 6 : 6
          const route: string = endY - y > 48
            ? 'v16 H' + rail + ' V' + (endY - 14) + ' H' + endX
            : 'V' + (y + endY) / 2 + ' H' + endX
          lines.push('M' + x + ' ' + y + ' ' + route + ' V' + (endY - 3))
        }
      }
      setPaths(lines)
    }
    const observer: ResizeObserver = new ResizeObserver(draw)
    observer.observe(canvas)
    nodes.forEach(node => observer.observe(node))
    draw()
    return () => observer.disconnect()
  }, [stages])
  return <svg ref={ref} aria-hidden="true"><defs>
    <marker id={arrow} markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#a1a8b5"/></marker>
  </defs>{paths.map((d, i) => <path key={i} d={d} stroke="#a1a8b5" strokeWidth="1.3" fill="none" markerEnd={`url(#${arrow})`}/>)}</svg>
}
function TaskGraph({ stage, inherited, close }: { stage: Stage, inherited: string[], close: () => void }): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const tasks = readiness(stage.tasks ?? [], inherited)
  const layers: Task[][] = dependencyLayers(stage.tasks ?? [])
  useLayoutEffect(() => {
    const element: HTMLDialogElement = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog className="taskGraph" ref={dialog} aria-labelledby="taskTitle"
    onKeyDown={e => e.stopPropagation()} onClose={close}>
    <div className="dialogTitle">
      <button onClick={() => dialog.current?.close()}>← 返回总图</button>
      <small>{stage.id} · {stage.tasks?.length} 项子任务</small>
    </div>
    <h2 id="taskTitle">{stage.title}</h2>
    <section className="graph"><div className="canvas">
      <Connections stages={layers.flat()}/>
      {layers.map((layer, i) => <div className="layer" key={i}>
        {layer.map(task => <div key={task.id} className="tile" data-tone={tasks.get(task.id)!.status}>
          <StatusIcon status={tasks.get(task.id)!.status}/><span className="id">{task.id}</span>
          <small>{labels[tasks.get(task.id)!.status]}</small><strong>{task.title}</strong>
        </div>)}
      </div>)}
    </div></section>
    <div className="next"><ClipboardCheck/><div><b>阶段验收</b><p>{stage.acceptance}</p></div></div>
  </dialog>
}
function Board({ plan, controls, projectId, saved }: { plan: Roadmap, controls?: ReactElement, projectId?:string, saved?:(text:string) => void }): ReactElement {
  const [review, showReview] = useState<string>()
  const pendingStages: Stage[] = plan.stages.filter(isPending)
  function openReview(stage?: Stage): void {
    showReview((stage ?? pendingStages[0] ?? plan.stages[0]).id)
    closeMenu()
  }
  const threads = useThreads(projectId)
  const [expanded, setExpanded] = useState<string>()
  const parent: Stage | undefined = plan.stages.find(s => s.id === expanded && s.tasks?.length)
  const pending = useRef<number | undefined>(undefined)
  useLayoutEffect(() => () => clearTimeout(pending.current), [])
  function expand(id: string): void {
    clearTimeout(pending.current)
    setSelection(id)
    setExpanded(id)
  }
  const [selection, setSelection] = useState<string>()
  const [filter, setFilter] = useState<Status>()
  const [query, setQuery] = useState('')
  const [graph, setGraph] = useState(false)
  const [sidebar, setSidebar] = useState(!matchMedia('(max-width: 980px)').matches)
  const [details, setDetails] = useState(!matchMedia('(max-width: 760px)').matches)
  const stages: Stage[] = plan.layers.flat()
  const states: Map<string, Readiness> = readiness(stages)
  const current: Stage = stages.find(s => s.id === selection)
    ?? stages.find(s => s.status === 'in_progress') ?? stages.find(s => states.get(s.id)?.status === 'ready') ?? stages[0]

  const state = (item: Stage): Status => states.get(item.id)!.status
  const waitingFor: string[] = states.get(current.id)!.waitingFor
  const tasks = readiness(current.tasks ?? [], waitingFor)
  const statuses: Status[] = ['in_progress','implemented','validated','ready','waiting','needs_review','rework','blocked']
  const count = (status: Status): number => stages.filter(s => state(s) === status).length
  const matches = (s: Stage): boolean => (!filter || state(s) === filter)
    && (s.id + ' ' + s.title + ' ' + s.outcome).toLowerCase().includes(query.trim().toLowerCase())
  const visible: Stage[] = stages.filter(matches)
  function closeMenu(): void {
    if (matchMedia('(max-width: 980px)').matches) setSidebar(false)
  }
  function reset(): void {
    setFilter(undefined)
    setQuery('')
    closeMenu()
  }
  function select(id: string): void {
    if (!visible.some(s => s.id === id)) reset()
    setSelection(id)
    setDetails(true)
    closeMenu()
    if (matchMedia('(max-width: 760px)').matches) requestAnimationFrame(() => document.querySelector('aside')?.focus())
  }
  const attention: Status | undefined = (['blocked', 'needs_review', 'implemented'] as const)
    .find(status => count(status) > 0)
  const notices = {
    blocked: '个里程碑受阻，请检查阻塞原因',
    needs_review: '个里程碑等待评审',
    implemented: '个里程碑已实现，尚未通过验收'
  }
  function tile(s: Stage): ReactElement {
    const linked = threads.rows.filter(row => row.stage === s.id)
    const canExpand: boolean = graph && !!s.tasks?.length
    const card: ReactElement = <button className="tile" data-tone={state(s)} key={s.id} aria-pressed={s === current && details}
      title={canExpand ? '双击查看子任务依赖图' : undefined}
      onDoubleClick={canExpand ? () => expand(s.id) : undefined}
      onClick={e => {
        clearTimeout(pending.current)
        if (canExpand && !details && e.detail) {
          // Keep the node in place until the second click can land.
          pending.current = window.setTimeout(() => select(s.id), 320)
        } else select(s.id)
      }}>
      <StatusIcon status={state(s)}/><span className="id">{s.id}</span><strong>{s.title}{linked.length > 0 && <span className="runtime">{linked.map(runtime).join(' · ')} · T3</span>}</strong>
      <small>{labels[state(s)]}</small><span className="parents" data-waiting={state(s) === 'waiting'}>{(state(s) === 'waiting' ? states.get(s.id)!.waitingFor : s.dependsOn).join(' · ') || '—'}</span>
    </button>
    if (!canExpand) return card
    return <div key={s.id} className="expandable">
      {card}
      <button className="drill" aria-label={'展开 ' + s.id + ' 子任务'} onClick={() => expand(s.id)}>
        <Network/>{s.tasks?.length} 项
      </button>
    </div>
  }
  return <div className="shell" onKeyDown={e => {
    if (e.key === 'Escape') {
      if (sidebar && matchMedia('(max-width: 980px)').matches) setSidebar(false)
      else setDetails(false)
    }
  }}>
    {review && saved && projectId && <Suspense fallback={<span role="status">加载验收中心…</span>}><ReviewCenter project={projectId} plan={plan} initial={review}
      rows={threads.rows} saved={saved} close={() => showReview(undefined)}/></Suspense>}
    {parent && <TaskGraph stage={parent} inherited={states.get(parent.id)!.waitingFor} close={() => setExpanded(undefined)}/>}
    {sidebar && <><button aria-label="收起菜单" className="shade menu" onClick={closeMenu}/>
      <nav>
        <div className="brand"><span><Layers/></span>Agent Atlas<button className="compact" aria-label="关闭菜单" onClick={closeMenu}><X/></button></div>
        <button className={!filter ? 'chosen' : ''} onClick={reset}><MapIcon/>全部里程碑<small>{stages.length}</small></button>
        {projectId && <button className="reviewEntry" onClick={() => openReview()}><ClipboardCheck/>验收中心<small>{pendingStages.length}</small></button>}
        <h3>按状态筛选</h3>
        {statuses.map(status => <button key={status} className={filter === status ? 'chosen' : ''} onClick={() => {
          setFilter(filter === status ? undefined : status); closeMenu()
        }}><StatusIcon status={status}/>{labels[status]}<small>{count(status)}</small></button>)}
        <h3>当前工作</h3>
        {stages.filter(s => ['in_progress','blocked','needs_review','rework'].includes(state(s))).map(s =>
          <button key={s.id} onClick={() => select(s.id)}><StatusIcon status={state(s)}/>{s.title}</button>)}
        {projectId && <><h3>T3 对话 · 只读</h3><MainThread threads={threads}/></>}
        {projectId && <ThreadOverview rows={threads.rows.filter(row => !row.past && (row.stage === null || states.has(row.stage)))} select={select}/>}
        {threads.rows.filter(row => row.stage !== null && states.has(row.stage)).map(row =>
          <button key={JSON.stringify([row.stage,row.threadId])} title={row.info?.title} onClick={() => row.stage !== null && select(row.stage)}>
            <Activity/>{row.stage}<small>{runtime(row)}</small>
          </button>)}
        <footer><FileText/>roadmap.yaml</footer>
      </nav></>}
    <div className="workspace">
      <header><button aria-label="切换菜单" onClick={() => setSidebar(!sidebar)}><PanelLeft/></button>
        {controls ?? <><span>{plan.project}</span><ChevronRight/>路线图</>}
        <button aria-label="切换详情" aria-pressed={details} onClick={() => setDetails(!details)}><PanelRight/></button>
      </header>
      <div className="body"><main>
        <h1>开发路线图</h1><p>{plan.goal}</p>
        {stages.filter(s => s.validationIssue).map(s => <button key={s.id} className="notice" onClick={() => select(s.id)}>
          <OctagonAlert/><span>{s.id} · {s.validationIssue}</span><ChevronRight/>
        </button>)}
        <div className="progress">{stages.map(s => <button key={s.id} className={state(s)} title={s.id + ' ' + s.title + ' · ' + labels[state(s)]} aria-label={s.id + ' ' + s.title} onClick={() => select(s.id)}/>)}</div>
        <div className="summary">{statuses.filter(status => count(status) || status === 'ready').map(status =>
          <button key={status} data-tone={status} aria-pressed={filter === status}
            onClick={() => { reset(); setFilter(filter === status ? undefined : status) }}>
            <span><StatusIcon status={status}/>{labels[status]}</span>
            <b>{count(status)}</b>
          </button>)}</div>
        {attention && <button className="notice" onClick={() => { if (projectId && attention !== 'blocked') openReview(stages.find(s => s.status === attention)); else { reset(); setFilter(attention) } }}>
          {attention === 'blocked' ? <OctagonAlert/> : <ClipboardClock/>}
          <span>{count(attention)} {notices[attention]}</span><u>查看</u><ChevronRight/>
        </button>}
        <div className="tools">
          <div className="switch"><button aria-pressed={!graph} onClick={() => setGraph(false)}><List/>列表</button>
          <button aria-pressed={graph} onClick={() => setGraph(true)}><Network/>依赖图</button></div>
          <label><Search/><input type="search" placeholder="搜索里程碑" aria-label="搜索里程碑" value={query} onChange={e => setQuery(e.target.value)}/></label>
        </div>
        {(filter || query) && <button className="clear" onClick={reset}>{filter ? labels[filter] : '搜索结果'} · {visible.length}　清除筛选 <X/></button>}
        <section className={graph ? 'graph' : 'list'}>
          {!visible.length ? <p>没有匹配的里程碑</p> : graph ? <div className="canvas">
          <Connections stages={visible}/>
          {plan.layers.map((layer, i) => {
            const shown: Stage[] = layer.filter(matches)
            return shown.length ? <div className="layer" key={i}>{shown.map(tile)}</div> : null
          })}</div> : <><div className="columns">里程碑<span>状态</span><span>前置阶段</span></div>{visible.map(tile)}</>}
        </section>
        {graph && <small>同层可并行。卡片底部列出直接依赖。</small>}
        <div className="next"><Flag/><div><b>项目下一步</b><p>{plan.next}</p></div></div>
      </main>
      {details && <><button className="shade drawer" aria-label="收起阶段详情" onClick={() => setDetails(false)}/>
      <aside data-tone={state(current)} aria-live="polite" tabIndex={-1}>
        <div className="top"><StatusIcon status={state(current)}/>{current.id}<button aria-label="关闭详情" onClick={() => setDetails(false)}><X/></button></div>
        <h2>{current.title}</h2><p>{current.outcome}</p>
        <div className="status">状态 <StatusIcon status={state(current)}/>{labels[state(current)]}</div>
        {current.validationIssue && <p role="status">{current.validationIssue}</p>}
        {waitingFor.length > 0 && <div className="gate">等待验收 · {waitingFor.join('、')}</div>}
        {state(current) === 'ready' && <div className="gate available">前置依赖已满足，尚未检查资源占用。</div>}
        {current.tasks?.length ? <button className="openGraph" onClick={() => expand(current.id)}><Network/>查看子任务依赖图</button> : null}
        {current.tasks?.length ? <details key={current.id} className="taskSummary" open>
          <summary>执行清单 · {current.tasks.length} 项</summary>
          {current.tasks.map(task => <div key={task.id} data-tone={tasks.get(task.id)!.status}>
            <StatusIcon status={tasks.get(task.id)!.status}/><small>{task.id}</small>
            <span>{task.title}</span><small>{labels[tasks.get(task.id)!.status]}</small>
          </div>)}
        </details> : null}
        {projectId && <button className="openGraph" onClick={() => openReview(current)}><ClipboardCheck/>{isPending(current) ? '查看成果并验收' : '成果与验收记录'}</button>}
        {projectId && <ThreadPanel key={current.id} stage={current.id} threads={threads}/>}
        <h4><ClipboardCheck/>验收条件</h4>{current.acceptance}
        {current.note && <><h4><Lightbulb/>当前说明</h4>{current.note}</>}
        {(current.evidence || !current.tasks?.length) && <><h4><Files/>证据记录</h4>{current.evidence ?? '尚未记录'}</>}
        <h4><GitBranch/>前置阶段</h4>
        {!current.dependsOn.length && '无'}
        {current.dependsOn.map(id => {
          const parent: Stage = stages.find(s => s.id === id)!
          return <button key={id} data-tone={state(parent)} onClick={() => select(id)}><StatusIcon status={state(parent)}/>{id} {parent.title}<ArrowUpRight/></button>
        })}
      </aside></>}
      </div>
    </div>
  </div>
}
const root: Root = createRoot(document.getElementById('root')!)
function render(text: string): void {
  let plan: Roadmap
  try { plan = readRoadmap(text, 'display') }
  catch (error: unknown) {
    root.render(<main role="alert"><h2>无法读取 .atlas/roadmap.yaml</h2><pre>{String(error)}</pre></main>)
    return
  }
  root.render(<Board plan={plan}/>)
}
if (import.meta.env.DEV) {
  root.render(<Projects renderBoard={(plan, controls, projectId, saved) => <Board saved={saved} projectId={projectId} plan={plan} controls={controls}/>}/>)
} else {
  const files: Record<string, string> = import.meta.glob('../.atlas/roadmap.yaml', {
    query: '?raw', import: 'default', eager: true
  })
  render(files['../.atlas/roadmap.yaml'] ?? '')
}
