import type { ResearchTask } from './research.ts'
import { useLayoutEffect, useEffect, useRef, useState, type ReactElement } from 'react'
import { ReactFlow, ReactFlowProvider, Background, BaseEdge, MarkerType, Position,
  useReactFlow, type EdgeProps, type Edge, type Node } from '@xyflow/react'
import { ArrowLeft, ArrowRightLeft, ArrowUpDown, ExternalLink, Maximize, Minus, Plus, Search, X } from 'lucide-react'
import ELK, { type ElkPoint } from 'elkjs/lib/elk-api.js'
import workerUrl from 'elkjs/lib/elk-worker.min.js?url'
import { adjacent, card, layoutTasks } from './task-layout.ts'
import { readiness, shortId, streamOf, taskStates, type DisplayStatus, type Roadmap, type Stage, type Task } from './roadmap.ts'
import '@xyflow/react/dist/style.css'
import './task-page.css'

type Props = {
  research?:{tasks:ResearchTask[],colors:Map<string,string>,cross:boolean,selected:string,clear:()=>void}
  projectId?:string, plan: Roadmap, stage:Stage, inherited:string[], back:()=>void,
  labels:Record<DisplayStatus,string>
}
const engine = new ELK({workerUrl,algorithms:['layered']})
type Layout = Awaited<ReturnType<typeof layoutTasks>>
type Route = Edge<{path:string,junctions:ElkPoint[]},'route'>
const edgeTypes = { route:({data,style,markerEnd}:EdgeProps<Route>) =>
  <><BaseEdge path={data!.path} style={style} markerEnd={markerEnd}/>
    {data!.junctions.map((p,i) => <circle key={i} cx={p.x} cy={p.y} r={4} fill={style?.stroke}/>)}</> }

function Canvas({research,projectId,plan,stage,inherited,back,labels}:Props):ReactElement {
  const tasks:Task[] = stage.tasks!
  const all:Task[] = research?.tasks ?? tasks
  const meta = new Map(research?.tasks.map(t=>[t.id,t]))
  const states = research ? readiness(all) : taskStates(plan,stage,inherited)
  const [horizontal,setHorizontal] = useState(true)
  const [selected,select] = useState(research?.selected ?? '')
  const [details,showDetails] = useState(!!research?.selected)
  const [focus,setFocus] = useState(false)
  const [query,search] = useState('')
  const current = tasks.find(t => t.id === selected)
  const extra = meta.get(selected)
  const upstream:Task[] = all.filter(t => current?.dependsOn?.includes(t.id))
  const downstream:Task[] = all.filter(t => t.dependsOn?.includes(selected))
  const evidence:string = current?.evidence ?? ''
  const documentLink:string | undefined = projectId && /^[^\n]+\.md$/i.test(evidence) &&
    !evidence.startsWith('/') && !evidence.split('/').includes('..')
    ? '#' + new URLSearchParams({project:projectId,doc:evidence}) : undefined
  const related = adjacent(tasks,selected)
  const matches:Task[] = tasks.filter(t => (t.id+' '+t.title).toLowerCase().includes(query.trim().toLowerCase()))
  const [zoom,setZoom] = useState(1)
  const viewport = useRef<HTMLDivElement>(null)
  const {getViewport,setViewport,setCenter,zoomIn,zoomOut,zoomTo} = useReactFlow()
  const visible:Task[] = focus && current ? tasks.filter(t => related.has(t.id)) : tasks
  const key:string = JSON.stringify([horizontal,visible.map(t => [t.id,t.title,t.dependsOn])])
  const [layout,setLayout] = useState<{key:string,graph:Layout}>()
  const [error,setError] = useState('')
  useEffect(() => {
    let active:boolean = true
    setError('')
    layoutTasks(engine,visible,horizontal).then(graph => {
      if (active) setLayout({key,graph})
    }).catch(cause => {if (active) setError(String(cause))})
    return () => { active = false }
  },[key])
  const pendingLocation = useRef(research?.selected ?? '')
  const graph = layout?.key === key ? layout.graph : undefined
  function fit():void {
    const area = viewport.current
    if (!area || !area.clientWidth || !area.clientHeight) return
    if (!graph) return
    const {width,height} = graph
    const scale:number = Math.min(1.1,(area.clientWidth-36)/width,(area.clientHeight-36)/height)
    void setViewport({x:(area.clientWidth-width*scale)/2,y:(area.clientHeight-height*scale)/2,zoom:scale})
  }
  useLayoutEffect(() => {
    if (!graph) return
    window.addEventListener('resize',fit)
    return () => window.removeEventListener('resize',fit)
  },[graph,setViewport])
  function locate(id:string):void {
    select(id)
    const node = graph?.nodes.find(n => n.task.id === id)
    if (!node) { pendingLocation.current=id; setFocus(false); research?.clear(); return }
    void setCenter(node.position.x+card.width/2,node.position.y+card.height/2,{zoom:1.1,duration:220})
  }
  useLayoutEffect(() => {
    if (!details || !viewport.current) return
    const node = graph?.nodes.find(n => n.task.id === selected)
    if (!node) return
    const view = getViewport()
    const bottom:number = view.y+(node.position.y+card.height)*view.zoom
    const overflow:number = bottom-viewport.current.clientHeight+10
    if (overflow > 0 && node.position.y*view.zoom+view.y >= overflow) {
      void setViewport({...view,y:view.y-overflow})
    }
  },[details,selected])
  function inspect(id:string):void { select(id); showDetails(true) }
  function reset():void { showDetails(false); select(''); setFocus(false); search(''); fit() }
  const nodes:Node[] = (graph?.nodes ?? []).map(({task,position}) => {
    const tone:DisplayStatus = states.get(task.id)!.status
    const branch = meta.get(task.id)
    const color = branch && research?.colors.get(branch.group)
    const dim:boolean = (!!current && !related.has(task.id)) || (!!query && !matches.some(t=>t.id===task.id))
    return {id:task.id,position,width:card.width,height:card.height,
      targetPosition:horizontal ? Position.Left : Position.Top,sourcePosition:horizontal ? Position.Right : Position.Bottom,
      className:'taskNode'+(dim?' mutedNode':'')+(task.id===selected?' pickedNode':''),
      ariaLabel:task.id+' '+task.title+' '+labels[tone],
      data:{label:<div className="taskFace" style={color ? {borderColor:color,backgroundColor:color+"10",backgroundImage:"none"} : undefined} data-tone={tone} title={task.id+' · '+task.title+' · 双击查看详情'}>
        <div><b style={{color}}>{task.id}{branch && zoom>=0.65 ? " · "+branch.priority : ""}</b><span>{labels[tone]}</span></div><strong>{task.title}</strong>
      </div>}}
  })
  const edges:Route[] = (graph?.edges ?? []).map(({source,target,path,junctions},i) => {
    const active:boolean = source===current?.id || target===current?.id
    const crossing:boolean = !!research?.cross && meta.get(source)?.group!==meta.get(target)?.group
    const color:string = active ? (target===selected ? '#2263dc' : '#8a45ca') : current ? '#e0e7f0' : crossing ? '#bf5812' : '#96a8bf'
    return {className:crossing?'crossEdge':'',id:String(i),source,target,type:'route',data:{path,junctions},zIndex:active?2:0,
      style:{stroke:color,strokeWidth:active?2:crossing?1.7:1},
      markerEnd:{type:MarkerType.ArrowClosed,color,width:13,height:13}}
  })
  const line = plan.streams?.find(s => s.id === streamOf(stage.id))
  return <div className="taskPage" aria-label="子任务依赖图">
    {!research && <div className="taskHeading">
      <button autoFocus onClick={back} aria-label="返回路线图"><ArrowLeft/>返回</button>
      <div><small>{plan.project} / {line && line.name+' / '}{shortId(stage.id)} · {tasks.length} 项子任务</small>
        <h1>{stage.title}</h1></div>
    </div>}
    <div className="graphTools">
      <form onSubmit={e => {
        e.preventDefault()
        const hit = matches.find(t => t.id.toLowerCase()===query.trim().toLowerCase()) ?? matches[0]
        if (query.trim() && hit) { setFocus(false); locate(hit.id); search('') }
      }}>
        <Search/><input type="search" placeholder="查找编号或任务" aria-label="查找子任务" value={query}
          onChange={e=>{search(e.target.value);setFocus(false)}}/>
        {query && <small>{matches.length} 项</small>}
        <button disabled={!query.trim() || !matches.length} type="submit">定位</button>
      </form>
      <button onClick={()=>setHorizontal(!horizontal)}>{horizontal?<ArrowUpDown/>:<ArrowRightLeft/>}{horizontal?'纵向布局':'横向布局'}</button>
      <button aria-pressed={focus} disabled={!current} onClick={()=>setFocus(!focus)}>{focus?'显示全部':'只看相邻'}</button>
      <div className="zoomTools">
        <button aria-label="缩小" onClick={()=>zoomOut()}><Minus/></button>
        <button title="恢复到 100%" onClick={()=>zoomTo(1)}>{Math.round(zoom*100)}%</button>
        <button aria-label="放大" onClick={()=>zoomIn()}><Plus/></button>
        <button onClick={reset}><Maximize/>适应全图</button>
      </div>
    </div>
    <div onKeyDownCapture={event=>{
      if (!(event.target instanceof HTMLElement) || !['Enter',' '].includes(event.key)) return
      const id:string | undefined = event.target.closest<HTMLElement>('.taskNode')?.dataset.id
      if (id) { event.preventDefault(); event.stopPropagation(); inspect(id) }
    }} ref={viewport} className={'taskViewport'+(zoom<0.33?' compactNodes tinyNodes':zoom<0.65?' compactNodes':'')}>
      {error ? <p role="alert">依赖图布局失败 · {error}</p> : !graph ? <p role="status">正在排列任务…</p> : <ReactFlow nodes={nodes} edges={edges} edgeTypes={edgeTypes} onInit={()=>{
        const target:string = pendingLocation.current
        pendingLocation.current = ''
        if (target && graph.nodes.some(n=>n.task.id===target)) locate(target)
        else fit()
      }} onMove={(_,view)=>setZoom(view.zoom)}
        minZoom={0.04} maxZoom={2.5} nodesDraggable={false} nodesConnectable={false} edgesFocusable={false}
        onNodeClick={(_,node)=>select(node.id)} onNodeDoubleClick={(_,node)=>inspect(node.id)}
        onPaneClick={()=>{showDetails(false);select('');setFocus(false)}} zoomOnDoubleClick={false} deleteKeyCode={null}>
        <Background color="#d3ddec" gap={22} size={1.3}/>
      </ReactFlow>}
    </div>
    <div className={'taskFooter'+(details && current ? ' expandedFooter' : '')}>
      {current ? <>
        <b>{current.id} · {current.title}</b>
        <span className={states.get(current.id)!.status}>{labels[states.get(current.id)!.status]}</span>
        {!details && <>
          <span className="upstream">前置 {upstream.map(t=>t.id).join('、') || '无'}</span>
          <span className="downstream">后续 {downstream.map(t=>t.id).join('、') || '无'}</span>
        </>}
        <button className="detailToggle" aria-expanded={details} onClick={()=>showDetails(!details)}>{details ? '收起详情' : '查看详情'}</button>
        <button aria-label="取消选择" onClick={reset}><X/></button>
        {details && <div className="taskBrief">
          <div><b className="upstream">前置 · {upstream.length}</b>
            {upstream.map(t=><button key={t.id} onClick={()=>locate(t.id)}>{t.id}　{t.title}</button>)}</div>
          <div><b className="downstream">后续 · {downstream.length}</b>
            {downstream.map(t=><button key={t.id} onClick={()=>locate(t.id)}>{t.id}　{t.title}</button>)}</div>
          <div><b>待验收的依赖</b>
            <p>{states.get(current.id)!.waitingFor.join('、') || '无'}</p>
            {extra && <><b>{extra.priority} · {extra.progress} · {extra.milestones.join('、')}</b><p>{extra.acceptance}</p>
              <a href={'#'+new URLSearchParams({project:projectId!,doc:extra.source})} target="_blank" rel="noreferrer">分支文档 ↗</a></>}
            <b>任务证据</b>
            {documentLink ? <a href={documentLink} target="_blank" rel="noreferrer">{evidence} <ExternalLink/></a>
              : <p>{evidence || '暂无记录'}</p>}
          </div>
        </div>}
      </> : <><span>拖动画布平移 · 滚轮或双指缩放 · 单击高亮依赖 · 双击展开详情</span>
        <small>{research ? (research.cross ? '橙线表示跨分支依赖 · ' : '') : '阶段验收　'}{stage.acceptance}</small></>}
    </div>
  </div>
}

export default function TaskPage(props:Props):ReactElement {
  return <ReactFlowProvider><Canvas {...props}/></ReactFlowProvider>
}
