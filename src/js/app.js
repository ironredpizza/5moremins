import { registerPlugin } from '@capacitor/core';
import { ForegroundService } from '@capawesome-team/capacitor-android-foreground-service';
import { Preferences } from '@capacitor/preferences';
import { LocalNotifications } from '@capacitor/local-notifications';

// ── STATE ────────────────────────────────────────────
let activeTimers = [];
let tasks = [];
let history = [];

// ── FOREGROUND SERVICE STATE ─────────────────────────
let fgServiceRunning = false;
let notifUpdateInterval = null;
const NOTIF_ID = 1;

// ── UTILS ────────────────────────────────────────────
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }

function buildNotifContent() {
  if (activeTimers.length === 0) {
    return {
      title: 'No active timers',
      body: '',
      icon: 'ic_timer_running'
    };
  }

  if (activeTimers.length === 1) {
    const t = activeTimers[0];

    if (t.paused) {
      return {
        title: t.name,
        body: 'Paused',
        icon: 'ic_timer_paused'
      };
    }

    if (t.overtime) {
      return {
        title: 'Overtime',
        body: `${t.name}  +${formatHMS(t.overtimeSecs)}`,
        icon: 'ic_timer_overtime'
      };
    }

    return {
      title: formatHMS(t.remainingSecs),
      body: t.name,
      icon: 'ic_timer_running'
    };
  }

  const lines = activeTimers.map(t => {
    if (t.paused) {
      return `⏸ ${t.name}`;
    }

    if (t.overtime) {
      return `⚠ ${t.name}  +${formatHMS(t.overtimeSecs)}`;
    }

    return `${t.name}  ${formatHMS(t.remainingSecs)}`;
  });

  const hasPaused = activeTimers.some(t => t.paused);
  const hasOvertime = activeTimers.some(t => t.overtime);
  const icon = hasOvertime ? 'ic_timer_overtime' : (hasPaused ? 'ic_timer_paused' : 'ic_timer_running');

  return {
    title: `${activeTimers.length} timers active`,
    body: lines.join('\n'),
    icon
  };
}

function buildNotifButtons() {
  const hasPaused = activeTimers.some(t => t.paused);
  const hasRunning = activeTimers.some(t => !t.paused && !t.overtime);
  const hasOvertime = activeTimers.some(t => t.overtime);

  if (activeTimers.length === 0) {
    return [];
  }

  if (activeTimers.length === 1) {
    const t = activeTimers[0];
    if (t.paused) {
      return [
        { title: 'RESUME', id: 1 },
        { title: 'STOP', id: 2 }
      ];
    }
    return [
      { title: 'PAUSE', id: 1 },
      { title: 'STOP', id: 2 }
    ];
  }

  const buttons = [];
  if (hasPaused) {
    buttons.push({ title: 'RESUME ALL', id: 3 });
  } else if (hasRunning || hasOvertime) {
    buttons.push({ title: 'PAUSE ALL', id: 4 });
  }
  buttons.push({ title: 'STOP ALL', id: 5 });
  return buttons;
}

async function startForegroundService() {
  if (fgServiceRunning) return;
  try {
    await ForegroundService.checkPermissions().catch(() => ForegroundService.requestPermissions());

    try {
      await ForegroundService.createNotificationChannel({
        id: 'timer',
        name: 'Timer',
        description: 'Shows active timer countdowns',
        importance: 3,
      });
      console.log('Notification channel created');
    } catch (channelErr) {
      console.warn('Channel creation error:', channelErr);
    }

    const { title, body, icon } = buildNotifContent();
    const buttons = buildNotifButtons();

    await ForegroundService.startForegroundService({
      id: NOTIF_ID,
      title,
      body,
      smallIcon: icon,
      buttons,
      notificationChannelId: 'timer',
      silent: true,
    });

    fgServiceRunning = true;
    notifUpdateInterval = setInterval(updateForegroundNotification, 1000);
  } catch (e) {
    console.warn('FG service start failed:', e);
  }
}

async function updateForegroundNotification() {
  if (!fgServiceRunning) return;

  try {
    const { title, body, icon } = buildNotifContent();
    const buttons = buildNotifButtons();

    await ForegroundService.updateForegroundService({
      id: NOTIF_ID,
      title,
      body,
      smallIcon: icon,
      buttons,
      silent: true,
    });

  } catch (e) {
    console.warn('Notification update failed:', e);
  }
}

async function stopForegroundServiceIfDone() {
  if (activeTimers.length === 0 && fgServiceRunning) {
    clearInterval(notifUpdateInterval);
    notifUpdateInterval = null;
    try { await ForegroundService.stopForegroundService(); } catch (e) {}
    fgServiceRunning = false;
  }
}

function formatHMS(secs) {
  const abs = Math.abs(secs);
  const h = Math.floor(abs / 3600);
  const m = String(Math.floor((abs % 3600) / 60)).padStart(2, '0');
  const s = String(abs % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function formatHM(secs) {
  const abs = Math.abs(secs);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h${String(m).padStart(2, '0')}m`;
}

function formatClock(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDate(isoString) {
  const d = new Date(isoString);
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' +
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ── NOTIFICATIONS ────────────────────────────────────
async function requestNotificationPermission() {
  try {
    await LocalNotifications.requestPermissions();
  } catch (e) {
    console.warn('Notification permission error:', e);
  }
}

async function notifyTimerDone(name) {
  try {
    await LocalNotifications.schedule({
      notifications: [{
        title: "Time's up!",
        body: `${name} — keep going?`,
        id: Math.floor(Math.random() * 2147483647),
        schedule: { at: new Date(Date.now() + 100) },
        sound: null,
        smallIcon: 'ic_notification',
      }]
    });
  } catch (e) {
    console.warn('Notification failed:', e);
  }
}

async function scheduleTimerNotification(timer) {}
async function cancelTimerNotification(timerId) {}

ForegroundService.addListener('buttonClicked', async (event) => {
  const { buttonId } = event;
  
  switch (buttonId) {
    case 1: // PAUSE (single timer)
      if (activeTimers.length === 1 && !activeTimers[0].paused) {
        pauseTimer(activeTimers[0].id);
      }
      break;
    case 2: // STOP (single timer)
      if (activeTimers.length === 1) {
        endTimer(activeTimers[0].id);
      }
      break;
    case 3: // RESUME ALL
      activeTimers.filter(t => t.paused).forEach(t => resumeTimer(t.id));
      break;
    case 4: // PAUSE ALL
      activeTimers.filter(t => !t.paused).forEach(t => pauseTimer(t.id));
      break;
    case 5: // STOP ALL
      [...activeTimers].forEach(t => endTimer(t.id));
      break;
  }
});

// ── NAVIGATION ───────────────────────────────────────
const pages = {
  active: document.getElementById('page-active'),
  tasks: document.getElementById('page-tasks'),
  history: document.getElementById('page-history')
};
const navBtns = document.querySelectorAll('.nav-btn');
let currentPage = 'active';

function switchPage(name) {
  Object.values(pages).forEach(p => p.classList.remove('active'));
  navBtns.forEach(b => b.classList.remove('active'));
  pages[name].classList.add('active');
  document.querySelector(`.nav-btn[data-page="${name}"]`).classList.add('active');
  currentPage = name;
}

navBtns.forEach(btn => btn.addEventListener('click', () => switchPage(btn.dataset.page)));

// ── DRUM PICKER ──────────────────────────────────────
const ITEM_H = 44;

let pickerHour = 0;
let pickerMin = 0;
let pickerSec = 0;

function buildPickerCol(listEl, items) {
  listEl.innerHTML = '';
  items.forEach(({ label, value }) => {
    const el = document.createElement('div');
    el.className = 'picker-item';
    el.textContent = label;
    el.dataset.val = value;
    listEl.appendChild(el);
  });
}

function getTranslateY(el) {
  const t = window.getComputedStyle(el).transform;
  if (!t || t === 'none') return 0;
  return new DOMMatrix(t).m42;
}

function updatePickerSelected(listEl, val) {
  listEl.querySelectorAll('.picker-item').forEach(el => {
    el.classList.toggle('selected', parseInt(el.dataset.val) === val);
  });
}

function initPickerDrag(listEl, count, getVal, setVal) {
  let startY = 0, startTranslate = 0, lastY = 0, lastTime = 0, vel = 0, active = false;

  const clamp = t => Math.max(-(count - 1) * ITEM_H, Math.min(0, t));

  function snapToIndex(rawT) {
    const idx = Math.round(-rawT / ITEM_H);
    return Math.max(0, Math.min(count - 1, idx));
  }

  function down(y) {
    active = true;
    startY = lastY = y;
    startTranslate = getTranslateY(listEl);
    lastTime = Date.now();
    vel = 0;
    listEl.style.transition = 'none';
  }

  function move(y) {
    if (!active) return;
    const now = Date.now();
    const dt = now - lastTime || 1;
    vel = (y - lastY) / dt;
    lastY = y;
    lastTime = now;
    const t = clamp(startTranslate + (y - startY));
    listEl.style.transition = 'none';
    listEl.style.transform = `translateY(${t}px)`;
    const idx = snapToIndex(t);
    setVal(idx);
    updatePickerSelected(listEl, idx);
  }

  function up() {
    if (!active) return;
    active = false;
    const t = getTranslateY(listEl);
    const projected = clamp(t + vel * 80);
    const idx = snapToIndex(projected);
    setVal(idx);
    updatePickerSelected(listEl, idx);
    listEl.style.transition = 'transform 0.22s cubic-bezier(0.25,0.46,0.45,0.94)';
    listEl.style.transform = `translateY(${-idx * ITEM_H}px)`;
  }

  listEl.addEventListener('touchstart', e => down(e.touches[0].clientY), { passive: true });
  listEl.addEventListener('touchmove', e => { e.preventDefault(); move(e.touches[0].clientY); }, { passive: false });
  listEl.addEventListener('touchend', up);
  listEl.addEventListener('touchcancel', up);
  listEl.addEventListener('mousedown', e => { down(e.clientY); e.preventDefault(); });
  window.addEventListener('mousemove', e => { if (active) move(e.clientY); });
  window.addEventListener('mouseup', () => { if (active) up(); });
}

function initPicker() {
  const hourList = document.getElementById('hour-list');
  const minList  = document.getElementById('min-list');
  const secList  = document.getElementById('sec-list');

  buildPickerCol(hourList, Array.from({ length: 10 }, (_, i) => ({ label: String(i).padStart(2, '0'), value: i })));
  buildPickerCol(minList,  Array.from({ length: 60 }, (_, i) => ({ label: String(i).padStart(2, '0'), value: i })));
  buildPickerCol(secList,  Array.from({ length: 60 }, (_, i) => ({ label: String(i).padStart(2, '0'), value: i })));

  [hourList, minList, secList].forEach(l => {
    l.style.transition = 'none';
    l.style.transform = 'translateY(0px)';
  });
  updatePickerSelected(hourList, 0);
  updatePickerSelected(minList, 0);
  updatePickerSelected(secList, 0);

  initPickerDrag(hourList, 10, () => pickerHour, v => { pickerHour = v; });
  initPickerDrag(minList,  60, () => pickerMin,  v => { pickerMin = v; });
  initPickerDrag(secList,  60, () => pickerSec,  v => { pickerSec = v; });
}

function setPickerValue(totalSecs) {
  pickerHour = Math.min(9, Math.floor(totalSecs / 3600));
  pickerMin  = Math.floor((totalSecs % 3600) / 60);
  pickerSec  = totalSecs % 60;

  const hl = document.getElementById('hour-list');
  const ml = document.getElementById('min-list');
  const sl = document.getElementById('sec-list');

  [hl, ml, sl].forEach(l => { l.style.transition = 'none'; });
  hl.style.transform = `translateY(${-pickerHour * ITEM_H}px)`;
  ml.style.transform = `translateY(${-pickerMin  * ITEM_H}px)`;
  sl.style.transform = `translateY(${-pickerSec  * ITEM_H}px)`;
  updatePickerSelected(hl, pickerHour);
  updatePickerSelected(ml, pickerMin);
  updatePickerSelected(sl, pickerSec);
  document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('selected'));
}

function getPickerTotalSecs() {
  return pickerHour * 3600 + pickerMin * 60 + pickerSec;
}

// ── LONG-PRESS ON PICKER FOR MANUAL INPUT ────────────
function initPickerLongPress() {
  const pickerWrap = document.querySelector('#modal-timer .picker-wrap');
  let pressTimer = null;
  let didLongPress = false;

  const startPress = () => {
    didLongPress = false;
    pressTimer = setTimeout(() => {
      didLongPress = true;
      openManualTimeInput();
    }, 600);
  };

  const cancelPress = () => {
    clearTimeout(pressTimer);
  };

  pickerWrap.addEventListener('touchstart', startPress, { passive: true });
  pickerWrap.addEventListener('touchend', cancelPress);
  pickerWrap.addEventListener('touchcancel', cancelPress);
  pickerWrap.addEventListener('touchmove', cancelPress, { passive: true });
  pickerWrap.addEventListener('mousedown', startPress);
  pickerWrap.addEventListener('mouseup', cancelPress);
  pickerWrap.addEventListener('mouseleave', cancelPress);
}

function openManualTimeInput() {
  const val = prompt('Enter time (e.g. 25  or  1:30  or  1:30:00):');
  if (!val || !val.trim()) return;
  const parts = val.trim().split(':').map(s => parseInt(s, 10) || 0);
  let totalSecs = 0;
  if (parts.length === 1) totalSecs = parts[0] * 60;
  else if (parts.length === 2) totalSecs = parts[0] * 3600 + parts[1] * 60;
  else if (parts.length >= 3) totalSecs = parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (totalSecs > 0) setPickerValue(totalSecs);
}

// ── FAB ──────────────────────────────────────────────
document.getElementById('fab-btn').addEventListener('click', () => {
  if (currentPage === 'active') openTimerModal();
  else if (currentPage === 'tasks') openTaskModal();
});

// ── SELECTED TASK (for timer modal) ──────────────────
let selectedTaskId = null;

// ── TIMER MODAL ──────────────────────────────────────
function openTimerModal(prefillTaskId = null, prefillName = '', prefillSecs = 0) {
  document.getElementById('timer-name-input').value = prefillName;
  selectedTaskId = prefillTaskId;
  buildTaskDropdown();
  closeDropdown();
  openModal('modal-timer');
  setTimeout(() => {
    setPickerValue(prefillSecs);
    document.querySelectorAll('.preset-btn').forEach(b => {
      b.classList.toggle('selected', parseInt(b.dataset.secs) === prefillSecs);
    });
    document.getElementById('timer-name-input').focus();
  }, 50);
}

function buildTaskDropdown() {
  const list = document.getElementById('task-dropdown-list');
  list.innerHTML = '';

  const none = document.createElement('div');
  none.className = 'task-dropdown-item' + (!selectedTaskId ? ' selected' : '');
  none.textContent = 'No task';
  none.addEventListener('click', () => {
    selectedTaskId = null;
    document.getElementById('timer-name-input').value = '';
    closeDropdown();
  });
  list.appendChild(none);

  if (tasks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'task-dropdown-item';
    empty.textContent = 'No tasks yet';
    empty.style.color = 'var(--text-muted)';
    empty.style.pointerEvents = 'none';
    list.appendChild(empty);
    return;
  }

  tasks.forEach(task => {
    const item = document.createElement('div');
    item.className = 'task-dropdown-item' + (task.id === selectedTaskId ? ' selected' : '');
    const prog = task.goalSecs
      ? `  ${formatHM(task.loggedSecs || 0)} / ${formatHM(task.goalSecs)}`
      : (task.loggedSecs ? `  ${formatHM(task.loggedSecs)} logged` : '');
    item.textContent = task.name + prog;
    item.addEventListener('click', () => {
      selectedTaskId = task.id;
      document.getElementById('timer-name-input').value = task.name;
      closeDropdown();
    });
    list.appendChild(item);
  });
}

function closeDropdown() {
  document.getElementById('task-dropdown-list').classList.add('hidden');
  document.getElementById('task-dropdown-btn').classList.remove('open');
}

document.getElementById('task-dropdown-btn').addEventListener('click', () => {
  const list = document.getElementById('task-dropdown-list');
  if (!list.classList.contains('hidden')) {
    closeDropdown();
  } else {
    buildTaskDropdown();
    list.classList.remove('hidden');
    document.getElementById('task-dropdown-btn').classList.add('open');
  }
});

document.querySelectorAll('.preset-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    setPickerValue(parseInt(btn.dataset.secs));
  });
});

document.getElementById('btn-cancel-timer').addEventListener('click', () => {
  closeDropdown();
  closeModal('modal-timer');
});

document.getElementById('btn-start-timer').addEventListener('click', () => {
  const name = document.getElementById('timer-name-input').value.trim() || 'Session';
  const totalSecs = getPickerTotalSecs();
  if (totalSecs === 0) {
    const h = document.querySelector('.picker-highlight');
    h.style.borderColor = 'var(--danger)';
    setTimeout(() => { h.style.borderColor = ''; }, 600);
    return;
  }
  startTimer(name, totalSecs, selectedTaskId);
  closeDropdown();
  closeModal('modal-timer');
});

// ── TASK MODAL ───────────────────────────────────────
function openTaskModal() {
  document.getElementById('task-name-input').value = '';
  document.getElementById('task-goal-input').value = '';
  openModal('modal-task');
  setTimeout(() => document.getElementById('task-name-input').focus(), 200);
}

document.getElementById('btn-cancel-task').addEventListener('click', () => closeModal('modal-task'));

document.getElementById('btn-save-task').addEventListener('click', () => {
  const name = document.getElementById('task-name-input').value.trim();
  if (!name) return;
  const goalHours = parseFloat(document.getElementById('task-goal-input').value) || 0;
  tasks.push({
    id: uid(),
    name,
    done: false,
    goalSecs: Math.round(goalHours * 3600),
    loggedSecs: 0
  });
  renderTasks();
  saveState();
  closeModal('modal-task');
});

// ── ASSIGN MODAL ─────────────────────────────────────
let assignHistoryId = null;

function openAssignModal(historyId) {
  assignHistoryId = historyId;
  const list = document.getElementById('assign-task-list');
  list.innerHTML = '';

  if (tasks.length === 0) {
    list.innerHTML = '<div class="task-dropdown-item" style="color:var(--text-muted);pointer-events:none">No tasks yet — create one first</div>';
  } else {
    tasks.forEach(task => {
      const item = document.createElement('div');
      item.className = 'task-dropdown-item';
      const prog = task.goalSecs
        ? `  ${formatHM(task.loggedSecs || 0)} / ${formatHM(task.goalSecs)}`
        : (task.loggedSecs ? `  ${formatHM(task.loggedSecs)} logged` : '');
      item.textContent = task.name + prog;
      item.addEventListener('click', () => {
        assignHistoryToTask(historyId, task.id);
        closeModal('modal-assign');
      });
      list.appendChild(item);
    });
  }
  openModal('modal-assign');
}

function assignHistoryToTask(historyId, taskId) {
  const entry = history.find(h => h.id === historyId);
  const task  = tasks.find(t => t.id === taskId);
  if (!entry || !task) return;

  if (entry.taskId) {
    const oldTask = tasks.find(t => t.id === entry.taskId);
    if (oldTask) oldTask.loggedSecs = Math.max(0, (oldTask.loggedSecs || 0) - entry.totalSecs);
  }

  task.loggedSecs = (task.loggedSecs || 0) + entry.totalSecs;
  entry.taskId   = taskId;
  entry.taskName = task.name;

  renderTasks();
  renderHistory();
  saveState();
}

document.getElementById('btn-cancel-assign').addEventListener('click', () => closeModal('modal-assign'));

// ── CHEAT MODAL ──────────────────────────────────────
let cheatTimerId = null;

function openCheatModal(timerId) {
  cheatTimerId = timerId;
  const timer = activeTimers.find(t => t.id === timerId);
  if (!timer) return;

  document.getElementById('cheat-timer-name').textContent = timer.name;

  const grid = document.getElementById('cheat-grid');
  grid.innerHTML = '';

  const addLabel = document.createElement('div');
  addLabel.className = 'cheat-divider';
  addLabel.textContent = '+ ADD TIME WORKED';
  addLabel.style.gridColumn = '1';
  addLabel.style.textAlign = 'right';

  const subLabel = document.createElement('div');
  subLabel.className = 'cheat-divider';
  subLabel.textContent = '- REMOVE TIME';
  subLabel.style.gridColumn = '2';
  subLabel.style.textAlign = 'left';

  grid.appendChild(addLabel);
  grid.appendChild(subLabel);

  const increments = [5, 10, 15, 30];
  increments.forEach(mins => {
    const secs = mins * 60;

    const addBtn = document.createElement('button');
    addBtn.className = 'cheat-btn add';
    addBtn.textContent = `+${mins}m`;
    addBtn.addEventListener('click', () => applyCheat(secs, true));

    const subBtn = document.createElement('button');
    subBtn.className = 'cheat-btn sub';
    subBtn.textContent = `-${mins}m`;
    subBtn.addEventListener('click', () => applyCheat(secs, false));

    grid.appendChild(addBtn);
    grid.appendChild(subBtn);
  });

  openModal('modal-cheat');
}

function applyCheat(secs, add) {
  const timer = activeTimers.find(t => t.id === cheatTimerId);
  if (!timer) return;

  if (add) {
    timer.elapsedSecs += secs;
    if (!timer.overtime) {
      timer.remainingSecs -= secs;
      if (timer.remainingSecs < 0) {
        timer.overtimeSecs = Math.abs(timer.remainingSecs);
        timer.remainingSecs = 0;
        timer.overtime = true;
      }
    } else {
      timer.overtimeSecs += secs;
    }
  } else {
    timer.elapsedSecs = Math.max(0, timer.elapsedSecs - secs);
    if (timer.overtime) {
      if (timer.overtimeSecs >= secs) {
        timer.overtimeSecs -= secs;
        if (timer.overtimeSecs === 0) {
          timer.overtime = false;
          timer.remainingSecs = 0;
        }
      } else {
        const rem = secs - timer.overtimeSecs;
        timer.overtimeSecs = 0;
        timer.overtime = false;
        timer.remainingSecs = rem;
      }
    } else {
      timer.remainingSecs = Math.min(timer.durationSecs, timer.remainingSecs + secs);
      timer.endTime = new Date(Date.now() + timer.remainingSecs * 1000);
    }
  }

  const card = document.querySelector(`.timer-card[data-id="${cheatTimerId}"]`);
  if (card) card.replaceWith(createTimerCard(timer));

  saveState();
  closeModal('modal-cheat');
}

document.getElementById('btn-cancel-cheat').addEventListener('click', () => closeModal('modal-cheat'));

// ── EDIT TIMER MODAL ─────────────────────────────────
let editTimerId = null;
let editPickerHour = 0;
let editPickerMin = 0;

function openEditModal(timerId) {
  editTimerId = timerId;
  const timer = activeTimers.find(t => t.id === timerId);
  if (!timer) return;

  document.getElementById('edit-timer-name').textContent = timer.name;

  const currentRemainMins = Math.max(1, Math.ceil(timer.remainingSecs / 60));
  editPickerHour = Math.min(9, Math.floor(currentRemainMins / 60));
  editPickerMin  = currentRemainMins % 60;

  const hl = document.getElementById('edit-hour-list');
  const ml = document.getElementById('edit-min-list');

  hl.style.transition = 'none';
  ml.style.transition = 'none';
  hl.style.transform = `translateY(${-editPickerHour * ITEM_H}px)`;
  ml.style.transform = `translateY(${-editPickerMin  * ITEM_H}px)`;
  updatePickerSelected(hl, editPickerHour);
  updatePickerSelected(ml, editPickerMin);

  openModal('modal-edit');
}

document.getElementById('btn-cancel-edit').addEventListener('click', () => closeModal('modal-edit'));

document.getElementById('btn-apply-edit').addEventListener('click', () => {
  const timer = activeTimers.find(t => t.id === editTimerId);
  if (!timer) return;

  const newRemainSecs = (editPickerHour * 60 + editPickerMin) * 60;
  if (newRemainSecs === 0) return;

  timer.remainingSecs = newRemainSecs;
  timer.overtime = false;
  timer.overtimeSecs = 0;
  timer.endTime = new Date(Date.now() + newRemainSecs * 1000);

  const card = document.querySelector(`.timer-card[data-id="${editTimerId}"]`);
  if (card) card.replaceWith(createTimerCard(timer));

  saveState();
  closeModal('modal-edit');
});

function initEditPicker() {
  const hourList = document.getElementById('edit-hour-list');
  const minList  = document.getElementById('edit-min-list');

  buildPickerCol(hourList, Array.from({ length: 10 }, (_, i) => ({ label: String(i).padStart(2, '0'), value: i })));
  buildPickerCol(minList,  Array.from({ length: 60 }, (_, i) => ({ label: String(i).padStart(2, '0'), value: i })));

  hourList.style.transition = 'none';
  minList.style.transition  = 'none';
  hourList.style.transform  = 'translateY(0px)';
  minList.style.transform   = 'translateY(0px)';
  updatePickerSelected(hourList, 0);
  updatePickerSelected(minList, 0);

  initPickerDrag(hourList, 10, () => editPickerHour, v => { editPickerHour = v; });
  initPickerDrag(minList,  60, () => editPickerMin,  v => { editPickerMin = v; });
}

// ── MODALS ───────────────────────────────────────────
function openModal(id)  { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) {
      closeDropdown();
      overlay.classList.remove('open');
    }
  });
});

// ── PAUSE / RESUME ───────────────────────────────────
function pauseTimer(id) {
  const timer = activeTimers.find(t => t.id === id);
  if (!timer || timer.paused) return;
  clearInterval(timer.interval);
  timer.interval = null;
  timer.paused = true;
  timer.pausedAt = Date.now();
  const card = document.querySelector(`.timer-card[data-id="${id}"]`);
  if (card) card.replaceWith(createTimerCard(timer));
  saveState();
}

function resumeTimer(id) {
  const timer = activeTimers.find(t => t.id === id);
  if (!timer || !timer.paused) return;
  timer.paused = false;
  timer.pausedAt = null;
  timer.endTime = new Date(Date.now() + timer.remainingSecs * 1000);
  timer.interval = setInterval(() => tickTimer(id), 1000);
  const card = document.querySelector(`.timer-card[data-id="${id}"]`);
  if (card) card.replaceWith(createTimerCard(timer));
  saveState();
}

// ── START TIMER ──────────────────────────────────────
function startTimer(name, durationSecs, taskId = null) {
  const id = uid();
  const endTime = new Date(Date.now() + durationSecs * 1000);
  const timer = {
    id,
    name,
    durationSecs,
    remainingSecs: durationSecs,
    elapsedSecs: 0,
    overtime: false,
    overtimeSecs: 0,
    endTime,
    taskId: taskId || null,
    paused: false,
    pausedAt: null
  };
  timer.interval = setInterval(() => tickTimer(id), 1000);
  activeTimers.push(timer);
  startForegroundService(); // start/ensure FG service is running
  renderActiveTimers();
  saveState();
}

function tickTimer(id) {
  const timer = activeTimers.find(t => t.id === id);
  if (!timer || timer.paused) return;

  timer.elapsedSecs++;

  if (!timer.overtime) {
    timer.remainingSecs--;
    if (timer.remainingSecs <= 0) {
      timer.overtime = true;
      timer.remainingSecs = 0;
      notifyTimerDone(timer.name);
      cancelTimerNotification(id);
      const card = document.querySelector(`.timer-card[data-id="${id}"]`);
      if (card) card.replaceWith(createTimerCard(timer));
    } else {
      updateTimerCard(id);
    }
  } else {
    timer.overtimeSecs++;
    updateTimerCard(id);
  }

  saveState();
}

// ── END TIMER ────────────────────────────────────────
function endTimer(id) {
  const timer = activeTimers.find(t => t.id === id);
  if (!timer) return;
  if (timer.interval) clearInterval(timer.interval);
  cancelTimerNotification(id);

  const totalSecs = timer.elapsedSecs;

  if (timer.taskId) {
    const task = tasks.find(t => t.id === timer.taskId);
    if (task) {
      task.loggedSecs = (task.loggedSecs || 0) + totalSecs;
      renderTasks();
    }
  }

  history.unshift({
    id: uid(),
    name: timer.name,
    goalSecs: timer.durationSecs,
    overtimeSecs: timer.overtimeSecs,
    totalSecs,
    endedAt: new Date().toISOString(),
    taskId: timer.taskId || null,
    taskName: timer.taskId ? (tasks.find(t => t.id === timer.taskId)?.name || '') : null
  });

  activeTimers = activeTimers.filter(t => t.id !== id);
  stopForegroundServiceIfDone(); // stop FG service if no timers remain
  renderActiveTimers();
  renderHistory();
  saveState();
}

// ── RENDER ACTIVE TIMERS ─────────────────────────────
function renderActiveTimers() {
  const list  = document.getElementById('active-timer-list');
  const empty = document.getElementById('active-empty');
  list.querySelectorAll('.timer-card').forEach(c => c.remove());

  if (activeTimers.length === 0) {
    empty.style.display = 'flex';
    return;
  }
  empty.style.display = 'none';
  activeTimers.forEach(timer => list.appendChild(createTimerCard(timer)));
}

function createTimerCard(timer) {
  const isPaused = timer.paused;
  const cardClass = [
    'timer-card',
    timer.overtime ? 'overtime' : '',
    isPaused ? 'paused' : ''
  ].filter(Boolean).join(' ');

  const card = document.createElement('div');
  card.className = cardClass;
  card.dataset.id = timer.id;

  let progressHTML = '';
  if (timer.taskId) {
    const task = tasks.find(t => t.id === timer.taskId);
    if (task) {
      const liveLogged = (task.loggedSecs || 0) + timer.elapsedSecs;
      if (task.goalSecs) {
        progressHTML = `<div class="timer-task-progress" id="progress-${timer.id}">${formatHM(liveLogged)} / ${formatHM(task.goalSecs)}</div>`;
      } else {
        progressHTML = `<div class="timer-task-progress" id="progress-${timer.id}">${formatHM(liveLogged)} logged</div>`;
      }
    }
  }

  let countdownHTML;
  if (timer.overtime) {
    countdownHTML = `
      <div class="timer-countdown-group">
        <div class="timer-countdown done-time">${formatHMS(timer.durationSecs)}</div>
        <div class="timer-overtime-row">
          <span class="timer-overtime-label">+OVERTIME</span>
          <span class="timer-countdown overtime" id="countdown-${timer.id}">${formatHMS(timer.overtimeSecs)}</span>
        </div>
      </div>`;
  } else {
    const pausedClass = isPaused ? ' paused-color' : '';
    countdownHTML = `<div class="timer-countdown${pausedClass}" id="countdown-${timer.id}">${formatHMS(timer.remainingSecs)}</div>`;
  }

  const pausedBadge = isPaused ? `<div class="timer-paused-badge">PAUSED</div>` : '';
  const pauseBtnLabel = isPaused ? 'RESUME' : 'PAUSE';
  const endsHTML = isPaused
    ? `<div class="timer-ends" style="color:var(--paused)">PAUSED</div>`
    : `<div class="timer-ends">ENDS<br>${formatClock(timer.endTime)}</div>`;

  card.innerHTML = `
    <div class="timer-card-top">
      <div>
        <div class="timer-name">${timer.name}</div>
      </div>
      ${endsHTML}
    </div>
    ${pausedBadge}
    ${countdownHTML}
    ${progressHTML}
    <div class="timer-card-bottom">
      <div class="timer-card-bottom-left">
        <button class="timer-pause-btn" data-id="${timer.id}">${pauseBtnLabel}</button>
        <button class="timer-cheat-btn" data-id="${timer.id}">±</button>
        <button class="timer-cheat-btn" data-id="${timer.id}" data-action="edit">EDIT</button>
      </div>
      <button class="timer-end-btn" data-id="${timer.id}">END</button>
    </div>
  `;

  const pauseBtn = card.querySelector('.timer-pause-btn');
  pauseBtn.addEventListener('click', () => {
    if (timer.paused) resumeTimer(timer.id);
    else pauseTimer(timer.id);
  });

  const btns = card.querySelectorAll('.timer-cheat-btn');
  btns[0].addEventListener('click', () => openCheatModal(timer.id));
  btns[1].addEventListener('click', () => openEditModal(timer.id));

  card.querySelector('.timer-end-btn').addEventListener('click', () => endTimer(timer.id));
  return card;
}

function updateTimerCard(id) {
  const timer = activeTimers.find(t => t.id === id);
  if (!timer) return;

  const countdown = document.getElementById(`countdown-${id}`);
  if (countdown) {
    countdown.textContent = timer.overtime
      ? formatHMS(timer.overtimeSecs)
      : formatHMS(timer.remainingSecs);
  }

  const progressEl = document.getElementById(`progress-${id}`);
  if (progressEl && timer.taskId) {
    const task = tasks.find(t => t.id === timer.taskId);
    if (task) {
      const liveLogged = (task.loggedSecs || 0) + timer.elapsedSecs;
      progressEl.textContent = task.goalSecs
        ? `${formatHM(liveLogged)} / ${formatHM(task.goalSecs)}`
        : `${formatHM(liveLogged)} logged`;
    }
  }
}

// ── RENDER TASKS ─────────────────────────────────────
function renderTasks() {
  const list  = document.getElementById('task-list');
  const empty = document.getElementById('tasks-empty');
  list.querySelectorAll('.task-card').forEach(c => c.remove());

  if (tasks.length === 0) {
    empty.style.display = 'flex';
    return;
  }
  empty.style.display = 'none';

  tasks.forEach(task => {
    const card = document.createElement('div');
    card.className = `task-card${task.done ? ' done' : ''}`;
    card.dataset.id = task.id;

    const logged = task.loggedSecs || 0;
    const goal   = task.goalSecs  || 0;
    const pct    = goal > 0 ? Math.min(100, Math.round((logged / goal) * 100)) : 0;

    let progressHTML = '';
    if (goal > 0) {
      progressHTML = `
        <div class="task-progress-row">
          <div class="task-progress-bar"><div class="task-progress-fill" style="width:${pct}%"></div></div>
          <div class="task-progress-label">${formatHM(logged)} / ${formatHM(goal)}${pct >= 100 ? ' ✓' : ''}</div>
        </div>`;
    } else if (logged > 0) {
      progressHTML = `<div class="task-progress-row"><div class="task-progress-label">${formatHM(logged)} logged</div></div>`;
    }

    card.innerHTML = `
      <div class="task-card-main">
        <div class="task-check">${task.done ? '✓' : ''}</div>
        <div class="task-card-body">
          <span class="task-card-name">${task.name}</span>
          ${progressHTML}
        </div>
        <button class="task-start-btn">START</button>
        <button class="task-delete-btn">✕</button>
      </div>
    `;

    card.querySelector('.task-check').addEventListener('click', () => toggleTask(task.id));

    card.querySelector('.task-start-btn').addEventListener('click', () => {
      let suggestSecs = 25 * 60;
      if (goal > 0) {
        const remainSecs = Math.max(60, goal - logged);
        suggestSecs = Math.min((23 * 60 + 59) * 60, remainSecs);
      }
      switchPage('active');
      openTimerModal(task.id, task.name, suggestSecs);
    });

    card.addEventListener('click', e => {
      if (e.target.closest('.task-start-btn') || e.target.closest('.task-delete-btn') || e.target.closest('.task-check')) return;
      let suggestSecs = 25 * 60;
      if (goal > 0) {
        const remainSecs = Math.max(60, goal - logged);
        suggestSecs = Math.min((23 * 60 + 59) * 60, remainSecs);
      }
      switchPage('active');
      openTimerModal(task.id, task.name, suggestSecs);
    });

    card.querySelector('.task-delete-btn').addEventListener('click', () => deleteTask(task.id));
    list.appendChild(card);
  });
}

function toggleTask(id) {
  const task = tasks.find(t => t.id === id);
  if (task) { task.done = !task.done; renderTasks(); saveState(); }
}

function deleteTask(id) {
  tasks = tasks.filter(t => t.id !== id);
  renderTasks();
  saveState();
}

// ── RENDER HISTORY ───────────────────────────────────
document.getElementById('btn-clear-history').addEventListener('click', () => {
  if (history.length === 0) return;
  if (confirm('Clear all history?')) { history = []; renderHistory(); saveState(); }
});

function renderHistory() {
  const list  = document.getElementById('history-list');
  const empty = document.getElementById('history-empty');
  list.querySelectorAll('.history-card').forEach(c => c.remove());

  if (history.length === 0) {
    empty.style.display = 'flex';
    return;
  }
  empty.style.display = 'none';

  history.forEach(entry => {
    const card = document.createElement('div');
    card.className = 'history-card';

    const taskLine = entry.taskName
      ? `<div class="history-task-tag">${entry.taskName}
           <button class="history-reassign-btn" data-id="${entry.id}">reassign</button>
         </div>`
      : `<button class="history-assign-btn" data-id="${entry.id}">+ ASSIGN TO TASK</button>`;

    card.innerHTML = `
      <div class="history-name">${entry.name}</div>
      ${taskLine}
      <div class="history-stats">
        <div class="history-stat">
          <span class="history-stat-label">ESTIMATED</span>
          <span class="history-stat-value">${formatHM(entry.goalSecs)}</span>
        </div>
        <div class="history-stat">
          <span class="history-stat-label">OVERTIME</span>
          <span class="history-stat-value overtime">+${formatHM(entry.overtimeSecs)}</span>
        </div>
        <div class="history-stat">
          <span class="history-stat-label">ACTUAL</span>
          <span class="history-stat-value total">${formatHM(entry.totalSecs)}</span>
        </div>
      </div>
      <div class="history-date">${formatDate(entry.endedAt)}</div>
    `;

    const assignBtn = card.querySelector('.history-assign-btn');
    if (assignBtn) assignBtn.addEventListener('click', () => openAssignModal(entry.id));

    const reassignBtn = card.querySelector('.history-reassign-btn');
    if (reassignBtn) reassignBtn.addEventListener('click', () => openAssignModal(entry.id));

    list.appendChild(card);
  });
}



// ── PERSISTENCE ──────────────────────────────────────
async function saveState() {
  try {
    const serializableTimers = activeTimers.map(({ interval, ...rest }) => rest);
    await Preferences.set({ key: 'tasks',        value: JSON.stringify(tasks) });
    await Preferences.set({ key: 'history',      value: JSON.stringify(history) });
    await Preferences.set({ key: 'activeTimers', value: JSON.stringify(serializableTimers) });
  } catch (e) {
    console.warn('saveState failed:', e);
  }
}

async function loadState() {
  try {
    const t  = await Preferences.get({ key: 'tasks' });
    const h  = await Preferences.get({ key: 'history' });
    const at = await Preferences.get({ key: 'activeTimers' });

    if (t.value)  tasks   = JSON.parse(t.value);
    if (h.value)  history = JSON.parse(h.value);

    if (at.value) {
      const saved = JSON.parse(at.value);
      const now = Date.now();

      saved.forEach(s => {
        const endTime = new Date(s.endTime);
        const timer = { ...s, endTime, interval: null };

        if (!timer.paused && !timer.overtime) {
          const secsElapsedWhileClosed = Math.max(0, Math.floor((now - endTime.getTime() + timer.remainingSecs * 1000) / 1000));
          if (secsElapsedWhileClosed > 0) {
            timer.elapsedSecs += secsElapsedWhileClosed;
            timer.remainingSecs -= secsElapsedWhileClosed;
            if (timer.remainingSecs <= 0) {
              timer.overtimeSecs = Math.abs(timer.remainingSecs);
              timer.remainingSecs = 0;
              timer.overtime = true;
            }
          }
        }

        timer.interval = setInterval(() => tickTimer(timer.id), 1000);
        activeTimers.push(timer);
      });

      // Restart FG service if timers were restored
      if (activeTimers.length > 0) {
        startForegroundService();
      }
    }
  } catch (e) {
    console.warn('loadState failed:', e);
  }
  renderTasks();
  renderHistory();
  renderActiveTimers();
}

// ── INIT ─────────────────────────────────────────────
initPicker();
initEditPicker();
initPickerLongPress();
requestNotificationPermission();
loadState();