import type { ELK, ElkNode, ElkExtendedEdge, ElkPoint, ElkPort } from 'elkjs/lib/elk-api.js'
import type { Task } from './roadmap.ts'

export const card = {width:196,height:86}

export function adjacent(tasks:Task[], id:string):Set<string> {
  const ids:Set<string> = new Set([id])
  for (const task of tasks) {
    if (task.id === id) task.dependsOn?.forEach(parent => ids.add(parent))
    if (task.dependsOn?.includes(id)) ids.add(task.id)
  }
  return ids
}

export const layerGap = 144

export async function layoutTasks(engine:ELK, tasks:Task[], horizontal:boolean) {
  const keys:Map<string,string> = new Map(tasks.map((task,i) => [task.id,'n'+i]))
  const edges:ElkExtendedEdge[] = []
  const children:ElkNode[] = tasks.map((task,i) => {
    const id:string = 'n'+i
    const ports:ElkPort[] = [{
      id:id+'-out', x:horizontal ? card.width : card.width/2, y:horizontal ? card.height/2 : card.height,
      layoutOptions:{'elk.port.side':horizontal ? 'EAST' : 'SOUTH'}
    }]
    for (const parent of new Set(task.dependsOn)) {
      const source:string | undefined = keys.get(parent)
      if (!source) continue
      // Separate routing identities at one physical input keep unrelated source buses apart.
      const input:string = id+'-in-'+source
      ports.push({id:input,x:horizontal ? 0 : card.width/2,y:horizontal ? card.height/2 : 0,
        layoutOptions:{'elk.port.side':horizontal ? 'WEST' : 'NORTH'}})
      edges.push({id:'e'+edges.length,sources:[source+'-out'],targets:[input]})
    }
    return {id,...card,ports,layoutOptions:{'elk.portConstraints':'FIXED_POS'}}
  })
  const result:ElkNode = await engine.layout({
    id:'root',children,edges,layoutOptions:{
      'elk.algorithm':'layered','elk.direction':horizontal ? 'RIGHT' : 'DOWN',
      'elk.edgeRouting':'ORTHOGONAL','elk.spacing.nodeNode':'34',
      'elk.layered.spacing.nodeNodeBetweenLayers':String(layerGap),
      'elk.layered.spacing.edgeNodeBetweenLayers':'28','elk.layered.spacing.edgeEdgeBetweenLayers':'16'
    }
  })
  const nodes = result.children!.map(node => ({
    task:tasks[Number(node.id.slice(1))],position:{x:node.x!,y:node.y!}
  }))
  const routes = (result.edges ?? []).map(edge => {
    const section = edge.sections?.[0]
    if (!section) throw Error('缺少连线路径：'+edge.id)
    const points:ElkPoint[] = [section.startPoint,...section.bendPoints ?? [],section.endPoint]
    const source:string = tasks[Number(edge.sources[0].split('-')[0].slice(1))].id
    const target:string = tasks[Number(edge.targets[0].split('-')[0].slice(1))].id
    return {source,target,points,junctions:edge.junctionPoints ?? [],
      path:points.map((p,i) => (i ? 'L' : 'M')+p.x+','+p.y).join(' ')}
  })
  // Mark only true merges on the final shared segment, never unrelated crossings.
  const furthest:Map<string,number> = new Map()
  const axis = horizontal ? 'x' : 'y'
  for (const route of routes) {
    const start:ElkPoint = route.points[route.points.length-2]
    furthest.set(route.target,Math.min(start[axis],furthest.get(route.target) ?? Infinity))
  }
  for (const route of routes) {
    const bend:ElkPoint = route.points[route.points.length-2]
    if (route.points.length > 2 && bend[axis] > furthest.get(route.target)!) route.junctions.push(bend)
  }
  return {nodes,edges:routes,width:result.width!,height:result.height!}
}
