import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dependencyLayers, readRoadmap, type Task } from '../src/roadmap.ts'

test('仓库路线图可读取', () => {
  assert.ok(readRoadmap(readFileSync('.atlas/roadmap.yaml', 'utf8')).layers.length)
})
function item(id: string, dependsOn: string[] = [], status: Task['status'] = 'planned') {
  return { id, title: id, dependsOn, status, outcome: '交付', acceptance: '验收' }
}
function read(...stages: unknown[]) {
  return readRoadmap(JSON.stringify({ project: 'Atlas', goal: '目标', next: '试用', stages }))
}
test('按依赖分层，允许乱序和并行', () => {
  const plan = read(item('C',['A','B']), item('A'), item('B'))
  assert.deepEqual(plan.layers.map(layer => layer.map(s => s.id)), [['A','B'],['C']])
})
test('定位错误阶段', () => {
  assert.throws(() => read(item('A'),item('A')), /重复阶段 A/)
  assert.throws(() => read(item('A',['X'])), /不存在的阶段 X/)
  assert.throws(() => read(item('A',['B']),item('B',['A'])), /循环依赖/)
  assert.throws(() => read(item('A',[],'validated')), /缺少验收证据/)
  assert.throws(() => read(item('A',[],'blocked')), /缺少说明/)
})
test('清单不增加里程碑数，检查重复编号和验收证据', () => {
  const task = { id:'P1.1', title:'整理案例', status:'planned' }
  const stage = { ...item('P1'), tasks:[task] }
  assert.equal(read(stage).stages.length, 1)
  assert.deepEqual(read(stage).layers[0][0].tasks, [task])
  assert.throws(() => read({ ...stage, tasks:[task,task] }), /重复子任务 P1.1/)
  assert.throws(() => read({ ...stage, tasks:[{ ...task, status:'validated' }] }), /缺少验收证据/)
})
test('子任务按阶段内依赖分层并拒绝循环和跨阶段引用', () => {
  const tasks = [item('join',['a','b']), item('a',['start']), item('start'), item('b',['start'])]
  assert.deepEqual(dependencyLayers(tasks).map(layer => layer.map(t => t.id)), [['start'],['a','b'],['join']])
  const parent = item('P1')
  assert.throws(() => read({ ...parent, tasks:[{id:'a',title:'A',status:'planned',dependsOn:['P1']}] }), /不存在的阶段 P1/)
  assert.throws(() => read({ ...parent, tasks:['a','b'].map(id => ({
    id, title:id, status:'planned', dependsOn:[id === 'a' ? 'b' : 'a']
  })) }), /循环依赖/)
})
test('外部验收缺少字段或前置记录时仍可审阅，不传播通过状态', () => {
  const source: string = JSON.stringify({project:'Atlas',goal:'目标',next:'下一步',stages:[
    {...item('P8',['P7'],'validated'),evidence:'复盘'},
    {...item('P7',['P6'],'validated'),note:'A 通过',artifacts:[{type:'markdown',path:'P7.md',title:'验收'}]},
    item('P6',[],'implemented')
  ]})
  const view = readRoadmap(source,'display')
  assert.deepEqual(view.stages.map(s=>s.status),['needs_review','needs_review','implemented'])
  assert.match(view.layers[1][0].validationIssue ?? '',/evidence.*P6/)
  assert.equal(view.stages[1].note,'A 通过')
  assert.equal(view.stages[1].artifacts?.length,1)
  assert.throws(()=>readRoadmap(source),/前置阶段/)
})
