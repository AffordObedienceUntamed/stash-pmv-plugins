// The next scene, ready before you get there: its data, its own <video> – loaded, at the right spot, first picture
// decoded – so that going on is a cut, not a wait. The player says which scenes to keep ready (keepReady: the next and
// the previous one) and takes the finished <video> over (takeReady). Nothing here counts as watched: plays and resume
// points come from the player's own listeners, which only exist once it has taken the video over.

import { getScene } from "./api.js";
import { bestMarkersNow } from "./standings.js";

// Stash's live transcodes: no length, can't be seeked, and an ffmpeg runs in Stash for each one
export const isLiveUrl = (u) => /[?&]resolution=/.test(u || "");
export const withStart = (u, sec) => u + (u.includes("?") ? "&" : "?") + "start=" + Math.floor(sec);

// Direct stream first, then the transcodes; idx = the one to begin with (the quality you picked)
export function sourcesOf(x, prefs) {
  const streams = (x.sceneStreams || []).filter((s) => /mp4|webm/.test(s.mime_type || s.url));
  const sources = [x.paths.stream, ...streams.map((s) => s.url)].filter(Boolean);
  const picked = prefs.quality && streams.find((s) => s.label === prefs.quality);
  return { streams, sources, idx: picked ? Math.max(0, sources.indexOf(picked.url)) : 0 };
}

// Where a scene begins: at `handoff` (a link with a time, back from the mini player), at a random spot, at the
// beginning, or where it was stopped. at = the second itself, the rest is what the player's hint needs.
export function startOf(x, prefs, handoff = null) {
  const dur = (x.files[0] || {}).duration || 0;
  const b = bestMarkersNow();
  const best = b ? (x.scene_markers || []).filter((m) => b.has(m.id)) : [];
  // Random start ("just looking around"): a best moment from Versus if this scene has one, else between 5 % and 85 %
  const randomAt =
    prefs.randomStart && handoff == null && (best.length || dur > 20)
      ? best.length ? Math.max(0.01, best[Math.floor(Math.random() * best.length)].seconds) : dur * (0.05 + Math.random() * 0.8)
      : 0;
  // "Always start from the beginning": the saved point is ignored (and left alone in Stash); the hint offers it as a button
  const savedAt = x.resume_time && dur && x.resume_time > 5 && x.resume_time < dur * 0.95 ? x.resume_time : 0;
  const fromBeginning = !!prefs.fromStart && !randomAt && handoff == null && !!savedAt;
  const resumeAt = !randomAt && !fromBeginning && handoff == null ? savedAt : 0;
  return { randomAt, savedAt, fromBeginning, resumeAt, at: handoff != null ? handoff : randomAt || resumeAt };
}

// Give a video element back: stops the download and frees the decoder
export function freeVideo(v) {
  v.pause();
  v.removeAttribute("src");
  v.load();
}

const sigOf = (prefs) => [prefs.quality || "", !!prefs.randomStart, !!prefs.fromStart].join("|"); // (what decides source and spot)
const ready = new Map(); // scene id → { id, sig, x, start, v, srcIdx, tcOff, data, settled, held, near, gone }

function openSource(p, i) {
  const { sources } = sourcesOf(p.x, {});
  const dur = (p.x.files[0] || {}).duration || 0;
  p.srcIdx = i;
  // a live transcode costs Stash a running ffmpeg: only shortly before it is needed
  if (isLiveUrl(sources[i]) && !p.near) {
    p.held = true;
    if (p.v) freeVideo(p.v);
    p.v = null;
    return p.settle();
  }
  p.held = false;
  if (!p.v) {
    p.v = document.createElement("video");
    p.v.className = "kb-video";
    p.v.playsInline = true;
    p.v.preload = "auto";
    p.onError = () => {
      if (p.srcIdx < sources.length - 1) return openSource(p, p.srcIdx + 1);
      p.v = null; // can't be played: the player tries again itself and says so
      p.settle();
    };
    p.v.addEventListener("error", p.onError);
    p.v.addEventListener("canplaythrough", p.settle);
  }
  const at = p.start.at;
  p.tcOff = isLiveUrl(sources[i]) && dur > 0 && at > 2 ? Math.floor(at) : 0;
  p.v.src = p.tcOff ? withStart(sources[i], p.tcOff) : sources[i];
  if (!p.tcOff && at > 0) p.v.currentTime = at;
}

function prepare(id, prefs, near) {
  const p = { id, sig: sigOf(prefs), near, v: null, srcIdx: 0, tcOff: 0 };
  p.settled = new Promise((res) => (p.settle = res));
  setTimeout(p.settle, 6000); // (a slow one doesn't hold up the other)
  p.data = getScene(id).then((x) => {
    p.x = x;
    if (!x || p.gone) return p.settle();
    p.start = startOf(x, prefs);
    if (navigator.connection && navigator.connection.saveData) return p.settle(); // (data saver: only the scene's data)
    openSource(p, sourcesOf(x, prefs).idx);
  }).catch(() => {
    p.failed = true;
    p.settle();
  });
  return p;
}

function drop(p) {
  p.gone = true;
  if (p.v) {
    p.v.removeEventListener("error", p.onError);
    freeVideo(p.v);
  }
  p.v = null;
}

// These scenes stay ready (in this order, one after another), everything else is given back; [] = nothing.
// near: the video that is on now is almost over
let round = 0;
export async function keepReady(ids, prefs = {}, near = false) {
  const mine = ++round;
  const sig = sigOf(prefs);
  for (const [id, p] of ready) {
    if (ids.includes(id) && p.sig === sig && !p.failed) continue;
    drop(p);
    ready.delete(id);
  }
  for (const id of ids) {
    if (mine !== round) return;
    const soon = near && id === ids[0];
    let p = ready.get(id);
    if (!p) ready.set(id, (p = prepare(id, prefs, soon)));
    else if (soon && !p.near) {
      p.near = true;
      if (p.held) openSource(p, p.srcIdx);
    }
    await p.settled;
  }
}

// Could this scene go on at once?
export const isReady = (id) => {
  const p = ready.get(id);
  return !!(p && p.v && p.v.readyState >= 3 && !p.v.seeking);
};

// It's the one: it starts now (silent), while the player around it is still being built – that saves the time a video needs to get going
export function headStart(id) {
  if (!isReady(id)) return;
  const { v } = ready.get(id);
  v.volume = 0;
  v.play().catch(() => {}); // (not allowed: the player notices when it tries itself)
}

// The player takes a scene over (null = nothing prepared). `v` may still be loading, or missing if the settings
// that decide source and spot have changed meanwhile – the data is good either way.
export async function takeReady(id, prefs) {
  const p = ready.get(id);
  if (!p) return null;
  ready.delete(id);
  await p.data;
  if (p.failed) return null;
  const v = p.v;
  if (v) {
    v.removeEventListener("error", p.onError);
    if (p.sig !== sigOf(prefs) || v.error) {
      drop(p);
      return { x: p.x };
    }
  }
  return v ? { x: p.x, v, start: p.start, srcIdx: p.srcIdx, tcOff: p.tcOff } : { x: p.x };
}

// Tells when a video really shows its picture (and is running, if it should): then the one before can go.
// now() ends the waiting (it can't be played, starting isn't allowed …)
export function whenDrawn(v, runs, max = 10000) {
  let now;
  const shown = new Promise((res) => {
    let over = false;
    const evs = ["playing", "canplay", "seeked"];
    const ok = () => v.readyState >= 3 && !v.seeking && (!runs || !v.paused);
    const perFrame = !!v.requestVideoFrameCallback;
    const frame = () => {
      if (over) return;
      if (ok()) requestAnimationFrame(now); // (one more: the video has only just been put into the page, it must have been painted there once)
      else v.requestVideoFrameCallback(frame);
    };
    // no picture callbacks in a hidden tab, in older browsers, or for a video that just stands there
    const check = () => {
      if (over || !ok()) return;
      if (document.hidden) now();
      else if (!perFrame || !runs) requestAnimationFrame(() => requestAnimationFrame(now));
    };
    const cap = setTimeout(() => now(), max);
    now = () => {
      if (over) return;
      over = true;
      clearTimeout(cap);
      evs.forEach((e) => v.removeEventListener(e, check));
      document.removeEventListener("visibilitychange", check);
      res();
    };
    evs.forEach((e) => v.addEventListener(e, check));
    document.addEventListener("visibilitychange", check);
    if (perFrame) v.requestVideoFrameCallback(frame);
    check();
  });
  return { shown, now };
}
