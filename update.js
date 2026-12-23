// Registers the service worker and reloads into a new version as soon as it is
// complete, unless the page has been touched: then the next load gets it.
export async function keepUpdated(mayReload) {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  let touched = false;
  for (const type of ["pointerdown", "keydown"]) {
    addEventListener(type, () => { touched = true; }, { capture: true, once: true });
  }
  const free = () => !touched && mayReload();
  const controlled = Boolean(workers.controller);
  workers.addEventListener("controllerchange", () => {
    if (controlled && free()) location.reload();
  });
  try {
    const registration = await workers.register("sw.js", { updateViaCache: "none" });
    // The page asks for the swap once it is fully loaded, so no load ever sees two versions.
    const swap = () => {
      if (workers.controller && free()) registration.waiting?.postMessage("activate");
    };
    const watch = () => registration.installing?.addEventListener("statechange", swap);
    registration.addEventListener("updatefound", watch);
    watch();
    swap();
  } catch { /* no offline copy; the page still works */ }
}
