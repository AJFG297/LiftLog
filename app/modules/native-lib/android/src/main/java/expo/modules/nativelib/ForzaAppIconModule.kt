package expo.modules.nativelib

import android.app.Activity
import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Switches the launcher icon by enabling one `<activity-alias>` of MainActivity and disabling the rest
 * (the aliases come from app/brand-icons.json via plugins/app-icon-variants.js).
 *
 * Changing component state can make the launcher drop the app's task, so a change is held until the app
 * has no started activities (the user left Forza) and applied then. getIcon reports the pending choice so
 * the settings screen stays consistent meanwhile. setIcon runs on the main queue, where the lifecycle
 * callbacks also run, so the started-activity bookkeeping has a single thread.
 */
class ForzaAppIconModule : Module() {
  // Written on the main queue, read by the synchronous getIcon on the JS thread.
  @Volatile private var pendingIconKey: String? = null
  private var lifecycleCallbacks: Application.ActivityLifecycleCallbacks? = null
  private val startedActivities = mutableSetOf<Int>()

  override fun definition() = ModuleDefinition {
    Name("ForzaAppIcon")

    OnCreate {
      appContext.reactContext?.applicationContext?.let { ensureLifecycleCallbacks(it) }
    }

    Function("isSupported") { true }

    Function("getIcon") {
      pendingIconKey ?: currentIconKey(requireContext())
    }

    AsyncFunction("setIcon") { key: String ->
      if (!ICON_ALIASES.containsKey(key)) {
        throw IllegalArgumentException("Unknown app icon: $key")
      }
      val context = requireContext()
      if (currentIconKey(context) == key) {
        pendingIconKey = null
        return@AsyncFunction true
      }
      pendingIconKey = key
      ensureLifecycleCallbacks(context)
      if (startedActivities.isEmpty()) {
        return@AsyncFunction applyIcon(context, key)
      }
      true
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      val callbacks = lifecycleCallbacks ?: return@OnDestroy
      (appContext.reactContext?.applicationContext as? Application)
        ?.unregisterActivityLifecycleCallbacks(callbacks)
      lifecycleCallbacks = null
      startedActivities.clear()
    }
  }

  private fun requireContext(): Context =
    appContext.reactContext?.applicationContext ?: throw IllegalStateException("No React context")

  private fun ensureLifecycleCallbacks(context: Context) {
    if (lifecycleCallbacks != null) return
    val application = context as? Application ?: return
    appContext.currentActivity?.let { startedActivities.add(System.identityHashCode(it)) }
    val callbacks = object : Application.ActivityLifecycleCallbacks {
      override fun onActivityStarted(activity: Activity) {
        startedActivities.add(System.identityHashCode(activity))
      }

      override fun onActivityStopped(activity: Activity) {
        startedActivities.remove(System.identityHashCode(activity))
        val key = pendingIconKey ?: return
        if (!activity.isChangingConfigurations && startedActivities.isEmpty()) {
          applyIcon(application, key)
        }
      }

      override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
      override fun onActivityResumed(activity: Activity) {}
      override fun onActivityPaused(activity: Activity) {}
      override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
      override fun onActivityDestroyed(activity: Activity) {}
    }
    application.registerActivityLifecycleCallbacks(callbacks)
    lifecycleCallbacks = callbacks
  }

  private fun applyIcon(context: Context, targetKey: String): Boolean {
    val packageManager = context.packageManager
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val settings = buildList {
          add(
            PackageManager.ComponentEnabledSetting(
              componentFor(context, targetKey),
              PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
              PackageManager.DONT_KILL_APP,
            ),
          )
          for (key in ICON_ALIASES.keys) {
            if (key == targetKey) continue
            val component = componentFor(context, key)
            if (packageManager.getComponentEnabledSetting(component) !=
              PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            ) {
              add(
                PackageManager.ComponentEnabledSetting(
                  component,
                  PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                  PackageManager.DONT_KILL_APP,
                ),
              )
            }
          }
        }
        packageManager.setComponentEnabledSettings(settings)
      } else {
        // Enable the new alias before disabling the old one so there is never a moment with no launcher entry.
        packageManager.setComponentEnabledSetting(
          componentFor(context, targetKey),
          PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
          PackageManager.DONT_KILL_APP,
        )
        for (key in ICON_ALIASES.keys) {
          if (key == targetKey) continue
          val component = componentFor(context, key)
          if (packageManager.getComponentEnabledSetting(component) !=
            PackageManager.COMPONENT_ENABLED_STATE_DISABLED
          ) {
            packageManager.setComponentEnabledSetting(
              component,
              PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
              PackageManager.DONT_KILL_APP,
            )
          }
        }
      }
      true
    } catch (err: Exception) {
      Log.e(TAG, "Failed to apply app icon $targetKey", err)
      false
    } finally {
      pendingIconKey = null
    }
  }

  private fun currentIconKey(context: Context): String {
    val packageManager = context.packageManager
    // DEFAULT means "as the manifest says", where only the default alias is enabled. So an alternate is
    // active only when explicitly enabled, and the default is active otherwise.
    for (key in ICON_ALIASES.keys) {
      if (key == DEFAULT_ICON) continue
      if (packageManager.getComponentEnabledSetting(componentFor(context, key)) ==
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED
      ) {
        return key
      }
    }
    return DEFAULT_ICON
  }

  // Alias names in the manifest are relative to the Gradle namespace, which this app keeps equal to the
  // application id.
  private fun componentFor(context: Context, key: String) =
    ComponentName(context.packageName, context.packageName + ICON_ALIASES.getValue(key))

  companion object {
    private const val TAG = "ForzaAppIconModule"
    private const val DEFAULT_ICON = "vermilion"

    // Mirrors app/brand-icons.json (checked by app-icon.spec.ts).
    private val ICON_ALIASES = linkedMapOf(
      "vermilion" to ".MainActivityIconVermilion",
      "forest" to ".MainActivityIconForest",
      "blue" to ".MainActivityIconBlue",
      "violet" to ".MainActivityIconViolet",
      "rose" to ".MainActivityIconRose",
      "teal" to ".MainActivityIconTeal",
      "amber" to ".MainActivityIconAmber",
      "obsidian" to ".MainActivityIconObsidian",
      "paper" to ".MainActivityIconPaper",
    )
  }
}
