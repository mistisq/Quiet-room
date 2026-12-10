"use strict";

/* Presets and saved mixes */
const moods = {
  focus: { levels: [60, 32, 0, 18], light: [145, 104, 205], rain: 0, note: "One thing at a time is enough." },
  rain: { levels: [25, 76, 0, 28], light: [74, 137, 198], rain: 1, note: "Let the rain fill the space." },
  warm: { levels: [23, 10, 62, 14], light: [200, 110, 73], rain: 0, note: "Leave a little space at the end of the day." },
  calm: { levels: [37, 0, 12, 55], light: [72, 159, 144], rain: 0, note: "There is nowhere else you need to be right now." },
};
const sounds = [
  { name: "Brown noise", icon: "noise" },
  { name: "Rain", icon: "rain" },
  { name: "Fireplace", icon: "ember" },
  { name: "Wind & surf", icon: "wind" },
];
const notes = [
  "Take the next small step.",
  "There is time for a slower breath.",
  "Let the room be still for a moment.",
  "You can begin again from here.",
  "A little quiet goes a long way.",
];
const durations = [25, 45, 90, 0];
const storageKey = "quiet-room-mix-v1";
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isVolume = (value) => Number.isInteger(value) && value >= 0 && value <= 100;

function readMix() {
  let saved;
  try {
    const shared = new URLSearchParams(location.hash.slice(1)).get("mix");
    saved = JSON.parse(shared ?? localStorage.getItem(storageKey));
  } catch {
    // Storage can be unavailable, and shared links may have been edited.
  }
  const mood = Object.hasOwn(moods, saved?.mood) ? saved.mood : "focus";
  const levels = sounds.map((_, index) => {
    const value = saved?.levels?.[index];
    return isVolume(value) ? value : moods[mood].levels[index];
  });
  return {
    mood,
    levels,
    restore: levels.map((level, index) => {
      const previous = saved?.restore?.[index];
      return level || (isVolume(previous) && previous) || moods[mood].levels[index] || 30;
    }),
    duration: durations.includes(saved?.duration) ? saved.duration : 25,
    note: notes.includes(saved?.note) ? saved.note : moods[mood].note,
  };
}

const mix = readMix();

function saveMix() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(mix));
  } catch {
    // The current session works in memory when storage is unavailable.
  }
  if (new URLSearchParams(location.hash.slice(1)).has("mix")) {
    history.replaceState(null, "", shareURL());
  }
}

function shareURL() {
  const url = new URL(location.href);
  url.hash = new URLSearchParams({ mix: JSON.stringify(mix) }).toString();
  return url.href;
}

/* Offline Web Audio engine */
class SoundEngine {
  constructor() {
    this.context = null;
    this.suspendTimer = 0;
  }

  async start() {
    if (!this.context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      this.context = new Audio();
      this.build();
    }
    clearTimeout(this.suspendTimer);
    await this.context.resume();
    this.applyMix();
    this.ramp(this.master.gain, 0.78, 0.22);
  }

  build() {
    const audio = this.context;
    this.master = audio.createGain();
    this.master.gain.value = 0;
    const limiter = audio.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.ratio.value = 4;
    this.master.connect(limiter).connect(audio.destination);
    this.layers = sounds.map(() => {
      const gain = audio.createGain();
      gain.gain.value = 0;
      gain.connect(this.master);
      return gain;
    });

    const brown = this.noise("brown", 9);
    this.loop(brown).connect(this.filter("lowpass", 420)).connect(this.layers[0]);

    const rain = this.noise("rain", 11);
    this.loop(rain).connect(this.filter("highpass", 510))
      .connect(this.filter("lowpass", 4800)).connect(this.layers[1]);

    const fire = this.noise("fire", 13);
    this.loop(fire).connect(this.filter("lowpass", 2850)).connect(this.layers[2]);
    this.loop(brown, 2).connect(this.filter("bandpass", 155, 0.48)).connect(this.layers[2]);

    const surf = this.filter("lowpass", 510);
    const swell = audio.createGain();
    swell.gain.value = 0.66;
    this.loop(this.noise("pink", 15)).connect(surf)
      .connect(this.filter("highpass", 95)).connect(swell).connect(this.layers[3]);
    this.modulate(surf.frequency, 0.072, 200);
    this.modulate(swell.gain, 0.113, 0.25);
  }

  noise(kind, seconds) {
    const audio = this.context;
    const buffer = audio.createBuffer(2, Math.round(seconds * audio.sampleRate), audio.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      let slow = 0;
      let medium = 0;
      let envelope = 0;
      let nextCrackle = 0;
      for (let i = 0; i < samples.length; i++) {
        const white = Math.random() * 2 - 1;
        switch (kind) {
          case "brown":
            slow = (slow + 0.022 * white) / 1.019;
            samples[i] = slow * 3;
            break;
          case "rain":
            samples[i] = white * (Math.random() < 0.045 ? 0.72 : 0.27);
            break;
          case "fire":
            if (i >= nextCrackle) {
              envelope = 0.14 + Math.random() * 0.7;
              nextCrackle = i + audio.sampleRate * (0.023 + Math.random() ** 2 * 0.41);
            }
            samples[i] = white * (0.015 + envelope);
            envelope *= 0.989;
            break;
          case "pink":
            slow = 0.989 * slow + 0.075 * white;
            medium = 0.88 * medium + 0.18 * white;
            samples[i] = (slow + medium + white * 0.15) * 0.54;
            break;
        }
      }
      // A short edge taper prevents clicks at the loop seam.
      const fade = Math.round(audio.sampleRate * 0.024);
      for (let i = 0; i < fade; i++) {
        samples[i] *= i / fade;
        samples[samples.length - 1 - i] *= i / fade;
      }
    }
    return buffer;
  }

  loop(buffer, offset = 0) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.start(0, offset);
    return source;
  }

  filter(type, frequency, quality = 0.7) {
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = quality;
    return filter;
  }

  modulate(parameter, rate, depth) {
    const oscillator = this.context.createOscillator();
    const amount = this.context.createGain();
    oscillator.frequency.value = rate;
    amount.gain.value = depth;
    oscillator.connect(amount).connect(parameter);
    oscillator.start();
  }

  ramp(parameter, value, timeConstant) {
    const now = this.context.currentTime;
    if (parameter.cancelAndHoldAtTime) {
      parameter.cancelAndHoldAtTime(now);
    } else {
      parameter.cancelScheduledValues(now);
    }
    parameter.setTargetAtTime(value, now, timeConstant);
  }

  applyMix() {
    if (!this.layers) return;
    const gains = [0.47, 0.49, 0.48, 0.55];
    this.layers.forEach((layer, index) => {
      this.ramp(layer.gain, gains[index] * (mix.levels[index] / 100) ** 1.5, 0.12);
    });
  }

  stop(fadeSeconds = 0.32) {
    if (!this.context) return;
    clearTimeout(this.suspendTimer);
    this.ramp(this.master.gain, 0, fadeSeconds / 5);
    this.suspendTimer = setTimeout(() => {
      this.context.suspend().catch(() => {});
    }, fadeSeconds * 1000);
  }
}

const audio = new SoundEngine();

/* Session clock */
const session = {
  phase: "idle",
  elapsed: 0,
  started: 0,
  progress: 0,
  interval: 0,
};
let audioPending = false;
let audioError = false;

function updateClock() {
  const length = mix.duration * 60_000;
  const elapsed = session.elapsed + (session.phase === "playing" ? Date.now() - session.started : 0);
  session.progress = length ? clamp(elapsed / length, 0, 1) : 0;
  ui.progress.value = session.progress * 100;
  if (reducedMotion.matches && brush && !document.hidden) paint(true);
  if (session.phase === "playing" && length && session.progress >= 1) {
    session.phase = "complete";
    session.elapsed = length;
    clearInterval(session.interval);
    audio.stop(4.5);
    renderSession();
  }
}

async function toggleSession() {
  if (session.phase === "playing") {
    updateClock();
    if (session.phase !== "playing") return;
    session.elapsed += Date.now() - session.started;
    session.phase = "paused";
    clearInterval(session.interval);
    audio.stop();
    renderSession();
    return;
  }

  audioPending = true;
  audioError = false;
  renderSession();
  try {
    await audio.start();
    if (session.phase === "complete") session.elapsed = 0;
    session.phase = "playing";
    session.started = Date.now();
    clearInterval(session.interval);
    session.interval = setInterval(updateClock, 500);
    updateClock();
  } catch {
    audioError = true;
  } finally {
    audioPending = false;
    renderSession();
  }
}

function setDuration(duration) {
  mix.duration = duration;
  session.elapsed = 0;
  session.started = Date.now();
  if (session.phase !== "playing") session.phase = "idle";
  updateClock();
}

/* Canvas lighting, drifting mist and rain */
const canvas = document.querySelector("#atmosphere");
const brush = canvas.getContext("2d");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const light = moods[mix.mood].light.slice();
let rain = moods[mix.mood].rain;
let dusk = 0;
let width = 1;
let height = 1;
let frame = 0;
let previousFrame = null;
let time = 0;
const motes = Array.from({ length: 56 }, () => ({
  x: Math.random(), y: Math.random(), size: 0.3 + Math.random() * 1.2,
  speed: 0.5 + Math.random(), phase: Math.random() * Math.PI * 2,
}));

function resizeCanvas() {
  if (!brush) return;
  const ratio = Math.min(devicePixelRatio || 1, 2);
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  brush.setTransform(ratio, 0, 0, ratio, 0, 0);
  refreshCanvas();
}

function glow(x, y, radius, color, opacity, verticalScale = 1) {
  brush.save();
  brush.translate(x, y);
  brush.scale(1, verticalScale);
  const fill = brush.createRadialGradient(0, 0, 0, 0, 0, radius);
  fill.addColorStop(0, `rgba(${color},${opacity})`);
  fill.addColorStop(0.53, `rgba(${color},${opacity * 0.34})`);
  fill.addColorStop(1, `rgba(${color},0)`);
  brush.fillStyle = fill;
  brush.fillRect(-radius, -radius, radius * 2, radius * 2);
  brush.restore();
}

function paint(still = false, elapsed = 0) {
  const palette = moods[mix.mood];
  const ease = still ? 1 : 1 - Math.exp(-elapsed * 0.9);
  palette.light.forEach((value, index) => { light[index] += (value - light[index]) * ease; });
  rain += (palette.rain - rain) * ease;
  dusk += (session.progress - dusk) * ease;
  const color = light.map((value, index) => Math.round(value + ([214, 118, 82][index] - value) * dusk * 0.58)).join(",");
  const extent = Math.max(width, height);
  brush.clearRect(0, 0, width, height);
  brush.fillStyle = `rgba(${color},${0.078 + 0.068 * dusk})`;
  brush.fillRect(0, 0, width, height);
  glow(width * (0.52 + 0.04 * Math.sin(time * 0.15)), height * 0.56, extent * 0.64, color, 0.41, 0.56);
  glow(width * (0.31 + 0.11 * Math.sin(time * 0.095)), height * 0.76, extent * 0.56, color, 0.20, 0.26);
  glow(width * 0.74, height * 0.4, extent * 0.35, color, 0.19, 0.67);
  if (still) return;

  for (const mote of motes) {
    const x = (mote.x * width + Math.sin(time * 0.12 + mote.phase) * 19 + width) % width;
    const y = (mote.y * height - (time * mote.speed) % height + height) % height;
    const opacity = (0.18 + Math.sin(time * 0.47 + mote.phase) * 0.1) * (1 - rain * 0.73);
    brush.fillStyle = `rgba(229,216,252,${opacity})`;
    brush.beginPath();
    brush.arc(x, y, mote.size, 0, Math.PI * 2);
    brush.fill();
  }
  if (rain < 0.01) return;
  brush.strokeStyle = `rgba(170,204,236,${rain * 0.22})`;
  brush.lineWidth = 0.7;
  brush.beginPath();
  for (const drop of motes) {
    const y = (drop.y * height + time * (72 + drop.speed * 75)) % height;
    const x = (drop.x * width - y * 0.13 + width) % width;
    brush.moveTo(x, y);
    brush.lineTo(x - 1.8, y + 8 + drop.size * 9);
  }
  brush.stroke();
}

function animate(now) {
  const elapsed = previousFrame === null ? 1 / 60 : Math.min((now - previousFrame) / 1000, 0.1);
  previousFrame = now;
  time += elapsed;
  paint(false, elapsed);
  frame = requestAnimationFrame(animate);
}

function refreshCanvas() {
  if (!brush) return;
  cancelAnimationFrame(frame);
  previousFrame = null;
  if (document.hidden) return;
  if (reducedMotion.matches) {
    paint(true);
  } else {
    frame = requestAnimationFrame(animate);
  }
}

/* UI bindings */
const ui = {
  moods: [...document.querySelectorAll(".mood")],
  channels: document.querySelector("#channels"),
  duration: document.querySelector("#duration"),
  play: document.querySelector("#play"),
  progress: document.querySelector("#progress"),
  note: document.querySelector("#note"),
  random: document.querySelector("#random"),
  share: document.querySelector("#share"),
  shareStatus: document.querySelector("#share-status"),
  roomStatus: document.querySelector("#room-status"),
  statusText: document.querySelector("#status-text"),
  sessionStatus: document.querySelector("#session-status"),
};

function renderSession() {
  const playing = session.phase === "playing";
  const audible = playing && mix.levels.some(Boolean);
  ui.roomStatus.dataset.playing = audible;
  ui.statusText.textContent = audible ? "Sound on" : "Sound off";
  ui.play.disabled = audioPending;
  ui.play.querySelector("use").setAttribute("href", playing ? "#i-pause" : "#i-play");
  ui.play.querySelector("span").textContent = playing ? "Pause" : session.phase === "paused" ? "Resume" : "Start session";
  if (audioError) {
    ui.sessionStatus.textContent = "Audio couldn’t start. Try again.";
  } else {
    const labels = {
      idle: "Ready when you are.",
      playing: mix.duration ? "Session in progress" : "Untimed session",
      paused: "Session paused",
      complete: "Session complete",
    };
    ui.sessionStatus.textContent = labels[session.phase];
  }
}

const controls = sounds.map((sound, index) => {
  const channel = document.createElement("div");
  channel.className = "channel";
  channel.innerHTML = `
    <span class="channel-icon" aria-hidden="true"><svg><use href="#i-${sound.icon}"/></svg></span>
    <label class="channel-label" for="level-${index}"><span>${sound.name}</span><output aria-hidden="true"></output></label>
    <input id="level-${index}" type="range" min="0" max="100" aria-describedby="volume-help">
  `;
  ui.channels.append(channel);
  const slider = channel.querySelector("input");
  const icon = channel.querySelector(".channel-icon");
  const image = icon.querySelector("use");
  const output = channel.querySelector("output");
  slider.title = "Drag to adjust. Tap the sound icon or press Space to mute or restore.";

  function updateVolume(level) {
    if (level) mix.restore[index] = level;
    mix.levels[index] = level;
    control.render();
    audio.applyMix();
    renderSession();
    saveMix();
  }

  function toggleMute() {
    updateVolume(mix.levels[index] ? 0 : mix.restore[index]);
  }

  slider.addEventListener("input", () => updateVolume(slider.valueAsNumber));
  slider.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) toggleMute();
  });
  slider.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || event.clientX > icon.getBoundingClientRect().right + 4) return;
    event.preventDefault();
    slider.focus({ preventScroll: true });
    toggleMute();
  });

  const control = {
    render() {
      const level = mix.levels[index];
      channel.dataset.muted = level === 0;
      slider.value = level;
      slider.style.setProperty("--volume", `${level}%`);
      slider.setAttribute("aria-valuetext", level ? `${level}%` : "Muted");
      image.setAttribute("href", `#i-${level ? sound.icon : "muted"}`);
      output.value = `${level}%`;
    },
  };
  return control;
});

function renderMix() {
  document.documentElement.dataset.mood = mix.mood;
  ui.moods.forEach((button) => button.setAttribute("aria-pressed", button.dataset.mood === mix.mood));
  ui.duration.value = mix.duration;
  ui.note.textContent = `“${mix.note}”`;
  controls.forEach((control) => control.render());
  audio.applyMix();
  if (reducedMotion.matches && brush) paint(true);
  renderSession();
}

function selectMood(mood) {
  mix.mood = mood;
  mix.levels = moods[mood].levels.slice();
  mix.restore = mix.levels.map((level) => level || 30);
  mix.note = moods[mood].note;
}

ui.moods.forEach((button) => button.addEventListener("click", () => {
  selectMood(button.dataset.mood);
  renderMix();
  saveMix();
}));

function choose(values) {
  return values[Math.floor(Math.random() * values.length)];
}

ui.random.addEventListener("click", () => {
  selectMood(choose(Object.keys(moods).filter((key) => key !== mix.mood)));
  mix.levels = sounds.map(() => choose([0, 12, 25, 38, 52, 66, 80]));
  if (!mix.levels.some(Boolean)) mix.levels[choose([0, 1, 2, 3])] = 55;
  mix.restore = mix.levels.map((level) => level || 30);
  mix.note = choose(notes.filter((note) => note !== ui.note.textContent.slice(1, -1)));
  setDuration(choose(durations.filter((duration) => duration !== mix.duration)));
  renderMix();
  saveMix();
});

ui.duration.addEventListener("change", () => {
  setDuration(Number(ui.duration.value));
  renderMix();
  saveMix();
});
ui.play.addEventListener("click", toggleSession);
let shareReset = 0;

ui.share.addEventListener("click", async () => {
  const caption = ui.share.querySelector("span");
  const url = shareURL();
  clearTimeout(shareReset);
  try {
    await navigator.clipboard.writeText(url);
    caption.textContent = "Link copied";
    ui.shareStatus.textContent = "Mix link copied to your clipboard.";
  } catch {
    history.replaceState(null, "", url);
    caption.textContent = "Link in address bar";
    ui.shareStatus.textContent = "Copy the mix link from the address bar.";
  }
  shareReset = setTimeout(() => {
    caption.textContent = "Copy mix link";
    ui.shareStatus.textContent = "";
  }, 2400);
});

window.addEventListener("resize", resizeCanvas);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) updateClock();
  refreshCanvas();
});
reducedMotion.addEventListener("change", refreshCanvas);
window.addEventListener("pagehide", () => {
  cancelAnimationFrame(frame);
  clearInterval(session.interval);
  clearTimeout(shareReset);
  if (session.phase === "playing") {
    session.elapsed += Date.now() - session.started;
    session.phase = "paused";
  }
  audio.stop(0);
});
window.addEventListener("pageshow", () => {
  updateClock();
  renderSession();
  refreshCanvas();
});

renderMix();
resizeCanvas();
saveMix();
