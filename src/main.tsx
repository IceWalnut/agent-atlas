import { Projects } from './projects.tsx'
import { useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MapIcon, Network, List, Search, PanelLeft, PanelRight, X, CalendarDays, BadgeCheck, PackageCheck, OctagonAlert, ClipboardClock, Activity, ClipboardCheck, Lightbulb, Files, ArrowUpRight, Flag, FileText, Layers, ChevronRight, GitBranch, type LucideIcon } from 'lucide-react'
import '@fontsource-variable/inter'
import { readRoadmap, type Roadmap, type Stage } from './roadmap.ts'
import './style.css'

type Status = Stage['status']
const labels: Record<Status, string> = {
  planned: '已计划', in_progress: '进行中', implemented: '已实现',
  validated: '已验证', blocked: '受阻', needs_review: '待评审'
}
const icons: Record<Status, LucideIcon> = {
  planned: CalendarDays, in_progress: Activity, implemented: PackageCheck,
  validated: BadgeCheck, blocked: OctagonAlert, needs_review: ClipboardClock
}
function StatusIcon({ status }: { status: Status }): ReactElement {
  const Icon: LucideIcon = icons[status]
  return <Icon className={status} aria-label={labels[status]}/>
}
function Connections({ stages }: { stages: Stage[] }): ReactElement {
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
        for (const id of stage.dependsOn) {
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
    <marker id="arrow" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#a1a8b5"/></marker>
  </defs>{paths.map((d, i) => <path key={i} d={d} stroke="#a1a8b5" strokeWidth="1.3" fill="none" markerEnd="url(#arrow)"/>)}</svg>
}
function Board({ plan, controls }: { plan: Roadmap, controls?: ReactElement }): ReactElement {
  const [selection, setSelection] = useState<string>()
  const [filter, setFilter] = useState<Status>()
  const [query, setQuery] = useState('')
  const [graph, setGraph] = useState(false)
  const [sidebar, setSidebar] = useState(!matchMedia('(max-width: 980px)').matches)
  const [details, setDetails] = useState(!matchMedia('(max-width: 760px)').matches)
  const stages: Stage[] = plan.layers.flat()
  const current: Stage = stages.find(s => s.id === selection)
    ?? stages.find(s => s.status === 'in_progress') ?? stages[0]
  const statuses: Status[] = ['in_progress','implemented','validated','planned','needs_review','blocked']
  const count = (status: Status): number => stages.filter(s => s.status === status).length
  const matches = (s: Stage): boolean => (!filter || s.status === filter)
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
    return <button className="tile" data-tone={s.status} key={s.id} aria-pressed={s === current && details} onClick={() => select(s.id)}>
      <StatusIcon status={s.status}/><span className="id">{s.id}</span><strong>{s.title}</strong>
      <small>{labels[s.status]}</small><span className="parents">{s.dependsOn.join(' · ') || '—'}</span>
    </button>
  }
  return <div className="shell" onKeyDown={e => {
    if (e.key === 'Escape') {
      if (sidebar && matchMedia('(max-width: 980px)').matches) setSidebar(false)
      else setDetails(false)
    }
  }}>
    {sidebar && <><button aria-label="收起菜单" className="shade menu" onClick={closeMenu}/>
      <nav>
        <div className="brand"><span><Layers/></span>Agent Atlas<button className="compact" aria-label="关闭菜单" onClick={closeMenu}><X/></button></div>
        <button className={!filter ? 'chosen' : ''} onClick={reset}><MapIcon/>全部里程碑<small>{stages.length}</small></button>
        <h3>按状态筛选</h3>
        {statuses.map(status => <button key={status} className={filter === status ? 'chosen' : ''} onClick={() => {
          setFilter(filter === status ? undefined : status); closeMenu()
        }}><StatusIcon status={status}/>{labels[status]}<small>{count(status)}</small></button>)}
        <h3>当前工作</h3>
        {stages.filter(s => ['in_progress','blocked','needs_review'].includes(s.status)).map(s =>
          <button key={s.id} onClick={() => select(s.id)}><StatusIcon status={s.status}/>{s.title}</button>)}
        <footer><FileText/>roadmap.yaml</footer>
      </nav></>}
    <div className="workspace">
      <header><button aria-label="切换菜单" onClick={() => setSidebar(!sidebar)}><PanelLeft/></button>
        {controls ?? <><span>{plan.project}</span><ChevronRight/>路线图</>}
        <button aria-label="切换详情" aria-pressed={details} onClick={() => setDetails(!details)}><PanelRight/></button>
      </header>
      <div className="body"><main>
        <h1>开发路线图</h1><p>{plan.goal}</p>
        <div className="progress">{stages.map(s => <button key={s.id} className={s.status} title={s.id + ' ' + s.title + ' · ' + labels[s.status]} aria-label={s.id + ' ' + s.title} onClick={() => select(s.id)}/>)}</div>
        <div className="summary">{statuses.filter(status => count(status) || status === 'validated').map(status =>
          <button key={status} data-tone={status} aria-pressed={filter === status}
            onClick={() => { reset(); setFilter(filter === status ? undefined : status) }}>
            <span><StatusIcon status={status}/>{labels[status]}</span>
            <b>{count(status)}</b>
          </button>)}</div>
        {attention && <button className="notice" onClick={() => { reset(); setFilter(attention) }}>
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
      <aside data-tone={current.status} aria-live="polite" tabIndex={-1}>
        <div className="top"><StatusIcon status={current.status}/>{current.id}<button aria-label="关闭详情" onClick={() => setDetails(false)}><X/></button></div>
        <h2>{current.title}</h2><p>{current.outcome}</p>
        <div className="status">状态 <StatusIcon status={current.status}/>{labels[current.status]}</div>
        <h4><ClipboardCheck/>验收条件</h4>{current.acceptance}
        {current.note && <><h4><Lightbulb/>当前说明</h4>{current.note}</>}
        <h4><Files/>证据记录</h4>{current.evidence ?? '尚未记录'}
        <h4><GitBranch/>前置阶段</h4>
        {!current.dependsOn.length && '无'}
        {current.dependsOn.map(id => {
          const parent: Stage = stages.find(s => s.id === id)!
          return <button key={id} data-tone={parent.status} onClick={() => select(id)}><StatusIcon status={parent.status}/>{id} {parent.title}<ArrowUpRight/></button>
        })}
      </aside></>}
      </div>
    </div>
  </div>
}
const root: Root = createRoot(document.getElementById('root')!)
function render(text: string): void {
  let plan: Roadmap
  try { plan = readRoadmap(text) }
  catch (error: unknown) {
    root.render(<main role="alert"><h2>无法读取 .atlas/roadmap.yaml</h2><pre>{String(error)}</pre></main>)
    return
  }
  root.render(<Board plan={plan}/>)
}
if (import.meta.env.DEV) {
  root.render(<Projects renderBoard={(plan, controls) => <Board plan={plan} controls={controls}/>}/>)
} else {
  const files: Record<string, string> = import.meta.glob('../.atlas/roadmap.yaml', {
    query: '?raw', import: 'default', eager: true
  })
  render(files['../.atlas/roadmap.yaml'] ?? '')
}
