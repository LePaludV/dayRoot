package com.souverain.dayroot

import android.app.*
import android.content.*
import android.os.Build
import java.text.SimpleDateFormat
import java.util.*

class DailyReminder : BroadcastReceiver() {
  companion object {
    private const val CHANNEL = "journal"
    private const val ID = 4128
    private const val FIRE = "com.souverain.dayroot.REMIND"
    private fun day(time: Long) = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(time))

    fun configure(context: Context, minute: Int, filled: List<String>): Boolean {
      val notifications = context.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= 26) {
        notifications.createNotificationChannel(NotificationChannel(CHANNEL, "Rappel quotidien", NotificationManager.IMPORTANCE_DEFAULT))
      }
      val allowed = notifications.areNotificationsEnabled() &&
        (Build.VERSION.SDK_INT < 26 || notifications.getNotificationChannel(CHANNEL).importance != NotificationManager.IMPORTANCE_NONE)
      val prefs = context.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE)
      prefs.edit().putInt("minute", if (allowed) minute else -1).putStringSet("filled", filled.toSet()).apply()
      if (minute < 0 || filled.contains(day(System.currentTimeMillis()))) notifications.cancel(ID)
      schedule(context)
      return minute < 0 || allowed
    }

    private fun schedule(context: Context) {
      val prefs = context.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE)
      val alarm = context.getSystemService(AlarmManager::class.java)
      val intent = Intent(context, DailyReminder::class.java).setAction(FIRE)
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      alarm.cancel(PendingIntent.getBroadcast(context, ID, intent, flags))
      val minute = prefs.getInt("minute", -1)
      if (minute !in 0..1439) return
      val now = System.currentTimeMillis()
      val next = Calendar.getInstance().apply {
        set(Calendar.HOUR_OF_DAY, minute / 60)
        set(Calendar.MINUTE, minute % 60)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
      }
      val filled = prefs.getStringSet("filled", emptySet()).orEmpty()
      while (next.timeInMillis <= now || day(next.timeInMillis) in filled) next.add(Calendar.DATE, 1)
      intent.putExtra("date", day(next.timeInMillis))
      alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.timeInMillis,
        PendingIntent.getBroadcast(context, ID, intent, flags))
    }
  }

  override fun onReceive(context: Context, intent: Intent) {
    schedule(context)
    val today = day(System.currentTimeMillis())
    if (intent.action != FIRE || intent.getStringExtra("date") != today) return
    val prefs = context.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE)
    if (prefs.getInt("minute",-1)<0 || today in prefs.getStringSet("filled", emptySet()).orEmpty()) return
    val notifications = context.getSystemService(NotificationManager::class.java)
    if (!notifications.areNotificationsEnabled()) return
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    val open = PendingIntent.getActivity(context, ID, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL) else Notification.Builder(context)
    notifications.notify(ID, builder.setSmallIcon(android.R.drawable.ic_menu_camera)
      .setContentTitle("Day Root").setContentText("Quelle seconde veux-tu garder aujourd’hui ?")
      .setContentIntent(open).setAutoCancel(true).build())
  }
}
