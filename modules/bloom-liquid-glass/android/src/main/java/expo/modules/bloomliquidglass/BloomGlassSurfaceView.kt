package expo.modules.bloomliquidglass

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import com.facebook.react.uimanager.util.ReactFindViewUtil
import com.kyant.backdrop.Backdrop
import com.kyant.backdrop.drawBackdrop
import com.kyant.backdrop.effects.blur
import com.kyant.backdrop.effects.lens
import com.kyant.backdrop.effects.vibrancy
import com.kyant.backdrop.highlight.Highlight
import com.kyant.backdrop.shadow.Shadow
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference

private val activeSamplingViews = ThreadLocal.withInitial { HashSet<Int>() }

/**
 * 使用 Kyant0/AndroidLiquidGlass 对指定 sibling React Native 视图进行实时局部折射采样。
 * - Android 13+ (API 33+)：AGSL lens 折射 + vibrancy + RenderEffect blur + 动态边缘高光；
 * - Android 12 (API 31-32)：vibrancy + RenderEffect blur + 边缘高光（不调用 lens）；
 * - 支持可选 overlayNativeId（例如底栏水滴同时采样页面背景与底栏图标层）与 trackPosition（随滑块平移实时重采样）。
 */
class BloomGlassSurfaceView(
  context: Context,
  appContext: AppContext,
) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout: Boolean = true

  private var sourceNativeId: String? = null
  private var overlayNativeId: String? = null
  private var sourceViewRef: WeakReference<View>? = null
  private var overlayViewRef: WeakReference<View>? = null
  private var findSourceListener: ReactFindViewUtil.OnViewFoundListener? = null
  private var findOverlayListener: ReactFindViewUtil.OnViewFoundListener? = null
  private var refreshQueued = false
  private var animateRefreshUntil = 0L
  private var trackPositionEnabled = false
  private var preDrawAttached = false
  private var lastTrackedX = Int.MIN_VALUE
  private var lastTrackedY = Int.MIN_VALUE
  private var lastTrackedWidth = -1
  private val glassLoc = IntArray(2)
  private val sourceLoc = IntArray(2)
  private val overlayLoc = IntArray(2)
  private val probeLoc = IntArray(2)

  private var borderRadiusDpState by mutableDoubleStateOf(32.0)
  private var tintColorState by mutableStateOf(Color(0x28FFFAF0))
  private var fallbackColorState by mutableStateOf(Color(0xFFFFFAF0))
  private var isDarkState by mutableStateOf(false)
  private var blurRadiusDpState by mutableDoubleStateOf(10.0)
  private var refractionHeightDpState by mutableDoubleStateOf(16.0)
  private var refractionAmountDpState by mutableDoubleStateOf(28.0)
  private var depthEffectState by mutableStateOf(true)
  private var chromaticAberrationState by mutableStateOf(false)
  private var highlightAlphaState by mutableDoubleStateOf(0.8)
  private var shadowAlphaState by mutableDoubleStateOf(0.16)
  private var backdropTick by mutableIntStateOf(0)

  private val scrollListener = ViewTreeObserver.OnScrollChangedListener { scheduleRefresh() }
  private val layoutListener = ViewTreeObserver.OnGlobalLayoutListener { scheduleRefresh() }
  private val preDrawListener = ViewTreeObserver.OnPreDrawListener {
    if (trackPositionEnabled && isAttachedToWindow) {
      this@BloomGlassSurfaceView.getLocationInWindow(probeLoc)
      val curW = width
      if (probeLoc[0] != lastTrackedX || probeLoc[1] != lastTrackedY || curW != lastTrackedWidth) {
        lastTrackedX = probeLoc[0]
        lastTrackedY = probeLoc[1]
        lastTrackedWidth = curW
        backdropTick += 1
      }
    }
    true
  }

  private fun DrawScope.drawSiblingView(target: View, targetLoc: IntArray, pad: Float) {
    if (!target.isAttachedToWindow || target.width <= 0 || target.height <= 0) return
    target.getLocationInWindow(targetLoc)
    val dx = (glassLoc[0] - targetLoc[0]).toFloat()
    val dy = (glassLoc[1] - targetLoc[1]).toFloat()
    clipRect(
      left = -pad,
      top = -pad,
      right = size.width + pad,
      bottom = size.height + pad,
    ) {
      withTransform({
        translate(left = -dx, top = -dy)
      }) {
        target.draw(drawContext.canvas.nativeCanvas)
      }
    }
  }

  private val rnBackdrop = object : Backdrop {
    override val isCoordinatesDependent: Boolean = true

    override fun DrawScope.drawBackdrop(
      density: Density,
      coordinates: LayoutCoordinates?,
      layerBlock: (GraphicsLayerScope.() -> Unit)?,
    ) {
      // 读取状态使滚动、tab 切换与滑块平移时触发 Compose 重录。
      @Suppress("UNUSED_EXPRESSION")
      backdropTick

      val source = sourceViewRef?.get()
      val overlay = overlayViewRef?.get()
      val nativeCanvas = drawContext.canvas.nativeCanvas
      val samplingSet = activeSamplingViews.get()
      val selfId = System.identityHashCode(this@BloomGlassSurfaceView)
      if (
        (source == null && overlay == null) ||
        !nativeCanvas.isHardwareAccelerated ||
        samplingSet == null ||
        samplingSet.size >= 2 ||
        !samplingSet.add(selfId)
      ) {
        drawRect(fallbackColorState)
        return
      }

      this@BloomGlassSurfaceView.getLocationInWindow(glassLoc)
      val pad = with(density) { (blurRadiusDpState + refractionHeightDpState).dp.toPx().coerceAtLeast(16f) }

      try {
        drawRect(fallbackColorState)
        if (source != null) {
          drawSiblingView(source, sourceLoc, pad)
        }
        if (overlay != null) {
          // 轻微垫一层玻璃底雾，保证水滴在彩色背景上放大图标时仍有舒适对比度。
          drawRect(if (isDarkState) Color(0x30242426) else Color(0x34FFFAF0))
          drawSiblingView(overlay, overlayLoc, pad)
        }
      } finally {
        samplingSet.remove(selfId)
      }
    }
  }

  private val composeView = ComposeView(context).apply {
    layoutParams = LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    isClickable = false
    isFocusable = false
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnDetachedFromWindowOrReleasedFromPool)
    setContent {
      val shape = remember(borderRadiusDpState) { RoundedCornerShape(borderRadiusDpState.dp) }
      val supportsLens = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
      val effectiveHighlightAlpha = highlightAlphaState.toFloat().coerceIn(0f, 1f)
      val effectiveShadowAlpha = shadowAlphaState.toFloat().coerceIn(0f, 1f)
      Box(
        modifier = Modifier
          .fillMaxSize()
          .drawBackdrop(
            backdrop = rnBackdrop,
            shape = { shape },
            effects = {
              vibrancy()
              if (blurRadiusDpState > 0.05) {
                blur(blurRadiusDpState.toFloat().dp.toPx())
              }
              if (supportsLens && refractionHeightDpState > 0.0 && refractionAmountDpState > 0.0) {
                lens(
                  refractionHeight = refractionHeightDpState.toFloat().dp.toPx(),
                  refractionAmount = refractionAmountDpState.toFloat().dp.toPx(),
                  depthEffect = depthEffectState,
                  chromaticAberration = chromaticAberrationState,
                )
              }
            },
            highlight = {
              Highlight.Default.copy(alpha = effectiveHighlightAlpha)
            },
            shadow = {
              Shadow(
                radius = if (overlayNativeId != null) 12.dp else 18.dp,
                offset = DpOffset(0.dp, if (overlayNativeId != null) 3.dp else 6.dp),
                color = Color.Black.copy(alpha = effectiveShadowAlpha),
              )
            },
            onDrawSurface = {
              drawRect(tintColorState)
            },
          ),
      )
    }
  }

  private var needsLayoutOnAttach = false

  init {
    clipChildren = false
    clipToPadding = false
    isClickable = false
    isFocusable = false
    addView(composeView)
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    if (!isAttachedToWindow) {
      needsLayoutOnAttach = true
      setMeasuredDimension(
        MeasureSpec.getSize(widthMeasureSpec),
        MeasureSpec.getSize(heightMeasureSpec),
      )
      return
    }
    super.onMeasure(widthMeasureSpec, heightMeasureSpec)
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    if (!isAttachedToWindow) return
    super.onLayout(changed, left, top, right, bottom)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (needsLayoutOnAttach) {
      needsLayoutOnAttach = false
      post {
        if (isAttachedToWindow && width > 0 && height > 0) {
          measure(
            MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
          )
          layout(left, top, right, bottom)
        } else {
          requestLayout()
        }
      }
    }
    attachSource()
    attachOverlay()
    updatePreDrawRegistration()
  }

  override fun onDetachedFromWindow() {
    detachPreDraw()
    detachSource()
    detachOverlay()
    super.onDetachedFromWindow()
  }

  fun setSourceNativeId(id: String?) {
    if (sourceNativeId == id) return
    detachSource()
    sourceNativeId = id
    if (isAttachedToWindow) attachSource()
  }

  fun setOverlayNativeId(id: String?) {
    if (overlayNativeId == id) return
    detachOverlay()
    overlayNativeId = id
    if (isAttachedToWindow) attachOverlay()
  }

  fun setRefreshKey(@Suppress("UNUSED_PARAMETER") key: String?) {
    if (overlayNativeId != null) {
      // 图标切换上跳动画约 280ms，短暂同步重采样后立即归零开销。
      animateRefreshUntil = SystemClock.uptimeMillis() + 320L
    }
    scheduleRefresh()
  }

  fun setBorderRadius(radius: Double) {
    borderRadiusDpState = radius.coerceAtLeast(0.0)
  }

  fun setTintColor(raw: String?) {
    tintColorState = parseCssColor(raw, Color(0x28FFFAF0))
  }

  fun setFallbackColor(raw: String?) {
    fallbackColorState = parseCssColor(raw, Color(0xFFFFFAF0))
  }

  fun setIsDark(dark: Boolean) {
    isDarkState = dark
    scheduleRefresh()
  }

  fun setBlurRadiusDp(radius: Double) {
    blurRadiusDpState = radius.coerceAtLeast(0.0)
  }

  fun setRefractionHeightDp(height: Double) {
    refractionHeightDpState = height.coerceAtLeast(0.0)
  }

  fun setRefractionAmountDp(amount: Double) {
    refractionAmountDpState = amount.coerceAtLeast(0.0)
  }

  fun setDepthEffect(enabled: Boolean) {
    depthEffectState = enabled
  }

  fun setChromaticAberration(enabled: Boolean) {
    chromaticAberrationState = enabled
    scheduleRefresh()
  }

  fun setTrackPosition(enabled: Boolean) {
    if (trackPositionEnabled == enabled) return
    trackPositionEnabled = enabled
    updatePreDrawRegistration()
  }

  fun setHighlightAlpha(alpha: Double) {
    highlightAlphaState = alpha.coerceIn(0.0, 1.0)
  }

  fun setShadowAlpha(alpha: Double) {
    shadowAlphaState = alpha.coerceIn(0.0, 1.0)
  }

  private fun updatePreDrawRegistration() {
    if (trackPositionEnabled && isAttachedToWindow) {
      if (!preDrawAttached) {
        val observer = viewTreeObserver
        if (observer.isAlive) {
          observer.addOnPreDrawListener(preDrawListener)
          preDrawAttached = true
        }
      }
    } else {
      detachPreDraw()
    }
  }

  private fun detachPreDraw() {
    if (!preDrawAttached) return
    preDrawAttached = false
    val observer = viewTreeObserver
    if (observer.isAlive) {
      observer.removeOnPreDrawListener(preDrawListener)
    }
    lastTrackedX = Int.MIN_VALUE
    lastTrackedY = Int.MIN_VALUE
    lastTrackedWidth = -1
  }

  private fun attachSource() {
    val targetId = sourceNativeId?.takeIf { it.isNotBlank() } ?: return
    val root = rootView ?: return
    val existing = ReactFindViewUtil.findView(root, targetId)
    if (existing != null) {
      bindSourceView(existing)
      return
    }
    val listener = object : ReactFindViewUtil.OnViewFoundListener {
      override fun getNativeId(): String = targetId

      override fun onViewFound(view: View) {
        bindSourceView(view)
        ReactFindViewUtil.removeViewListener(this)
        if (findSourceListener === this) findSourceListener = null
      }
    }
    findSourceListener = listener
    ReactFindViewUtil.addViewListener(listener)
  }

  private fun attachOverlay() {
    val targetId = overlayNativeId?.takeIf { it.isNotBlank() } ?: return
    val root = rootView ?: return
    val existing = ReactFindViewUtil.findView(root, targetId)
    if (existing != null) {
      overlayViewRef = WeakReference(existing)
      scheduleRefresh()
      return
    }
    val listener = object : ReactFindViewUtil.OnViewFoundListener {
      override fun getNativeId(): String = targetId

      override fun onViewFound(view: View) {
        overlayViewRef = WeakReference(view)
        scheduleRefresh()
        ReactFindViewUtil.removeViewListener(this)
        if (findOverlayListener === this) findOverlayListener = null
      }
    }
    findOverlayListener = listener
    ReactFindViewUtil.addViewListener(listener)
  }

  private fun bindSourceView(view: View) {
    if (sourceViewRef?.get() === view) return
    unbindSourceView()
    sourceViewRef = WeakReference(view)
    view.viewTreeObserver?.let { observer ->
      if (observer.isAlive) {
        observer.addOnScrollChangedListener(scrollListener)
        observer.addOnGlobalLayoutListener(layoutListener)
      }
    }
    scheduleRefresh()
  }

  private fun unbindSourceView() {
    val view = sourceViewRef?.get()
    sourceViewRef = null
    view?.viewTreeObserver?.let { observer ->
      if (observer.isAlive) {
        observer.removeOnScrollChangedListener(scrollListener)
        observer.removeOnGlobalLayoutListener(layoutListener)
      }
    }
  }

  private fun detachSource() {
    findSourceListener?.let {
      ReactFindViewUtil.removeViewListener(it)
      findSourceListener = null
    }
    unbindSourceView()
    refreshQueued = false
  }

  private fun detachOverlay() {
    findOverlayListener?.let {
      ReactFindViewUtil.removeViewListener(it)
      findOverlayListener = null
    }
    overlayViewRef = null
  }

  private fun scheduleRefresh() {
    if (!isAttachedToWindow || refreshQueued) return
    refreshQueued = true
    composeView.postOnAnimation {
      refreshQueued = false
      if (!isAttachedToWindow) return@postOnAnimation
      backdropTick += 1
      if (SystemClock.uptimeMillis() < animateRefreshUntil) {
        scheduleRefresh()
      }
    }
  }
}
