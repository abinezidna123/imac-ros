export function getTutorialUrl(section?: string): string {
  const base =
    typeof chrome !== 'undefined' && typeof chrome.runtime?.getURL === 'function'
      ? chrome.runtime.getURL('tutorial.html')
      : './tutorial.html';
  const normalizedSection = section?.trim().replace(/^#/, '') ?? '';
  return normalizedSection ? `${base}#${normalizedSection}` : base;
}

export async function openTutorialPage(section?: string): Promise<void> {
  const url = getTutorialUrl(section);
  if (typeof chrome !== 'undefined' && typeof chrome.tabs?.create === 'function') {
    await chrome.tabs.create({ url });
    return;
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
