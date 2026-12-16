// 复诊守方引擎：服后 1–2 天见效、略有副作用时，先守方，再谈换方。
//
// 原则（用户设定）：
//   1. 有效 + 副作用能忍 → 效不更方，服完疗程（3 或 7 天），不换方、不减药。
//   2. 有效 + 副作用较重但能坚持 → 原方加减 1–2 味抑制副作用，不动整体架构。
//   3. 不得不换方 → 先评估现在的身体状态，防止新方造成更重的副作用。
//   4. 加重、过敏、危险信号 → 停药就医，不用「换方」掩盖问题。
//
// 这一层只做判定与文案；处方笺仍由 prescribe 的 buildSheet 生成，保证剂量口径统一。

import { redFlags } from './case.js'
import { INCOMPATIBLE } from './combine.js'
import { resolveIdsInText } from '../data/symptoms.js'

export const EFFECTS = ['明显好转', '略有好转', '无变化', '加重']
export const SIDE_EFFECTS = ['无', '轻微', '中等', '严重']
export const ADHERENCE = ['按说明', '未按说明', '不清楚']
/** 默认疗程：3 剂。患者/医师可传 7 剂。 */
export const DEFAULT_COURSE = 3
/** 守方加减最多动两味，防止把原方改得面目全非。 */
export const MAX_MODIFICATIONS = 2

// ── 药性分组（只用于「换方前评估现状」，不参与辨证打分） ─────────────

const WARM = ['附子', '干姜', '桂枝', '麻黄', '细辛', '吴茱萸', '肉桂', '生姜', '花椒', '高良姜', '荜茇', '丁香', '胡椒', '炮姜', '艾叶']
const COLD = ['大黄', '芒硝', '黄连', '黄芩', '黄柏', '石膏', '知母', '栀子', '龙胆', '苦参', '芦荟', '番泻叶', '甘遂', '大戟', '芫花', '商陆', '牵牛子']
const PURGE = ['大黄', '芒硝', '番泻叶', '甘遂', '大戟', '芫花', '商陆', '牵牛子', '巴豆', '千金子', '芦荟']
const BLOOD = ['桃仁', '红花', '水蛭', '虻虫', '三棱', '莪术', '乳香', '没药', '牛膝', '益母草', '穿山甲', '麝香', '土鳖虫', '蛰虫', '蒲黄', '五灵脂']

// 现状线索（症状 id）
const DRY = ['dry_mouth', 'thirst', 'thirst_cold', 'hard_stool', 'constipation', 'tongue_red', 'tongue_red_dry', 'tongue_crimson', 'pulse_rapid', 'coat_none']
const SWEAT = ['profuse_sweat', 'spontaneous_sweat', 'sticky_sweat', 'night_sweat']
const SPLEEN = ['diarrhea', 'loose_stool', 'poor_appetite', 'nausea', 'vomiting', 'epigastric_distention', 'borborygmus']
const BLEED = ['bleeding', 'metrorrhagia', 'hematemesis', 'hematochezia', 'hemoptysis', 'epistaxis', 'hematuria', 'purpura', 'gum_bleeding', 'menorrhagia', 'blood_sputum']
const HEART = ['palpitation', 'chest_pain', 'chest_oppression']
const WEAK = ['fatigue', 'weight_loss', 'breath_faint', 'heavy_body']

/** 副作用描述里的过敏信号：一旦出现，直接停药，不走加减。 */
const ALLERGY_KEYS = ['皮疹', '瘙痒', '荨麻', '风团', '过敏', '面肿', '呼吸急促', '喉头']

/** 复诊副作用选项 → 症状库 ID（把已采集的反应并入病历，避免下一轮重复问）。 */
const DETAIL_SYMPTOMS = {
  '胃脘不适/恶心': ['epigastric_distention', 'nausea'],
  '腹泻/大便稀': ['diarrhea', 'loose_stool'],
  '口干/便干': ['dry_mouth', 'hard_stool'],
  '心慌/失眠': ['palpitation', 'insomnia'],
  '出汗多': ['profuse_sweat'],
  '头晕': ['dizziness'],
  '皮疹/瘙痒': ['itching']
}

/** 把复诊里已采集的副作用表现转成症状 ID。 */
export function detailSymptomIds(detail) {
  const out = []
  for (const text of Array.isArray(detail) ? detail : [detail]) {
    if (typeof text !== 'string') continue
    const ids = DETAIL_SYMPTOMS[text] ?? resolveIdsInText(text)
    for (const id of ids) if (!out.includes(id)) out.push(id)
  }
  return out
}

// ── 问诊选项 ──────────────────────────────────────────

/**
 * 复诊四问：已服几天、疗效、副作用、是否按方服用。缺什么问什么。
 * @param {string[]} need
 */
export function followupQuestions(need = ['days', 'effect', 'side', 'usage', 'detail']) {
  const questions = []
  if (need.includes('days')) {
    questions.push({
      id: 'fu_days',
      header: '已服天数',
      question: '这副方子已经服了几天（几剂）？',
      options: [
        { label: '1 天', description: '刚服 1 剂' },
        { label: '2 天', description: '服了 2 剂' },
        { label: '3 天', description: '满 3 剂' },
        { label: '4–7 天', description: '超过 3 天，未满 7 天' },
        { label: '满 7 天', description: '已服满一周' }
      ]
    })
  }
  if (need.includes('effect')) {
    questions.push({
      id: 'fu_effect',
      header: '疗效',
      question: '服药后症状变化如何？',
      options: [
        { label: '明显好转', description: '主要症状明显减轻' },
        { label: '略有好转', description: '有点效果，但还不明显' },
        { label: '没有变化', description: '和服药前差不多' },
        { label: '反而加重', description: '症状比服药前更重' }
      ]
    })
  }
  if (need.includes('side')) {
    questions.push({
      id: 'fu_side',
      header: '副作用',
      question: '服药后有没有不舒服？程度如何？',
      options: [
        { label: '没有', description: '没有不适' },
        { label: '轻微（能忍）', description: '有一点，不影响生活' },
        { label: '中等（影响生活但能坚持）', description: '比较难受，但还能服完疗程' },
        { label: '严重（不能坚持/需停药）', description: '很难受，已经不想再服' }
      ]
    })
  }
  if (need.includes('usage')) {
    questions.push({
      id: 'fu_usage',
      header: '是否按方服用',
      question:
        '这次服药是否按处方说明（剂量、次数、煎法、服法）？可多选；完全按说明就只选「完全按处方说明服用」。',
      multi_select: true,
      options: [
        { label: '完全按处方说明服用', description: '剂量、次数、煎法、服法都与处方一致' },
        { label: '漏服或服药时间不固定' },
        { label: '剂量或次数与处方不同' },
        { label: '煎法或服法与处方不同（如未先煎、凉服）' },
        { label: '自行加服了其他药物或偏方' },
        { label: '记不清/说不清' }
      ]
    })
  }
  if (need.includes('detail')) {
    questions.push({
      id: 'fu_detail',
      header: '副作用表现',
      question: '具体是哪里不舒服？',
      multi_select: true,
      options: [
        { label: '胃脘不适/恶心' },
        { label: '腹泻/大便稀' },
        { label: '口干/便干' },
        { label: '心慌/失眠' },
        { label: '出汗多' },
        { label: '头晕' },
        { label: '皮疹/瘙痒' },
        { label: '说不清/其他' }
      ]
    })
  }
  return questions
}

const DAYS_BY_LABEL = {
  '1 天': 1,
  '2 天': 2,
  '3 天': 3,
  '4–7 天': 5,
  '满 7 天': 7
}

const EFFECT_BY_LABEL = {
  明显好转: '明显好转',
  略有好转: '略有好转',
  没有变化: '无变化',
  反而加重: '加重',
  无变化: '无变化',
  加重: '加重'
}

const SIDE_BY_LABEL = {
  没有: '无',
  无: '无',
  '轻微（能忍）': '轻微',
  轻微: '轻微',
  '中等（影响生活但能坚持）': '中等',
  中等: '中等',
  '严重（不能坚持/需停药）': '严重',
  严重: '严重'
}

/**
 * 把卡片答案并入复诊状态。
 * @param {{days?:number, effect?:string, sideEffect?:string, detail?:string[], adherence?:string, usage?:string[]}} state
 * @param {{id:string, selected:string[], custom?:string}[]} answers
 */
export function applyFollowupAnswers(state, answers) {
  for (const answer of answers ?? []) {
    const first = answer.selected?.[0] ?? answer.custom ?? ''
    if (answer.id === 'fu_days') {
      const days = DAYS_BY_LABEL[first]
      if (days !== undefined) state.days = days
      else {
        const n = Number(String(first).match(/\d+/)?.[0])
        if (Number.isFinite(n) && n > 0) state.days = n
      }
    } else if (answer.id === 'fu_effect') {
      const effect = EFFECT_BY_LABEL[first]
      if (effect !== undefined) state.effect = effect
    } else if (answer.id === 'fu_side') {
      const side = SIDE_BY_LABEL[first]
      if (side !== undefined) state.sideEffect = side
    } else if (answer.id === 'fu_usage') {
      const picked = Array.isArray(answer.selected) ? answer.selected : []
      const custom = typeof answer.custom === 'string' ? answer.custom.trim() : ''
      const deviations = picked.filter(
        (label) => label !== '完全按处方说明服用' && label !== '记不清/说不清'
      )
      if (custom !== '') deviations.push(custom)
      if (deviations.length > 0) {
        state.adherence = '未按说明'
        state.usage = deviations
      } else if (picked.includes('记不清/说不清')) {
        state.adherence = '不清楚'
      } else if (picked.includes('完全按处方说明服用')) {
        state.adherence = '按说明'
      }
    } else if (answer.id === 'fu_detail') {
      const picked = (answer.selected ?? []).filter((label) => label !== '说不清/其他')
      if (picked.length > 0) state.detail = picked
    }
  }
  return state
}

/** 中文化副作用程度。 */
export function sideLabel(side) {
  return side === '无' ? '无副作用' : side === '轻微' ? '轻微副作用' : side === '中等' ? '中等副作用' : '严重副作用'
}

// ── 换方前的现状评估 ────────────────────────────────────

const herbsOf = (formula) =>
  (formula?.composition ?? []).map((part) => String(part?.herb ?? '')).filter((herb) => herb !== '')

const includesHerb = (herbs, list) => herbs.filter((herb) => list.some((key) => herb.includes(key)))

function hasAny(caseData, ids) {
  return ids.some((id) => caseData.symptoms.includes(id) || caseData.tongue.includes(id) || caseData.pulse.includes(id))
}

function listText(items, max = 3) {
  return items.slice(0, max).join('、') + (items.length > max ? '等' : '')
}

/**
 * 换方前评估「现在这个身体状态，会不会让新方产生更重的副作用」。
 * @returns {{level:'ok'|'caution'|'block', risks:{level:'warn'|'block', text:string}[], beforeSwitch:string[]}}
 */
export function assessState(caseData, formula) {
  const herbs = herbsOf(formula)
  const warm = includesHerb(herbs, WARM)
  const cold = includesHerb(herbs, COLD)
  const purge = includesHerb(herbs, PURGE)
  const blood = includesHerb(herbs, BLOOD)
  const hasEphedra = herbs.some((herb) => herb.includes('麻黄'))
  const hasAconite = herbs.some((herb) => herb.includes('附子') || herb.includes('乌头'))
  const old = caseData.patient.age !== null && caseData.patient.age >= 70

  const risks = []
  const warn = (text) => risks.push({ level: 'warn', text })
  const block = (text) => risks.push({ level: 'block', text })

  if (warm.length > 0 && hasAny(caseData, DRY)) {
    warn(`前方含${listText(warm)}等辛温药，现见口干/便干/舌红/脉数，恐已伤津化热；新方不宜再叠辛温，须兼顾养阴护津。`)
  }
  if (warm.length > 0 && hasAny(caseData, SWEAT)) {
    warn(`前方辛温，现见汗多；再用辛温发汗恐耗气伤津，新方须减发散之力。`)
  }
  if (cold.length > 0 && hasAny(caseData, SPLEEN)) {
    warn(`前方含${listText(cold)}等苦寒药，现见便溏/纳差/恶心，脾胃已伤；新方慎用苦寒攻下，宜先护胃气。`)
  }
  if (purge.length > 0 && hasAny(caseData, ['diarrhea', 'loose_stool'])) {
    warn(`前方含${listText(purge)}等攻下药，现见腹泻；再下恐伤正气，新方不宜再用峻下。`)
  }
  if (blood.length > 0 && hasAny(caseData, BLEED)) {
    block(`前方含${listText(blood)}等活血药，现见出血；须先停用活血药并查明出血原因，不宜直接换用另一首活血方。`)
  }
  if (hasEphedra && (hasAny(caseData, HEART) || (caseData.vitals.sbp !== null && caseData.vitals.sbp >= 160) || hasAny(caseData, SWEAT))) {
    warn(`前方含麻黄，现见心悸/汗多/血压偏高；新方慎用麻黄类，必要时复测血压。`)
  }
  if (hasAconite && hasAny(caseData, ['palpitation', 'dry_mouth', 'tongue_red', 'pulse_rapid'])) {
    warn(`前方含附子/乌头，现见心悸、口干、舌红或脉数；须防辛热伤阴，新方慎用。`)
  }
  if (caseData.context.includes('pregnancy')) {
    block('妊娠期换方须产科与中医师共同评估，活血、峻下、有毒药一律不用或极慎用。')
  }
  if (old && (purge.length > 0 || blood.length > 0)) {
    warn('年高体弱而前方含攻下/活血药，新方宜平和，攻伐之品慎用。')
  }
  if (hasAny(caseData, ['vomiting', 'diarrhea']) && hasAny(caseData, ['breath_faint', 'cold_limbs', 'dizziness'])) {
    block('吐泻交作伴头晕/肢冷/气息微弱，警惕脱水，应先就医而不是换方。')
  }

  const level = risks.some((r) => r.level === 'block') ? 'block' : risks.length > 0 ? 'caution' : 'ok'
  return {
    level,
    risks,
    beforeSwitch: [
      '先问清这三天的变化：大便、汗、食欲、睡眠、舌苔，以及有没有新症状——不复诊原样就换方，等于盲换。',
      '有基础病者复测血压/体温/血糖；妊娠、出血、心悸者须由医师面诊。',
      '换方后仍要走「辨证 → 文献核查 → 患者确认」，不得直接沿用原方或凭印象换方。',
      '出现皮疹、面肿、呼吸困难、剧烈吐泻、心悸胸痛等，立即停药就医。'
    ]
  }
}

// ── 守方加减建议 ────────────────────────────────────────

const ADJUST_RULES = [
  {
    keys: ['胃脘', '恶心', '呕吐', '纳差', '食欲', '反酸', '痞', '胀', '嗳气'],
    label: '胃脘不适',
    add: [
      ['生姜', '9g', '和胃降逆，护胃气'],
      ['陈皮', '6g', '理气和胃，消胀止呕']
    ],
    reduce: ['大黄', '芒硝', '黄连', '黄芩', '龙胆', '栀子', '石膏'],
    note: '胃脘不适多因苦寒/峻烈伤胃：先减此类药三成，再加和胃之品；君药不动。'
  },
  {
    keys: ['腹泻', '便溏', '大便稀', '腹痛', '肠鸣'],
    label: '腹泻便溏',
    add: [
      ['炒白术', '12g', '健脾止泻'],
      ['茯苓', '12g', '健脾渗湿']
    ],
    reduce: ['大黄', '芒硝', '番泻叶', '石膏', '知母', '黄连', '黄柏', '栀子'],
    note: '腹泻多为寒凉攻下所致：减寒下之品，加健脾止泻药；不可为止泻而撤掉君药。'
  },
  {
    keys: ['口干', '便干', '便秘', '咽干', '口渴'],
    label: '口干便干',
    add: [
      ['麦冬', '12g', '养阴生津'],
      ['天花粉', '12g', '生津润燥']
    ],
    reduce: ['干姜', '附子', '桂枝', '麻黄', '细辛', '吴茱萸', '肉桂'],
    note: '口干便干多为辛温伤津：先减辛温之品，再佐养阴生津；舌苔厚腻者不宜滋腻。'
  },
  {
    keys: ['心慌', '心悸', '失眠', '烦躁', '多梦'],
    label: '心悸失眠',
    add: [
      ['龙骨', '15g', '重镇安神'],
      ['牡蛎', '15g', '潜阳安神']
    ],
    reduce: ['麻黄', '附子', '细辛'],
    note: '心悸失眠须先减麻黄、附子等兴奋之品，再佐重镇安神；必要时复测血压心率。'
  },
  {
    keys: ['汗多', '出汗', '自汗', '盗汗'],
    label: '汗多',
    add: [['五味子', '6g', '敛汗固表']],
    reduce: ['麻黄', '桂枝'],
    note: '汗多者减发汗药，佐以敛汗；汗出不止伴心慌者须就医。'
  },
  {
    keys: ['头晕', '头昏'],
    label: '头晕',
    add: [],
    reduce: ['麻黄', '桂枝', '附子'],
    note: '头晕先减升散、辛热之品，必要时复测血压。'
  }
]

/**
 * 按副作用表现给出「只动一两味」的方向。
 * @param {string[]} detail
 * @param {object} formula
 */
export function suggestionsFor(detail, formula) {
  const text = (Array.isArray(detail) ? detail : [detail]).filter((x) => typeof x === 'string').join(' ')
  const present = herbsOf(formula)
  const add = []
  const reduce = []
  const notes = []
  const matched = []
  for (const rule of ADJUST_RULES) {
    if (!rule.keys.some((key) => text.includes(key))) continue
    matched.push(rule.label)
    for (const [herb, dose, reason] of rule.add) {
      if (present.some((h) => h.includes(herb)) || add.some((item) => item.herb === herb)) continue
      add.push({ herb, dose, reason })
    }
    for (const herb of rule.reduce) {
      if (!present.some((h) => h.includes(herb)) || reduce.some((item) => item.herb === herb)) continue
      reduce.push({ herb, reason: `减量（约三成）以减轻${rule.label}` })
    }
    notes.push(rule.note)
  }
  return { matched, add, reduce, notes, generic: matched.length === 0 }
}

/** 副作用里有没有过敏信号。 */
export function looksAllergic(detail) {
  const text = (Array.isArray(detail) ? detail : [detail]).filter((x) => typeof x === 'string').join(' ')
  return ALLERGY_KEYS.some((key) => text.includes(key))
}

/**
 * 守方加减的相容性核对：只查「新加的药」与「原方已有的药」是否相反，
 * 原方本来就有的配伍不在这里重复报。
 * @param {object} formula
 * @param {string[]} modifications 形如「加生姜 9g」
 * @returns {string|undefined}
 */
export function modificationConflicts(formula, modifications) {
  const herbs = herbsOf(formula)
  const text = modifications.join(' ')
  for (const [x, y] of INCOMPATIBLE) {
    const xInFormula = herbs.some((herb) => herb.includes(x))
    const yInFormula = herbs.some((herb) => herb.includes(y))
    const xAdded = text.includes(x)
    const yAdded = text.includes(y)
    if (xInFormula && yAdded && !yInFormula) {
      return `原方含${x}，本次加减又加入${y}，属十八反/十九畏，禁止同用`
    }
    if (yInFormula && xAdded && !xInFormula) {
      return `原方含${y}，本次加减又加入${x}，属十八反/十九畏，禁止同用`
    }
  }
  return undefined
}

// ── 判定 ──────────────────────────────────────────────

/**
 * 复诊判定。
 * @param {{caseData:object, formula:object, days:number, course?:number, effect:string, sideEffect:string, detail?:string[], modifications?:string[]}} input
 */
export function decideFollowup(input) {
  const caseData = input.caseData
  const formula = input.formula
  const days = Number.isFinite(input.days) && input.days > 0 ? Math.round(input.days) : 1
  const course = Number.isFinite(input.course) && input.course > 0 ? Math.round(input.course) : DEFAULT_COURSE
  const effect = EFFECTS.includes(input.effect) ? input.effect : '无变化'
  const sideEffect = SIDE_EFFECTS.includes(input.sideEffect) ? input.sideEffect : '无'
  const detail = Array.isArray(input.detail) ? input.detail.filter((x) => typeof x === 'string' && x !== '') : []
  const adherence = ADHERENCE.includes(input.adherence) ? input.adherence : '按说明'
  const usage = Array.isArray(input.usage)
    ? input.usage.filter((x) => typeof x === 'string' && x.trim() !== '')
    : []
  const modifications = Array.isArray(input.modifications)
    ? input.modifications.filter((x) => typeof x === 'string' && x.trim() !== '')
    : []
  const flags = redFlags(caseData)
  const usageText = usage.length === 0 ? '具体偏差未说明' : usage.join('、')
  const adherenceNote =
    adherence === '未按说明'
      ? `本次未按处方说明服用（${usageText}）；副作用或疗效变化可能由用法偏差造成，不能直接归因于方证不符或药物本身。`
      : adherence === '不清楚'
        ? '本次是否按处方说明服用尚不清楚，副作用或疗效变化不能直接归因于方证不符或药物本身。'
        : ''
  const usageCause =
    adherence === '未按说明'
      ? '本次未按处方说明服用'
      : adherence === '不清楚'
        ? '本次用药方式尚未核实'
        : ''
  const worsenReason =
    adherence === '按说明'
      ? '服药后症状加重，说明当前方证不符或病情有变，继续守方会耽误病情。'
      : '服药后症状加重，先停药复诊；本次用法有偏差或未核实，不能直接认定是方证不符。'
  const base = {
    days,
    course,
    fullCourse: days >= course,
    remaining: Math.max(course - days, 0),
    effect,
    sideEffect,
    detail,
    adherence,
    usage,
    formula: { id: formula.id, name: formula.name }
  }

  // 1. 危险信号：先停药就医，不进入「换方」流程。
  if (flags.level === 'emergency') {
    return {
      ...base,
      status: 'stop',
      label: '停药并立即就医',
      urgent: true,
      reasons: flags.reasons,
      message: `出现需要立即就医的情况：${flags.reasons.join('；')}。先停药，立即前往急诊或拨打 120；不要在此时换方。`
    }
  }

  // 2. 病情加重 / 严重副作用 / 过敏：停药，不用换方掩盖。
  if (effect === '加重') {
    return {
      ...base,
      status: 'stop',
      label: '停药复诊',
      urgent: flags.level === 'caution',
      reasons: [worsenReason, ...(adherenceNote === '' ? [] : [adherenceNote])],
      message:
        '先停药，尽快复诊；若同时出现高热、喘促、出血、神志异常等，立即就医。' +
        (usageCause === '' ? '' : `${usageCause}，复诊时把实际服法告诉医师。`)
    }
  }
  if (sideEffect === '严重') {
    return {
      ...base,
      status: 'stop',
      label: '停药并开始下一轮问诊',
      reconsult: true,
      next_stage: 'revisit',
      reasons: [
        '副作用严重（已不能坚持），继续服用可能造成更大损伤。',
        ...(adherenceNote === '' ? [] : [adherenceNote]),
        '已采集的病历继续沿用；下一步只补问服药后新出现或变化的情况，不重复采集姓名、年龄、既往症状和已测指标。'
      ],
      message:
        '先停药，不要自行改服他方。现在开始下一轮问诊：已采集的资料沿用，只补问服药后新出现或变化的情况' +
        '（zhongzhong_consult({ stage: "revisit", case })）。重新辨证后再决定是否换方；' +
        (usageCause === '' ? '' : `${usageCause}，副作用也可能是用法偏差造成或加重，下一轮会一并核对。`) +
        '若症状持续加重，或出现皮疹、面肿、呼吸困难、心悸胸痛，立即就医。'
    }
  }
  if (looksAllergic(detail)) {
    return {
      ...base,
      status: 'stop',
      label: '停药（可疑过敏）',
      urgent: true,
      reasons: [`出现${detail.join('、')}等可疑过敏表现。`, ...(adherenceNote === '' ? [] : [adherenceNote])],
      message:
        '立即停药；皮疹扩散、面肿、呼吸困难须立即就医。记录可疑药物，以后避免再用。' +
        (usageCause === '' ? '' : `${usageCause}，也要把实际用法告诉医师。`)
    }
  }

  // 3. 用法没有按处方说明：先纠正用法，不把副作用或无效直接归因于方剂。
  if (adherence !== '按说明') {
    const unclear = adherence === '不清楚'
    return {
      ...base,
      status: 'usage',
      label: unclear ? '用法未核实（暂不改方）' : '先核对用法（暂不改方）',
      reasons: [
        unclear
          ? '患者说不清是否按处方说明服用，无法判断副作用或疗效变化的真正原因。'
          : `本次未按处方说明服用：${usageText}。`,
        '未按说明服用时出现的副作用或疗效不佳，可能是用法偏差造成，不能直接归因于方证不符或药物本身。',
        '先按处方说明纠正用法（剂量、次数、煎法、服法）；不要自行加减、换方或加服他药。'
      ],
      message: unclear
        ? '先核对用法：确认剂量、次数、煎法和服法是否与处方一致；核对清楚前不加减、不换方。若副作用加重，停药就医。'
        : `先纠正用法：${usageText}。按处方说明服用后再观察，不要自行加减或换方；若副作用加重或出现危险信号，停药就医。`
    }
  }

  const effective = effect === '明显好转' || effect === '略有好转'

  // 4. 有效：能忍就守方，中等副作用才动一两味。
  if (effective) {
    if (sideEffect === '无' || sideEffect === '轻微') {
      const fullCourse = days >= course
      return {
        ...base,
        status: 'continue',
        label: '守方（效不更方）',
        reasons: [
          `服药 ${days} 天即见效，方证相应；此时换方会打断已经起效的方势，反而迁延病程。`,
          fullCourse
            ? `本疗程（${course} 天）已满而仍有效，不要因为「疗程到了」就换方；由医师评估是否再守一个疗程或收尾。`
            : `${sideLabel(sideEffect)}在可忍耐范围，不必因小失大；先服满 ${course} 天（${course} 剂）再复诊。`
        ],
        message: fullCourse
          ? '效不更方：本疗程已满仍有效，可再守一个疗程或复诊评估收尾；不要自行换方。'
          : `效不更方：原方不变，续服至 ${course} 天（${course} 剂）后复诊；期间副作用加重随时停药。`
      }
    }
    const adjustment = suggestionsFor(detail, formula)
    return {
      ...base,
      status: 'adjust',
      label: '守方加减（只动一两味）',
      adjustment,
      applied: modifications.length > 0,
      modifications,
      reasons: [
        '有效而副作用中等：方证方向是对的，不换方；只在原方上加减 1–2 味抑制副作用。',
        '加减只针对副作用，君药与整体架构不动，避免「改了架构、疗效下降」。',
        adjustment.generic
          ? '副作用表现不具体，先按「减峻烈药三成、饭后温服」处理，并让患者补清具体表现。'
          : `针对${adjustment.matched.join('、')}，建议${adjustment.add.length > 0 ? '加 ' + adjustment.add.map((a) => `${a.herb} ${a.dose}`).join('、') : '减峻烈药'}${adjustment.reduce.length > 0 ? '，并减 ' + adjustment.reduce.map((r) => r.herb).join('、') + ' 之量' : ''}。`
      ],
      message: '守方加减：原方不换，只动一两味；加减后仍按原疗程服完，2 天后副作用不缓解或疗效下降则停药复诊。'
    }
  }

  // 4. 无变化：1–2 天太短，药力未及，先守方观察到疗程满。
  if (days < course) {
    if (sideEffect === '中等') {
      const adjustment = suggestionsFor(detail, formula)
      return {
        ...base,
        status: 'adjust',
        label: '原方微调后观察',
        adjustment,
        applied: modifications.length > 0,
        modifications,
        reasons: [
          `才服 ${days} 天、尚未见效，但已有中等副作用：先减峻烈药之量（约三成）或加和胃之品，再观察 2 天。`,
          '1–2 天无变化不等于无效，药力未及就换方，容易把对症的方换掉。'
        ],
        message: `先微调（只动一两味）再观察 2 天；若满 ${course} 天仍无改善，再考虑换方。`
      }
    }
    return {
      ...base,
      status: 'continue',
      label: '守方观察（药力未及）',
      reasons: [
        `才服 ${days} 天、尚未见效，属于药力未及；此时换方为时过早。`,
        `先守方观察到 ${course} 天（${course} 剂）满，再判断有效无效。`
      ],
      message: `不急换方：守方服满 ${course} 天再评估；若中途加重或出现新症状，随时复诊。`
    }
  }

  // 5. 疗程满仍无变化：才可以换方，且先评估现状。
  const state = assessState(caseData, formula)
  return {
    ...base,
    status: 'switch',
    label: '疗程满无效，考虑换方',
    state,
    reasons: [
      `已服满 ${course} 天仍无改善，说明当前方证不符，可以换方。`,
      '换方前必须先评估现在的身体状态——原方可能已经改变了津液、胃气、出血倾向，新方若还按初诊思路开，容易造成更重的副作用。'
    ],
    message:
      state.level === 'block'
        ? '换方前有必须先处理的风险（见下）；先由医师面诊评估，不要自行改服他方。'
        : '可以换方：先补问这三天的变化，再重新辨证；换方后仍要走文献核查与患者确认。'
  }
}

// ── 文案 ──────────────────────────────────────────────

const LEVEL_TAG = { continue: '守方', adjust: '守方加减', switch: '换方', stop: '停药', usage: '核对用法' }

/**
 * 复诊结论 Markdown。
 * @param {ReturnType<typeof decideFollowup>} result
 */
export function followupMarkdown(result) {
  const lines = []
  lines.push(`# 复诊：${result.label}`)
  lines.push('')
  lines.push(`- 已服：**${result.days} 天** / 本疗程 ${result.course} 天`)
  lines.push(`- 疗效：**${result.effect}**　副作用：**${result.sideEffect}**${result.detail.length > 0 ? `（${result.detail.join('、')}）` : ''}`)
  lines.push(
    `- 是否按方：**${result.adherence}**${result.usage.length > 0 ? `（${result.usage.join('、')}）` : ''}`
  )
  lines.push(`- 结论：**${result.label}**`)
  lines.push('')
  lines.push('## 判断依据')
  lines.push(result.reasons.map((reason) => `- ${reason}`).join('\n'))

  if (result.status === 'continue') {
    lines.push('')
    lines.push('## 守方期间注意')
    lines.push(
      [
        result.fullCourse
          ? '- 本疗程已满仍有效：可再守一个疗程，或复诊评估是否收尾；不要自行加量、减味或换方。'
          : `- 原方不变，服满 ${result.course} 天（${result.course} 剂）后复诊；不要自行加量、减味或换方。`,
        '- 饮食清淡，忌生冷、油腻、辛辣；注意保暖与休息。',
        '- 副作用加重（影响进食睡眠、皮疹、心悸、出血、剧烈吐泻）立即停药复诊。',
        '- 若复诊时症状已除，由医师决定是否停药，不要长期自服。'
      ].join('\n')
    )
  }

  if (result.status === 'adjust' && result.adjustment !== undefined) {
    const adj = result.adjustment
    lines.push('')
    lines.push('## 守方加减方向（须医师确认）')
    if (adj.add.length > 0) {
      lines.push(adj.add.map((item) => `- 加 **${item.herb} ${item.dose}**：${item.reason}`).join('\n'))
    }
    if (adj.reduce.length > 0) {
      lines.push(adj.reduce.map((item) => `- 减 **${item.herb}**：${item.reason}`).join('\n'))
    }
    if (adj.add.length === 0 && adj.reduce.length === 0) {
      lines.push('- 先减峻烈药（毒性药、攻下药、辛热药）用量约三成，或改为饭后温服。')
    }
    lines.push('')
    lines.push('> **原则**：只动 1–2 味，君药与整体架构不动；加减是为了抑制副作用，不是重新组方。')
    if (adj.notes.length > 0) lines.push(`> ${adj.notes.join('；')}`)
    lines.push('')
    lines.push('## 注意')
    lines.push(
      [
        `- 加减后仍按原疗程服完；2 天后副作用不缓解或疗效下降，停药复诊。`,
        '- 具体加味与剂量须由执业中医师确认，不得自行加药。'
      ].join('\n')
    )
  }

  if (result.status === 'usage') {
    lines.push('')
    lines.push('## 先核对用法')
    lines.push(result.message)
    lines.push('')
    lines.push('> 未按处方说明服用时，先纠正用法再判断方剂是否合适；不要用加减或换方掩盖用法问题。')
  }

  if (result.status === 'switch' && result.state !== undefined) {
    lines.push('')
    lines.push('## 换方前先评估现状')
    if (result.state.risks.length === 0) {
      lines.push('- 目前没有发现「用了原方就不能再换方」的硬风险；仍须重新四诊后再定方。')
    } else {
      lines.push(result.state.risks.map((risk) => `- ${risk.level === 'block' ? '⛔' : '⚠️'} ${risk.text}`).join('\n'))
    }
    lines.push('')
    lines.push('## 换方前必须做')
    lines.push(result.state.beforeSwitch.map((item) => `- ${item}`).join('\n'))
  }

  if (result.status === 'stop') {
    lines.push('')
    lines.push('## 处理')
    lines.push(result.message)
    if (result.reconsult) {
      lines.push('')
      lines.push('## 下一轮问诊')
      lines.push(
        [
          '- 沿用已有病历，不重复问姓名、年龄、既往症状与已测指标。',
          '- 只补问服药后新出现或变化的情况：原有症状是否加重、有无新症状、指标是否有变化。',
          '- 完成下一轮问诊后再重新辨证；不要在此时直接改服他方。'
        ].join('\n')
      )
    }
    lines.push('')
    lines.push('> 停药不等于病好了：把服药后的反应（时间、表现、程度）记下来带给医师，换方时这是关键依据。')
  }

  lines.push('')
  lines.push('---')
  lines.push('本复诊结论由 AI 依据「效不更方」原则与服药反馈整理，不能替代面诊与执业医师判断；加减与换方须由医师确认。')
  return lines.join('\n')
}
