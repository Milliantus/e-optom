import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

export interface UploadedDriveFile {
  id: string;
  name: string;
  webViewLink: string;
  webContentLink?: string;
  size?: string;
  createdTime?: string;
}

export class GoogleDriveAuthError extends Error {
  status: number;
  code?: string;
  isPopupIssue: boolean;

  constructor(message: string, status = 401, code?: string, isPopupIssue = false) {
    super(message);
    this.name = 'GoogleDriveAuthError';
    this.status = status;
    this.code = code;
    this.isPopupIssue = isPopupIssue;
  }
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  provider.addScope(scope);
}

// Access token lives strictly in JS memory (never localStorage or sessionStorage).
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function formatGoogleAuthError(err: unknown): {
  message: string;
  code?: string;
  isPopupIssue: boolean;
} {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : undefined;

  if (code === 'auth/popup-closed-by-user') {
    return {
      code,
      isPopupIssue: true,
      message: isEmbeddedIframe()
        ? 'Окно входа Google было закрыто до завершения. На мобильных браузерах (iOS / Aloha / Safari) внутри встроенного окна превью всплывающие окна часто блокируются или теряют связь. Откройте приложение в отдельной вкладке и повторите вход — либо скачайте ZIP-архив напрямую ниже.'
        : 'Окно входа Google было закрыто до завершения авторизации. Повторите попытку и дождитесь завершения входа в окне Google.',
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      code,
      isPopupIssue: true,
      message:
        'Браузер заблокировал всплывающее окно Google. Разрешите всплывающие окна в настройках браузера или откройте приложение в отдельной вкладке.',
    };
  }
  if (code === 'auth/cancelled-popup-request') {
    return {
      code,
      isPopupIssue: true,
      message: 'Предыдущий запрос входа был отменён. Нажмите «Sign in with Google» ещё раз.',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      isPopupIssue: false,
      message: 'Текущий домен ещё не разрешён в настройках аутентификации проекта.',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      isPopupIssue: false,
      message: 'Сетевая ошибка при подключении к Google. Проверьте соединение и повторите попытку.',
    };
  }
  return {
    code,
    isPopupIssue: false,
    message: err instanceof Error ? err.message : 'Ошибка входа через Google.',
  };
}

export function initGoogleDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
      return;
    }
    if (!user) {
      cachedAccessToken = null;
      onAuthFailure?.();
      return;
    }
    if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function signInGoogleDrive(): Promise<{ user: User; accessToken: string }> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new GoogleDriveAuthError('Не удалось получить токен доступа Google Drive.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    const formatted = formatGoogleAuthError(err);
    throw new GoogleDriveAuthError(
      formatted.message,
      401,
      formatted.code,
      formatted.isPopupIssue,
    );
  } finally {
    isSigningIn = false;
  }
}

export async function getGoogleDriveAccessToken(): Promise<string | null> {
  return cachedAccessToken;
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

async function uploadMultipartToDrive(params: {
  blob: Blob;
  fileName: string;
  mimeType: string;
  description: string;
}): Promise<UploadedDriveFile> {
  const token = cachedAccessToken;
  if (!token) {
    throw new GoogleDriveAuthError('Требуется вход через Google для загрузки в Google Drive.', 401);
  }

  const boundary = `company_os_drive_${crypto.randomUUID().replace(/-/g, '')}`;
  const delimiter = `--${boundary}\r\n`;
  const closeDelim = `\r\n--${boundary}--`;
  const metadataPart =
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify({
      name: params.fileName,
      description: params.description,
    });
  const mediaHeader = `Content-Type: ${params.mimeType}\r\n\r\n`;

  const body = new Blob(
    [delimiter, metadataPart, `\r\n${delimiter}`, mediaHeader, params.blob, closeDelim],
    { type: `multipart/related; boundary=${boundary}` },
  );

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,webContentLink,size,createdTime',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body,
    },
  );

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new GoogleDriveAuthError(
      'Сессия Google Drive истекла (401). Нажмите «Sign in with Google» и повторите загрузку.',
      401,
    );
  }

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    throw new Error(
      errBody?.error?.message || `Ошибка Google Drive API (${res.status}).`,
    );
  }

  const data = (await res.json()) as UploadedDriveFile;
  if (!data.webViewLink && data.id) {
    data.webViewLink = `https://drive.google.com/file/d/${data.id}/view`;
  }
  return data;
}

export async function uploadProjectArchiveToDrive(
  customFileName?: string,
): Promise<UploadedDriveFile> {
  const archiveRes = await fetch('/business-os-full-project.zip', { cache: 'no-store' });
  if (!archiveRes.ok) {
    throw new Error(`Не удалось получить архив проекта с сервера (${archiveRes.status}).`);
  }
  const contentType = archiveRes.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    throw new Error('Сервер вернул HTML вместо ZIP-архива. Проверьте сборку архива.');
  }
  const blob = await archiveRes.blob();
  if (blob.size < 1000) {
    throw new Error('Архив проекта пустой или повреждён.');
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = customFileName || `business-os-full-project-${stamp}.zip`;
  return uploadMultipartToDrive({
    blob,
    fileName,
    mimeType: 'application/zip',
    description: 'Карта компании — Business OS (исходный код без секретов и локальной БД)',
  });
}

export async function uploadWorkspaceJsonToDrive(
  jsonString: string,
  fileName?: string,
): Promise<UploadedDriveFile> {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
  return uploadMultipartToDrive({
    blob,
    fileName: fileName || `business-os-backup-${stamp}.json`,
    mimeType: 'application/json',
    description: 'Резервная копия рабочей области Business OS',
  });
}
