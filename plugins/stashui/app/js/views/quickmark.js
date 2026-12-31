// B in the player: the marker is saved at once, and this small bar over the video changes its tag while it keeps playing.
// A number picks one of the tags used last, Enter searches, Shift+number locks a tag so later markers get it straight away.

import { esc, errorToast, store, fmtDuration } from "../ui.js";
import { t } from "../i18n.js";
import { gql } from "../api.js";
import { recentTags, rememberTags } from "../markeredit.js";
import { tagPicker, tagsCache } from "./tagpicker.js";

const LOCK = "markerLock"; // { id, name } or null
const STAYS = 5000; // ms until an untouched bar goes away

export const lockedTag = () => store.get(LOCK, null);
export const unlockTag = () => store.set(LOCK, null);

// While B is held: where the part starts. Returns remove().
export function showMarking(host, at) {
  const el = document.createElement("div");
  el.className = "kb-qmark is-rec";
  el.textContent = "● " + t("Marking from {time}", { time: fmtDuration(at) });
  host.appendChild(el);
  return () => el.remove();
}

// marker: a promise of the new marker (the bar is there at once, so a quick number key can't end up as a star rating).
// onChange(marker): after its tag changed. say(note): a short notice on the picture. Returns { key(e), close() }.
export function openQuickMark({ host, back, at, end, scene, marker, onChange, say, onClose }) {
  const lock = lockedTag();
  const tags = lock ? [] : recentTags().slice(0, 6);
  const time = fmtDuration(at) + (end != null ? "–" + fmtDuration(end) : "");
  const el = document.createElement("div");
  el.className = "kb-qmark";
  el.setAttribute("role", "toolbar");
  el.innerHTML = lock
    ? `<b>● ${time}</b><span>🔒 ${esc(lock.name)}</span><button type="button" data-unlock><kbd>0</kbd>${t("Unlock")}</button>`
    : `<b>● ${time}</b>${tags.map((x, i) => `<span class="kb-qmark-tag"><button type="button" data-pick="${i}"><kbd>${i + 1}</kbd>${esc(x.name)}</button><button type="button" data-lock="${i}" title="${t("Lock this tag (Shift+number)")}" aria-label="${t("Lock this tag (Shift+number)")}">🔒</button></span>`).join("")}<button type="button" data-search><kbd>Enter</kbd>${t("Search")}</button><small>${tags.length ? t("Shift+number locks") + " · " : ""}${t("Esc closes")}</small><div class="kb-tagpick" data-find hidden></div>`;
  host.appendChild(el);
  // loaded before Enter: a name typed while the list is still coming wouldn't be highlighted, and Enter would do nothing
  if (!lock) tagsCache().catch(() => {});

  let timer = 0;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    el.remove();
    onClose && onClose();
  };
  const wait = () => {
    clearTimeout(timer);
    // (not while the pointer rests on it or a tag is being searched for)
    timer = setTimeout(() => (el.matches(":hover") || el.classList.contains("is-search") ? wait() : close()), STAYS);
  };
  wait();

  async function pick(tag, keep) {
    close();
    try {
      const m = await marker;
      if (!m) return; // (it couldn't be saved – already reported)
      const input = { id: m.id, scene_id: scene, title: m.title || "", seconds: m.seconds, primary_tag_id: tag.id, tag_ids: (m.tags || []).map((x) => x.id).filter((id) => id !== tag.id) };
      if (m.end_seconds != null) input.end_seconds = m.end_seconds;
      const d = await gql(`mutation($i: SceneMarkerUpdateInput!) { sceneMarkerUpdate(input: $i) { id title seconds end_seconds primary_tag { id name } tags { id name } } }`, { i: input });
      if (keep) store.set(LOCK, { id: tag.id, name: tag.name });
      rememberTags([{ id: tag.id, name: tag.name }]);
      onChange(Object.assign({}, m, d.sceneMarkerUpdate));
      say((keep ? "🔒 " : "● ") + tag.name);
    } catch (e) {
      errorToast(e, "Marker");
    }
  }
  const unlock = () => {
    unlockTag();
    close();
    say(t("Tag unlocked"));
  };

  function search() {
    const box = el.querySelector("[data-find]");
    if (!box) return;
    if (!el.classList.contains("is-search")) {
      el.classList.add("is-search");
      box.hidden = false;
      const picker = tagPicker(box, { allowCreate: true, browse: false, placeholder: t("Search or create a tag"), recent: recentTags, onChange: () => picker.picked[0] && pick(picker.picked[0]) });
    }
    box.querySelector("input").focus();
  }

  // the video under the bar must not take these as play / pause or a swipe
  ["pointerdown", "click", "dblclick", "wheel"].forEach((ev) => el.addEventListener(ev, (e) => e.stopPropagation()));
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.closest("[data-find]")) return;
    back.focus(); // (else Space would press this button again)
    if (b.dataset.pick != null) pick(tags[Number(b.dataset.pick)]);
    else if (b.dataset.lock != null) pick(tags[Number(b.dataset.lock)], true);
    else if (b.dataset.search != null) search();
    else if (b.dataset.unlock != null) unlock();
  });
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
    back.focus();
  });

  return {
    close,
    // true: the key was for the bar, not for the player
    key(e) {
      const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code); // (by key, not character: Shift+1 is "!")
      if (e.key === "Escape") close();
      else if (lock) {
        if (!digit || digit[1] !== "0") return false;
        unlock();
      } else if (e.key === "Enter" && !(e.target.closest && e.target.closest("button, a"))) search();
      else if (digit && tags[digit[1] - 1]) pick(tags[digit[1] - 1], e.shiftKey);
      else return false;
      return true;
    },
  };
}
