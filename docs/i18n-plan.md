# 日芽（Sunsprig）多语言技术方案与实施规划

> 版本：v1.0（已实施完成）  
> 目标语言：简体中文（`zh-Hans`）、繁体中文（`zh-Hant`）、英文（`en`）  
> 切换能力：默认跟随系统语言 + 应用内手动切换（即时生效，无需重启）  
> 覆盖范围：一步到位（App 全量页面、领域层格式化与规则引擎、字体与动效、原生系统配置、本地通知、iOS/Android 桌面小组件、搭子联机与服务端、自动化防回归校验）

---

## 1. 背景与现状摸底

### 1.1 有利基础
- **工程分层清晰**：UI（`src/app/`、`src/features/`、`src/ui/`）、领域层（`src/domain/`）、服务层（`src/services/`）、持久化状态（`src/stores/`）职责明确，已有 `src/copy/` 与搭子模块 `copy.ts`（约 1,500 行）。
- **定位依赖已就绪**：`package.json`（Expo SDK 58）与 `app.config.ts` 已安装并注册 `expo-localization`（`~58.0.5`），尚未在业务代码中接入。
- **核心存储对多语言友好**：
  - 72 枚成就存储稳定 ID/Key（`src/domain/achievement/catalog.ts`），未把中文写死进解锁记录；
  - 搭子预设鼓励语在协议中传输下标 `phrase?: number`（`src/domain/dazi/nest.ts`），天然支持跨语言搭子按各自语言展示；
  - 桌面小组件采用 JS 侧生成快照 JSON 同步给原生的架构（`src/services/widgetSnapshot.ts`），便于与 App 内手选语言联动；
  - 启动页图标（`assets/brand/splash.svg`）为纯图形，无写死文字。

### 1.2 代码规模与分布
全仓非测试代码约含 **~3,100 条** 独立中文字面量（面向用户的 UI 与错误文案约 **2,000+ 条**），分布如下：

| 目录 | 含中文代码文件 | 独立中文字面量（约） | 主要涉及内容 |
| --- | ---: | ---: | --- |
| `src/copy/` | 8 | ~470 | 公共文案、今日、项目、模板、鼓励语、更新日志 |
| `src/app/` | 22 | ~209 | 路由页面、导航标题、设置与入口页 |
| `src/features/` | 80 | ~1,055 | 今日、项目表单、详情、历史、心情、统计、成就、搭子/小窝/账号 |
| `src/ui/` | 22 | ~361 | 通用组件、日期/月历控件、弹层、空状态 |
| `src/domain/` | 17 | ~391 | 72 枚徽章定义、日期格式、频率与时长自然语言、提醒文案、搭子规则 |
| `src/services/` | 26 | ~379 | 备份导入导出、提醒、专注、小组件快照、搭子客户端报错 |
| `modules/bloom-widgets/` | 5 | ~56 | iOS WidgetKit/AppIntents、Android Glance/Manifest/ChooseProject |
| `server/dazi/` | 20 | ~422 | HTTP/业务校验错误、远程推送文案与静默时段 |
| `tests/` | 102 个测试文件 | — | 多处单测/集成测试直接断言中文文案 |

---

## 2. 产品术语与本地化规范

翻译启动前必须先锁死核心产品词表，避免同一概念在不同页面译法割裂。

### 2.1 核心词表（已定稿）

| 概念 | `zh-Hans`（简体中文） | `zh-Hant`（繁體中文 · 台灣用語） | `en`（English · US） | 备注 |
| --- | --- | --- | --- | --- |
| 产品名（正式） | 日芽 | 日芽 | **Sunsprig** | 仅界面与系统显示名；`slug` / `scheme` / `.bloom` 备份后缀与包名保持不变 |
| 产品名（内测/开发） | 日芽 内测 / 日芽 开发 | 日芽 測試 / 日芽 開發 | Sunsprig Beta / Sunsprig Dev | 由 `app.config.ts` 按 `variant` 动态生成 |
| 小窝默认宠物名（猫/狗） | 饭团 / 栗子 | 飯糰 / 栗子 | Mochi / Chestnut（暂拟） | 用户可自定义，另配本地化随机昵称池；原 `Duoduo` 仅为历史组件名，不面向用户展示 |
| 习惯条目 | 项目 | 項目 | Habit | 英语日常语境用 Habit 比 Project 更自然 |
| 打卡动作 | 打卡 | 打卡 | Check in | 按钮场景可用 `Done` / `Check in` |
| 完美日 / 全勤 | 完美一天 / 全勤 | 完美一天 / 全勤 | Perfect Day / Full days | 小组件与统计保持简短 |
| 毕业 | 毕业 | 畢業 | Graduated / Complete | 动词用 Graduate / Complete，状态用 Graduated |
| 搭子 / 小窝 | 搭子 / 小窝 | 夥伴 / 小窩 | Buddy / Nest | Tab 标题保持单字/单词级长度 |
| 底部 4 Tab | 今日 / 搭子 / 回顾 / 图鉴 | 今日 / 夥伴 / 回顧 / 圖鑑 | Today / Nest / Review / Badges | 需适配 iOS `NativeTabs` 与自绘 `FloatingTabBar` |
| 徽章 4 等级 | 启程 / 进阶 / 精通 / 典藏 | 啟程 / 進階 / 精通 / 典藏 | Starter / Rising / Master / Relic | 对应 `bud / floret / bloom / rainbow` |

### 2.2 繁中与英文质量红线
1. **繁体中文严禁机械简转繁**：以台湾正体常见 App 习惯为准，兼容香港/澳门回退。重点校准高频用语：`默认→預設`、`设置→設定`、`网络→網路`、`信息→資訊`、`文件→檔案`、`相册→相簿`、`屏幕→螢幕`、`支持→支援`、`数据→資料`、`点击→點擊`、`软件→軟體`、`周日→週日`。
2. **英文保持“窗边日记”温柔克制调性**：避免机翻腔（尤其是 40 句鼓励语、随机陪伴气泡、72 枚徽章命名、毕业寄语），以自然短句优先，兼顾移动端紧凑空间。

---

## 3. 总体技术架构

### 3.1 技术选型
- **核心库**：`i18next` + `react-i18next`（纯 JS，零额外原生依赖，通过 `npx expo install` 或常规 npm 安装即可）。
  - 选用理由：原生支持标准英文单复数（`_one` / `_other`）、序数词（`_ordinal`）、命名插值、按业务拆分的 namespace、TypeScript 严格 key 补全与检查，且可在非 React 层（`domain` / `services` / `platform`）直接同步调用。
  - **Hermes 兼容性检查**：在 M0 验证 iOS/Android Hermes 下 `Intl.PluralRules` 与 `Intl.DateTimeFormat` 的可用性；若旧版 Android Hermes 缺少 `Intl.PluralRules`，引入轻量 polyfill 或显式 `compatibilityJSON` 校验，确保单复数与序数不退化。
- **系统语言获取**：复用现有 `expo-localization`（`getLocales()`、`useLocales()`、`getCalendars()`）。

### 3.2 语言标识与匹配规则（`src/i18n/locale.ts`）

```ts
export type AppLocale = 'zh-Hans' | 'zh-Hant' | 'en';
export type LanguagePreference = 'system' | AppLocale;
```

从 `expo-localization` 的 `getLocales()` 按系统偏好顺序匹配：
1. 若 `languageCode === 'zh'`：
   - `languageScriptCode === 'Hant'`，或 `regionCode` 为 `TW` / `HK` / `MO` → `'zh-Hant'`；
   - 其余中文（`Hans` / `CN` / `SG` / 缺省 script）→ `'zh-Hans'`。
2. 若 `languageCode === 'en'` → `'en'`。
3. 依次尝试偏好列表下一项；全部不匹配时兜底 `'en'`（面向国际用户最合理）。

### 3.3 目录结构设计

```text
src/i18n/
├── index.ts                 # i18next 同步初始化、t() 封装、语言切换与副作用调度
├── locale.ts                # AppLocale / LanguagePreference 类型与 BCP-47 解析纯函数
├── i18next.d.ts             # TypeScript 类型声明，锁定 defaultNS 与全量 key 类型检查
└── resources/
    ├── zh-Hans/             # 权威源语言（所有 key 定义基准）
    │   ├── common.json      # 通用按钮、导航 Tab、启动/错误、信任说明
    │   ├── today.json       # 今日页、欢迎页、鼓励语、陪伴气泡、打卡弹层
    │   ├── project.json     # 项目创建/编辑/详情、频率与时长描述、单位、模板
    │   ├── stats.json       # 统计、日历、历史、毕业典礼、年度回顾与分享图
    │   ├── mood.json        # 心情记录、手账、回顾、照片查看
    │   ├── achievement.json # 12 系列、4 等级、72 枚徽章名称与解锁条件
    │   ├── settings.json    # 偏好设置、提醒、备份导入导出、关于、更新日志
    │   ├── dazi.json        # 搭子小窝、互动、宠物、隐私、账号登录与换机恢复
    │   ├── widget.json      # 下发给原生小组件快照的全部运行期文案
    │   └── errors.json      # 服务端错误码与客户端传输错误映射
    ├── zh-Hant/             # 与 zh-Hans 严格 1:1 键结构对称
    └── en/                  # 与 zh-Hans 严格 1:1 键结构对称
```

> **关于旧 `src/copy/` 目录的过渡**：逐步将 `src/copy/*.ts` 合并迁移至 `src/i18n/resources/`，过渡期可保留导出函数壳（内部调用 `i18n.t`）以降低单次改动面，全部切换完成后清理冗余静态导出，确保**单一真相源**。

### 3.4 启动初始化与切换全链路联动

```mermaid
flowchart TD
    A["prefsStore.language ('system' | AppLocale)"] --> B["resolveEffectiveLocale(pref, systemLocales)"]
    S["expo-localization useLocales()"] --> B
    B --> C["i18next.changeLanguage(locale)"]
    C --> D["React 树实时重绘\n(Tabs / Stack / Screens / Overlay)"]
    C --> E["events.emit('localeChanged', locale)"]
    E --> F["reminderService.kick()\n重排未来14天打卡与晚间提醒"]
    E --> G["notifications.refreshChannels()\n更新 Android 通知渠道名称"]
    E --> H["focusService.rescheduleNotification()\n若专注运行中则重排结束通知"]
    E --> I["syncWidgets()\n携新语言快照刷新双端桌面小组件"]
    E --> J["syncNestPushLocale()\n若开通搭子推送则上报 locale 与 timeZone"]
```

关键工程保证：
1. **首帧零闪烁、同步初始化**：3 套语言资源均内置于 JS Bundle，在 `bootstrap()` 之前（模块加载期）从 `kv` 同步读取 `prefs.language` 与 `getLocales()`，以 `initImmediate: false` 同步完成初始化，确保 `BootFailure`、`welcome` 与首页首帧即显示正确语言。
2. **偏好存储扩展**：`src/stores/prefsStore.ts` 新增 `language: LanguagePreference`（默认 `'system'`），切换时调用 `prefs.update({ language })` 触发联动中枢。
3. **语言选择器的 UX 细节**：在 `src/app/settings/preferences.tsx` 新增“语言 / Language”设置块，选项自身使用**各语言原生名**展示：
   - 跟随系统（按当前语言翻译，如 `跟随系统` / `跟隨系統` / `Follow System`）
   - `简体中文`
   - `繁體中文`
   - `English`
   这样即使用户误切到不熟悉的语言，也能一眼切回母语。

---

## 4. 关键难点专项设计

### 4.1 领域层解耦（日期、频率规则、单位、成就、提醒）

为保持 `src/domain/` 纯净可测且满足 `jest.config.js` 的覆盖率门槛（lines ≥ 90%、branches ≥ 85%）：

1. **日期与时间（`src/domain/date/format.ts`）**：
   - 统一接收可选 `locale?: AppLocale`（默认取当前 `getCurrentLocale()`，单测可显式传参验证三语言）。
   - 格式约定：
     | 函数 | `zh-Hans` | `zh-Hant` | `en` |
     | --- | --- | --- | --- |
     | `weekdayChar(1..7)` | 一..日 | 一..日 | M, T, W, T, F, S, S |
     | `weekdayLabel` | 周日 | 週日 | Sun |
     | `formatMonthDay` | 11月22日 | 11月22日 | Nov 22 |
     | `formatMonthDayWeekday` | 11月22日 周日 | 11月22日 週日 | Sun, Nov 22 |
     | `formatYearMonth` | 2026年11月 | 2026年11月 | Nov 2026 |
     | `formatDotDate` | 2026.11.18 | 2026.11.18 | 2026.11.18 |
     | `formatClock` | 07:55 | 07:55 | 07:55（统一 24h，避免时间芯片与闹钟宽度波动） |
2. **频率与时长自然语言（`src/domain/project/describe.ts`）**：
   - 不再做字符串拼接，改由 i18n 模板与复数/序数规则生成：
     - `daily`: `每天 1 次` / `每天 3 杯` ↔ `Once a day` / `3 cups a day`
     - `weekdays`: `每周一、三、五，每天 1 次` ↔ `Mon, Wed, Fri · Once a day`
     - `weeklyDays`: `每周任选 3 天，每天 1 次` ↔ `Any 3 days/week · Once a day`（处理 `1 day` 单数）
     - `weeklyTimes` / `monthlyTimes`: `每周累计 5 次` ↔ `5 times/week`（处理 `1 time` 单数）
     - `monthDates`: `每月 1 号、15 号，每天 1 次` ↔ `1st, 15th of each month · Once a day`（实现英文序数 `1st / 2nd / 3rd / 4th...` 辅助函数）
     - `describeDuration`: `从 11月22日 开始，一直坚持` ↔ `From Nov 22 · Ongoing`；`11月22日 到 12月12日，共 21 天` ↔ `Nov 22 – Dec 12 · 21 days`
3. **默认单位与已有数据兼容（`0001_initial.ts`、`templates.ts`、`widgetSnapshot.ts`）**：
   - **原则**：绝不修改用户已创建的项目名称、座右铭、打卡备注和心情正文（属于 UGC 数据），也不破坏 `.bloom` 跨语言备份兼容性。
   - **内置单位显示映射**：
     - 保留 `projects.unit` 字符串列（不引入破坏性 DB schema 变更）；
     - 新增 `formatUnit(rawUnit: string, count: number, locale: AppLocale)`：
       - 对于默认计数单位（空串 / `'次'` / `'time'` / `'times'`）：在英文下按 `count` 自动输出 `time` / `times`，在中文下输出 `次`；
       - 对于常见内置预设单位（如 `'分钟'`、`'小时'`、`'杯'`、`'页'`、`'步'`，不含国际通用符号如 `ml`、`km`、`kg`），仅当项目由内置模板创建或精确命中默认单位表时，可选择按当前语言展示（或新建项目直接写入当前语言单位，仅对兜底 `'次'` 做多语言处理——**推荐新建项目写入当前语言单位 + 兜底默认计数单位做三语与单复数适配**，既简单又不会让用户觉得“我明明填了自定义单位却被擅自改了”）。
     - `src/copy/templates.ts` 改为函数 `getProjectTemplates(locale)`，按当前语言动态生成热门模板。
4. **72 枚成就（`src/domain/achievement/catalog.ts`、`presentation.ts`）**：
   - 成就结构保留静态指标配置（`id / key / series / tier / hidden / metric / threshold`），`name`、`condition`、系列名、等级名改为通过 `achievement` namespace 按当前语言查询。
5. **提醒排期（`src/domain/reminder/schedule.ts`）**：
   - `eveningBody(names)` 改用 `Intl`-style 列表分隔（中文用 `、`，英文用 `, `）与单复数模板（如 `1 habit left today: ...` / `3 habits left today: ...`），并确保 `daziReminderTransform` 按当前语言动态生成搭子提醒文案。

### 4.2 字体、排版与动效适配

1. **采用方案 B 解决 `FormSerif` 与 `Songti SC` 的三语言割裂（`src/ui/tokens/typography.ts` & `src/app/_layout.tsx`）**：
   - **已拍板策略**：取消仅含 54 KB 中文子集的自定义字体 `assets/fonts/NotoSerifSC-Form.ttf`（移除 `_layout.tsx` 的 `FormSerif` 加载），避免后续改文案反复裁切字集的维护负担，同时略微减小包体。
   - **按 locale 分发衬线字体（`AppText` / `resolveTypeStyle` / `useTypography`）**：
     - **`zh-Hans`**：`display` 与 `form` 统一使用 iOS `Songti SC` / Android `serif`；
     - **`zh-Hant`**：`display` 与 `form` 统一使用 iOS `Songti TC` / Android `serif`；
     - **`en`**：引入开源拉丁衬线字体 `@expo-google-fonts/lora`（仅加载 Regular + SemiBold 两个字重，约 70 KB）作为英文的 `display` 与 `form` 字体，保持与宋体一致的手账文艺感；数字继续共用 `Inter_500Medium` / `Inter_600SemiBold`。
   - **字距（`letterSpacing`）按语言收敛**：
     - 中文标题与年度分享图（如 `AnnualReviewShareCard.tsx` 中的 `letterSpacing: 2~5`、`brand` 的 `letterSpacing: 2`）在英文下自动收敛为 `0` 或 `0.2~0.5`，避免单词字母散架。
2. **修复逐字动画组件（`src/ui/components/SplitText.tsx`）**：
   - CJK 语言（`zh-Hans` / `zh-Hant`）保留逐字符动画；
   - `en` 按单词边界拆分，每个单词用不可拆行的 `<View style={{ flexDirection: 'row' }}>` 包裹，再对单词或词内字符做错峰动画，彻底杜绝英文单词在行尾被拦腰拆断。
3. **文本膨胀专项排查清单**：
   - 英文译文通常比中文长 30%–60%，需逐项检查并解除过窄定宽/单行截断隐患：
     - 底部导航（`NativeTabs`、`FloatingTabBar`）
     - 分段控件（`SketchTabs`、`SegmentedControl`、`NativeSegmentedControl`、`UnderlineTabs`）
     - 日历周表头、月份选择器（`Calendar`、`MonthPicker`、`ProjectCalendar`）
     - 项目创建表单与单位后缀（`ProjectForm`、`MeasurementSheet` 的 `unitSuffix`、`ScheduleSheet`）
     - 今日卡片操作按钮、成就徽章详情页、年度回顾分享卡（`AnnualReviewShareCard`）

### 4.3 原生系统层多语言配置（`app.config.ts`）

基于 Expo SDK 58 的 `@expo/config-plugins` 与 `expo-localization` 源码已核实的机制：

1. **升级 `expo-localization` 插件参数**：
   ```ts
   [
     'expo-localization',
     {
       supportedLocales: ['zh-Hans', 'zh-Hant', 'en'],
       allowDynamicLocaleChangesAndroid: true,
       supportsRTL: false,
     },
   ]
   ```
   - iOS：自动写入 `CFBundleLocalizations = ["zh-Hans", "zh-Hant", "en"]`，并在系统“设置 → 日芽”中开放独立应用语言选项。
   - Android：自动配置 `locales_config.xml`、`resourceConfigurations += ["b+zh+Hans", "zh-rCN", "b+zh+Hant", "zh-rTW", "zh-rHK", "b+en"]`，并在 `AndroidManifest.xml` 中为 MainActivity 补充 `locale|layoutDirection` 以支持系统语言热切换不杀进程。
2. **配置 `app.config.ts` 顶层 `locales`（内联对象动态适配 `variant`）**：
   - `ios.infoPlist` 增加 `CFBundleAllowMixedLocalizations: true`。
   - 为 `'zh-Hans'`、`'zh-Hant'`、`'en'` 提供完整的系统元数据映射：
     - iOS：`CFBundleDisplayName`、`CFBundleName`、`NSPhotoLibraryUsageDescription`、`NSPhotoLibraryAddUsageDescription`、`NSCameraUsageDescription`、`NSHealthShareUsageDescription`（HealthKit 开启时）、`UTTypeDescription` / 文档类型名。
     - Android：`app_name`。
3. **Android 通知渠道名称本地化（`src/platform/notifications.ts`）**：
   - 暴露 `notifications.refreshChannels()`，在启动与语言切换时按当前语言重新调用 `setNotificationChannelAsync` 更新 `next-reminders` 与 `bloom-dazi` 渠道的显示名称；
   - `focusEnd` 通知标题与正文改从 `i18n.t` 读取，并在语言切换时若存在运行中专注场次则重排。

### 4.4 iOS & Android 原生桌面小组件双层改造（`modules/bloom-widgets/`）

采用 **“运行时文案走快照（跟随 App 内手选语言） + 静态系统元数据走原生资源（跟随系统语言）”** 的双层策略：

#### 第一层：运行时卡片内容（与 App 内手选语言 100% 同步）
- 扩展 `src/services/widgetSnapshot.ts` 生成的 `widgets-v1.json` 结构（新增字段全部设默认值以保证升级兼容）：
  - 顶层增加 `locale: AppLocale` 与 `strings` 字典：
    - `openToRefresh`（打开日芽刷新 / Open Sunsprig to refresh）
    - `reselectProject`（长按重新选择项目 / Hold to pick a habit）
    - `todayHeader`（今天的事 / Today）
    - `recent12Weeks`（近 12 周 / Past 12 wks）
    - `actions`: `{ checkIn, focus, done, log, rest }`
    - `units`: `{ minShort, secShort }`（如 `分 / 秒` vs `m / s`）
    - `formats`: 含 `{ inlineSummary, completedSub, plannedSuffix, perfectDays, totalDays, streakDays, a11yRing, a11yGarden, a11yHeat }`
  - `day` 对象新增预格式化字段：
    - `monthTitle`（如 `12月 · 2026` / `Dec 2026`）—— **彻底移除 `Widgets.swift` 第 347 行硬切 `"月"` 字以及 `Journal.kt` 第 198 行硬拼 `"年/月"` 的逻辑**；
    - `weekdays: string[]`（长度 7，已按 `weekStart` 排序）—— **彻底移除 Swift/Kotlin 中写死的 `"一二三四五六日"`**。
- `src/services/widgetService.ts`：
  - 将当前 `locale` 纳入 `revision` 计算，并订阅 `localeChanged` 事件，保证用户在 App 内切换语言后 150ms 内桌面小组件同步刷新。

#### 第二层：原生静态元数据与布局适配
- **iOS（`modules/bloom-widgets/`）**：
  - 在 `modules/bloom-widgets/widget/` 新增 `zh-Hans.lproj/Localizable.strings`、`zh-Hant.lproj/Localizable.strings`、`en.lproj/Localizable.strings`；
  - 更新 `modules/bloom-widgets/extension.rb`，将上述 `.lproj/Localizable.strings` 以 Xcode VariantGroup 方式加入 `BloomWidgetsExtension` 的 `resources_build_phase`；
  - 改造 `Widgets.swift` 与 `WidgetStore.swift`：
    - `AppEntity`、`WidgetConfigurationIntent`、`CheckIn` AppIntent 的参数标题与名称、5 种 Widget 的 `configurationDisplayName` 与 `description` 全部改为 `LocalizedStringResource`；
    - `placeholderEntry()` 预览示例使用本地化字符串；
    - 卡片内所有文本优先读取快照 `strings`，缺失时回退本地化资源。
- **Android（`modules/bloom-widgets/android/`）**：
  - 新增 `src/main/res/values/strings.xml`（默认英文）、`values-b+zh+Hans/strings.xml` + `values-zh-rCN/strings.xml`、`values-b+zh+Hant/strings.xml` + `values-zh-rTW/strings.xml` + `values-zh-rHK/strings.xml`；
  - `AndroidManifest.xml` 中 5 个 `receiver` 的 `android:label` 改用 `@string/widget_window_label` 等资源引用；
  - `Widgets.kt` 中 `ChooseProject` 弹窗标题与空列表提示改读快照/字符串资源；
  - **布局防截断改造（`Journal.kt`）**：
    - `Control` 按钮宽度从写死 `65.dp` 调整为 `74.dp`（或按文本自适应 `wrapContentWidth` + `widthIn(min = 65.dp, max = 92.dp)`，搭配英文短动词 `Check in` → `Done` / `Log` / `Focus` / `Rest` / `+1`）；
    - `Tasks` 左侧汇总栏在英文下检查 `Today` 折行与比例，确保不挤压右侧任务行。

### 4.5 搭子联机与服务端改造（`server/dazi/` + `src/services/dazi/`）

1. **服务端全面错误码化（向后兼容）**：
   - V3 接口（`/v3/account`、`/v3/dazi`、`/v3/nests`）已有 `code` 字段，梳理并补充所有细分场景（如 `nestValidate.ts`、`recoveryValidate.ts` 的校验错误码及可选参数 `meta?: { field, min, max }`）；
   - V1/V2 接口（`server/dazi/http.ts`、`service.ts`、`nestService.ts`）所有错误响应补齐稳定 `code` 字段（保留 `error` 文本供日志与旧客户端兜底）。
2. **移除客户端中文正则过滤陷阱**：
   - 修改 `src/services/dazi/nestTransport.ts`（第 34 行）与 `src/services/dazi/accountTransport.ts`（第 127 行），删除 `/[\u4e00-\u9fff]/` 过滤逻辑；
   - 客户端一律优先按 `code` 映射 `errors.json` 中的本地化文案，缺失或未知 `code` 时按 HTTP `status` 映射通用本地化兜底文案（保留脱敏保护，绝不反射敏感凭证或堆栈）。
3. **远程推送多语言 + 当地时区静默时段（`server/dazi/nestPush.ts`）**：
   - 协议扩展：`push` 命令增加可选字段 `locale?: AppLocale` 和 `timeZone?: string`（IANA 时区名，如 `Asia/Shanghai`、`America/Los_Angeles`），服务端白名单校验合法性；老客户端未传时默认 `'zh-Hans'` 与 `'Asia/Shanghai'`。
   - 表结构增量迁移：`nest_push_devices` 表新增 `locale` 与 `time_zone` 列（启动时幂等检查并 `ALTER TABLE` 补充，不破坏现有数据库）。
   - **修复静默时段硬编码东八区问题**：移除 `nest_push_enqueue` SQL 触发器里的 `((NEW.created_at/3600000+8)%24) BETWEEN 8 AND 21`，统一由 `dispatchPush` 按目标设备的 `time_zone` 用 `Intl.DateTimeFormat` 计算当地时间小时数，在当地 22:00–08:00 静默；并按设备 `locale` 下发三语推送内容：
     - `zh-Hans`：`日芽` / `小窝有新的互动，打开看看吧。`
     - `zh-Hant`：`日芽` / `小窩有新的互動，打開看看吧。`
     - `en`：`Sunsprig` / `New activity in your nest. Tap to check it out.`
   - 客户端 `src/services/dazi/nestNotifications.ts` 在开启推送与 `localeChanged` 事件时自动同步最新 `locale` 与本机 `timeZone`。
4. **账号验证码发信多语言**：
   - `requestCode` 命令增加可选 `locale?: AppLocale`（或读取请求头 `Accept-Language`），透传给 `deliverCode(email, code, purpose, locale)`，为后续正式邮件模板提供多语言上下文。

---

## 5. 质量保障与自动化防回归

1. **新增 `scripts/i18n-check.ts`，接入 `npm run check`**：
   - **对称性检查**：校验 `zh-Hans`、`zh-Hant`、`en` 所有 namespace 的 key 集合完全一致，缺键/多键即报错退出；
   - **插值变量一致性**：对比所有 `{{var}}` 占位符，防止译文拼错或漏掉插值变量；
   - **繁中用词提醒**：检测 `zh-Hant` 中的高频大陆简化词/异形词清单，减少遗漏；
   - **裸中文扫描**：扫描 `src/app/`、`src/features/`、`src/ui/`、`src/domain/`、`src/services/` 中的非注释、非 logger 字符串字面量，防止后续功能开发重新引入硬编码中文。
2. **测试体系升级**：
   - Jest 全局初始化默认将 `i18n` 置为 `zh-Hans`，避免一次性打断现有 102 个测试；同时逐步把脆弱的文案字面断言收口到稳定的 key/行为断言；
   - 新增专项单测套件 `tests/i18n/`：
     - BCP-47 系统语言映射全矩阵（`zh-CN`、`zh-SG`、`zh-Hans-US`、`zh-TW`、`zh-HK`、`zh-MO`、`zh-Hant-US`、`en-US`、`en-GB`、`ja-JP` 等）；
     - 日期格式化与 7 类频率规则的三语言快照测试（覆盖 `count = 1` / `count = 2+`、英文序数 `1st/2nd/3rd/11th/12th/13th/21st/31st`）；
     - 小组件快照构建三语言测试；
     - 服务端错误码映射、跨时区静默窗口（东八区/美西/欧洲）与三语推送 payload 单测。

---

## 6. 实施规划（分 7 个里程碑，一步到位交付）

按依赖顺序拆分为 M0–M6，每个里程碑均可独立跑通 `npm run check` 验证，控制变更风险。

| 里程碑 | 核心目标 | 主要改动文件 / 模块 | 验收标准 | 预估工作量 |
| --- | --- | --- | --- | --- |
| **M0：词表定稿与 i18n 底座** | 定稿术语表；安装 `i18next` / `react-i18next`；搭建 `src/i18n/`、同步初始化、联动事件与 `i18n-check` 脚本；验证 Hermes `Intl` 支持 | `package.json`、`src/i18n/*`、`src/stores/prefsStore.ts`、`src/services/events.ts`、`scripts/i18n-check.ts`、`tests/i18n/*` | 三语言切换链路打通；`i18n-check` 与现有测试全绿 | 1–1.5 天 |
| **M1：领域层、字体与动效基础** | 改造日期、频率/时长自然语言、默认单位、72 枚徽章定义、提醒排期；实现 locale-aware 字体与字距、`SplitText` 按词折行 | `src/domain/date/format.ts`、`src/domain/project/describe.ts`、`src/domain/achievement/*`、`src/domain/reminder/schedule.ts`、`src/ui/tokens/typography.ts`、`src/ui/components/AppText.tsx`、`src/ui/components/SplitText.tsx`、`src/app/_layout.tsx` | 领域层三语言单测通过且覆盖率保持达标（≥90%）；英/繁字体与欢迎页动效无断词、无缺字 | 2–2.5 天 |
| **M2：核心本地业务 UI 全量迁移** | 迁移 `src/copy/` 与全部核心页面（欢迎页、Tabs、今日、项目表单/详情、专注、历史、心情、成就馆、统计与年度分享图、设置、备份与更新日志） | `src/copy/*`、`src/app/*`（非 dazi）、`src/features/*`（非 dazi）、`src/ui/*`、`src/services/{backup,focus,reminder}Service.ts` | 核心闭环 100% 支持三语即时切换；无英文严重截断与重叠 | 3.5–4.5 天 |
| **M3：原生系统层与本地通知** | 配置 `app.config.ts` 多语言权限/应用名与 `expo-localization` 插件；改造 Android 通知渠道与专注/打卡提醒切语言重排；上线设置页语言切换 UI | `app.config.ts`、`src/app/settings/preferences.tsx`、`src/platform/notifications.ts`、`src/services/reminderService.ts`、`src/services/focusService.ts` | prebuild 生成完整双端多语言原生配置；切语言后通知渠道与已排提醒立即生效 | 1–1.5 天 |
| **M4：iOS & Android 桌面小组件** | 升级 `widgets-v1.json` 携多语言快照；iOS 新增 `.lproj` 与更新 `extension.rb`；Android 新增 `res/values-*`、改造 `AndroidManifest.xml`/`Journal.kt`/`Widgets.kt` 及按钮防截断 | `src/services/widgetSnapshot.ts`、`src/services/widgetService.ts`、`modules/bloom-widgets/{extension.rb,widget/*,ios/*,android/*}` | 双端 5 种小组件在系统语言切换与 App 内手选语言切换下均正确显示且无截断 | 2–2.5 天 |
| **M5：搭子联机与服务端全量改造** | 服务端 V1/V2/V3 错误码化、推送多语言与当地静默时段、发信 locale 透传；客户端去中文正则过滤；迁移搭子/小窝/账号全部页面与文案 | `server/dazi/*`、`src/domain/dazi/*`、`src/services/dazi/*`、`src/features/dazi/*`、`src/app/dazi/*`、`src/app/invite.tsx` | 服务端与客户端搭子测试全绿；跨时区推送与三语错误提示实测通过 | 2.5–3 天 |
| **M6：文案精修、自动化扫描与真机验收** | 繁中用词校对与英文全量润色；开启 `i18n-check` 严格模式清零漏网硬编码中文；iOS + Android 真机全页面/小组件/分享图/通知/搭子走查 | `src/i18n/resources/**`、`tests/**` | `npm run check`（含 `svg:lint`、`typecheck`、`lint`、`test`、`i18n:check`）全绿；双端真机验收清单全部通过 | 1.5–2 天 |

> **总计估算**：约 **13.5–17.5 人日**（若 AI 辅助批量迁移 + 人工重点把关文案润色与真机视觉走查，可压缩到 **4–6 个工作日** 扎实交付）。

---

## 7. 决策确认记录

| 事项 | 结论 | 状态 |
| --- | --- | --- |
| 首批支持语言 | `zh-Hans` + `zh-Hant`（台湾正体用词标准，兼容港澳回退）+ `en` | 已确认 |
| 语言切换方式 | 默认跟随系统（非中英文系统兜底 `en`），支持 App 内即时手动切换 | 已确认 |
| 衬线字体方案 | 方案 B：取消 `NotoSerifSC-Form.ttf`，简繁中文走系统 `Songti SC` / `Songti TC` / `serif`，英文引入轻量拉丁衬线字体（`@expo-google-fonts/lora` 2 字重） | 已确认 |
| 实施范围 | 一步到位（M0–M6 全覆盖，含小组件、原生配置、搭子与服务端） | 已确认 |
| 英文产品名 | **`Sunsprig`**（`Sunsprig Beta` / `Sunsprig Dev`；`slug` / `scheme` / `.bloom` 备份后缀与包名维持原值） | 已确认 |
