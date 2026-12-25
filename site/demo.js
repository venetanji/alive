const tabs = document.querySelectorAll('.switch button');
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    for (const item of tabs) {
      item.setAttribute('aria-pressed', String(item === tab));
      document.getElementById(item.getAttribute('aria-controls')).hidden = item !== tab;
    }
  });
}

// Peak amplitudes from the bundled session render, in playback order.
const peaks = [50, 49, 47, 44, 43, 40, 39, 39, 39, 39, 38, 38, 38, 38, 37, 37, 37, 36, 36, 36, 36, 35, 35, 35, 36, 36, 36, 37, 37, 37, 38, 38, 39, 38, 36, 35, 33, 51, 59, 55, 48, 48, 45, 42, 42, 41, 41, 41, 41, 41, 40, 40, 40, 40, 40, 39, 39, 39, 39, 38, 38, 38, 38, 39, 39, 39, 39, 39, 40, 40, 40, 38, 36, 34, 35, 48, 44, 46, 43, 40, 38, 37, 37, 37, 37, 37, 36, 36, 36, 36, 36, 36, 35, 35, 35, 35, 35, 35, 34, 34, 34, 34, 34, 34, 33, 33, 33, 33, 31, 30, 28, 27, 100, 53, 49, 47, 44, 41, 40, 39, 39, 39, 39, 39, 39, 39, 38, 38, 38, 38, 38, 38, 37, 37, 37, 37, 37, 37, 36, 37, 37, 37, 38, 37, 38, 37, 36, 33, 32, 44, 50, 48, 46, 44, 42, 39, 39, 39, 39, 38, 38, 38, 38, 37, 37, 37, 37, 36, 36, 36, 36, 35, 35, 35, 36, 36, 37, 37, 37, 38, 38, 38, 38, 37, 35, 34, 32, 58, 52, 55, 48, 45, 43, 42, 41, 41, 41, 41, 41, 41, 41, 40, 40, 40, 40, 39, 40, 39, 39, 39, 38, 38, 38, 39, 39, 39, 39, 39, 40, 40, 39, 38, 35, 33, 48, 48, 46, 42, 42, 39, 37, 37, 37, 37, 37, 36, 36, 36, 36, 36, 36, 35, 35, 35, 35, 35, 35, 34, 34, 34, 34, 34, 34, 33, 33, 33, 33, 33, 31, 29, 28, 100, 56, 53, 49, 47, 43, 41, 40, 39, 40, 39, 39, 39, 39, 38, 38, 38, 38, 38, 38, 37, 37, 37, 37, 37, 37, 37, 37, 37, 37, 38, 38, 37, 38, 36, 35, 33, 31, 50];
const audio = document.querySelector('audio');
const play = document.querySelector('#play');
const seek = document.querySelector('.wave input');
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const statusText = document.querySelector('output');

function draw() {
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.scale(ratio, ratio);
  const bars = Math.max(1, Math.floor(width / 5));
  const scale = peaks.length / bars;
  for (let i = 0; i < bars; i++) {
    const peak = Math.max(...peaks.slice(Math.floor(i*scale), Math.ceil((i+1)*scale)));
    const h = Math.max(3, height * peak / 100);
    ctx.fillStyle = i / bars < seek.valueAsNumber / 100 ? '#ffb650' : '#a8d7df';
    ctx.fillRect(i * width / bars, (height - h) / 2, 3, h);
  }
}
function sync() {
  const fraction = audio.currentTime / audio.duration || 0;
  seek.value = fraction * 100;
  const seconds = Math.floor(audio.currentTime);
  const clock = t => Math.floor(t / 60) + ':' + String(t % 60).padStart(2,'0');
  seek.setAttribute('aria-valuetext', seconds + ' seconds');
  statusText.textContent = clock(seconds) + ' / ' + clock(Math.round(audio.duration || 9));
  draw();
}
function toggle() {
  play.setAttribute('aria-label', (audio.paused ? 'Play' : 'Pause') + ' First Light');
  play.querySelector('path').setAttribute('d', audio.paused ? 'M6 3v18l15-9z' : 'M5 4h5v16H5zm9 0h5v16h-5z');
}
function unavailable() {
  play.disabled = seek.disabled = true;
  statusText.textContent = 'Audio unavailable';
}
play.addEventListener('click', async () => {
  if (!audio.paused) return audio.pause();
  try { await audio.play(); } catch { unavailable(); }
});
seek.addEventListener('input', () => {
  if (Number.isFinite(audio.duration)) audio.currentTime = seek.valueAsNumber / 100 * audio.duration;
  draw();
});
audio.addEventListener('error', unavailable);
audio.addEventListener('play', toggle);
audio.addEventListener('pause', toggle);
audio.addEventListener('timeupdate', sync);
audio.addEventListener('ended', () => { audio.currentTime = 0; sync(); });
new ResizeObserver(draw).observe(canvas);
if (audio.error) unavailable();
