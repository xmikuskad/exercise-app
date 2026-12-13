const equipmentNames = {
  floor:'Podlaha / podložka',
  support:'Lavička / pevná opora',
  dumbbells:'Jednoručky',
  band:'Odporová guma',
  cable:'Kladka',
  machine:'Stroj',
};
const substitutionDialog = document.getElementById('exercise-substitutions');
const substitutionList = document.getElementById('substitution-choices');
const substitutionStatus = document.getElementById('substitution-status');
let substitutionTarget = null;

function equipmentFilter() {
  const label = document.createElement('label');
  label.className = 'field';
  label.textContent = 'Dostupné vybavenie';
  const select = document.createElement('select');
  select.add(new Option('Všetko vybavenie', ''));
  for (const [kind, name] of Object.entries(equipmentNames)) select.add(new Option(name, kind));
  label.append(select);
  return {label, select};
}

const pickEquipment = equipmentFilter();
const pickGroup = document.getElementById('pick-group');
const pickFilters = document.getElementById('pick-filters');
pickFilters.append(pickEquipment.label);
const pickGroups = [...workoutPick.querySelectorAll('optgroup')].map(group => group.cloneNode(true));
function matchesPick(id, groupId, equipment) {
  return (!equipment || cards.get(id).dataset.equipmentKind === equipment) &&
    (!groupId || cards.get(id).parentElement.id === groupId);
}
function filterWorkoutPick() {
  workoutPick.replaceChildren(new Option('Vyber cvik', ''));
  for (const original of pickGroups) {
    const group = original.cloneNode(true);
    for (const option of [...group.children]) {
      if (!matchesPick(option.value, pickGroup.value, pickEquipment.select.value)) option.remove();
    }
    if (group.children.length) workoutPick.append(group);
  }
  const count = workoutPick.options.length - 1;
  workoutPick.options[0].textContent = count ? 'Vyber cvik' : 'Žiadna zhoda. Zmeň filter.';
  if (count === 1) workoutPick.selectedIndex = 1;
  workoutPick.dispatchEvent(new Event('change'));
}
pickGroup.addEventListener('change', filterWorkoutPick);
pickEquipment.select.addEventListener('change', filterWorkoutPick);
function resetWorkoutFilters() {
  pickGroup.value = pickEquipment.select.value = '';
  pickFilters.open = false;
  filterWorkoutPick();
}
document.getElementById('start-free-workout').addEventListener('click', resetWorkoutFilters);
document.addEventListener('exehel:workout', () => {
  if (!activeWorkout && (pickFilters.open || pickGroup.value || pickEquipment.select.value)) resetWorkoutFilters();
});
const swapScope = document.getElementById('swap-scope');
for (const group of groups) {
  pickGroup.add(new Option(group.dataset.group, group.id));
  swapScope.add(new Option(group.dataset.group, group.id));
}
swapScope.addEventListener('change', renderExerciseSubstitutions);
const substitutionEquipment = equipmentFilter();
document.getElementById('substitution-equipment').append(substitutionEquipment.label);

function canReplaceSlot(workout, slot) {
  return Boolean(slot && !workout.exercises.some(block => block.exercise === slot.exercise) &&
    (workout.running?.exercise !== slot.exercise ||
      (!workout.running.sets.length && !readSetDraft().some(row => row.amount.trim() || row.weight.trim()))));
}

function renderExerciseSubstitutions() {
  if (!substitutionTarget) return;
  substitutionList.replaceChildren();
  const workout = activeWorkout;
  const original = cards.get(substitutionTarget.exercise);
  const slot = workout?.plan?.items.find(item => item.exercise === original.id);
  const free = !slot && workout?.running?.exercise === original.id;
  document.getElementById('swap-filters').hidden = !free;
  if (!workout || workout.id !== substitutionTarget.workout || (!free && (!slot ||
      workout.exercises.some(block => block.exercise === original.id)))) {
    substitutionStatus.textContent = 'Tento cvik sa už v aktuálnom tréningu nedá vymeniť.';
    return;
  }
  if (!free && !canReplaceSlot(workout, slot)) {
    substitutionStatus.textContent = 'Tento cvik už má rozpísané série. Dokonči ho a náhradu vyber pri ďalšom cviku.';
    return;
  }
  const occupied = free ? new Set([original.id]) : new Set([...workout.plan.items, ...workout.exercises, workout.running].filter(Boolean).map(item => item.exercise));
  const targets = original.dataset.main.split(' ');
  const gear = substitutionEquipment.select.value;
  const sameMuscles = swapScope.value === 'same';
  const groupId = sameMuscles || swapScope.value === 'all' ? '' : swapScope.value;
  const matches = recommendationCards
    .filter(({card}) => !occupied.has(card.id) && matchesPick(card.id, groupId, gear))
    .map(candidate => ({...candidate, overlap:targets.filter(id => candidate.main.includes(id))}))
    .filter(candidate => candidate.overlap.length || (free && !sameMuscles))
    .sort((a, b) => b.overlap.length - a.overlap.length ||
      Number(b.card.parentElement === original.parentElement) - Number(a.card.parentElement === original.parentElement) ||
      a.priority - b.priority);
  if (free) {
    substitutionStatus.textContent = matches.length ? '' : 'Nenašla sa zhoda. Zmeň partiu alebo vybavenie.';
  } else {
    substitutionStatus.textContent = matches.length
      ? 'Počet sérií zostane. Zmena platí iba pre tento tréning.'
      : 'Pre tento výber sa nenašiel ďalší cvik s rovnakým hlavným svalom. Skús iné vybavenie.';
  }
  for (const {card, overlap} of matches) {
    const row = document.createElement('li');
    const meta = document.createElement('div');
    const title = card.querySelector('.exercise-name').cloneNode(true);
    const description = document.createElement('small');
    description.textContent = equipmentNames[card.dataset.equipmentKind] + ' · ' + (overlap.length ? overlap.map(id => muscles[id]).join(', ') : card.parentElement.dataset.group);
    meta.append(title, description);
    const choose = makePlanButton('Použiť', () => {
      if (free && workout === activeWorkout && workout.running?.exercise === original.id) {
        substitutionDialog.close();
        requestExercise(card.id);
        return;
      }
      if (free || workout !== activeWorkout || !workout.plan.items.includes(slot) || !canReplaceSlot(workout, slot)) {
        renderExerciseSubstitutions();
        return;
      }
      const wasRunning = workout.running?.exercise === original.id;
      if (workout.deferred) workout.deferred = workout.deferred.map(id => id === original.id ? card.id : id);
      workout.plan = {...workout.plan, items:workout.plan.items.map(item =>
        item === slot ? defaultPlanItem(card.id, slot.sets) : item)};
      if (wasRunning) {
        workout.running = null;
        exerciseFeedback(original.id, '');
      }
      substitutionDialog.close();
      showWorkoutStatus('Náhrada · ' + exerciseNames.get(card.id));
      persistWorkout();
      renderWorkout();
      const focusReplacement = () => document.querySelector('#plan-execution-list li[data-exercise="' + card.id + '"] a')?.focus();
      if (location.hash === '#teraz') focusReplacement();
      else if (wasRunning) {
        window.addEventListener('hashchange', focusReplacement, {once:true});
        location.hash = 'teraz';
      }
    }, 'Použiť · ' + exerciseNames.get(card.id));
    choose.dataset.exercise = card.id;
    row.append(meta, choose);
    substitutionList.append(row);
  }
}

function openExerciseSubstitutions(exercise) {
  substitutionTarget = {workout:activeWorkout?.id, exercise};
  document.getElementById('substitution-original').textContent = exerciseNames.get(exercise);
  swapScope.value = 'same';
  substitutionEquipment.select.value = '';
  renderExerciseSubstitutions();
  substitutionDialog.showModal();
}

substitutionEquipment.select.addEventListener('change', renderExerciseSubstitutions);
document.getElementById('swap-current-exercise').addEventListener('click', () => {
  if (activeWorkout?.running) openExerciseSubstitutions(activeWorkout.running.exercise);
});
