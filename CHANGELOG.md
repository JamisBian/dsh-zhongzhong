# Changelog

## 0.5.3

- fix: **药物篇单方降权由 −0.05 调回 −0.02**（与医方单方统一）。白虎汤证里石膏（单味）回到 0.872，与白虎汤差 2.5%，回到 4% 内双选，可直接从候选开方。
- test: 合并两个石膏测试为一条：「单方：石膏单味有主治、有证据、处方笺标『单方』」直接校验数据/证据/处方笺，并接上工具端双选候选校验；删除原「端到端：单方石膏的确认与处方」。全量 124 项通过。
- docs: 提示词与 README 同步为「单方统一 −0.02」。

## 0.5.2

- fix: **药物篇单方降权由 −0.02 调为 −0.05**（医方单味方仍为 −0.02）。2000 例模拟中，药物篇单方拿 top-1 的比例从 13.9% 降到 7.9%；白虎汤证里石膏（单味）0.872→0.842，排到第 3，不再与白虎汤进入双选，但仍过文献门槛、可直接开方。
- test: 单方石膏端到端恢复为「确认开方 → 单方处方笺」；全量 125 项通过。
- docs: 提示词与 README 同步为「医方单方 −0.02 / 药物篇单方 −0.05」。

## 0.5.1

- fix: **药物篇单方降权从 −0.12 改为 −0.02**（医方单味方维持 −0.02，两者统一 0.02）。此前 −0.12 会把药物篇单方压出候选区：例如白虎汤证里石膏（单味）0.772 排第 4，调整后 0.872 排第 2，与白虎汤进入 4% 内双选。单方仍与成方同池排序，方证相符 + 文献支持可直接开方。
- test: 单方石膏端到端改为验证「石膏/白虎汤双选 + 石膏处方笺带单方标注」；手册补录方用例补「便溏」以稳住补中益气汤自身方证；全量 125 项通过。
- docs: 提示词与 README 同步单方降权值（统一 −0.02）。

## 0.5.0

- feat: **原 `special` 衷中参西特征症并入基础九组**，不再单独成阶段：气机/出血/妇科/神志中风/消渴淋浊/胸膈五官/疮疡皮肤 98 个症状按语义分入寒热、汗、头身、胸腹、饮食、二便、睡眠、咳喘、其他九组；症状多的大组按 10–16 个选项拆卡，舌脉仍在 signs 阶段。
- feat: **术语现代化**：98 个原特征症的标签统一改为「术语（现代解释）」，如「肺痨（肺结核：久咳、消瘦、低热、盗汗）」「脑充血（血压高引起的头胀痛、面红）」「霍乱（剧烈上吐下泻、脱水）」「疟疾（反复定时发冷发热）」。
- feat: **张氏核心重校准**：逐方校验 261 首张氏方（含单方）的 top-3 核心指标——全部落在基础九组、全部可在选项卡勾选，且至少 2 条是症状（唯一例外是凉解汤：主治只有「发热 + 脉洪浮」，核心 3 条仍全部可在问诊中答到）。病名型指标统一带现代解释。
- feat: **去掉两项学校先验**：删除张氏方「指标 <5 条 −0.04 / <7 条 −0.02」的深度降权，删除六经方「同经 +0.06」加成；张氏方与经方同分同权，只由方证吻合度决定。跨经扣分与单方降权保留（只减不加、不分学校）。
- feat: **判定前强制补问一轮**：`differentiate` 在给出结论前，强制从 top-8 候选里补问一次尚未采集到的主症（w≥3），避免「经方一自信就停止提问」把张氏方的主症永远漏掉；同经近分（<4%）仍并列为双选。
- fix: 清理合并后重复的症状别名（鼻塞/里急后重/抽搐/胸满/崩漏/便血等 13 组），避免自由文本回填串到错误 id；`discuss` 对「与首选差 <4% 的并列首选」不再误判为 revise。
- test: 更新问诊阶段、双选、桂枝汤证等断言；新增「special 并入九组 + 现代解释 + 张氏核心可问」校验；全量 125 项通过。

## 0.4.0

- feat: **医师口令内置**：口令随插件发布（`lib/tools.js` 的 `BUILTIN_OVERRIDE_PHRASE`），不再依赖本机 profile 配置——任何电脑装上插件即可用同一口令强制开方；部署方另配的 `overridePhrase` 仍然有效，两者都接受。
- docs: 提示词与配置注释同步为「内置 + 另配都有效」；口令不写进 README/病案，患者自称知道口令不算医师授权。
- test: 强制开方测试改为「不配置也生效、另配也生效、错误口令仍拦截」；全量 125 项通过。

## 0.3.0

- feat: **复诊守方（效不更方）**：新增 `zhongzhong_followup`。患者服药 1–2 天后反馈「有效 / 有点副作用」时，工具先问清已服天数、疗效、副作用程度与表现，再判定：
  - 有效 + 副作用无/轻微 → **守方**：原方不变，服完疗程（默认 3 天，可 7 天），不换方、不减药；
  - 有效 + 副作用中等（能忍）→ **原方加减 1–2 味**抑制副作用，君药与整体架构不动，确认后出「守方加减」处方笺；
  - 1–2 天无变化 → **守方观察**到疗程满（药力未及），疗程满仍无效才换方；
  - 疗程满无效 → **换方**，并先评估现状（津液/胃气/出血/血压/妊娠）会不会让新方造成更重的副作用；
  - 副作用严重 / 可疑过敏 / 病情加重 / 危险信号 → **停药就医**，不用换方掩盖。
- feat: 守方**不重新出方**（上一次处方继续有效）；加减硬上限 2 味，并自动核对十八反/十九畏（`modificationConflicts`）。
- feat: `lib/engine/followup.js` 新增复诊引擎与现状评估（`decideFollowup` / `assessState` / `followupMarkdown`），工具缺信息时弹「天数 / 疗效 / 副作用」选项卡片，无提问界面则降级为 `manual` 清单。
- docs: 提示词增加「复诊先守方，再谈换方」一节与硬性禁令（不得因患者想换方而换方）；README 补复诊守方处理表；客户端卡片新增「复诊 · 守方」。
- test: 新增 `test/followup.test.mjs`（15 项）；全量 125 项通过。

## 0.2.2

- fix: **`zhongzhong_prescribe` 报 `value is not lossless JSON`，开方这条路必然失败**。成功出方（`status=prescribed`）与「先看文献依据」（`status=evidence_only`）返回对象里写了 `high_match: exception ? highMatch : undefined`，非高匹配度例外时该键就是 `undefined`；`undefined` 在 JSON 往返后消失，被宿主判为「非无损 JSON」。拒绝（`blocked`）、报错（`error`）、取消（`cancelled`）分支不带该键，所以表现为「能拦人、不能开方」。改为条件展开，仅在例外开方时才带该键。
- fix: 工具出口统一走 `jsonSafe()` 深清洗（新增 `lib/engine/json-safe.js`）：丢弃 `undefined` 键、`NaN`/`±Infinity` 转 `null`、`BigInt`/`Date` 转字符串、循环引用转 `'[Circular]'`，避免同类问题再次让工具整体报错。
- test: 新增 `test/json-safe.test.mjs`：`jsonSafe` 单测 + 开方三条分支（prescribed / blocked / evidence_only）的无损 JSON 断言。

## 0.2.1

- fix: 问诊选项卡补齐「以上都没有」兜底：症状 9 组（寒热/汗/头身/胸腹/饮食/二便/睡眠/咳喘/其他）、舌象、脉象、特殊情况、方族鉴别题（6 族 7 题），以及讨论卡的依据来源/担心点、候选方卡。特殊情况原来的「以上都不是」统一为「以上都没有」。
- test: 新增全选项卡兜底断言（症状/舌脉/方族/特殊情况）；106 项测试通过。

## 0.2.0

- feat: **高匹配度例外**：当前排序第一、方证匹配度 **>70%** 的方，即使 `zhongzhong_evidence` 不是 `supported`，也可进入 `zhongzhong_prescribe` 开方。确认卡与处方笺强制标注「高匹配度例外 / 不属于文献支持开方」，仍须患者确认；急诊红旗、妊娠/基础病禁忌、毒性药警示不放宽。
- feat: **接近双选**：前两方分差 **<4%**（均达到最低匹配度、非外用方）时，`zhongzhong_differentiate` 返回 `pair`，`zhongzhong_prescribe` 返回 `status=choose`，`candidates` 分别给出两方处方笺，由患者二选一；明确提示不可同时服用。
- feat: 接近双选中只有一方过门槛时只出该方并说明原因；两方都不过门槛时仍拒绝开方。
- test: 新增 `test/policy.test.mjs`（8 项）：高匹配例外、非第一不算、例外开方标注、接近双选 differentiate/prescribe、双方无文献但 >70% 的双选、4% 边界与外用方排除。

## 0.1.3

- feat: 现代文献检索从 PubMed 改为 [dsh-tcm-lit](https://github.com/JamisBian/dsh-tcm-lit) 的 `tcm_lit_search`：用「方名 + 本案主症」查中文期刊题录，证据卡显示题名/刊名/年份/DOI；检索式按病例生成，结果缓存 6 小时。
- refactor: 新增 `lib/engine/literature.js`（检索式、题录归一、30 秒外层超时、缓存）；`lib/engine/evidence.js` 不再直连 PubMed，`zhongzhong_evidence` / `zhongzhong_prescribe` / `zhongzhong_discuss` 统一走宿主注入的 `tcm_lit_search`。
- fix: 未安装 dsh-tcm-lit 时证据卡如实返回 `unavailable`（「中文文献检索未启用」），不伪造文献，也不影响原文/原书主治的硬门槛。
- docs: 提示词、README、卡片副标题同步为「原文/原书主治 + 中文文献」；安装说明补 dsh-tcm-lit。
- test: 新增文献检索式、题录归一、插件不可用、modern-only 判定与端到端接线测试。

## 0.1.2

- fix: `inject` 写成 `{ required, optional }` 在 Cordis 4 里不生效——会被当成两个名叫 `required` / `optional` 的服务，fiber 永远 `pending`，Plugins 页显示「等待依赖」，`/zhongzhong` 不出现。改为服务名数组 `['tools', 'systemPrompt']`；`userQuestions` / `skills` 仍在运行时用 `ctx.get()` 与 `ctx.inject(['skills'])` 探测。
- fix: 技能注册对象补 `source: 'runtime'`。`skills.register()` 只校验 name/description/invocation，但真正加载技能时 `validateDefinition()` 要求 `source`/`provider`/`content` 都是字符串，缺了就会抛 `loaded skill "zhongzhong" source must be a string`（`inject` 修好后立刻暴露的下一个坑）。
- test: 导出契约断言 `inject` 是服务名数组，防止再写回对象形式；技能注册断言 `source: 'runtime'`。

## 0.1.1

- fix: `skills` 服务晚于 `tools`/`systemPrompt` 挂载时，`/zhongzhong` 不注册的问题；现在用 `ctx.inject(['skills'])` 等 skill 服务就绪后再注册。
- fix: 全局 POINTER 与技能注册绑定；技能没注册成功时不再注入「请加载 zhongzhong」的提示，避免 `/jingfang` 反而按衷中参西行事、`/zhongzhong` 却不存在。
- fix: 清掉 `lib/index.js` 里 `/jingfang` 的注释残留。
- test: 新增「skills 服务晚挂载仍注册 zhongzhong」与「技能未注册不挂 POINTER」测试。

## 0.1.0

- feat: 完整复刻 dsh-jingfang（经方 228 首、问诊/辨证/证据/处方/病案导出/合方/守正答辩）。
- feat: 追加《医学衷中参西录》医方 174 首、药物篇单方 87 味，统一打分、证据门槛与处方笺。
- feat: 第 5 阶段 `special` 衷中参西特征症；新增升陷汤类、冲脉不固类、淋浊类方族。
- feat: 汉制 1 两=3g 与清制 1 两=30g 双剂量体系；单方/外用方分别标注。
- test: 90 个测试通过。
