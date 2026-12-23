// Runs before first paint, so a saved theme never flashes. Dark is the default.
(() => {
  let saved = null;
  try { saved = localStorage.getItem('daybreak-theme'); } catch { /* Private windows keep the default. */ }
  const dark = saved !== 'light';
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
})();
