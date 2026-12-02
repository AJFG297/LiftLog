package expo.modules.nativelib

import android.app.Activity
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class HealthConnectPrivacyActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    setTheme(if (night) android.R.style.Theme_Material_NoActionBar else android.R.style.Theme_Material_Light_NoActionBar)
    super.onCreate(savedInstanceState)

    val background = if (night) Color.rgb(27, 25, 23) else Color.rgb(245, 244, 240)
    val foreground = if (night) Color.rgb(245, 244, 240) else Color.rgb(27, 25, 23)
    val padding = (24 * resources.displayMetrics.density).toInt()
    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(padding, padding, padding, padding)
      addView(TextView(context).apply {
        text = "Forza Privacy Policy"
        textSize = 24f
        setTypeface(null, Typeface.BOLD)
        setTextColor(foreground)
        if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
      })
      addView(TextView(context).apply {
        text = """
          Health Connect export is off by default. You can turn it on or off in Forza settings.

          Forza requests write access to workouts (ExerciseSession) and body weight (Weight) when you enable export. Forza writes body weight only when you log it. Forza never reads health data.

          When you delete a workout with export enabled, Forza attempts to remove the matching records it created.

          Forza writes these records to Health Connect on your device. Forza never sends Health Connect data to external servers or advertisers.

          Forza's use of information handled through Health Connect adheres to the Health Connect Permissions policy, including the Limited Use requirements.
        """.trimIndent()
        textSize = 16f
        setTextColor(foreground)
        setPadding(0, padding, 0, padding)
      })
      addView(Button(context).apply {
        text = "Open full privacy policy"
        setOnClickListener {
          startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/AJFG297/LiftLog/blob/main/docs/PrivacyPolicy.md")))
        }
      })
      addView(Button(context).apply {
        text = "Close"
        setOnClickListener { finish() }
      })
    }
    val screen = ScrollView(this).apply {
      setBackgroundColor(background)
      addView(content)
    }
    if (Build.VERSION.SDK_INT >= 30) {
      window.setDecorFitsSystemWindows(false)
      val lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
      window.insetsController?.setSystemBarsAppearance(if (night) 0 else lightBars, lightBars)
      screen.setOnApplyWindowInsetsListener { view, insets ->
        val safe = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
        view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
        insets
      }
    } else {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility = if (night) 0 else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
      @Suppress("DEPRECATION")
      window.statusBarColor = background
    }
    setContentView(screen)
  }
}
