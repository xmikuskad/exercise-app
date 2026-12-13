const historyWorkouts = document.getElementById('history-workouts');
const historyWorkoutDetail = document.getElementById('history-workout-detail');
const templateButton = document.getElementById('save-workout-template');
const templateStatus = document.getElementById('workout-template-status');
const performancePick = document.getElementById('performance-exercise');
let viewedWorkoutId = null;
let renderedWorkoutHistory = null;
let savedHistoryTemplate = null;
let historyEditWorkoutId = null;
let historyEditNotice = null;

function renderHistorySetEditor(workout, live = false) {
  const form = document.createElement('form');
  form.id = live ? 'live-set-edit-form' : 'history-set-edit-form';
  form.noValidate = true;
  for (const block of workout.exercises) {
    const group = document.createElement('fieldset');
    group.className = 'history-edit-exercise';
    const title = document.createElement('legend');
    title.append(live ? exerciseNames.get(block.exercise) : exerciseLink(block.exercise));
    group.append(title);
    if (!block.sets.length) {
      const empty = document.createElement('p');
      empty.className = 'subtle';
      empty.textContent = 'Bez rozpísaných sérií';
      group.append(empty);
    }
    block.sets.forEach((set, index) => {
      const row = document.createElement('div');
      row.className = 'history-set-edit-row';
      row.dataset.exercise = block.exercise;
      const number = document.createElement('strong');
      number.textContent = 'Séria ' + (index + 1);
      const amountLabel = document.createElement('label');
      amountLabel.className = 'field';
      amountLabel.textContent = cards.get(block.exercise).dataset.setUnit === 'seconds' ? 'Výdrž (sekundy)' : 'Opakovania';
      const amount = document.createElement('input');
      amount.className = 'history-set-amount';
      amount.inputMode = 'numeric';
      amount.autocomplete = 'off';
      amount.value = set.amount;
      attachSetFieldError(amount, amountLabel, form.id + '-amount-error-' + form.children.length + '-' + index);
      const weightLabel = document.createElement('label');
      weightLabel.className = 'field';
      weightLabel.hidden = cards.get(block.exercise).dataset.equipmentKind === 'band' && set.weight == null;
      weightLabel.textContent = 'Váha (kg)';
      const weight = document.createElement('input');
      weight.className = 'history-set-weight';
      weight.inputMode = 'decimal';
      weight.autocomplete = 'off';
      weight.value = set.weight === null ? '' : String(set.weight).replace('.', ',');
      attachSetFieldError(weight, weightLabel, form.id + '-weight-error-' + form.children.length + '-' + index);
      row.append(number, amountLabel, weightLabel);
      if (cards.get(block.exercise).dataset.perSide === 'yes') {
        const sideLabel = document.createElement('label');
        sideLabel.className = 'field history-set-side';
        sideLabel.textContent = 'Strana';
        const side = document.createElement('select');
        side.className = 'history-set-side-select';
        for (const [key, label] of Object.entries(sideNames)) side.add(new Option(label, key));
        side.value = set.side;
        sideLabel.append(side);
        row.append(sideLabel);
      }
      group.append(row);
    });
    form.append(group);
  }
  const status = document.createElement('p');
  status.id = live ? 'live-edit-status' : 'history-set-edit-status';
  status.className = 'subtle';
  status.setAttribute('role', 'status');
  const actions = document.createElement('div');
  actions.className = 'tools history-edit-actions';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Zrušiť';
  cancel.addEventListener('click', () => {
    if (live) return document.getElementById('edit-block').close();
    historyEditWorkoutId = null;
    historyEditNotice = '';
    renderHistoryWorkoutDetail();
    document.getElementById('edit-history-sets')?.focus();
  });
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'save';
  save.textContent = 'Uložiť zmeny';
  actions.append(cancel, save);
  form.append(status, actions);
  form.addEventListener('submit', event => {
    event.preventDefault();
    saveHistoryWorkoutEdits(workout, form, status, live);
  });
  form.addEventListener('input', event => {
    if (event.target.hasAttribute('aria-invalid')) markSetField(event.target, '');
  });
  form.querySelector('input')?.focus();
  return form;
}

const editBlockDialog = document.getElementById('edit-block');
document.querySelector('#previous-block button').onclick = () => {
  editBlockDialog.querySelector('form')?.remove();
  editBlockDialog.append(renderHistorySetEditor({exercises:[activeWorkout.exercises.at(-1)]}, true));
  editBlockDialog.showModal();
};

function saveHistoryWorkoutEdits(workout, form, status, live) {
  const editedBlocks = [];
  for (const [index, block] of workout.exercises.entries()) {
    const rows = form.children[index].querySelectorAll('.history-set-edit-row');
    if (!block.sets.length) {
      editedBlocks.push(block);
      continue;
    }
    const sets = [];
    for (const row of rows) {
      const amountInput = row.querySelector('.history-set-amount');
      const weightInput = row.querySelector('.history-set-weight');
      const amountText = amountInput.value.trim();
      const weightText = weightInput.value.trim();
      const amount = Number(amountText);
      const weight = weightText ? Number(weightText.replace(',', '.')) : null;
      markSetField(amountInput, '');
      markSetField(weightInput, '');
      if (!/^\d+$/.test(amountText) || !validSetAmount(amount)) {
        const unit = cards.get(block.exercise).dataset.setUnit === 'seconds' ? 'sekundy' : 'opakovania';
        markSetField(amountInput, 'Zadaj celé ' + unit + ' od 1 do 3600.');
        return;
      }
      if ((weightText && !/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(weightText)) || !validSetWeight(weight)) {
        markSetField(weightInput, 'Zadaj váhu od 0 do 1000 kg.');
        return;
      }
      sets.push({amount, weight, side:row.querySelector('.history-set-side-select')?.value ?? null});
    }
    try {
      editedBlocks.push({...block, sets:decodeWorkoutSets(sets, block.exercise)});
    } catch {
      status.textContent = 'Skontroluj stranu zapísanú v sérii.';
      rows[0]?.querySelector('.history-set-side-select')?.focus();
      return;
    }
  }
  if (live) {
    const original = workout.exercises[0];
    if (activeWorkout?.exercises.at(-1) !== original) {
      status.textContent = 'Tréning sa zmenil. Zatvor okno a otvor opravu znova.';
      return;
    }
    const index = activeWorkout.exercises.length - 1;
    activeWorkout.exercises[index] = editedBlocks[0];
    if (!persistWorkout()) {
      activeWorkout.exercises[index] = original;
      status.textContent = 'Zmeny sa nepodarilo uložiť.';
      return;
    }
    editBlockDialog.close();
    renderWorkout();
    return;
  }
  let editedWorkout;
  try {
    editedWorkout = decodeWorkout({...workout, exercises:editedBlocks}, true);
  } catch {
    status.textContent = 'Zmeny neprešli kontrolou. Skontroluj zadané hodnoty.';
    return;
  }
  const previousHistory = workoutHistory;
  workoutHistory = workoutHistory.map(item => item.id === workout.id ? editedWorkout : item);
  if (!persistWorkout()) {
    workoutHistory = previousHistory;
    status.textContent = 'Zmeny sa nepodarilo uložiť. Pôvodný záznam zostal zachovaný.';
    renderWorkout();
    return;
  }
  historyEditWorkoutId = null;
  historyEditNotice = {workoutId:workout.id, message:'Opravené série sú uložené.'};
  renderedWorkoutHistory = null;
  renderWorkout();
  document.getElementById('edit-history-sets')?.focus();
}

function renderHistoryWorkoutDetail() {
  const workout = workoutHistory.find(workout => workout.id === viewedWorkoutId) ?? workoutHistory[0];
  historyWorkoutDetail.replaceChildren();
  templateStatus.replaceChildren();
  templateButton.hidden = !workout;
  templateButton.disabled = savedHistoryTemplate === workout?.id;
  document.getElementById('history-workout-title').textContent = workout?.plan?.name ?? 'Ukončený tréning';
  if (!workout) {
    historyWorkoutDetail.textContent = 'Po ukončení prvého tréningu tu uvidíš jeho cviky a série.';
    return;
  }
  viewedWorkoutId = workout.id;
  const date = document.createElement('p');
  date.textContent = displayDate(today(new Date(workout.startedAt)));
  const list = document.createElement('ol');
  list.className = 'work-items';
  const hasSets = workout.exercises.some(block => block.sets.length);
  const editing = historyEditWorkoutId === workout.id;
  if (hasSets && !editing) {
    const actions = document.createElement('div');
    actions.className = 'tools history-edit-actions';
    const edit = document.createElement('button');
    edit.id = 'edit-history-sets';
    edit.type = 'button';
    edit.textContent = 'Upraviť série';
    edit.addEventListener('click', () => {
      historyEditWorkoutId = workout.id;
      historyEditNotice = '';
      renderHistoryWorkoutDetail();
    });
    actions.append(edit);
    historyWorkoutDetail.append(date, actions);
  } else {
    historyWorkoutDetail.append(date);
  }
  if (historyEditNotice?.workoutId === workout.id && !editing) {
    const notice = document.createElement('p');
    notice.className = 'subtle';
    notice.setAttribute('role', 'status');
    notice.textContent = historyEditNotice.message;
    historyWorkoutDetail.append(notice);
  }
  if (editing) {
    historyWorkoutDetail.append(renderHistorySetEditor(workout));
    return;
  }
  for (const block of workout.exercises) {
    const row = document.createElement('li');
    const values = document.createElement('p');
    values.className = 'subtle';
    values.textContent = block.sets.map(set => formatSet(set, block.exercise)).join(' · ') || 'Bez rozpísaných sérií';
    row.append(exerciseLink(block.exercise), values);
    list.append(row);
  }
  historyWorkoutDetail.append(list);
}

templateButton.addEventListener('click', () => {
  const workout = workoutHistory.find(workout => workout.id === viewedWorkoutId);
  if (!workout) return;
  const seriesByExercise = new Map();
  for (const block of workout.exercises) {
    seriesByExercise.set(block.exercise, (seriesByExercise.get(block.exercise) ?? 0) + block.sets.length);
  }
  const plan = decodePlan({
    id:planIdentity(),
    name:((workout.plan?.name ?? 'Tréning ' + displayDate(today(new Date(workout.startedAt)))) + ' · šablóna').slice(0, 70),
    updatedAt:Date.now(),
    items:Array.from(seriesByExercise, ([id, series]) => {
      const planned = workout.plan?.items.find(item => item.exercise === id);
      return {...defaultPlanItem(id), ...planned, sets:Math.min(12, series || planned?.sets || 1)};
    }),
  });
  if (!storePlan(plan)) {
    templateStatus.textContent = 'Prehliadač nepovolil uloženie šablóny.';
    return;
  }
  savedHistoryTemplate = workout.id;
  templateButton.disabled = true;
  const edit = document.createElement('a');
  edit.href = '#plan-editor-title';
  edit.textContent = 'Otvoriť šablónu v Plánoch';
  edit.addEventListener('click', () => openDraft(plan));
  templateStatus.append('Šablóna uložená. ', edit);
});

function renderPerformance() {
  const caption = document.getElementById('performance-caption');
  const list = document.getElementById('performance-data');
  list.replaceChildren();
  const id = performancePick.value;
  document.getElementById('performance-list-title').hidden = !id;
  if (!id) {
    renderPeriodComparison('', []);
    caption.textContent = 'Vývoj uvidíš po zapísaní sérií a ukončení tréningu.';
    return;
  }
  const readings = workoutHistory.flatMap(workout => {
    const sets = workout.exercises.filter(block => block.exercise === id).flatMap(block => block.sets);
    return sets.length ? [{date:workout.startedAt, sets}] : [];
  });
  renderPeriodComparison(id, readings);
  const recent = readings.slice(0, 12).reverse();
  const seconds = cards.get(id).dataset.setUnit === 'seconds';
  const hasWeight = !seconds && recent.some(({sets}) => sets.some(set => set.weight !== null));
  const unit = seconds ? 's' : hasWeight ? 'kg' : 'opak.';
  const assistance = hasWeight && cards.get(id).dataset.loadBasis === 'assistance';
  caption.textContent = hasWeight
    ? assistance ? 'Najnižšia zapísaná dopomoc v návšteve. Pri rovnakom stroji porovnávaj aj opakovania.'
      : 'Najvyššia zapísaná váha v návšteve. Porovnávaj pri rovnakom vybavení a spolu s opakovaniami.'
    : seconds ? 'Najdlhšia zapísaná výdrž v návšteve.' : 'Najviac zapísaných opakovaní v jednej sérii.';
  const metric = sets => hasWeight
    ? (assistance ? sets.filter(set => set.weight !== null).reduce((min, set) => Math.min(min, set.weight), Infinity)
      : Math.max(...sets.map(set => set.weight ?? -1)))
    : Math.max(...sets.map(set => set.amount));
  const metrics = recent.map(({sets}) => metric(sets));
  const upper = Math.max(1, ...metrics.filter(Number.isFinite));
  const numbers = new Intl.NumberFormat('sk-SK', {maximumFractionDigits:2});
  recent.forEach(({date, sets}, index) => {
    const row = document.createElement('li');
    const header = document.createElement('div');
    const time = document.createElement('span');
    const amount = document.createElement('strong');
    const values = document.createElement('small');
    const value = metrics[index];
    time.textContent = displayDate(today(new Date(date)));
    amount.textContent = Number.isFinite(value) && value >= 0 ? numbers.format(value) + ' ' + unit : 'Bez uvedenej váhy';
    header.append(time, amount);
    row.append(header);
    if (Number.isFinite(value) && value >= 0) {
      const bar = document.createElement('progress');
      bar.max = upper;
      bar.value = value;
      bar.setAttribute('aria-hidden', 'true');
      row.append(bar);
    }
    values.textContent = sets.map(set => formatSet(set, id)).join(' · ');
    row.append(values);
    list.append(row);
  });
}

function refreshWorkoutInsights() {
  if (renderedWorkoutHistory === workoutHistory) return;
  renderedWorkoutHistory = workoutHistory;
  const list = document.createElement('ul');
  list.className = 'history-workout-list';
  for (const workout of workoutHistory) {
    const row = document.createElement('li');
    const button = document.createElement('a');
    const details = document.createElement('small');
    button.href = '#historia-trening';
    button.className = 'history-workout';
    button.textContent = workout.plan?.name ?? 'Voľný tréning';
    details.textContent = displayDate(today(new Date(workout.startedAt))) + ' · ' + workTime.format(workout.startedAt).slice(0, -3);
    button.append(details);
    button.addEventListener('click', () => {
      viewedWorkoutId = workout.id;
      renderHistoryWorkoutDetail();
    });
    row.append(button);
    list.append(row);
  }
  const empty = document.createElement('div');
  const message = document.createElement('p');
  message.textContent = 'Zatiaľ nemáš ukončený tréning.';
  const next = document.createElement('a');
  next.className = 'action-link save';
  next.href = '#teraz';
  next.textContent = activeWorkout ? 'Pokračovať v tréningu' : 'Prejsť na Dnes';
  empty.append(message, next);
  historyWorkouts.replaceChildren(workoutHistory.length ? list : empty);
  renderHistoryWorkoutDetail();
  const selected = performancePick.value;
  const logged = new Set(workoutHistory.flatMap(workout => workout.exercises.filter(block => block.sets.length).map(block => block.exercise)));
  performancePick.replaceChildren(new Option(logged.size ? 'Vyber cvik' : 'Zatiaľ bez sérií', ''));
  performancePick.disabled = !logged.size;
  for (const id of logged) performancePick.add(new Option(exerciseNames.get(id), id));
  performancePick.value = logged.has(selected) ? selected : logged.values().next().value ?? '';
  renderPerformance();
}

document.getElementById('finished-workout-link').addEventListener('click', event => {
  viewedWorkoutId = event.currentTarget.dataset.workout;
  renderHistoryWorkoutDetail();
});
performancePick.addEventListener('change', renderPerformance);
document.addEventListener('exehel:workout', refreshWorkoutInsights);
refreshWorkoutInsights();
