/* Locked site appearance: cream-orange only (no palette picker). */
(() => {
  'use strict';
  const storageKey = 'semifly.personal-theme.v1';
  const THEME = 'semifly';
  const root = document.documentElement;
  root.dataset.siteTheme = THEME;
  try { localStorage.removeItem(storageKey); } catch {}
  // Clear leftover theme slots; picker UI is retired.
  document.addEventListener('DOMContentLoaded', () => {
    for (const slot of document.querySelectorAll('[data-theme-control]')) slot.replaceChildren();
  });
  window.PersonalTheme = { control: () => '' };
})();
