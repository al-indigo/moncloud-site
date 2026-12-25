const header = document.querySelector('.site-nav');
const toggle = document.querySelector('#navtoggle');
const nav = document.querySelector('#navlinks');

header.classList.add('menu-ready');
function setMenu(open) {
  toggle.setAttribute('aria-expanded', String(open));
  nav.classList.toggle('open', open);
}
toggle.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
nav.addEventListener('click', event => {
  if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    setMenu(false);
    toggle.focus();
  }
});
document.addEventListener('click', event => {
  if (!header.contains(event.target)) setMenu(false);
});
document.addEventListener('focusin', event => {
  if (!header.contains(event.target) && nav.classList.contains('open')) setMenu(false);
});
matchMedia('(max-width: 1120px)').addEventListener('change', event => {
  setMenu(false);
  if (event.matches && nav.contains(document.activeElement)) toggle.focus();
});

const stories = document.querySelectorAll('#customer-stories .practice-story');
if (stories.length > 1) {
  const selected = Math.floor(Math.random() * stories.length);
  stories.forEach((story, index) => { story.hidden = index !== selected; });
}

const imagePreview = document.querySelector('.image-preview');
if (imagePreview?.showModal) {
  const caption = imagePreview.querySelector('figcaption');
  const image = new Image();
  image.alt = '';
  caption.before(image);
  let trigger;

  for (const link of document.querySelectorAll('a.demo-image')) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      trigger = link;
      caption.textContent = link.closest('figure')?.querySelector('figcaption')?.textContent ?? link.getAttribute('aria-label');
      image.src = link.href;
      imagePreview.showModal();
    });
  }

  imagePreview.addEventListener('click', event => {
    if (event.target !== image && !event.target.closest('.image-preview-close')) imagePreview.close();
  });

  imagePreview.addEventListener('close', () => {
    image.removeAttribute('src');
    trigger?.focus({preventScroll: true});
  });
}

// Keep explicit file names for offline browsing and directory URLs on a server.
if (location.protocol === 'https:' || location.protocol === 'http:') {
  for (const link of document.links) {
    const url = new URL(link.href);
    if (url.origin === location.origin && url.pathname.endsWith('/index.html')) {
      url.pathname = url.pathname.slice(0, -'index.html'.length);
      link.href = url.href;
    }
  }
}

// The local calendar in Moscow is UTC+3. Load seasonal assets only from Dec 1 through Jan 14.
const moscowDay = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(5, 10);
if (moscowDay >= '12-01' || moscowDay <= '01-14') {
  const garland = document.createElement('div');
  garland.className = 'garland';
  header.before(garland);

  const script = document.createElement('script');
  script.src = new URL('winter/garland.js', document.currentScript.src);
  script.onerror = () => garland.remove();
  document.head.append(script);
}
