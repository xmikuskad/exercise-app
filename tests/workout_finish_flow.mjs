import assert from 'node:assert/strict';

export async function checkWorkoutFinishFlow({inspect, clickUI, waitFor, reload, assertCleanPage}) {
  const dialog = '#finish-workout-dialog';
  const navigate = async hash => {
    await inspect(`location.hash = ${JSON.stringify(hash)}`);
    await waitFor(`location.hash === ${JSON.stringify(hash)} && !document.querySelector('${hash}').closest('main > section').hidden`, 'Page did not navigate to ' + hash);
  };
  const startFromToday = async exercise => {
    await navigate('#teraz');
    await inspect(`document.querySelector('#workout-pick').value = ${JSON.stringify(exercise)}`);
    await clickUI('#start-picked');
    await waitFor(`location.hash === '#${exercise}' && document.querySelector('#${exercise}').classList.contains('view-exercise')`, 'Exercise did not open');
  };
  const enter = async (amount, weight) => inspect(`(() => {
    const [amount, weight] = document.querySelectorAll('#set-sheet-rows input');
    amount.value = ${JSON.stringify(amount)};
    weight.value = ${JSON.stringify(weight)};
    amount.dispatchEvent(new Event('input', {bubbles:true}));
  })()`);
  const finish = async (button, action) => {
    await clickUI(button);
    assert.equal(await inspect(`Boolean(document.getElementById('finish-workout-dialog')?.open)`), true,
      'Finish must offer a way to resolve the running exercise. App status: ' +
      await inspect(`document.getElementById('workout-status').textContent`));
    await clickUI(dialog + ' button[value="' + action + '"]');
  };

  await clickUI('#start-free-workout');
  await startFromToday('press');
  await enter('', '25');
  await navigate('#teraz');
  await finish('#finish-workout', 'keep');
  assert.equal(await inspect(`activeWorkout.running.exercise`), 'press');
  await finish('#finish-workout', 'save');
  await waitFor(`location.hash === '#press-log' && document.activeElement.matches('.set-row-amount[aria-invalid=true]')`,
    'Invalid draft did not open and focus its first invalid field');
  assert.equal(await inspect(`(() => {
    const field = document.activeElement;
    const error = document.getElementById(field.getAttribute('aria-describedby'));
    return error.parentElement === field.parentElement && !error.hidden;
  })()`), true);
  assert.equal(await inspect(`JSON.parse(localStorage.getItem(workoutKey)).active.running.draftRows[0].weight`), '25');
  await enter('9', '25,5');
  await clickUI('#press .exercise-options-menu summary');
  await finish('#finish-workout-from-exercise', 'save');
  await waitFor(`!activeWorkout && !document.getElementById('teraz').hidden`, 'Workout was not archived');
  assert.deepEqual(await inspect(`workoutHistory[0].exercises[0].sets`), [{amount:9, weight:25.5, side:null}]);
  assert.equal(await inspect(`document.getElementById('workout-status').getClientRects().length > 0`), true);
  await clickUI('#finished-workout-link');
  await waitFor(`location.hash === '#historia-trening' && !document.getElementById('historia-trening').hidden &&
    viewedWorkoutId === workoutHistory[0].id`,
    'Completed workout did not open its history detail');
  await clickUI('#historia-trening a[href="#vykony"]');
  await waitFor(`location.hash === '#vykony' && !document.getElementById('vykony').hidden &&
    document.querySelector('#performance-data li')`,
    'Analytics did not show the completed workout');
  await navigate('#teraz');

  await clickUI('#start-free-workout');
  await startFromToday('chest');
  await clickUI('#finish-running');
  await clickUI('#credit-empty');
  await startFromToday('row');
  await enter('12', '30');
  await navigate('#teraz');
  await finish('#finish-workout', 'discard');
  await waitFor('!activeWorkout', 'Discard did not close the workout');
  assert.deepEqual(await inspect('workoutHistory[0].exercises.map(block => block.exercise)'), ['chest']);

  await clickUI('#start-free-workout');
  await startFromToday('press');
  await navigate('#teraz');
  await finish('#finish-workout', 'discard');
  await waitFor('!activeWorkout', 'Empty workout did not close');
  assert.equal(await inspect('workoutHistory.length'), 2);

  await navigate('#planovac');
  await clickUI('#start-plan-preset');
  await waitFor(`location.hash === '#press' && document.querySelector('#press').classList.contains('view-exercise')`, 'Preset exercise did not open');
  await enter('8', '20');
  await clickUI('#press .exercise-options-menu summary');
  await finish('#finish-workout-from-exercise', 'save');
  await waitFor('!activeWorkout', 'Finishing a plan started its next exercise');
  assert.deepEqual(await inspect(`workoutHistory[0].exercises.map(block => block.exercise)`), ['press']);
  assert.equal(await inspect(`workoutHistory[0].plan.name`), 'Celé telo A');
  await assertCleanPage();
  await reload();
  await waitFor(`document.body?.classList.contains('app-ready') && workoutHistory.length === 3`, 'Archived workouts did not survive reload');
  assert.equal(await inspect(`activeWorkout`), null);

  await navigate('#teraz');
  await clickUI('#start-today-plan');
  await waitFor("location.hash === '#press'", 'First exercise missing');
  await clickUI('#finish-running');
  assert.equal(await inspect("document.querySelector('#empty-exercise').open && !activeWorkout.exercises.length"), true);
  await clickUI('#skip-empty');
  await waitFor("location.hash === '#chest' && activeWorkout.running.exercise === 'chest'", 'Did not defer the first exercise');
  await reload();
  await waitFor("document.body?.classList.contains('app-ready') && activeWorkout?.deferred?.includes('press')", 'Deferred state lost');
  assert.equal(await inspect("activeWorkout.exercises.length"), 0);
  await enter('9', '30');
  await clickUI('#finish-running');
  await waitFor("location.hash === '#row'", 'Deferred exercise restarted automatically');
  await clickUI('#previous-block button');
  await inspect("document.querySelector('#edit-block .history-set-amount').value = '10'");
  await clickUI('#edit-block .save');
  assert.equal(await inspect("activeWorkout.exercises[0].sets[0].amount"), 10);
  await navigate('#teraz');
  assert.equal(await inspect("document.querySelector('#plan-execution-list li:last-child').dataset.exercise"), 'press');
  await finish('#finish-workout', 'discard');
  await waitFor('!activeWorkout', 'Plan did not finish');
  assert.deepEqual(await inspect('workoutHistory[0].exercises.map(block => block.exercise)'), ['chest']);

  await clickUI('#start-free-workout');
  await startFromToday('press');
  await clickUI('#swap-current-exercise');
  await inspect("swapScope.value = 'all'; swapScope.dispatchEvent(new Event('change'))");
  await clickUI('#substitution-choices button[data-exercise=chest]');
  await waitFor("location.hash === '#chest' && activeWorkout.running.exercise === 'chest'", 'Free replacement failed');
  assert.equal(await inspect('activeWorkout.exercises.length'), 0);
  await enter('8', '25');
  await navigate('#row');
  await clickUI('#row .start-exercise');
  await clickUI('#return-to-sets');
  await waitFor("location.hash === '#chest-log'", 'Return to draft failed');
  assert.equal(await inspect("document.querySelector('.set-row-weight').value"), '25');
  await navigate('#row');
  await clickUI('#row .start-exercise');
  await clickUI('#switch-exercise .save');
  await waitFor("activeWorkout.running?.exercise === 'row'", 'Switch did not save the previous exercise');
  assert.deepEqual(await inspect("activeWorkout.exercises.map(block => block.exercise)"), ['chest']);
  await navigate('#teraz');
  await finish('#finish-workout', 'discard');
  await waitFor('!activeWorkout', 'Free workout did not finish');
  await assertCleanPage();
}
