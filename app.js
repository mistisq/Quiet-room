"use strict";

/* Presets and saved mixes */
const moods = {
  focus: { levels: [60, 32, 0, 18], light: [145, 104, 205], rain: 0, embers: 0, mist: 0.2, note: "One thing at a time is enough." },
  rain: { levels: [25, 76, 0, 28], light: [74, 137, 198], rain: 1, embers: 0, mist: 0.15, note: "Let the rain fill the space." },
  warm: { levels: [23, 10, 62, 14], light: [200, 110, 73], rain: 0, embers: 1, mist: 0.14, note: "Leave a little space at the end of the day." },
  calm: { levels: [37, 0, 12, 55], light: [72, 159, 144], rain: 0, embers: 0, mist: 0.31, note: "There is nowhere else you need to be right now." },
};
const sounds = [
  { name: "Brown noise", icon: "noise", file: "brown-noise.mp3", detail: "A steady, low rumble." },
  { name: "Rain", icon: "rain", file: "rain.mp3", detail: "Light drops over a steady rain bed." },
  { name: "Fireplace", icon: "ember", file: "fireplace.mp3", detail: "Soft crackles with the occasional pop." },
  { name: "Wind & surf", icon: "wind", file: "wind-lake.mp3", detail: "Wind and water recorded at a lake." },
];
const notes = [
  "Take the next small step.",
  "There is time for a slower breath.",
  "Let the room be still for a moment.",
  "You can begin again from here.",
  "A little quiet goes a long way.",
];
const durations = [25, 45, 90, 0];
const moodFadeMs = 950;
document.documentElement.style.setProperty("--mood-duration", `${moodFadeMs}ms`);
const storageKey = "quiet-room-mix-v1";
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isVolume = (value) => Number.isInteger(value) && value >= 0 && value <= 100;

function readMix() {
  let saved;
  try {
    saved = JSON.parse(new URLSearchParams(location.hash.slice(1)).get("mix"));
  } catch {
    // A shared link may have been edited.
  }
  if (!Object.hasOwn(moods, saved?.mood)) {
    try {
      saved = JSON.parse(localStorage.getItem(storageKey));
    } catch {
      // Storage can be unavailable.
    }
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

let pendingSave = 0;

function queueMixSave() {
  clearTimeout(pendingSave);
  pendingSave = setTimeout(saveMix, 180);
}

function saveMix() {
  clearTimeout(pendingSave);
  pendingSave = 0;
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

/* Web Audio engine */
class SoundEngine {
  constructor() {
    this.context = null;
    this.suspendTimer = 0;
    this.layerFades = sounds.map(() => ({ end: 0, start: 0, values: [0] }));
  }

  async start() {
    if (!this.context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      this.context = new Audio();
    }
    clearTimeout(this.suspendTimer);
    await this.context.resume();
    this.loading ??= this.build();
    await this.loading;
    this.applyMix();
    this.ramp(this.master.gain, 0.78, 0.22);
  }

  async build() {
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

    const Decoder = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const decoder = Decoder ? new Decoder(1, 1, Math.min(audio.sampleRate, 24000)) : audio;
    const recorded = await Promise.all(sounds.map(({ file }) => this.loadRecording(file, decoder)));
    recorded.forEach((buffer, index) => {
      if (buffer) {
        const loopStart = this.blendLoop(buffer, 0.65);
        this.loop(buffer, loopStart).connect(this.layers[index]);
      } else {
        this.connectFallback(index);
      }
    });
  }

  async loadRecording(file, decoder) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(`sounds/${file}`, { signal: controller.signal });
      if (!response.ok) return null;
      const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
      return buffer.duration > 1.3 ? buffer : null;
    } catch {
      // The synthesized layer keeps the mixer usable offline or with a missing file.
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  connectFallback(index) {
    const output = this.layers[index];
    switch (index) {
      case 0:
        this.loop(this.noise("brown", 9))
          .connect(this.filter("highpass", 55))
          .connect(this.filter("lowpass", 520))
          .connect(output);
        break;
      case 1:
        this.loop(this.noise("rain", 17))
          .connect(this.filter("highpass", 680))
          .connect(this.filter("lowpass", 6800))
          .connect(output);
        break;
      case 2:
        this.loop(this.noise("fire", 19))
          .connect(this.filter("highpass", 235))
          .connect(this.filter("lowpass", 3900))
          .connect(output);
        break;
      case 3: {
        const surf = this.filter("lowpass", 650);
        const swell = this.context.createGain();
        swell.gain.value = 0.62;
        this.loop(this.noise("surf", 15)).connect(surf)
          .connect(this.filter("highpass", 115)).connect(swell).connect(output);
        this.modulate(surf.frequency, 0.084, 265);
        this.modulate(swell.gain, 0.084, 0.34);
        break;
      }
    }
  }

  noise(kind, seconds) {
    const audio = this.context;
    const rate = Math.min(audio.sampleRate, 24000);
    const seam = Math.round(rate * 0.12);
    const buffer = audio.createBuffer(kind === "brown" ? 1 : 2, Math.round(seconds * rate) + seam, rate);
    const lowDecay = Math.exp(-2 * Math.PI * 125 / rate);
    const midDecay = Math.exp(-2 * Math.PI * 1230 / rate);
    const lowInput = Math.sqrt(1 - lowDecay ** 2);
    const midInput = Math.sqrt(1 - midDecay ** 2);

    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      let low = 0;
      let mid = 0;
      for (let i = 0; i < samples.length; i++) {
        const white = Math.random() * 2 - 1;
        low = low * lowDecay + white * lowInput;
        mid = mid * midDecay + white * midInput;
        switch (kind) {
          case "brown":
            samples[i] = low * 0.35;
            break;
          case "rain":
            samples[i] = white * 0.17 + mid * 0.05;
            break;
          case "fire":
            samples[i] = mid * 0.046 + white * 0.013;
            break;
          case "surf":
            samples[i] = low * 0.19 + mid * 0.17 + white * 0.035;
            break;
        }
      }
      if (kind === "rain" || kind === "fire") this.addImpacts(samples, rate, kind === "rain");
    }
    this.blendLoop(buffer, 0.12);
    return buffer;
  }

  blendLoop(buffer, seconds) {
    // Blend into the opening samples, then loop from the end of that overlap.
    const seam = Math.round(buffer.sampleRate * seconds);
    const tail = buffer.length - seam;
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let i = 0; i < seam; i++) {
        const phase = i / (seam - 1) * Math.PI / 2;
        samples[tail + i] = samples[tail + i] * Math.cos(phase) + samples[i] * Math.sin(phase);
      }
    }
    return seam / buffer.sampleRate;
  }

  addImpacts(samples, rate, rain) {
    const attack = Math.round(rate * (rain ? 0.002 : 0.0008));
    const color = 1 - Math.exp(-2 * Math.PI * (rain ? 3100 : 2000) / rate);
    let start = 0;
    while (start < samples.length) {
      const spacing = rain ? 0.012 + Math.random() * 0.077 : 0.035 + Math.random() ** 2 * 0.32;
      start += Math.round(rate * spacing);
      const decay = rate * (rain ? 0.008 + Math.random() * 0.012 : 0.004 + Math.random() * 0.016);
      const length = Math.min(Math.ceil(decay * 6), samples.length - start);
      const pitch = (rain ? 1000 + Math.random() * 1650 : 250 + Math.random() * 430) * 2 * Math.PI / rate;
      const strength = rain ? 0.09 + Math.random() * 0.13 : 0.25 + Math.random() * 0.32;
      let filtered = 0;
      for (let i = 0; i < length; i++) {
        filtered += (Math.random() * 2 - 1 - filtered) * color;
        const envelope = Math.min(1, i / attack) * Math.exp(-i / decay);
        const impact = filtered * 0.76 + Math.sin(pitch * i) * (rain ? 0.24 : 0.36);
        samples[start + i] += impact * envelope * strength;
      }
    }
  }

  loop(buffer, loopStart = Math.round(buffer.sampleRate * 0.12) / buffer.sampleRate) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = loopStart;
    source.start(0, source.loopStart);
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

  applyMix(duration = 0.07) {
    if (!this.layers) return;
    const gains = [0.53, 0.88, 0.97, 0.71];
    const now = this.context.currentTime;
    this.layers.forEach((layer, index) => {
      const target = gains[index] * (mix.levels[index] / 100) ** 1.4;
      const previous = this.layerFades[index];
      if (target === previous.values.at(-1)) return;

      // Read the scheduled gain at this instant so a new selection can interrupt it.
      let level = previous.values.at(-1);
      if (now < previous.end) {
        const position = clamp((now - previous.start) / (previous.end - previous.start), 0, 1);
        const step = position * (previous.values.length - 1);
        const lower = Math.min(Math.floor(step), previous.values.length - 2);
        level = previous.values[lower] + (previous.values[lower + 1] - previous.values[lower]) * (step - lower);
      }
      const param = layer.gain;
      param.cancelScheduledValues(now);
      param.setValueAtTime(level, now);
      const steps = duration > 0.1 ? 12 : 1;
      const values = [level];
      for (let step = 1; step <= steps; step++) {
        const progress = step / steps;
        const phase = progress * Math.PI / 2;
        const next = step === steps ? target : Math.hypot(level * Math.cos(phase), target * Math.sin(phase));
        values.push(next);
        param.linearRampToValueAtTime(next, now + duration * progress);
      }
      this.layerFades[index] = { start: now, end: now + duration, values };
    });
  }

  stop(fadeSeconds = 0.32) {
    if (!this.master) return;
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
let pageHidden = false;

function updateClock() {
  const length = mix.duration * 60_000;
  const elapsed = session.elapsed + (session.phase === "playing" ? Date.now() - session.started : 0);
  session.progress = length ? clamp(elapsed / length, 0, 1) : 0;
  ui.progress.value = session.progress * 100;
  if (mix.duration) {
    const percent = Math.floor(session.progress * 100);
    const description = `${percent}% complete`;
    if (ui.progress.getAttribute("aria-valuetext") !== description) {
      ui.progress.setAttribute("aria-valuetext", description);
    }
  }
  if (reducedMotion.matches && brush && !document.hidden) paint(performance.now(), true);
  if (session.phase === "playing" && length && session.progress >= 1) {
    session.phase = "complete";
    session.elapsed = length;
    clearInterval(session.interval);
    audio.stop(4.5);
    renderSession();
  } else {
    renderSessionStatus();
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
    if (pageHidden) {
      audio.stop(0);
      return;
    }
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
let atmosphereMood = mix.mood;
let previousPalette = moods[atmosphereMood];
let moodChangedAt = -moodFadeMs;
let dusk = 0;
let width = 1;
let height = 1;
let frame = 0;
let previousFrame = null;
let nextPaint = 0;
const frameInterval = 1000 / 60;
let time = 0;
let emberLift = 0;
const motes = Array.from({ length: 56 }, () => ({
  x: Math.random(), y: Math.random(), size: 0.45 + Math.random() * 1.1,
  speed: 0.5 + Math.random(),
}));
const moteGroups = Array.from({ length: 7 }, (_, index) => ({
  phase: index * Math.PI * 2 / 7,
  particles: motes.slice(index * 8, (index + 1) * 8),
}));

function resizeCanvas() {
  if (!brush) return;
  // Soft lighting and distant particles do not need a full-resolution backing store.
  const ratio = 0.65;
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  brush.setTransform(ratio, 0, 0, ratio, 0, 0);
  refreshCanvas();
}

const glowSize = 128;
const glowMask = document.createElement("canvas");
glowMask.width = glowMask.height = glowSize;
const maskBrush = glowMask.getContext("2d");
const glowSprite = document.createElement("canvas");
glowSprite.width = glowSprite.height = glowSize;
const spriteBrush = glowSprite.getContext("2d");
let glowColor = "";

if (maskBrush) {
  const center = glowSize / 2;
  const fade = maskBrush.createRadialGradient(center, center, 0, center, center, center);
  fade.addColorStop(0, "rgb(255 255 255)");
  fade.addColorStop(0.53, "rgb(255 255 255 / 0.34)");
  fade.addColorStop(1, "rgb(255 255 255 / 0)");
  maskBrush.fillStyle = fade;
  maskBrush.fillRect(0, 0, glowSize, glowSize);
}

function tintGlow(color) {
  if (!spriteBrush || glowColor === color) return;
  glowColor = color;
  spriteBrush.clearRect(0, 0, glowSize, glowSize);
  spriteBrush.drawImage(glowMask, 0, 0);
  spriteBrush.globalCompositeOperation = "source-in";
  spriteBrush.fillStyle = `rgb(${color})`;
  spriteBrush.fillRect(0, 0, glowSize, glowSize);
  spriteBrush.globalCompositeOperation = "source-over";
}

function glow(x, y, radius, opacity, verticalScale) {
  brush.globalAlpha = opacity;
  const height = radius * verticalScale;
  brush.drawImage(glowSprite, x - radius, y - height, radius * 2, height * 2);
  brush.globalAlpha = 1;
}

function paletteAt(now) {
  const progress = clamp((now - moodChangedAt) / moodFadeMs, 0, 1);
  const target = moods[atmosphereMood];
  if (progress === 1 || reducedMotion.matches) return target;
  const ease = progress * progress * (3 - 2 * progress);
  return {
    light: target.light.map((value, index) => previousPalette.light[index] + (value - previousPalette.light[index]) * ease),
    rain: previousPalette.rain + (target.rain - previousPalette.rain) * ease,
    embers: previousPalette.embers + (target.embers - previousPalette.embers) * ease,
    mist: previousPalette.mist + (target.mist - previousPalette.mist) * ease,
  };
}

function changeAtmosphere(mood, now) {
  if (mood === atmosphereMood) return;
  previousPalette = paletteAt(now);
  atmosphereMood = mood;
  moodChangedAt = now;
}

function paint(now, still = false, elapsed = 0) {
  const { light, rain, embers, mist } = paletteAt(now);
  const ease = still ? 1 : 1 - Math.exp(-elapsed * 0.9);
  dusk += (session.progress - dusk) * ease;
  const color = light.map((value, index) => Math.round(value + ([214, 118, 82][index] - value) * dusk * 0.58)).join(",");
  const extent = Math.max(width, height);
  brush.clearRect(0, 0, width, height);
  brush.fillStyle = `rgba(${color},${0.078 + 0.068 * dusk})`;
  brush.fillRect(0, 0, width, height);
  tintGlow(color);
  glow(width * (0.52 + 0.04 * Math.sin(time * 0.15)), height * 0.56, extent * 0.64, 0.41, 0.56);
  glow(width * (0.31 + 0.11 * Math.sin(time * 0.095)), height * 0.76, extent * 0.56, mist, 0.26);
  glow(width * 0.74, height * 0.4, extent * 0.35, 0.19, 0.67);
  if (still) return;

  const moteColor = [229, Math.round(216 - embers * 47), Math.round(252 - embers * 142)].join(",");
  emberLift += elapsed * embers * 6;
  brush.fillStyle = `rgb(${moteColor})`;
  const intensity = (1 - rain * 0.73) * (1 + embers * 0.65);
  for (const { phase, particles } of moteGroups) {
    const drift = Math.sin(time * 0.12 + phase) * 19;
    brush.globalAlpha = (0.18 + Math.sin(time * 0.47 + phase) * 0.1) * intensity;
    brush.beginPath();
    for (const mote of particles) {
      const x = (mote.x * width + drift + width) % width;
      const y = (mote.y * height - ((time + emberLift) * mote.speed) % height + height) % height;
      brush.moveTo(x + mote.size, y);
      brush.arc(x, y, mote.size, 0, Math.PI * 2);
    }
    brush.fill();
  }
  brush.globalAlpha = 1;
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
  frame = requestAnimationFrame(animate);
  if (now + 1 < nextPaint) return;
  if (previousFrame === null) nextPaint = now;
  nextPaint += Math.max(1, Math.floor((now - nextPaint) / frameInterval) + 1) * frameInterval;
  const elapsed = previousFrame === null ? 1 / 60 : Math.min((now - previousFrame) / 1000, 0.1);
  previousFrame = now;
  time += elapsed;
  paint(now, false, elapsed);
}

function refreshCanvas() {
  if (!brush) return;
  cancelAnimationFrame(frame);
  previousFrame = null;
  nextPaint = 0;
  if (document.hidden) return;
  if (reducedMotion.matches) {
    paint(performance.now(), true);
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

function renderSoundStatus() {
  const audible = session.phase === "playing" && mix.levels.some(Boolean);
  if (ui.roomStatus.dataset.playing === String(audible)) return;
  ui.roomStatus.dataset.playing = audible;
  ui.statusText.textContent = audible ? "Sound on" : "Sound off";
}

function renderSession() {
  const playing = session.phase === "playing";
  renderSoundStatus();
  ui.play.disabled = audioPending;
  ui.play.querySelector("use").setAttribute("href", playing ? "#i-pause" : "#i-play");
  ui.play.querySelector("span").textContent = playing ? "Pause" : session.phase === "paused" ? "Resume" : "Start session";
  ui.progress.toggleAttribute("hidden", !mix.duration);
  renderSessionStatus();
}

function renderSessionStatus() {
  const labels = {
    idle: "Ready when you are.",
    playing: mix.duration
      ? session.progress >= 0.9 ? "Winding down" : "Session in progress"
      : "Untimed session",
    paused: "Session paused",
    complete: "Session complete",
  };
  const status = audioError ? "Audio couldn’t start. Try again."
    : audioPending ? "Loading audio…" : labels[session.phase];
  if (ui.sessionStatus.textContent !== status) ui.sessionStatus.textContent = status;
}

const controls = sounds.map((sound, index) => {
  const channel = document.createElement("div");
  channel.className = "channel";
  channel.innerHTML = `
    <span class="channel-icon" aria-hidden="true"><svg><use href="#i-${sound.icon}"/></svg></span>
    <label class="channel-label" for="level-${index}"><span>${sound.name}</span><output aria-hidden="true"></output></label>
    <span class="sr-only" id="level-detail-${index}">${sound.detail}</span>
    <input id="level-${index}" type="range" min="0" max="100" aria-describedby="level-detail-${index} volume-help">
  `;
  ui.channels.append(channel);
  const slider = channel.querySelector("input");
  const icon = channel.querySelector(".channel-icon");
  const image = icon.querySelector("use");
  const output = channel.querySelector("output");
  slider.title = `${sound.detail} Tap the sound icon or press Space to mute or restore.`;

  function updateVolume(level) {
    if (level) mix.restore[index] = level;
    mix.levels[index] = level;
    control.render();
    audio.applyMix();
    renderSoundStatus();
    queueMixSave();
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

function renderMix(fadeSeconds) {
  const now = performance.now();
  changeAtmosphere(mix.mood, now);
  document.documentElement.dataset.mood = mix.mood;
  ui.moods.forEach((button) => button.setAttribute("aria-pressed", button.dataset.mood === mix.mood));
  renderDuration();
  ui.note.textContent = `“${mix.note}”`;
  controls.forEach((control) => control.render());
  audio.applyMix(fadeSeconds);
  if (reducedMotion.matches && brush) paint(now, true);
  renderSession();
}

function selectMood(mood) {
  mix.mood = mood;
  mix.levels = moods[mood].levels.slice();
  mix.restore = mix.levels.map((level) => level || 30);
  mix.note = moods[mood].note;
}

ui.moods.forEach((button) => button.addEventListener("click", () => {
  if (mix.mood === button.dataset.mood) return;
  selectMood(button.dataset.mood);
  renderMix(moodFadeMs / 1000);
  queueMixSave();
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
  renderMix(moodFadeMs / 1000);
  queueMixSave();
});

const durationList = document.querySelector("#duration-options");
const durationOptions = [...durationList.querySelectorAll("[role=option]")];
const durationValue = document.querySelector("#duration-value");
let activeDuration = 0;

function renderDuration() {
  for (const option of durationOptions) {
    const selected = Number(option.dataset.minutes) === mix.duration;
    option.setAttribute("aria-selected", selected);
    if (selected) durationValue.textContent = option.textContent;
  }
}

function highlightDuration(index) {
  activeDuration = clamp(index, 0, durationOptions.length - 1);
  durationOptions.forEach((option, position) => option.toggleAttribute("data-active", position === activeDuration));
  ui.duration.setAttribute("aria-activedescendant", durationOptions[activeDuration].id);
}

function showDurations(open) {
  durationList.hidden = !open;
  ui.duration.setAttribute("aria-expanded", open);
  if (open) {
    highlightDuration(durationOptions.findIndex((option) => Number(option.dataset.minutes) === mix.duration));
  } else {
    ui.duration.removeAttribute("aria-activedescendant");
  }
}

function chooseDuration(option) {
  const duration = Number(option.dataset.minutes);
  showDurations(false);
  if (duration === mix.duration) return;
  setDuration(duration);
  renderMix();
  saveMix();
}

ui.duration.addEventListener("click", () => showDurations(durationList.hidden));
ui.duration.addEventListener("blur", () => showDurations(false));
durationList.addEventListener("pointerdown", (event) => event.preventDefault());
durationList.addEventListener("click", (event) => {
  const option = event.target.closest("[role=option]");
  if (option) chooseDuration(option);
});
document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest(".duration")) showDurations(false);
});
ui.duration.addEventListener("keydown", (event) => {
  const { key } = event;
  if (key === "Escape" && !durationList.hidden) {
    event.preventDefault();
    showDurations(false);
  } else if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
    event.preventDefault();
    if (durationList.hidden) showDurations(true);
    else if (key === "Home") highlightDuration(0);
    else if (key === "End") highlightDuration(durationOptions.length - 1);
    else highlightDuration(activeDuration + (key === "ArrowDown" ? 1 : -1));
  } else if ((key === "Enter" || key === " ") && !durationList.hidden) {
    event.preventDefault();
    chooseDuration(durationOptions[activeDuration]);
  }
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
  if (document.hidden) {
    if (pendingSave) saveMix();
  } else {
    updateClock();
  }
  refreshCanvas();
});
reducedMotion.addEventListener("change", refreshCanvas);
window.addEventListener("pagehide", () => {
  pageHidden = true;
  if (pendingSave) saveMix();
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
  pageHidden = false;
  updateClock();
  renderSession();
  refreshCanvas();
});

renderMix();
resizeCanvas();
saveMix();
