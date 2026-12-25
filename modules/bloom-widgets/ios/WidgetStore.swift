import Foundation

private func wLoc(_ key: String, _ fallback: String) -> String {
  NSLocalizedString(key, tableName: "Localizable", bundle: .main, value: fallback, comment: "")
}

struct WidgetStrings: Codable {
  var openToRefresh: String
  var reselectProject: String
  var reselectShort: String
  var chooseTitle: String
  var chooseEmpty: String
  var todayHeader: String
  var recent12Weeks: String
  var checkIn: String
  var focus: String
  var done: String
  var log: String
  var rest: String
  var minExact: String
  var minSec: String
  var inlineSummary: String
  var completedSub: String
  var plannedSuffix: String
  var perfectDays: String
  var totalDays: String
  var streakDays: String
  var a11yRing: String
  var a11yGarden: String
  var a11yHeat: String

  static var fallback: WidgetStrings {
    WidgetStrings(
      openToRefresh: wLoc("widget.open_to_refresh", "Open Sunsprig to refresh"),
      reselectProject: wLoc("widget.reselect_project", "Hold to pick a habit"),
      reselectShort: wLoc("widget.entity.reselect", "Select a habit"),
      chooseTitle: wLoc("widget.intent.choose_title", "Choose Habit"),
      chooseEmpty: wLoc("widget.open_to_refresh", "Open Sunsprig to refresh"),
      todayHeader: wLoc("widget.today_header", "Today"),
      recent12Weeks: wLoc("widget.recent_12_weeks", "Past 12 wks"),
      checkIn: wLoc("widget.action.checkin", "Check in"),
      focus: wLoc("widget.action.focus", "Focus"),
      done: wLoc("widget.action.done", "Done"),
      log: wLoc("widget.action.log", "Log"),
      rest: wLoc("widget.action.rest", "Rest"),
      minExact: wLoc("widget.unit.min_exact", "{{m}}m"),
      minSec: wLoc("widget.unit.min_sec", "{{m}}m {{s}}s"),
      inlineSummary: wLoc("widget.fmt.inline_summary", "Sunsprig · {{completed}}/{{planned}}"),
      completedSub: wLoc("widget.fmt.completed_sub", "{{weekday}} · {{completed}} done"),
      plannedSuffix: wLoc("widget.fmt.planned_suffix", "/ {{planned}}"),
      perfectDays: wLoc("widget.fmt.perfect_days", "{{count}} full"),
      totalDays: wLoc("widget.fmt.total_days", "Total {{count}}d"),
      streakDays: wLoc("widget.fmt.streak_days", "Streak {{count}}d"),
      a11yRing: "{{completed}}/{{planned}}",
      a11yGarden: wLoc("widget.kind.garden", "Monthly Garden"),
      a11yHeat: wLoc("widget.recent_12_weeks", "Past 12 wks")
    )
  }

  func format(_ template: String, _ values: [String: String]) -> String {
    values.reduce(template) { acc, pair in
      acc.replacingOccurrences(of: "{{\(pair.key)}}", with: pair.value)
    }
  }
}

struct BloomItem: Codable, Identifiable {
  let id, name, art, unit, action, label: String
  let step, scale, goal, cap: Int
  var periodBase: Int
  let required, visible, cumulative: Bool
  var period: String? = nil
  var count: Int
  var history: [Int]
  var done: Bool { cumulative ? count > 0 : count >= goal }
  var full: Bool { cumulative ? count >= cap : done }
  var value: Int { periodBase + count }
  var progress: Double { min(1, Double(value) / Double(max(1, goal))) }
  func format(_ n: Int, strings: WidgetStrings = .fallback) -> String {
    if action == "focus" {
      if n % 60 == 0 {
        return strings.format(strings.minExact, ["m": "\(n / 60)"])
      }
      return strings.format(strings.minSec, ["m": "\(n / 60)", "s": "\(n % 60)"])
    }
    return (Double(n) / Double(scale)).formatted(.number.precision(.fractionLength(0...2)))
  }
  func detail(strings: WidgetStrings = .fallback) -> String {
    let suffix = unit.isEmpty ? "" : " \(unit)"
    return "\(label)\(format(value, strings: strings)) / \(format(goal, strings: strings))\(suffix)"
  }
  func button(strings: WidgetStrings = .fallback) -> String {
    if action == "focus" { return strings.focus }
    if full { return strings.done }
    if action == "input" { return strings.log }
    return step == 1 && scale == 1 && goal == 1 ? strings.checkIn : "+" + format(step, strings: strings)
  }
}

struct BloomDay: Codable {
  let date, title, weekday, empty: String
  var monthTitle: String? = nil
  var weekdays: [String]? = nil
  let start, end: Int64
  let leading, index, weekStart: Int
  var month: [Int]
  var items: [BloomItem]
  var active: [BloomItem] { items.filter(\.visible) }
  var planned: Int { active.filter { $0.required || $0.count > 0 }.count }
  var completed: Int { active.filter(\.done).count }
  var ordered: [BloomItem] { active.filter { !$0.done } + active.filter(\.done) }

  var resolvedMonthTitle: String {
    if let mt = monthTitle, !mt.isEmpty { return mt }
    return String(date.prefix(7))
  }

  var resolvedWeekdays: [String] {
    if let w = weekdays, w.count == 7 { return w }
    let raw = weekStart == 1
      ? wLoc("widget.weekdays_mon", "M,T,W,T,F,S,S")
      : wLoc("widget.weekdays_sun", "S,M,T,W,T,F,S")
    return raw.split(separator: ",").map(String.init)
  }
}

struct BloomTap: Codable {
  let id, projectId, date: String
  let value: Int
  let at: Int64
}

struct WidgetStore: Codable {
  var dataset = ""
  var locale: String? = nil
  var strings: WidgetStrings? = nil
  var days = [BloomDay]()
  var pending = [BloomTap]()
  var offset: Int64 = 0
  var zone = ""
  var resolvedStrings: WidgetStrings { strings ?? .fallback }
  static var now: Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
  func day(_ timestamp: Int64) -> BloomDay? {
    guard TimeZone(identifier: zone)?.secondsFromGMT() == TimeZone.current.secondsFromGMT() else {
      return nil
    }
    return days.first { $0.start <= timestamp && timestamp < $0.end }
  }

  // Lock a separate inode so atomic replacement never drops a concurrent tap.
  static func access<T>(write: Bool = false, _ block: (inout WidgetStore) throws -> T) throws -> T {
    let bundle = Bundle.main
    let id = bundle.bundleIdentifier ?? ""
    let appId =
      bundle.bundleURL.pathExtension == "appex" ? String(id.dropLast(".widgets".count)) : id
    guard
      let dir = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: "group." + appId)
    else { throw CocoaError(.fileNoSuchFile) }
    let file = dir.appendingPathComponent("widgets-v1.json")
    let fd = open(dir.appendingPathComponent("widgets.lock").path, O_CREAT | O_RDWR, 0o600)
    guard fd >= 0 else { throw CocoaError(.fileWriteNoPermission) }
    defer { close(fd) }
    guard flock(fd, LOCK_EX) == 0 else { throw CocoaError(.fileLocking) }
    var store =
      FileManager.default.fileExists(atPath: file.path)
      ? try JSONDecoder().decode(Self.self, from: Data(contentsOf: file)) : Self()
    let result = try block(&store)
    if write {
      try JSONEncoder().encode(store).write(
        to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
    return result
  }

  mutating func tap(
    _ project: String, _ date: String, _ expected: Int, _ dataset: String, now: Int64
  ) {
    guard self.dataset == dataset, let current = day(now), current.date == date,
      let item = current.active.first(where: { $0.id == project }),
      item.action == "quick", !item.full, item.step > 0, item.step == expected,
      pending.count < 1000
    else { return }
    pending.append(
      BloomTap(
        id: UUID().uuidString.lowercased(), projectId: project, date: date,
        value: item.step, at: now + offset))
    guard let todayIdx = days.firstIndex(where: { $0.date == date }) else { return }
    for d in days.indices where d >= todayIdx {
      guard let i = days[d].items.firstIndex(where: { $0.id == project }) else { continue }
      let delta = d - todayIdx
      if delta == 0 {
        days[d].items[i].count += item.step
      } else if item.cumulative, days[d].items[i].period == item.period {
        days[d].items[i].periodBase += item.step
      }
      let today = days[todayIdx]
      let todayDone = today.items.first(where: { $0.id == project })?.done ?? false
      if days[d].date.prefix(7) == date.prefix(7), let n = Int(date.suffix(2)),
        days[d].month.indices.contains(n - 1)
      {
        let mark: Int
        if today.planned == 0 {
          mark = -1
        } else if today.completed == today.planned {
          mark = 2
        } else if today.completed > 0 {
          mark = 1
        } else {
          mark = delta > 0 ? 0 : -1
        }
        days[d].month[n - 1] = mark
      }
      let historyIdx = days[d].index - delta
      if days[d].items[i].history.indices.contains(historyIdx) {
        days[d].items[i].history[historyIdx] = todayDone ? 1 : (item.required ? 0 : -1)
      }
    }
  }
}
