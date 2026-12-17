// dsh-zhongzhong host half
//
// 中医衷中参西问诊插件：把「问诊 → 辨证 → 文献核查 → 开方」做成可执行的状态机。
// 方剂库 = 经方 + 《医学衷中参西录》自拟方 + 药物篇单方，统一打分与门禁。
// 依赖全部内联，不 import @deepseek-ai/* —— 插件装进 profile 后没有那套依赖。

import { registerZhongzhongTools } from './tools.js'
import { PROMPT, POINTER } from './prompt.js'

/** Cordis 插件名，必须与 cordis.patch.yml 中的行名一致。 */
export const name = 'dsh-zhongzhong'

/**
 * Cordis 4 的 `inject` 只接受「服务名数组」或「服务名 → 拦截配置」的对象；
 * `{ required, optional }` 是 Koishi 的写法，这里会被当成两个名叫 required /
 * optional 的服务，fiber 永远停在 pending（Plugins 页显示「等待依赖」）。
 *
 * 必需：工具注册表、系统提示词。
 * 可选：userQuestions、skills —— 不进 inject，运行时用 ctx.get() 探测，
 *   skills 再用 ctx.inject(['skills']) 等它挂载；拿不到就降级。
 */
export const inject = ['tools', 'systemPrompt']

/** 运行时技能名：用户可用 `/zhongzhong` 直接唤起。 */
export const SKILL_NAME = 'zhongzhong'

/** 提示词段落名与顺序（100–199 是工具指引区）。 */
export const SECTION = { name: 'zhongzhong:workflow', order: 120 }

/**
 * 插件配置（写在 profile 的 cordis.patch.yml 里，不随仓库发布）。
 *
 * @property {string} [overridePhrase] 额外医师口令：内置口令随插件发布（任何电脑生效），
 *   这里配的口令同样有效，两者都接受；模型在 zhongzhong_prescribe 里带上口令才会放行，
 *   并强制加注「医师参考方」警示。口令不写进 README/病案，避免普通患者误用。
 * @property {boolean} [allowCombine] 是否允许合方，默认 true。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{overridePhrase?: string, allowCombine?: boolean}} [config]
 */
export function apply(ctx, config = {}) {
  registerZhongzhongTools(ctx, config)

  // 全局只留一句「什么时候该用」，完整流程放进技能，避免污染普通会话。
  // 这句 POINTER 必须和技能一起出现：如果技能没注册成功却先注入了 POINTER，
  // 模型会被告知「加载 zhongzhong」，但 /zhongzhong 菜单里根本没有这个技能——
  // 表现就是「/jingfang 反而启动了 zhongzhong」。
  const own = (run) => (typeof ctx.effect === 'function' ? ctx.effect(run) : run())
  let advertised = false
  const advertise = () => {
    if (advertised) return
    advertised = true
    own(() =>
      ctx.systemPrompt.section({
        name: SECTION.name,
        order: SECTION.order,
        text: POINTER
      })
    )
  }

  // 用户可输入 /zhongzhong 唤起；模型也可在识别到中医诉求时自行加载。
  //
  // 注意：`skills` 是 optional 服务。DSH 0.2.x 的 Web/桌面组合里，skill 注册表
  // 可能比 tools/systemPrompt 晚一步挂载；只 `ctx.get('skills')` 一次会拿到
  // undefined，技能就永久不注册（菜单里没有 /zhongzhong）。
  // 这里先试当前服务，拿不到就用 `ctx.inject(['skills'])` 等它挂载后再注册。
  //
  // `source` 不能省：注册时只校验 name/description/invocation，但真正加载技能时
  // `validateDefinition()` 要求 source/provider/content 都是字符串，缺了就会报
  // `loaded skill "zhongzhong" source must be a string`。
  const skill = {
    name: SKILL_NAME,
    description: '中医衷中参西接诊：先问诊（选项列表）→ 方证辨证（经方 + 衷中参西录方 + 单方）→ 文献核查/高匹配例外 → 确认后开方；支持 `/zhongzhong` 后附 JSON 预填病历（已有内容与 asked 选项不再重问）；输出附完整 final_data（含 worsened/askedQuestions/boosts/familyAnswers/selectedFormula 等内部状态）；方族答案、boost 与选方结果写回 case（重入不重复问）；服药后复诊走「效不更方」，先核对是否按方服用（未按说明先纠正用法，不归因于方剂），加减一两味再谈换方；副作用严重停药后转下一轮问诊，只补问新出现或变化的情况；前两方分差 <4% 时分别出方由患者二选一；含守正答辩。用户提到中医、经方、张锡纯、衷中参西、身体不适、想开方时使用。',
    whenToUse: '中医问诊、经方辨证、张锡纯方、衷中参西录方、单方、方剂咨询、症状自查、服药后复诊',
    source: 'runtime',
    content: PROMPT,
    invocation: { modelInvocable: true, userInvocable: true }
  }
  const attachSkill = (service) => {
    if (service === undefined || typeof service.register !== 'function') return false
    own(() => service.register(skill))
    advertise()
    return true
  }
  const current = () => (typeof ctx.get === 'function' ? ctx.get('skills') : ctx.skills)
  if (!attachSkill(current())) {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['skills'], (scoped = ctx) => {
        const service = typeof scoped.get === 'function' ? scoped.get('skills') : scoped.skills
        attachSkill(service)
      })
    } else {
      // 旧版 Cordis 没有 ctx.inject：保留原来的「先挂 POINTER」行为。
      advertise()
    }
  }
}

export { registerZhongzhongTools }
