(() => {
  'use strict';

  const root = document.querySelector('.garland');
  const folder = new URL('./', document.currentScript.src);
  const asset = name => new URL(name, folder).href;
  const english = document.documentElement.lang === 'en';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  function add(parent, tag, className) {
    const node = document.createElement(tag);
    node.className = className;
    parent.append(node);
    return node;
  }

  const fir = add(root, 'div', 'fir');
  fir.setAttribute('aria-hidden', 'true');
  const toys = add(root, 'div', 'toys');
  toys.setAttribute('role', 'toolbar');
  toys.setAttribute('aria-label', english ? 'Winter bells' : 'Новогодняя гирлянда');

  // Use one sample at different pitches. A blocked hover must never queue a note for later.
  const bell = asset('bell.wav');
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  const voices = new Set();
  let context;
  let sample;
  let lastNote = -Infinity;

  function unlock() {
    if (context?.state === 'suspended') context.resume().catch(() => {});
  }
  document.addEventListener('pointerdown', unlock, true);
  document.addEventListener('pointerup', unlock, true);
  document.addEventListener('keydown', unlock, true);
  document.addEventListener('click', unlock, true);

  async function ring(rate, gesture) {
    const now = performance.now();
    if (now - lastNote < 32 && !gesture) return;
    lastNote = now;

    // Browsers normally forbid fetch() for a local copy opened directly from dist/.
    if (!AudioEngine || location.protocol === 'file:') {
      const audio = new Audio(bell);
      audio.volume = .6;
      audio.preservesPitch = false;
      audio.playbackRate = rate;
      await audio.play();
      return true;
    }

    if (!context) context = new AudioEngine({latencyHint: 'interactive'});
    if (gesture || navigator.userActivation?.hasBeenActive) unlock();
    if (!sample) {
      sample = fetch(bell).then(response => response.arrayBuffer())
        .then(bytes => context.decodeAudioData(bytes))
        .catch(error => { sample = null; throw error; });
    }
    const buffer = await sample;
    if (context.state !== 'running' || now !== lastNote) return;

    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    gain.gain.value = Math.min(.72, .61 / Math.sqrt(rate));
    source.connect(gain);
    gain.connect(context.destination);
    source.onended = () => {
      voices.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    if (voices.size >= 8) voices.values().next().value.stop(context.currentTime + .02);
    voices.add(source);
    source.start();
    return true;
  }

  // Image, relative diameter, centre height and optional mon.core mark.
  const patterns = [
    [0, .54, .655, true], [1, .33, .425], [2, .435, .575], [3, .52, .675],
    [4, .29, .395], [5, .43, .585], [1, .38, .475], [4, .53, .64, true],
    [0, .34, .425], [2, .48, .65], [5, .36, .405], [3, .47, .545],
    [1, .35, .44], [0, .535, .655, true], [4, .32, .46], [5, .5, .63],
    [2, .385, .47], [3, .505, .66], [4, .34, .47], [1, .395, .58]
  ];
  const scale = [0, 2, 4, 5, 7, 9, 11];
  function tuning(index, count) {
    const degree = index % 18 - Math.floor(Math.min(18, count) / 2);
    const semitones = 12 * Math.floor(degree / 7) + scale[(degree % 7 + 7) % 7];
    return 2 ** (semitones / 12);
  }

  // Coordinates of the photographed lights, relative to a single fir branch.
  const bulbs = [[.054, .223], [.134, .135], [.356, .321], [.547, .39],
                 [.676, .136], [.799, .219], [.962, .356]];
  function drawFir(width, height) {
    const tile = 4.44 * height;
    fir.replaceChildren();
    for (let i = 0, left = -tile * .106; left < width; left += tile * .922, i++) {
      const sprig = add(fir, 'span', 'sprig');
      sprig.style.left = left + 'px';
      for (const [x, y] of bulbs) {
        const light = add(sprig, 'i', 'light');
        light.style.left = x * 100 + '%';
        light.style.top = y * 100 + '%';
        light.style.animationDelay = -(i * 2.717 + 83 * x) + 's';
        light.style.animationDuration = 2.1 + 3.4 * x + 's';
      }
    }
  }

  const moving = new Set();
  let lastFrame = 0;
  function animate(time) {
    const dt = Math.max(.001, Math.min(.035, (time - lastFrame) / 1000));
    lastFrame = time;
    for (const item of moving) {
      // Integrate a damped pendulum in short steps, independent of the frame rate.
      const stiffness = 7900 / item.y;
      for (let j = 0; j < 3; j++) {
        item.velocity += (-stiffness * Math.sin(item.angle) - 3.4 * item.velocity) * dt / 3;
        item.angle += item.velocity * dt / 3;
      }
      if (!item.button.isConnected || reducedMotion.matches ||
          (Math.abs(item.velocity) < .036 && Math.abs(item.angle) < .004)) {
        item.angle = item.velocity = 0;
        item.pendulum.style.transform = '';
        moving.delete(item);
      } else {
        item.pendulum.style.transform = 'rotate(' + item.angle + 'rad)';
      }
    }
    if (moving.size) requestAnimationFrame(animate);
  }

  function strike(item, gesture, direction) {
    const now = performance.now();
    const elapsed = now - item.at;
    if (!gesture && elapsed < 115) return;
    item.at = now;
    if (!reducedMotion.matches) {
      const impulse = Math.sqrt(7900 / item.y) * (gesture ? .62 : .51);
      item.velocity = direction * impulse * Math.max(.63, 1 - Math.abs(item.angle));
      if (!moving.size) {
        lastFrame = now;
        requestAnimationFrame(animate);
      }
      moving.add(item);
      item.shine.animate?.([{opacity: 0}, {opacity: .98, offset: .21}, {opacity: 0}], 430);
    }
    // The click that unlocks sound must work even when an earlier hover was silent.
    if (elapsed > 135 || !item.sounded) {
      item.sounded = false;
      ring(item.rate, gesture).then(played => {
        if (item.at === now) item.sounded = played;
      }).catch(() => {}); // Animation remains available if the browser blocks audio.
    }
  }

  let items = [];
  let direction = 1;
  let lastX;
  let drag;
  function draw() {
    const width = toys.clientWidth;
    const height = root.offsetHeight;
    if (!width || !height) return;
    const count = Math.max(3, Math.round(width / Math.max(54, height * (width < 500 ? .675 : .71))));
    const spacing = width / count;
    const focused = items.findIndex(item => item.button === document.activeElement);
    drawFir(width, height);
    toys.replaceChildren();
    items = [];
    drag = null;
    for (let i = 0; i < count; i++) {
      const [type, diameter, center, brand] = patterns[i % patterns.length];
      const size = Math.min(diameter * height, spacing * .78);
      const x = (i + .5 + .065 * Math.sin(i * 2.71)) * spacing;
      const y = height * center;
      const button = add(toys, 'button', 'toy');
      button.type = 'button';
      button.tabIndex = i === 0 ? 0 : -1;
      button.setAttribute('aria-label', (english ? 'Ring ornament ' : 'Позвонить шариком ') + (i + 1));
      button.style.left = x + 'px';
      button.style.top = y + 'px';
      // Only the contents swing, keeping a stationary target under the pointer.
      button.style.setProperty('--hit', Math.max(46, size * 1.17, 2 * (.655 * height - y) + 3) + 'px');
      button.style.setProperty('--size', size + 'px');
      button.style.setProperty('--reach', y - height * (.04 + .035 * Math.cos(i * 7)) + 'px');
      const pendulum = add(button, 'span', 'pendulum');
      pendulum.setAttribute('aria-hidden', 'true');
      add(pendulum, 'span', 'cord');
      const skin = add(pendulum, 'span', type === 0 ? 'orb cobalt' : 'orb');
      const image = add(skin, 'img', 'glass');
      image.alt = '';
      image.src = asset('bauble-' + type + '.webp');
      if (brand) {
        const logo = add(skin, 'img', 'mark');
        logo.alt = '';
        logo.src = asset('../assets/mon.core-sign.svg');
      }
      const shine = add(skin, 'span', 'shimmer');
      const item = {button, pendulum, shine, x, y, rate: tuning(i, count), angle: 0, velocity: 0, at: -Infinity};
      items.push(item);
      button.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse' && !drag) strike(item, false, direction);
      });
      button.addEventListener('click', () => strike(item, true, direction));
    }
    if (focused >= 0) items[Math.min(focused, count - 1)].button.focus({preventScroll: true});
  }

  // One tab stop for the whole garland. Use the arrow keys to choose a bell.
  toys.addEventListener('focusin', event => {
    for (const {button} of items) button.tabIndex = button === event.target ? 0 : -1;
  });
  toys.addEventListener('keydown', event => {
    const index = items.findIndex(item => item.button === event.target);
    const next = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: items.length - 1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[(next + items.length) % items.length].button.focus({preventScroll: true});
  });

  // Let a normal tap use the native click. A horizontal swipe plays each new ornament once.
  toys.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    const item = items.find(t => t.button === event.target);
    if (item) drag = {id: event.pointerId, previous: item, x: event.clientX, started: false};
  });
  toys.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse') {
      if (Math.abs(event.clientX - lastX) > 1) direction = Math.sign(event.clientX - lastX);
      lastX = event.clientX;
      return;
    }
    if (drag?.id !== event.pointerId) return;
    const box = toys.getBoundingClientRect();
    if (event.clientY < box.top - 10 || event.clientY > box.bottom + 10) return;
    const x = event.clientX - box.left;
    const item = items.reduce((a, b) => Math.abs(a.x - x) < Math.abs(b.x - x) ? a : b);
    if (item === drag.previous) return;
    const dir = Math.sign(event.clientX - drag.x) || 1;
    if (!drag.started) {
      toys.setPointerCapture(event.pointerId);
      strike(drag.previous, true, dir);
      drag.started = true;
    }
    strike(item, true, dir);
    drag.previous = item;
    drag.x = event.clientX;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    toys.addEventListener(type, event => {
      if (drag?.id === event.pointerId) drag = null;
    });
  }
  new ResizeObserver(draw).observe(toys);
})();
