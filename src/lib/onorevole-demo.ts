// Il contesto audio nasce nel clic sul cartiglio. Il motore userà lo stesso
// contesto dopo aver caricato WebAssembly, quando il gesto è già terminato.
type GameFrame = HTMLIFrameElement & { onorevoleAudio?: AudioContext };
let active: { panel: HTMLDivElement; frame: GameFrame; link: HTMLAnchorElement } | undefined;

function closeGame() {
  if (!active) return;
  const { panel, frame, link } = active;
  active = undefined;
  const audio = frame.onorevoleAudio;
  panel.remove();
  if (audio && audio.state !== "closed") void audio.close().catch(() => {});
  link.focus({ preventScroll: true });
}

document.addEventListener("click", (event) => {
  const link = event.target instanceof Element
    ? event.target.closest<HTMLAnchorElement>("a[data-onorevole-demo]") : null;
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey ||
      event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  event.stopPropagation();
  if (active) return;
  const panel = document.createElement("div");
  panel.className = "onorevole-player";
  const frame: GameFrame = document.createElement("iframe");
  frame.title = "L’Onorevole";
  frame.allow = "autoplay; fullscreen";
  frame.onorevoleAudio = new AudioContext();
  void frame.onorevoleAudio.resume().catch(console.error);
  frame.src = link.href;
  panel.append(frame);
  document.body.append(panel);
  active = { panel, frame, link };
  history.pushState({ ...history.state, onorevoleDemo: true }, "", "#gioca");
  if (matchMedia("(pointer: coarse) and (orientation: portrait)").matches) {
    void panel.requestFullscreen?.().catch(() => {});
  }
}, { capture: true });

window.addEventListener("popstate", closeGame);
document.addEventListener("astro:before-swap", closeGame);
