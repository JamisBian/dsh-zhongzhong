// 原书「方后加减」解析与应用
//
// 《医学衷中参西录》的方后加减写在方论开头（解析产物里的 usage 字段），
// 例如理郁升陷汤：「胁下撑胀，或兼疼者，加龙骨、牡蛎(皆不用)各五钱」。
// 这里把这类条件句整理成结构化规则，并在有把握的证候映射上自动应用到处方。
//
// 规则结构：
//   { condition, symptoms, add:[组成项], remove:[药名], replace:[{from,to}], double:[药名], modify:[未结构化文本], text }
// 只有 symptoms 非空、且 modify 为空的规则才会自动应用；其余保留为参考，避免
// 只做一半加减（例如「倍山药，加牛蒡子」只加不减量）。

import { canonicalHerb } from '../data/herbs.js'

const CN_DIGIT = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
const DOSE_UNITS = '两钱分斤枚个片条具粒对只张叶茎根支滴厘瓦撮升合寸尺丸锭块朵足'
const DOSE_UNIT_RE = new RegExp(`[${DOSE_UNITS}]`)
const DOSE_RE = new RegExp(`(半|[一二两三四五六七八九十百零\\d]+(?:\\.[\\d]+)?)\\s*([${DOSE_UNITS}])`, 'g')
const DOSE_START_RE = new RegExp(`(?:数|半|[一二两三四五六七八九十百零\\d]+(?:\\.[\\d]+)?)\\s*[${DOSE_UNITS}]`)

function cnNumber(input) {
  const s = String(input ?? '').trim()
  if (s === '') return null
  if (s === '半') return 0.5
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s)
  // 「五六钱」这类表示约数的并列数字不当作 56。
  if (/^[一二三四五六七八九]{2,}$/.test(s)) return null
  if (s.includes('十')) {
    const [a, b] = s.split('十')
    const tens = a === '' ? 1 : CN_DIGIT[a]
    const ones = b === '' ? 0 : CN_DIGIT[b]
    return tens === undefined || ones === undefined ? null : tens * 10 + ones
  }
  let value = 0
  for (const ch of s) {
    const d = CN_DIGIT[ch]
    if (d === undefined) return null
    value = value * 10 + d
  }
  return value
}

/** 把「五钱」「数钱」「五六钱」「各三钱下之」这类剂量文字转成组成项可用的字段。 */
function parseDoseText(raw) {
  const s = String(raw ?? '').replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '')
  if (s === '') return {}
  if (/[数几]|少许|适量|不拘|随证|酌|或至|分之/.test(s)) return { text: s }
  if (/^[一二三四五六七八九]{2}/.test(s)) return { text: s }
  const matches = [...s.matchAll(DOSE_RE)]
  if (matches.length !== 1) return { text: s }
  const m = matches[0]
  const value = m[1] === '半' ? 0.5 : cnNumber(m[1])
  if (value === null) return { text: s }
  const after = s.slice(m.index + m[0].length)
  return { dose: [{ unit: m[2], value: after.startsWith('半') ? value + 0.5 : value }] }
}

function cleanToken(token) {
  return String(token ?? '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .replace(/^[，,、；;]+|[，,、；;]+$/g, '')
    .trim()
}

function makePart(info, token, doseText, dose, notes) {
  const rawInner = [doseText, ...notes].filter((x) => x !== '').join('，')
  return {
    herb: info.herb,
    prep: '',
    raw: rawInner === '' ? token : `${token}(${rawInner})`,
    ...(dose.dose === undefined ? { text: dose.text ?? (doseText === '' ? '随证酌用' : doseText) } : { dose: dose.dose })
  }
}

function parseSingleHerbToken(token, notes) {
  const clean = cleanToken(token)
  if (clean === '') return undefined
  const match = DOSE_START_RE.exec(clean)
  const herbText = match === null ? clean : clean.slice(0, match.index)
  const doseText = match === null ? '' : clean.slice(match.index)
  const info = canonicalHerb(cleanToken(herbText))
  if (info === undefined) return undefined
  return makePart(info, cleanToken(herbText), doseText, parseDoseText(doseText), notes)
}

/** 解析「加……」子句，支持「A、B各X」「A X」两种常见写法。 */
function parseAddClause(raw) {
  const notes = [...String(raw).matchAll(/[（(]([^）)]*)[）)]/g)]
    .map((m) => m[1].trim())
    .filter((x) => x !== '')
  const bare = String(raw).replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '').trim()
  if (bare === '') return []
  if (bare.includes('各')) {
    const at = bare.indexOf('各')
    const herbsPart = bare.slice(0, at)
    const doseText = bare.slice(at + 1)
    const dose = parseDoseText(doseText)
    return herbsPart
      .split(/[、，,]/)
      .map((token) => cleanToken(token))
      .filter((token) => token !== '')
      .map((token) => {
        const info = canonicalHerb(token)
        return info === undefined ? undefined : makePart(info, token, doseText, dose, notes)
      })
      .filter((part) => part !== undefined)
  }
  return bare
    .split(/[、，,]/)
    .map((token) => parseSingleHerbToken(token, notes))
    .filter((part) => part !== undefined)
}

/** 解析「去/减……」子句里的药名。 */
function parseRemoveClause(raw) {
  const bare = String(raw).replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '')
  const doseStart = new RegExp(
    `(?:[一二两三四五六七八九十百零\\d]+(?:钱|[${DOSE_UNITS}]|分之[一二两三四五六七八九十百零\\d]+|分之一)|半)`
  ).exec(bare)
  const herbText = doseStart === null ? bare : bare.slice(0, doseStart.index)
  const out = []
  for (const token of herbText.split(/[、，,]/)) {
    const info = canonicalHerb(cleanToken(token))
    if (info === undefined) continue
    if (!out.includes(info.herb)) out.push(info.herb)
  }
  return out
}

function parseReplaceClauses(action) {
  const out = []
  for (const m of String(action).matchAll(/以([^，,；;。]+?)易([^，,；;。]+)/g)) {
    // 原书「以 A 易 B」= 用 A 替换 B。
    const by = canonicalHerb(cleanToken(m[1]))
    const removed = canonicalHerb(cleanToken(m[2]))
    if (by === undefined || removed === undefined) continue
    out.push({ from: removed.herb, to: by.herb })
  }
  return out
}

/** 条件文字 → 症状 id。只映射含义明确、可直接对应的条件；其余留空。 */
function conditionSymptoms(condition) {
  const text = String(condition ?? '').trim()
  // 「服数剂后」「服之觉热」「病未全愈」是服药后的复诊条件，不按初诊症状自动加。
  if (/^服|服.*后|服之|数剂后|病未全愈/.test(text)) return []
  const ids = []
  const add = (...list) => {
    for (const id of list) if (!ids.includes(id)) ids.push(id)
  }
  if (/胁下.*(?:撑胀|胀|疼|痛)|胁肋.*(?:胀|满|疼|痛)|胸胁.*(?:胀|满|疼|痛)/.test(text)) {
    add('hypochondriac')
  }
  if (/^喘$|^喘者$/.test(text)) add('wheezing')
  if (/溺血|尿血/.test(text)) add('hematuria')
  if (/^(热|热甚|热多|灼热不退|心中热甚)$/.test(text)) {
    add('fever', 'tidal_fever', 'heat_chest', 'pulse_rapid')
  }
  if (/^凉$|^寒甚$/.test(text)) add('aversion_cold', 'chill_body', 'cold_limbs')
  if (/^脉象热$/.test(text)) add('pulse_rapid')
  if (/^(气分虚甚|气分虚极下陷)$/.test(text)) add('qi_sinking', 'fatigue', 'breathing_effort')
  if (/^汗多$/.test(text)) add('spontaneous_sweat', 'profuse_sweat', 'night_sweat')
  if (/^滑泻$/.test(text)) add('diarrhea', 'loose_stool', 'chronic_diarrhea')
  if (/^疟初起$/.test(text)) add('malaria')
  if (/^单赤带$/.test(text)) add('bloody_leukorrhea')
  if (/^单白带$/.test(text)) add('leukorrhea')
  // 单赤痢 / 单白痢 / 血痢 在现有问诊选项里没有细分，暂不自动应用，保留为原书参考。
  if (/^脉滑有痰$/.test(text)) add('pulse_slippery', 'phlegm_rattle')
  if (/^心因热怔忡$/.test(text)) add('palpitation', 'heat_chest')
  if (/^将成肺痈$/.test(text)) add('foul_sputum')
  if (/^大怒之后，因肝气冲激血崩$/.test(text)) add('metrorrhagia')
  return ids
}

/** 把不带「者」的条件句（如「单赤痢加生地榆二钱」）切出来。 */
function splitNoZheClauses(segment) {
  const chunks = segment.split(/[，,]/).map((s) => s.trim()).filter((s) => s !== '')
  const groups = []
  let buffer = []
  const actionAtStart = /^(?:又|再|更)?(?:加|去|减|倍|以[^，,；;。]*?易)/
  const actionAnywhere = /(?:加|去|减|倍|以[^，,；;。]*?易)/
  for (const chunk of chunks) {
    let condition = ''
    let action = ''
    if (actionAtStart.test(chunk)) {
      condition = buffer.join('，')
      action = chunk
      buffer = []
    } else {
      const match = actionAnywhere.exec(chunk)
      if (match !== null && match.index > 0) {
        condition = chunk.slice(0, match.index).trim()
        action = chunk.slice(match.index).trim()
        buffer = []
      } else {
        buffer.push(chunk)
      }
    }
    if (action === '') continue
    if (
      condition === '' ||
      condition.length > 30 ||
      /此方|此汤|即|一方|原方|服之|服后|数剂后|病未全愈|煎|煮|为丸|为末|送服/.test(condition)
    ) {
      continue
    }
    groups.push({ condition, actions: [action] })
  }
  return groups
}

/** 按「者」从句切出条件与加减动作；没有「者」的简单条件句再走兜底解析。 */
function splitUsageClauses(usage) {
  const groups = []
  const text = String(usage ?? '').replace(/\t/g, ' ').replace(/\u3000/g, ' ')
  for (const segment of text.split(/[；。]/)) {
    if (!segment.includes('者')) {
      groups.push(...splitNoZheClauses(segment))
      continue
    }
    const chunks = segment.split(/[，,]/).map((s) => s.trim()).filter((s) => s !== '')
    let buffer = []
    let current
    for (const chunk of chunks) {
      const at = chunk.indexOf('者')
      if (at >= 0) {
        const before = chunk.slice(0, at).trim()
        const after = chunk.slice(at + 1).trim()
        const condition = [...buffer, before].filter(Boolean).join('，').replace(/^(若|如|倘若)/, '').trim()
        current = { condition, actions: after === '' ? [] : [after] }
        buffer = []
        groups.push(current)
      } else if (current !== undefined) {
        current.actions.push(chunk)
      } else {
        buffer.push(chunk)
      }
    }
  }
  return groups
}

/**
 * 把原书 usage 文本解析为结构化方后加减规则。
 * @param {string} usage
 * @returns {Array<{condition:string, symptoms:string[], add:object[], remove:string[], replace:object[], modify:string[], text:string}>}
 */
export function parseUsageRules(usage) {
  const out = []
  for (const group of splitUsageClauses(usage)) {
    const action = group.actions.join('，').replace(/^[，,；;]+|[，,；;]+$/g, '').trim()
    if (action === '' || group.condition === '') continue
    const add = []
    for (const m of action.matchAll(/加([^，,；;。]+)/g)) add.push(...parseAddClause(m[1]))
    const remove = []
    const modify = []
    for (const m of action.matchAll(/(?:去|减)([^，,；;。]+)/g)) {
      if (/分之一|减半|一半/.test(m[1])) {
        if (!modify.includes(m[0])) modify.push(m[0])
        continue
      }
      remove.push(...parseRemoveClause(m[1]))
    }
    const replace = parseReplaceClauses(action)
    const double = []
    for (const m of action.matchAll(/([\u4e00-\u9fa5]{1,8}?)(?:须|宜|当)?加倍/g)) {
      const info = canonicalHerb(cleanToken(m[1]))
      if (info !== undefined && !double.includes(info.herb)) double.push(info.herb)
    }
    for (const m of action.matchAll(/倍([\u4e00-\u9fa5]{1,8})/g)) {
      const info = canonicalHerb(cleanToken(m[1]))
      if (info !== undefined && !double.includes(info.herb)) double.push(info.herb)
    }
    for (const m of action.matchAll(/改用[^，,；;。]*/g)) {
      if (!modify.includes(m[0])) modify.push(m[0])
    }
    if (add.length === 0 && remove.length === 0 && replace.length === 0 && double.length === 0 && modify.length === 0) {
      continue
    }
    out.push({
      condition: group.condition,
      symptoms: conditionSymptoms(group.condition),
      add,
      remove,
      replace,
      double,
      modify,
      text: action
    })
  }
  return out
}

/** 当前病历能匹配、且能完整执行的方后加减规则。 */
export function matchedUsageRules(caseData, formula) {
  const rules = Array.isArray(formula?.usageRules) ? formula.usageRules : parseUsageRules(formula?.usage)
  const symptoms = new Set(Array.isArray(caseData?.symptoms) ? caseData.symptoms : [])
  return rules.filter(
    (rule) =>
      Array.isArray(rule.symptoms) &&
      rule.symptoms.length > 0 &&
      rule.symptoms.some((id) => symptoms.has(id)) &&
      (!Array.isArray(rule.modify) || rule.modify.length === 0)
  )
}

/** 把匹配到的方后加减应用到方剂组成，返回新方剂对象与命中的规则。 */
export function applyUsageRules(caseData, formula) {
  const rules = matchedUsageRules(caseData, formula)
  if (rules.length === 0) return { formula, applications: [] }
  let composition = (formula.composition ?? []).map((part) => ({ ...part }))
  for (const rule of rules) {
    const remove = new Set(Array.isArray(rule.remove) ? rule.remove : [])
    if (remove.size > 0) composition = composition.filter((part) => !remove.has(part.herb))
    for (const rep of Array.isArray(rule.replace) ? rule.replace : []) {
      const at = composition.findIndex((part) => part.herb === rep.from)
      if (at >= 0) composition[at] = { ...composition[at], herb: rep.to, raw: `${rep.to}（原${rep.from}）` }
    }
    for (const herb of Array.isArray(rule.double) ? rule.double : []) {
      const at = composition.findIndex((part) => part.herb === herb)
      if (at < 0) continue
      const part = composition[at]
      if (Array.isArray(part.dose)) {
        composition[at] = { ...part, dose: part.dose.map((d) => ({ ...d, value: d.value * 2 })) }
      }
    }
    for (const part of Array.isArray(rule.add) ? rule.add : []) {
      if (!composition.some((existing) => existing.herb === part.herb)) composition.push({ ...part })
    }
  }
  return { formula: { ...formula, composition }, applications: rules }
}

/** 给处方笺用的一行说明。 */
export function usageRuleLabel(rule) {
  return rule.condition === '' ? `方后加减：${rule.text}` : `方后加减（${rule.condition}）：${rule.text}`
}

// 供测试/生成脚本使用的内部辅助。
export const __internal = { parseDoseText, parseAddClause, parseRemoveClause, conditionSymptoms, DOSE_UNIT_RE }
