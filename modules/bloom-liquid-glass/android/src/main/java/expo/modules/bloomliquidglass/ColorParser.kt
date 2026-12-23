package expo.modules.bloomliquidglass

import androidx.compose.ui.graphics.Color
import kotlin.math.roundToInt

private val RGBA_REGEX = Regex(
  """rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([0-9]*\.?[0-9]+)\s*)?\)""",
  RegexOption.IGNORE_CASE,
)

internal fun parseCssColor(raw: String?, fallback: Color): Color {
  if (raw.isNullOrBlank()) return fallback
  val text = raw.trim()
  if (text.startsWith("#")) {
    return runCatching { Color(android.graphics.Color.parseColor(text)) }.getOrDefault(fallback)
  }
  val match = RGBA_REGEX.matchEntire(text) ?: return fallback
  val r = match.groupValues[1].toIntOrNull()?.coerceIn(0, 255) ?: return fallback
  val g = match.groupValues[2].toIntOrNull()?.coerceIn(0, 255) ?: return fallback
  val b = match.groupValues[3].toIntOrNull()?.coerceIn(0, 255) ?: return fallback
  val a = if (match.groupValues[4].isNotEmpty()) {
    (match.groupValues[4].toFloatOrNull()?.coerceIn(0f, 1f) ?: 1f)
  } else {
    1f
  }
  return Color(r, g, b, (a * 255f).roundToInt())
}
