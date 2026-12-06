import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import type { User } from "firebase/auth";
import type {
  AccountCartItem,
  PetProfile,
  SavedAddress,
  SavedOrder,
  SavedPaymentMethod,
  UserAccountDoc,
} from "./accountTypes";
import {
  demoRecordToAccount,
  loginDemoAccount,
  logoutDemoAccount,
  mergeGuestStateIntoDemoAccount,
  registerDemoAccount,
  restoreDemoSession,
  saveDemoShoppingState,
  type DemoAccountRecord,
} from "./localDemoAuth";

type AccountContextValue = {
  user: User | null;
  emailVerified: boolean;
  authReady: boolean;
  dataLoaded: boolean;
  account: UserAccountDoc | null;
  pets: PetProfile[];
  addresses: SavedAddress[];
  paymentMethods: SavedPaymentMethod[];
  orders: SavedOrder[];
  registerWithEmail: (
    firstName: string,
    lastName: string,
    email: string,
    password: string,
  ) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  mergeGuestShopping: (
    mergeId: string,
    cartItems: AccountCartItem[],
    favoriteIds: string[],
  ) => Promise<{ cartItems: AccountCartItem[]; favoriteIds: string[] }>;
  syncShopping: (cartItems: AccountCartItem[], favoriteIds: string[]) => Promise<void>;
  displayName: string;
  firstName: string;
};

function recordToUser(record: DemoAccountRecord): User {
  return {
    uid: record.uid,
    email: record.email,
    displayName: record.fullName,
    emailVerified: true,
    isAnonymous: false,
    tenantId: null,
    phoneNumber: null,
    photoURL: null,
    providerId: "password",
    providerData: [
      {
        providerId: "password",
        uid: record.normalizedEmail,
        displayName: record.fullName,
        email: record.email,
        phoneNumber: null,
        photoURL: null,
      },
    ],
  } as unknown as User;
}

const AccountContext = createContext<AccountContextValue | null>(null);

export class AccountErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || "Error inesperado en tu cuenta." };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("AccountErrorBoundary:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="acc-error-boundary" role="alert">
          <h2>Algo salió mal al cargar tu cuenta</h2>
          <p>Recarga la página para recuperar tu cuenta local de demostración.</p>
          <button
            type="button"
            className="acc-primary-btn"
            onClick={() => window.location.reload()}
          >
            Recargar página
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function AccountProvider({
  children,
  onSignedOutReset,
}: {
  children: ReactNode;
  onSignedOutReset?: () => void;
}) {
  const [record, setRecord] = useState<DemoAccountRecord | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    setRecord(restoreDemoSession());
    setAuthReady(true);
  }, []);

  const registerWithEmail = useCallback(
    async (firstName: string, lastName: string, email: string, password: string) => {
      const created = await registerDemoAccount({ firstName, lastName, email, password });
      setRecord(created);
    },
    [],
  );

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    const authenticated = await loginDemoAccount(email, password);
    setRecord(authenticated);
  }, []);

  const sendPasswordReset = useCallback(async () => {
    throw new Error("En esta demo no se envían correos. Inicia sesión o crea otra cuenta ficticia.");
  }, []);

  const logout = useCallback(async () => {
    logoutDemoAccount();
    setRecord(null);
    onSignedOutReset?.();
  }, [onSignedOutReset]);

  const activeUid = record?.uid ?? null;

  const mergeGuestShopping = useCallback(
    async (mergeId: string, cartItems: AccountCartItem[], favoriteIds: string[]) => {
      if (!activeUid) throw new Error("Inicia sesión para guardar tus productos.");
      const updated = mergeGuestStateIntoDemoAccount(activeUid, mergeId, cartItems, favoriteIds);
      setRecord(updated);
      return { cartItems: updated.cartItems, favoriteIds: updated.favoriteIds };
    },
    [activeUid],
  );

  const syncShopping = useCallback(
    async (cartItems: AccountCartItem[], favoriteIds: string[]) => {
      if (!activeUid) return;
      const updated = saveDemoShoppingState(activeUid, cartItems, favoriteIds);
      setRecord(updated);
    },
    [activeUid],
  );

  const user = record ? recordToUser(record) : null;
  const account = record ? demoRecordToAccount(record) : null;
  const displayName = record?.fullName || "Usuario";
  const firstName = record?.firstName || "Usuario";

  return (
    <AccountContext.Provider
      value={{
        user,
        emailVerified: true,
        authReady,
        dataLoaded: authReady,
        account,
        pets: [],
        addresses: [],
        paymentMethods: [],
        orders: [],
        registerWithEmail,
        loginWithEmail,
        sendPasswordReset,
        logout,
        mergeGuestShopping,
        syncShopping,
        displayName,
        firstName,
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}

export function useAccount(): AccountContextValue {
  const ctx = useContext(AccountContext);
  if (!ctx) {
    throw new Error("useAccount must be used within AccountProvider");
  }
  return ctx;
}
