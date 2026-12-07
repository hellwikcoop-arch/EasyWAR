// easyWIKI (ангар і гараж, hangar/) постачається окремим пакетом, а не в інсталяторі:
// моделі в base64-JS важать близько 270 МБ. Тут чиста логіка, спільна для скрипта збирання
// (script/build_easywiki.mjs), хаба довідників і вкладки «Довідник»: ім'я пакета, адреса
// завантаження, маніфест і текст стану для панелі «пакет не встановлено».

export const PACKAGE_NAME = 'easyWIKI';
export const MANIFEST_FILE = 'easywiki.json';
export const HANGAR_PAGE = 'hangar/EasyWAR_hangar.html';
export const RELEASES_REPO = 'hellwikcoop-arch/easywar-releases';

// Файли пакета поряд зі сторінкою ангара. onboarding-hangar.js збирається окремо й самодостатньо,
// бо сторінка підключає його як `../onboarding-hangar.js`.
export const PACKAGE_FILES = Object.freeze({
  page: HANGAR_PAGE,
  credits: 'hangar/CREDITS.md',
  modelsDir: 'hangar/models/',
  cardsDir: 'hangar/cards/',
  glbDir: 'hangar/aircraft-3d/',
  onboarding: 'onboarding-hangar.js',
});
// GLB-моделі, які сторінка ангара читає з aircraft-3d/ поряд із собою, а не з вбудованого base64
// (копії src/public/aircraft-3d/). Той самий перелік використовує vite.config.js для dist/hangar.
export const PACKAGE_GLB = Object.freeze(['ka52.glb']);

export const packageFileName = (version) => `EasyWAR-easyWIKI-${checkVersion(version)}.zip`;

export const downloadUrl = (version) =>
  `https://github.com/${RELEASES_REPO}/releases/download/v${checkVersion(version)}/${packageFileName(version)}`;

export function checkVersion(version) {
  if (!/^\d+\.\d+\.\d+$/.test(String(version))) throw new TypeError(`версія має вигляд X.Y.Z, отримано «${version}»`);
  return String(version);
}

// Пакет сумісний із застосунком, коли збігаються перші два числа версії: сторінка ангара
// підключає onboarding-hangar.js зі збірки тієї ж гілки випусків.
export function compatible(packageVersion, appVersion) {
  const a = String(packageVersion || '').split('.');
  const b = String(appVersion || '').split('.');
  return a.length >= 2 && a[0] === b[0] && a[1] === b[1];
}

export function isModelFile(path) {
  return /^hangar\/models\/g_[\w.-]+\.js$/.test(path);
}

// Контури моделей для карток вибору (hangar/cards/*.webp).
export function isCardFile(path) {
  return /^hangar\/cards\/[\w-]+\.webp$/.test(path);
}

export function isGlbFile(path) {
  return /^hangar\/aircraft-3d\/\w+\.glb$/.test(path);
}

// Шлях у пакеті: лише відомі файли, без абсолютних шляхів і «..».
export function allowedPackagePath(path) {
  if (typeof path !== 'string' || !path || path.startsWith('/') || path.includes('\\')) return false;
  if (path.split('/').some((part) => part === '' || part === '.' || part === '..')) return false;
  return path === MANIFEST_FILE || path === PACKAGE_FILES.page || path === PACKAGE_FILES.credits
    || path === PACKAGE_FILES.onboarding || isModelFile(path) || isCardFile(path) || isGlbFile(path);
}

export function buildManifest({ version, files, builtAt }) {
  const list = [...files].sort((a, b) => a.path.localeCompare(b.path));
  for (const file of list) {
    if (!allowedPackagePath(file.path) || file.path === MANIFEST_FILE) throw new Error(`файл не належить пакету: ${file.path}`);
    if (!Number.isInteger(file.size) || file.size < 0) throw new Error(`розмір ${file.path}`);
    if (!/^[0-9a-f]{64}$/.test(file.sha256)) throw new Error(`sha256 ${file.path}`);
  }
  for (const required of [PACKAGE_FILES.page, PACKAGE_FILES.onboarding]) {
    if (!list.some((file) => file.path === required)) throw new Error(`у пакеті бракує ${required}`);
  }
  return {
    name: PACKAGE_NAME,
    version: checkVersion(version),
    builtAt: builtAt || new Date().toISOString(),
    totalBytes: list.reduce((sum, file) => sum + file.size, 0),
    files: list,
  };
}

export const formatBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2).replace('.', ',')} ГБ`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} МБ`;
  return `${Math.max(1, Math.round(n / 1024))} КБ`;
};

// Стан для панелі в хабі й у вкладці «Довідник». `status` — відповідь команди get_easywiki_status
// або null поза застосунком (браузерна збірка, де hangar/ лежить поруч).
export function describeStatus(status, appVersion) {
  if (!status || status.web) {
    return { state: 'web', title: 'Ангар і гараж', text: 'Сторінка ангара лежить у цій збірці.', canOpen: true, actions: [] };
  }
  if (!status.installed) {
    return {
      state: 'missing',
      title: 'Ангар і гараж — окремий пакет',
      text: `3D-моделі ангара й гаража (близько 270 МБ) не входять в інсталятор. Завантажте файл ${packageFileName(appVersion)} зі сторінки випуску й оберіть його тут. Застосунок сам нічого не завантажує.`,
      url: downloadUrl(appVersion),
      canOpen: false,
      actions: ['choose'],
    };
  }
  if (!compatible(status.version, appVersion)) {
    return {
      state: 'outdated',
      title: `Пакет easyWIKI ${status.version} від іншої версії`,
      text: `Застосунок ${appVersion} очікує пакет ${appVersion.split('.').slice(0, 2).join('.')}.x. Сцена відкриється, але завантажте оновлений ${packageFileName(appVersion)}.`,
      url: downloadUrl(appVersion),
      canOpen: true,
      actions: ['choose', 'remove'],
    };
  }
  return {
    state: 'ready',
    title: `Пакет easyWIKI ${status.version}`,
    text: `${status.fileCount} файлів, ${formatBytes(status.sizeBytes)}. Можна прибрати, щоб звільнити місце.`,
    canOpen: true,
    actions: ['remove'],
  };
}

// Адреса сторінки ангара для посилань: у застосунку з пакетом її віддає сам застосунок
// (status.baseUrl), у браузерній збірці — hangar/ поруч зі сторінкою.
export function hangarBase(status, pageBase = './') {
  if (status && status.installed && typeof status.baseUrl === 'string' && status.baseUrl) {
    return status.baseUrl.endsWith('/') ? status.baseUrl : `${status.baseUrl}/`;
  }
  return pageBase;
}
