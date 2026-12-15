type Listener = (uri: string) => void;

let pendingUri: string | null = null;
const listeners = new Set<Listener>();

export function setIncomingImportUri(uri: string): void {
  pendingUri = uri;
  listeners.forEach(fn => fn(uri));
}

export function getIncomingImportUri(): string | null {
  return pendingUri;
}

export function clearIncomingImportUri(): void {
  pendingUri = null;
}

export function subscribeIncomingImport(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
