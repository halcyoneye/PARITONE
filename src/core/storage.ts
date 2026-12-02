export const PARITONE_STORAGE_SCHEMA = 1;

export type StorageEnvelope<T> = {
  schemaVersion: number;
  updatedAt: string;
  data: T;
};

type StorageReader = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type StorageValidator<T> = (value: unknown) => value is T;

function parse(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function isEnvelope(value: unknown): value is StorageEnvelope<unknown> {
  return Boolean(
    value &&
      typeof value === "object" &&
      "schemaVersion" in value &&
      "updatedAt" in value &&
      "data" in value,
  );
}

const acceptAny = <T>(value: unknown): value is T => value !== undefined;

export function writeParitoneStorage<T>(
  storage: StorageReader,
  key: string,
  data: T,
): void {
  const envelope: StorageEnvelope<T> = {
    schemaVersion: PARITONE_STORAGE_SCHEMA,
    updatedAt: new Date().toISOString(),
    data,
  };
  storage.setItem(key, JSON.stringify(envelope));
}

/** Read only PARITONE's own namespaced key. No legacy application key is consulted. */
export function readParitoneStorage<T>(
  storage: StorageReader,
  key: string,
  fallback: T,
  validate: StorageValidator<T> = acceptAny,
): T {
  const current = parse(storage.getItem(key));
  if (isEnvelope(current)) {
    if (
      current.schemaVersion === PARITONE_STORAGE_SCHEMA &&
      validate(current.data)
    ) {
      return current.data;
    }
    return fallback;
  }
  if (validate(current)) {
    writeParitoneStorage(storage, key, current);
    return current;
  }
  return fallback;
}

export function removeParitoneStorage(
  storage: StorageReader,
  key: string,
): void {
  storage.removeItem(key);
}
