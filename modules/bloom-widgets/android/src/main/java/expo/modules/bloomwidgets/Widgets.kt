package expo.modules.bloomwidgets

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.ArrayAdapter
import android.widget.ListView
import androidx.datastore.preferences.core.*
import androidx.glance.*
import androidx.glance.action.*
import androidx.glance.appwidget.*
import androidx.glance.appwidget.action.*
import androidx.glance.appwidget.state.updateAppWidgetState
import kotlinx.coroutines.*
import org.json.JSONObject

enum class Kind {
  Window,
  Single,
  Tasks,
  Garden,
  Trail,
}

class WindowReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget = JournalWidget(Kind.Window)
}

class TasksReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget = JournalWidget(Kind.Tasks)
}

class SingleReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget = JournalWidget(Kind.Single)
}

class GardenReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget = JournalWidget(Kind.Garden)
}

class TrailReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget = JournalWidget(Kind.Trail)
}

private val receivers =
  listOf(WindowReceiver(), SingleReceiver(), TasksReceiver(), GardenReceiver(), TrailReceiver())
private val revision = longPreferencesKey("revision")
private val selected = stringPreferencesKey("project")
private val projectKey = ActionParameters.Key<String>("project")
private val dateKey = ActionParameters.Key<String>("date")
private val datasetKey = ActionParameters.Key<String>("dataset")
private val stepKey = ActionParameters.Key<Int>("step")

internal suspend fun refresh(context: Context) {
  val manager = AppWidgetManager.getInstance(context)
  for (receiver in receivers) {
    for (widgetId in manager.getAppWidgetIds(ComponentName(context, receiver.javaClass))) {
      val id = GlanceAppWidgetManager(context).getGlanceIdBy(widgetId)
      updateAppWidgetState(context, id) { it[revision] = System.nanoTime() }
      receiver.glanceAppWidget.update(context, id)
    }
  }
}

class CheckInAction : ActionCallback {
  override suspend fun onAction(
    context: Context,
    glanceId: GlanceId,
    parameters: ActionParameters,
  ) {
    withContext(Dispatchers.IO) {
      WidgetStore.tap(
        context,
        parameters[projectKey] ?: return@withContext,
        parameters[dateKey] ?: return@withContext,
        parameters[stepKey] ?: return@withContext,
        parameters[datasetKey] ?: return@withContext,
      )
      refresh(context)
    }
  }
}

internal fun quick(item: JSONObject, day: JSONObject, dataset: String) =
  actionRunCallback<CheckInAction>(
    actionParametersOf(
      projectKey to item.getString("id"),
      dateKey to day.getString("date"),
      stepKey to item.getInt("step"),
      datasetKey to dataset,
    )
  )

internal fun open(
  context: Context,
  date: String = "",
  project: String = "",
  action: String = "show",
): Action {
  val uri =
    Uri.parse("bloom:///widget")
      .buildUpon()
      .appendQueryParameter("date", date)
      .appendQueryParameter("project", project)
      .appendQueryParameter("action", action)
      .build()
  return actionStartActivity(
    Intent(Intent.ACTION_VIEW, uri)
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
  )
}

class JournalWidget(private val kind: Kind) : GlanceAppWidget() {
  override val sizeMode = SizeMode.Exact

  override suspend fun provideGlance(context: Context, id: GlanceId) {
    provideContent {
      val prefs = currentState<Preferences>()
      val store = androidx.compose.runtime.remember(prefs[revision]) { WidgetStore.read(context) }
      Journal(kind, store, prefs[selected])
    }
  }
}

class ChooseProject : Activity() {
  private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())

  override fun onDestroy() {
    scope.cancel()
    super.onDestroy()
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    setResult(RESULT_CANCELED)
    val key = AppWidgetManager.EXTRA_APPWIDGET_ID
    val number = intent.getIntExtra(key, AppWidgetManager.INVALID_APPWIDGET_ID)
    val receiver = AppWidgetManager.getInstance(this).getAppWidgetInfo(number)?.provider
    if (
      receiver?.packageName != packageName ||
        receiver.className !in
          listOf(SingleReceiver::class.java.name, TrailReceiver::class.java.name)
    ) {
      finish()
      return
    }
    val store = WidgetStore.read(this)
    val strings = store.optJSONObject("strings")
    val choices = WidgetStore.day(store)?.items().orEmpty()
    title =
      strings?.optString("chooseTitle")?.takeIf { it.isNotEmpty() }
        ?: getString(R.string.widget_choose_title)
    val emptyText =
      strings?.optString("chooseEmpty")?.takeIf { it.isNotEmpty() }
        ?: getString(R.string.widget_choose_empty)
    val names = choices.map { it.getString("name") }.ifEmpty { listOf(emptyText) }
    setContentView(
      ListView(this).apply {
        adapter = ArrayAdapter(this@ChooseProject, android.R.layout.simple_list_item_1, names)
        setOnItemClickListener { _, _, index, _ ->
          val choice =
            choices.getOrNull(index)
              ?: run {
                finish()
                return@setOnItemClickListener
              }
          scope.launch {
            val id = GlanceAppWidgetManager(applicationContext).getGlanceIdBy(number)
            updateAppWidgetState(applicationContext, id) { it[selected] = choice.getString("id") }
            refresh(applicationContext)
            setResult(RESULT_OK, Intent().putExtra(key, number))
            finish()
          }
        }
      }
    )
  }
}
