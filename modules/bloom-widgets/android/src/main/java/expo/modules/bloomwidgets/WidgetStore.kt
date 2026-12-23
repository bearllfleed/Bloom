package expo.modules.bloomwidgets

import android.content.Context
import android.util.AtomicFile
import android.util.Log
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject

internal fun JSONArray.objects() = List(length()) { getJSONObject(it) }

internal fun JSONObject.items() = getJSONArray("items").objects()

internal fun JSONObject.done() =
  getLong("count") >= if (getBoolean("cumulative")) 1L else getLong("goal")

internal fun JSONObject.full() =
  if (getBoolean("cumulative")) getLong("count") >= getLong("cap") else done()

// Glance callbacks, configuration and the Expo module share the default process.
internal object WidgetStore {
  private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, "widgets-v1.json"))

  private fun save(context: Context, value: JSONObject) {
    val file = file(context)
    val out = file.startWrite()
    try {
      out.write(value.toString().toByteArray())
      file.finishWrite(out)
    } catch (e: Exception) {
      file.failWrite(out)
      throw e
    }
  }

  @Synchronized
  fun read(context: Context): JSONObject {
    val file = file(context)
    return try {
      JSONObject(String(file.readFully(), Charsets.UTF_8))
    } catch (_: java.io.FileNotFoundException) {
      JSONObject().put("pending", JSONArray()).put("days", JSONArray())
    }
  }

  fun day(store: JSONObject, now: Long = System.currentTimeMillis()): JSONObject? {
    val zone = store.optString("zone")
    if (!java.util.TimeZone.getDefault().hasSameRules(java.util.TimeZone.getTimeZone(zone)))
      return null
    return store.getJSONArray("days").objects().firstOrNull {
      now >= it.getLong("start") && now < it.getLong("end")
    }
  }

  @Synchronized
  fun publish(context: Context, json: String, ids: List<String>): Boolean {
    val old = read(context)
    if (old.getJSONArray("pending").objects().map { it.getString("id") } != ids) return false
    save(context, JSONObject(json))
    return true
  }

  @Synchronized
  fun tap(context: Context, project: String, date: String, step: Int, dataset: String) {
    val now = System.currentTimeMillis()
    val store = read(context)
    val day = day(store, now) ?: return
    if (store.optString("dataset") != dataset || day.getString("date") != date) return
    val item =
      day.items().find { it.getString("id") == project && it.getBoolean("visible") } ?: return
    if (
      item.full() || step <= 0 || step != item.getInt("step") || item.getString("action") != "quick"
    )
      return
    val pending = store.getJSONArray("pending")
    if (pending.length() >= 1000) return
    pending.put(
      JSONObject()
        .put("id", UUID.randomUUID().toString())
        .put("projectId", project)
        .put("date", date)
        .put("value", step)
        .put("at", now + store.getLong("offset"))
    )
    item.put("count", item.getLong("count") + step)
    val planned =
      day.items().filter {
        it.getBoolean("visible") && (it.getBoolean("required") || it.getLong("count") > 0L)
      }
    val completed = planned.count { it.done() }
    store
      .getJSONArray("days")
      .objects()
      .dropWhile { it !== day }
      .forEachIndexed { delta, d ->
        if (d.getString("date").take(7) == date.take(7)) {
          val mark = when {
            planned.isEmpty() -> -1
            completed == planned.size -> 2
            completed > 0 -> 1
            delta > 0 -> 0
            else -> -1
          }
          val dayIdx = date.takeLast(2).toInt() - 1
          val month = d.getJSONArray("month")
          if (dayIdx in 0 until month.length()) month.put(dayIdx, mark)
        }
        val next = d.items().find { it.getString("id") == project } ?: return@forEachIndexed
        val historyIdx = d.getInt("index") - delta
        val history = next.getJSONArray("history")
        if (historyIdx in 0 until history.length()) {
          history.put(historyIdx, if (item.done()) 1 else if (item.getBoolean("required")) 0 else -1)
        }
        if (
          delta > 0 &&
            item.getBoolean("cumulative") &&
            item.optString("period") == next.optString("period")
        ) {
          next.put("periodBase", next.getLong("periodBase") + step)
        }
      }
    save(context, store)
  }
}

class BloomWidgetsModule : Module() {
  private val context
    get() = requireNotNull(appContext.reactContext).applicationContext

  private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

  override fun definition() = ModuleDefinition {
    Name("BloomWidgets")
    Function("pending") { WidgetStore.read(context).getJSONArray("pending").toString() }
    Function("dataset") { WidgetStore.read(context).optString("dataset") }
    Function("publish") { json: String, ids: List<String> ->
      val app = context
      val accepted = WidgetStore.publish(app, json, ids)
      if (accepted)
        scope.launch {
          runCatching { refresh(app) }.onFailure { Log.w("BloomWidgets", "Refresh failed", it) }
        }
      accepted
    }
    OnDestroy { scope.cancel() }
  }
}
