const appSections = Array.from(document.querySelectorAll('main > section'));
const appNav = Array.from(document.querySelectorAll('.app-nav a'));
const catalog = document.getElementById('cviky');
const resumeWorkout = document.getElementById('resume-workout');
const detailBack = document.getElementById('detail-back');
const startPanel = document.getElementById('workout-start-panel');
const baseDocumentTitle = document.title;
let viewedCard = null;
let screenId = 'teraz';
const returnFocus = new Map();
let routeEntry = 0;
let navigation;
const historyDetails = new Set(['historia-trening', 'pokrytie', 'vykony', 'tyzdne', 'sprava-dat']);
const todayDetails = new Set(['rozc', 'treningy', 'progres', 'pomoc', 'anatomia']);
history.scrollRestoration = 'manual';

function routeApp() {
  const hash = location.hash === '#arms' ? 'biceps-group' : location.hash.slice(1);
  const target = document.getElementById(hash);
  const screen = target?.closest('main > section') ?? appSections[0];
  const nextViewedCard = target?.closest('.card') ?? null;
  const changedExercise = viewedCard !== nextViewedCard;
  if (viewedCard && viewedCard !== nextViewedCard) {
    document.dispatchEvent(new CustomEvent('exehel:leave-exercise', {detail:{exercise:viewedCard.id}}));
  }
  viewedCard?.classList.remove('view-exercise');
  viewedCard = nextViewedCard;
  viewedCard?.classList.add('view-exercise');
  if (changedExercise) filterCards(viewedCard);
  screenId = screen.id;
  catalog.classList.toggle('exercise-view', Boolean(viewedCard));
  for (const section of appSections) section.hidden = section !== screen;
  if (viewedCard) {
    const exerciseName = viewedCard.querySelector('.exercise-name').textContent.replace(/\s+/g, ' ').trim();
    document.title = exerciseName + ' · Exehel';
  } else {
    document.title = baseDocumentTitle;
  }
  updateAppWorkout();
  if (history.state?.scrollY != null) {
    window.scrollTo(0, history.state.scrollY);
    const focus = returnFocus.get(history.state.focusId);
    if (focus?.getClientRects().length) focus.focus({preventScroll:true});
  } else if (viewedCard && target === viewedCard) {
    window.scrollTo(0, 0);
    viewedCard.querySelector('.exercise-detail-title').focus({preventScroll:true});
  } else if (target && target !== screen) {
    if (target.matches('.category,.set-log-slot')) openTarget();
    else target.scrollIntoView({block:'start'});
    target.querySelector(':scope > h2[tabindex="-1"]')?.focus({preventScroll:true});
  } else {
    window.scrollTo(0, 0);
  }
}

function updateAppWorkout() {
  const running = activeWorkout?.running;
  const insideWorkout = Boolean(running && viewedCard?.id === running.exercise);
  const navPage = historyDetails.has(screenId) ? 'dennik'
    : insideWorkout || todayDetails.has(screenId) ? 'teraz' : screenId === 'plan-editor' ? 'planovac' : screenId;
  detailBack.hidden = !(viewedCard || historyDetails.has(screenId) || todayDetails.has(screenId) || screenId === 'plan-editor');
  detailBack.href = history.state?.returnHash ?? '#' + navPage;
  for (const link of appNav) {
    if (link.hash === '#' + navPage) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  startPanel.hidden = Boolean(activeWorkout);
  if (!activeWorkout) {
    const plan = selectedTodayPlan();
    const count = plan.items.length;
    const label = count === 1 ? 'cvik' : count < 5 ? 'cviky' : 'cvikov';
    document.getElementById('today-plan-name').textContent = plan.name + ' · ' + count + ' ' + label;
    const preview = document.querySelector('#today-preview ol');
    preview.replaceChildren(...plan.items.map(item => {
      const row = document.createElement('li');
      row.textContent = exerciseNames.get(item.exercise) + ' · ' + equipmentNames[cards.get(item.exercise).dataset.equipmentKind];
      return row;
    }));
  }
  appSections[0].toggleAttribute('data-active', Boolean(activeWorkout));
  document.getElementById('free-workout-status').hidden = !activeWorkout || Boolean(activeWorkout.plan);
  resumeWorkout.hidden = !running || insideWorkout || screenId === 'teraz';
  dockButton.hidden = !activeWorkout;
  resumeWorkout.href = running ? '#' + running.exercise : '#teraz';
  document.getElementById('warmup-done').href = resumeWorkout.hash;
}

document.getElementById('start-free-workout').addEventListener('click', () => {
  if (activeWorkout) return;
  activeWorkout = newWorkout(Date.now());
  persistWorkout();
  renderWorkout();
  document.getElementById('workout-pick').focus();
});

function rememberDetailSource(hash, trigger) {
  const target = document.getElementById(hash.slice(1));
  const card = target?.closest('.card');
  const section = target?.closest('main > section');
  if (!card && !historyDetails.has(section?.id) && !todayDetails.has(section?.id) && section?.id !== 'plan-editor') return;
  const state = history.state;
  const focusId = ++routeEntry;
  returnFocus.set(focusId, trigger);
  history.replaceState({...state, scrollY:window.scrollY, focusId}, '');
  navigation = {hash, returnHash:location.hash || '#teraz'};
}
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (link === detailBack && history.state?.returnHash) {
    event.preventDefault();
    history.back();
    return;
  }
  if (link.hash === location.hash) {
    event.preventDefault();
    document.getElementById(link.hash.slice(1))?.scrollIntoView({block:'start'});
    return;
  }
  rememberDetailSource(link.hash, link);
});
window.addEventListener('hashchange', () => {
  if (navigation?.hash === location.hash) {
    history.replaceState({returnHash:navigation.returnHash}, '');
  }
  navigation = null;
  routeApp();
});
document.addEventListener('exehel:workout', updateAppWorkout);

const visualViewport = window.visualViewport;
let fullViewportHeight = innerHeight;
setForm.addEventListener('focusout', () => {
  requestAnimationFrame(() => {
    if (setForm.contains(document.activeElement) && document.activeElement.matches('input')) return;
    document.documentElement.classList.remove('keyboard-open');
  });
});
function updateSetViewport() {
  const field = document.activeElement;
  const height = Math.min(innerHeight, visualViewport?.height ?? innerHeight);
  const keyboardOpen = fullViewportHeight - height > 100 && field.matches('input') && setForm.contains(field);
  document.documentElement.classList.toggle('keyboard-open', keyboardOpen);
  if (keyboardOpen) {
    const covered = field.getBoundingClientRect().bottom - (visualViewport?.offsetTop ?? 0) - height + 16;
    if (covered > 0) window.scrollBy(0, covered);
  } else fullViewportHeight = height;
}
window.addEventListener('resize', updateSetViewport);
visualViewport?.addEventListener('resize', updateSetViewport);

document.body.classList.add('app-ready');
routeApp();
