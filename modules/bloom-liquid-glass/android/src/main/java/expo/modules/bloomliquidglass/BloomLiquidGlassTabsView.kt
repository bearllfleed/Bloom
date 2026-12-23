package expo.modules.bloomliquidglass

import android.content.Context
import android.os.Build
import android.view.ViewGroup
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import com.kyant.backdrop.drawBackdrop
import com.kyant.backdrop.effects.blur
import com.kyant.backdrop.effects.lens
import com.kyant.backdrop.effects.vibrancy
import com.kyant.backdrop.highlight.Highlight
import com.kyant.backdrop.shadow.Shadow
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private data class TabItemState(
  val value: String,
  val label: String,
  val disabled: Boolean,
)

class BloomLiquidGlassTabsView(
  context: Context,
  appContext: AppContext,
) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout: Boolean = true

  private val onSelectionChange by EventDispatcher()

  private var optionsState by mutableStateOf<List<TabItemState>>(emptyList())
  private var selectedValueState by mutableStateOf("")
  private var disabledState by mutableStateOf(false)
  private var isDarkState by mutableStateOf(false)
  private var accentColorState by mutableStateOf(Color(0xFF405B3F))
  private var idleTextColorState by mutableStateOf(Color(0xFF6B655B))
  private var trackColorState by mutableStateOf(Color(0x28000000))
  private var controlHeightState by mutableFloatStateOf(44f)
  private var optimisticState by mutableStateOf(true)

  private val composeView = ComposeView(context).apply {
    layoutParams = LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnDetachedFromWindowOrReleasedFromPool)
    setContent {
      LiquidGlassSegmentedTabs(
        options = optionsState,
        selectedValue = selectedValueState,
        controlDisabled = disabledState,
        isDark = isDarkState,
        accentColor = accentColorState,
        idleTextColor = idleTextColorState,
        trackColor = trackColorState,
        controlHeightDp = controlHeightState,
        optimistic = optimisticState,
        onSelect = { nextValue ->
          onSelectionChange(mapOf("value" to nextValue))
        },
      )
    }
  }

  private var needsLayoutOnAttach = false

  init {
    clipChildren = false
    clipToPadding = false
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
  }

  fun setOptions(options: List<TabOptionRecord>) {
    optionsState = options.map { TabItemState(it.value, it.label, it.disabled) }
  }

  fun setSelectedValue(value: String) {
    selectedValueState = value
  }

  fun setControlDisabled(disabled: Boolean) {
    disabledState = disabled
  }

  fun setIsDark(isDark: Boolean) {
    isDarkState = isDark
  }

  fun setAccentColor(raw: String) {
    accentColorState = parseCssColor(raw, Color(0xFF405B3F))
  }

  fun setIdleTextColor(raw: String) {
    idleTextColorState = parseCssColor(raw, Color(0xFF6B655B))
  }

  fun setTrackColor(raw: String) {
    trackColorState = parseCssColor(raw, Color(0x28000000))
  }

  fun setControlHeight(height: Double) {
    controlHeightState = height.toFloat().coerceAtLeast(36f)
  }

  fun setOptimistic(optimistic: Boolean) {
    optimisticState = optimistic
  }
}

@Composable
private fun LiquidGlassSegmentedTabs(
  options: List<TabItemState>,
  selectedValue: String,
  controlDisabled: Boolean,
  isDark: Boolean,
  accentColor: Color,
  idleTextColor: Color,
  trackColor: Color,
  controlHeightDp: Float,
  optimistic: Boolean,
  onSelect: (String) -> Unit,
) {
  if (options.isEmpty()) return

  val density = LocalDensity.current
  val haptics = LocalHapticFeedback.current
  val scope = rememberCoroutineScope()

  val currentOptions by rememberUpdatedState(options)
  val currentSelected by rememberUpdatedState(selectedValue)
  val currentDisabled by rememberUpdatedState(controlDisabled)
  val currentOptimistic by rememberUpdatedState(optimistic)
  val currentOnSelect by rememberUpdatedState(onSelect)

  val controlledIndex = remember(options, selectedValue) {
    options.indexOfFirst { it.value == selectedValue }.coerceAtLeast(0)
  }

  var visualValue by remember { mutableStateOf(selectedValue) }
  var hoveredIndex by remember { mutableStateOf<Int?>(null) }
  var isInteracting by remember { mutableStateOf(false) }

  val pillIndex = remember { Animatable(controlledIndex.toFloat()) }
  val pressProgress = remember { Animatable(0f) }

  LaunchedEffect(selectedValue, options.size) {
    visualValue = selectedValue
    if (!isInteracting) {
      val target = options.indexOfFirst { it.value == selectedValue }.coerceAtLeast(0).toFloat()
      pillIndex.animateTo(
        targetValue = target,
        animationSpec = spring(dampingRatio = 0.74f, stiffness = 420f),
      )
    }
  }

  val activeVisualIndex = remember(options, visualValue, controlledIndex) {
    if (optimistic) {
      options.indexOfFirst { it.value == visualValue }.takeIf { it >= 0 } ?: controlledIndex
    } else {
      controlledIndex
    }
  }
  val highlightedIndex = hoveredIndex?.takeIf { idx ->
    idx in options.indices && !options[idx].disabled
  } ?: activeVisualIndex

  val padDp = 4.dp
  val capsuleShape = remember { RoundedCornerShape(50) }
  val trackBorder = if (isDark) Color.White.copy(alpha = 0.14f) else Color(0xFF42331C).copy(alpha = 0.10f)
  val lensSurfaceTint = if (isDark) Color.White.copy(alpha = 0.10f) else Color.White.copy(alpha = 0.34f)
  val supportsLens = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU

  val backdrop = rememberLayerBackdrop()

  BoxWithConstraints(
    modifier = Modifier
      .fillMaxSize()
      .height(controlHeightDp.dp)
      .alpha(if (controlDisabled) 0.52f else 1f)
      .pointerInput(Unit) {
        awaitEachGesture {
          if (currentDisabled || currentOptions.size <= 1) return@awaitEachGesture
          val down = awaitFirstDown(requireUnconsumed = false)
          val count = currentOptions.size
          val padPx = with(density) { padDp.toPx() }
          val innerWidth = (size.width - padPx * 2f).coerceAtLeast(1f)
          val slotW = innerWidth / count

          fun indexAt(x: Float): Int {
            return floor(((x - padPx) / slotW)).toInt().coerceIn(0, count - 1)
          }

          val downIndex = indexAt(down.position.x)
          var lastIndex = downIndex
          var moved = false
          val touchSlop = viewConfiguration.touchSlop
          val startX = down.position.x
          val startY = down.position.y

          isInteracting = true
          scope.launch {
            pressProgress.animateTo(1f, spring(dampingRatio = 0.65f, stiffness = 500f))
          }

          while (true) {
            val event = awaitPointerEvent()
            val change = event.changes.firstOrNull { it.id == down.id } ?: break
            if (!change.pressed) {
              change.consume()
              break
            }
            val dx = change.position.x - startX
            val dy = change.position.y - startY
            if (!moved && abs(dx) > touchSlop && abs(dx) >= abs(dy)) {
              moved = true
            }
            if (moved) {
              change.consume()
              val clampedFrac = (((change.position.x - padPx) / slotW) - 0.5f)
                .coerceIn(0f, (count - 1).toFloat())
              val idx = indexAt(change.position.x)
              if (idx != lastIndex) {
                lastIndex = idx
                hoveredIndex = idx
              }
              scope.launch {
                pillIndex.snapTo(clampedFrac)
              }
            }
          }

          isInteracting = false
          hoveredIndex = null
          scope.launch {
            pressProgress.animateTo(0f, spring(dampingRatio = 0.68f, stiffness = 420f))
          }

          val targetIdx = if (moved) lastIndex else downIndex
          val targetOpt = currentOptions.getOrNull(targetIdx)
          val homeIdx = currentOptions.indexOfFirst { it.value == currentSelected }.coerceAtLeast(0)

          if (targetOpt == null || targetOpt.disabled || targetOpt.value == currentSelected) {
            scope.launch {
              pillIndex.animateTo(homeIdx.toFloat(), spring(dampingRatio = 0.72f, stiffness = 420f))
            }
          } else {
            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
            val previousSelected = currentSelected
            if (currentOptimistic) {
              visualValue = targetOpt.value
              scope.launch {
                pillIndex.animateTo(targetIdx.toFloat(), spring(dampingRatio = 0.72f, stiffness = 420f))
              }
            } else {
              scope.launch {
                pillIndex.animateTo(homeIdx.toFloat(), spring(dampingRatio = 0.72f, stiffness = 420f))
              }
            }
            currentOnSelect(targetOpt.value)
            if (!currentOptimistic) {
              scope.launch {
                delay(140)
                if (currentSelected == previousSelected) {
                  val latestHome = currentOptions.indexOfFirst { it.value == currentSelected }.coerceAtLeast(0)
                  pillIndex.animateTo(latestHome.toFloat(), spring(dampingRatio = 0.72f, stiffness = 420f))
                }
              }
            }
          }
        }
      },
    contentAlignment = Alignment.CenterStart,
  ) {
    val innerWidth = with(density) { (constraints.maxWidth.toFloat() - padDp.toPx() * 2f).coerceAtLeast(0f) }
    val slotWidthPx = innerWidth / options.size.coerceAtLeast(1)
    val slotWidthDp = with(density) { slotWidthPx.toDp() }
    val thumbHeightDp = (controlHeightDp.dp - padDp * 2).coerceAtLeast(24.dp)

    // 1. 被玻璃透镜采样的背景轨道与真实文字层（兄弟层，避免自采样循环）。
    Box(
      modifier = Modifier
        .fillMaxSize()
        .layerBackdrop(backdrop)
        .clip(capsuleShape)
        .background(trackColor)
        .border(0.75.dp, trackBorder, capsuleShape)
        .padding(horizontal = padDp),
      contentAlignment = Alignment.Center,
    ) {
      Row(modifier = Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
        options.forEachIndexed { idx, item ->
          val isHighlighted = idx == highlightedIndex
          val isItemDisabled = controlDisabled || item.disabled
          Box(
            modifier = Modifier
              .weight(1f)
              .fillMaxHeight()
              .alpha(if (isItemDisabled && !isHighlighted) 0.45f else 1f)
              .semantics {
                role = Role.Tab
                selected = item.value == selectedValue
                if (isItemDisabled) disabled()
              },
            contentAlignment = Alignment.Center,
          ) {
            BasicText(
              text = item.label,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
              style = TextStyle(
                color = if (isHighlighted) accentColor else idleTextColor,
                fontSize = 15.sp,
                fontWeight = if (isHighlighted) FontWeight.SemiBold else FontWeight.Medium,
              ),
            )
          }
        }
      }
    }

    // 2. Kyant0/AndroidLiquidGlass 液态玻璃折射滑块：真实扭曲放大下方文字并带边缘高光与阴影。
    if (slotWidthPx > 0f) {
      Box(
        modifier = Modifier
          .padding(start = padDp)
          .offset { IntOffset((pillIndex.value * slotWidthPx).roundToInt(), 0) }
          .width(slotWidthDp)
          .height(thumbHeightDp)
          .graphicsLayer {
            val grow = pressProgress.value
            scaleX = 1f + 0.04f * grow
            scaleY = 1f + 0.08f * grow
            transformOrigin = TransformOrigin.Center
          }
          .drawBackdrop(
            backdrop = backdrop,
            shape = { capsuleShape },
            effects = {
              vibrancy()
              val activeBlur = (if (isDark) 1.6f else 1.2f) * pressProgress.value
              if (activeBlur > 0.05f) {
                blur(activeBlur.dp.toPx())
              }
              if (supportsLens) {
                lens(
                  refractionHeight = 10.dp.toPx(),
                  refractionAmount = 18.dp.toPx(),
                  depthEffect = true,
                  chromaticAberration = false,
                )
              }
            },
            highlight = {
              Highlight.Default.copy(alpha = if (isDark) 0.65f else 0.92f)
            },
            shadow = {
              Shadow(
                radius = 10.dp,
                offset = DpOffset(0.dp, 2.dp),
                color = Color.Black.copy(alpha = if (isDark) 0.34f else 0.14f),
              )
            },
            onDrawSurface = {
              drawRect(lensSurfaceTint)
            },
          ),
      )
    }
  }
}
