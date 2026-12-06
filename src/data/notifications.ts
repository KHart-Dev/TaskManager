import { useEffect } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { acknowledgeReminder, collectDueReminders, getData, snoozeReminder, waitForSave } from './store';
import type { Reminder } from '../types';

type Permission = 'browser' | 'enabled' | 'denied' | 'unavailable' | 'unconfigured';
type Target = Pick<Reminder, 'id' | 'taskId' | 'remindAt' | 'snoozeCount'>;
type Activation = { action: 'open' | 'acknowledge' | 'snooze'; target: Target | null };
const startedAt = Date.now();

export async function notificationPermission(): Promise<Permission> {
  if (!isTauri()) return 'browser';
  try {
    return await invoke<'enabled' | 'denied' | 'unconfigured'>('notification_permission');
  } catch (error) {
    console.error('Could not read Windows notification permission', error);
    return 'unavailable';
  }
}

function currentReminder(target: Target) {
  const data = getData();
  if (!data.tasks.some((task) => task.id === target.taskId)) return undefined;
  return data.reminders.find((reminder) =>
    reminder.id === target.id && reminder.taskId === target.taskId &&
    reminder.remindAt === target.remindAt && reminder.snoozeCount === target.snoozeCount &&
    reminder.status === 'notified');
}

async function show(reminders: Reminder[], summary: boolean) {
  if (!reminders.length || !(await waitForSave())) return;
  const permission = await notificationPermission();
  if (permission !== 'enabled' && permission !== 'unconfigured') return;
  const active = reminders.filter(currentReminder);
  if (!active.length) return;
  const { settings, tasks } = getData();
  const ja = settings.language === 'ja';
  const notify = (body: string, target: Target | null) => invoke('show_reminder_notification', {
    request: {
      title: ja ? 'Lattice リマインダー' : 'Lattice reminder',
      body, target,
      acknowledgeLabel: ja ? '確認済み' : 'Acknowledge',
      snoozeLabel: ja ? '10分延期' : 'Snooze 10 minutes',
    },
  });
  if (summary) {
    await notify(ja ? `不在中のリマインダー ${active.length}件` : `${active.length} reminders while away`, null);
    return;
  }
  for (const item of active) {
    if (!currentReminder(item)) continue;
    const task = tasks.find((task) => task.id === item.taskId);
    await notify(task?.title ?? (ja ? '削除済みタスク' : 'Deleted task'), {
      id: item.id, taskId: item.taskId, remindAt: item.remindAt, snoozeCount: item.snoozeCount,
    });
  }
}

export function useReminderNotifications(open: (taskId: string | null) => void, reportFailure: () => void) {
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let unlisten: (() => void) | undefined;
    let unlistenFailure: (() => void) | undefined;
    let activationQueue = Promise.resolve();
    const report = (error: unknown) => {
      console.error('Windows reminder notification failed', error);
      if (!cancelled) reportFailure();
    };
    const drainActivations = () => {
      activationQueue = activationQueue.then(async () => {
        if (cancelled) return;
        const activations = await invoke<Activation[]>('take_reminder_activations');
        if (cancelled) return;
        for (const { action, target } of activations) {
          if (action === 'open') open(target?.taskId ?? null);
          else if (!target || !currentReminder(target)) open(null);
          else if (action === 'acknowledge') acknowledgeReminder(target.id);
          else if (action === 'snooze') snoozeReminder(target.id, '10m');
        }
      }).catch(report);
    };
    const start = async () => {
      if (isTauri()) {
        try {
          unlisten = await listen('reminder-activation-pending', drainActivations);
          if (cancelled) { unlisten(); return; }
          unlistenFailure = await listen<string>('reminder-notification-failed', ({ payload }) => report(payload));
          if (cancelled) { unlistenFailure(); return; }
        } catch (error) {
          report(error);
        }
        drainActivations();
      }
      if (cancelled) return;
      const tick = (time: number, summary: boolean) => {
        const reminders = collectDueReminders(time, summary);
        if (isTauri()) void show(reminders, summary).catch(report);
      };
      tick(startedAt, true);
      tick(Date.now(), false);
      timer = window.setInterval(() => tick(Date.now(), false), 30_000);
    };
    void start();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      unlisten?.();
      unlistenFailure?.();
    };
  }, [open, reportFailure]);
}
