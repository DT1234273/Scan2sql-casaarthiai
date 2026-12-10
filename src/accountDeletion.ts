import { DEFAULT_CLIENT_ID } from './caWorkspaceTypes';

export const ACCOUNT_LOCAL_STORAGE_KEYS = [
  'ledgersutra_bills_v4',
  'ledgersutra_documents_v4',
  'ledgersutra_clients_v4',
  'ledgersutra_tally_settings_v4',
] as const;

export const EXTRA_WORKSPACE_STORAGE_KEYS = [
  'ledgersutra_active_client_id_v4',
] as const;

export type AccountDeletionStatus = 'completed' | 'partial_failure' | 'failed';

export type AccountDeletionFailureScope =
  | 'auth'
  | 'clients'
  | 'client_bills'
  | 'client_documents'
  | 'client'
  | 'legacy_bills'
  | 'legacy_documents'
  | 'team_members'
  | 'api_keys'
  | 'user_profile'
  | 'local_storage';

export interface AccountDeletionFailure {
  scope: AccountDeletionFailureScope;
  code: string;
  message: string;
}

export interface FirestoreDeletionCounts {
  clients: number;
  bills: number;
  documents: number;
  legacyBills: number;
  legacyDocuments: number;
  teamMembers: number;
  apiKeys: number;
  userProfileDeleted: boolean;
}

export interface AccountDataDeletionResult {
  status: AccountDeletionStatus;
  firestoreDeleted: FirestoreDeletionCounts;
  localStorageClearedKeys: string[];
  localStorageFailedKeys: string[];
  memoryCleared: boolean;
  failures: AccountDeletionFailure[];
  retryable: boolean;
}

export interface FirestoreApiKeyRef {
  id: string;
  keyHash?: string;
}

export interface FirestoreAccountDeletionAdapter {
  listClientIds: (uid: string) => Promise<string[]>;
  listClientBillIds: (uid: string, clientId: string) => Promise<string[]>;
  deleteClientBill: (uid: string, clientId: string, billId: string) => Promise<void>;
  listClientDocumentIds: (uid: string, clientId: string) => Promise<string[]>;
  deleteClientDocument: (uid: string, clientId: string, docId: string) => Promise<void>;
  deleteClientDoc: (uid: string, clientId: string) => Promise<void>;
  listLegacyBillIds: (uid: string) => Promise<string[]>;
  deleteLegacyBill: (uid: string, billId: string) => Promise<void>;
  listLegacyDocumentIds: (uid: string) => Promise<string[]>;
  deleteLegacyDocument: (uid: string, docId: string) => Promise<void>;
  listTeamMemberIds: (uid: string) => Promise<string[]>;
  deleteTeamMember: (uid: string, memberId: string) => Promise<void>;
  listApiKeys: (uid: string) => Promise<FirestoreApiKeyRef[]>;
  deleteApiKey: (uid: string, keyId: string) => Promise<void>;
  deleteUserProfile: (uid: string) => Promise<void>;
}

const VALID_FIRESTORE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidFirestoreDocId(id: string): boolean {
  return typeof id === 'string' && VALID_FIRESTORE_ID_REGEX.test(id);
}

export function createEmptyFirestoreDeletionCounts(): FirestoreDeletionCounts {
  return {
    clients: 0,
    bills: 0,
    documents: 0,
    legacyBills: 0,
    legacyDocuments: 0,
    teamMembers: 0,
    apiKeys: 0,
    userProfileDeleted: false,
  };
}

export function countDeletedFirestoreRecords(counts: FirestoreDeletionCounts): number {
  return (
    counts.clients +
    counts.bills +
    counts.documents +
    counts.legacyBills +
    counts.legacyDocuments +
    counts.teamMembers +
    counts.apiKeys +
    (counts.userProfileDeleted ? 1 : 0)
  );
}

/**
 * Classifies an error without ever leaking invoice content, customer details, or credentials.
 */
export function sanitizeDeletionError(
  error: unknown,
  scope: AccountDeletionFailureScope
): AccountDeletionFailure {
  const errObj = (error && typeof error === 'object' ? error : {}) as {
    code?: unknown;
    message?: unknown;
  };
  const rawCode = typeof errObj.code === 'string' ? errObj.code.toLowerCase() : '';
  const rawMsg =
    error instanceof Error
      ? error.message.toLowerCase()
      : typeof errObj.message === 'string'
      ? errObj.message.toLowerCase()
      : '';

  if (
    rawCode.includes('permission-denied') ||
    rawMsg.includes('permission-denied') ||
    rawMsg.includes('missing or insufficient permissions')
  ) {
    return {
      scope,
      code: 'permission-denied',
      message:
        scope === 'api_keys'
          ? 'Permission denied while revoking or deleting API keys.'
          : `Firestore denied delete permission for ${scope.replace(/_/g, ' ')}.`,
    };
  }

  if (
    rawCode.includes('unauthenticated') ||
    rawMsg.includes('unauthenticated') ||
    rawMsg.includes('auth')
  ) {
    return {
      scope,
      code: 'unauthenticated',
      message: 'Please sign in again with a verified Google account to delete cloud data.',
    };
  }

  if (
    rawCode.includes('unavailable') ||
    rawCode.includes('deadline-exceeded') ||
    rawCode.includes('network') ||
    rawMsg.includes('offline') ||
    rawMsg.includes('network') ||
    rawMsg.includes('unavailable') ||
    rawMsg.includes('failed to fetch') ||
    rawMsg.includes('timeout')
  ) {
    return {
      scope,
      code: 'unavailable',
      message:
        scope === 'api_keys'
          ? 'Could not confirm server-side API key revocation because durable key storage is unavailable or unreachable.'
          : `Network or Firestore service error while deleting ${scope.replace(/_/g, ' ')}.`,
    };
  }

  if (rawCode.includes('resource-exhausted') || rawMsg.includes('quota')) {
    return {
      scope,
      code: 'resource-exhausted',
      message: 'Firestore quota limit reached during deletion. Please retry later.',
    };
  }

  return {
    scope,
    code: rawCode ? rawCode.replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'unknown' : 'unknown',
    message: `Could not complete deletion for ${scope.replace(/_/g, ' ')}.`,
  };
}

export function clearAccountLocalStorage(
  storage?: Pick<Storage, 'removeItem'> | null
): { clearedKeys: string[]; failedKeys: string[] } {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined' && window.localStorage
      ? window.localStorage
      : null;

  const allKeys = [...ACCOUNT_LOCAL_STORAGE_KEYS, ...EXTRA_WORKSPACE_STORAGE_KEYS];
  if (!targetStorage) {
    return { clearedKeys: [], failedKeys: [] };
  }

  const clearedKeys: string[] = [];
  const failedKeys: string[] = [];

  for (const key of allKeys) {
    try {
      targetStorage.removeItem(key);
      clearedKeys.push(key);
    } catch {
      failedKeys.push(key);
    }
  }

  return { clearedKeys, failedKeys };
}

export async function executeFirestoreAccountDeletion(params: {
  actorUid: string | null | undefined;
  actorEmailVerified: boolean;
  targetUserId: string;
  knownClientIds?: string[];
  adapter: FirestoreAccountDeletionAdapter;
  revokeApiKeyHash?: (keyHash: string) => Promise<void>;
  requireApiKeyRevocation?: boolean;
}): Promise<AccountDataDeletionResult> {
  const {
    actorUid,
    actorEmailVerified,
    targetUserId,
    knownClientIds = [],
    adapter,
    revokeApiKeyHash,
    requireApiKeyRevocation = false,
  } = params;

  const counts = createEmptyFirestoreDeletionCounts();
  const failures: AccountDeletionFailure[] = [];

  // Strict ownership & verified-email gate before any Firestore call
  if (!actorUid || !actorEmailVerified) {
    return {
      status: 'failed',
      firestoreDeleted: counts,
      localStorageClearedKeys: [],
      localStorageFailedKeys: [],
      memoryCleared: false,
      failures: [
        {
          scope: 'auth',
          code: 'unauthenticated',
          message: 'A verified signed-in account is required before deleting cloud data.',
        },
      ],
      retryable: false,
    };
  }

  if (!isValidFirestoreDocId(targetUserId) || actorUid !== targetUserId) {
    return {
      status: 'failed',
      firestoreDeleted: counts,
      localStorageClearedKeys: [],
      localStorageFailedKeys: [],
      memoryCleared: false,
      failures: [
        {
          scope: 'auth',
          code: 'permission-denied',
          message: 'Cross-account deletion is blocked. You can only delete your own account data.',
        },
      ],
      retryable: false,
    };
  }

  const uid = actorUid;
  const discoveredClientIds = new Set<string>();
  const allClientIds = new Set<string>();

  // 1. Discover all client documents owned by this user
  try {
    const listedClients = await adapter.listClientIds(uid);
    for (const cid of listedClients) {
      if (isValidFirestoreDocId(cid)) {
        discoveredClientIds.add(cid);
        allClientIds.add(cid);
      }
    }
  } catch (err) {
    failures.push(sanitizeDeletionError(err, 'clients'));
  }

  // Always sweep default & known client IDs too, in case a previous partial delete
  // or direct bill write left subcollections without a parent client profile document.
  allClientIds.add(DEFAULT_CLIENT_ID);
  for (const cid of knownClientIds) {
    if (isValidFirestoreDocId(cid)) {
      allClientIds.add(cid);
    }
  }

  // 2. Delete bills and documents inside every client subcollection, then the client doc itself
  for (const clientId of allClientIds) {
    let clientSubcollectionFailed = false;

    try {
      const billIds = await adapter.listClientBillIds(uid, clientId);
      for (const billId of billIds) {
        if (!isValidFirestoreDocId(billId)) continue;
        try {
          await adapter.deleteClientBill(uid, clientId, billId);
          counts.bills += 1;
        } catch (err) {
          clientSubcollectionFailed = true;
          failures.push(sanitizeDeletionError(err, 'client_bills'));
        }
      }
    } catch (err) {
      clientSubcollectionFailed = true;
      failures.push(sanitizeDeletionError(err, 'client_bills'));
    }

    try {
      const docIds = await adapter.listClientDocumentIds(uid, clientId);
      for (const docId of docIds) {
        if (!isValidFirestoreDocId(docId)) continue;
        try {
          await adapter.deleteClientDocument(uid, clientId, docId);
          counts.documents += 1;
        } catch (err) {
          clientSubcollectionFailed = true;
          failures.push(sanitizeDeletionError(err, 'client_documents'));
        }
      }
    } catch (err) {
      clientSubcollectionFailed = true;
      failures.push(sanitizeDeletionError(err, 'client_documents'));
    }

    // Keep the parent client document intact if any nested bill/document failed to delete,
    // ensuring a retry still discovers this client cleanly.
    if (discoveredClientIds.has(clientId) && !clientSubcollectionFailed) {
      try {
        await adapter.deleteClientDoc(uid, clientId);
        counts.clients += 1;
      } catch (err) {
        failures.push(sanitizeDeletionError(err, 'client'));
      }
    }
  }

  // 3. Delete legacy root /users/{uid}/bills and /users/{uid}/documents
  try {
    const legacyBillIds = await adapter.listLegacyBillIds(uid);
    for (const billId of legacyBillIds) {
      if (!isValidFirestoreDocId(billId)) continue;
      try {
        await adapter.deleteLegacyBill(uid, billId);
        counts.legacyBills += 1;
      } catch (err) {
        failures.push(sanitizeDeletionError(err, 'legacy_bills'));
      }
    }
  } catch (err) {
    failures.push(sanitizeDeletionError(err, 'legacy_bills'));
  }

  try {
    const legacyDocIds = await adapter.listLegacyDocumentIds(uid);
    for (const docId of legacyDocIds) {
      if (!isValidFirestoreDocId(docId)) continue;
      try {
        await adapter.deleteLegacyDocument(uid, docId);
        counts.legacyDocuments += 1;
      } catch (err) {
        failures.push(sanitizeDeletionError(err, 'legacy_documents'));
      }
    }
  } catch (err) {
    failures.push(sanitizeDeletionError(err, 'legacy_documents'));
  }

  // 4. Delete team members & API keys (before deleting user root doc so userFirmRole remains intact)
  try {
    const memberIds = await adapter.listTeamMemberIds(uid);
    for (const memberId of memberIds) {
      if (!isValidFirestoreDocId(memberId)) continue;
      try {
        await adapter.deleteTeamMember(uid, memberId);
        counts.teamMembers += 1;
      } catch (err) {
        failures.push(sanitizeDeletionError(err, 'team_members'));
      }
    }
  } catch (err) {
    failures.push(sanitizeDeletionError(err, 'team_members'));
  }

  try {
    const apiKeys = await adapter.listApiKeys(uid);
    for (const apiKey of apiKeys) {
      if (!isValidFirestoreDocId(apiKey.id)) continue;
      try {
        // Revoke on the authoritative server store BEFORE deleting the Firestore record.
        // Never swallow revocation errors: if server revocation cannot be confirmed,
        // keep both the apiKeys doc and /users/{uid} intact so the deletion reports
        // partial_failure and remains retryable.
        if (apiKey.keyHash && (revokeApiKeyHash || requireApiKeyRevocation)) {
          if (!revokeApiKeyHash) {
            const unavailableErr = new Error(
              'Server-side API key revocation handler is unavailable.'
            ) as Error & { code: string };
            unavailableErr.code = 'unavailable';
            throw unavailableErr;
          }
          await revokeApiKeyHash(apiKey.keyHash);
        }
        await adapter.deleteApiKey(uid, apiKey.id);
        counts.apiKeys += 1;
      } catch (err) {
        failures.push(sanitizeDeletionError(err, 'api_keys'));
      }
    }
  } catch (err) {
    failures.push(sanitizeDeletionError(err, 'api_keys'));
  }

  // 5. Delete the user root profile document ONLY when all subcollections/records succeeded
  if (failures.length === 0) {
    try {
      await adapter.deleteUserProfile(uid);
      counts.userProfileDeleted = true;
    } catch (err) {
      failures.push(sanitizeDeletionError(err, 'user_profile'));
    }
  }

  const totalDeleted = countDeletedFirestoreRecords(counts);
  const status: AccountDeletionStatus =
    failures.length === 0
      ? 'completed'
      : totalDeleted > 0
      ? 'partial_failure'
      : 'failed';

  return {
    status,
    firestoreDeleted: counts,
    localStorageClearedKeys: [],
    localStorageFailedKeys: [],
    memoryCleared: false,
    failures,
    retryable: status !== 'completed',
  };
}

export async function runCompleteAccountDataDeletion(params: {
  isSignedIn: boolean;
  deleteFirestoreData?: () => Promise<AccountDataDeletionResult>;
  storage?: Pick<Storage, 'removeItem'> | null;
  clearGuestServerStore?: () => Promise<void>;
  onClearMemoryState: () => void;
}): Promise<AccountDataDeletionResult> {
  const {
    isSignedIn,
    deleteFirestoreData,
    storage,
    clearGuestServerStore,
    onClearMemoryState,
  } = params;

  if (isSignedIn) {
    if (!deleteFirestoreData) {
      return {
        status: 'failed',
        firestoreDeleted: createEmptyFirestoreDeletionCounts(),
        localStorageClearedKeys: [],
        localStorageFailedKeys: [],
        memoryCleared: false,
        failures: [
          {
            scope: 'auth',
            code: 'unavailable',
            message: 'Cloud deletion service is unavailable. Please retry.',
          },
        ],
        retryable: true,
      };
    }

    let firestoreResult: AccountDataDeletionResult;
    try {
      firestoreResult = await deleteFirestoreData();
    } catch (err) {
      return {
        status: 'failed',
        firestoreDeleted: createEmptyFirestoreDeletionCounts(),
        localStorageClearedKeys: [],
        localStorageFailedKeys: [],
        memoryCleared: false,
        failures: [sanitizeDeletionError(err, 'user_profile')],
        retryable: true,
      };
    }

    if (firestoreResult.status === 'failed') {
      return {
        ...firestoreResult,
        localStorageClearedKeys: [],
        localStorageFailedKeys: [],
        memoryCleared: false,
      };
    }

    // Clear all 4 account localStorage keys on both completed and partial deletion so
    // already-deleted records cannot resurface from stale local browser storage.
    const { clearedKeys, failedKeys } = clearAccountLocalStorage(storage);
    const mergedFailures = [...firestoreResult.failures];
    if (failedKeys.length > 0) {
      mergedFailures.push({
        scope: 'local_storage',
        code: 'storage-error',
        message: 'Browser prevented clearing one or more local storage keys.',
      });
    }

    if (firestoreResult.status === 'completed') {
      onClearMemoryState();
      return {
        ...firestoreResult,
        status: failedKeys.length > 0 ? 'partial_failure' : 'completed',
        localStorageClearedKeys: clearedKeys,
        localStorageFailedKeys: failedKeys,
        memoryCleared: true,
        failures: mergedFailures,
        retryable: failedKeys.length > 0,
      };
    }

    // Partial Firestore deletion: keep live state synced to remaining cloud records and report honestly
    return {
      ...firestoreResult,
      status: 'partial_failure',
      localStorageClearedKeys: clearedKeys,
      localStorageFailedKeys: failedKeys,
      memoryCleared: false,
      failures: mergedFailures,
      retryable: true,
    };
  }

  // Guest / signed-out session: clear all 4 account localStorage keys + guest server fallback + memory
  const { clearedKeys, failedKeys } = clearAccountLocalStorage(storage);
  if (clearGuestServerStore) {
    await clearGuestServerStore().catch(() => {});
  }
  onClearMemoryState();

  const failures: AccountDeletionFailure[] =
    failedKeys.length > 0
      ? [
          {
            scope: 'local_storage',
            code: 'storage-error',
            message: 'Browser prevented clearing one or more local storage keys.',
          },
        ]
      : [];

  return {
    status: failures.length > 0 ? 'partial_failure' : 'completed',
    firestoreDeleted: createEmptyFirestoreDeletionCounts(),
    localStorageClearedKeys: clearedKeys,
    localStorageFailedKeys: failedKeys,
    memoryCleared: true,
    failures,
    retryable: failures.length > 0,
  };
}

export function formatAccountDeletionSummary(
  result: AccountDataDeletionResult,
  isSignedIn: boolean
): string {
  if (result.status === 'completed') {
    if (isSignedIn) {
      return 'All account data in Firestore and local browser storage has been permanently deleted. Your Google sign-in session remains active.';
    }
    return 'All local workspace bills, documents, client profiles, and Tally settings have been cleared from this browser.';
  }

  const uniqueReasons = Array.from(new Set(result.failures.map((f) => f.message))).slice(0, 2);
  const reasonSuffix = uniqueReasons.length > 0 ? ` ${uniqueReasons.join(' ')}` : '';

  if (result.status === 'partial_failure') {
    const deletedCount = countDeletedFirestoreRecords(result.firestoreDeleted);
    return `Partial deletion only: removed ${deletedCount} cloud record(s), but ${result.failures.length} step(s) failed.${reasonSuffix} Retry "Delete My Data" to finish purging remaining records.`;
  }

  return `Account data deletion failed and no cloud records were confirmed deleted.${reasonSuffix} Please retry.`;
}
