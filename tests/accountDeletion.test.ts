import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ACCOUNT_LOCAL_STORAGE_KEYS,
  EXTRA_WORKSPACE_STORAGE_KEYS,
  executeFirestoreAccountDeletion,
  runCompleteAccountDataDeletion,
  formatAccountDeletionSummary,
  sanitizeDeletionError,
  type FirestoreAccountDeletionAdapter,
  type FirestoreApiKeyRef,
} from '../src/accountDeletion';
import { DATA_DELETION_SECTIONS } from '../src/seoContent';

interface MockUserFirestoreData {
  profileExists: boolean;
  firmRole: 'owner' | 'reviewer' | 'staff';
  clients: Map<
    string,
    {
      docExists: boolean;
      ownerId: string;
      bills: Map<string, { ownerId: string; invoiceNumber: string }>;
      documents: Map<string, { ownerId: string; fileName: string }>;
    }
  >;
  legacyBills: Map<string, { ownerId: string }>;
  legacyDocuments: Map<string, { ownerId: string }>;
  teamMembers: Map<string, { ownerId: string }>;
  apiKeys: Map<string, { ownerId: string; keyHash: string }>;
}

class MockStorage implements Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  keys(): string[] {
    return Array.from(this.map.keys());
  }
}

function createPopulatedUserData(uid: string): MockUserFirestoreData {
  const clients = new Map<
    string,
    {
      docExists: boolean;
      ownerId: string;
      bills: Map<string, { ownerId: string; invoiceNumber: string }>;
      documents: Map<string, { ownerId: string; fileName: string }>;
    }
  >();

  clients.set('client_default', {
    docExists: true,
    ownerId: uid,
    bills: new Map([
      ['bill_def_1', { ownerId: uid, invoiceNumber: `${uid}-INV-001` }],
      ['bill_def_2', { ownerId: uid, invoiceNumber: `${uid}-INV-002` }],
    ]),
    documents: new Map([['doc_def_1', { ownerId: uid, fileName: 'default-doc.pdf' }]]),
  });

  clients.set('client_alpha', {
    docExists: true,
    ownerId: uid,
    bills: new Map([['bill_a_1', { ownerId: uid, invoiceNumber: `${uid}-ALPHA-1` }]]),
    documents: new Map([
      ['doc_a_1', { ownerId: uid, fileName: 'alpha-1.pdf' }],
      ['doc_a_2', { ownerId: uid, fileName: 'alpha-2.pdf' }],
    ]),
  });

  clients.set('client_beta', {
    docExists: true,
    ownerId: uid,
    bills: new Map([
      ['bill_b_1', { ownerId: uid, invoiceNumber: `${uid}-BETA-1` }],
      ['bill_b_2', { ownerId: uid, invoiceNumber: `${uid}-BETA-2` }],
    ]),
    documents: new Map([['doc_b_1', { ownerId: uid, fileName: 'beta-1.pdf' }]]),
  });

  return {
    profileExists: true,
    firmRole: 'owner',
    clients,
    legacyBills: new Map([['legacy_bill_1', { ownerId: uid }]]),
    legacyDocuments: new Map([['legacy_doc_1', { ownerId: uid }]]),
    teamMembers: new Map([['mem_1', { ownerId: uid }]]),
    apiKeys: new Map([['key_1', { ownerId: uid, keyHash: `hash_${uid}_1` }]]),
  };
}

function createMockFirestoreAdapter(
  db: Map<string, MockUserFirestoreData>,
  options?: {
    failHook?: (op: string, args: string[]) => Error | null;
    enforceOwnerRoleOnTeamAndKeys?: boolean;
  }
): { adapter: FirestoreAccountDeletionAdapter; callCount: () => number } {
  let calls = 0;

  const checkFail = (op: string, args: string[]) => {
    calls += 1;
    const err = options?.failHook?.(op, args);
    if (err) throw err;
  };

  const getUser = (uid: string) => db.get(uid);

  const adapter: FirestoreAccountDeletionAdapter = {
    listClientIds: async (uid) => {
      checkFail('listClientIds', [uid]);
      const user = getUser(uid);
      if (!user) return [];
      return Array.from(user.clients.entries())
        .filter(([, c]) => c.docExists && c.ownerId === uid)
        .map(([id]) => id);
    },
    listClientBillIds: async (uid, clientId) => {
      checkFail('listClientBillIds', [uid, clientId]);
      const client = getUser(uid)?.clients.get(clientId);
      if (!client) return [];
      return Array.from(client.bills.entries())
        .filter(([, b]) => b.ownerId === uid)
        .map(([id]) => id);
    },
    deleteClientBill: async (uid, clientId, billId) => {
      checkFail('deleteClientBill', [uid, clientId, billId]);
      getUser(uid)?.clients.get(clientId)?.bills.delete(billId);
    },
    listClientDocumentIds: async (uid, clientId) => {
      checkFail('listClientDocumentIds', [uid, clientId]);
      const client = getUser(uid)?.clients.get(clientId);
      if (!client) return [];
      return Array.from(client.documents.entries())
        .filter(([, d]) => d.ownerId === uid)
        .map(([id]) => id);
    },
    deleteClientDocument: async (uid, clientId, docId) => {
      checkFail('deleteClientDocument', [uid, clientId, docId]);
      getUser(uid)?.clients.get(clientId)?.documents.delete(docId);
    },
    deleteClientDoc: async (uid, clientId) => {
      checkFail('deleteClientDoc', [uid, clientId]);
      const client = getUser(uid)?.clients.get(clientId);
      if (client) {
        client.docExists = false;
      }
    },
    listLegacyBillIds: async (uid) => {
      checkFail('listLegacyBillIds', [uid]);
      const user = getUser(uid);
      if (!user) return [];
      return Array.from(user.legacyBills.entries())
        .filter(([, b]) => b.ownerId === uid)
        .map(([id]) => id);
    },
    deleteLegacyBill: async (uid, billId) => {
      checkFail('deleteLegacyBill', [uid, billId]);
      getUser(uid)?.legacyBills.delete(billId);
    },
    listLegacyDocumentIds: async (uid) => {
      checkFail('listLegacyDocumentIds', [uid]);
      const user = getUser(uid);
      if (!user) return [];
      return Array.from(user.legacyDocuments.entries())
        .filter(([, d]) => d.ownerId === uid)
        .map(([id]) => id);
    },
    deleteLegacyDocument: async (uid, docId) => {
      checkFail('deleteLegacyDocument', [uid, docId]);
      getUser(uid)?.legacyDocuments.delete(docId);
    },
    listTeamMemberIds: async (uid) => {
      checkFail('listTeamMemberIds', [uid]);
      const user = getUser(uid);
      if (!user) return [];
      return Array.from(user.teamMembers.entries())
        .filter(([, m]) => m.ownerId === uid)
        .map(([id]) => id);
    },
    deleteTeamMember: async (uid, memberId) => {
      checkFail('deleteTeamMember', [uid, memberId]);
      const user = getUser(uid);
      if (options?.enforceOwnerRoleOnTeamAndKeys && user?.profileExists && user.firmRole !== 'owner') {
        const err = new Error('Missing or insufficient permissions') as Error & { code: string };
        err.code = 'permission-denied';
        throw err;
      }
      user?.teamMembers.delete(memberId);
    },
    listApiKeys: async (uid): Promise<FirestoreApiKeyRef[]> => {
      checkFail('listApiKeys', [uid]);
      const user = getUser(uid);
      if (!user) return [];
      return Array.from(user.apiKeys.entries())
        .filter(([, k]) => k.ownerId === uid)
        .map(([id, k]) => ({ id, keyHash: k.keyHash }));
    },
    deleteApiKey: async (uid, keyId) => {
      checkFail('deleteApiKey', [uid, keyId]);
      const user = getUser(uid);
      if (options?.enforceOwnerRoleOnTeamAndKeys && user?.profileExists && user.firmRole !== 'owner') {
        const err = new Error('Missing or insufficient permissions') as Error & { code: string };
        err.code = 'permission-denied';
        throw err;
      }
      user?.apiKeys.delete(keyId);
    },
    deleteUserProfile: async (uid) => {
      checkFail('deleteUserProfile', [uid]);
      const user = getUser(uid);
      if (user) {
        user.profileExists = false;
      }
    },
  };

  return { adapter, callCount: () => calls };
}

function countRemainingUserRecords(user: MockUserFirestoreData | undefined): number {
  if (!user) return 0;
  let total = user.profileExists ? 1 : 0;
  for (const c of user.clients.values()) {
    if (c.docExists) total += 1;
    total += c.bills.size + c.documents.size;
  }
  total += user.legacyBills.size + user.legacyDocuments.size + user.teamMembers.size + user.apiKeys.size;
  return total;
}

function populateAllAccountLocalStorage(storage: MockStorage) {
  storage.setItem('ledgersutra_bills_v4', JSON.stringify([{ id: 'b1' }]));
  storage.setItem('ledgersutra_documents_v4', JSON.stringify([{ id: 'd1' }]));
  storage.setItem('ledgersutra_clients_v4', JSON.stringify([{ id: 'client_alpha' }]));
  storage.setItem('ledgersutra_tally_settings_v4', JSON.stringify({ purchaseLedger: 'GST Purchases' }));
  storage.setItem('ledgersutra_active_client_id_v4', 'client_alpha');
  // Unrelated browser preferences that should not be broken
  storage.setItem('ledgersutra_demo_scans_2026-12-08', '2');
}

test('1. Complete deletion removes multi-client Firestore records, root profile, all 4 LocalStorage keys, and memory state', async () => {
  const db = new Map<string, MockUserFirestoreData>([['user_a', createPopulatedUserData('user_a')]]);
  const { adapter } = createMockFirestoreAdapter(db);
  const storage = new MockStorage();
  populateAllAccountLocalStorage(storage);

  const revokedHashes: string[] = [];
  const memoryState = {
    bills: ['bill_def_1', 'bill_a_1'],
    documents: ['doc_def_1', 'doc_a_1'],
    clients: ['client_default', 'client_alpha', 'client_beta'],
    teamMembers: ['mem_1'],
    apiKeys: ['key_1'],
    tallySettings: { custom: true },
  };

  const result = await runCompleteAccountDataDeletion({
    isSignedIn: true,
    deleteFirestoreData: () =>
      executeFirestoreAccountDeletion({
        actorUid: 'user_a',
        actorEmailVerified: true,
        targetUserId: 'user_a',
        knownClientIds: ['client_default', 'client_alpha', 'client_beta'],
        adapter,
        revokeApiKeyHash: async (hash) => {
          revokedHashes.push(hash);
        },
      }),
    storage,
    onClearMemoryState: () => {
      memoryState.bills = [];
      memoryState.documents = [];
      memoryState.clients = [];
      memoryState.teamMembers = [];
      memoryState.apiKeys = [];
      memoryState.tallySettings = { custom: false };
    },
  });

  assert.equal(result.status, 'completed');
  assert.equal(result.failures.length, 0);
  assert.equal(result.retryable, false);
  assert.equal(result.memoryCleared, true);
  assert.equal(result.firestoreDeleted.clients, 3);
  assert.equal(result.firestoreDeleted.bills, 5);
  assert.equal(result.firestoreDeleted.documents, 4);
  assert.equal(result.firestoreDeleted.legacyBills, 1);
  assert.equal(result.firestoreDeleted.legacyDocuments, 1);
  assert.equal(result.firestoreDeleted.teamMembers, 1);
  assert.equal(result.firestoreDeleted.apiKeys, 1);
  assert.equal(result.firestoreDeleted.userProfileDeleted, true);
  assert.deepEqual(revokedHashes, ['hash_user_a_1']);

  // Zero Firestore records remain for user_a
  assert.equal(countRemainingUserRecords(db.get('user_a')), 0);

  // All 4 required LocalStorage keys + active client ID removed
  for (const key of [...ACCOUNT_LOCAL_STORAGE_KEYS, ...EXTRA_WORKSPACE_STORAGE_KEYS]) {
    assert.equal(storage.getItem(key), null, `Expected ${key} to be removed`);
    assert.ok(result.localStorageClearedKeys.includes(key));
  }
  assert.equal(storage.getItem('ledgersutra_demo_scans_2026-12-08'), '2');

  // Memory state cleared
  assert.deepEqual(memoryState.bills, []);
  assert.deepEqual(memoryState.documents, []);
  assert.deepEqual(memoryState.clients, []);
  assert.deepEqual(memoryState.teamMembers, []);
  assert.deepEqual(memoryState.apiKeys, []);
});

test('2. Firestore permission-denied failure reports honest failure without fake success or clearing memory', async () => {
  const db = new Map<string, MockUserFirestoreData>([['user_a', createPopulatedUserData('user_a')]]);
  const { adapter } = createMockFirestoreAdapter(db, {
    failHook: () => {
      const err = new Error('Missing or insufficient permissions') as Error & { code: string };
      err.code = 'permission-denied';
      return err;
    },
  });
  const storage = new MockStorage();
  populateAllAccountLocalStorage(storage);

  let memoryCleared = false;
  const result = await runCompleteAccountDataDeletion({
    isSignedIn: true,
    deleteFirestoreData: () =>
      executeFirestoreAccountDeletion({
        actorUid: 'user_a',
        actorEmailVerified: true,
        targetUserId: 'user_a',
        adapter,
      }),
    storage,
    onClearMemoryState: () => {
      memoryCleared = true;
    },
  });

  assert.equal(result.status, 'failed');
  assert.equal(result.memoryCleared, false);
  assert.equal(memoryCleared, false);
  assert.equal(result.localStorageClearedKeys.length, 0);
  assert.ok(result.failures.length > 0);
  assert.ok(result.failures.every((f) => f.code === 'permission-denied'));
  assert.ok(countRemainingUserRecords(db.get('user_a')) > 0);

  const summary = formatAccountDeletionSummary(result, true);
  assert.match(summary, /failed/i);
  assert.doesNotMatch(summary, /permanently deleted/i);
});

test('3. Firestore network failure reports retryable failure and leaves user root document intact', async () => {
  const db = new Map<string, MockUserFirestoreData>([['user_a', createPopulatedUserData('user_a')]]);
  const { adapter } = createMockFirestoreAdapter(db, {
    failHook: () => {
      const err = new Error('Client is offline / network unavailable') as Error & { code: string };
      err.code = 'unavailable';
      return err;
    },
  });

  const result = await executeFirestoreAccountDeletion({
    actorUid: 'user_a',
    actorEmailVerified: true,
    targetUserId: 'user_a',
    adapter,
  });

  assert.equal(result.status, 'failed');
  assert.equal(result.retryable, true);
  assert.equal(result.firestoreDeleted.userProfileDeleted, false);
  assert.equal(db.get('user_a')?.profileExists, true);
  assert.ok(result.failures.some((f) => f.code === 'unavailable'));
});

test('4. Partial deletion preserves parent client & root profile for discovery and completes cleanly on retry', async () => {
  const db = new Map<string, MockUserFirestoreData>([['user_a', createPopulatedUserData('user_a')]]);
  let failOnceOnBetaBill2 = true;

  const { adapter } = createMockFirestoreAdapter(db, {
    failHook: (op, args) => {
      if (op === 'deleteClientBill' && args[1] === 'client_beta' && args[2] === 'bill_b_2' && failOnceOnBetaBill2) {
        failOnceOnBetaBill2 = false;
        const err = new Error('Temporary network timeout') as Error & { code: string };
        err.code = 'unavailable';
        return err;
      }
      return null;
    },
  });
  const storage = new MockStorage();
  populateAllAccountLocalStorage(storage);

  let memoryClearedCount = 0;

  // Attempt 1: hits transient failure on client_beta/bill_b_2
  const firstResult = await runCompleteAccountDataDeletion({
    isSignedIn: true,
    deleteFirestoreData: () =>
      executeFirestoreAccountDeletion({
        actorUid: 'user_a',
        actorEmailVerified: true,
        targetUserId: 'user_a',
        adapter,
      }),
    storage,
    onClearMemoryState: () => {
      memoryClearedCount += 1;
    },
  });

  assert.equal(firstResult.status, 'partial_failure');
  assert.equal(firstResult.retryable, true);
  assert.equal(firstResult.memoryCleared, false);
  assert.equal(memoryClearedCount, 0);
  assert.equal(firstResult.failures.length, 1);
  assert.equal(firstResult.failures[0].scope, 'client_bills');

  // client_beta doc & user root doc MUST stay intact so retry discovers bill_b_2 cleanly
  assert.equal(db.get('user_a')?.clients.get('client_beta')?.docExists, true);
  assert.equal(db.get('user_a')?.clients.get('client_beta')?.bills.has('bill_b_2'), true);
  assert.equal(db.get('user_a')?.clients.get('client_alpha')?.docExists, false);
  assert.equal(db.get('user_a')?.profileExists, true);

  // Stale LocalStorage keys were cleared so deleted records cannot resurface
  for (const key of ACCOUNT_LOCAL_STORAGE_KEYS) {
    assert.equal(storage.getItem(key), null);
  }

  const firstSummary = formatAccountDeletionSummary(firstResult, true);
  assert.match(firstSummary, /Partial deletion/i);
  assert.match(firstSummary, /Retry/i);

  // Attempt 2: retry finishes remaining records cleanly
  const retryResult = await runCompleteAccountDataDeletion({
    isSignedIn: true,
    deleteFirestoreData: () =>
      executeFirestoreAccountDeletion({
        actorUid: 'user_a',
        actorEmailVerified: true,
        targetUserId: 'user_a',
        adapter,
      }),
    storage,
    onClearMemoryState: () => {
      memoryClearedCount += 1;
    },
  });

  assert.equal(retryResult.status, 'completed');
  assert.equal(retryResult.failures.length, 0);
  assert.equal(retryResult.retryable, false);
  assert.equal(retryResult.memoryCleared, true);
  assert.equal(memoryClearedCount, 1);
  assert.equal(retryResult.firestoreDeleted.bills, 1);
  assert.equal(retryResult.firestoreDeleted.clients, 1);
  assert.equal(retryResult.firestoreDeleted.userProfileDeleted, true);
  assert.equal(countRemainingUserRecords(db.get('user_a')), 0);
});

test('5. Orphaned client subcollections (missing parent client doc) are still purged via default and known client IDs', async () => {
  const userData = createPopulatedUserData('user_a');
  // Simulate a missing parent doc for client_default and an archived/previously deleted parent doc for client_orphan
  userData.clients.get('client_default')!.docExists = false;
  userData.clients.set('client_orphan', {
    docExists: false,
    ownerId: 'user_a',
    bills: new Map([['orphan_bill_1', { ownerId: 'user_a', invoiceNumber: 'ORPH-1' }]]),
    documents: new Map([['orphan_doc_1', { ownerId: 'user_a', fileName: 'orphan.pdf' }]]),
  });

  const db = new Map<string, MockUserFirestoreData>([['user_a', userData]]);
  const { adapter } = createMockFirestoreAdapter(db);

  const result = await executeFirestoreAccountDeletion({
    actorUid: 'user_a',
    actorEmailVerified: true,
    targetUserId: 'user_a',
    knownClientIds: ['client_orphan'],
    adapter,
  });

  assert.equal(result.status, 'completed');
  assert.equal(countRemainingUserRecords(db.get('user_a')), 0);
  assert.equal(db.get('user_a')?.clients.get('client_orphan')?.bills.size, 0);
  assert.equal(db.get('user_a')?.clients.get('client_orphan')?.documents.size, 0);
});

test('6. Cross-user isolation blocks mismatched actor/target and preserves other users completely', async () => {
  const db = new Map<string, MockUserFirestoreData>([
    ['user_a', createPopulatedUserData('user_a')],
    ['user_b', createPopulatedUserData('user_b')],
  ]);
  const initialUserBCount = countRemainingUserRecords(db.get('user_b'));

  // 6a. User A attempts to delete User B -> blocked before any adapter call
  const { adapter: blockedAdapter, callCount: blockedCalls } = createMockFirestoreAdapter(db);
  const crossAttempt = await executeFirestoreAccountDeletion({
    actorUid: 'user_a',
    actorEmailVerified: true,
    targetUserId: 'user_b',
    adapter: blockedAdapter,
  });
  assert.equal(crossAttempt.status, 'failed');
  assert.equal(crossAttempt.retryable, false);
  assert.equal(crossAttempt.failures[0].code, 'permission-denied');
  assert.equal(blockedCalls(), 0);
  assert.equal(countRemainingUserRecords(db.get('user_b')), initialUserBCount);

  // 6b. Unverified email user -> blocked before any adapter call
  const unverifiedAttempt = await executeFirestoreAccountDeletion({
    actorUid: 'user_a',
    actorEmailVerified: false,
    targetUserId: 'user_a',
    adapter: blockedAdapter,
  });
  assert.equal(unverifiedAttempt.status, 'failed');
  assert.equal(unverifiedAttempt.failures[0].code, 'unauthenticated');
  assert.equal(blockedCalls(), 0);

  // 6c. User A deletes User A -> User A is completely purged while User B is 100% untouched
  const { adapter } = createMockFirestoreAdapter(db);
  const selfDelete = await executeFirestoreAccountDeletion({
    actorUid: 'user_a',
    actorEmailVerified: true,
    targetUserId: 'user_a',
    adapter,
  });
  assert.equal(selfDelete.status, 'completed');
  assert.equal(countRemainingUserRecords(db.get('user_a')), 0);
  assert.equal(countRemainingUserRecords(db.get('user_b')), initialUserBCount);
});

test('7. Repeated deletion request on already-purged account is idempotent and succeeds with zero errors', async () => {
  const db = new Map<string, MockUserFirestoreData>([['user_a', createPopulatedUserData('user_a')]]);
  const { adapter } = createMockFirestoreAdapter(db);
  const storage = new MockStorage();
  populateAllAccountLocalStorage(storage);

  const first = await runCompleteAccountDataDeletion({
    isSignedIn: true,
    deleteFirestoreData: () =>
      executeFirestoreAccountDeletion({
        actorUid: 'user_a',
        actorEmailVerified: true,
        targetUserId: 'user_a',
        adapter,
      }),
    storage,
    onClearMemoryState: () => {},
  });
  assert.equal(first.status, 'completed');

  const second = await runCompleteAccountDataDeletion({
    isSignedIn: true,
    deleteFirestoreData: () =>
      executeFirestoreAccountDeletion({
        actorUid: 'user_a',
        actorEmailVerified: true,
        targetUserId: 'user_a',
        adapter,
      }),
    storage,
    onClearMemoryState: () => {},
  });

  assert.equal(second.status, 'completed');
  assert.equal(second.failures.length, 0);
  assert.equal(second.firestoreDeleted.bills, 0);
  assert.equal(second.firestoreDeleted.clients, 0);
  assert.equal(countRemainingUserRecords(db.get('user_a')), 0);
  for (const key of ACCOUNT_LOCAL_STORAGE_KEYS) {
    assert.equal(storage.getItem(key), null);
  }
});

test('8. Reload after deletion: no deleted records reappear from LocalStorage, guest store, or Firestore snapshot', async () => {
  const db = new Map<string, MockUserFirestoreData>([['user_a', createPopulatedUserData('user_a')]]);
  const { adapter } = createMockFirestoreAdapter(db);
  const storage = new MockStorage();
  populateAllAccountLocalStorage(storage);

  // Delete signed-in account data
  const result = await runCompleteAccountDataDeletion({
    isSignedIn: true,
    deleteFirestoreData: () =>
      executeFirestoreAccountDeletion({
        actorUid: 'user_a',
        actorEmailVerified: true,
        targetUserId: 'user_a',
        adapter,
      }),
    storage,
    onClearMemoryState: () => {},
  });
  assert.equal(result.status, 'completed');

  // Simulated reload: re-read all 4 LocalStorage keys and re-list Firestore collections
  for (const key of ACCOUNT_LOCAL_STORAGE_KEYS) {
    assert.equal(storage.getItem(key), null);
  }
  assert.deepEqual(await adapter.listClientIds('user_a'), []);
  assert.deepEqual(await adapter.listClientBillIds('user_a', 'client_default'), []);
  assert.deepEqual(await adapter.listClientDocumentIds('user_a', 'client_default'), []);
  assert.deepEqual(await adapter.listLegacyBillIds('user_a'), []);
  assert.deepEqual(await adapter.listLegacyDocumentIds('user_a'), []);
  assert.deepEqual(await adapter.listTeamMemberIds('user_a'), []);
  assert.deepEqual(await adapter.listApiKeys('user_a'), []);
  assert.equal(db.get('user_a')?.profileExists, false);

  // Guest-mode deletion + simulated reload clears localStorage and calls guest store purge
  const guestStorage = new MockStorage();
  populateAllAccountLocalStorage(guestStorage);
  let guestStoreCleared = false;
  const guestResult = await runCompleteAccountDataDeletion({
    isSignedIn: false,
    storage: guestStorage,
    clearGuestServerStore: async () => {
      guestStoreCleared = true;
    },
    onClearMemoryState: () => {},
  });
  assert.equal(guestResult.status, 'completed');
  assert.equal(guestStoreCleared, true);
  for (const key of ACCOUNT_LOCAL_STORAGE_KEYS) {
    assert.equal(guestStorage.getItem(key), null);
  }

  // Verify source invariants: firebase.ts onSnapshot no longer auto-writes client_default on empty list
  const firebaseSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase.ts'), 'utf8');
  const clientsSnapshotIdx = firebaseSrc.indexOf("collection(db, 'users', uid, 'clients')");
  assert.ok(clientsSnapshotIdx > 0);
  const snapshotSlice = firebaseSrc.slice(clientsSnapshotIdx, clientsSnapshotIdx + 1200);
  assert.equal(
    snapshotSlice.includes('saveClientToFirestore'),
    false,
    'onSnapshot must not recreate deleted client_default documents in Firestore'
  );
});

test('9. Error sanitization never exposes invoice contents, customer PII, emails, or API credentials', () => {
  const sensitiveError = new Error(
    'permission-denied while deleting INV-SECRET-999 for Sharma Secret Traders (27ABCDE1234F1Z5) user ca@secretfirm.in key ls_live_secret_token_xyz'
  );
  const sanitized = sanitizeDeletionError(sensitiveError, 'client_bills');

  assert.equal(sanitized.code, 'permission-denied');
  assert.doesNotMatch(sanitized.message, /INV-SECRET-999|Sharma Secret|27ABCDE1234F1Z5|ca@secretfirm\.in|ls_live_secret/i);

  const summary = formatAccountDeletionSummary(
    {
      status: 'failed',
      firestoreDeleted: {
        clients: 0,
        bills: 0,
        documents: 0,
        legacyBills: 0,
        legacyDocuments: 0,
        teamMembers: 0,
        apiKeys: 0,
        userProfileDeleted: false,
      },
      localStorageClearedKeys: [],
      localStorageFailedKeys: [],
      memoryCleared: false,
      failures: [sanitized],
      retryable: true,
    },
    true
  );
  assert.doesNotMatch(summary, /INV-SECRET-999|Sharma Secret|27ABCDE1234F1Z5|ca@secretfirm\.in|ls_live_secret/i);
});

test('10. Non-owner firmRole blocked by Firestore rules on teamMembers/apiKeys reports honest partial_failure', async () => {
  const userData = createPopulatedUserData('user_staff');
  userData.firmRole = 'staff';
  const db = new Map<string, MockUserFirestoreData>([['user_staff', userData]]);
  const { adapter } = createMockFirestoreAdapter(db, { enforceOwnerRoleOnTeamAndKeys: true });

  const result = await executeFirestoreAccountDeletion({
    actorUid: 'user_staff',
    actorEmailVerified: true,
    targetUserId: 'user_staff',
    adapter,
  });

  assert.equal(result.status, 'partial_failure');
  assert.equal(result.firestoreDeleted.bills, 5);
  assert.equal(result.firestoreDeleted.documents, 4);
  assert.equal(result.firestoreDeleted.clients, 3);
  assert.equal(result.firestoreDeleted.userProfileDeleted, false);
  assert.ok(result.failures.some((f) => f.scope === 'team_members' && f.code === 'permission-denied'));
  assert.ok(result.failures.some((f) => f.scope === 'api_keys' && f.code === 'permission-denied'));
});

test('11. Data Deletion documentation reflects Tab 7 Delete My Data, removes Clear Sheet, and distinguishes Auth account deletion', () => {
  const combinedText = DATA_DELETION_SECTIONS.map((s) =>
    [s.title, ...s.paragraphs, ...(s.bullets || [])].join(' ')
  ).join('\n');

  assert.equal(combinedText.includes('Clear Sheet'), false, 'Nonexistent Clear Sheet button must not be documented');
  assert.match(combinedText, /Tab 7:\s*Accuracy\s*&\s*API/i);
  assert.match(combinedText, /Delete My Data/i);
  assert.match(combinedText, /Firebase Authentication|Google account/i);
  for (const key of ACCOUNT_LOCAL_STORAGE_KEYS) {
    assert.ok(combinedText.includes(key), `Documentation must list ${key}`);
  }
});
