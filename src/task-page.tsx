import { useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { ReactFlow, ReactFlowProvider, Background, BaseEdge, MarkerType, Position,
  useReactFlow, type EdgeProps, type Edge, type Node } from '@xyflow/react'
import { ArrowLeft, ArrowRightLeft, ArrowUpDown, Maximize, Minus, Plus, Search, X } from 'lucide-react'
import { adjacent, card, layoutTasks } from './task-layout.ts'
import { shortId, streamOf, taskStates, type DisplayStatus, type Roadmap, type Stage, type Task } from './roadmap.ts'
import '@xyflow/react/dist/style.css'
import './task-page.css'

type Props = {
  plan: Roadmap, stage:Stage, inherited:string[], back:()=>void,
  labels:Record<DisplayStatus,string>
}
type Route = Edge<{path:string},'route'>
const edgeTypes = { route:({data,style,markerEnd}:EdgeProps<Route>) =>
  <BaseEdge path={data!.path} style={style} markerEnd={markerEnd}/> }

function Canvas({plan,stage,inherited,back,labels}:Props):ReactElement {
  const tasks:Task[] = stage.tasks!
  const states = taskStates(plan,stage,inherited)
  const [horizontal,setHorizontal] = useState(true)
  const [selected,select] = useState('')
  const [focus,setFocus] = useState(false)
  const [query,search] = useState('')
  const current = tasks.find(t => t.id === selected)
  const related = adjacent(tasks,selected)
  const matches:Task[] = tasks.filter(t => (t.id+' '+t.title).toLowerCase().includes(query.trim().toLowerCase()))
  const [zoom,setZoom] = useState(1)
  const viewport = useRef<HTMLDivElement>(null)
  const {setViewport,setCenter,zoomIn,zoomOut,zoomTo} = useReactFlow()
  const visible:Task[] = focus && current ? tasks.filter(t => related.has(t.id)) : tasks
  const key:string = JSON.stringify(visible.map(t => [t.id,t.title,t.dependsOn]))
  const graph = useMemo(() => layoutTasks(visible,horizontal),[key,horizontal])
  function fit():void {
    const area = viewport.current
    if (!area || !area.clientWidth || !area.clientHeight) return
    const width:number = Math.max(...graph.nodes.map(n=>n.position.x))+card.width
    const height:number = Math.max(...graph.nodes.map(n=>n.position.y))+card.height
    const scale:number = Math.min(1.1,(area.clientWidth-36)/width,(area.clientHeight-36)/height)
    void setViewport({x:(area.clientWidth-width*scale)/2,y:(area.clientHeight-height*scale)/2,zoom:scale})
  }
  useLayoutEffect(() => {
    const frame:number = requestAnimationFrame(fit)
    window.addEventListener('resize',fit)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize',fit) }
  },[graph,setViewport])
  function locate(id:string):void {
    select(id)
    const node = graph.nodes.find(n => n.task.id === id)
    if (!node) { setFocus(false); return }
    void setCenter(node.position.x+card.width/2,node.position.y+card.height/2,{zoom:1.1,duration:220})
  }
  function reset():void { select(''); setFocus(false); search(''); fit() }
  const nodes:Node[] = graph.nodes.map(({task,position}) => {
    const tone:DisplayStatus = states.get(task.id)!.status
    const dim:boolean = (!!current && !related.has(task.id)) || (!!query && !matches.some(t=>t.id===task.id))
    return {id:task.id,position,width:card.width,height:card.height,
      targetPosition:horizontal ? Position.Left : Position.Top,sourcePosition:horizontal ? Position.Right : Position.Bottom,
      className:'taskNode'+(dim?' mutedNode':'')+(task.id===selected?' pickedNode':''),
      ariaLabel:task.id+' '+task.title+' '+labels[tone],
      data:{label:<div className="taskFace" data-tone={tone} title={task.id+' · '+task.title}>
        <div><b>{task.id}</b><span>{labels[tone]}</span></div><strong>{task.title}</strong>
      </div>}}
  })
  const edges:Route[] = graph.edges.map(({source,target,path},i) => {
    const active:boolean = source===selected || target===selected
    const color:string = active ? (target===selected ? '#2263dc' : '#8a45ca') : '#96a8bf'
    return {id:String(i),source,target,type:'route',data:{path},zIndex:active?2:0,
      style:{stroke:color,strokeWidth:active?2:1,opacity:current&&!active?0.15:1},
      markerEnd:{type:MarkerType.ArrowClosed,color,width:13,height:13}}
  })
  const line = plan.streams?.find(s => s.id === streamOf(stage.id))
  return <div className="taskPage" aria-label="子任务依赖图">
    <div className="taskHeading">
      <button autoFocus onClick={back} aria-label="返回路线图"><ArrowLeft/>返回</button>
      <div><small>{plan.project} / {line && line.name+' / '}{shortId(stage.id)} · {tasks.length} 项子任务</small>
        <h1>{stage.title}</h1></div>
    </div>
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
      if (id) { event.preventDefault(); event.stopPropagation(); locate(id) }
    }} ref={viewport} className={'taskViewport'+(zoom<0.33?' compactNodes tinyNodes':zoom<0.65?' compactNodes':'')}>
      <ReactFlow nodes={nodes} edges={edges} edgeTypes={edgeTypes} onInit={fit} onMove={(_,view)=>setZoom(view.zoom)}
        minZoom={0.04} maxZoom={2.5} nodesDraggable={false} nodesConnectable={false} edgesFocusable={false}
        onNodeClick={(_,node)=>select(node.id)} onNodeDoubleClick={(_,node)=>locate(node.id)}
        onPaneClick={()=>{select('');setFocus(false)}} zoomOnDoubleClick={false} deleteKeyCode={null}>
        <Background color="#d3ddec" gap={22} size={1.3}/>
      </ReactFlow>
    </div>
    <div className="taskFooter">
      {current ? <>
        <b>{current.id} · {current.title}</b>
        <span>等待 {states.get(current.id)!.waitingFor.join('、') || '无'}</span>
        <span className="upstream">前置 {current.dependsOn?.join('、') || '无'}</span>
        <span className="downstream">后续 {tasks.filter(t=>t.dependsOn?.includes(selected)).map(t=>t.id).join('、') || '无'}</span>
        <button aria-label="取消选择" onClick={reset}><X/></button>
      </> : <><span>拖动画布平移 · 滚轮或双指缩放 · 单击查看依赖 · 双击定位</span>
        <small>阶段验收　{stage.acceptance}</small></>}
    </div>
  </div>
}

export default function TaskPage(props:Props):ReactElement {
  return <ReactFlowProvider><Canvas {...props}/></ReactFlowProvider>
}
