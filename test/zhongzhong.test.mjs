// 《医学衷中参西录》数据与统一引擎测试
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { FORMULAS, formulaById, resolveFormula, herbWarnings } from '../lib/data/index.js'
import { ALL_ITEMS, SYMPTOMS, resolveId, labelOf } from '../lib/data/symptoms.js'
import { canonicalHerb } from '../lib/data/herbs.js'
import { normalizeCase, redFlags, caseSummary } from '../lib/engine/case.js'
import { rankFormulas, confidence, scoreFormula } from '../lib/engine/match.js'
import { verify, classicEvidence } from '../lib/engine/evidence.js'
import { buildSheet, compositionLines, DOSE_BASIS } from '../lib/engine/prescribe.js'
import { doseOf, doseText } from '../lib/engine/dose.js'
import { FAMILIES, familyInPlay, familyOf } from '../lib/data/families.js'
import { sourceQuestion, concernQuestion } from '../lib/engine/discuss.js'
import { combineCheck } from '../lib/engine/combine.js'
import { questionsFor, applyAnswers, STAGES } from '../lib/questions.js'
import { emptyCase } from '../lib/engine/case.js'
import { apply, name, inject } from '../lib/index.js'

const zzAll = FORMULAS.filter((f) => f.school === 'zhongzhong')
const zzFormulas = zzAll.filter((f) => f.bencao !== true)
const zzBencao = FORMULAS.filter((f) => f.bencao === true)
const jingfang = FORMULAS.filter((f) => f.school !== 'zhongzhong')

/** 造一个假 ctx（与 flow.test.mjs 同形）。 */
function makeHost(script = []) {
  const registered = new Map()
  const asked = []
  const skills = []
  const ctx = {
    tools: { register: (definition) => registered.set(definition.name, definition) },
    systemPrompt: { section: (section) => ctx.sections.push(section) },
    sections: [],
    skills: { register: (definition) => skills.push(definition) },
    effect: (run) => run(),
    userQuestions: {
      async ask(request) {
        asked.push(request)
        const answer = script.shift()
        if (answer === undefined) throw Object.assign(new Error('cancelled'), { code: 'ASK_CANCELLED' })
        return { answers: answer }
      }
    },
    get(service) {
      return this[service]
    }
  }
  return { ctx, registered, asked, skills }
}

async function run(host, toolName, args) {
  const definition = host.registered.get(toolName)
  assert.ok(definition !== undefined, `工具未注册：${toolName}`)
  const value = await definition.execute(args, { callId: 'c1', signal: new AbortController().signal, arguments: args })
  const text = definition.output.render(args, value).map((block) => block.text).join('\n')
  return { value, text }
}

test('数据规模：经方 228 首原样保留，追加张锡纯方与单方', () => {
  assert.equal(jingfang.length, 228, `经方 ${jingfang.length} 首`)
  assert.equal(zzFormulas.length, 174, `张锡纯方 ${zzFormulas.length} 首（含 ${zzFormulas.filter((f) => f.kind === 'danfang').length} 首单味方）`)
  assert.equal(zzAll.length, 261, `张锡纯方 + 单方 ${zzAll.length} 首`)
  assert.equal(zzBencao.length, 87, `药物篇单方 ${zzBencao.length} 味`)
  assert.equal(FORMULAS.length, 489)
  assert.ok(zzAll.every((f) => f.doseSystem === 'qing'))
  assert.ok(zzAll.every((f) => f.source.includes('医学衷中参西录')))
  assert.ok(zzBencao.every((f) => f.kind === 'danfang' && f.bencao === true))
})

test('张锡纯方结构：组成、主治、指标、清制剂量齐全', () => {
  const ids = new Set(ALL_ITEMS.map((i) => i.id))
  for (const f of zzAll) {
    assert.ok(f.id && f.name && f.source, `${f.name} 缺基础字段`)
    assert.ok(f.composition.length >= 1, `${f.name} 缺组成`)
    assert.ok(f.pattern.length >= 1, `${f.name} 缺方证要点`)
    assert.ok(f.clauses.length >= 1, `${f.name} 缺原书主治`)
    assert.ok(f.indicators.length >= 1, `${f.name} 缺指标`)
    assert.ok(f.indicators.some((ind) => ind.w >= 3), `${f.name} 没有主症 w=3`)
    for (const ind of f.indicators) assert.ok(ids.has(ind.id), `${f.name} 未知指标 ${ind.id}`)
    for (const part of f.composition) {
      assert.ok(part.herb, `${f.name} 药味缺名`)
      // 药名必须是标准名，不能把「生杭芍」这类炮制前缀混进 herb
      assert.equal(canonicalHerb(part.herb)?.herb ?? part.herb, part.herb, `${f.name} 药名未归一：${part.herb}`)
      assert.ok(part.prep === undefined || typeof part.prep === 'string')
    }
    assert.equal(f.doseSystem, 'qing')
    assert.equal(f.verified, true)
  }
})

test('清制折算：1 两 = 30 克、1 钱 = 3 克、1 分 = 0.3 克', () => {
  assert.equal(doseOf({ dose: [{ unit: '两', value: 1 }] }, 'qing').modern, '≈30g')
  assert.equal(doseOf({ dose: [{ unit: '钱', value: 1 }] }, 'qing').modern, '≈3g')
  assert.equal(doseOf({ dose: [{ unit: '分', value: 1 }] }, 'qing').modern, '≈0.3g')
  assert.equal(doseOf({ dose: [{ unit: '钱', value: 6 }] }, 'qing').modern, '≈18g')
  assert.equal(doseOf({ dose: [{ unit: '两', value: 1 }, { unit: '钱', value: 5 }] }, 'qing').modern, '≈45g')
  // 汉制不受影响
  assert.equal(doseOf({ liang: 3 }, 'han').modern, '≈9g')
  assert.equal(doseText({ herb: '大枣', count: 12, unit: '枚' }, 'qing'), '大枣 12枚')
})

test('煎服法不会被「加减/方论」句子污染', () => {
  const shengxian = resolveFormula('升陷汤')
  assert.match(shengxian.decoction, /水煎服|水煎/)
  assert.doesNotMatch(shengxian.decoction, /酌加人参/)

  const zhengan = resolveFormula('镇肝熄风汤')
  assert.match(zhengan.decoction, /水煎服|水煎/)
  assert.doesNotMatch(zhengan.decoction, /煎厥|气血上攻/)

  const suyu = resolveFormula('薯蓣粥')
  assert.match(suyu.decoction, /每服|上药/)
})

test('方后加减：usage 保留并结构化，胁肋胀满自动加龙骨、牡蛎', () => {
  const f = resolveFormula('理郁升陷汤')
  assert.match(f.usage, /胁下撑胀.*加龙骨、牡蛎/)
  assert.ok(Array.isArray(f.usageRules))
  const rule = f.usageRules.find((r) => r.condition.includes('胁下撑胀'))
  assert.ok(rule !== undefined)
  assert.deepEqual(rule.symptoms, ['hypochondriac'])
  assert.deepEqual(rule.add.map((part) => part.herb), ['龙骨', '牡蛎'])
  assert.deepEqual(rule.add.map((part) => part.dose), [
    [{ unit: '钱', value: 5 }],
    [{ unit: '钱', value: 5 }]
  ])
  assert.deepEqual(rule.remove, [])
  assert.match(rule.text, /加龙骨、牡蛎/)

  const without = buildSheet(normalizeCase({ symptoms: ['qi_sinking'] }), f)
  assert.ok(!without.composition.some((part) => part.herb === '龙骨'))
  assert.ok(!without.composition.some((part) => part.herb === '牡蛎'))

  const withHypo = buildSheet(normalizeCase({ symptoms: ['hypochondriac', 'qi_sinking'] }), f)
  assert.ok(withHypo.composition.some((part) => part.herb === '龙骨'))
  assert.ok(withHypo.composition.some((part) => part.herb === '牡蛎'))
  assert.deepEqual(withHypo.usageApplications[0].add, ['龙骨', '牡蛎'])
  assert.ok(withHypo.additions.some((line) => /方后加减/.test(line) && /龙骨/.test(line) && /牡蛎/.test(line)))
  assert.match(withHypo.markdown, /龙骨 \| 5钱 \| 15g/)
})

test('方后加减：其他方剂也按症状自动应用（加、去、倍量、替换）', () => {
  const sheetOf = (name, symptoms) => buildSheet(normalizeCase({ symptoms }), resolveFormula(name))

  const shengxian = sheetOf('升陷汤', ['qi_sinking'])
  assert.ok(shengxian.composition.some((part) => part.herb === '人参'))
  assert.ok(shengxian.composition.some((part) => part.herb === '山萸肉'))

  const shiquan = sheetOf('十全育真汤', ['wheezing'])
  assert.equal(shiquan.composition.find((part) => part.herb === '山药')?.ancient, '8钱')
  assert.ok(shiquan.composition.some((part) => part.herb === '牛蒡子'))

  const yuzhu = sheetOf('玉烛汤', ['spontaneous_sweat'])
  assert.ok(yuzhu.composition.some((part) => part.herb === '茵陈'))
  assert.ok(!yuzhu.composition.some((part) => part.herb === '柴胡'))
  assert.ok(yuzhu.composition.some((part) => part.herb === '山萸肉'))
  assert.deepEqual(yuzhu.usageApplications[0].replace, [{ from: '柴胡', to: '茵陈' }])

  const xuanjie = sheetOf('宣解汤', ['diarrhea'])
  assert.equal(xuanjie.composition.find((part) => part.herb === '甘草')?.ancient, '4钱')

  const xiao_chaihu = sheetOf('加味小柴胡汤', ['malaria'])
  assert.ok(!xiao_chaihu.composition.some((part) => part.herb === '党参'))
  assert.ok(!xiao_chaihu.composition.some((part) => part.herb === '鳖甲'))

  const qingdai_white = sheetOf('清带汤', ['leukorrhea'])
  assert.ok(qingdai_white.composition.some((part) => part.herb === '鹿角霜'))
  assert.ok(qingdai_white.composition.some((part) => part.herb === '白术'))
  const qingdai_red = sheetOf('清带汤', ['bloody_leukorrhea'])
  assert.ok(qingdai_red.composition.some((part) => part.herb === '苦参'))
})

test('处方笺：张锡纯方标清制，经方仍标汉制', () => {
  const c = normalizeCase({ patient: { name: '某', age: 40, sex: '男' }, chief: '气短', symptoms: ['胸中大气下陷（气短不足以息）'] })
  const shengxian = buildSheet(c, resolveFormula('升陷汤'))
  assert.equal(shengxian.doseBasis, 'qing')
  assert.match(shengxian.markdown, /张氏原量/)
  assert.match(shengxian.markdown, /1 两 = 30 克/)
  assert.match(shengxian.markdown, /黄芪 \| 6钱 \| 18g/)
  assert.doesNotMatch(shengxian.markdown, /1 两 = 3 克/)

  const guizhi = buildSheet(c, resolveFormula('桂枝汤'))
  assert.equal(guizhi.doseBasis, 'han')
  assert.match(guizhi.markdown, /汉制原量/)
  assert.match(guizhi.markdown, /1 两 = 3 克/)
})

test('单方：石膏单味有主治、有证据、处方笺标「单方」', async () => {
  const f = resolveFormula('石膏（单味）')
  assert.ok(f !== undefined)
  assert.equal(f.kind, 'danfang')
  assert.equal(f.bencao, true)
  assert.match(f.brief, /实热|壮热|烦渴/)

  const c = normalizeCase({ symptoms: ['发热', '口渴喜冷饮', '大汗出'], pulse: ['洪大'] })
  const report = await verify(c, f, { online: false })
  assert.equal(report.verdict, 'supported', report.reason)
  assert.equal(report.basis, '衷中参西录·单方')

  const sheet = buildSheet(c, f)
  assert.match(sheet.markdown, /单方（单味药）/)
  assert.match(sheet.markdown, /随证酌用/)
  assert.match(sheet.markdown, /不能替代面诊/)

  // 端到端：−0.02 轻降权后，石膏与白虎汤在 4% 内并列，进入双选，可直接从候选开方。
  const host = makeHost([])
  apply(host.ctx)
  const caseData = {
    patient: { name: '某', age: 35, sex: '男' },
    chief: '高热烦渴',
    symptoms: ['fever', 'thirst_cold', 'profuse_sweat'],
    tongue: ['tongue_red'],
    pulse: ['pulse_surging']
  }
  const result = await run(host, 'zhongzhong_prescribe', { case: caseData, formula: '石膏（单味）', online: false })
  assert.equal(result.value.status, 'choose', result.value.message)
  const candidate = result.value.candidates.find((item) => item.name.includes('石膏'))
  assert.ok(candidate !== undefined, '双选候选里没有石膏')
  assert.match(candidate.sheet.markdown, /单方（单味药）/)
  assert.match(candidate.sheet.markdown, /随证酌用/)
  assert.match(candidate.sheet.markdown, /不能替代面诊/)
})

test('外用方：姜胶膏标注外用，不可内服', () => {
  const f = resolveFormula('姜胶膏')
  assert.equal(f.route, 'external')
  const c = normalizeCase({ chief: '腿疼', symptoms: ['关节疼痛', '肢体麻木'] })
  const sheet = buildSheet(c, f)
  assert.match(sheet.title, /外用方/)
  assert.match(sheet.markdown, /用法（外用）/)
  assert.match(sheet.markdown, /不可内服/)
  assert.match(sheet.markdown, /不能替代面诊/)
})

test('升陷汤证：气短不足以息，统一引擎能定方并核查', async () => {
  const c = normalizeCase({
    patient: { name: '某', age: 52, sex: '男' },
    chief: '气短、吸气费劲',
    symptoms: ['胸中大气下陷（气短不足以息）', '努力呼吸/呼吸费力', '短气（气不够用）', '疲乏无力'],
    tongue: ['舌淡白'],
    pulse: ['沉迟微弱']
  })
  const ranking = rankFormulas(c)
  assert.equal(ranking[0].formula.name, '升陷汤', `实际 ${ranking[0].formula.name}`)
  const report = await verify(c, ranking[0].formula, { online: false })
  assert.equal(report.verdict, 'supported', report.reason)
  assert.equal(report.basis, '衷中参西录原文')
  assert.ok(report.classic.length >= 1)
})

test('镇肝熄风汤证：脑充血/眩晕/脉弦长有力', () => {
  const c = normalizeCase({
    chief: '头晕胀痛',
    symptoms: ['脑充血/头目胀痛', '头晕目眩', '头痛', '耳鸣', '半身不遂', '口眼歪斜'],
    tongue: ['舌红'],
    pulse: ['弦长有力']
  })
  const ranking = rankFormulas(c)
  assert.equal(ranking[0].formula.name, '镇肝熄风汤', `实际 ${ranking[0].formula.name}`)
  assert.equal(confidence(ranking).confident, true, confidence(ranking).reason)
})

test('玉液汤/滋膵饮：消渴多饮多尿，两者都在前列', () => {
  const c = normalizeCase({
    chief: '口渴多尿',
    symptoms: ['大渴多饮', '多尿', '尿甜', '疲乏无力'],
    tongue: ['舌红少津'],
    pulse: ['虚数']
  })
  const ranking = rankFormulas(c)
  const names = ranking.map((e) => e.formula.name)
  assert.ok(names.includes('玉液汤'), names.join('、'))
  assert.ok(names.includes('滋膵饮'), names.join('、'))
  assert.ok(['玉液汤', '滋膵饮'].includes(ranking[0].formula.name))
})

test('固冲汤/安冲汤：血崩归固冲，经量多归安冲，同族会触发鉴别', () => {
  const beng = normalizeCase({ chief: '血崩', symptoms: ['崩漏', '疲乏无力'], tongue: ['舌淡白'], pulse: ['微/弱'] })
  const r1 = rankFormulas(beng)
  assert.equal(r1[0].formula.name, '固冲汤', `实际 ${r1[0].formula.name}`)

  const duo = normalizeCase({ chief: '经量多', symptoms: ['经量过多', '疲乏无力'], tongue: ['舌淡白'], pulse: ['虚'] })
  const r2 = rankFormulas(duo)
  assert.equal(r2[0].formula.name, '安冲汤', `实际 ${r2[0].formula.name}`)

  // 既有崩漏又有量多时，两首都在前五，触发冲脉方族鉴别
  const both = normalizeCase({ symptoms: ['崩漏', '经量过多', '疲乏无力'], tongue: ['舌淡白'], pulse: ['微/弱'] })
  const r3 = rankFormulas(both)
  assert.ok(familyInPlay(r3) !== undefined, '没有触发方族鉴别')
  assert.equal(familyInPlay(r3).family.id, 'zz_chongmai')
})

test('汉制与清制不能直接合方', () => {
  const check = combineCheck(resolveFormula('桂枝汤'), resolveFormula('升陷汤'))
  assert.equal(check.level, 'block')
  assert.ok(check.reasons.some((r) => /剂量体系不同/.test(r)), check.reasons.join('；'))
})

test('安胎方需要「妊娠」事实前提，不是性别限制', () => {
  const noPregnancy = rankFormulas(normalizeCase({ symptoms: ['滑胎'] }))
  assert.ok(!noPregnancy.some((entry) => entry.formula.name === '寿胎丸'), '非妊娠时安胎方不应进候选')

  const pregnancy = rankFormulas(normalizeCase({ symptoms: ['滑胎'], context: ['pregnancy'] }))
  assert.ok(pregnancy.some((entry) => entry.formula.name === '寿胎丸'), '妊娠时寿胎丸应可进候选')
})

test('妊娠期出血/腹痛/发热直接转产科急诊', () => {
  const flags = redFlags(normalizeCase({ context: ['pregnancy'], symptoms: ['崩漏', '腹痛'] }))
  assert.equal(flags.level, 'emergency')
  assert.ok(flags.reasons.some((r) => /妊娠/.test(r)))
  const child = redFlags(normalizeCase({ patient: { age: 2 }, symptoms: ['发热'] }))
  assert.equal(child.level, 'emergency')
})

test('张锡纯方族：升陷汤类、淋浊类已登记', () => {
  const ids = new Set(FAMILIES.map((f) => f.id))
  assert.ok(ids.has('zz_shengxian'))
  assert.ok(ids.has('zz_linzhuo'))
  assert.equal(familyOf(resolveFormula('升陷汤').id).id, 'zz_shengxian')
  assert.equal(familyOf(resolveFormula('膏淋汤').id).id, 'zz_linzhuo')
})

test('原 special 症状已并入基础九组，标签带现代解释、能回填', () => {
  assert.ok(!STAGES.includes('special'))
  const byId = new Map(SYMPTOMS.map((s) => [s.id, s]))
  const ids = ['qi_sinking', 'tuberculosis', 'brain_hyperemia', 'cholera', 'malaria', 'mania', 'strangury', 'carbuncle']
  for (const id of ids) {
    const entry = byId.get(id)
    assert.ok(entry !== undefined, `缺少症状 ${id}`)
    assert.ok(!String(entry.cat).startsWith('zz_'), `${id} 仍在 special 组`)
    assert.match(entry.label, /（.+）/, `${id} 缺现代解释：${entry.label}`)
  }
  const labels = [...questionsFor('symptoms'), ...questionsFor('symptoms2')].flatMap((q) => q.options.map((o) => o.label))
  for (const label of ['肺痨（肺结核：久咳、消瘦、低热、盗汗）', '胸中大气下陷（气短、提不上气，活动后加重）', '脑充血（血压高引起的头胀痛、面红）']) {
    assert.ok(labels.includes(label), `选项卡里找不到：${label}`)
  }
  const caseData = applyAnswers(emptyCase(), [
    { id: 'sym_respiratory', selected: ['肺痨（肺结核：久咳、消瘦、低热、盗汗）', '胸中大气下陷（气短、提不上气，活动后加重）'] },
    { id: 'sym_head_body', selected: ['脑充血（血压高引起的头胀痛、面红）'] },
    { id: 'sym_stool_urine_2', selected: ['大渴多饮（特别渴、喝水多）', '砂淋/石淋（尿路结石、排尿刺痛）'] }
  ])
  assert.ok(caseData.symptoms.includes('tuberculosis'))
  assert.ok(caseData.symptoms.includes('qi_sinking'))
  assert.ok(caseData.symptoms.includes('brain_hyperemia'))
  assert.ok(caseData.symptoms.includes('polydipsia'))
  assert.ok(caseData.symptoms.includes('stone_urine'))

  // 重校准校验：张氏方（含单方）的 top-3 核心指标必须全部落在基础九组，且都能在问卷里勾选到。
  const cats = new Set(['cold_heat', 'sweat', 'head_body', 'chest_abdomen', 'digestion', 'stool_urine', 'sleep_mind', 'respiratory', 'other'])
  const symptomCat = new Map(SYMPTOMS.map((s) => [s.id, s.cat]))
  const askedLabels = new Set(
    [...questionsFor('symptoms'), ...questionsFor('symptoms2'), ...questionsFor('signs')].flatMap((q) => q.options.map((o) => o.label))
  )
  for (const formula of FORMULAS.filter((f) => f.school === 'zhongzhong')) {
    const core = [...formula.indicators].sort((a, b) => b.w - a.w).slice(0, 3)
    assert.ok(core.length >= 3, `${formula.name} 指标不足 3 条`)
    for (const ind of core) {
      const cat = symptomCat.get(ind.id)
      if (cat !== undefined) assert.ok(cats.has(cat), `${formula.name} 的核心指标 ${ind.id} 不在基础九组`)
      assert.ok(askedLabels.has(labelOf(ind.id)), `${formula.name} 的核心指标「${labelOf(ind.id)}」不在选项卡里`)
    }
    // 要求 top-3 至少 2 条是「症状」（舌脉不算）；凉解汤主治只有「发热 + 脉洪浮」，是唯一例外。
    const symptomCount = core.filter((ind) => symptomCat.has(ind.id)).length
    assert.ok(symptomCount >= 2 || formula.name === '凉解汤', `${formula.name} 的核心症状不足 2 条：${core.map((i) => labelOf(i.id)).join('、')}`)
  }
})

test('症状/舌脉/方族选项卡都有「以上都没有」兜底', () => {
  for (const stage of ['symptoms', 'symptoms2', 'signs']) {
    for (const q of questionsFor(stage)) {
      if (q.id === 'notes') continue // 有「没有补充」
      if (q.id.startsWith('sign_')) continue // 有「没有测量」
      assert.ok(q.options.some((o) => o.label === '以上都没有'), `${q.header} 缺兜底选项`)
    }
  }
  const context = questionsFor('intake').find((q) => q.id === 'context')
  assert.ok(context.options.some((o) => o.label === '以上都没有'), '特殊情况缺兜底选项')
  for (const family of FAMILIES) {
    for (const q of family.questions) {
      assert.ok(q.options.some((o) => o.label.includes('以上都没有')), `${q.header} 缺兜底选项`)
    }
  }
  for (const q of [sourceQuestion(), concernQuestion()]) {
    assert.ok(q.options.some((o) => o.label === '以上都没有'), `${q.header} 缺兜底选项`)
  }
})

test('新症状接入病历摘要与危险信号', () => {
  const c = normalizeCase({ symptoms: ['崩漏', '头晕目眩', '脑充血/头目胀痛'] })
  const summary = caseSummary(c)
  assert.match(summary, /崩漏/)
  const flags = redFlags(c)
  assert.equal(flags.level, 'emergency')
  assert.ok(flags.reasons.some((r) => /失血/.test(r)))
})

test('用药安全：张锡纯方里的毒烈药也会挂警示', () => {
  const sheet = buildSheet(
    normalizeCase({ chief: '痫风', symptoms: ['痫风'] }),
    resolveFormula('振颓丸')
  )
  assert.ok(herbWarnings(resolveFormula('振颓丸')).some((w) => w.includes('马钱子')))
  assert.ok(sheet.warnings.some((w) => w.includes('马钱子')))
  assert.match(sheet.markdown, /不能替代面诊/)
})

test('剂量体系切换不影响证据门槛', async () => {
  const c = normalizeCase({ symptoms: ['发热', '口渴喜冷饮', '大汗出'], pulse: ['洪大'] })
  const report = await verify(c, resolveFormula('石膏（单味）'), { online: false })
  assert.equal(report.verdict, 'supported')
  assert.ok(report.classic.some((hit) => hit.ref.includes('医学衷中参西录')))
  assert.equal(DOSE_BASIS.qing.label, '张氏原量（清制）')
})

test('插件导出契约与工具表', () => {
  assert.equal(name, 'dsh-zhongzhong')
  assert.ok(Array.isArray(inject), 'inject 必须是服务名数组，不能是 { required, optional }')
  assert.deepEqual(inject, ['tools', 'systemPrompt'])
  const host = makeHost([])
  apply(host.ctx)
  assert.deepEqual([...host.registered.keys()].sort(), [
    'zhongzhong_consult',
    'zhongzhong_differentiate',
    'zhongzhong_discuss',
    'zhongzhong_evidence',
    'zhongzhong_export',
    'zhongzhong_followup',
    'zhongzhong_formula',
    'zhongzhong_prescribe'
  ])
  assert.equal(host.skills[0].name, 'zhongzhong')
  // 加载技能时 validateDefinition() 要求 source 是字符串，缺了会报 source must be a string
  assert.equal(host.skills[0].source, 'runtime')
  assert.match(host.ctx.sections[0].text, /zhongzhong/)
})

test('端到端：气短不足以息 → 升陷汤 → 证据 → 处方', async () => {
  const host = makeHost([
    // intake
    [
      { id: 'name', selected: ['王先生'] },
      { id: 'age', selected: [], custom: '52' },
      { id: 'sex', selected: ['男'] },
      { id: 'chief', selected: ['其他（请在下方填写）'], custom: '气短、吸气费劲' },
      { id: 'duration', selected: ['1–4周'] },
      { id: 'context', selected: ['以上都没有'] }
    ],
    // symptoms
    [
      { id: 'sym_cold_heat', selected: ['以上都没有'] },
      { id: 'sym_sweat', selected: ['自汗（动则汗出）'] },
      { id: 'sym_head_body', selected: ['以上都没有'] },
      { id: 'sym_chest_abdomen', selected: ['胸膈满闷'] },
      { id: 'sym_digestion', selected: ['以上都没有'] }
    ],
    // symptoms2
    [
      { id: 'sym_stool_urine', selected: ['以上都没有'] },
      { id: 'sym_sleep_mind', selected: ['以上都没有'] },
      { id: 'sym_respiratory', selected: ['短气（气不够用）', '胸中大气下陷（气短、提不上气，活动后加重）', '努力呼吸/呼吸费力（觉得气吸不进来）'] },
      { id: 'sym_other', selected: ['疲乏无力'] }
    ],
    // signs
    [
      { id: 'sign_temp', selected: ['正常（36–37.2℃）'] },
      { id: 'sign_bp', selected: ['正常（约 120/80）'] },
      { id: 'sign_pulse', selected: ['偏慢（60 次以下）'] },
      { id: 'tongue', selected: ['舌淡白'] },
      { id: 'pulse', selected: ['沉', '微/弱'] },
      { id: 'notes', selected: ['没有补充'] }
    ],
    // differentiate：先家族鉴别，再选方
    [{ id: 'family_zz_shengxian', selected: ['就是气短、吸气费劲，没有明显怕冷，也不觉得郁闷'] }],
    [{ id: 'choose_formula', selected: [] }],
    // prescribe 确认
    [{ id: 'confirm_prescribe', selected: ['确认开方'] }]
  ])
  apply(host.ctx)

  const intake = await run(host, 'zhongzhong_consult', { stage: 'intake' })
  assert.equal(intake.value.status, 'ok')
  const symptoms = await run(host, 'zhongzhong_consult', { stage: 'symptoms', case: intake.value.case })
  const symptoms2 = await run(host, 'zhongzhong_consult', { stage: 'symptoms2', case: symptoms.value.case })
  const signs = await run(host, 'zhongzhong_consult', { stage: 'signs', case: symptoms2.value.case })
  assert.equal(signs.value.next_stage, '')
  assert.ok(signs.value.case.symptoms.includes('qi_sinking'))

  const diff = await run(host, 'zhongzhong_differentiate', { case: signs.value.case })
  assert.equal(diff.value.status, 'decided', diff.value.message)
  assert.equal(diff.value.chosen.name, '升陷汤')
  assert.equal(diff.value.six, '衷中')

  const evidence = await run(host, 'zhongzhong_evidence', { case: diff.value.case, formula: '升陷汤', online: false })
  assert.equal(evidence.value.verdict, 'supported', evidence.value.message)
  assert.match(evidence.text, /衷中参西录原文/)

  const prescribed = await run(host, 'zhongzhong_prescribe', {
    case: diff.value.case,
    formula: '升陷汤',
    online: false
  })
  assert.equal(prescribed.value.status, 'prescribed', prescribed.value.message)
  assert.match(prescribed.text, /张氏原量/)
  assert.match(prescribed.text, /黄芪/)
  assert.match(prescribed.text, /不能替代面诊/)
})

test('skills 服务晚挂载时，技能仍然注册为 zhongzhong', () => {
  const registered = []
  let resume
  const sections = []
  const ctx = {
    tools: { register: () => () => {} },
    systemPrompt: { section: (section) => { sections.push(section); return () => {} } },
    effect: (run) => run(),
    get(name) {
      return this[name]
    },
    inject(deps, callback) {
      assert.deepEqual(deps, ['skills'])
      resume = callback
      return () => {}
    }
  }
  apply(ctx)
  assert.equal(registered.length, 0, 'skills 未就绪时不应硬注册')
  assert.equal(sections.length, 0, '技能未注册时不应先挂 POINTER')
  ctx.skills = {
    register(definition) {
      registered.push(definition)
      return () => {}
    }
  }
  assert.equal(typeof resume, 'function')
  resume()
  assert.equal(registered.length, 1)
  assert.equal(registered[0].name, 'zhongzhong')
  assert.equal(registered[0].invocation.userInvocable, true)
  assert.equal(sections.length, 1)
  assert.match(sections[0].text, /zhongzhong/)
})

test('manual 模式：症状阶段把整组问题交给模型代问', async () => {
  const host = makeHost([])
  delete host.ctx.userQuestions
  apply(host.ctx)
  const result = await run(host, 'zhongzhong_consult', { stage: 'symptoms', case: { chief: '气短', symptoms: ['qi_sinking'], tongue: ['tongue_pale'], pulse: ['pulse_weak'] } })
  assert.equal(result.value.status, 'manual')
  assert.ok(result.value.questions.length >= 5)
  assert.match(result.text, /头面五官|咳喘痰|寒热/)
})

test('未匹配的方剂仍然会被文献门槛拦住', async () => {
  const host = makeHost([])
  apply(host.ctx)
  const c = { chief: '咽痛', symptoms: ['sore_throat'], tongue: ['tongue_red'], pulse: ['pulse_rapid'] }
  const result = await run(host, 'zhongzhong_prescribe', { case: c, formula: '升陷汤', online: false })
  assert.equal(result.value.status, 'blocked')
  assert.ok(result.value.alternatives.length > 0)
  assert.match(result.text, /不能开方/)
})

test('scoreFormula：单方有先验降权，不能盖过成方', () => {
  const c = normalizeCase({ symptoms: ['发热', '口渴喜冷饮', '大汗出'], pulse: ['洪大'] })
  const shigao = scoreFormula(c, resolveFormula('石膏（单味）'))
  const baihu = scoreFormula(c, resolveFormula('白虎汤'))
  assert.ok(shigao !== undefined && baihu !== undefined)
  assert.ok(shigao.score < baihu.score, `单方 ${shigao.score} 不应高于白虎汤 ${baihu.score}`)
})

test('年龄：直接填写周岁，不再选年龄段', async () => {
  const { questionsFor, applyAnswers, parseAge } = await import('../lib/questions.js')
  const age = questionsFor('intake').find((q) => q.id === 'age')
  assert.equal(age.options.length, 1, '年龄题只留「不便填写」一个跳过项')
  assert.equal(age.options[0].label, '不便填写')
  assert.match(age.question, /填写周岁/)

  // 阿拉伯数字、中文数字、带单位都能解析
  assert.equal(parseAge('43'), 43)
  assert.equal(parseAge('43岁'), 43)
  assert.equal(parseAge('四十三'), 43)
  assert.equal(parseAge('十八周岁'), 18)
  assert.equal(parseAge('不便填写'), null)
  assert.equal(parseAge('200'), null, '超出 120 不采纳')
  assert.equal(parseAge(''), null)

  const typed = applyAnswers(emptyCase(), [{ id: 'age', selected: [], custom: '四十三' }])
  assert.equal(typed.patient.age, 43)
  assert.equal(typed.patient.ageBand, '', '直接填写不再落分段')

  const skipped = applyAnswers(emptyCase(), [{ id: 'age', selected: ['不便填写'] }])
  assert.equal(skipped.patient.age, null)
})

test('体温/血压/脉搏只进红旗筛查，不参与方证打分', () => {
  const base = { patient: { name: '某', age: 40, sex: '男' }, chief: '发热口渴', symptoms: ['fever', 'thirst'] }
  const calm = normalizeCase({ ...base, vitals: { tempC: 36.6, sbp: 120, dbp: 80, pulse: 78 } })
  const crisis = normalizeCase({ ...base, vitals: { tempC: 40.2, sbp: 185, dbp: 112, pulse: 132 } })

  // 打分与排序完全不受这三项影响
  const rankOf = (c) => rankFormulas(c).slice(0, 5).map((x) => [x.formula.id, x.score])
  assert.deepEqual(rankOf(crisis), rankOf(calm))

  // 但红旗会命中
  assert.equal(redFlags(calm).level, 'ok')
  const flags = redFlags(crisis)
  assert.equal(flags.level, 'emergency')
  assert.ok(flags.reasons.some((r) => r.includes('体温')))
  assert.ok(flags.reasons.some((r) => r.includes('收缩压')))
  assert.ok(flags.reasons.some((r) => r.includes('脉搏')))
})

test('原书方论：全文入库，不再截到 1200 字', () => {
  const shengxian = resolveFormula('升陷汤')
  assert.ok(shengxian.explanation.length > 5000, '升陷汤方论只有 ' + shengxian.explanation.length + ' 字')
  // 张锡纯把治验案写在方后，全文必须留着
  assert.match(shengxian.explanation, /一妇人，因临盆努力过甚/)
  assert.match(shengxian.explanation, /治验|曾治/)

  // 方论里的加减法不能被切掉
  const zisheng = resolveFormula('资生汤')
  assert.match(zisheng.explanation, /生地黄/)

  // 药物篇单方同样是本草全文（含附案）
  const shigao = FORMULAS.find((f) => f.name === '石膏（单味）' && f.bencao === true)
  assert.ok(shigao.explanation.length > 3000, '石膏只有 ' + shigao.explanation.length + ' 字')
  assert.match(shigao.explanation, /【附案】|医案|曾治/)

  // 单方原文不再吞进整卷医论
  const zhijia = FORMULAS.find((f) => f.name === '人指甲（单味）')
  assert.ok(zhijia !== undefined)
  assert.ok(zhijia.explanation.length < 2000, '人指甲原文 ' + zhijia.explanation.length + ' 字，说明越界')

  // 经方没有原书方论字段
  assert.equal(resolveFormula('桂枝汤').explanation, undefined)
})

test('方剂详情：默认摘要，传 full 读原书方论全文', async () => {
  const host = makeHost([])
  apply(host.ctx)

  const brief = await run(host, 'zhongzhong_formula', { name: '升陷汤' })
  assert.equal(brief.value.status, 'ok')
  assert.match(brief.text, /方论摘要/)
  assert.match(brief.text, /传 full:true/)
  assert.ok(brief.text.length < 4000, '摘要不该过长：' + brief.text.length)

  const full = await run(host, 'zhongzhong_formula', { name: '升陷汤', full: true })
  assert.match(full.text, /原书方论（全文）/)
  assert.match(full.text, /一妇人，因临盆努力过甚/)
  assert.ok(full.text.length > 10000, '全文只有 ' + full.text.length + ' 字')

  // 经方调用 full 也不报错，本来就没有方论字段
  const guizhi = await run(host, 'zhongzhong_formula', { name: '桂枝汤', full: true })
  assert.equal(guizhi.value.status, 'ok')
  assert.doesNotMatch(guizhi.text, /原书方论/)
})

test('处方笺：原书方论默认摘要，full_explanation 附全文', () => {
  const c = normalizeCase({ patient: { name: '某', age: 40, sex: '男' }, chief: '气短', symptoms: ['qi_sinking'] })
  const f = resolveFormula('升陷汤')

  const brief = buildSheet(c, f)
  assert.match(brief.markdown, /## 原书方论（摘要）/)
  assert.match(brief.markdown, new RegExp('共 ' + f.explanation.length + ' 字'))
  assert.equal(brief.explanation.full, false)

  const full = buildSheet(c, f, { fullExplanation: true })
  assert.match(full.markdown, /## 原书方论（全文）/)
  assert.match(full.markdown, /一妇人，因临盆努力过甚/)
  assert.ok(full.markdown.length > brief.markdown.length + 10000)

  // 经方处方笺不附方论
  const guizhi = buildSheet(c, resolveFormula('桂枝汤'))
  assert.doesNotMatch(guizhi.markdown, /原书方论/)
})

test('开方工具：full_explanation 把原书方论全文接进处方笺', async () => {
  const host = makeHost([[{ id: 'confirm_prescribe', selected: ['确认开方'] }]])
  apply(host.ctx)
  const caseData = normalizeCase({
    patient: { name: '某', age: 40, sex: '男' },
    chief: '气短',
    symptoms: ['qi_sinking', 'short_breath'],
    tongue: ['tongue_pale'],
    pulse: ['pulse_weak']
  })
  const result = await run(host, 'zhongzhong_prescribe', {
    case: caseData,
    formula: '升陷汤',
    online: false,
    full_explanation: true
  })
  assert.equal(result.value.status, 'prescribed', result.value.message)
  assert.match(result.text, /原书方论（全文）/)
  assert.equal(result.value.sheet.explanation.full, true)
})
