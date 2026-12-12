import ExpoModulesCore
import Darwin
import HealthKit

public final class BloomWaterModule: Module {
  private let store = HKHealthStore()
  private let water = HKQuantityType(.dietaryWater)
  private let pageSize = 500

  private var available: Bool {
    #if targetEnvironment(simulator)
    return false
    #else
    var device = utsname()
    guard uname(&device) == 0 else { return false }
    let model = withUnsafeBytes(of: device.machine) { bytes in
      String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
    }
    return model.hasPrefix("iPhone") && HKHealthStore.isHealthDataAvailable() &&
      Bundle.main.object(forInfoDictionaryKey: "NSHealthShareUsageDescription") != nil
    #endif
  }

  public func definition() -> ModuleDefinition {
    Name("BloomWater")
    Function("isAvailable") { self.available }
    Function("storageDirectory") { (create: Bool) throws -> String? in
      let manager = FileManager.default
      var directory = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                      appropriateFor: nil, create: true).appendingPathComponent("BloomPrivate", isDirectory: true)
      if !create {
        return manager.fileExists(atPath: directory.appendingPathComponent("bloom-water.db").path) ? directory.path : nil
      }
      try manager.createDirectory(at: directory, withIntermediateDirectories: true,
                                  attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try directory.setResourceValues(values)
      return directory.path
    }
    AsyncFunction("requestRead") { (promise: Promise) in
      guard self.available else { return promise.resolve(false) }
      self.store.requestAuthorization(toShare: [], read: [self.water]) { success, _ in
        promise.resolve(success)
      }
    }
    AsyncFunction("readPage") { (startMillis: Double, cursor: String?, promise: Promise) in
      guard self.available else { return promise.resolve(nil) }
      let anchor: HKQueryAnchor?
      if let cursor {
        guard let data = Data(base64Encoded: cursor),
              let saved = try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data) else {
          return promise.resolve(nil)
        }
        anchor = saved
      } else {
        anchor = nil
      }
      let predicate = HKQuery.predicateForSamples(withStart: Date(timeIntervalSince1970: startMillis / 1000),
                                                   end: nil, options: .strictStartDate)
      let query = HKAnchoredObjectQuery(type: self.water, predicate: predicate, anchor: anchor, limit: self.pageSize) {
        _, samples, deleted, newAnchor, error in
        guard error == nil, let newAnchor,
              let data = try? NSKeyedArchiver.archivedData(withRootObject: newAnchor, requiringSecureCoding: true) else {
          return promise.resolve(nil)
        }
        let unit = HKUnit.literUnit(with: .milli)
        let water = (samples ?? []).compactMap { sample -> [String: Any]? in
          guard let sample = sample as? HKQuantitySample else { return nil }
          let value = sample.quantity.doubleValue(for: unit)
          guard value.isFinite, value > 0 else { return nil }
          return ["id": sample.uuid.uuidString, "at": sample.startDate.timeIntervalSince1970 * 1000, "ml": value]
        }
        promise.resolve([
          "samples": water,
          "deleted": (deleted ?? []).map { $0.uuid.uuidString },
          "cursor": data.base64EncodedString(),
          "hasMore": (samples?.count ?? 0) + (deleted?.count ?? 0) >= self.pageSize
        ])
      }
      self.store.execute(query)
    }
  }
}
