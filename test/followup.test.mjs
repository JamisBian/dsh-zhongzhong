// 复诊守方：效不更方 / 原方微调 / 慎换方 的判定与工具流程。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply } from '../lib/index.js'
import { normalizeCase } from '../lib/engine/case.js'
import { resolveFormula } from '../lib/data/index.js'
import {
  decideFollowup,
  followupQuestions,
  applyFollowupAnswers,
  assessState,
  modificationConflicts,
  followupMarkdown
} from '../lib/engine/followup.js'

/** 最小宿主：只注册工具，提供一个可脚本化的提问服务。 */
function makeHost(script = [], { withQuestions = true } = {}) {
  const registered = new Map()
  const asked = []
  let index = 0
  const ctx = {
    effect(run) {
      return run() ?? (() => {})
    },
    tools: {
      register(definition) {
        registered.set(definition.name, definition)
        return () => registered.delete(definition.name)
      }
    },
    systemPrompt: {
      section() {
        return () => {}
      }
    },
    get(service) {
      return this[service]
    },
    ...(withQuestions
      ? {
          userQuestions: {
            async ask(request) {
              asked.push(request)
              const answer = script[index++]
              if (answer === undefined) throw Object.assign(new Error('no scripted answer'), { code: 'ASK_CANCELLED' })
              return { answers: answer }
            }
          }
        }
      : {})
  }
  apply(ctx)
  return { ctx, registered, asked }
}

async function runTool(host, toolName, args) {
  const definition = host.registered.get(toolName)
  assert.ok(definition !== undefined, `工具未注册：${toolName}`)
  const exec = { callId: 'call-1', signal: new AbortController().signal, arguments: args }
  const value = await definition.execute(args, exec)
  const text = definition.output.render(args, value).map((block) => block.text).join('\n')
  return { value, text }
}

const guiCase = () =>
  normalizeCase({
    chief: '感冒',
    symptoms: ['fever', 'aversion_wind', 'headache'],
    pulse: ['pulse_floating_forceful'],
    tongue: ['coat_thin_white']
  })

test('效不更方：有效 + 轻微副作用 → 守方，不换方', () => {
  const result = decideFollowup({
    caseData: guiCase(),
    formula: resolveFormula('桂枝汤'),
    days: 2,
    effect: '明显好转',
    sideEffect: '轻微',
    detail: []
  })
  assert.equal(result.status, 'continue')
  assert.equal(result.label, '守方（效不更方）')
  assert.equal(result.remaining, 1)
  assert.match(result.message, /效不更方/)
  const text = followupMarkdown(result)
  assert.match(text, /守方/)
  assert.match(text, /服满 3 天/)
  assert.match(text, /不要自行加量/)
})

test('1–2 天无变化：药力未及，先守方观察到疗程满', () => {
  const result = decideFollowup({
    caseData: guiCase(),
    formula: resolveFormula('桂枝汤'),
    days: 2,
    effect: '无变化',
    sideEffect: '轻微',
    detail: []
  })
  assert.equal(result.status, 'continue')
  assert.match(result.label, /药力未及/)
})

test('疗程满仍无变化：才进入换方，并先评估现状', () => {
  const caseData = normalizeCase({
    symptoms: ['fever', 'dry_mouth', 'hard_stool'],
    tongue: ['tongue_red'],
    pulse: ['pulse_rapid']
  })
  const result = decideFollowup({
    caseData,
    formula: resolveFormula('桂枝汤'),
    days: 3,
    effect: '无变化',
    sideEffect: '轻微',
    detail: []
  })
  assert.equal(result.status, 'switch')
  assert.equal(result.state.level, 'caution')
  assert.ok(result.state.risks.some((risk) => risk.text.includes('辛温')))
  const text = followupMarkdown(result)
  assert.match(text, /换方前先评估现状/)
  assert.match(text, /不得直接沿用原方/)
})

test('中等副作用：只加减一两味，不动整体架构', () => {
  const result = decideFollowup({
    caseData: guiCase(),
    formula: resolveFormula('桂枝汤'),
    days: 2,
    effect: '明显好转',
    sideEffect: '中等',
    detail: ['胃脘不适/恶心']
  })
  assert.equal(result.status, 'adjust')
  assert.equal(result.adjustment.matched[0], '胃脘不适')
  // 桂枝汤已含生姜，建议里不应重复加生姜
  assert.ok(result.adjustment.add.every((item) => item.herb !== '生姜'))
  const text = followupMarkdown(result)
  assert.match(text, /只动 1–2 味/)
  assert.match(text, /君药与整体架构不动/)
})

test('严重副作用 / 病情加重 / 可疑过敏 → 停药，不换方掩盖', () => {
  for (const input of [
    { effect: '明显好转', sideEffect: '严重', detail: [] },
    { effect: '加重', sideEffect: '轻微', detail: [] },
    { effect: '明显好转', sideEffect: '中等', detail: ['皮疹/瘙痒'] }
  ]) {
    const result = decideFollowup({ caseData: guiCase(), formula: resolveFormula('桂枝汤'), days: 1, ...input })
    assert.equal(result.status, 'stop', JSON.stringify(input))
    assert.match(result.message, /停药/)
  }
})

test('换方前评估：活血方后见出血，给出硬风险提示', () => {
  const caseData = normalizeCase({ symptoms: ['bleeding', 'lower_abdomen'], context: [] })
  const state = assessState(caseData, resolveFormula('桃核承气汤'))
  assert.equal(state.level, 'block')
  assert.ok(state.risks.some((risk) => risk.text.includes('活血')))
})

test('守方加减最多两味，且不与十八反冲突', () => {
  assert.match(modificationConflicts(resolveFormula('真武汤'), ['加半夏 9g']), /十八反/)
  assert.equal(modificationConflicts(resolveFormula('桂枝汤'), ['加陈皮 6g']), undefined)
})

test('提问映射：天数/疗效/副作用/具体表现能回填', () => {
  const state = applyFollowupAnswers(
    {},
    [
      { id: 'fu_days', selected: ['2 天'] },
      { id: 'fu_effect', selected: ['略有好转'] },
      { id: 'fu_side', selected: ['中等（影响生活但能坚持）'] },
      { id: 'fu_detail', selected: ['腹泻/大便稀', '说不清/其他'] }
    ]
  )
  assert.deepEqual(state, { days: 2, effect: '略有好转', sideEffect: '中等', detail: ['腹泻/大便稀'] })
})

test('工具：缺信息先弹四问，回来后结论为守方', async () => {
  const host = makeHost([
    [
      { id: 'fu_days', selected: ['2 天'] },
      { id: 'fu_effect', selected: ['明显好转'] },
      { id: 'fu_side', selected: ['轻微（能忍）'] },
      { id: 'fu_usage', selected: ['完全按处方说明服用'] }
    ]
  ])
  const { value } = await runTool(host, 'zhongzhong_followup', { case: guiCase(), formula: '桂枝汤' })
  assert.equal(host.asked.length, 1)
  assert.deepEqual(host.asked[0].questions.map((q) => q.id), ['fu_days', 'fu_effect', 'fu_side', 'fu_usage'])
  assert.equal(value.status, 'continue')
  assert.equal(value.label, '守方（效不更方）')
  // 守方不重新出方，处方继续有效
  assert.equal(value.sheet, undefined)
})

test('工具：中等副作用带 modifications → 出「守方加减」处方笺', async () => {
  const host = makeHost([])
  const { value } = await runTool(host, 'zhongzhong_followup', {
    case: guiCase(),
    formula: '桂枝汤',
    days: 2,
    effect: '明显好转',
    side_effect: '中等',
    side_effect_detail: ['胃脘不适/恶心'],
    adherence: '按说明',
    modifications: ['加陈皮 6g']
  })
  assert.equal(value.status, 'adjust')
  assert.ok(value.sheet !== undefined)
  assert.match(value.sheet.title, /守方加减/)
  assert.deepEqual(value.sheet.additions, ['加陈皮 6g'])
  assert.match(value.markdown, /处方笺（守方加减）/)
})

test('工具：加减超过两味、或触犯十八反，直接拒绝出方', async () => {
  const tooMany = await runTool(makeHost([]), 'zhongzhong_followup', {
    case: guiCase(),
    formula: '桂枝汤',
    days: 2,
    effect: '明显好转',
    side_effect: '中等',
    side_effect_detail: ['胃脘不适/恶心'],
    adherence: '按说明',
    modifications: ['加陈皮 6g', '加茯苓 12g', '加白术 12g']
  })
  assert.equal(tooMany.value.sheet, undefined)
  assert.match(tooMany.value.message, /最多 2 味/)

  const conflict = await runTool(makeHost([]), 'zhongzhong_followup', {
    case: guiCase(),
    formula: '真武汤',
    days: 2,
    effect: '明显好转',
    side_effect: '中等',
    side_effect_detail: ['胃脘不适/恶心'],
    adherence: '按说明',
    modifications: ['加半夏 9g']
  })
  assert.equal(conflict.value.sheet, undefined)
  assert.match(conflict.value.message, /十八反/)
})

test('工具：没有提问界面时返回 manual 与问题清单', async () => {
  const host = makeHost([], { withQuestions: false })
  const { value } = await runTool(host, 'zhongzhong_followup', { case: guiCase(), formula: '桂枝汤' })
  assert.equal(value.status, 'manual')
  assert.equal(value.questions.length, 4)
  assert.match(value.message, /ask_user_question/)
})

test('工具：不复诊也能直接给结论；7 天疗程可用', async () => {
  const host = makeHost([])
  const { value } = await runTool(host, 'zhongzhong_followup', {
    case: guiCase(),
    formula: '桂枝汤',
    days: 3,
    course: 7,
    effect: '略有好转',
    side_effect: '轻微',
    side_effect_detail: [],
    adherence: '按说明'
  })
  assert.equal(value.status, 'continue')
  assert.equal(value.course, 7)
  assert.match(value.message, /7 天/)
})

test('复诊问题：只问缺的那几项', () => {
  const onlySide = followupQuestions(['side', 'detail'])
  assert.deepEqual(onlySide.map((q) => q.id), ['fu_side', 'fu_detail'])
  assert.ok(followupQuestions(['effect']).every((q) => q.options.length > 0))
})

test('疗程已满仍有效：继续守方，不因疗程满而换方', () => {
  const result = decideFollowup({
    caseData: guiCase(),
    formula: resolveFormula('桂枝汤'),
    days: 4,
    course: 3,
    effect: '明显好转',
    sideEffect: '轻微',
    detail: []
  })
  assert.equal(result.status, 'continue')
  assert.equal(result.fullCourse, true)
  assert.match(result.message, /已满仍有效/)
  assert.doesNotMatch(followupMarkdown(result), /服满 3 天（3 剂）后复诊/)
})

test('严重副作用：停药但不停在停药，转入下一轮问诊', () => {
  const result = decideFollowup({
    caseData: guiCase(),
    formula: resolveFormula('桂枝汤'),
    days: 2,
    effect: '明显好转',
    sideEffect: '严重',
    detail: []
  })
  assert.equal(result.status, 'stop')
  assert.equal(result.reconsult, true)
  assert.equal(result.next_stage, 'revisit')
  assert.match(result.message, /下一轮问诊/)
  assert.match(result.message, /revisit/)
  assert.match(followupMarkdown(result), /下一轮问诊/)
})

test('工具：严重副作用已采集的表现并入病历，并指向 revisit', async () => {
  const host = makeHost([])
  const { value } = await runTool(host, 'zhongzhong_followup', {
    case: guiCase(),
    formula: '桂枝汤',
    days: 2,
    effect: '明显好转',
    side_effect: '严重',
    side_effect_detail: ['腹泻/大便稀'],
    adherence: '按说明'
  })
  assert.equal(value.status, 'stop')
  assert.equal(value.reconsult, true)
  assert.equal(value.next_stage, 'revisit')
  assert.ok(value.case.symptoms.includes('diarrhea'))
  assert.match(value.message, /zhongzhong_consult\(\{ stage: "revisit", case \}\)/)
})

test('复诊问诊：只问新出现/变化，不重复基本资料与既往症状', async () => {
  const prior = normalizeCase({
    patient: { name: '张三', age: 35, sex: '男' },
    chief: '感冒后头痛发热',
    symptoms: ['headache', 'fever'],
    tongue: ['tongue_pink'],
    pulse: ['pulse_float'],
    vitals: { tempC: 37.8 },
    askedQuestions: ['intake', 'sym_cold_heat', 'signs']
  })
  const host = makeHost([
    [
      { id: 'rv_worse', selected: ['头痛'] },
      { id: 'rv_new', selected: ['腹泻'], custom: '口苦' },
      { id: 'rv_signs', selected: ['舌象有变化'] }
    ],
    [{ id: 'tongue', selected: ['舌红'] }]
  ])
  const { value } = await runTool(host, 'zhongzhong_consult', { stage: 'revisit', case: prior })
  assert.equal(value.status, 'ok')
  assert.equal(host.asked.length, 2)

  const first = host.asked[0].questions
  assert.deepEqual(first.map((q) => q.id), ['rv_worse', 'rv_new', 'rv_signs'])
  // 不重问一般资料、既往症状组
  assert.ok(first.every((q) => !['name', 'age', 'sex', 'chief', 'duration', 'context'].includes(q.id)))
  assert.ok(first.every((q) => !q.id.startsWith('sym_')))
  // 既往阳性症状只用于问「是否加重」，新症状选项里排除已采集的阳性项
  assert.ok(first.find((q) => q.id === 'rv_worse').options.some((o) => o.label === '头痛'))
  const newOptions = first.find((q) => q.id === 'rv_new').options.map((o) => o.label)
  assert.ok(newOptions.includes('腹泻'))
  assert.ok(!newOptions.includes('头痛'))
  assert.ok(!newOptions.includes('发热'))
  // 只有说「有变化」的舌象才重答；没变化的不重问
  assert.deepEqual(host.asked[1].questions.map((q) => q.id), ['tongue'])

  assert.equal(value.case.patient.name, '张三')
  assert.ok(value.case.worsened.includes('headache'))
  assert.ok(value.case.symptoms.includes('diarrhea'))
  assert.ok(value.case.symptoms.includes('bitter_mouth'))
  assert.deepEqual(value.case.tongue, ['tongue_red'])
  assert.equal(value.case.vitals.tempC, 37.8)

  // 同一病历再进复诊问诊：问过的题不再问
  const again = await runTool(host, 'zhongzhong_consult', { stage: 'revisit', case: value.case })
  assert.equal(again.value.status, 'ok')
  assert.equal(host.asked.length, 2)
  assert.match(again.value.message, /没有需要补问/)
})

test('复诊问诊：没有提问界面时只返回复诊题清单', async () => {
  const host = makeHost([], { withQuestions: false })
  const prior = normalizeCase({ chief: '头痛', symptoms: ['headache'], tongue: ['tongue_pink'], pulse: ['pulse_float'] })
  const { value } = await runTool(host, 'zhongzhong_consult', { stage: 'revisit', case: prior })
  assert.equal(value.status, 'manual')
  assert.deepEqual(value.questions.map((q) => q.id), ['rv_worse', 'rv_new', 'rv_signs'])
  assert.ok(value.questions.every((q) => q.options.length > 0))
})


test('复诊问题：未按说明的用法选项能回填', () => {
  const state = applyFollowupAnswers(
    {},
    [
      {
        id: 'fu_usage',
        selected: ['剂量或次数与处方不同', '自行加服了其他药物或偏方'],
        custom: '一天喝了两次'
      }
    ]
  )
  assert.equal(state.adherence, '未按说明')
  assert.deepEqual(state.usage, [
    '剂量或次数与处方不同',
    '自行加服了其他药物或偏方',
    '一天喝了两次'
  ])

  const unclear = applyFollowupAnswers({}, [{ id: 'fu_usage', selected: ['记不清/说不清'] }])
  assert.equal(unclear.adherence, '不清楚')
})

test('未按说明服用：先纠正用法，不加减也不换方', () => {
  const result = decideFollowup({
    caseData: guiCase(),
    formula: resolveFormula('桂枝汤'),
    days: 2,
    effect: '明显好转',
    sideEffect: '中等',
    detail: ['胃脘不适/恶心'],
    adherence: '未按说明',
    usage: ['剂量或次数与处方不同']
  })
  assert.equal(result.status, 'usage')
  assert.equal(result.adjustment, undefined)
  assert.equal(result.adherence, '未按说明')
  assert.match(result.message, /纠正用法/)
  assert.ok(result.reasons.some((reason) => reason.includes('不能直接归因')))
  const text = followupMarkdown(result)
  assert.match(text, /先核对用法/)
  assert.match(text, /是否按方/)
})

test('未按说明 + 严重副作用：仍停药进下一轮，并注明可能是用法原因', () => {
  const result = decideFollowup({
    caseData: guiCase(),
    formula: resolveFormula('桂枝汤'),
    days: 2,
    effect: '明显好转',
    sideEffect: '严重',
    detail: ['腹泻/大便稀'],
    adherence: '未按说明',
    usage: ['剂量或次数与处方不同']
  })
  assert.equal(result.status, 'stop')
  assert.equal(result.reconsult, true)
  assert.ok(result.reasons.some((reason) => reason.includes('用法偏差')))
  assert.match(result.message, /本次未按处方说明服用/)
  assert.match(result.message, /下一轮问诊/)
})

test('工具：未按说明服用时不生成加减处方笺', async () => {
  const host = makeHost([])
  const { value } = await runTool(host, 'zhongzhong_followup', {
    case: guiCase(),
    formula: '桂枝汤',
    days: 2,
    effect: '明显好转',
    side_effect: '中等',
    side_effect_detail: ['胃脘不适/恶心'],
    adherence: '未按说明',
    usage: ['剂量或次数与处方不同'],
    modifications: ['加陈皮 6g']
  })
  assert.equal(value.status, 'usage')
  assert.equal(value.sheet, undefined)
  assert.match(value.markdown, /先核对用法/)
})

test('工具：用法未提供时先弹 fu_usage，按说明后才进入加减', async () => {
  const host = makeHost([[{ id: 'fu_usage', selected: ['完全按处方说明服用'] }]])
  const { value } = await runTool(host, 'zhongzhong_followup', {
    case: guiCase(),
    formula: '桂枝汤',
    days: 2,
    effect: '明显好转',
    side_effect: '中等',
    side_effect_detail: ['胃脘不适/恶心'],
    modifications: ['加陈皮 6g']
  })
  assert.equal(host.asked.length, 1)
  assert.deepEqual(host.asked[0].questions.map((q) => q.id), ['fu_usage'])
  assert.equal(value.status, 'adjust')
  assert.ok(value.sheet !== undefined)
})
