import type { FbPageGuardResult } from '../../shared/fb-marketplace';
import { isElementVisible, normalizeLabel } from './locators';

export type GuardLocation = Pick<Location, 'href' | 'hostname' | 'pathname'>;

const CHECKPOINT_TEXT_PATTERNS = [
  'two-factor authentication',
  'two-step verification',
  'enter login code',
  'enter the 6-digit code',
  'security check required',
  'verify your identity',
  'confirm your identity',
  'your account has been locked',
  'we suspended your account',
  'autentikasi dua faktor',
  'verifikasi dua langkah',
  'kode login',
  'pemeriksaan keamanan',
  'verifikasi identitas',
  'konfirmasi identitas',
  'akun anda dikunci',
  'akun anda ditangguhkan',
];

const CAPTCHA_TEXT_PATTERNS = [
  'solve this puzzle',
  'complete the security puzzle',
  'security puzzle',
  'prove you are human',
  'i am not a robot',
  'bukan robot',
  'selesaikan teka-teki',
  'selesaikan captcha',
  'tantangan keamanan',
];

const CAPTCHA_ELEMENT_SELECTORS = [
  'iframe[src*="captcha" i]',
  'iframe[src*="recaptcha" i]',
  'iframe[src*="hcaptcha" i]',
  'iframe[src*="arkose" i]',
  'iframe[src*="funcaptcha" i]',
  'iframe[src*="turnstile" i]',
  '[id*="captcha" i]',
  '[class*="captcha" i]',
  '[id*="recaptcha" i]',
  '[class*="recaptcha" i]',
  '[id*="hcaptcha" i]',
  '[class*="hcaptcha" i]',
  '[id*="arkose" i]',
  '[class*="arkose" i]',
];

const LOCAL_ALLOWED_PATH_SEGMENTS = [
  '/marketplace',
  '/checkpoint',
  '/two_step_verification',
  '/recover',
  '/login',
  '/r.php',
];

function isAllowedHost(loc: GuardLocation): boolean {
  const hostname = (loc.hostname || '').toLowerCase();
  const pathname = (loc.pathname || '').toLowerCase();

  const isFacebookHost =
    hostname === 'facebook.com' || hostname.endsWith('.facebook.com');
  if (isFacebookHost) {
    return true;
  }

  const isLocalHost =
    hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
  return (
    isLocalHost &&
    LOCAL_ALLOWED_PATH_SEGMENTS.some((segment) => pathname.includes(segment))
  );
}

function hasVisibleElement(doc: Document, selector: string): boolean {
  for (const el of Array.from(doc.querySelectorAll(selector))) {
    if (isElementVisible(el)) {
      return true;
    }
  }
  return false;
}

function collectVisiblePromptText(doc: Document): string {
  const chunks: string[] = [];
  const headingNodes = doc.querySelectorAll(
    'h1, h2, h3, [role="heading"], [role="dialog"], [role="alertdialog"]',
  );

  for (const el of Array.from(headingNodes)) {
    if (isElementVisible(el) && el.textContent) {
      chunks.push(el.textContent);
    }
  }

  if (doc.body && isElementVisible(doc.body) && doc.body.textContent) {
    chunks.push(doc.body.textContent.slice(0, 4000));
  }

  return normalizeLabel(chunks.join(' '));
}

function hasCaptchaElement(doc: Document): boolean {
  const combinedSelector = CAPTCHA_ELEMENT_SELECTORS.join(', ');
  return hasVisibleElement(doc, combinedSelector);
}

export function checkFbMarketplacePageGuard(
  doc: Document = document,
  loc: GuardLocation = doc.defaultView?.location ?? window.location,
): FbPageGuardResult {
  const currentUrl = loc.href || '';
  const pathname = (loc.pathname || '').toLowerCase();

  if (!isAllowedHost(loc)) {
    return {
      blocked: true,
      reason: 'wrong_site',
      message: 'Tab aktif bukan halaman Facebook Marketplace.',
      currentUrl,
    };
  }

  if (pathname.includes('/login') || pathname.includes('/r.php')) {
    return {
      blocked: true,
      reason: 'login',
      message:
        'Sesi Facebook belum login. Silakan login terlebih dulu di tab ini lalu klik Lanjutkan.',
      currentUrl,
    };
  }

  if (
    pathname.includes('/checkpoint') ||
    pathname.includes('/two_step_verification') ||
    pathname.includes('/recover')
  ) {
    return {
      blocked: true,
      reason: 'checkpoint',
      message:
        'Facebook meminta verifikasi keamanan/checkpoint. Selesaikan manual di tab lalu klik Lanjutkan.',
      currentUrl,
    };
  }

  const promptText = collectVisiblePromptText(doc);

  if (
    hasCaptchaElement(doc) ||
    CAPTCHA_TEXT_PATTERNS.some((pattern) => promptText.includes(pattern))
  ) {
    return {
      blocked: true,
      reason: 'captcha',
      message:
        'CAPTCHA atau tantangan keamanan terdeteksi. Selesaikan secara manual di tab lalu klik Lanjutkan.',
      currentUrl,
    };
  }

  if (
    hasVisibleElement(doc, 'input[name="pass"]') ||
    hasVisibleElement(doc, 'form[action*="login" i]')
  ) {
    return {
      blocked: true,
      reason: 'login',
      message:
        'Sesi Facebook belum login. Silakan login terlebih dulu di tab ini lalu klik Lanjutkan.',
      currentUrl,
    };
  }

  if (CHECKPOINT_TEXT_PATTERNS.some((pattern) => promptText.includes(pattern))) {
    return {
      blocked: true,
      reason: 'checkpoint',
      message:
        'Facebook meminta verifikasi keamanan/checkpoint. Selesaikan manual di tab lalu klik Lanjutkan.',
      currentUrl,
    };
  }

  return {
    blocked: false,
    currentUrl,
  };
}
