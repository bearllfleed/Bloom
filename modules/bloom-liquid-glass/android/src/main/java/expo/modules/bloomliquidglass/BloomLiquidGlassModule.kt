package expo.modules.bloomliquidglass

import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class TabOptionRecord : Record {
  @Field
  var value: String = ""

  @Field
  var label: String = ""

  @Field
  var disabled: Boolean = false
}

class BloomLiquidGlassModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BloomLiquidGlass")

    Constant("sdkInt") { Build.VERSION.SDK_INT }
    Constant("supportsBlur") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.S }
    Constant("supportsLens") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU }

    View(BloomLiquidGlassTabsView::class) {
      Events("onSelectionChange")

      Prop("options") { view: BloomLiquidGlassTabsView, options: List<TabOptionRecord> ->
        view.setOptions(options)
      }
      Prop("selectedValue") { view: BloomLiquidGlassTabsView, value: String ->
        view.setSelectedValue(value)
      }
      Prop("disabled") { view: BloomLiquidGlassTabsView, disabled: Boolean ->
        view.setControlDisabled(disabled)
      }
      Prop("isDark") { view: BloomLiquidGlassTabsView, isDark: Boolean ->
        view.setIsDark(isDark)
      }
      Prop("accentColor") { view: BloomLiquidGlassTabsView, color: String ->
        view.setAccentColor(color)
      }
      Prop("idleTextColor") { view: BloomLiquidGlassTabsView, color: String ->
        view.setIdleTextColor(color)
      }
      Prop("trackColor") { view: BloomLiquidGlassTabsView, color: String ->
        view.setTrackColor(color)
      }
      Prop("controlHeight") { view: BloomLiquidGlassTabsView, height: Double ->
        view.setControlHeight(height)
      }
      Prop("optimistic") { view: BloomLiquidGlassTabsView, optimistic: Boolean ->
        view.setOptimistic(optimistic)
      }
    }

    View(BloomGlassSurfaceView::class) {
      Prop("sourceNativeId") { view: BloomGlassSurfaceView, id: String? ->
        view.setSourceNativeId(id)
      }
      Prop("overlayNativeId") { view: BloomGlassSurfaceView, id: String? ->
        view.setOverlayNativeId(id)
      }
      Prop("refreshKey") { view: BloomGlassSurfaceView, key: String? ->
        view.setRefreshKey(key)
      }
      Prop("borderRadius") { view: BloomGlassSurfaceView, radius: Double ->
        view.setBorderRadius(radius)
      }
      Prop("tintColor") { view: BloomGlassSurfaceView, color: String? ->
        view.setTintColor(color)
      }
      Prop("fallbackColor") { view: BloomGlassSurfaceView, color: String? ->
        view.setFallbackColor(color)
      }
      Prop("isDark") { view: BloomGlassSurfaceView, isDark: Boolean ->
        view.setIsDark(isDark)
      }
      Prop("blurRadiusDp") { view: BloomGlassSurfaceView, radius: Double ->
        view.setBlurRadiusDp(radius)
      }
      Prop("refractionHeightDp") { view: BloomGlassSurfaceView, height: Double ->
        view.setRefractionHeightDp(height)
      }
      Prop("refractionAmountDp") { view: BloomGlassSurfaceView, amount: Double ->
        view.setRefractionAmountDp(amount)
      }
      Prop("depthEffect") { view: BloomGlassSurfaceView, enabled: Boolean ->
        view.setDepthEffect(enabled)
      }
      Prop("chromaticAberration") { view: BloomGlassSurfaceView, enabled: Boolean ->
        view.setChromaticAberration(enabled)
      }
      Prop("trackPosition") { view: BloomGlassSurfaceView, enabled: Boolean ->
        view.setTrackPosition(enabled)
      }
      Prop("highlightAlpha") { view: BloomGlassSurfaceView, alpha: Double ->
        view.setHighlightAlpha(alpha)
      }
      Prop("shadowAlpha") { view: BloomGlassSurfaceView, alpha: Double ->
        view.setShadowAlpha(alpha)
      }
    }
  }
}
