import Foundation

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
  func format(_ n: Int) -> String {
    if action == "focus" {
      return n % 60 == 0 ? "\(n / 60) 分" : "\(n / 60)分\(n % 60)秒"
    }
    return (Double(n) / Double(scale)).formatted(.number.precision(.fractionLength(0...2)))
  }
  var detail: String { "\(label)\(format(value)) / \(format(goal)) \(unit)" }
  var button: String {
    if action == "focus" { return "专注" }
    if full { return "达标" }
    if action == "input" { return "记录" }
    return step == 1 && scale == 1 && goal == 1 ? "打卡" : "＋" + format(step)
  }
}

struct BloomDay: Codable {
  let date, title, weekday, empty: String
  let start, end: Int64
  let leading, index, weekStart: Int
  var month: [Int]
  var items: [BloomItem]
  var active: [BloomItem] { items.filter(\.visible) }
  var planned: Int { active.filter { $0.required || $0.count > 0 }.count }
  var completed: Int { active.filter(\.done).count }
  var ordered: [BloomItem] { active.filter { !$0.done } + active.filter(\.done) }
}

struct BloomTap: Codable {
  let id, projectId, date: String
  let value: Int
  let at: Int64
}

struct WidgetStore: Codable {
  var dataset = ""
  var days = [BloomDay]()
  var pending = [BloomTap]()
  var offset: Int64 = 0
  var zone = ""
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
