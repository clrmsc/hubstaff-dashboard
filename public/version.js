// Show the deployed build (git hash + commit date) in the header so you can tell
// at a glance whether `./update.sh` actually updated this Pi.
(async () => {
  const el = document.getElementById("version");
  if (!el) return;
  try {
    const r = await fetch("/api/version", { cache: "no-store" });
    if (!r.ok) return;
    const v = await r.json();
    el.textContent = "v " + (v.commit || "?") + (v.date ? " · " + v.date : "");
    el.title = "Deployed build " + (v.commit || "?") + (v.date ? " (" + v.date + ")" : "");
  } catch {}
})();
