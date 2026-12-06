import {
  EmailAuthProvider,
  deleteUser,
  reauthenticateWithCredential,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
  type User,
} from "firebase/auth";
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import type { ConfirmedOrder } from "./checkoutData";
import { catalogProducts } from "./productSheetsData";
import { OperationType, db, handleFirestoreError } from "./firebase";
import {
  DEFAULT_NOTIFICATION_PREFS,
  isSafePetPhotoUrl,
  type AddressInput,
  type AccountCartItem,
  type NotificationPrefs,
  type PaymentMethodInput,
  type PetInput,
  type PetProfile,
  type SavedAddress,
  type SavedOrder,
  type SavedPaymentMethod,
  type UserAccountDoc,
} from "./accountTypes";

function tsToMs(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (value && typeof value === "object" && "toMillis" in value) {
    const fn = (value as { toMillis?: () => number }).toMillis;
    if (typeof fn === "function") return fn.call(value);
  }
  return Date.now();
}

function createDocId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function sanitizeFavoriteIds(ids: string[]): string[] {
  const validSet = new Set(catalogProducts.map((p) => p.id));
  const unique: string[] = [];
  for (const id of ids) {
    if (typeof id === "string" && validSet.has(id) && !unique.includes(id)) {
      unique.push(id);
      if (unique.length >= 50) break;
    }
  }
  return unique;
}

function sanitizeCartItems(items: AccountCartItem[]): AccountCartItem[] {
  const validIds = new Set(catalogProducts.map((product) => product.id));
  const quantities = new Map<string, number>();
  for (const item of items) {
    const productId = String(item?.productId ?? "");
    if (!validIds.has(productId)) continue;
    const quantity = Math.max(1, Math.min(99, Math.floor(Number(item?.quantity) || 1)));
    quantities.set(productId, Math.min(99, (quantities.get(productId) || 0) + quantity));
  }
  return Array.from(quantities, ([productId, quantity]) => ({ productId, quantity })).slice(0, 50);
}

function sanitizeMergeIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(
    new Set(
      ids
        .map((id) => String(id))
        .filter((id) => /^[a-zA-Z0-9_-]{8,80}$/.test(id)),
    ),
  ).slice(-20);
}

export async function ensureUserAccountDoc(
  user: User,
  overrideFullName?: string,
): Promise<void> {
  const userPath = `users/${user.uid}`;
  const ref = doc(db, "users", user.uid);
  const safeEmail = (user.email || "usuario@apurapet.local").trim().slice(0, 180);
  const fallbackName =
    overrideFullName?.trim() ||
    user.displayName?.trim() ||
    safeEmail.split("@")[0] ||
    "Usuario ApuraPet";
  const safeName = fallbackName.slice(0, 100);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        fullName: safeName,
        email: safeEmail,
        phone: "",
        language: "es-PE",
        notifications: DEFAULT_NOTIFICATION_PREFS,
        favoriteIds: [],
        cartItems: [],
        appliedGuestMergeIds: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data();
      const updates: Record<string, unknown> = {};
      if (overrideFullName?.trim() && existingData.fullName !== safeName) {
        updates.fullName = safeName;
      }
      if (user.email && existingData.email !== safeEmail) {
        updates.email = safeEmail;
      }
      if (!Array.isArray(existingData.cartItems)) {
        updates.cartItems = [];
      }
      if (!Array.isArray(existingData.appliedGuestMergeIds)) {
        updates.appliedGuestMergeIds = [];
      }
      if (Object.keys(updates).length > 0) {
        updates.updatedAt = serverTimestamp();
        await updateDoc(ref, updates);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function subscribeUserAccountBundle(
  uid: string,
  callbacks: {
    onAccount: (docData: UserAccountDoc | null) => void;
    onPets: (pets: PetProfile[]) => void;
    onAddresses: (addresses: SavedAddress[]) => void;
    onPaymentMethods: (methods: SavedPaymentMethod[]) => void;
    onOrders: (orders: SavedOrder[]) => void;
    onError: (err: Error) => void;
  },
): Unsubscribe {
  const unsubAccount = onSnapshot(
    doc(db, "users", uid),
    (snap) => {
      if (!snap.exists()) {
        callbacks.onAccount(null);
        return;
      }
      const d = snap.data();
      const rawNotif = (d.notifications ?? {}) as Partial<NotificationPrefs>;
      callbacks.onAccount({
        uid: String(d.uid ?? uid),
        fullName: String(d.fullName ?? ""),
        email: String(d.email ?? ""),
        phone: String(d.phone ?? ""),
        language: "es-PE",
        notifications: {
          promotions: Boolean(rawNotif.promotions ?? false),
          recommendations: Boolean(rawNotif.recommendations ?? true),
          orderStatus: Boolean(rawNotif.orderStatus ?? true),
          careReminders: Boolean(rawNotif.careReminders ?? false),
        },
        favoriteIds: Array.isArray(d.favoriteIds)
          ? sanitizeFavoriteIds(d.favoriteIds.map((x) => String(x)))
          : [],
        cartItems: Array.isArray(d.cartItems)
          ? sanitizeCartItems(
              d.cartItems.map((item) => ({
                productId: String(item?.productId ?? ""),
                quantity: Number(item?.quantity ?? 1),
              })),
            )
          : [],
        appliedGuestMergeIds: sanitizeMergeIds(d.appliedGuestMergeIds),
        createdAtMs: tsToMs(d.createdAt),
        updatedAtMs: tsToMs(d.updatedAt),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    },
  );

  const petsQuery = query(collection(db, "users", uid, "pets"), where("ownerId", "==", uid));
  const unsubPets = onSnapshot(
    petsQuery,
    (snap) => {
      const list: PetProfile[] = snap.docs.map((item) => {
        const d = item.data();
        const speciesRaw = String(d.species ?? "Perro");
        const species: PetProfile["species"] =
          speciesRaw === "Gato" || speciesRaw === "Otro" ? speciesRaw : "Perro";
        const photoRaw = String(d.photoDataUrl ?? "");
        return {
          id: item.id,
          ownerId: String(d.ownerId ?? uid),
          name: String(d.name ?? ""),
          species,
          breed: String(d.breed ?? ""),
          age: String(d.age ?? ""),
          weight: String(d.weight ?? ""),
          photoDataUrl: isSafePetPhotoUrl(photoRaw) ? photoRaw : "",
          createdAtMs: tsToMs(d.createdAt),
          updatedAtMs: tsToMs(d.updatedAt),
        };
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      callbacks.onPets(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/pets`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    },
  );

  const addrQuery = query(collection(db, "users", uid, "addresses"), where("ownerId", "==", uid));
  const unsubAddr = onSnapshot(
    addrQuery,
    (snap) => {
      const list: SavedAddress[] = snap.docs.map((item) => {
        const d = item.data();
        return {
          id: item.id,
          ownerId: String(d.ownerId ?? uid),
          label: String(d.label ?? "Casa"),
          nombre: String(d.nombre ?? ""),
          apellidos: String(d.apellidos ?? ""),
          correo: String(d.correo ?? ""),
          celular: String(d.celular ?? ""),
          departamento: String(d.departamento ?? ""),
          provincia: String(d.provincia ?? ""),
          distrito: String(d.distrito ?? ""),
          direccion: String(d.direccion ?? ""),
          interior: String(d.interior ?? ""),
          referencia: String(d.referencia ?? ""),
          isDefault: Boolean(d.isDefault),
          createdAtMs: tsToMs(d.createdAt),
          updatedAtMs: tsToMs(d.updatedAt),
        };
      });
      list.sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return b.createdAtMs - a.createdAtMs;
      });
      callbacks.onAddresses(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/addresses`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    },
  );

  const payQuery = query(
    collection(db, "users", uid, "paymentMethods"),
    where("ownerId", "==", uid),
  );
  const unsubPay = onSnapshot(
    payQuery,
    (snap) => {
      const list: SavedPaymentMethod[] = snap.docs.map((item) => {
        const d = item.data();
        const kindRaw = String(d.kind ?? "tarjeta");
        const kind: SavedPaymentMethod["kind"] =
          kindRaw === "yape" || kindRaw === "plin" ? kindRaw : "tarjeta";
        const brandRaw = String(d.brand ?? "Visa");
        const brand: SavedPaymentMethod["brand"] =
          brandRaw === "Mastercard" ||
          brandRaw === "Amex" ||
          brandRaw === "Yape" ||
          brandRaw === "Plin"
            ? brandRaw
            : "Visa";
        return {
          id: item.id,
          ownerId: String(d.ownerId ?? uid),
          kind,
          brand,
          alias: String(d.alias ?? ""),
          last4: String(d.last4 ?? "").slice(0, 4),
          holderName: String(d.holderName ?? ""),
          phone: String(d.phone ?? ""),
          isDefault: Boolean(d.isDefault),
          isDemo: true,
          createdAtMs: tsToMs(d.createdAt),
          updatedAtMs: tsToMs(d.updatedAt),
        };
      });
      list.sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return b.createdAtMs - a.createdAtMs;
      });
      callbacks.onPaymentMethods(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/paymentMethods`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    },
  );

  const ordersQuery = query(collection(db, "users", uid, "orders"), where("ownerId", "==", uid));
  const unsubOrders = onSnapshot(
    ordersQuery,
    (snap) => {
      const list: SavedOrder[] = snap.docs.map((item) => {
        const d = item.data();
        const rawStatus = String(d.status ?? "en_preparacion");
        const status: SavedOrder["status"] =
          rawStatus === "en_camino" || rawStatus === "entregado" || rawStatus === "cancelado"
            ? rawStatus
            : "en_preparacion";
        const rawDelivery = (d.delivery ?? {}) as Record<string, unknown>;
        const rawItems = Array.isArray(d.items) ? d.items : [];
        return {
          id: item.id,
          ownerId: String(d.ownerId ?? uid),
          orderNumber: String(d.orderNumber ?? "AP-000000"),
          status,
          isDemo: true,
          subtotal: Number(d.subtotal ?? 0),
          shippingCost: Number(d.shippingCost ?? 0),
          shippingLabel: String(d.shippingLabel ?? "Envío estándar"),
          shippingEta: String(d.shippingEta ?? "2 a 4 días hábiles"),
          total: Number(d.total ?? 0),
          paymentMethod: d.paymentMethod === "yape" ? "yape" : "tarjeta",
          paymentMethodLabel: String(d.paymentMethodLabel ?? "Tarjeta"),
          receiptType: d.receiptType === "factura" ? "factura" : "boleta",
          receiptLabel: String(d.receiptLabel ?? "Boleta"),
          delivery: {
            nombre: String(rawDelivery.nombre ?? ""),
            apellidos: String(rawDelivery.apellidos ?? ""),
            correo: String(rawDelivery.correo ?? ""),
            celular: String(rawDelivery.celular ?? ""),
            departamento: String(rawDelivery.departamento ?? ""),
            provincia: String(rawDelivery.provincia ?? ""),
            distrito: String(rawDelivery.distrito ?? ""),
            direccion: String(rawDelivery.direccion ?? ""),
            interior: String(rawDelivery.interior ?? ""),
            referencia: String(rawDelivery.referencia ?? ""),
          },
          items: rawItems.map((it) => ({
            productId: String(it.productId ?? ""),
            name: String(it.name ?? ""),
            image: String(it.image ?? ""),
            unitPrice: Number(it.unitPrice ?? 0),
            quantity: Number(it.quantity ?? 1),
            lineSubtotal: Number(it.lineSubtotal ?? 0),
          })),
          createdAtMs: tsToMs(d.createdAt),
          updatedAtMs: tsToMs(d.updatedAt),
        };
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      callbacks.onOrders(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/orders`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    },
  );

  return () => {
    unsubAccount();
    unsubPets();
    unsubAddr();
    unsubPay();
    unsubOrders();
  };
}

export async function syncUserShoppingState(
  uid: string,
  cartItems: AccountCartItem[],
  favoriteIds: string[],
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, "users", uid), {
      cartItems: sanitizeCartItems(cartItems),
      favoriteIds: sanitizeFavoriteIds(favoriteIds),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function mergeGuestShoppingState(
  uid: string,
  mergeId: string,
  guestCartItems: AccountCartItem[],
  guestFavoriteIds: string[],
): Promise<{ cartItems: AccountCartItem[]; favoriteIds: string[] }> {
  const path = `users/${uid}`;
  try {
    return await runTransaction(db, async (transaction) => {
      const ref = doc(db, "users", uid);
      const snap = await transaction.get(ref);
      if (!snap.exists()) {
        throw new Error("No existe todavía el perfil de la cuenta.");
      }

      const current = snap.data();
      const currentCart = sanitizeCartItems(
        Array.isArray(current.cartItems) ? current.cartItems : [],
      );
      const currentFavorites = sanitizeFavoriteIds(
        Array.isArray(current.favoriteIds) ? current.favoriteIds.map(String) : [],
      );
      const appliedIds = sanitizeMergeIds(current.appliedGuestMergeIds);

      if (appliedIds.includes(mergeId)) {
        return { cartItems: currentCart, favoriteIds: currentFavorites };
      }

      const mergedCart = sanitizeCartItems([...currentCart, ...sanitizeCartItems(guestCartItems)]);
      const mergedFavorites = sanitizeFavoriteIds([
        ...currentFavorites,
        ...sanitizeFavoriteIds(guestFavoriteIds),
      ]);
      transaction.update(ref, {
        cartItems: mergedCart,
        favoriteIds: mergedFavorites,
        appliedGuestMergeIds: [...appliedIds, mergeId].slice(-20),
        updatedAt: serverTimestamp(),
      });
      return { cartItems: mergedCart, favoriteIds: mergedFavorites };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserSettings(
  user: User,
  payload: {
    fullName: string;
    email: string;
    phone: string;
    language: "es-PE";
    notifications: NotificationPrefs;
    currentPassword?: string;
    newPassword?: string;
  },
): Promise<{ emailVerificationSent?: boolean; passwordUpdated?: boolean }> {
  const fullName = payload.fullName.trim().slice(0, 100);
  const email = payload.email.trim().slice(0, 180);
  const phone = payload.phone.trim().slice(0, 24);
  if (!fullName) throw new Error("Ingresa tu nombre completo.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new Error("Ingresa un correo electrónico válido.");
  }

  // A Firebase Auth account can exist even if the first Firestore profile write failed.
  // Retrying settings must create/repair that document instead of attempting registration again.
  await ensureUserAccountDoc(user, fullName);

  let emailVerificationSent = false;
  let passwordUpdated = false;
  const hasPasswordProvider = user.providerData.some((p) => p.providerId === "password");
  let alreadyReauthenticated = false;

  if (payload.newPassword && payload.newPassword.length > 0) {
    if (!hasPasswordProvider) {
      throw new Error(
        "Esta cuenta usa acceso externo (Google) y no tiene contraseña local para cambiar.",
      );
    }
    if (!payload.currentPassword) {
      throw new Error("Ingresa tu contraseña actual para confirmar el cambio.");
    }
    if (payload.newPassword.length < 6) {
      throw new Error("La nueva contraseña debe tener al menos 6 caracteres.");
    }
    const credential = EmailAuthProvider.credential(user.email || email, payload.currentPassword);
    await reauthenticateWithCredential(user, credential);
    alreadyReauthenticated = true;
    await updatePassword(user, payload.newPassword);
    passwordUpdated = true;
  }

  if (user.displayName !== fullName) {
    await updateProfile(user, { displayName: fullName });
  }

  const storedEmail = user.email || email;
  if (email.toLowerCase() !== (user.email || "").toLowerCase()) {
    if (hasPasswordProvider && payload.currentPassword && !alreadyReauthenticated && user.email) {
      const credential = EmailAuthProvider.credential(user.email, payload.currentPassword);
      await reauthenticateWithCredential(user, credential);
    }
    const origin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://apurapet.web.app";
    const continueSettings = {
      url: `${origin}/mi-cuenta/configuracion`,
      handleCodeInApp: false,
    };
    try {
      await verifyBeforeUpdateEmail(user, email, continueSettings);
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err
          ? String((err as { code?: unknown }).code)
          : "";
      if (code === "auth/unauthorized-continue-uri" || code === "auth/invalid-continue-uri") {
        await verifyBeforeUpdateEmail(user, email);
      } else {
        throw err;
      }
    }
    emailVerificationSent = true;
  }

  const path = `users/${user.uid}`;
  try {
    await updateDoc(doc(db, "users", user.uid), {
      fullName,
      email: storedEmail,
      phone,
      language: payload.language,
      notifications: {
        promotions: Boolean(payload.notifications.promotions),
        recommendations: Boolean(payload.notifications.recommendations),
        orderStatus: Boolean(payload.notifications.orderStatus),
        careReminders: Boolean(payload.notifications.careReminders),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return { emailVerificationSent, passwordUpdated };
}

export async function savePetProfile(
  uid: string,
  input: PetInput,
  existingId?: string,
): Promise<string> {
  const name = input.name.trim().slice(0, 60);
  const breed = input.breed.trim().slice(0, 60);
  const age = input.age.trim().slice(0, 40);
  const weight = input.weight.trim().slice(0, 30);
  const photoDataUrl = isSafePetPhotoUrl(input.photoDataUrl) ? input.photoDataUrl : "";

  if (!name) throw new Error("Ingresa el nombre de tu mascota.");
  if (!age) throw new Error("Indica la edad de tu mascota.");

  const petId = existingId || createDocId("pet");
  const path = `users/${uid}/pets/${petId}`;

  try {
    if (existingId) {
      await updateDoc(doc(db, "users", uid, "pets", petId), {
        name,
        species: input.species,
        breed,
        age,
        weight,
        photoDataUrl,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, "users", uid, "pets", petId), {
        ownerId: uid,
        name,
        species: input.species,
        breed,
        age,
        weight,
        photoDataUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
  return petId;
}

export async function deletePetProfile(uid: string, petId: string): Promise<void> {
  const path = `users/${uid}/pets/${petId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "pets", petId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveUserAddress(
  uid: string,
  input: AddressInput,
  existingAddresses: SavedAddress[],
  existingId?: string,
): Promise<string> {
  const addressId = existingId || createDocId("addr");
  const path = `users/${uid}/addresses/${addressId}`;
  const isDefault = existingAddresses.length === 0 ? true : Boolean(input.isDefault);

  const payload = {
    label: input.label.trim().slice(0, 40) || "Casa",
    nombre: input.nombre.trim().slice(0, 80),
    apellidos: input.apellidos.trim().slice(0, 80),
    correo: input.correo.trim().slice(0, 180),
    celular: input.celular.trim().slice(0, 20),
    departamento: input.departamento.trim().slice(0, 60),
    provincia: input.provincia.trim().slice(0, 60),
    distrito: input.distrito.trim().slice(0, 60),
    direccion: input.direccion.trim().slice(0, 180),
    interior: input.interior.trim().slice(0, 80),
    referencia: input.referencia.trim().slice(0, 160),
    isDefault,
  };

  try {
    const batch = writeBatch(db);
    if (isDefault) {
      for (const addr of existingAddresses) {
        if (addr.id !== addressId && addr.isDefault) {
          batch.update(doc(db, "users", uid, "addresses", addr.id), {
            isDefault: false,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    const targetRef = doc(db, "users", uid, "addresses", addressId);
    if (existingId) {
      batch.update(targetRef, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(targetRef, {
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return addressId;
}

export async function setDefaultUserAddress(
  uid: string,
  addressId: string,
  existingAddresses: SavedAddress[],
): Promise<void> {
  const path = `users/${uid}/addresses/${addressId}`;
  try {
    const batch = writeBatch(db);
    for (const addr of existingAddresses) {
      const shouldBeDefault = addr.id === addressId;
      if (addr.isDefault !== shouldBeDefault) {
        batch.update(doc(db, "users", uid, "addresses", addr.id), {
          isDefault: shouldBeDefault,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserAddress(uid: string, addressId: string): Promise<void> {
  const path = `users/${uid}/addresses/${addressId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "addresses", addressId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveDemoPaymentMethod(
  uid: string,
  input: PaymentMethodInput,
  existingMethods: SavedPaymentMethod[],
  existingId?: string,
): Promise<string> {
  const methodId = existingId || createDocId("pm");
  const path = `users/${uid}/paymentMethods/${methodId}`;
  const isDefault = existingMethods.length === 0 ? true : Boolean(input.isDefault);

  // Strictly strip to last 4 digits or demo phone — NEVER accept or save full card numbers / CVV
  const safeLast4 =
    input.kind === "tarjeta" ? input.last4.replace(/\D/g, "").slice(-4) : "";
  const safePhone =
    input.kind === "tarjeta" ? "" : input.phone.replace(/\D/g, "").slice(0, 15);

  const payload = {
    kind: input.kind,
    brand: input.brand,
    alias: input.alias.trim().slice(0, 50),
    last4: safeLast4,
    holderName: input.kind === "tarjeta" ? input.holderName.trim().slice(0, 80) : "",
    phone: safePhone,
    isDefault,
  };

  try {
    const batch = writeBatch(db);
    if (isDefault) {
      for (const method of existingMethods) {
        if (method.id !== methodId && method.isDefault) {
          batch.update(doc(db, "users", uid, "paymentMethods", method.id), {
            isDefault: false,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
    const targetRef = doc(db, "users", uid, "paymentMethods", methodId);
    if (existingId) {
      batch.update(targetRef, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(targetRef, {
        ownerId: uid,
        ...payload,
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return methodId;
}

export async function setDefaultDemoPaymentMethod(
  uid: string,
  methodId: string,
  existingMethods: SavedPaymentMethod[],
): Promise<void> {
  const path = `users/${uid}/paymentMethods/${methodId}`;
  try {
    const batch = writeBatch(db);
    for (const method of existingMethods) {
      const shouldBeDefault = method.id === methodId;
      if (method.isDefault !== shouldBeDefault) {
        batch.update(doc(db, "users", uid, "paymentMethods", method.id), {
          isDefault: shouldBeDefault,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDemoPaymentMethod(uid: string, methodId: string): Promise<void> {
  const path = `users/${uid}/paymentMethods/${methodId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "paymentMethods", methodId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordDemoOrder(uid: string, order: ConfirmedOrder): Promise<string> {
  const orderId = createDocId("ord");
  const path = `users/${uid}/orders/${orderId}`;
  try {
    await setDoc(doc(db, "users", uid, "orders", orderId), {
      ownerId: uid,
      orderNumber: order.orderNumber.slice(0, 32),
      status: "en_preparacion",
      isDemo: true,
      subtotal: Number(order.subtotal),
      shippingCost: Number(order.shipping.cost),
      shippingLabel: order.shipping.label.slice(0, 80),
      shippingEta: order.shipping.eta.slice(0, 80),
      total: Number(order.total),
      paymentMethod: order.paymentMethod,
      paymentMethodLabel: order.paymentMethodLabel.slice(0, 80),
      receiptType: order.receiptType,
      receiptLabel: order.receiptLabel.slice(0, 40),
      delivery: {
        nombre: order.delivery.nombre.trim().slice(0, 80),
        apellidos: order.delivery.apellidos.trim().slice(0, 80),
        correo: order.delivery.correo.trim().slice(0, 180),
        celular: order.delivery.celular.trim().slice(0, 20),
        departamento: order.delivery.departamento.trim().slice(0, 60),
        provincia: order.delivery.provincia.trim().slice(0, 60),
        distrito: order.delivery.distrito.trim().slice(0, 60),
        direccion: order.delivery.direccion.trim().slice(0, 180),
        interior: order.delivery.interior.trim().slice(0, 80),
        referencia: order.delivery.referencia.trim().slice(0, 160),
      },
      items: order.items.slice(0, 30).map((it) => ({
        productId: it.productId,
        name: it.name,
        image: it.image,
        unitPrice: Number(it.unitPrice),
        quantity: Number(it.quantity),
        lineSubtotal: Number(it.lineSubtotal),
      })),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
  return orderId;
}

export async function deleteAllUserAccountData(user: User): Promise<void> {
  const uid = user.uid;
  const subcollections = ["pets", "addresses", "paymentMethods", "orders"] as const;
  try {
    const batch = writeBatch(db);
    for (const colName of subcollections) {
      const snap = await getDocs(
        query(collection(db, "users", uid, colName), where("ownerId", "==", uid)),
      );
      snap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    }
    batch.delete(doc(db, "users", uid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
  await deleteUser(user);
}
