let lastHref = '';

/**
 * Updates the browser tab favicon to black/white when idle and green when running.
 */
export function updateFavicon(isRunning: boolean): void {
  if (typeof document === 'undefined') return;

  const barColor = isRunning ? '%2322c55e' : '%23ffffff';
  const dot = isRunning
    ? `<circle cx='25' cy='7' r='3.5' fill='%2322c55e'/>`
    : '';
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%23000000'/><rect x='14' y='7' width='4' height='18' rx='2' fill='${barColor}'/>${dot}</svg>`;
  const href = `data:image/svg+xml,${svg}`;

  if (href === lastHref) return;
  lastHref = href;

  let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    document.head.appendChild(link);
  }
  link.href = href;
}
