import { setIncomingImportUri } from '../services/incomingImport';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (path.startsWith('content://') || path.startsWith('file://')) {
    setIncomingImportUri(path);
    return '/';
  }
  return path;
}
