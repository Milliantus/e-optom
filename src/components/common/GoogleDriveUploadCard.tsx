import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileJson,
  FolderUp,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  GoogleDriveAuthError,
  initGoogleDriveAuth,
  isEmbeddedIframe,
  signInGoogleDrive,
  signOutGoogleDrive,
  uploadProjectArchiveToDrive,
  uploadWorkspaceJsonToDrive,
  type UploadedDriveFile,
} from '../../services/googleDriveService';
import type { WorkspaceState } from '../../types/business';
import { ConfirmDialog } from './ConfirmDialog';

interface GoogleDriveUploadCardProps {
  workspaceState: WorkspaceState;
  onNotify?: (message: string) => void;
}

type PendingUploadAction =
  | { kind: 'zip'; title: string; description: string; confirmLabel: string }
  | { kind: 'json'; title: string; description: string; confirmLabel: string };

export function GoogleDriveUploadCard({
  workspaceState,
  onNotify,
}: GoogleDriveUploadCardProps) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [uploading, setUploading] = useState<'zip' | 'json' | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingUploadAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [popupHelpVisible, setPopupHelpVisible] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<UploadedDriveFile | null>(null);
  const [copied, setCopied] = useState(false);

  const inIframe = isEmbeddedIframe();

  useEffect(() => {
    const unsubscribe = initGoogleDriveAuth(
      (signedInUser) => {
        setGoogleUser(signedInUser);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setGoogleUser(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, []);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setError(null);
    setPopupHelpVisible(false);
    try {
      const res = await signInGoogleDrive();
      setGoogleUser(res.user);
      setNeedsAuth(false);
      onNotify?.(`Google Drive подключён (${res.user.email ?? 'аккаунт Google'}).`);
    } catch (err) {
      if (err instanceof GoogleDriveAuthError && err.isPopupIssue) {
        setPopupHelpVisible(true);
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Вход через Google отменён или заблокирован. Разрешите всплывающие окна и повторите попытку.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await signOutGoogleDrive();
    setGoogleUser(null);
    setNeedsAuth(true);
    setUploadedFile(null);
    setError(null);
    setPopupHelpVisible(false);
  };

  const executeConfirmedUpload = async () => {
    if (!pendingAction) return;
    const actionKind = pendingAction.kind;
    setPendingAction(null);
    setUploading(actionKind);
    setError(null);
    try {
      const uploaded =
        actionKind === 'zip'
          ? await uploadProjectArchiveToDrive()
          : await uploadWorkspaceJsonToDrive(JSON.stringify(workspaceState, null, 2));
      setUploadedFile(uploaded);
      onNotify?.(`Файл «${uploaded.name}» выгружен в Google Drive.`);
    } catch (err) {
      if (err instanceof GoogleDriveAuthError && err.status === 401) {
        setNeedsAuth(true);
        setGoogleUser(null);
      }
      setError(err instanceof Error ? err.message : 'Не удалось загрузить файл в Google Drive.');
    } finally {
      setUploading(null);
    }
  };

  const handleCopyLink = async () => {
    if (!uploadedFile?.webViewLink) return;
    try {
      await navigator.clipboard.writeText(uploadedFile.webViewLink);
      setCopied(true);
      onNotify?.('Ссылка на Google Drive скопирована.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('Скопируйте ссылку вручную из поля ниже.');
    }
  };

  const standaloneUrl =
    typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <div className="rounded-xl border border-[#273041] bg-[#10141C] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-500/30 bg-blue-500/10 text-blue-400">
            <FolderUp className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-xs font-semibold text-[#F1F5F9]">Выгрузка в Google Drive</h3>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#8E98AC]">
              Загрузите ZIP-архив проекта (без секретов и локальной БД) или JSON-снимок рабочей области напрямую на ваш Google Drive и получите ссылку.
            </p>
          </div>
        </div>

        {!isCheckingAuth && !needsAuth && googleUser && (
          <button
            type="button"
            onClick={() => void handleGoogleLogout()}
            className="inline-flex items-center gap-1 rounded-md border border-[#2B3445] bg-[#171C27] px-2 py-1 text-[11px] text-[#94A3B8] hover:text-white"
          >
            <LogOut className="h-3 w-3" />
            Отключить
          </button>
        )}
      </div>

      {isCheckingAuth ? (
        <div className="mt-3 h-10 animate-pulse rounded-lg bg-[#1A202C]" />
      ) : needsAuth ? (
        <div className="mt-3 space-y-2.5 rounded-lg border border-[#232A37] bg-[#141923] p-3">
          <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-[11px] text-[#A8B2C5]">
              Подключите аккаунт Google, чтобы загрузить файл с вашего разрешения. Доступ ограничивается только файлами, созданными этим приложением.
            </div>
            <button
              type="button"
              disabled={isLoggingIn}
              onClick={() => void handleGoogleLogin()}
              className="gsi-material-button shrink-0"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="block h-[18px] w-[18px]"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isLoggingIn ? 'Подключение...' : 'Sign in with Google'}
                </span>
              </div>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[#202633] pt-2.5">
            {inIframe && (
              <a
                href={standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-blue-500/35 bg-blue-500/10 px-2.5 py-1.5 text-[11px] font-medium text-blue-300 hover:bg-blue-500/20"
              >
                <ExternalLink className="h-3 w-3" />
                Открыть в отдельной вкладке
              </a>
            )}
            <a
              href="/business-os-full-project.zip"
              download="business-os-full-project.zip"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2B3445] bg-[#191E29] px-2.5 py-1.5 text-[11px] font-medium text-[#CBD5E1] hover:bg-[#222938]"
            >
              <Download className="h-3 w-3" />
              Скачать ZIP напрямую
            </a>
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
            <span>
              Подключён Google-аккаунт: <strong>{googleUser?.email || googleUser?.displayName || 'Google User'}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={uploading !== null}
              onClick={() =>
                setPendingAction({
                  kind: 'zip',
                  title: 'Выгрузка ZIP-архива в Google Drive',
                  description: `Файл «business-os-full-project.zip» (полный проект без секретов и локальной БД) будет загружен на ваш Google Drive (${googleUser?.email || 'аккаунт Google'}). Продолжить?`,
                  confirmLabel: 'Выгрузить ZIP в Google Drive',
                })
              }
              className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
            >
              {uploading === 'zip' ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileArchive className="h-3.5 w-3.5" />
              )}
              <span>{uploading === 'zip' ? 'Выгрузка ZIP...' : 'Выгрузить ZIP на Google Drive'}</span>
            </button>

            <button
              type="button"
              disabled={uploading !== null}
              onClick={() =>
                setPendingAction({
                  kind: 'json',
                  title: 'Выгрузка JSON-бэкапа в Google Drive',
                  description: `Снимок всех данных рабочей области («${workspaceState.company.name}») в формате JSON будет загружен на ваш Google Drive (${googleUser?.email || 'аккаунт Google'}). Продолжить?`,
                  confirmLabel: 'Выгрузить JSON в Google Drive',
                })
              }
              className="flex items-center justify-center gap-2 rounded-lg border border-[#2B3445] bg-[#191E29] px-3 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:bg-[#222938] disabled:opacity-50"
            >
              {uploading === 'json' ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileJson className="h-3.5 w-3.5" />
              )}
              <span>{uploading === 'json' ? 'Выгрузка JSON...' : 'Бэкап JSON на Google Drive'}</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-2.5 space-y-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
          <p className="leading-relaxed">{error}</p>
          {popupHelpVisible && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <a
                href={standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md bg-rose-500/20 px-2.5 py-1 text-[11px] font-medium text-rose-100 hover:bg-rose-500/30"
              >
                <ExternalLink className="h-3 w-3" />
                Открыть в отдельной вкладке для входа
              </a>
              <a
                href="/business-os-full-project.zip"
                download="business-os-full-project.zip"
                className="inline-flex items-center gap-1.5 rounded-md border border-rose-400/30 px-2.5 py-1 text-[11px] text-rose-100 hover:bg-rose-500/15"
              >
                <Download className="h-3 w-3" />
                Скачать ZIP сейчас
              </a>
            </div>
          )}
        </div>
      )}

      {uploadedFile && (
        <div className="mt-3 rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 text-xs">
          <div className="font-semibold text-blue-200">
            Файл загружен в ваш Google Drive: {uploadedFile.name}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <a
              href={uploadedFile.webViewLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-500"
            >
              <ExternalLink className="h-3 w-3" />
              Открыть в Google Drive
            </a>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#32405A] bg-[#141A24] px-2.5 py-1.5 text-[11px] text-[#E2E8F0] hover:bg-[#1E2736]"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Скопировано' : 'Копировать ссылку'}
            </button>
          </div>
          <div className="mt-2 break-all font-mono text-[10px] text-blue-300/90">
            {uploadedFile.webViewLink}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.title ?? ''}
        description={pendingAction?.description ?? ''}
        confirmLabel={pendingAction?.confirmLabel ?? 'Подтвердить'}
        cancelLabel="Отмена"
        danger={false}
        onConfirm={() => void executeConfirmedUpload()}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
}
