// The illustrations change independently. Reported metrics are dataset means.
function bindChoices(selector, update) {
  const buttons = document.querySelectorAll(selector + ' button');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      for (const choice of buttons) {
        choice.setAttribute('aria-pressed', String(choice === button));
      }
      update(button);
    });
  }
}

const trajectory = document.querySelector('#traj-img');
bindChoices('#planning .examples', ({dataset: {traj}, textContent: name}) => {
  trajectory.src = 'assets/traj/' + traj + '.webp';
  trajectory.alt = name + ' flight paths';
  trajectory.parentElement.href = trajectory.src;
});

const depthGrid = document.querySelector('.depth-grid');
bindChoices('#results .examples', ({dataset: {depth}, textContent: name}) => {
  depthGrid.dataset.scene = depth;
  for (const img of depthGrid.querySelectorAll('img')) {
    img.src = 'assets/depth-' + depth + '-' + img.dataset.column + '.webp';
    img.alt = name + ' ' + img.parentElement.nextElementSibling.textContent;
  }
});

// Selecting the evaluation dataset never changes the illustrative scene.
const datasets = document.querySelectorAll('.quality-results tbody');
bindChoices('.datasets', button => {
  for (const dataset of datasets) {
    dataset.hidden = dataset.id !== button.getAttribute('aria-controls');
    if (!dataset.hidden) {
      document.querySelector('#quality-sample').textContent = `Averages over ${dataset.dataset.sample}.`;
    }
  }
});
