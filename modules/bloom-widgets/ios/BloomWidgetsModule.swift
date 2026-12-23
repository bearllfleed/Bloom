import ExpoModulesCore
import WidgetKit

public class BloomWidgetsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BloomWidgets")
    Function("pending") { () throws -> String in
      try WidgetStore.access { store in
        String(decoding: try JSONEncoder().encode(store.pending), as: UTF8.self)
      }
    }
    Function("publish") { (json: String, acknowledged: [String]) throws -> Bool in
      let next = try JSONDecoder().decode(WidgetStore.self, from: Data(json.utf8))
      let accepted = try WidgetStore.access(write: true) { store in
        guard store.pending.map(\.id) == acknowledged else { return false }
        store = next
        return true
      }
      if accepted { WidgetCenter.shared.reloadAllTimelines() }
      return accepted
    }
    Function("dataset") { () throws -> String in try WidgetStore.access { $0.dataset } }
  }
}
