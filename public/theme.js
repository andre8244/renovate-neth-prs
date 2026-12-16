// dark theme before the first paint, following the system setting; a file,
// not an inline script, so that the Content Security Policy can forbid those
if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
  document.documentElement.classList.add('dark')
}
