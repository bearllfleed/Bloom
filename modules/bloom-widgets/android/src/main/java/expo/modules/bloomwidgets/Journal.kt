package expo.modules.bloomwidgets

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.*
import androidx.glance.action.Action
import androidx.glance.action.clickable
import androidx.glance.appwidget.*
import androidx.glance.color.ColorProvider
import androidx.glance.layout.*
import androidx.glance.text.*
import androidx.glance.unit.ColorProvider
import java.text.NumberFormat
import org.json.JSONObject

private val ink = ColorProvider(Color(0xff352d26), Color(0xffeeeae2))
private val paper = ColorProvider(Color(0xfffffaf0), Color(0xff242426))
private val leaf = ColorProvider(Color(0xff405b3f), Color(0xffb6d1a7))
private val mist = ColorProvider(Color(0xffe7eddc), Color(0xff363f36))
private val muted = ColorProvider(Color(0xff756857), Color(0xffc1bdb6))
private val fill = GlanceModifier.fillMaxSize()
private val width = GlanceModifier.fillMaxWidth()

@Composable
private fun Label(s: String, size: Int, color: ColorProvider = ink, bold: Boolean = false) {
  Text(
    s,
    style =
      TextStyle(
        color = color,
        fontSize = size.sp,
        fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
      ),
    maxLines = 1,
  )
}

@Composable
private fun Art(name: String, modifier: GlanceModifier, crop: Boolean = false) {
  val context = LocalContext.current
  val bitmap =
    remember(name) {
      val files = context.assets.list("bloom").orEmpty()
      val path =
        listOf(name, "obj-" + name, "icon-" + name).map { it + ".webp" }.firstOrNull { it in files }
          ?: "icon-star.webp"
      context.assets.open("bloom/" + path).use { stream ->
        BitmapFactory.decodeStream(stream, null, BitmapFactory.Options().apply { inSampleSize = 2 })
      }
    }
  if (bitmap != null)
    Image(
      ImageProvider(bitmap),
      null,
      modifier,
      contentScale = if (crop) ContentScale.Crop else ContentScale.Fit,
    )
}

private fun JSONObject.format(n: Long): String {
  if (getString("action") == "focus") return if (n % 60 == 0L) "${n/60} 分" else "${n/60}分${n%60}秒"
  return NumberFormat.getNumberInstance().format(n.toDouble() / getInt("scale"))
}

private fun JSONObject.detail() =
  getString("label") +
    format(getLong("count") + getLong("periodBase")) +
    " / " +
    format(getLong("goal")) +
    " " +
    getString("unit")

@Composable
private fun Control(item: JSONObject, day: JSONObject, dataset: String, wide: Boolean = false) {
  val type = item.getString("action")
  val step = item.getLong("step")
  val word =
    when {
      type == "rest" -> "休息"
      type == "focus" -> "专注"
      item.full() -> "达标"
      type == "input" -> "记录"
      step == 1L && item.getLong("goal") == 1L -> "打卡"
      else -> "＋" + item.format(step) + (if (wide && step > 1) " " + item.getString("unit") else "")
    }
  val action: Action =
    if (type == "quick" && !item.full()) quick(item, day, dataset)
    else
      open(
        LocalContext.current,
        day.getString("date"),
        item.getString("id"),
        if (type != "focus" && item.full()) "records" else type,
      )
  Box(
    (if (wide) width else GlanceModifier.width(65.dp)).height(48.dp).clickable(action),
    contentAlignment = Alignment.Center,
  ) {
    Box(
      width.height(33.dp).cornerRadius(18.dp).background(mist),
      contentAlignment = Alignment.Center,
    ) {
      Label(word, 13, leaf, true)
    }
  }
}

@Composable
private fun Task(item: JSONObject, day: JSONObject, dataset: String) {
  Row(width.height(48.dp), verticalAlignment = Alignment.CenterVertically) {
    Art(item.getString("art"), GlanceModifier.size(30.dp))
    Column(
      GlanceModifier.defaultWeight()
        .padding(horizontal = 5.dp)
        .clickable(
          open(LocalContext.current, day.getString("date"), item.getString("id"), "records")
        )
    ) {
      Label(item.getString("name"), 14, ink, true)
      Label(item.detail(), 11, muted)
    }
    Control(item, day, dataset)
  }
}

@Composable
internal fun Journal(kind: Kind, store: JSONObject, project: String?) {
  val context = LocalContext.current
  val day = WidgetStore.day(store)
  val dark = LocalContext.current.resources.configuration.uiMode and 48 == 32
  val size = LocalSize.current
  val items = day?.items().orEmpty()
  val active = items.filter { it.getBoolean("visible") }.sortedBy { it.done() }
  val item =
    if (project == null) active.firstOrNull() ?: items.firstOrNull()
    else items.find { it.getString("id") == project }
  val total = active.count { it.getBoolean("required") || it.getLong("count") > 0 }
  val done = active.count { it.done() }
  val count = if (total > 0) "$done / $total" else "—"
  val dataset = store.optString("dataset")
  val date = day?.optString("date").orEmpty()
  val id = if (kind == Kind.Single || kind == Kind.Trail) item?.optString("id").orEmpty() else ""
  Box(
    fill
      .appWidgetBackground()
      .cornerRadius(24.dp)
      .background(paper)
      .clickable(open(context, date, id)),
    contentAlignment = Alignment.Center,
  ) {
    if (day == null) Label("打开日芽刷新", 14, leaf)
    else
      when (kind) {
        Kind.Window ->
          Column(fill) {
            Art(if (dark) "scene-focus" else "scene-today", width.defaultWeight(), true)
            Row(
              width.padding(horizontal = 11.dp, vertical = 10.dp),
              verticalAlignment = Alignment.CenterVertically,
            ) {
              Column(GlanceModifier.defaultWeight()) {
                Label(day.getString("title"), 16, ink, true)
                Label(
                  if (active.isEmpty()) day.getString("empty")
                  else day.getString("weekday") + " · 完成 $done 项",
                  11,
                  muted,
                )
              }
              Image(
                ImageProvider(remember(done, total, dark) { progressRing(done, total, dark) }),
                "已完成 $done 项，共 $total 项",
                GlanceModifier.size(42.dp),
              )
            }
          }
        Kind.Tasks ->
          Row(fill, verticalAlignment = Alignment.CenterVertically) {
            Column(
              GlanceModifier.width((size.width.value * 0.30f).dp)
                .fillMaxHeight()
                .background(mist)
                .padding(top = 12.dp),
              horizontalAlignment = Alignment.CenterHorizontally,
            ) {
              Label("今天的事", 16, ink, true)
              Label(count, 21, leaf, true)
              Art(if (dark) "pet-cat-sleep" else "pet-cat-paw", width.defaultWeight())
            }
            Column(GlanceModifier.defaultWeight().padding(horizontal = 8.dp)) {
              if (active.isEmpty()) Label(day.getString("empty"), 14, muted)
              active.take((size.height.value / 48).toInt().coerceIn(1, 3)).forEach {
                Task(it, day, dataset)
              }
            }
          }
        Kind.Garden ->
          Column(fill.padding(14.dp)) {
            Row(width, verticalAlignment = Alignment.CenterVertically) {
              Label(date.take(4) + " 年 " + date.substring(5, 7).toInt() + " 月", 18, ink, true)
              Spacer(GlanceModifier.defaultWeight())
              val marks = day.getJSONArray("month")
              Label(
                "全勤 " + (0 until marks.length()).count { marks.getInt(it) == 2 } + " 天",
                13,
                leaf,
                true,
              )
            }
            Image(ImageProvider(calendar(day, dark)), "本月花园", width.defaultWeight())
            if (active.isNotEmpty()) Task(active.first(), day, dataset)
            else Label(day.getString("empty"), 14)
          }
        Kind.Single,
        Kind.Trail ->
          if (item == null) Label(if (project == null) day.getString("empty") else "请重新选择项目", 14)
          else
            Column(
              fill.padding(horizontal = 13.dp, vertical = 6.dp),
              verticalAlignment = Alignment.CenterVertically,
            ) {
              Row(width, verticalAlignment = Alignment.CenterVertically) {
                if (kind == Kind.Trail) Art(item.getString("art"), GlanceModifier.size(32.dp))
                Column(GlanceModifier.defaultWeight()) {
                  Label(item.getString("name"), 17, ink, true)
                }
                if (kind == Kind.Single) Art(item.getString("art"), GlanceModifier.size(42.dp))
                else Control(item, day, dataset)
              }
              if (kind == Kind.Single) {
                Label(item.detail(), 13, ink, true)
                Spacer(GlanceModifier.height(6.dp))
                LinearProgressIndicator(
                  progress =
                    ((item.getLong("count") + item.getLong("periodBase")).toFloat() /
                        item.getLong("goal").coerceAtLeast(1L))
                      .coerceIn(0f, 1f),
                  modifier = width.height(5.dp),
                  color = leaf,
                  backgroundColor = mist,
                )
                Control(item, day, dataset, true)
              } else {
                val raw = item.getJSONArray("history")
                val history = List(raw.length()) { raw.getInt(it) }
                val streak =
                  history
                    .dropLast(if (history.lastOrNull() == 0) 1 else 0)
                    .filter { it >= 0 }
                    .asReversed()
                    .takeWhile { it == 1 }
                    .size
                Row(width.defaultWeight(), verticalAlignment = Alignment.CenterVertically) {
                  Image(
                    ImageProvider(heat(history, dark)),
                    "近 12 周打卡分布",
                    GlanceModifier.defaultWeight().fillMaxHeight(),
                  )
                  Column(GlanceModifier.padding(horizontal = 14.dp)) {
                    Label("近 12 周", 12, muted)
                    Label("累计  ${history.count{it==1}} 天", 15, leaf, true)
                    Label("连续  $streak 天", 15, leaf, true)
                  }
                }
              }
            }
      }
  }
}

private fun progressRing(done: Int, total: Int, dark: Boolean): Bitmap {
  val bitmap = Bitmap.createBitmap(144, 144, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(bitmap)
  val p = Paint(Paint.ANTI_ALIAS_FLAG)
  p.style = Paint.Style.STROKE
  p.strokeWidth = 12f
  p.strokeCap = Paint.Cap.ROUND
  p.color = if (dark) 0xff363f36.toInt() else 0xffe7eddc.toInt()
  canvas.drawCircle(72f, 72f, 65f, p)
  p.color = if (dark) 0xffb6d1a7.toInt() else 0xff405b3f.toInt()
  if (done > 0 && total > 0) canvas.drawArc(7f, 7f, 137f, 137f, -90f, 360f * done / total, false, p)
  val text = if (total == 0) "—" else "$done/$total"
  p.style = Paint.Style.FILL
  p.textAlign = Paint.Align.CENTER
  p.isFakeBoldText = true
  p.textSize = 44f
  p.textSize *= (104f / p.measureText(text)).coerceAtMost(1f)
  canvas.drawText(text, 72f, 72f - (p.ascent() + p.descent()) / 2, p)
  return bitmap
}

private fun heat(values: List<Int>, dark: Boolean): Bitmap {
  val bitmap = Bitmap.createBitmap(420, 245, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(bitmap)
  val p = Paint(Paint.ANTI_ALIAS_FLAG)
  values.forEachIndexed { i, v ->
    val x = (i / 7) * 35f
    val y = (i % 7) * 35f
    p.color =
      if (v == 1) if (dark) 0xffbad1a9.toInt() else 0xff405b3f.toInt()
      else if (dark) 0xff464548.toInt() else 0xffede5d5.toInt()
    canvas.drawRoundRect(x, y, x + 28, y + 28, 7f, 7f, p)
  }
  return bitmap
}

private fun calendar(day: JSONObject, dark: Boolean): Bitmap {
  val marks = day.getJSONArray("month")
  val leading = day.getInt("leading")
  val bitmap =
    Bitmap.createBitmap(
      700,
      50 + ((marks.length() + leading + 6) / 7) * 86,
      Bitmap.Config.ARGB_8888,
    )
  val canvas = Canvas(bitmap)
  val p =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      textSize = 27f
      textAlign = Paint.Align.CENTER
    }
  val ink = if (dark) 0xffeeeae2.toInt() else 0xff352d26.toInt()
  val green = if (dark) 0xffb6d1a7.toInt() else 0xff405b3f.toInt()
  p.color = ink
  val week = if (day.getInt("weekStart") == 1) "一二三四五六日" else "日一二三四五六"
  week.forEachIndexed { i, c -> canvas.drawText(c.toString(), 50 + i * 100f, 36f, p) }
  for (i in 0 until marks.length()) {
    val x = 50 + ((i + leading) % 7) * 100f
    val y = 76 + ((i + leading) / 7) * 86f
    when (marks.getInt(i)) {
      2 -> {
        p.color = 0xffdf7136.toInt()
        canvas.save()
        repeat(5) {
          canvas.drawCircle(x, y - 12, 10f, p)
          canvas.rotate(72f, x, y)
        }
        canvas.restore()
      }
      1 -> {
        p.color = green
        canvas.drawOval(x - 13, y - 11, x + 3, y + 8, p)
        canvas.drawOval(x, y - 18, x + 15, y + 6, p)
      }
      0 -> {
        p.color = 0xffaaa495.toInt()
        canvas.drawCircle(x, y, 5f, p)
      }
    }
    val today = day.getString("date").takeLast(2).toInt() == i + 1
    if (today) {
      p.color = green
      canvas.drawRoundRect(x - 27, y + 24, x + 27, y + 57, 16f, 16f, p)
    }
    p.color = if (today) if (dark) 0xff222222.toInt() else -1 else ink
    canvas.drawText((i + 1).toString(), x, y + 50, p)
  }
  return bitmap
}
