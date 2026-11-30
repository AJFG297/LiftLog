import ExpoModulesCore
import UIKit

/// Switches the home screen icon between the alternate icon sets that plugins/app-icon-variants.js
/// writes from app/brand-icons.json.
public class ForzaAppIconModule: Module {
  private static let defaultIcon = "vermilion"

  // Mirrors app/brand-icons.json (checked by app-icon.spec.ts). nil is the primary icon.
  private static let iconNames: [String: String?] = [
    "vermilion": nil,
    "forest": "AppIconForest",
    "blue": "AppIconBlue",
    "violet": "AppIconViolet",
    "rose": "AppIconRose",
    "teal": "AppIconTeal",
    "amber": "AppIconAmber",
    "obsidian": "AppIconObsidian",
    "paper": "AppIconPaper",
  ]

  public func definition() -> ModuleDefinition {
    Name("ForzaAppIcon")

    Function("isSupported") { () -> Bool in
      Self.onMain { UIApplication.shared.supportsAlternateIcons }
    }

    Function("getIcon") { () -> String in
      Self.onMain { Self.key(for: UIApplication.shared.alternateIconName) }
    }

    AsyncFunction("setIcon") { (key: String, promise: Promise) in
      guard let targetName = Self.iconNames[key] else {
        promise.reject("ERR_UNKNOWN_ICON", "Unknown app icon: \(key)")
        return
      }
      DispatchQueue.main.async {
        if UIApplication.shared.alternateIconName == targetName {
          promise.resolve(true)
          return
        }
        UIApplication.shared.setAlternateIconName(targetName) { error in
          if let error = error {
            promise.reject("ERR_SET_ICON", error.localizedDescription)
          } else {
            promise.resolve(true)
          }
        }
      }
    }
  }

  private static func key(for iconName: String?) -> String {
    guard let iconName = iconName else { return defaultIcon }
    return iconNames.first(where: { $0.value == iconName })?.key ?? defaultIcon
  }

  private static func onMain<T>(_ work: () -> T) -> T {
    if Thread.isMainThread {
      return work()
    }
    return DispatchQueue.main.sync(execute: work)
  }
}
