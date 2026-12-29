import ELK from 'elkjs/lib/elk.bundled.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adjacent, card, layerGap, layoutTasks } from '../src/task-layout.ts'
import type { Task } from '../src/roadmap.ts'

const engine = new ELK()
function task(id:string, ...dependsOn:string[]):Task {
  return {id, title:id, status:'planned', dependsOn}
}
const tasks:Task[] = [task('E','D'),task('A'),task('B','A'),task('C','A'),task('D','B','C','A'),task('独立')]

test('横向和纵向布局保留跨层路径、汇合节点与独立任务',async ()=>{
  for (const horizontal of [true,false]) {
    const {nodes,edges} = await layoutTasks(engine,tasks,horizontal)
    assert.equal(nodes.length,6)
    assert.equal(edges.length,6)
    for (const node of nodes) {
      for (const other of nodes) {
        if (node === other) continue
        assert.ok(Math.abs(node.position.x-other.position.x) >= card.width ||
          Math.abs(node.position.y-other.position.y) >= card.height)
      }
    }
    for (const edge of edges) {
      const axis = horizontal ? 'x' : 'y'
      const from = nodes.find(n=>n.task.id===edge.source)!
      const to = nodes.find(n=>n.task.id===edge.target)!
      const depth:number = horizontal ? card.width : card.height
      assert.ok(to.position[axis] - from.position[axis] >= depth + layerGap)
      assert.deepEqual(edge.points[0], {
        x:from.position.x+(horizontal ? card.width : card.width/2),
        y:from.position.y+(horizontal ? card.height/2 : card.height)
      })
      assert.deepEqual(edge.points.at(-1), {
        x:to.position.x+(horizontal ? 0 : card.width/2),
        y:to.position.y+(horizontal ? card.height/2 : 0)
      })
      for (const [i,point] of edge.points.entries()) {
        if (!i) continue
        const prev = edge.points[i-1]
        assert.ok(prev.x === point.x || prev.y === point.y)
      }
      assert.match(edge.path,/^M.*L/)
      assert.doesNotMatch(edge.path,/NaN|undefined/)
    }
  }
})

test('聚焦只包含选中节点和直接依赖，排除不可见边',async ()=>{
  const ids = adjacent(tasks,'B')
  assert.deepEqual(ids,new Set(['A','B','D']))
  const graph = await layoutTasks(engine,tasks.filter(t=>ids.has(t.id)),true)
  assert.equal(graph.edges.length,3)
  assert.equal((await layoutTasks(engine,[task('only')],true)).edges.length,0)
})

test('多路分叉与汇合共用卡片中心端口，保留每条依赖',async () => {
  const branches:Task[] = Array.from({length:7},(_,i)=>task('B'+i,'start'))
  for (const direction of [true,false]) {
    const graph = await layoutTasks(engine,[task('start'),...branches,task('end','B0','B1','B2','B3')],direction)
    const outgoing = graph.edges.filter(e=>e.source==='start')
    const incoming = graph.edges.filter(e=>e.target==='end')
    assert.equal(outgoing.length,7)
    assert.equal(incoming.length,4)
    assert.equal(new Set(outgoing.map(e=>JSON.stringify(e.points[0]))).size,1)
    assert.equal(new Set(incoming.map(e=>JSON.stringify(e.points.at(-1)))).size,1)
  }
})
