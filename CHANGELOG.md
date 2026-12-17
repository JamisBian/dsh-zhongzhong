# Changelog

## 0.5.12

- fix: **打通方族 boost 的分数口径**。`case.js` 新增 `boosts` / `familyAnswers` / `selectedFormula` 状态；`rankFormulas` 默认读取 `case.boosts`，`scoreFormulaWithBoosts` 统一给 `evidence`、高匹配度例外与 `prescribe` 使用，选方、证据核查、开方不再各自算一套分数。
- fix: **方族答案与选方结果写回 case**。方族鉴别题答案写入 `familyAnswers`、问题记入 `askedQuestions`；`choose_formula` 选择写入 `selectedFormula`；`choose_near_tie` 通过新参数 `selected_formula` 回传并写回。同一份病历重入时不再重复问方族题、选方卡或二选一。
- docs: 提示词、README、工具描述同步 boost 持久化与 `selected_formula` 用法。
- test: 新增 3 项（方族 boost 持久化与 evidence/highMatch 同口径、接近双选选择写回与重入、病历状态合并）；全量 149 项通过。

## 0.5.11

- feat: **数据层保留原书 `usage`，并生成结构化 `usageRules`**。新增 `lib/engine/usage-rules.js`，把「胁下撑胀，或兼疼者，加龙骨、牡蛎各五钱」这类方后加减解析为 `{ condition, symptoms, add, remove, replace, double, modify, text }`；支持加药、去药、以 A 易 B、倍量（含「甘草须加倍」）。`scripts/gen-zhongzhong.mjs` 生成方剂时写入 `usage` 与 `usageRules`。
- feat: **其他方剂同样自动应用方后加减**。26 首方解析出 35 条规则，其中 20 首方、26 条规则有明确证候映射，`buildSheet` / `zhongzhong_prescribe` 会按症状把药物并入处方组成表，并在加减行与 `sheet.usageApplications` 标注。除理郁升陷汤（胁肋胀满 → 龙骨、牡蛎）外，还包括升陷汤、十全育真汤、玉烛汤、宣解汤、加味小柴胡汤、清带汤等。复诊条件、症状库无法区分的细分证候不自动应用。
- fix: 药名表补入 `苦参`（清带汤「单赤带」加味用）。
- docs: 提示词、方剂详情与 README 同步 `usage` / `usageRules` 与自动应用规则。
- test: 新增 3 项（数据/规则解析与 buildSheet 自动加味；zhongzhong_prescribe 端到端「胁肋胀满 → 龙骨、牡蛎」；其他方剂的加/去/倍量/替换自动应用），全量 146 项通过。

## 0.5.10

- fix: **`final_data` 保留完整内部状态**。`finalCaseData()` 改为返回完整归一化病历，不再剥离 `worsened`、`askedQuestions` 等字段；下次把同一份数据作为 `case` 传回时，已问内容与辨证结果可完全复现。
- docs: 提示词与 README 同步要求原样复制内部字段、不得删除或清空；技能描述更新为完整 `final_data`。
- test: 更新最终数据测试，校验内部字段顺序与值，并把 `final_data` 原样回传后校验 `verdict` 与 `final_data` 一致；全量 143 项通过。

## 0.5.9

- feat: **工具输出附最终数据**。`case.js` 新增 `finalCaseData()`，按 `/zhongzhong` 输入 JSON 的字段格式序列化病历（patient / chief / duration / vitals / symptoms / tongue / pulse / notes / allergy / context / asked），不包含 `askedQuestions`、`worsened` 等内部状态。
- feat: **所有拿到病历的工具返回自动带 `final_data`**，并在模型可见输出末尾追加「最终数据（输入格式）」JSON 代码块；`evidence` / `prescribe` / `export` 等不改写 case 的工具回退使用入参 case，保证最后一步也能拿到完整数据。
- docs: 提示词新增「最终数据输出」硬性规则，要求模型每次最终答复末尾原样复制最近一次 `final_data` 代码块；技能描述、README 同步说明。
- test: 新增 1 项（最终数据字段顺序、空值保留、排除内部状态、渲染代码块；无 case 的方剂详情不附），全量 143 项通过。

## 0.5.8

- feat: **支持 `/zhongzhong` 后附 JSON 预填病历**。格式与内部 `case` 一致（patient / chief / duration / vitals / symptoms / tongue / pulse / notes / allergy / context / asked），示例与字段说明见 README。预填字段直接使用，不再重复询问。
- feat: **`zhongzhong_consult` 跳过已采集内容**：根据病历已有字段、已答题目（`case.askedQuestions`）和已问选项（`case.asked`）过滤问诊卡；整张卡没有可选项时跳过。预填 JSON 未带 `askedQuestions` 时，由已有字段推导已问题目，避免把空值误当成未问。
- feat: **资料齐全时直接辨证**：主诉、症状、舌象、脉象都有时，`consult` 不再弹 intake/symptoms/signs 重问，提示直接调用 `zhongzhong_differentiate`；一整批下发过的题目会记入 `askedQuestions`，再次进入同一阶段不重复问。
- docs: 提示词、技能描述、工具说明与 README 新增 `/zhongzhong` 预填 JSON 规则；JSON 中已给出的字段与 `asked` 选项都视为已采集。
- test: 新增 3 项（完整样例 JSON 不重问、`asked` 选项过滤、同阶段重复进入不重问），全量 142 项通过。

## 0.5.7

- feat: **复诊先核对「是否按处方说明服用」**。`zhongzhong_followup` 新增 `fu_usage` 问题与 `adherence` / `usage` 参数，采集漏服、剂量/次数不对、煎法/服法不对、自行加服其他药等用法偏差。
- feat: **未按说明服用时先纠正用法，不直接加减或换方**。`decideFollowup` 新增 `status=usage`：副作用或无效先考虑用法偏差，不能直接归因于方证；严重副作用仍先停药并转下一轮问诊，但结论会注明「可能是用法偏差造成或加重」。用法偏差同时写入病历备注，`revisit` 不重复问、辨证时保留归因。
- docs: 提示词与 README 同步「先问是否按方服用、未按说明先纠正用法」；提示词新增硬性禁令：未按说明时不许直接加减/换方或把副作用归因于方剂。
- test: 新增 5 项（用法选项回填、未按说明先纠用法不加减、严重副作用+未按说明仍停药并注明原因、工具不生成加减处方、缺用法先补问后加减），全量 139 项通过。

## 0.5.6

- feat: **副作用严重停药后不再止步于「停药」**。`zhongzhong_followup` 在该分支返回 `status=stop` 的同时带 `reconsult=true`、`next_stage=revisit`，提示进入下一轮问诊；复诊里已采集的副作用表现会映射成症状并入 `case.symptoms`。
- feat: **`zhongzhong_consult` 新增 `stage="revisit"`**：沿用已有病历，不重问 intake、既往症状组和已测指标，只补问三类新变化——原有症状是否加重（`rv_worse`）、有无新出现的不适（`rv_new`，选项排除已记录的阳性症状）、哪些指标有变化（`rv_signs`，仅对选了「有变化」的舌/脉/体温等重新采集）。问过的复诊题记入 `case.askedQuestions`，再次进入 `revisit` 不重复提问；舌象/脉象按新值替换而非新旧叠加。
- fix: `case.js` 新增 `worsened`、`askedQuestions` 字段（归一化/合并/摘要同步）；`applyAnswers` 记录已问题目 ID，供复诊问诊跳过。
- docs: 提示词增加「下一轮问诊（revisit）」一节；README 更新复诊流程与工具说明。
- test: 新增 4 项（严重副作用转下一轮问诊、随访症状并入病历、revisit 只问新变化且二次不重复、manual 复诊题清单），全量 134 项通过。

## 0.5.5

- feat: **年龄改为直接填写周岁**，不再让人从「18–30岁 / 31–45岁…」里挑。`parseAge` 认 `43`、`43岁`、`四十三`、`十八周岁`，超出 1–120 不采纳；题目只保留一个「不便填写」作跳过项。原分段表只用于兼容旧会话里的分段答案，`ageBand` 字段保留。
- docs: 明确 **体温 / 血压 / 脉搏只进红旗筛查，不参与方证打分**——`redFlags` 用它们判高热（≥40℃）、血压危象（≥180/110 或收缩压 ≤85）、心动过速/过缓（≥130 或 ≤45），`followup` 用收缩压 ≥160 提醒新方慎用麻黄；`match.js` / `evidence.js` 打分不看这三项，故保留不删。提示词同步「五项自由填写」的例外（姓名/年龄/体温/血压/脉搏）。
- test: 新增 2 项（年龄自由填写与中文数字解析；同一症状集下体温/血压/脉搏不影响排序、但会触发红旗），全量 130 项通过。脚本用例里的年龄段答案同步改成 `custom` 填周岁。

## 0.5.4

- feat: **原书方论改为全文入库**。`data/zhongzhong-index.json` 的 `explanation` 不再截到 1200 字，`gen-zhongzhong.mjs` 也不再截到 900 字：张锡纯方的方论、方后加减、方后所附治验案，以及药物篇 87 味的本草全文都完整保留（方论最长 13984 字，单方本草最长 9728 字）。
- feat: **按需读全文的两个入口**：`zhongzhong_formula` 新增 `full`（默认 600 字摘要 + 总字数提示，`full:true` 返回全文）；`zhongzhong_prescribe` 新增 `full_explanation`（处方笺末尾附「原书方论（全文）」，默认只附 400 字摘要与字数提示）。定方前、定方后都能读。
- fix: **药物篇原文越界**：药物篇此前一直解析到文件末尾，末位单方「人指甲（单味）」把整卷医论（297577 字）吞进自己的原文；现以「三、医论」为界截断（112 字）。
- fix: **煎服法被方后的治验案污染**：全文入库后，「将方中升麻、柴胡、桔梗皆改用一钱，连服数剂而愈」这类案中句子会被误判成煎服法。现只扫方后前 1200 字、收窄 `将/先` 起句，并排除「连服/而愈/改用/数剂/誓不」等叙述句；升陷汤、镇肝熄风汤、薯蓣粥的煎服法不受影响。
- docs: 提示词新增「原书方论：全文入库，按需再读」一节，写明方论是理法与治验的旁证，不是加减配方表；README 补同一节。
- test: 新增 4 项（方论全文入库、方剂详情 `full`、处方笺 `full_explanation`、工具层接线），全量 128 项通过。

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
