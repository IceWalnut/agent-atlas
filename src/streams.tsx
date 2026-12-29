import type { ReactElement } from 'react'
import { ArrowRight, Boxes, ClipboardCheck, GitBranch, LayoutGrid, Network } from 'lucide-react'
import { isPending, streamOf, shortId, type Roadmap, type Stage } from './roadmap.ts'
import type { Connection } from './thread-types.ts'
import { runtime } from './threads.tsx'
import './streams.css'

type Actions = {plan:Roadmap, go:(scope:string,id?:string,task?:string)=>void}
export function StreamMenu({plan,go,scope}:Actions & {scope:string}):ReactElement {
  return <>
    <button className={scope === '' ? 'chosen' : ''} onClick={() => go('')}><LayoutGrid/>项目总览</button>
    <button className={scope === '*' ? 'chosen' : ''} onClick={() => go('*')}><Network/>全局依赖图</button>
    <h3>工作线</h3>
    {plan.streams?.map(stream => <button key={stream.id} className={'lineNav '+(scope === stream.id ? 'chosen' : '')}
      onClick={() => go(stream.id)}><Boxes/>{stream.name}</button>)}
  </>
}

export function Handoffs({plan,go,focus}:Actions & {focus?:string}):ReactElement | null {
  const links = plan.links?.filter(link => !focus || link.from === focus || link.to === focus)
  if (!links?.length) return null
  function end(id:string,task?:string):ReactElement {
    const stream = plan.streams?.find(line => line.id === streamOf(id))
    const stage = plan.stages.find(s => s.id === id)!
    return <button onClick={() => go(streamOf(id),id,task)}>
      <small>{stream?.name} · {task ?? shortId(id)}</small>
      {stage.tasks?.find(t => t.id === task)?.title ?? stage.title}
    </button>
  }
  return <div className="handoffs">
    <h4><GitBranch/>跨线交接</h4>
    {links.map((link,i) => {
      const done:boolean = plan.stages.some(s => s.id === link.from && s.status === 'validated')
      return <div className="handoff" key={i}>
        {end(link.from,link.fromTask)}
        <div className={link.kind}><small>{link.kind === 'soft' ? '参考 · 不阻塞' : done ? '前置已验收' : '等待交付'}</small>
          <div><ArrowRight/></div>{link.title}</div>
        {end(link.to,link.toTask)}
      </div>
    })}
  </div>
}

export function Overview({plan,rows,go,review}:Actions & {rows:Connection[],review:(stage?:Stage)=>void}):ReactElement {
  const pending:Stage[] = plan.stages.filter(isPending)
  return <div className="overview">
    <div className="overviewHead"><h1>{plan.project}</h1>
      <button onClick={() => review()}><ClipboardCheck/>全部待验收 · {pending.length}</button>
    </div>
    <p>{plan.goal}</p>
    <div className="streamCards">{plan.streams?.map(stream => {
      const stages:Stage[] = plan.stages.filter(stage => streamOf(stage.id) === stream.id)
      const main = rows.find(r => r.stage === null && !r.past && (r.stream ?? 'main') === stream.id)
      const current = stages.find(s => s.status === 'in_progress') ?? stages.find(s => s.status === 'needs_review')
      return <button key={stream.id} className="streamCard" onClick={() => go(stream.id)}>
        <small>{stream.owner ?? stream.id}　·　{stages.filter(s=>s.status==='validated').length} / {stages.length} 已验证</small>
        <strong>{stream.name}<ArrowRight/></strong>
        <span>{current ? shortId(current.id)+' · '+current.title : stream.goal}</span>
        <span className="streamNext">{stream.next}</span>
        <small>{main ? (main.info?.title ?? main.bookmark?.title ?? '主对话')+' · '+runtime(main) : '未关联主对话'}</small>
      </button>
    })}</div>
    <Handoffs plan={plan} go={go}/>
    <h4><ClipboardCheck/>需要关注</h4>
    {plan.stages.filter(s => ['needs_review','blocked','rework'].includes(s.status)).map(stage =>
      <button className="attentionRow" key={stage.id} onClick={() => stage.status === 'needs_review' ? review(stage) : go(streamOf(stage.id),stage.id)}>
        <b>{stage.status === 'blocked' ? '受阻' : stage.status === 'rework' ? '返工' : '待评审'}</b>
        <span>{plan.streams?.find(entry => entry.id === streamOf(stage.id))?.name} · {shortId(stage.id)} · {stage.title}
          {stage.note && <small>{stage.note}</small>}</span><ArrowRight/>
      </button>)}
    <button className="openQueue" onClick={() => review()}>查看所有交付与验收记录 →</button>
  </div>
}
