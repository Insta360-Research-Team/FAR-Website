// The chapter index follows the article and stays out of the opening scene.
const toc = document.querySelector('#toc');
const toggle = document.querySelector('#toc-toggle');
const label = document.querySelector('#toc-current');
const links = [...document.querySelectorAll('#toc-links a')];
const sections = links.map(link => document.querySelector(link.hash));
let active;

function trackReading() {
  const maxScroll = document.documentElement.scrollHeight - innerHeight;
  const start = sections[1].getBoundingClientRect().top + scrollY;
  const fraction = (scrollY - start) / Math.max(1, maxScroll - start);
  toc.style.setProperty('--progress', Math.max(0, Math.min(1, fraction)));
  const line = Math.min(180, innerHeight * .3);
  let index = 0;
  sections.forEach((section, i) => {
    if (section.getBoundingClientRect().top <= line) index = i;
  });
  if (scrollY >= maxScroll - 2) index = links.length - 1;
  if (active === links[index]) return;
  active?.removeAttribute('aria-current');
  active = links[index];
  active.setAttribute('aria-current', 'location');
  label.textContent = active.textContent;
}
function closeMenu() {
  toggle.setAttribute('aria-expanded', 'false');
}
toggle.onclick = () => {
  toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
};
document.addEventListener('click', event => {
  if (!toc.contains(event.target) || event.target.closest('a')) closeMenu();
});
document.addEventListener('focusin', event => {
  if (!toc.contains(event.target)) closeMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    toggle.focus();
  }
});
addEventListener('scroll', trackReading, {passive:true});
addEventListener('resize', trackReading);
new ResizeObserver(trackReading).observe(document.querySelector('.article'));
trackReading();
