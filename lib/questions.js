// 问诊问题库：4 阶段，以「选项列表」形式提问；姓名/年龄/体温/血压/脉搏为自由填写。
// 原《医学衷中参西录》特征症已并入基础九组，不再单独成阶段；大组按 10–16 个选项拆卡。

import { SYMPTOMS, TONGUE, PULSE, byCategory, resolveId, resolveIds, resolveIdsInText, labelOf } from './data/symptoms.js'
import { mergeCase } from './engine/case.js'

const NONE = '以上都没有'

/** 正常初诊的四个阶段。 */
export const STAGES = ['intake', 'symptoms', 'symptoms2', 'signs']

/** 副作用严重停药后的「下一轮问诊」：只补问新出现或变化的情况。 */
export const REVISIT_STAGE = 'revisit'

/**
 * 年龄已改为直接填写（周岁）；这张分段表只用于兼容旧会话里的分段答案，
 * 不再出现在选项卡里。解析不出具体年龄时才回落到分段代表值。
 */
const AGE_BANDS = [
  { label: '18岁以下', age: 12 },
  { label: '18–30岁', age: 24 },
  { label: '31–45岁', age: 38 },
  { label: '46–60岁', age: 52 },
  { label: '61岁以上', age: 68 }
]

const DURATIONS = ['1天以内', '2–3天', '4–7天', '1–4周', '1–6个月', '半年以上']

const CHIEFS = [
  '感冒发热、咳嗽咽痛',
  '胃肠不适（胃胀、胃痛、腹泻、便秘）',
  '头晕、头痛',
  '失眠、心烦、情绪低落',
  '胸胁不舒、心悸',
  '关节疼痛、肢体麻木',
  '妇科问题（月经、带下、痛经）',
  '水肿、小便不利',
  '其他（请在下方填写）'
]

/** 把分类变成多选问题。 */
function symptomQuestion(cat, id, extra = {}) {
  const items = extra.items ?? byCategory(cat)
  const header = extra.header ?? categoryLabel(cat)
  return {
    id,
    header,
    question: extra.question ?? `是否有以下「${header}」方面的情况？（可多选；都没有就选「以上都没有」）`,
    options: [...items.map((s) => ({ label: s.label })), { label: NONE }],
    multi_select: true
  }
}

/**
 * 大组拆卡：只在症状多的组使用，一张卡控制在 10–16 个选项。
 * 数组里列 id；没列到的条目自动落到该组的「其他」卡。
 */
const PARTS = {
  head_body: [
    ['头面五官', ['headache', 'dizziness', 'stiff_neck', 'toothache', 'gum_disease', 'eye_red_pain', 'eye_cloudiness', 'photophobia', 'blurred_vision', 'oral_ulcer', 'tinnitus', 'deafness', 'head_heavy', 'brain_hyperemia', 'facial_paralysis']],
    ['肢体与中风', ['body_ache', 'back_ache', 'joint_pain', 'heavy_body', 'edema', 'stroke', 'hemiplegia', 'aphasia', 'atrophy', 'tremor', 'leg_pain', 'arm_pain']]
  ],
  chest_abdomen: [
    ['胸胁', ['chest_oppression', 'chest_pain', 'hypochondriac', 'chest_fullness', 'qi_rush_up', 'palpitation']],
    ['脘腹', ['epigastric_distention', 'epigastric_pain', 'abdominal_pain', 'lower_abdomen', 'abdominal_fullness', 'rigidity', 'mass_abdomen', 'qi_rush', 'lower_abdomen_throb', 'abdominal_qi', 'ascites', 'edema']]
  ],
  digestion: [
    ['饮食口味', ['poor_appetite', 'no_taste', 'acid_reflux', 'belching', 'hiccup', 'thirst', 'thirst_cold', 'thirst_no_drink', 'bitter_mouth', 'dry_mouth', 'saliva', 'polyphagia', 'borborygmus']],
    ['呕吐与吞咽', ['nausea', 'vomiting', 'dry_heave', 'qi_counterflow', 'dysphagia', 'regurgitation', 'cholera']]
  ],
  stool_urine: [
    ['大便', ['constipation', 'hard_stool', 'diarrhea', 'loose_stool', 'mucus_stool', 'hematochezia', 'dysentery', 'tenesmus', 'bloody_stool', 'chronic_diarrhea', 'fecal_incontinence']],
    ['小便', ['dark_urine', 'clear_urine', 'frequent_urine', 'difficult_urine', 'hematuria', 'polyuria', 'polydipsia', 'sweet_urine', 'strangury', 'milky_urine', 'stone_urine', 'qi_strangury', 'labor_strangury', 'cold_strangury', 'urinary_retention', 'turbid_urine', 'enuresis']]
  ],
  sleep_mind: [
    ['睡眠与情绪', ['insomnia', 'dreamy_sleep', 'irritability', 'restlessness', 'depression', 'anxiety', 'forgetfulness', 'lethargy', 'qi_depression', 'sighing', 'heat_chest']],
    ['神志与抽搐', ['delirium', 'mania', 'epilepsy', 'convulsion']]
  ],
  respiratory: [
    ['咳喘痰', ['cough', 'wheezing', 'white_sputum', 'yellow_sputum', 'dry_cough', 'phlegm_rattle', 'foul_sputum', 'tuberculosis', 'qi_sinking', 'breathing_effort', 'breath_faint', 'hemoptysis', 'blood_sputum', 'short_breath', 'orthopnea']],
    ['咽喉与鼻', ['sore_throat', 'throat_globus', 'hoarseness', 'throat_swelling', 'nasal', 'nasal_discharge', 'scarlet_fever']]
  ],
  other: [
    ['出血', ['bleeding', 'hematemesis', 'epistaxis', 'metrorrhagia', 'purpura', 'gum_bleeding']],
    ['妇科', ['menstrual', 'dysmenorrhea', 'leukorrhea', 'amenorrhea', 'menorrhagia', 'bloody_leukorrhea', 'miscarriage', 'morning_sickness', 'dystocia', 'low_milk', 'mastitis', 'uterine_prolapse', 'vicarious_menstruation', 'postpartum_convulsion', 'lochia', 'infertility']],
    ['皮肤与疮疡', ['itching', 'scrofula', 'carbuncle', 'ulcer', 'syphilis', 'abscess', 'burn', 'trauma', 'goiter', 'hemorrhoid', 'eczema', 'tinea', 'measles']],
    ['其他', ['fatigue', 'weight_loss', 'jaundice', 'numbness', 'spasm', 'sore_limbs', 'muscle_twitch', 'spermatorrhea', 'bone_steaming']]
  ]
}

/** 一个分类对应一张或多张选项卡。 */
function categoryQuestions(cat) {
  const parts = PARTS[cat]
  if (parts === undefined) return [symptomQuestion(cat, `sym_${cat}`)]
  const all = byCategory(cat)
  const used = new Set(parts.flatMap(([, ids]) => ids))
  const questions = parts.map(([label, ids], index) => {
    const items = ids.map((id) => all.find((s) => s.id === id)).filter((s) => s !== undefined)
    return symptomQuestion(cat, index === 0 ? `sym_${cat}` : `sym_${cat}_${index + 1}`, { header: label, items })
  })
  const rest = all.filter((s) => !used.has(s.id))
  if (rest.length > 0 && rest.length <= 4) {
    // 只剩一两条时不再单独开卡，并进最后一张
    const last = questions[questions.length - 1]
    const lastItems = parts[parts.length - 1][1].map((id) => all.find((s) => s.id === id)).filter((s) => s !== undefined)
    last.options = [...[...lastItems, ...rest].map((s) => ({ label: s.label })), { label: NONE }]
  } else if (rest.length > 4) {
    questions.push(symptomQuestion(cat, `sym_${cat}_rest`, { header: `${categoryLabel(cat)}：其他`, items: rest }))
  }
  return questions
}

const CAT_LABELS = {
  cold_heat: '寒热',
  sweat: '汗出',
  head_body: '头身',
  chest_abdomen: '胸腹',
  digestion: '饮食口味',
  stool_urine: '二便',
  sleep_mind: '睡眠情志',
  respiratory: '咳喘咽喉',
  other: '其他'
}

function categoryLabel(cat) {
  return CAT_LABELS[cat] ?? cat
}

/** 第一阶段：一般资料 + 主诉。 */
export function intakeQuestions() {
  return [
    {
      id: 'name',
      header: '称呼',
      question: '请问怎么称呼您？（可直接填写，或选择「不方便留名」）',
      options: [{ label: '不方便留名' }]
    },
    {
      id: 'age',
      header: '年龄',
      // 直接填写（不选年龄段）：红旗判断要的是周岁，幼儿 <3、高龄 >75 的阈值都靠它
      question: '您的年龄？（请直接填写周岁，如 43；不方便填写就选「不便填写」）',
      options: [{ label: '不便填写' }]
    },
    {
      id: 'sex',
      header: '性别',
      question: '您的性别？',
      options: [{ label: '男' }, { label: '女' }]
    },
    {
      id: 'chief',
      header: '主诉',
      question: '您哪里不舒服？可多选，也可在下框具体描述。',
      options: CHIEFS.map((label) => ({ label })),
      multi_select: true
    },
    {
      id: 'duration',
      header: '病程',
      question: '这次不舒服多久了？',
      options: DURATIONS.map((label) => ({ label }))
    },
    {
      id: 'context',
      header: '特殊情况',
      question: '是否处于以下特殊情况？（影响用药安全，可多选；都没有就选「以上都没有」）',
      options: [
        { label: '妊娠期' },
        { label: '产后6周内' },
        { label: '哺乳期' },
        { label: '月经期' },
        { label: '围绝经期' },
        { label: '术后恢复期' },
        { label: '外伤/疮疡' },
        { label: '年老体弱（70岁以上）' },
        { label: NONE }
      ],
      multi_select: true
    }
  ]
}

/** 第二阶段（上）：寒热、汗、头身、胸腹、饮食（大组拆卡）。 */
export function symptomQuestionsA() {
  return ['cold_heat', 'sweat', 'head_body', 'chest_abdomen', 'digestion'].flatMap((cat) => categoryQuestions(cat))
}

/** 第二阶段（下）：二便、睡眠、咳喘、其他（大组拆卡）。 */
export function symptomQuestionsB() {
  return ['stool_urine', 'sleep_mind', 'respiratory', 'other'].flatMap((cat) => categoryQuestions(cat))
}

/** 第三阶段：客观指标 + 舌脉。 */
export function signQuestions() {
  return [
    {
      id: 'sign_temp',
      header: '体温',
      question: '最近测的体温是多少？可点选区间；有具体数值请填在下方（如 36.8）。',
      options: [
        { label: '正常（36–37.2℃）' },
        { label: '低热（37.3–38℃）' },
        { label: '中度发热（38.1–39℃）' },
        { label: '高热（39℃以上）' },
        { label: '没有测量' }
      ]
    },
    {
      id: 'sign_bp',
      header: '血压',
      question: '血压是多少？可填「120/80」这样的数值；没测过请选「没有测量」。',
      options: [
        { label: '正常（约 120/80）' },
        { label: '偏高（≥140/90）' },
        { label: '偏低（≤90/60）' },
        { label: '没有测量' }
      ]
    },
    {
      id: 'sign_pulse',
      header: '脉搏',
      question: '安静时每分钟脉搏多少次？可填数值（如 78）；没测请选「没有测量」。',
      options: [
        { label: '60–90 次/分' },
        { label: '偏快（90 次以上）' },
        { label: '偏慢（60 次以下）' },
        { label: '没有测量' }
      ]
    },
    {
      id: 'tongue',
      header: '舌象',
      question: '对着镜子看看舌头（自然光下、不要刚吃东西），符合哪些？可多选；都没有或不会看就选「以上都没有」。',
      options: [...TONGUE.map((t) => ({ label: t.label })), { label: NONE }],
      multi_select: true
    },
    {
      id: 'pulse',
      header: '脉象',
      question: '脉象（如有中医师诊过脉请选择；自己不会摸脉请选「不清楚，请医生判断」）。可多选；都没有就选「以上都没有」。',
      options: [...PULSE.map((p) => ({ label: p.label })), { label: '不清楚，请医生判断' }, { label: NONE }],
      multi_select: true
    },
    {
      id: 'notes',
      header: '补充',
      question: '还有什么需要说明的？（可多选；有具体情况请填在下方）',
      options: [
        { label: '没有补充' },
        { label: '正在服用西药或中成药' },
        { label: '有高血压、糖尿病等慢性病' },
        { label: '有药物过敏史' },
        { label: '近期做过手术或住过院' },
        { label: '长期熬夜、饮酒或吸烟' },
        { label: '工作需久站、久坐或高强度' }
      ],
      multi_select: true
    }
  ]
}


// ── 下一轮问诊（副作用严重停药后） ─────────────────────────
//
// 原则：沿用原病历，只补问服药后「新出现 / 加重 / 有变化」的内容。
// 不重复问姓名、年龄、既往症状、已测指标；原先阳性症状只问「有没有加重」。

/** 新出现不适的快捷选项（实际 ID 仍由症状库解析；列不下的可在下方填写）。 */
const REVISIT_NEW_LABELS = [
  '恶寒怕冷', '发热', '手足厥冷',
  '自汗（动则汗出）', '盗汗（睡中汗出）', '大汗出',
  '头痛', '头晕目眩', '心悸', '胸闷', '胸痛彻背',
  '恶心', '呕吐', '食欲差', '口干咽干', '口渴', '口苦', '腹痛', '腹泻', '大便溏薄', '便秘',
  '失眠', '心烦易怒', '焦虑紧张',
  '咳嗽', '咽痛', '喘息', '短气（气不够用）',
  '浮肿', '疲乏无力', '肢体麻木', '皮肤瘙痒'
]

/** 客观指标「有变化」选项 → 需要重新采集的指标题。 */
export const SIGN_CHANGE_CHOICES = [
  { key: 'temp', label: '体温有变化', questionId: 'sign_temp' },
  { key: 'bp', label: '血压有变化', questionId: 'sign_bp' },
  { key: 'pulse_rate', label: '脉搏有变化', questionId: 'sign_pulse' },
  { key: 'tongue', label: '舌象有变化', questionId: 'tongue' },
  { key: 'pulse', label: '脉象有变化', questionId: 'pulse' }
]

/**
 * 下一轮问诊的筛查题：原有症状是否加重、有无新症状、哪些指标有变化。
 * 已经问过的题（case.askedQuestions）不再重复；新症状选项排除已记录的阳性症状。
 */
export function revisitQuestions(caseData) {
  const asked = new Set(Array.isArray(caseData?.askedQuestions) ? caseData.askedQuestions : [])
  const known = new Set(Array.isArray(caseData?.symptoms) ? caseData.symptoms : [])
  const questions = []

  if (!asked.has('rv_worse') && known.size > 0) {
    questions.push({
      id: 'rv_worse',
      header: '原有症状变化',
      question: '和服药前相比，原来哪些症状反而加重了？（可多选；没有加重就选「以上都没有」）',
      options: [...known].map((id) => ({ label: labelOf(id) })).concat({ label: NONE }),
      multi_select: true
    })
  }
  if (!asked.has('rv_new')) {
    const options = REVISIT_NEW_LABELS.filter((label) => {
      const id = resolveId(label)
      return id === undefined || !known.has(id)
    })
    questions.push({
      id: 'rv_new',
      header: '新出现的不适',
      question: '服药后有没有新出现的不适？（可多选；没有就选「以上都没有」；没列出的可在下方填写）',
      options: [...options.map((label) => ({ label })), { label: '其他（请在下方填写）' }, { label: NONE }],
      multi_select: true
    })
  }
  if (!asked.has('rv_signs')) {
    questions.push({
      id: 'rv_signs',
      header: '客观指标变化',
      question: '服药后，下面哪些有变化、需要重新采集？（可多选；都没有变化就选「都没有变化」）',
      options: [...SIGN_CHANGE_CHOICES.map((item) => ({ label: item.label })), { label: '都没有变化' }],
      multi_select: true
    })
  }
  return questions
}

/** 从 rv_signs 的答案里取出「哪些指标有变化」。 */
export function revisitSignKeys(answers) {
  const answer = (answers ?? []).find((a) => a.id === 'rv_signs')
  const selected = new Set(Array.isArray(answer?.selected) ? answer.selected : [])
  return SIGN_CHANGE_CHOICES.filter((item) => selected.has(item.label)).map((item) => item.key)
}

/** 为「有变化」的指标生成重新采集题（只问变化的，不重问没变的）。 */
export function revisitSignDetailQuestions(keys) {
  const need = new Set(
    SIGN_CHANGE_CHOICES.filter((item) => keys.includes(item.key)).map((item) => item.questionId)
  )
  return signQuestions().filter((question) => need.has(question.id))
}

/**
 * 取某阶段的问题清单。
 * @param {'intake'|'symptoms'|'symptoms2'|'signs'} stage
 */
export function questionsFor(stage) {
  switch (stage) {
    case 'intake':
      return intakeQuestions()
    case 'symptoms':
      return symptomQuestionsA()
    case 'symptoms2':
      return symptomQuestionsB()
    case 'signs':
      return signQuestions()
    default:
      throw new Error(`未知问诊阶段：${stage}（可用：${STAGES.join('、')}）`)
  }
}

/** 阶段的中文名。 */
export function stageLabel(stage) {
  return (
    {
      intake: '一般资料与主诉',
      symptoms: '主症（上）',
      symptoms2: '主症（下）',
      signs: '客观指标与舌脉',
      revisit: '复诊问诊（只补新变化）'
    }[stage] ?? stage
  )
}

/** 答案中「以上都没有 / 没有测量 / 不清楚」这类占位选项。 */
const PLACEHOLDERS = new Set([NONE, '以上都没有（无此方面不适）', '没有测量', '不清楚，请医生判断', '不方便留名', '不便填写', '其他（请在下方填写）'])

/** 中文数字 → number（只够解析年龄：四十三、十八、半）。 */
function cnNumber(text) {
  const D = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
  const s = String(text ?? '').trim()
  if (s === '') return null
  if (s === '半') return 0.5
  if (s.includes('十')) {
    const [a, b] = s.split('十')
    const tens = a === '' ? 1 : D[a]
    const ones = b === '' ? 0 : D[b]
    return tens === undefined || ones === undefined ? null : tens * 10 + ones
  }
  let value = 0
  for (const ch of s) {
    const d = D[ch]
    if (d === undefined) return null
    value = value * 10 + d
  }
  return value
}

/**
 * 从自由文本里取年龄：43 / 43岁 / 四十三岁 / 四十三岁半。
 * 取不到、或超出 1–120 就返回 null——宁可少一条红旗，也不拿错年龄去判。
 * @returns {number|null}
 */
export function parseAge(text) {
  const s = String(text ?? '').trim()
  if (s === '') return null
  const digit = /\d{1,3}/.exec(s)
  if (digit !== null) {
    const value = Number(digit[0])
    return value > 0 && value <= 120 ? value : null
  }
  const cn = /[零一二两三四五六七八九十]{1,4}/.exec(s)
  if (cn !== null) {
    const value = cnNumber(cn[0])
    return value !== null && value > 0 && value <= 120 ? value : null
  }
  return null
}

/**
 * 把一批答答案写入病历。
 * @param {object} caseData 现有病历
 * @param {Array<{id:string, selected:string[], custom?:string}>} answers
 * @returns {object} 新病历
 */
export function applyAnswers(caseData, answers) {
  const patch = { patient: {}, vitals: {}, symptoms: [], tongue: [], pulse: [], worsened: [], askedQuestions: [] }
  const textBits = []

  for (const answer of answers) {
    const selected = (answer.selected ?? []).filter((s) => !PLACEHOLDERS.has(s))
    const custom = typeof answer.custom === 'string' ? answer.custom.trim() : ''
    switch (answer.id) {
      case 'name':
        if (custom !== '') patch.patient.name = custom
        else if (selected.length > 0) patch.patient.name = selected[0]
        break
      case 'age': {
        const parsed = parseAge(custom)
        if (parsed !== null) {
          patch.patient.age = parsed
        } else if (selected.length > 0) {
          const band = AGE_BANDS.find((b) => b.label === selected[0])
          if (band !== undefined) {
            patch.patient.ageBand = band.label
            patch.patient.age = band.age
          }
        }
        break
      }
      case 'sex':
        if (selected.length > 0) patch.patient.sex = selected[0]
        break
      case 'chief': {
        const parts = [...selected]
        if (custom !== '') parts.push(custom)
        if (parts.length > 0) patch.chief = parts.join('；')
        break
      }
      case 'duration':
        if (selected.length > 0) patch.duration = selected[0]
        break
      case 'context': {
        const map = {
          妊娠期: 'pregnancy',
          产后6周内: 'postpartum',
          哺乳期: 'lactation',
          月经期: 'menstruation',
          围绝经期: 'menopause',
          术后恢复期: 'surgery',
          '外伤/疮疡': 'injury',
          '年老体弱（70岁以上）': 'elderly'
        }
        patch.context = selected.map((label) => map[label]).filter((key) => key !== undefined)
        break
      }
      case 'sign_temp': {
        if (custom !== '') {
          const value = Number(custom.match(/\d{2}(?:\.\d)?/)?.[0])
          if (Number.isFinite(value)) patch.vitals.tempC = value
        } else if (selected.length > 0) {
          const band = selected[0]
          if (band.includes('正常')) patch.vitals.tempC = 36.6
          else if (band.includes('低热')) patch.vitals.tempC = 37.8
          else if (band.includes('中度')) patch.vitals.tempC = 38.6
          else if (band.includes('高热')) patch.vitals.tempC = 39.5
        }
        break
      }
      case 'sign_bp': {
        if (custom !== '') {
          const m = custom.match(/(\d{2,3})\s*[/／]\s*(\d{2,3})/)
          if (m !== null) {
            patch.vitals.sbp = Number(m[1])
            patch.vitals.dbp = Number(m[2])
          }
        } else if (selected.length > 0) {
          const band = selected[0]
          if (band.includes('正常')) {
            patch.vitals.sbp = 120
            patch.vitals.dbp = 80
          } else if (band.includes('偏高')) {
            patch.vitals.sbp = 145
            patch.vitals.dbp = 95
          } else if (band.includes('偏低')) {
            patch.vitals.sbp = 88
            patch.vitals.dbp = 58
          }
        }
        break
      }
      case 'sign_pulse': {
        if (custom !== '') {
          const value = Number(custom.match(/\d{2,3}/)?.[0])
          if (Number.isFinite(value)) patch.vitals.pulse = value
        } else if (selected.length > 0) {
          const band = selected[0]
          if (band.includes('偏快')) patch.vitals.pulse = 102
          else if (band.includes('偏慢')) patch.vitals.pulse = 55
          else if (band.includes('60–90')) patch.vitals.pulse = 75
        }
        break
      }
      case 'tongue':
        patch.tongue = resolveIds(selected)
        break
      case 'pulse':
        patch.pulse = resolveIds(selected)
        break
      case 'rv_worse':
        patch.worsened = resolveIds(selected)
        break
      case 'rv_signs':
        // 只记录「哪些指标有变化」，具体数值由下一批题重新采集
        break
      case 'notes': {
        const picked = selected.filter((label) => label !== '没有补充')
        // 过敏史单独存字段：处方笺与用药警示都要显示
        if (picked.includes('有药物过敏史')) patch.allergy = custom !== '' ? custom : '患者自述有药物过敏史（具体不详）'
        const contextual = picked.filter((label) => label !== '有药物过敏史')
        if (contextual.length > 0) textBits.push(contextual.join('；'))
        if (custom !== '') textBits.push(custom)
        break
      }
      default: {
        // 症状多选题：选项标签即症状标签
        const ids = resolveIds(selected)
        for (const id of ids) if (!patch.symptoms.includes(id)) patch.symptoms.push(id)
        if (custom !== '') {
          for (const id of resolveIdsInText(custom)) {
            if (!patch.symptoms.includes(id)) patch.symptoms.push(id)
          }
          textBits.push(custom)
        }
      }
    }
    // 记录问过的选项，避免重复提问
    for (const label of selected) {
      const id = resolveId(label)
      if (id !== undefined) patch.asked = [...(patch.asked ?? []), id]
    }
    // 记录问过的题目（复诊问诊据此跳过已答过的题）
    if (typeof answer.id === 'string' && !patch.askedQuestions.includes(answer.id)) {
      patch.askedQuestions.push(answer.id)
    }
  }

  if (textBits.length > 0) patch.notes = textBits.join('；')
  return mergeCase(caseData, patch)
}

/** 预填 JSON（未带 askedQuestions 字段）中，由字段存在推导出的「已问过题目」。 */
export function seedAskedQuestions(raw) {
  const out = []
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
  const own = (obj, key) =>
    obj !== null && typeof obj === 'object' && !Array.isArray(obj) && Object.prototype.hasOwnProperty.call(obj, key)
  // 已经带有 askedQuestions 的是工具往返病历，不按空字段反推，避免把归一化出来的空值误当成已问。
  if (Array.isArray(raw.askedQuestions) || Array.isArray(raw.asked_questions)) return out
  const add = (id) => {
    if (!out.includes(id)) out.push(id)
  }
  const patient = own(raw, 'patient') ? raw.patient : undefined
  if (own(patient, 'name') || own(raw, 'name')) add('name')
  if (
    own(patient, 'age') || own(patient, 'ageBand') || own(raw, 'age') || own(raw, 'ageBand')
  ) {
    add('age')
  }
  if (own(patient, 'sex') || own(raw, 'sex')) add('sex')
  for (const id of ['chief', 'duration', 'context', 'tongue', 'pulse', 'notes']) {
    if (own(raw, id)) add(id)
  }
  // 过敏史与备注共用补充题 notes；只给 allergy 时也把这道题记为已问。
  if (own(raw, 'allergy')) add('notes')
  const vitals = own(raw, 'vitals') ? raw.vitals : undefined
  if (
    own(vitals, 'tempC') || own(vitals, 'temperature') || own(raw, 'temperature') || own(raw, 'tempC')
  ) {
    add('sign_temp')
  }
  if (
    own(vitals, 'sbp') ||
    own(vitals, 'dbp') ||
    own(vitals, 'bp') ||
    own(vitals, 'bloodPressure') ||
    own(vitals, 'pressure') ||
    own(raw, 'bp') ||
    own(raw, 'bloodPressure')
  ) {
    add('sign_bp')
  }
  if (
    own(vitals, 'pulse') ||
    own(vitals, 'heartRate') ||
    own(raw, 'pulseRate') ||
    own(raw, 'pulse_rate')
  ) {
    add('sign_pulse')
  }
  return out
}

/** 病历里已经能回答某道问诊题时的判定。 */
function answeredByCase(questionId, caseData) {
  switch (questionId) {
    case 'name':
      return caseData.patient.name !== ''
    case 'age':
      return caseData.patient.age !== null || caseData.patient.ageBand !== ''
    case 'sex':
      return caseData.patient.sex !== ''
    case 'chief':
      return caseData.chief !== ''
    case 'duration':
      return caseData.duration !== ''
    case 'context':
      return caseData.context.length > 0
    case 'sign_temp':
      return caseData.vitals.tempC !== null
    case 'sign_bp':
      return caseData.vitals.sbp !== null || caseData.vitals.dbp !== null
    case 'sign_pulse':
      return caseData.vitals.pulse !== null
    case 'tongue':
      return caseData.tongue.length > 0
    case 'pulse':
      return caseData.pulse.length > 0
    case 'notes':
      return caseData.notes !== '' || caseData.allergy !== ''
    default:
      return false
  }
}

/** 去掉已经在病历里或已经问过的症状选项；整张卡都问完了就跳过。 */
function pendingOptionQuestion(question, known, asked) {
  const options = (question.options ?? []).filter((option) => {
    const id = resolveId(option.label)
    if (id === undefined) return true
    return !known.has(id) && !asked.has(id)
  })
  const hasKnown = options.some((option) => resolveId(option.label) !== undefined)
  if (!hasKnown) return undefined
  return { ...question, options }
}

/**
 * 某阶段真正还需要问的题：
 *  - 姓名/年龄/主诉/舌脉/指标等已由病历提供的字段不再问；
 *  - 已经回答过的题目（case.askedQuestions）不再问；
 *  - 症状卡里已经阳性或已问过的选项不再出现；
 *  - 整张卡没有可选项时跳过。
 * @param {'intake'|'symptoms'|'symptoms2'|'signs'} stage
 * @param {object} caseData
 * @returns {object[]}
 */
export function pendingQuestionsFor(stage, caseData) {
  const answered = new Set(Array.isArray(caseData?.askedQuestions) ? caseData.askedQuestions : [])
  const known = new Set([
    ...(Array.isArray(caseData?.symptoms) ? caseData.symptoms : []),
    ...(Array.isArray(caseData?.tongue) ? caseData.tongue : []),
    ...(Array.isArray(caseData?.pulse) ? caseData.pulse : [])
  ])
  const asked = new Set(Array.isArray(caseData?.asked) ? caseData.asked : [])
  const out = []
  for (const question of questionsFor(stage)) {
    if (answered.has(question.id) || answeredByCase(question.id, caseData)) continue
    const optionQuestion =
      stage === 'symptoms' ||
      stage === 'symptoms2' ||
      (stage === 'signs' && (question.id === 'tongue' || question.id === 'pulse'))
    if (optionQuestion) {
      const pending = pendingOptionQuestion(question, known, asked)
      if (pending !== undefined) out.push(pending)
    } else {
      out.push(question)
    }
  }
  return out
}

/** 供工具描述用的阶段清单文本。 */
export function stageGuide() {
  return STAGES.map((stage, i) => `${i + 1}. ${stage}（${stageLabel(stage)}）`).join('\n')
}

export { SYMPTOMS }
