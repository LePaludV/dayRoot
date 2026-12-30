import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
export const syncTask = 'dayroot.sync';
export async function setBackground(enabled: boolean) {
  const current = await TaskManager.isTaskRegisteredAsync(syncTask);
  if (current === enabled) return;
  if (!enabled) return BackgroundTask.unregisterTaskAsync(syncTask);
  if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available)
    throw Error('Les tâches de fond sont désactivées sur cet appareil.');
  await BackgroundTask.registerTaskAsync(syncTask, { minimumInterval: 60 });
}
