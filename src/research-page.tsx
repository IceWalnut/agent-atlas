import { lazy, Suspense, useEffect, useState, type ReactElement } from 'react'
import { ArrowLeft, ExternalLink, GitBranch, List, Network } from 'lucide-react'
import { z } from 'zod'
import { request } from './projects.tsx'
import { metrics, researchTask, type ResearchTask } from './research.ts'
import { readiness, type DisplayStatus, type Roadmap } from './roadmap.ts'
import './research.css'

const TaskPage = lazy(()=>import('./task-page.tsx'))
const palette:string[] = ['#235cca','#8542c4','#00796c','#b65216','#b03670','#4c649a']

export function useResearch(project:string|undefined,stream:string|undefined) {
  const url:string = project && stream ? '?' + new URLSearchParams({id:project,research:stream}) : ''
  const [result,setResult] = useState<{url:string,tasks?:ResearchTask[]|null,error?:string}>()
  useEffect(()=>{
    if (!url) return
    const controller:AbortController = new AbortController()
    let timer:number
    async function load():Promise<void> {
      try {
        const tasks = await request(z.array(researchTask).nullable(),url,{signal:controller.signal})
        if (!controller.signal.aborted) setResult(prev=>prev?.url===url && JSON.stringify(prev.tasks)===JSON.stringify(tasks) ? prev : {url,tasks})
      } catch (error) {
        if (!controller.signal.aborted) setResult({url,error:String(error)})
      } finally {
        if (!controller.signal.aborted) timer=window.setTimeout(load,5000)
      }
    }
    void load()
    return ()=>{controller.abort();clearTimeout(timer)}
  },[url])
  return result?.url===url ? result : undefined
}

export function ResearchPage({plan,project,stream,tasks,back,labels,initialGraph}:{
  plan:Roadmap,project:string,stream:string,tasks:ResearchTask[],back:()=>void,
  labels:Record<DisplayStatus,string>,initialGraph:boolean
}):ReactElement {
  const [graph,changeView] = useState(initialGraph)
  const [group,branch] = useState('')
  const [priority,rank] = useState('')
  const [milestone,stage] = useState('')
  const [ready,onlyReady] = useState(false)
  const [cross,highlight] = useState(true)
  const [selected,select] = useState('')
  const states = readiness(tasks)
  const info = metrics(tasks)
  const groups = new Map(tasks.map(t=>[t.group,t.branch]))
  const colors = new Map([...groups.keys()].map((id,i)=>[id,palette[i%palette.length]]))
  const byId = new Map(tasks.map(t=>[t.id,t]))
  const filtered = tasks.filter(t=>(!group || t.group===group) && (!priority || t.priority===priority)
    && (!milestone || t.milestones.includes(milestone)) && (!ready || states.get(t.id)?.status==='ready'))
  const name:string = plan.streams?.find(s=>s.id===stream)?.name ?? plan.project
  const doc = (path:string):string => '#'+new URLSearchParams({project,doc:path})
  function display(show:boolean,id=''):void {
    select(id)
    changeView(show)
    const params = new URLSearchParams(location.hash.slice(1))
    params.set('view',show?'graph':'list')
    history.replaceState(history.state,'','#'+params)
  }
  function clear():void { branch(''); rank(''); stage(''); onlyReady(false) }
  return <div className="researchPage">
    <div className="researchTop">
      <button onClick={back}><ArrowLeft/>里程碑</button>
      <b>{name} / 研发任务</b>
      <small>{info.branches} 分支 · {info.tasks} 项 · {info.links} 条依赖 · {info.cross} 条跨分支</small>
      <div className="switch">
        <button aria-pressed={!graph} onClick={()=>display(false)}><List/>列表</button>
        <button aria-pressed={graph} onClick={()=>display(true)}><Network/>依赖图</button>
      </div>
    </div>
    <div className="researchFilters">
      <select aria-label="研发分支" value={group} onChange={e=>branch(e.target.value)}>
        <option value="">全部分支</option>
        {[...groups].map(([id,title])=><option key={id} value={id}>{id} · {title}</option>)}
      </select>
      <select aria-label="优先级" value={priority} onChange={e=>rank(e.target.value)}>
        <option value="">全部优先级</option>{['P0','P1','P2'].map(v=><option key={v}>{v}</option>)}
      </select>
      <select aria-label="关联里程碑" value={milestone} onChange={e=>stage(e.target.value)}>
        <option value="">全部验收阶段</option>{[...new Set(tasks.flatMap(t=>t.milestones))].sort().map(v=><option key={v}>{v}</option>)}
      </select>
      <button aria-pressed={ready} onClick={()=>onlyReady(!ready)}>可开始 · {tasks.filter(t=>states.get(t.id)?.status==='ready').length}</button>
      <button aria-pressed={cross} onClick={()=>highlight(!cross)}><GitBranch/>跨分支高亮</button>
      <small>显示 {filtered.length} / {info.tasks}</small>
      {graph && <small>节点按分支着色{cross && ' · 橙线跨分支'}</small>}
      {filtered.length!==tasks.length && <button onClick={clear}>重置</button>}
    </div>
    {!filtered.length ? <p>当前筛选下没有任务。</p> : graph ?
      <Suspense fallback={<p>排列中…</p>}><TaskPage projectId={project} plan={plan} labels={labels} back={back} inherited={[]}
        research={{tasks,colors,cross,selected,clear}} stage={{id:stream+'/research',title:name,status:'planned',outcome:'',acceptance:'筛选只改变显示范围，前置条件仍按全图计算。',dependsOn:[],tasks:filtered}}/>
      </Suspense> :
      <div className="researchList">
        {[...groups].map(([id,title])=>{
          const rows = filtered.filter(t=>t.group===id)
          if (!rows.length) return null
          return <details open key={id} className="branch">
            <summary><b style={{color:colors.get(id)}}>{id}　{title}</b> <small>{rows.length} 项</small></summary>
            {rows.map(t=>{
              const state = states.get(t.id)!
              return <details className="researchRow" key={t.id}>
                <summary><b style={{color:colors.get(id)}}>{t.id}</b><span>{t.title}</span><small>{t.priority}</small>
                  <span className={state.status}>{t.status==='planned' ? labels[state.status] : t.progress}{t.status==='planned' && t.progress!=='待办' && <small> · {t.progress}</small>}</span>
                  <span>{t.dependsOn.map(src=><small key={src} className={cross && byId.get(src)?.group!==id?'crossRef':''}>{src} </small>)}</span>
                </summary>
                <div><b>验收标准</b>　{t.acceptance}
                  <p>关联阶段　{t.milestones.join('、') || '未关联'}　·　等待前置　{state.waitingFor.join('、') || '无'}</p>
                  <div className="taskLinks"><button onClick={()=>{clear();display(true,t.id)}}>在全图中定位</button>
                    <a href={doc(t.source)} target="_blank" rel="noreferrer">分支文档 <ExternalLink/></a>
                    {t.evidence && <a href={doc(t.evidence)} target="_blank" rel="noreferrer">证据 <ExternalLink/></a>}
                  </div>
                </div>
              </details>
            })}
          </details>
        })}
      </div>}
  </div>
}
