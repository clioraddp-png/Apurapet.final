import type { AccountCartItem, UserAccountDoc } from "./accountTypes";

const ACCOUNTS_STORAGE_KEY = "apurapet_demo_accounts_v1";
const SESSION_STORAGE_KEY = "apurapet_demo_session_v1";
const PASSWORD_ITERATIONS = 120_000;

export type DemoAccountRecord = {
  uid: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  normalizedEmail: string;
  passwordSalt: string;
  passwordVerifier: string;
  passwordIterations: number;
  phone: string;
  favoriteIds: string[];
  cartItems: AccountCartItem[];
  appliedGuestMergeIds: string[];
  createdAtMs: number;
  updatedAtMs: number;
};

type DemoSession = {
  uid: string;
};

function normalizeEmail(email: string): string {
  return email.trim().toLocaleLowerCase("es-PE");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window.btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = window.atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function derivePasswordVerifier(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<string> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: new Uint8Array(salt).buffer,
      iterations,
    },
    material,
    256,
  );
  return bytesToBase64(new Uint8Array(bits));
}

function loadAccounts(): DemoAccountRecord[] {
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAccounts(accounts: DemoAccountRecord[]): void {
  window.localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
}

function saveSession(uid: string): void {
  const session: DemoSession = { uid };
  window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

function sanitizeCartItems(items: AccountCartItem[]): AccountCartItem[] {
  const quantities = new Map<string, number>();
  for (const item of items) {
    const productId = String(item?.productId ?? "");
    if (!productId) continue;
    const quantity = Math.max(1, Math.min(99, Math.floor(Number(item?.quantity) || 1)));
    quantities.set(productId, Math.min(99, (quantities.get(productId) || 0) + quantity));
  }
  return Array.from(quantities, ([productId, quantity]) => ({ productId, quantity })).slice(0, 50);
}

function sanitizeFavoriteIds(ids: string[]): string[] {
  return Array.from(new Set(ids.filter((id) => typeof id === "string" && id.length > 0))).slice(
    0,
    50,
  );
}

function updateAccount(
  uid: string,
  updater: (account: DemoAccountRecord) => DemoAccountRecord,
): DemoAccountRecord {
  const accounts = loadAccounts();
  const index = accounts.findIndex((account) => account.uid === uid);
  if (index < 0) throw new Error("No encontramos esta cuenta de prueba.");
  const updated = updater(accounts[index]);
  accounts[index] = updated;
  saveAccounts(accounts);
  return updated;
}

export async function registerDemoAccount(input: {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}): Promise<DemoAccountRecord> {
  const normalizedEmail = normalizeEmail(input.email);
  const accounts = loadAccounts();
  if (accounts.some((account) => account.normalizedEmail === normalizedEmail)) {
    throw new Error("Este correo ya está registrado. Inicia sesión con tu cuenta de prueba.");
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const passwordVerifier = await derivePasswordVerifier(
    input.password,
    salt,
    PASSWORD_ITERATIONS,
  );
  const now = Date.now();
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const record: DemoAccountRecord = {
    uid: `demo_${crypto.randomUUID()}`,
    firstName,
    lastName,
    fullName: `${firstName} ${lastName}`,
    email: input.email.trim(),
    normalizedEmail,
    passwordSalt: bytesToBase64(salt),
    passwordVerifier,
    passwordIterations: PASSWORD_ITERATIONS,
    phone: "",
    favoriteIds: [],
    cartItems: [],
    appliedGuestMergeIds: [],
    createdAtMs: now,
    updatedAtMs: now,
  };
  saveAccounts([...accounts, record]);
  saveSession(record.uid);
  return record;
}

export async function loginDemoAccount(
  email: string,
  password: string,
): Promise<DemoAccountRecord> {
  const account = loadAccounts().find(
    (candidate) => candidate.normalizedEmail === normalizeEmail(email),
  );
  if (!account) {
    throw new Error("Correo o contraseña incorrectos.");
  }
  const verifier = await derivePasswordVerifier(
    password,
    base64ToBytes(account.passwordSalt),
    account.passwordIterations,
  );
  if (verifier !== account.passwordVerifier) {
    throw new Error("Correo o contraseña incorrectos.");
  }
  saveSession(account.uid);
  return account;
}

export function restoreDemoSession(): DemoAccountRecord | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as DemoSession;
    return loadAccounts().find((account) => account.uid === session.uid) ?? null;
  } catch {
    return null;
  }
}

export function logoutDemoAccount(): void {
  window.localStorage.removeItem(SESSION_STORAGE_KEY);
}

export function mergeGuestStateIntoDemoAccount(
  uid: string,
  mergeId: string,
  guestCartItems: AccountCartItem[],
  guestFavoriteIds: string[],
): DemoAccountRecord {
  return updateAccount(uid, (account) => {
    if (account.appliedGuestMergeIds.includes(mergeId)) return account;
    return {
      ...account,
      cartItems: sanitizeCartItems([...account.cartItems, ...guestCartItems]),
      favoriteIds: sanitizeFavoriteIds([...account.favoriteIds, ...guestFavoriteIds]),
      appliedGuestMergeIds: [...account.appliedGuestMergeIds, mergeId].slice(-20),
      updatedAtMs: Date.now(),
    };
  });
}

export function saveDemoShoppingState(
  uid: string,
  cartItems: AccountCartItem[],
  favoriteIds: string[],
): DemoAccountRecord {
  return updateAccount(uid, (account) => ({
    ...account,
    cartItems: sanitizeCartItems(cartItems),
    favoriteIds: sanitizeFavoriteIds(favoriteIds),
    updatedAtMs: Date.now(),
  }));
}

export function demoRecordToAccount(record: DemoAccountRecord): UserAccountDoc {
  return {
    uid: record.uid,
    fullName: record.fullName,
    email: record.email,
    phone: record.phone,
    language: "es-PE",
    notifications: {
      promotions: false,
      recommendations: true,
      orderStatus: true,
      careReminders: false,
    },
    favoriteIds: record.favoriteIds,
    cartItems: record.cartItems,
    appliedGuestMergeIds: record.appliedGuestMergeIds,
    createdAtMs: record.createdAtMs,
    updatedAtMs: record.updatedAtMs,
  };
}
