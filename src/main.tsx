import { ResearchPage, useResearch } from './research-page.tsx'
import { lazy, Suspense } from 'react'
import { StreamMenu, Overview, Handoffs } from './streams.tsx'
import { isPending, shortId, streamOf, stageStates, taskStates } from './roadmap.ts'
import { useThreads, MainThread, ThreadPanel, ThreadOverview, runtime } from './threads.tsx'
import { Projects } from './projects.tsx'
import { useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MapIcon, Network, List, Search, PanelLeft, PanelRight, X, LockKeyhole, CirclePlay, BadgeCheck, PackageCheck, OctagonAlert, ClipboardClock, Activity, ClipboardCheck, Lightbulb, Files, ArrowUpRight, Flag, FileText, Layers, ChevronRight, GitBranch, type LucideIcon } from 'lucide-react'
import '@fontsource-variable/inter'
import { type Readiness, type DisplayStatus, type Task, readRoadmap, type Roadmap, type Stage } from './roadmap.ts'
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
const TaskPage = lazy(() => import('./task-page.tsx'))

function researchRoute(project?:string):string | undefined {
  const params = new URLSearchParams(location.hash.slice(1))
  return params.get('project')===project ? params.get('research') ?? undefined : undefined
}

function taskRoute(project?:string):string | undefined {
  const params:URLSearchParams = new URLSearchParams(location.hash.slice(1))
  return params.get('project') === (project ?? 'atlas') ? params.get('tasks') ?? undefined : undefined
}
function Board({ plan, controls, projectId, saved }: { plan: Roadmap, controls?: ReactElement, projectId?:string, saved?:(text:string) => void }): ReactElement {
  const [review, showReview] = useState<string>()
  const [scope,setScope] = useState(() => plan.streams ? researchRoute(projectId) ?? streamOf(taskRoute(projectId) ?? '') : '')
  const line = plan.streams?.find(s => s.id === scope)
  const [research,setResearch] = useState(()=>researchRoute(projectId))
  const stream:string | undefined = plan.streams ? line?.id : 'main'
  const work = useResearch(projectId,stream)
  function openResearch(graph:boolean):void {
    if (!projectId || !stream) return
    origin.current = {y:window.scrollY,x:graphSection.current?.scrollLeft ?? 0,focus:null}
    history.pushState({atlasTask:true},'','#'+new URLSearchParams({project:projectId,research:stream,view:graph?'graph':'list'}))
    setResearch(stream)
    window.scrollTo(0,0)
  }
  const overview:boolean = !!plan.streams && !line && scope !== '*'
  const globalGraph:boolean = !!plan.streams && scope === '*'
  const belongs = (s:Stage):boolean => !line || streamOf(s.id) === line.id
  const label = (id:string):string => line && streamOf(id) === scope ? shortId(id) : id
  const pendingStages: Stage[] = plan.stages.filter(s => belongs(s) && isPending(s))
  function openReview(stage?: Stage): void {
    showReview((stage ?? pendingStages[0] ?? plan.stages.find(belongs)!).id)
    closeMenu()
  }
  const threads = useThreads(projectId,line?.id,!!plan.streams)
  const [expanded, setExpanded] = useState<string | undefined>(() => taskRoute(projectId))
  const origin = useRef<{y:number, x:number, focus:HTMLElement|null}>({y:0,x:0,focus:null})
  const graphSection = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    function onHistory():void {
      const task:string | undefined = taskRoute(projectId)
      const target = researchRoute(projectId)
      setResearch(target)
      if (target && plan.streams) setScope(target)
      setExpanded(task)
      if (!task && !target) requestAnimationFrame(() => {
        window.scrollTo(0,origin.current.y)
        if (graphSection.current) graphSection.current.scrollLeft = origin.current.x
        origin.current.focus?.focus({preventScroll:true})
      })
    }
    window.addEventListener('popstate',onHistory)
    return () => window.removeEventListener('popstate',onHistory)
  },[projectId])
  function back():void {
    if (history.state?.atlasTask) history.back()
    else {
      history.replaceState(null,'',location.pathname + location.search)
      setResearch(undefined)
      setExpanded(undefined)
    }
  }
  const parent: Stage | undefined = plan.stages.find(s => s.id === expanded && s.tasks?.length)
  const pending = useRef<number | undefined>(undefined)
  useLayoutEffect(() => () => clearTimeout(pending.current), [])
  function expand(id: string): void {
    clearTimeout(pending.current)
    setSelection(id)
    origin.current = {y:window.scrollY,x:graphSection.current?.scrollLeft ?? 0,
      focus:document.activeElement instanceof HTMLElement ? document.activeElement : null}
    history.pushState({atlasTask:true},'', '#' + new URLSearchParams({project:projectId ?? 'atlas',tasks:id}))
    setExpanded(id)
    window.scrollTo(0,0)
  }
  const [selection, setSelection] = useState<string | undefined>(expanded)
  const [filter, setFilter] = useState<Status>()
  const [query, setQuery] = useState('')
  const [graph, setGraph] = useState(!!expanded)
  const [sidebar, setSidebar] = useState(!matchMedia('(max-width: 980px)').matches)
  const [details, setDetails] = useState(!matchMedia('(max-width: 760px)').matches)
  const stages: Stage[] = plan.layers.flat().filter(belongs)
  const states: Map<string, Readiness> = stageStates(plan)
  const current: Stage = stages.find(s => s.id === selection)
    ?? stages.find(s => s.status === 'in_progress') ?? stages.find(s => states.get(s.id)?.status === 'ready') ?? stages[0]

  const state = (item: Stage): Status => states.get(item.id)!.status
  const waitingFor: string[] = states.get(current.id)!.waitingFor
  const tasks = taskStates(plan,current,waitingFor)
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
  const [targetTask,setTargetTask] = useState<string>()
  const focused = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (targetTask && focused.current) {
      const list = focused.current.closest('details')
      if (list) list.open = true
      focused.current.scrollIntoView({block:'nearest'})
    }
  },[selection,targetTask,scope,details])
  function go(next:string,id?:string,task?:string):void {
    setTargetTask(task)
    clearTimeout(pending.current)
    reset()
    setScope(next)
    setSelection(id)
    setGraph(next === '*')
    setDetails(!!id || (!matchMedia('(max-width: 760px)').matches && next !== '*'))
    window.scrollTo(0,0)
  }
  function select(id: string): void {
    setTargetTask(undefined)
    if (plan.streams && !line) { go(streamOf(id),id); return }
    if (line && streamOf(id) !== scope) { go(streamOf(id),id); return }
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
    const canExpand: boolean = !globalGraph && graph && !!s.tasks?.length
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
      <StatusIcon status={state(s)}/><span className="id">{globalGraph ? shortId(s.id) : label(s.id)}</span><strong>{globalGraph && <span className="scopeBadge">{plan.streams?.find(entry => entry.id === streamOf(s.id))?.name}</span>}{s.title}{linked.length > 0 && <span className="runtime">{linked.map(runtime).join(' · ')} · T3</span>}</strong>
      <small>{labels[state(s)]}</small><span className="parents" data-waiting={state(s) === 'waiting'}>{(state(s) === 'waiting' ? states.get(s.id)!.waitingFor : s.dependsOn).map(label).join(' · ') || '—'}</span>
    </button>
    if (!canExpand) return card
    return <div key={s.id} className="expandable">
      {card}
      <button className="drill" aria-label={'展开 ' + s.id + ' 子任务'} onClick={() => expand(s.id)}>
        <Network/>{s.tasks?.length} 项
      </button>
    </div>
  }
  useLayoutEffect(() => {
    if (!parent && !research) return
    function escape(event:KeyboardEvent):void {
      if (event.key === 'Escape' && !(event.target instanceof HTMLInputElement)) back()
    }
    window.addEventListener('keydown',escape)
    return () => window.removeEventListener('keydown',escape)
  },[parent,research])
  return <>
    {parent && <Suspense fallback={<p>正在布局子任务…</p>}>
      <TaskPage projectId={projectId} stage={parent} plan={plan} inherited={states.get(parent.id)!.waitingFor} labels={labels} back={back}/>
    </Suspense>}
    {research && projectId && (work?.tasks ?
      <ResearchPage plan={plan} project={projectId} stream={research} tasks={work.tasks} labels={labels} back={back}
        initialGraph={new URLSearchParams(location.hash.slice(1)).get('view')==='graph'}/> :
      <div className="researchTop"><button onClick={back}>返回里程碑</button>{work?.error ?? (work ? '未配置研发任务' : '加载研发任务…')}</div>)}
    <div className="shell" hidden={!!parent || !!research} onKeyDown={e => {
    if (e.key === 'Escape') {
      if (sidebar && matchMedia('(max-width: 980px)').matches) setSidebar(false)
      else setDetails(false)
    }
  }}>
    {review && saved && projectId && <Suspense fallback={<span role="status">加载验收中心…</span>}><ReviewCenter project={projectId} plan={plan} initial={review}
      scope={line?.id} rows={threads.all} saved={saved} close={() => showReview(undefined)}/></Suspense>}
    {sidebar && <><button aria-label="收起菜单" className="shade menu" onClick={closeMenu}/>
      <nav>
        <div className="brand"><span><Layers/></span>Agent Atlas<button className="compact" aria-label="关闭菜单" onClick={closeMenu}><X/></button></div>
        {plan.streams && <StreamMenu plan={plan} scope={scope} go={go}/>}
        {!overview && <button className={!filter ? 'chosen' : ''} onClick={reset}><MapIcon/>全部里程碑<small>{stages.length}</small></button>}
        {projectId && <button className="reviewEntry" onClick={() => openReview()}><ClipboardCheck/>验收中心<small>{pendingStages.length}</small></button>}
        {!overview && <><h3>按状态筛选</h3>
        {statuses.map(status => <button key={status} className={filter === status ? 'chosen' : ''} onClick={() => {
          setFilter(filter === status ? undefined : status); closeMenu()
        }}><StatusIcon status={status}/>{labels[status]}<small>{count(status)}</small></button>)}
        <h3>当前工作</h3>
        {stages.filter(s => ['in_progress','blocked','needs_review','rework'].includes(state(s))).map(s =>
          <button key={s.id} onClick={() => select(s.id)}><StatusIcon status={state(s)}/>{s.title}</button>)}</>}
        {projectId && <><h3>T3 对话 · 只读</h3>{(!plan.streams || line) && <MainThread key={scope} threads={threads}/>}</>}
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
        {!overview && !globalGraph && <button aria-label="切换详情" aria-pressed={details} onClick={() => setDetails(!details)}><PanelRight/></button>}
      </header>
      <div className="body"><main>
        {plan.streams && <div className="streamNav">
          <button aria-pressed={overview} onClick={() => go('')}>项目总览</button>
          {plan.streams.map(entry => <button key={entry.id} aria-pressed={line === entry} onClick={() => go(entry.id)}>{entry.name}</button>)}
          <button aria-pressed={globalGraph} onClick={() => go('*')}>全局依赖图</button>
        </div>}
        {overview ? <Overview plan={plan} go={go} rows={threads.all} review={openReview}/> : <>
        <h1>{line?.name ?? (globalGraph ? '全局依赖图' : '开发路线图')}</h1><p>{line?.goal ?? plan.goal}</p>
        {work?.error && <p role="alert">研发任务读取失败 · {work.error}</p>}
        {work?.tasks && <div className="researchEntry"><b>验收里程碑 · {stages.length}</b>
          <button onClick={()=>openResearch(false)}><List/>研发任务 · {work.tasks.length}</button>
          <button onClick={()=>openResearch(true)}><Network/>研发依赖图</button></div>}
        {globalGraph && <Handoffs plan={plan} go={go}/>}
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
        <section ref={graphSection} className={graph ? 'graph' : 'list'}>
          {!visible.length ? <p>没有匹配的里程碑</p> : graph ? <div className="canvas">
          <Connections stages={visible}/>
          {plan.layers.map((layer, i) => {
            const shown: Stage[] = layer.filter(s => belongs(s) && matches(s))
            return shown.length ? <div className="layer" key={i}>{shown.map(tile)}</div> : null
          })}</div> : <><div className="columns">里程碑<span>状态</span><span>前置阶段</span></div>{visible.map(tile)}</>}
        </section>
        {graph && <small>{globalGraph ? '实线表示验收依赖，虚线表示参考。点击里程碑进入对应工作线。' : '同层可并行。卡片底部列出直接依赖。'}</small>}
        {!globalGraph && <div className="next"><Flag/><div><b>{line ? '工作线下一步' : '项目下一步'}</b><p>{line?.next ?? plan.next}</p></div></div>}
        </>}
      </main>
      {details && !overview && !globalGraph && <><button className="shade drawer" aria-label="收起阶段详情" onClick={() => setDetails(false)}/>
      <aside data-tone={state(current)} aria-live="polite" tabIndex={-1}>
        <div className="top"><StatusIcon status={state(current)}/>{label(current.id)}<button aria-label="关闭详情" onClick={() => setDetails(false)}><X/></button></div>
        <h2>{current.title}</h2><p>{current.outcome}</p>
        <div className="status">状态 <StatusIcon status={state(current)}/>{labels[state(current)]}</div>
        {current.validationIssue && <p role="status">{current.validationIssue}</p>}
        {waitingFor.length > 0 && <div className="gate">等待验收 · {waitingFor.map(label).join('、')}</div>}
        {state(current) === 'ready' && <div className="gate available">前置依赖已满足，尚未检查资源占用。</div>}
        {current.tasks?.length ? <button className="openGraph" onClick={() => expand(current.id)}><Network/>查看子任务依赖图</button> : null}
        {current.tasks?.length ? <details key={current.id} className="taskSummary" open>
          <summary>执行清单 · {current.tasks.length} 项</summary>
          {current.tasks.map(task => <div key={task.id} ref={task.id === targetTask ? focused : undefined} className={task.id === targetTask ? 'targetTask' : ''} title={tasks.get(task.id)!.waitingFor.join(" · ")} data-tone={tasks.get(task.id)!.status}>
            <StatusIcon status={tasks.get(task.id)!.status}/><small>{task.id}</small>
            <span>{task.title}</span><small>{labels[tasks.get(task.id)!.status]}</small>
          </div>)}
        </details> : null}
        {projectId && <button className="openGraph" onClick={() => openReview(current)}><ClipboardCheck/>{isPending(current) ? '查看成果并验收' : '成果与验收记录'}</button>}
        {projectId && <ThreadPanel key={'thread:'+current.id} stage={current.id} threads={threads}/>}
        <h4><ClipboardCheck/>验收条件</h4>{current.acceptance}
        {current.note && <><h4><Lightbulb/>当前说明</h4>{current.note}</>}
        {(current.evidence || !current.tasks?.length) && <><h4><Files/>证据记录</h4>{current.evidence ?? '尚未记录'}</>}
        <Handoffs plan={plan} go={go} focus={current.id}/>
        <h4><GitBranch/>前置阶段</h4>
        {!current.dependsOn.length && '无'}
        {current.dependsOn.map(id => {
          const parent: Stage = plan.stages.find(s => s.id === id)!
          return <button key={id} data-tone={state(parent)} onClick={() => select(id)}><StatusIcon status={state(parent)}/>{label(id)} {parent.title}<ArrowUpRight/></button>
        })}
      </aside></>}
      </div>
    </div>
  </div></>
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
