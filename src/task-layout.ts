import { Graph, layout, type Point } from '@dagrejs/dagre'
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

export function layoutTasks(tasks:Task[], horizontal:boolean) {
  const graph = new Graph().setGraph({rankdir:horizontal ? 'LR' : 'TB',ranksep:64,nodesep:24,edgesep:14})
  // Internal keys keep arbitrary task IDs out of the graph library's namespace.
  const keys:Map<string,string> = new Map(tasks.map((task,i) => [task.id,String(i)]))
  for (const key of keys.values()) graph.setNode(key,{...card})
  for (const task of tasks) {
    for (const id of task.dependsOn ?? []) {
      const from:string | undefined = keys.get(id)
      if (from !== undefined) graph.setEdge(from,keys.get(task.id)!,{})
    }
  }
  layout(graph)
  const nodes = tasks.map(task => {
    const point:Point = graph.node(keys.get(task.id)!)
    return {task,position:{x:point.x-card.width/2,y:point.y-card.height/2}}
  })
  const edges = graph.edges().map(edge => {
    const points:Point[] = graph.edge(edge).points
    return {source:tasks[Number(edge.v)].id,target:tasks[Number(edge.w)].id,
      path:points.map((p,i) => (i ? 'L' : 'M')+p.x+','+p.y).join(' ')}
  })
  return {nodes,edges}
}
