const workoutKey = appStorageKey('fitcamp-active-workout-v1');
const overlapThreshold = 2;
const muscles = JSON.parse(document.getElementById('muscle-names').textContent);
const exerciseNames = new Map(Array.from(cards, ([id, card]) => [id, card.querySelector('.exercise-name').textContent]));
const warning = document.getElementById('overlap-warning');
const finishWorkoutDialog = document.getElementById('finish-workout-dialog');
const workoutArchive = document.getElementById('workout-archive');
const workoutPick = document.getElementById('workout-pick');
const inlineSetPanel = document.getElementById('inline-set-panel');
const setPanelParking = document.getElementById('set-panel-parking');
const workoutStatus = document.getElementById('workout-status');
const finishedWorkoutLink = document.getElementById('finished-workout-link');
const workTime = new Intl.DateTimeFormat('sk-SK', {hour:'2-digit', minute:'2-digit', second:'2-digit'});
let activeWorkout = null;
let workoutHistory = [];
let selectedArchive = null;
let candidateId = null;
let finishRequest = null;
let timerId = null;

function isTimestamp(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;
}

function decodeTimedExercise(value, completed) {
  if (!value || !cards.has(value.exercise) || !isTimestamp(value.startedAt)) {
    throw new Error('Invalid timed exercise');
  }
  const result = {exercise:value.exercise, startedAt:value.startedAt, sets:decodeWorkoutSets(value.sets, value.exercise)};
  if (completed) {
    if (!isTimestamp(value.finishedAt) || value.finishedAt < value.startedAt) {
      throw new Error('Invalid finish time');
    }
    result.finishedAt = value.finishedAt;
  } else {
    const draftRows = decodeSetDraft(value.draftRows);
    if (draftRows) result.draftRows = draftRows;
  }
  return result;
}

function decodeWorkout(value, completed) {
  if (!value || typeof value.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/i.test(value.id) ||
      !isTimestamp(value.startedAt) || !Array.isArray(value.exercises)) {
    throw new Error('Invalid workout');
  }
  const result = {
    id:value.id, startedAt:value.startedAt,
    exercises:value.exercises.map(value => decodeTimedExercise(value, true)),
  };
  if (value.plan != null) result.plan = decodePlan(value.plan);
  if (completed) {
    if (!isTimestamp(value.finishedAt) || value.finishedAt < value.startedAt || !result.exercises.length) {
      throw new Error('Invalid finished workout');
    }
    result.finishedAt = value.finishedAt;
  } else {
    if (result.plan && Array.isArray(value.deferred)) {
      result.deferred = result.plan.items.map(item => item.exercise).filter(id => value.deferred.includes(id));
    }
    result.running = value.running == null ? null : decodeTimedExercise(value.running, false);
  }
  return result;
}

function decodeWorkoutHistory(history = []) {
  if (!Array.isArray(history)) throw new Error('Invalid workout history');
  return history.map(value => decodeWorkout(value, true));
}

function decodeWorkoutState(value) {
  const state = JSON.parse(value);
  return {
    active:state.active ? decodeWorkout(state.active, false) : null,
    history:decodeWorkoutHistory(state.history),
  };
}

function loadWorkoutState(value) {
  const state = decodeWorkoutState(value);
  activeWorkout = state.active;
  workoutHistory = state.history;
}

function showWorkoutStatus(message) {
  workoutStatus.textContent = message;
  workoutStatus.hidden = !message;
}

try {
  const value = localStorage.getItem(workoutKey);
  if (value) loadWorkoutState(value);
} catch {
  showWorkoutStatus('Rozpracovaný tréning sa nepodarilo načítať.');
}

function sameRunningWorkout(left, right) {
  return left && right && left.id === right.id && left.running && right.running &&
    left.running.exercise === right.running.exercise && left.running.startedAt === right.running.startedAt;
}

function persistWorkout(skipSetSync = false) {
  try {
    let sync = null;
    if (!skipSetSync && activeWorkout?.running) {
      const current = localStorage.getItem(workoutKey);
      if (current) {
        try {
          const remote = decodeWorkoutState(current);
          if (sameRunningWorkout(activeWorkout, remote.active)) {
            sync = syncOpenSetDraft(activeWorkout.running, remote.active.running);
            if (sync.rows) activeWorkout.running.draftRows = sync.rows;
          }
        } catch { /* Replace corrupt or outdated state with the valid in-memory workout. */ }
      }
    }
    localStorage.setItem(workoutKey, JSON.stringify({active:activeWorkout, history:workoutHistory}));
    if (sync?.externalChanged) advanceSetFormBaseline();
    else markSetFormSaved();
    return true;
  } catch {
    showWorkoutStatus('Prehliadač nepovolil trvalé uloženie tréningu. Pred zatvorením tréning ukonči a stiahni zálohu v Denníku.');
    return false;
  }
}

function mergeWorkoutHistory(incoming) {
  const combined = new Map(workoutHistory.map(workout => [workout.id, workout]));
  for (const workout of incoming) {
    const existing = combined.get(workout.id);
    const setCount = item => item.exercises.reduce((total, block) => total + block.sets.length, 0);
    if (!existing || setCount(workout) > setCount(existing)) combined.set(workout.id, workout);
  }
  workoutHistory = Array.from(combined.values())
    .sort((a, b) => b.finishedAt - a.finishedAt);
  const stored = persistWorkout();
  renderWorkout();
  return stored;
}

function formatDuration(milliseconds) {
  const elapsed = Math.floor(Math.max(milliseconds, 0) / 1000);
  const hours = Math.floor(elapsed / 3600);
  const minutes = String(Math.floor(elapsed / 60) % 60).padStart(2, '0');
  const seconds = String(elapsed % 60).padStart(2, '0');
  return (hours ? hours + ':' : '') + minutes + ':' + seconds;
}

function roleCounts(exercises) {
  const counts = new Map();
  for (const block of exercises) {
    const card = cards.get(block.exercise);
    for (const role of ['main','secondary']) {
      for (const muscle of card.dataset[role].split(' ').filter(Boolean)) {
        if (!counts.has(muscle)) counts.set(muscle, {main:0, secondary:0});
        counts.get(muscle)[role]++;
      }
    }
  }
  return counts;
}

function renderWorkoutOverview(workout, roles) {
  const list = document.getElementById('workout-exercises');
  const summary = document.getElementById('workout-muscles');
  list.replaceChildren();
  summary.replaceChildren();
  if (!workout?.exercises.length) {
    document.getElementById('workout-overview').hidden = true;
    return;
  }
  document.getElementById('workout-overview').hidden = false;
  document.getElementById('workout-overview-title').textContent = workout.finishedAt
    ? 'Odcvičené cviky · ' + displayDate(today(new Date(workout.startedAt)))
    : 'Odcvičené v tomto tréningu';
  for (const block of workout.exercises) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = '#' + block.exercise;
    link.textContent = exerciseNames.get(block.exercise);
    const time = document.createElement('div');
    time.className = 'work-time';
    time.textContent = workTime.format(block.startedAt) + ' – ' + workTime.format(block.finishedAt) +
      ' · ' + formatDuration(block.finishedAt - block.startedAt);
    item.append(link, time);
    if (block.sets.length) {
      const sets = document.createElement('div');
      sets.className = 'saved-set-summary';
      sets.textContent = block.sets.map((set, index) => (index + 1) + '. ' + formatSet(set, block.exercise)).join(' | ');
      item.append(sets);
    }
    list.append(item);
  }
  const counts = Array.from(roles)
    .sort(([idA, a], [idB, b]) => b.main - a.main || b.secondary - a.secondary ||
      muscles[idA].localeCompare(muscles[idB], 'sk'));
  for (const [id, count] of counts) {
    const row = document.createElement('div');
    row.className = 'muscle-line';
    const name = document.createElement('strong');
    name.textContent = muscles[id];
    const details = document.createElement('span');
    details.textContent = count.main + '× hlavné · ' + count.secondary + '× pomocné';
    row.append(name, details);
    summary.append(row);
  }
}

function updateClock() {
  const running = activeWorkout?.running;
  if (!running) return;
  const elapsed = formatDuration(Date.now() - running.startedAt);
  document.querySelector('.workout-clock').textContent = elapsed;
  cards.get(running.exercise).querySelector('.exercise-clock').textContent = elapsed;
}

function renderWorkout() {
  const running = activeWorkout?.running;
  if (activeWorkout) finishedWorkoutLink.hidden = true;
  const options = document.getElementById('workout-exercise-options');
  document.getElementById('workout-picker').hidden = Boolean(running);
  const planReadyToFinish = Boolean(activeWorkout?.plan && !running &&
    activeWorkout.plan.items.every(item => activeWorkout.exercises.some(block => block.exercise === item.exercise)));
  document.getElementById('start-picked').classList.toggle('save', !activeWorkout?.plan);
  const finish = document.getElementById('finish-workout');
  finish.hidden = !activeWorkout;
  finish.classList.toggle('save', planReadyToFinish);
  document.getElementById('workout-active').hidden = !running;
  if (running) {
    const link = document.getElementById('workout-active-link');
    link.href = '#' + running.exercise;
    document.getElementById('workout-active-name').textContent = exerciseNames.get(running.exercise);
  }
  for (const [id, card] of cards) {
    const isRunning = id === running?.exercise;
    card.toggleAttribute('data-running', isRunning);
    const start = card.querySelector('.start-exercise');
    start.hidden = isRunning;
    start.textContent = running && !isRunning ? 'Prejsť na tento cvik' : 'Začať cvik';
    const feedback = card.querySelector('.exercise-feedback');
    if (running && !isRunning) {
      feedback.dataset.switch = 'true';
      exerciseFeedback(id, 'Teraz cvičíš ' + exerciseNames.get(running.exercise) +
        '. Prázdny cvik sa pri prechode nezapočíta.');
    } else if (feedback.dataset.switch) {
      delete feedback.dataset.switch;
      exerciseFeedback(id, '');
    }
    card.querySelector('.active-exercise-cue').hidden = !isRunning;
    card.querySelector('.exercise-options-slot').hidden = !isRunning;
    card.querySelector('.discard-exercise').hidden = !isRunning || Boolean(running.sets.length);
    card.querySelector('.exercise-clock').hidden = !isRunning;
    card.querySelector('.exercise-dose').hidden = isRunning;
    card.querySelector('.track').hidden = isRunning;
  }
  const logHost = running ? cards.get(running.exercise).querySelector('.set-log-slot') : setPanelParking;
  if (inlineSetPanel.parentElement !== logHost) logHost.append(inlineSetPanel);
  const optionsHost = running ? cards.get(running.exercise).querySelector('.exercise-options-menu') : setPanelParking;
  if (options.parentElement !== optionsHost) {
    optionsHost.append(options);
    if (running) optionsHost.open = false;
  }
  const archiveField = document.getElementById('workout-archive-field');
  archiveField.hidden = Boolean(activeWorkout) || !workoutHistory.length;
  let displayed = activeWorkout;
  if (!archiveField.hidden) {
    workoutArchive.replaceChildren();
    displayed = workoutHistory.find(workout => workout.id === selectedArchive) ?? workoutHistory[0];
    for (const workout of workoutHistory) {
      const option = document.createElement('option');
      option.value = workout.id;
      option.textContent = displayDate(today(new Date(workout.startedAt))) +
        ' · ' + workTime.format(workout.startedAt) +
        (workout.plan ? ' · ' + workout.plan.name : ' · cviky ' + workout.exercises.length);
      option.selected = workout.id === displayed.id;
      workoutArchive.append(option);
    }
  }
  const roles = roleCounts(displayed?.exercises ?? []);
  renderWorkoutOverview(displayed, roles);
  renderCoverage(displayed, roles, running);
  renderPlanExecution(activeWorkout);
  refreshHistoryChoices();
  renderSetLog(running);
  const previous = activeWorkout?.exercises.at(-1);
  const receipt = document.getElementById('previous-block');
  receipt.hidden = !running || !previous;
  if (!receipt.hidden) {
    receipt.querySelector('span').textContent = exerciseNames.get(previous.exercise).split(' (')[0] +
      (previous.sets.length ? ' · ' + (previous.sets.length === 1 ? formatSet(previous.sets[0], previous.exercise)
        : 'počet sérií ' + previous.sets.length) : ' · bez sérií');
    receipt.querySelector('button').hidden = !previous.sets.length;
  }
  const repeat = document.getElementById('repeat-exercise');
  repeat.hidden = !previous || Boolean(activeWorkout?.plan);
  if (!repeat.hidden) repeat.textContent = 'Zopakovať ' + exerciseNames.get(previous.exercise).split(' (')[0];
  document.getElementById('finish-running').textContent = hasNextAfter(running)
    ? 'Uložiť a pokračovať' : activeWorkout?.plan ? 'Uložiť série a ukončiť cvik' : 'Uložiť a vybrať ďalší cvik';
  document.dispatchEvent(new Event('exehel:workout'));
  if (running && timerId === null) timerId = setInterval(updateClock, 1000);
  if (!running && timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
  updateClock();
}

function newWorkout(startedAt, plan = null) {
  const id = startedAt + '-' + Math.random().toString(36).slice(2);
  return {id, startedAt, running:null, exercises:[], plan};
}

function hasNextAfter(running) {
  if (!running || !activeWorkout?.plan) return false;
  return activeWorkout.plan.items.some(item => item.exercise !== running.exercise &&
    !activeWorkout.deferred?.includes(item.exercise) &&
    !activeWorkout.exercises.some(block => block.exercise === item.exercise));
}

function exerciseFeedback(id, message) {
  const feedback = cards.get(id).querySelector('.exercise-feedback');
  feedback.hidden = !message;
  feedback.textContent = message;
}

function beginExercise(id) {
  if (activeWorkout?.running) {
    exerciseFeedback(id, 'Vráť sa cez K cviku a dokonči rozpracovaný zápis.');
    return;
  }
  const now = Date.now();
  activeWorkout ??= newWorkout(now);
  activeWorkout.running = {exercise:id, startedAt:now, sets:[]};
  if (activeWorkout.deferred) activeWorkout.deferred = activeWorkout.deferred.filter(item => item !== id);
  workoutPick.value = '';
  cards.get(id).querySelector('.set-log-result').hidden = true;
  showWorkoutStatus('');
  exerciseFeedback(id, '');
  persistWorkout();
  renderWorkout();
  if (location.hash !== '#' + id) location.hash = id;
}

function hasSetInput() {
  return readSetDraft().some(row => row.amount.trim() || row.weight.trim());
}

function deferCurrent() {
  const id = activeWorkout.running.exercise;
  if (activeWorkout.plan?.items.some(item => item.exercise === id)) {
    activeWorkout.deferred = [...new Set([...(activeWorkout.deferred ?? []), id])];
  }
  finishExercise(id, false);
}

function requestExercise(id) {
  const running = activeWorkout?.running;
  if (running) {
    if (running.exercise === id) return;
    if (hasSetInput() || running.sets.length) {
      const dialog = document.getElementById('switch-exercise');
      dialog.querySelector('p').textContent = 'Uložiť ' + exerciseNames.get(running.exercise) +
        ' a začať ' + exerciseNames.get(id) + '?';
      document.getElementById('return-to-sets').onclick = () => {
        dialog.close();
        if (activeWorkout?.running === running) location.hash = running.exercise + '-log';
      };
      dialog.querySelector('.save').onclick = () => {
        dialog.close();
        if (activeWorkout?.running !== running) return;
        if (hasSetInput() && finishExercise(running.exercise, true)) {
          requestExercise(id);
          if (!activeWorkout.running) location.hash = 'teraz';
        } else openInvalidSet(running.exercise);
      };
      dialog.showModal();
      return;
    }
    deferCurrent();
  }
  const counts = roleCounts(activeWorkout?.exercises ?? []);
  const overlaps = cards.get(id).dataset.main.split(' ')
    .filter(muscle => (counts.get(muscle)?.main ?? 0) >= overlapThreshold);
  if (!overlaps.length) {
    beginExercise(id);
    return;
  }
  candidateId = id;
  warning.returnValue = '';
  document.getElementById('overlap-exercise').textContent =
    'Cvik „' + exerciseNames.get(id) + '“ opäť zapojí tieto svaly ako hlavné.';
  const list = document.getElementById('overlap-list');
  list.replaceChildren();
  for (const muscle of overlaps) {
    const item = document.createElement('li');
    item.textContent = muscles[muscle] + ' · doteraz ' + counts.get(muscle).main + '× ako hlavný sval';
    list.append(item);
  }
  warning.showModal();
}

function finishExercise(id, completed, {endWorkout = false} = {}) {
  const running = activeWorkout?.running;
  if (!running || running.exercise !== id) return;
  if (!completed && running.sets.length && !endWorkout) return;
  if (completed && !savePendingSet(running)) {
    exerciseFeedback(id, 'Dokonči alebo uprav rozpísanú sériu nižšie v karte.');
    return;
  }
  activeWorkout.running = null;
  if (completed) {
    const finishedAt = Math.max(Date.now(), running.startedAt);
    activeWorkout.exercises.push({
      exercise:id, startedAt:running.startedAt, finishedAt, sets:running.sets,
    });
    const card = cards.get(id);
    const date = today(new Date(finishedAt));
    const oldEntry = entries[id];
    if (!oldEntry || oldEntry.date < date || (oldEntry.date === date && oldEntry.savedAt <= finishedAt)) {
      const noteInput = card.querySelector('.exercise-note');
      const note = card.querySelector('.edit-date').hidden ? noteInput.value.trim() : '';
      entries[id] = {date, note, savedAt:finishedAt};
      if (note) noteInput.value = '';
      persist();
      renderJournal();
    }
    exerciseFeedback(id, 'Odcvičené · ' + formatDuration(finishedAt - running.startedAt));
    const result = card.querySelector('.set-log-result');
    result.querySelector('p').textContent = running.sets.length
      ? 'Cvik ukončený. Zapísané série · ' + running.sets.length + '.'
      : 'Cvik ukončený.';
    result.hidden = false;
  } else {
    exerciseFeedback(id, 'Cvik zrušený.');
  }
  showWorkoutStatus('');
  if (endWorkout) archiveActiveWorkout();
  else {
    persistWorkout();
    renderWorkout();
  }
  return true;
}

warning.addEventListener('close', () => {
  if (warning.returnValue === 'continue' && candidateId) beginExercise(candidateId);
  candidateId = null;
});
for (const [id, card] of cards) {
  card.querySelector('.start-exercise').addEventListener('click', () => requestExercise(id));
  card.querySelector('.discard-exercise').addEventListener('click', () => {
    if (activeWorkout?.running?.exercise !== id || hasSetInput()) return;
    deferCurrent();
    showWorkoutStatus('Cvik zrušený. Vyber ďalší cvik.');
    location.hash = 'teraz';
  });
}

for (const group of groups) {
  const options = document.createElement('optgroup');
  options.label = group.dataset.group;
  for (const card of group.querySelectorAll('.card')) {
    const option = document.createElement('option');
    option.value = card.id;
    option.textContent = exerciseNames.get(card.id);
    options.append(option);
  }
  workoutPick.append(options);
}
document.getElementById('start-picked').addEventListener('click', () => {
  if (workoutPick.value) requestExercise(workoutPick.value);
  else {
    workoutPick.setAttribute('aria-invalid', 'true');
    workoutPick.setAttribute('aria-describedby', 'workout-pick-error');
    document.getElementById('workout-pick-error').hidden = false;
    workoutPick.focus();
  }
});
workoutPick.addEventListener('change', () => {
  workoutPick.removeAttribute('aria-invalid');
  workoutPick.removeAttribute('aria-describedby');
  document.getElementById('workout-pick-error').hidden = true;
});
document.getElementById('repeat-exercise').addEventListener('click', () => {
  const last = activeWorkout?.exercises.at(-1);
  if (last && !activeWorkout.running) requestExercise(last.exercise);
});
const emptyExercise = document.getElementById('empty-exercise');
document.getElementById('return-empty').onclick = () => emptyExercise.close();
document.getElementById('finish-running').addEventListener('click', () => {
  const running = activeWorkout?.running;
  if (!running) return;
  if (hasSetInput()) return completeCurrent(running);
  const planned = activeWorkout.plan?.items.some(item => item.exercise === running.exercise);
  document.getElementById('empty-description').textContent = exerciseNames.get(running.exercise) +
    ' sa započíta do mapy a denníka iba po označení za odcvičený.';
  const skip = document.getElementById('skip-empty');
  skip.textContent = planned ? 'Odložiť na neskôr' : 'Vybrať iný cvik';
  skip.onclick = () => {
    emptyExercise.close();
    if (activeWorkout?.running !== running || hasSetInput()) return;
    deferCurrent();
    if (planned && nextPlanItem(activeWorkout)) startNextPlanExercise();
    if (!activeWorkout.running) location.hash = 'teraz';
  };
  document.getElementById('credit-empty').onclick = () => {
    emptyExercise.close();
    if (activeWorkout?.running === running) completeCurrent(running);
  };
  emptyExercise.showModal();
});

function completeCurrent(running) {
  const advance = hasNextAfter(running);
  if (finishExercise(running?.exercise, true)) {
    if (advance) {
      startNextPlanExercise();
      if (!activeWorkout.running) location.hash = 'teraz';
    }
    else {
      if (workoutStatus.hidden) showWorkoutStatus('Cvik uložený.');
      location.hash = 'teraz';
    }
  }
}
function archiveActiveWorkout() {
  if (!activeWorkout) return;
  const {id, startedAt, exercises, plan} = activeWorkout;
  activeWorkout = null;
  selectedArchive = id;
  const count = exercises.reduce((sum, block) => sum + block.sets.length, 0);
  const exerciseLabel = exercises.length === 1 ? 'cvik' : exercises.length < 5 ? 'cviky' : 'cvikov';
  const setLabel = count === 1 ? 'séria' : count >= 2 && count <= 4 ? 'série' : 'sérií';
  showWorkoutStatus(exercises.length ? 'Tréning ukončený. ' + exercises.length + ' ' + exerciseLabel + ', ' + count + ' ' + setLabel + '.' :
    'Tréning ukončený bez cvikov.');
  if (exercises.length) {
    const finishedAt = Math.max(Date.now(), exercises.at(-1).finishedAt);
    mergeWorkoutHistory([{id, startedAt, exercises, finishedAt, plan}]);
    finishedWorkoutLink.dataset.workout = id;
    finishedWorkoutLink.hidden = false;
  } else {
    persistWorkout();
    renderWorkout();
  }
  if (location.hash !== '#teraz') location.hash = 'teraz';
}

function requestWorkoutFinish() {
  if (!activeWorkout) return;
  const running = activeWorkout.running;
  if (!running) {
    archiveActiveWorkout();
    return;
  }
  finishRequest = {workout:activeWorkout.id, exercise:running.exercise, startedAt:running.startedAt};
  document.getElementById('finish-workout-description').textContent =
    'Rozpracovaný cvik: ' + exerciseNames.get(running.exercise) + '. Už ukončené cviky zostanú v tréningu.';
  const filled = hasSetInput();
  const save = finishWorkoutDialog.querySelector('[value=save]');
  const discard = finishWorkoutDialog.querySelector('[value=discard]');
  save.textContent = filled ? 'Uložiť cvik a ukončiť' : 'Započítať bez sérií a ukončiť';
  save.classList.toggle('save', filled);
  discard.classList.toggle('save', !filled);
  discard.classList.toggle('danger', filled);
  finishWorkoutDialog.showModal();
}

function openInvalidSet(exercise) {
  const invalid = setForm.querySelector('[aria-invalid=true]');
  const target = '#' + exercise + '-log';
  if (location.hash === target) invalid?.focus();
  else {
    window.addEventListener('hashchange', () => invalid?.focus(), {once:true});
    location.hash = target;
  }
}

document.getElementById('finish-workout').addEventListener('click', requestWorkoutFinish);
document.getElementById('finish-workout-from-exercise').addEventListener('click', requestWorkoutFinish);
finishWorkoutDialog.addEventListener('cancel', () => { finishRequest = null; });
finishWorkoutDialog.querySelector('form').addEventListener('submit', event => {
  event.preventDefault();
  const request = finishRequest;
  finishRequest = null;
  const action = event.submitter?.value;
  finishWorkoutDialog.close(action);
  const running = activeWorkout?.running;
  if (!request || !running || request.workout !== activeWorkout.id || request.exercise !== running.exercise ||
      request.startedAt !== running.startedAt || !['save','discard'].includes(action)) return;
  if (!finishExercise(running.exercise, action === 'save', {endWorkout:true}) && action === 'save') {
    openInvalidSet(running.exercise);
  }
});
workoutArchive.addEventListener('change', () => {
  selectedArchive = workoutArchive.value;
  renderWorkout();
});
window.addEventListener('storage', event => {
  if (event.key !== workoutKey || !event.newValue) return;
  try {
    const newest = localStorage.getItem(workoutKey) ?? event.newValue;
    const state = decodeWorkoutState(newest);
    let sync = null;
    if (sameRunningWorkout(activeWorkout, state.active)) {
      sync = syncOpenSetDraft(activeWorkout.running, state.active.running);
      if (sync.rows) state.active.running.draftRows = sync.rows;
    }
    loadWorkoutState(JSON.stringify(state));
    renderWorkout();
    if (sync?.needsPersist) persistWorkout(true);
    if (sync?.externalChanged) advanceSetFormBaseline();
  } catch {
    showWorkoutStatus('Zmeny tréningu z druhého okna sa nepodarilo načítať.');
  }
});
renderWorkout();
