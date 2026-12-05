// Frame coordinates refer to the same (optionally margin-cropped) page as the image.
const GuidedReader = (() => {
  const settings = { before: true, after: false, motion: false, dim: 65 };
  try { Object.assign(settings, JSON.parse(localStorage.getItem("manga-dl.guided"))); } catch (_) {}
  const cache = new Map();
  function frames(url) {
    if (!cache.has(url)) {
      if (cache.size >= 32) cache.delete(cache.keys().next().value);
      const pending = fetch(url + (url.includes("?") ? "&" : "?") + "panels=1")
        .then(async response => {
          if (!response.ok) throw Error(response.status);
          return (await response.json()).frames;
        }).catch(() => { cache.delete(url); return []; });
      cache.set(url, pending);
    }
    return cache.get(url);
  }

  function steps(count) {
    if (!count) return [-1];
    const sequence = Array.from({ length: count }, (_, i) => i);
    if (settings.before) sequence.unshift(-1);
    if (settings.after) sequence.push(count);
    return sequence;
  }

  function paint(state, animate = false) {
    if (!state || readingView !== "guided") return;
    const { width, height, frames, index } = state;
    const box = frames[index];
    const [left, top, right, bottom] = box || [0, 0, 1, 1];
    const stage = els.readerStage;
    const scale = Math.min(stage.clientWidth / ((right-left)*width),
      stage.clientHeight / ((bottom-top)*height)) * (box ? 0.91 : 1);
    const x = (stage.clientWidth - (left+right)*width*scale)/2;
    const y = (stage.clientHeight - (top+bottom)*height*scale)/2;
    stage.classList.add("guided");
    const timing = animate && settings.motion && !refreshEvery ? "280ms ease-in-out" : null;
    els.leaves.style.transition = timing ? "transform " + timing : "";
    els.leaves.style.setProperty("--guided-width", width + "px");
    els.leaves.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
    const focus = document.getElementById("guided-focus");
    Object.assign(focus.style, {
      transition: timing ? ["left","top","width","height","opacity"].map(k => k+" "+timing).join(",") : "",
      left: left*100+"%", top: top*100+"%", width: (right-left)*100+"%", height: (bottom-top)*100+"%",
      boxShadow: "0 0 0 "+Math.max(width,height)*2+"px black", opacity: box ? settings.dim/100 : 0
    });
    if (timing && box && state.lastBox && state.lastBox !== box) {
      focus.animate([{opacity:settings.dim/100},{opacity:settings.dim/250},{opacity:settings.dim/100}],
        {duration:280,easing:"ease-in-out"});
    }
    state.lastBox = box;
    els.readerCounter.textContent = `${reader.index+1} / ${reader.pages}` +
      (box ? ` · ${index+1}/${frames.length}` : "");
  }

  function turn(direction) {
    const state = reader.guided;
    if (readingView !== "guided" || !state) return false;
    const sequence = steps(state.frames.length);
    const next = sequence[sequence.indexOf(state.index)+direction];
    if (next === undefined) return false;
    state.index = next;
    paint(state, true);
    if (direction > 0 && state.frames[next]) noteForwardTurn();
    saveReaderProgress();
    return true;
  }

  function syncControls() {
    document.getElementById("guided-options").hidden = readingView !== "guided";
    for (const button of document.querySelectorAll("[data-guided]")) {
      button.setAttribute("aria-pressed", String(settings[button.dataset.guided]));
      button.disabled = button.dataset.guided === "motion" && refreshEvery > 0;
    }
    document.getElementById("guided-dim").value = settings.dim;
    document.getElementById("guided-amount").value = settings.dim+"%";
  }
  function changed() {
    try { localStorage.setItem("manga-dl.guided", JSON.stringify(settings)); } catch (_) {}
    syncControls();
    const state = reader?.guided;
    if (!state) return;
    const sequence = steps(state.frames.length);
    if (!sequence.includes(state.index)) state.index = state.index < 0 ? sequence[0] : sequence[sequence.length - 1];
    paint(state,true);
    saveReaderProgress();
  }
  for (const button of document.querySelectorAll("[data-guided]")) {
    button.onclick = () => { const key=button.dataset.guided; settings[key]=!settings[key]; changed(); };
  }
  document.getElementById("guided-dim").oninput = event => { settings.dim=Number(event.target.value); changed(); };
  return { frames, steps, paint, turn, syncControls };
})();
