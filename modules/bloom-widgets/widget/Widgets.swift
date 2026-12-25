import AppIntents
import ImageIO
import SwiftUI
import WidgetKit

private func readStore() -> WidgetStore {
  (try? WidgetStore.access { $0 }) ?? WidgetStore()
}

private func loc(_ key: String, _ fallback: String) -> String {
  NSLocalizedString(key, tableName: "Localizable", bundle: .main, value: fallback, comment: "")
}

struct Habit: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = TypeDisplayRepresentation(
    name: LocalizedStringResource("widget.entity.habit", defaultValue: "Habit")
  )
  static var defaultQuery = HabitQuery()
  var id: String
  var name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct HabitQuery: EntityQuery {
  func suggestedEntities() async throws -> [Habit] {
    readStore().day(WidgetStore.now)?.items.map { Habit(id: $0.id, name: $0.name) } ?? []
  }
  func entities(for identifiers: [String]) async throws -> [Habit] {
    let store = readStore()
    let choices = try await suggestedEntities()
    let fallbackName = store.resolvedStrings.reselectShort
    return identifiers.map { id in choices.first { $0.id == id } ?? Habit(id: id, name: fallbackName) }
  }
}

struct ProjectChoice: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = LocalizedStringResource(
    "widget.intent.choose_title", defaultValue: "Choose Habit")
  @Parameter(title: LocalizedStringResource("widget.intent.param.habit", defaultValue: "Habit"))
  var project: Habit?
}

struct CheckIn: AppIntent {
  static var title: LocalizedStringResource = LocalizedStringResource(
    "widget.intent.checkin_title", defaultValue: "Check in with Sunsprig")
  static var isDiscoverable = false
  @Parameter(title: LocalizedStringResource("widget.intent.param.habit", defaultValue: "Habit"))
  var project: String
  @Parameter(title: LocalizedStringResource("widget.intent.param.date", defaultValue: "Date"))
  var date: String
  @Parameter(title: LocalizedStringResource("widget.intent.param.value", defaultValue: "Value"))
  var value: Int
  @Parameter(title: LocalizedStringResource("widget.intent.param.dataset", defaultValue: "Dataset"))
  var dataset: String

  init() {}
  init(_ item: BloomItem, _ day: BloomDay, _ dataset: String) {
    project = item.id
    date = day.date
    value = item.step
    self.dataset = dataset
  }
  func perform() async throws -> some IntentResult {
    try WidgetStore.access(write: true) { store in
      store.tap(project, date, value, dataset, now: WidgetStore.now)
    }
    WidgetCenter.shared.reloadAllTimelines()
    return .result()
  }
}

enum LayoutKind: String, CaseIterable {
  case window
  case single
  case tasks
  case garden
  case trail

  var displayName: LocalizedStringResource {
    switch self {
    case .window: LocalizedStringResource("widget.kind.window", defaultValue: "Today's Window")
    case .single: LocalizedStringResource("widget.kind.single", defaultValue: "Single Habit")
    case .tasks: LocalizedStringResource("widget.kind.tasks", defaultValue: "Today's Tasks")
    case .garden: LocalizedStringResource("widget.kind.garden", defaultValue: "Monthly Garden")
    case .trail: LocalizedStringResource("widget.kind.trail", defaultValue: "Habit Trail")
    }
  }

  var descriptionText: LocalizedStringResource {
    switch self {
    case .window: LocalizedStringResource("widget.desc.window", defaultValue: "Sunsprig · Today's Window")
    case .single: LocalizedStringResource("widget.desc.single", defaultValue: "Sunsprig · Single Habit")
    case .tasks: LocalizedStringResource("widget.desc.tasks", defaultValue: "Sunsprig · Today's Tasks")
    case .garden: LocalizedStringResource("widget.desc.garden", defaultValue: "Sunsprig · Monthly Garden")
    case .trail: LocalizedStringResource("widget.desc.trail", defaultValue: "Sunsprig · Habit Trail")
    }
  }

  var families: [WidgetFamily] {
    switch self {
    case .window: [.systemSmall, .accessoryInline, .accessoryCircular]
    case .single: [.systemSmall, .accessoryRectangular]
    case .tasks, .trail: [.systemMedium]
    case .garden: [.systemLarge]
    }
  }
}

struct Entry: TimelineEntry {
  let date: Date
  let day: BloomDay?
  let strings: WidgetStrings
  let dataset: String
  let selected: String?
  var item: BloomItem? {
    guard let selected else { return day?.ordered.first ?? day?.items.first }
    return day?.items.first { $0.id == selected }
  }
}

private func placeholderEntry() -> Entry {
  let mlUnit = loc("widget.placeholder.unit_ml", "ml")
  let countUnit = loc("widget.placeholder.unit_count", "times")
  let items = [
    (loc("widget.placeholder.water", "Drink Water"), "water", 1250, 2000, 250),
    (loc("widget.placeholder.read", "Read"), "book", 15 * 60, 30 * 60, 0),
    (loc("widget.placeholder.stretch", "Morning Stretch"), "mat", 0, 1, 1),
    (loc("widget.placeholder.wake", "Wake Early"), "sun", 1, 1, 1),
    (loc("widget.placeholder.fruit", "Eat Fruit"), "apple", 1, 1, 1),
  ].map { name, art, count, goal, step in
    BloomItem(
      id: art, name: name, art: art, unit: step == 250 ? mlUnit : step == 0 ? "" : countUnit,
      action: step == 0 ? "focus" : "quick", label: "", step: step, scale: 1, goal: goal,
      cap: goal, periodBase: 0,
      required: true, visible: true, cumulative: false, count: count,
      history: (0..<80).map { $0 % 7 == 0 || $0 % 3 == 1 ? 0 : 1 })
  }
  let day = BloomDay(
    date: "2026-12-23",
    title: loc("widget.placeholder.title", "Dec 23"),
    weekday: loc("widget.placeholder.weekday", "Wed"),
    empty: "",
    monthTitle: loc("widget.placeholder.month_title", "Dec 2026"),
    weekdays: loc("widget.weekdays_mon", "M,T,W,T,F,S,S").split(separator: ",").map(String.init),
    start: 0, end: 0,
    leading: 1, index: 79, weekStart: 1,
    month: (1...31).map { $0 > 23 ? -1 : $0 % 3 == 0 ? 1 : 2 }, items: items)
  return Entry(date: Date(), day: day, strings: .fallback, dataset: "", selected: nil)
}

private func snapshotEntry(selected: String?, isPreview: Bool) -> Entry {
  let store = readStore()
  let day = store.day(WidgetStore.now)
  if isPreview && day?.active.isEmpty != false { return placeholderEntry() }
  return Entry(
    date: Date(), day: day, strings: store.resolvedStrings, dataset: store.dataset,
    selected: selected)
}

private func makeTimeline(selected: String?) -> Timeline<Entry> {
  let store = readStore()
  let strings = store.resolvedStrings
  let now = WidgetStore.now
  let times = [now] + store.days.map(\.end).filter { $0 > now }
  let entries = times.map { ms in
    Entry(
      date: Date(timeIntervalSince1970: Double(ms) / 1000), day: store.day(ms), strings: strings,
      dataset: store.dataset, selected: selected)
  }
  return Timeline(entries: entries, policy: .never)
}

struct StaticProvider: TimelineProvider {
  func placeholder(in context: Context) -> Entry { placeholderEntry() }
  func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
    completion(snapshotEntry(selected: nil, isPreview: context.isPreview))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
    completion(makeTimeline(selected: nil))
  }
}

struct Provider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> Entry { placeholderEntry() }
  func snapshot(for configuration: ProjectChoice, in context: Context) async -> Entry {
    snapshotEntry(selected: configuration.project?.id, isPreview: context.isPreview)
  }
  func timeline(for configuration: ProjectChoice, in context: Context) async -> Timeline<Entry> {
    makeTimeline(selected: configuration.project?.id)
  }
}

private func art(_ name: String, pixels: Int = 180) -> Image {
  for prefix in ["", "obj-", "icon-"] {
    if let url = Bundle.main.url(forResource: prefix + name, withExtension: "webp"),
      let src = CGImageSourceCreateWithURL(url as CFURL, nil),
      let cg = CGImageSourceCreateThumbnailAtIndex(
        src, 0,
        [
          kCGImageSourceCreateThumbnailFromImageAlways: true,
          kCGImageSourceCreateThumbnailMaxPixelSize: pixels,
        ] as CFDictionary)
    {
      return Image(decorative: cg, scale: 3)
    }
  }
  return Image(systemName: "leaf")
}

struct Journal: View {
  let kind: LayoutKind
  let entry: Entry
  @Environment(\.colorScheme) var scheme
  @Environment(\.widgetFamily) var family
  @Environment(\.widgetRenderingMode) var mode
  var strings: WidgetStrings { entry.strings }
  var dark: Bool { scheme == .dark }
  var ink: Color {
    mode != .fullColor
      ? .primary : dark ? Color(white: 0.92) : Color(red: 0.21, green: 0.18, blue: 0.15)
  }
  var moss: Color {
    mode != .fullColor
      ? .primary
      : dark ? Color(red: 0.7, green: 0.8, blue: 0.64) : Color(red: 0.25, green: 0.36, blue: 0.25)
  }
  var bloom: Color {
    mode != .fullColor ? .primary : Color(red: 0.87, green: 0.44, blue: 0.21)
  }
  var paper: Color { dark ? Color(white: 0.13) : Color(red: 1, green: 0.98, blue: 0.94) }
  func url(_ item: BloomItem? = nil, _ action: String = "show", date: String? = nil) -> URL {
    var parts = URLComponents()
    parts.scheme = String((Bundle.main.bundleIdentifier ?? "bloom.widgets").dropLast(8))
    parts.host = ""
    parts.path = "/widget"
    parts.queryItems = [
      URLQueryItem(name: "date", value: date ?? entry.day?.date),
      URLQueryItem(name: "project", value: item?.id), URLQueryItem(name: "action", value: action),
    ]
    return parts.url!
  }

  @ViewBuilder func action(_ item: BloomItem, _ day: BloomDay, wide: Bool = false) -> some View {
    let label = item.button(strings: strings)
    let text = Text(
      item.visible
        ? label + (wide && item.step > 1 && !item.full && !item.unit.isEmpty ? " " + item.unit : "")
        : strings.rest
    )
    .font(.system(size: 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.65)
    .padding(.horizontal, 8).frame(minWidth: 56, maxWidth: wide ? .infinity : nil, minHeight: 32)
    .foregroundStyle(moss).background(moss.opacity(0.13), in: Capsule()).frame(minHeight: 44)
    if item.action == "quick" && !item.full {
      Button(intent: CheckIn(item, day, entry.dataset)) { text }.buttonStyle(.plain)
        .accessibilityLabel(item.name + " " + label)
    } else {
      Link(
        destination: url(
          item, item.action == "focus" ? "focus" : item.full ? "records" : item.action)
      ) { text }
    }
  }

  func ring(_ day: BloomDay) -> some View {
    ZStack {
      Circle().stroke(moss.opacity(0.16), lineWidth: 4)
      Circle().trim(from: 0, to: CGFloat(day.completed) / CGFloat(max(day.planned, 1)))
        .stroke(moss, style: StrokeStyle(lineWidth: 4, lineCap: .round)).rotationEffect(
          .degrees(-90))
      Text(day.planned == 0 ? "—" : "\(day.completed)/\(day.planned)").font(
        .system(size: 15, weight: .semibold)
      ).padding(4)
    }.aspectRatio(1, contentMode: .fit)
  }

  func row(_ item: BloomItem, _ day: BloomDay) -> some View {
    HStack(spacing: 5) {
      Link(destination: url(item, "records")) {
        HStack(spacing: 5) {
          art(item.art).resizable().scaledToFit().frame(width: 31, height: 31)
          VStack(alignment: .leading, spacing: 2) {
            Text(item.name).font(.system(size: 14, weight: .semibold))
            Text(item.detail(strings: strings)).font(.system(size: 11)).foregroundStyle(.secondary)
          }.frame(maxWidth: .infinity, alignment: .leading)
        }
      }
      action(item, day)
    }.frame(maxHeight: .infinity)
  }

  @ViewBuilder func contents(_ day: BloomDay) -> some View {
    if family == .accessoryInline {
      Text(
        strings.format(
          strings.inlineSummary,
          ["completed": "\(day.completed)", "planned": "\(day.planned)"]))
    } else if family == .accessoryCircular {
      ring(day).padding(4)
    } else if family == .accessoryRectangular {
      if let item = entry.item {
        HStack(spacing: 3) {
          VStack(alignment: .leading) {
            Text(item.name).font(.headline)
            Text(item.detail(strings: strings)).font(.caption2)
          }.privacySensitive()
          action(item, day)
        }
      } else {
        Text(day.empty)
      }
    } else {
      switch kind {
      case .window:
        GeometryReader { geo in
          VStack(spacing: 0) {
            art(dark ? "scene-focus" : "scene-today", pixels: 720).resizable().scaledToFill()
              .frame(width: geo.size.width, height: geo.size.height * 0.60).clipped()
              .mask(
                LinearGradient(
                  colors: [.black, .black, .black, .black, .clear], startPoint: .top,
                  endPoint: .bottom))
            HStack {
              VStack(alignment: .leading, spacing: 4) {
                Text(day.title).font(.system(size: 17, weight: .bold, design: .serif))
                Text(
                  day.active.isEmpty
                    ? day.empty
                    : strings.format(
                      strings.completedSub,
                      ["weekday": day.weekday, "completed": "\(day.completed)"])
                )
                .font(.caption2)
              }
              Spacer(minLength: 3)
              ring(day).frame(width: 41)
            }.padding(.horizontal, 13).padding(.bottom, 9).frame(maxHeight: .infinity)
          }
        }
      case .tasks:
        HStack(spacing: 9) {
          VStack(alignment: .leading, spacing: 2) {
            Text(strings.todayHeader).font(.system(size: 18, weight: .bold, design: .serif))
            HStack(alignment: .firstTextBaseline, spacing: 3) {
              Text("\(day.completed)").font(.title.bold()).foregroundStyle(moss)
              Text(strings.format(strings.plannedSuffix, ["planned": "\(day.planned)"]))
                .font(.subheadline)
            }
            art(dark ? "pet-cat-sleep" : "pet-cat-paw", pixels: 320).resizable().scaledToFill()
              .frame(maxHeight: .infinity).clipped()
          }.padding(.top, 12).padding(.leading, 10).frame(width: 105)
            .background(
              LinearGradient(
                colors: [moss.opacity(0.12), .clear], startPoint: .top, endPoint: .bottom))
          VStack(spacing: 0) {
            if day.active.isEmpty { Text(day.empty) }
            ForEach(Array(day.ordered.prefix(3))) { item in row(item, day) }
          }.padding(.trailing, 11).padding(.vertical, 5).frame(maxWidth: .infinity)
        }
      case .single, .trail:
        if let item = entry.item {
          VStack(alignment: .leading, spacing: 4) {
            HStack {
              if kind == .trail {
                art(item.art).resizable().scaledToFit().frame(width: 32, height: 32)
              }
              Text(item.name).font(.system(size: 18, weight: .bold, design: .serif))
              Spacer(minLength: 2)
              if kind == .single {
                art(item.art).resizable().scaledToFit().frame(width: 45, height: 44)
              } else {
                action(item, day)
              }
            }
            if kind == .single {
              Text(item.detail(strings: strings)).font(.system(size: 16, weight: .semibold))
              ProgressView(value: item.progress).tint(moss)
              Spacer(minLength: 0)
              action(item, day, wide: true)
            } else {
              trail(item)
            }
          }.padding(.horizontal, 16).padding(.vertical, 10)
        } else {
          Text(entry.selected == nil ? day.empty : strings.reselectProject)
        }
      case .garden: garden(day)
      }
    }
  }

  func trail(_ item: BloomItem) -> some View {
    let history = item.history
    let run = history.dropLast(history.last == 0 ? 1 : 0).reversed().filter { $0 >= 0 }.prefix {
      $0 == 1
    }.count
    return HStack(spacing: 18) {
      VStack(spacing: 3) {
        ForEach(0..<7, id: \.self) { r in
          HStack(spacing: 3) {
            ForEach(0..<12, id: \.self) { c in
              let i = c * 7 + r
              RoundedRectangle(cornerRadius: 3).fill(
                i >= history.count ? .clear : moss.opacity(history[i] == 1 ? 1 : 0.14))
            }
          }
        }
      }.aspectRatio(12.0 / 7, contentMode: .fit)
      VStack(alignment: .leading, spacing: 6) {
        Text(strings.recent12Weeks).font(.caption).foregroundStyle(.secondary)
        Text(strings.format(strings.totalDays, ["count": "\(history.filter { $0 == 1 }.count)"]))
        Text(strings.format(strings.streakDays, ["count": "\(run)"]))
      }.font(.subheadline.bold()).frame(maxWidth: .infinity)
    }
  }

  func garden(_ day: BloomDay) -> some View {
    let rows = (day.month.count + day.leading + 6) / 7
    let week = day.resolvedWeekdays
    return VStack(spacing: 4) {
      HStack {
        Text(day.resolvedMonthTitle).font(.title3.bold())
        Spacer()
        Text(strings.format(strings.perfectDays, ["count": "\(day.month.filter { $0 == 2 }.count)"]))
          .font(.subheadline.bold()).foregroundStyle(moss)
      }
      HStack {
        ForEach(Array(week.enumerated()), id: \.offset) { _, c in
          Text(c).frame(maxWidth: .infinity)
        }
      }.font(.caption)
      ForEach(0..<rows, id: \.self) { r in
        HStack {
          ForEach(0..<7, id: \.self) { c in
            let i = r * 7 + c - day.leading
            if day.month.indices.contains(i) {
              let n = day.month[i]
              let date = String(day.date.prefix(8)) + String(format: "%02d", i + 1)
              Link(destination: url(date: n < 0 ? day.date : date)) {
                VStack(spacing: 1) {
                  Image(systemName: n == 2 ? "camera.macro" : n == 1 ? "leaf.fill" : "circle.fill")
                    .resizable().scaledToFit().frame(maxHeight: n <= 0 ? 4 : 19)
                    .foregroundStyle(n == 2 ? bloom : moss).opacity(
                      n < 0 ? 0 : n == 0 ? 0.25 : 1
                    )
                    .frame(maxHeight: .infinity)
                  Text("\(i+1)").font(.system(size: 11)).frame(width: 22)
                    .foregroundStyle(date == day.date ? paper : ink).background(
                      date == day.date ? moss : .clear, in: Capsule())
                }.frame(maxWidth: .infinity, maxHeight: .infinity)
              }
            } else {
              Color.clear.frame(maxWidth: .infinity)
            }
          }
        }
      }
      Divider()
      if let item = day.ordered.first { row(item, day).frame(height: 44) } else { Text(day.empty) }
    }.padding(15)
  }

  var body: some View {
    Group {
      if let day = entry.day { contents(day) } else { Text(strings.openToRefresh).font(.caption) }
    }.monospacedDigit().lineLimit(1).minimumScaleFactor(0.65).foregroundStyle(ink)
      .containerBackground(for: .widget) { paper }
      .widgetURL(url(kind == .single || kind == .trail ? entry.item : nil))
  }
}

struct BloomStaticWidget: Widget {
  init() { layout = .window }
  init(layout: LayoutKind) { self.layout = layout }
  let layout: LayoutKind
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "Bloom.\(layout)", provider: StaticProvider()) { entry in
      Journal(kind: layout, entry: entry)
    }
    .configurationDisplayName(layout.displayName)
    .description(layout.descriptionText)
    .supportedFamilies(layout.families)
    .contentMarginsDisabled()
  }
}

struct BloomConfigurableWidget: Widget {
  init() { layout = .single }
  init(layout: LayoutKind) { self.layout = layout }
  let layout: LayoutKind
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: "Bloom.\(layout)", intent: ProjectChoice.self, provider: Provider()
    ) { entry in
      Journal(kind: layout, entry: entry)
    }
    .configurationDisplayName(layout.displayName)
    .description(layout.descriptionText)
    .supportedFamilies(layout.families)
    .contentMarginsDisabled()
  }
}

@main struct BloomBundle: WidgetBundle {
  var body: some Widget {
    BloomStaticWidget(layout: .window)
    BloomStaticWidget(layout: .tasks)
    BloomConfigurableWidget(layout: .single)
    BloomStaticWidget(layout: .garden)
    BloomConfigurableWidget(layout: .trail)
  }
}
