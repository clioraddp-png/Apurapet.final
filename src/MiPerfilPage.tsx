import { useEffect, useRef, useState, type ComponentType, type FormEvent, type MouseEvent } from "react";
import { useAccount } from "./AuthContext";
import {
  CheckMiniIcon,
  EyeToggleIcon,
  LockFieldIcon,
  MailFieldIcon,
  Sparks,
  UserFieldIcon,
} from "./AccountIcons";

type MiPerfilPageProps = {
  assetBase: string;
  cartCount: number;
  favoriteCount: number;
  authGuardMessage?: string;
  onCartOpen: () => void;
  onFavoritesOpen: () => void;
  navigateTo: (event: MouseEvent<HTMLAnchorElement>, path: string) => void;
  navigateToPath: (path: string) => void;
  HeaderComponent: ComponentType<{
    cartCount?: number;
    favoriteCount?: number;
    onCartOpen?: () => void;
    onFavoritesOpen?: () => void;
  }>;
  FooterComponent: ComponentType<{ showNewsletter?: boolean }>;
};

type RegisterErrors = {
  firstName?: string;
  lastName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  acceptTerms?: string;
  submit?: string;
};

type LoginErrors = {
  email?: string;
  password?: string;
  submit?: string;
}

export default function MiPerfilPage({
  assetBase,
  cartCount,
  favoriteCount,
  authGuardMessage,
  onCartOpen,
  onFavoritesOpen,
  navigateTo,
  navigateToPath,
  HeaderComponent,
  FooterComponent,
}: MiPerfilPageProps) {
  const {
    user,
    authReady,
    registerWithEmail,
    loginWithEmail,
    sendPasswordReset,
  } = useAccount();

  // Registration state
  const [regName, setRegName] = useState("");
  const [regLastName, setRegLastName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");
  const [regTerms, setRegTerms] = useState(false);
  const [showRegPass, setShowRegPass] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);
  const [regErrors, setRegErrors] = useState<RegisterErrors>({});
  const [regLoading, setRegLoading] = useState(false);

  // Login / password reset state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [loginErrors, setLoginErrors] = useState<LoginErrors>({});
  const [loginLoading, setLoginLoading] = useState(false);

  const [resetMode, setResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  // Mobile segmented tabs (Iniciar sesión shown first)
  const [mobileAuthTab, setMobileAuthTab] = useState<"login" | "register">("login");

  const regLockRef = useRef(false);
  const loginLockRef = useRef(false);
  const resetLockRef = useRef(false);

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (authReady && user) {
      navigateToPath("/mi-cuenta");
    }
  }, [authReady, user, navigateToPath]);

  const handleRegisterSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (regLockRef.current || regLoading) return;
    const errs: RegisterErrors = {};
    const cleanName = regName.trim();
    const cleanLastName = regLastName.trim();
    const cleanEmail = regEmail.trim();

    if (!cleanName) {
      errs.firstName = "Ingresa tu nombre.";
    }
    if (!cleanLastName) {
      errs.lastName = "Ingresa tu apellido.";
    }
    if (!cleanEmail || !cleanEmail.includes("@")) {
      errs.email = "Ingresa un correo que contenga @.";
    }
    if (!regPassword) {
      errs.password = "Ingresa una contraseña.";
    }
    if (!regConfirm || regConfirm !== regPassword) {
      errs.confirmPassword = "Las contraseñas no coinciden.";
    }
    if (!regTerms) {
      errs.acceptTerms = "Debes aceptar los Términos y condiciones y la Política de privacidad.";
    }

    if (Object.keys(errs).length > 0) {
      setRegErrors(errs);
      return;
    }

    regLockRef.current = true;
    setRegErrors({});
    setRegLoading(true);
    try {
      await registerWithEmail(cleanName, cleanLastName, cleanEmail, regPassword);
      setRegPassword("");
      setRegConfirm("");
      navigateToPath("/mi-cuenta");
    } catch (error) {
      setRegErrors({
        submit: error instanceof Error ? error.message : "No pudimos crear tu cuenta.",
      });
    } finally {
      regLockRef.current = false;
      setRegLoading(false);
    }
  };

  const handleLoginSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (loginLockRef.current || loginLoading) return;
    const errs: LoginErrors = {};
    if (!loginEmail.trim() || !loginEmail.trim().includes("@")) {
      errs.email = "Ingresa un correo que contenga @.";
    }
    if (!loginPassword) {
      errs.password = "Ingresa tu contraseña.";
    }
    if (Object.keys(errs).length > 0) {
      setLoginErrors(errs);
      return;
    }

    loginLockRef.current = true;
    setLoginErrors({});
    setLoginLoading(true);
    try {
      await loginWithEmail(loginEmail.trim(), loginPassword);
      setLoginPassword("");
      navigateToPath("/mi-cuenta");
    } catch (error) {
      setLoginErrors({
        submit: error instanceof Error ? error.message : "No se pudo iniciar sesión.",
      });
    } finally {
      loginLockRef.current = false;
      setLoginLoading(false);
    }
  };

  const handlePasswordReset = async (event: FormEvent) => {
    event.preventDefault();
    if (resetLockRef.current || resetLoading) return;
    const targetEmail = resetEmail.trim();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(targetEmail)) {
      setResetFeedback({ kind: "error", text: "Ingresa un correo electrónico válido." });
      return;
    }
    resetLockRef.current = true;
    setResetLoading(true);
    setResetFeedback(null);
    try {
      await sendPasswordReset(targetEmail);
      setResetFeedback({
        kind: "ok",
        text: `Si existe una cuenta asociada a ${targetEmail}, enviamos un enlace de recuperación a ese correo. Revisa tu bandeja de entrada o spam.`,
      });
    } catch (error) {
      setResetFeedback({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "No pudimos enviar el correo de recuperación.",
      });
    } finally {
      resetLockRef.current = false;
      setResetLoading(false);
    }
  };

  return (
    <div className="page prf-page">
      <HeaderComponent
        cartCount={cartCount}
        favoriteCount={favoriteCount}
        onCartOpen={onCartOpen}
        onFavoritesOpen={onFavoritesOpen}
      />

      <div className="blogs-breadcrumb-bar">
        <nav className="blogs-breadcrumb" aria-label="Ruta de navegación">
          <a href="/" onClick={(event) => navigateTo(event, "/")}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M3 10.5L12 3L21 10.5V20C21 20.5523 20.5523 21 20 21H15V14.5C15 13.9477 14.5523 13.5 14 13.5H10C9.44772 13.5 9 13.9477 9 14.5V21H4C3.44772 21 3 20.5523 3 20V10.5Z"
                stroke="#0B5C44"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Inicio</span>
          </a>
          <span className="blogs-breadcrumb-sep" aria-hidden="true">
            /
          </span>
          <span className="blogs-breadcrumb-current" aria-current="page">
            Mi perfil
          </span>
        </nav>
      </div>

      {/* Hero matching Registro_y_perfil_de_ApuraPet_ba36021d.png */}
      <section className="ayuda-hero prf-hero" aria-labelledby="prf-hero-title">
        <svg
          className="ayuda-hero-waves-svg"
          viewBox="0 0 1440 460"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M0 414C380 412 780 312 1440 26V460H0Z"
            fill="#FFD05A"
          />
          <path
            d="M320 444C690 406 1070 290 1440 154V460H0V448C110 450 220 448 320 444Z"
            fill="#FD791E"
          />
          <path
            d="M520 454C850 422 1150 334 1440 236V460H0V456C180 458 360 457 520 454Z"
            fill="#015D4A"
          />
        </svg>

        <div className="ayuda-hero-pets-stage" aria-hidden="true">
          <img src={`${assetBase}/ayuda/hero_pets.png`} alt="" />
        </div>

        <svg
          className="ayuda-hero-fg-wave"
          viewBox="0 0 1440 460"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M0 436C420 448 840 424 1140 382C1300 359 1385 339 1440 324V460H0Z"
            fill="#FCF6EE"
          />
        </svg>

        <div className="ayuda-hero-inner">
          <div className="ayuda-hero-copy">
            <h1 id="prf-hero-title" className="prf-title">
              <span>Mi perfil</span>
              <Sparks />
            </h1>
            <p className="ayuda-hero-subtitle">
              Crea tu cuenta en ApuraPet y disfruta de una experiencia más rápida, segura y
              personalizada.
            </p>
          </div>
        </div>
      </section>

      <main className="prf-main">
        {authGuardMessage && !user && (
          <div className="prf-guard-banner" role="status">
            {authGuardMessage}
          </div>
        )}
        {!user && (
          <div className="prf-guard-banner" role="note">
            Usa datos ficticios para esta demostración.
          </div>
        )}

        <>
            <div className="prf-mobile-tabs" role="tablist" aria-label="Acceso a tu cuenta">
              <button
                type="button"
                role="tab"
                aria-selected={mobileAuthTab === "login"}
                className={`prf-mobile-tab${mobileAuthTab === "login" ? " is-active" : ""}`}
                onClick={() => setMobileAuthTab("login")}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileAuthTab === "register"}
                className={`prf-mobile-tab${mobileAuthTab === "register" ? " is-active" : ""}`}
                onClick={() => setMobileAuthTab("register")}
              >
                Crear cuenta
              </button>
            </div>

            <div className="prf-auth-grid" data-mobile-tab={mobileAuthTab}>
              {/* Left Column: Register */}
              <section className="prf-auth-col is-register" aria-labelledby="prf-reg-heading">
                <h2 id="prf-reg-heading">Crear una cuenta</h2>

                <form className="prf-form" onSubmit={handleRegisterSubmit} noValidate>
                  <div className={`prf-input-group${regErrors.firstName ? " has-error" : ""}`}>
                    <div className="prf-input-box">
                      <span className="prf-field-icon">
                        <UserFieldIcon />
                      </span>
                      <input
                        type="text"
                        aria-label="Nombre"
                        placeholder="Nombre"
                        value={regName}
                        onChange={(e) => {
                          setRegName(e.target.value);
                          if (regErrors.firstName) {
                            setRegErrors((current) => ({ ...current, firstName: undefined }));
                          }
                        }}
                      />
                    </div>
                    {regErrors.firstName && (
                      <p className="prf-error" role="alert">
                        {regErrors.firstName}
                      </p>
                    )}
                  </div>

                  <div className={`prf-input-group${regErrors.lastName ? " has-error" : ""}`}>
                    <div className="prf-input-box">
                      <span className="prf-field-icon">
                        <UserFieldIcon />
                      </span>
                      <input
                        type="text"
                        aria-label="Apellido"
                        placeholder="Apellido"
                        value={regLastName}
                        onChange={(event) => {
                          setRegLastName(event.target.value);
                          if (regErrors.lastName) {
                            setRegErrors((current) => ({ ...current, lastName: undefined }));
                          }
                        }}
                      />
                    </div>
                    {regErrors.lastName && (
                      <p className="prf-error" role="alert">
                        {regErrors.lastName}
                      </p>
                    )}
                  </div>

                  <div className={`prf-input-group${regErrors.email ? " has-error" : ""}`}>
                    <div className="prf-input-box">
                      <span className="prf-field-icon">
                        <MailFieldIcon />
                      </span>
                      <input
                        type="email"
                        aria-label="Correo electrónico para registro"
                        placeholder="Correo electrónico"
                        value={regEmail}
                        onChange={(e) => {
                          setRegEmail(e.target.value);
                          if (regErrors.email) setRegErrors((c) => ({ ...c, email: undefined }));
                        }}
                      />
                    </div>
                    {regErrors.email && (
                      <p className="prf-error" role="alert">
                        {regErrors.email}
                      </p>
                    )}
                  </div>

                  <div className={`prf-input-group${regErrors.password ? " has-error" : ""}`}>
                    <div className="prf-input-box">
                      <span className="prf-field-icon">
                        <LockFieldIcon />
                      </span>
                      <input
                        type={showRegPass ? "text" : "password"}
                        aria-label="Contraseña"
                        placeholder="Contraseña"
                        value={regPassword}
                        onChange={(e) => {
                          setRegPassword(e.target.value);
                          if (regErrors.password) setRegErrors((c) => ({ ...c, password: undefined }));
                        }}
                      />
                      <button
                        type="button"
                        className="prf-eye-btn"
                        aria-label={showRegPass ? "Ocultar contraseña" : "Mostrar contraseña"}
                        aria-pressed={showRegPass}
                        onClick={() => setShowRegPass((v) => !v)}
                      >
                        <EyeToggleIcon visible={showRegPass} />
                      </button>
                    </div>
                    {regErrors.password && (
                      <p className="prf-error" role="alert">
                        {regErrors.password}
                      </p>
                    )}
                  </div>

                  <div className={`prf-input-group${regErrors.confirmPassword ? " has-error" : ""}`}>
                    <div className="prf-input-box">
                      <span className="prf-field-icon">
                        <LockFieldIcon />
                      </span>
                      <input
                        type={showRegConfirm ? "text" : "password"}
                        aria-label="Confirmar contraseña"
                        placeholder="Confirmar contraseña"
                        value={regConfirm}
                        onChange={(e) => {
                          setRegConfirm(e.target.value);
                          if (regErrors.confirmPassword) {
                            setRegErrors((c) => ({ ...c, confirmPassword: undefined }));
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="prf-eye-btn"
                        aria-label={
                          showRegConfirm
                            ? "Ocultar confirmación de contraseña"
                            : "Mostrar confirmación de contraseña"
                        }
                        aria-pressed={showRegConfirm}
                        onClick={() => setShowRegConfirm((v) => !v)}
                      >
                        <EyeToggleIcon visible={showRegConfirm} />
                      </button>
                    </div>
                    {regErrors.confirmPassword && (
                      <p className="prf-error" role="alert">
                        {regErrors.confirmPassword}
                      </p>
                    )}
                  </div>

                  {regErrors.submit && (
                    <div className="prf-submit-error" role="alert">
                      {regErrors.submit}
                    </div>
                  )}

                  <button type="submit" className="prf-submit-btn" disabled={regLoading}>
                    <span>{regLoading ? "Creando cuenta..." : "Registrarme"}</span>
                    <span aria-hidden="true">→</span>
                  </button>

                  <div className={`prf-terms-wrap${regErrors.acceptTerms ? " has-error" : ""}`}>
                    <label className="prf-terms-label">
                      <input
                        type="checkbox"
                        checked={regTerms}
                        onChange={(e) => {
                          setRegTerms(e.target.checked);
                          if (regErrors.acceptTerms) {
                            setRegErrors((c) => ({ ...c, acceptTerms: undefined }));
                          }
                        }}
                      />
                      <span>
                        Acepto los{" "}
                        <a
                          href="/ayuda?documento=terminos"
                          onClick={(e) => navigateTo(e, "/ayuda?documento=terminos")}
                        >
                          Términos y condiciones
                        </a>{" "}
                        y la{" "}
                        <a
                          href="/ayuda?documento=privacidad"
                          onClick={(e) => navigateTo(e, "/ayuda?documento=privacidad")}
                        >
                          Política de privacidad
                        </a>{" "}
                        de ApuraPet.
                      </span>
                    </label>
                    {regErrors.acceptTerms && (
                      <p className="prf-error" role="alert">
                        {regErrors.acceptTerms}
                      </p>
                    )}
                  </div>
                </form>
              </section>

              <div className="prf-col-divider" aria-hidden="true" />

              {/* Right Column: Login or Password Recovery */}
              <section
                className={`prf-auth-col is-login${resetMode ? " is-reset" : ""}`}
                aria-labelledby="prf-login-heading"
              >
                <h2 id="prf-login-heading">
                  {resetMode ? "Recuperar contraseña" : "¿Ya tienes una cuenta?"}
                </h2>

                {resetMode ? (
                  <form className="prf-form" onSubmit={handlePasswordReset} noValidate>
                    <p className="prf-reset-desc">
                      Ingresa tu correo registrado y te enviaremos un enlace para crear una nueva
                      contraseña.
                    </p>

                    <div className="prf-input-group">
                      <div className="prf-input-box">
                        <span className="prf-field-icon">
                          <MailFieldIcon />
                        </span>
                        <input
                          type="email"
                          aria-label="Correo para recuperar contraseña"
                          placeholder="Correo electrónico"
                          value={resetEmail}
                          onChange={(e) => setResetEmail(e.target.value)}
                        />
                      </div>
                    </div>

                    {resetFeedback && (
                      <div
                        className={
                          resetFeedback.kind === "ok" ? "prf-info-alert" : "prf-submit-error"
                        }
                        role="status"
                      >
                        {resetFeedback.text}
                      </div>
                    )}

                    <button type="submit" className="prf-submit-btn" disabled={resetLoading}>
                      <span>{resetLoading ? "Enviando..." : "Enviar enlace de recuperación"}</span>
                      <span aria-hidden="true">→</span>
                    </button>

                    <div className="prf-forgot-row">
                      <button
                        type="button"
                        className="prf-forgot-btn"
                        onClick={() => {
                          setResetMode(false);
                          setResetFeedback(null);
                        }}
                      >
                        ← Volver a iniciar sesión
                      </button>
                    </div>
                  </form>
                ) : (
                  <form className="prf-form" onSubmit={handleLoginSubmit} noValidate>
                    <div className={`prf-input-group${loginErrors.email ? " has-error" : ""}`}>
                      <div className="prf-input-box">
                        <span className="prf-field-icon">
                          <MailFieldIcon />
                        </span>
                        <input
                          type="email"
                          aria-label="Correo electrónico para iniciar sesión"
                          placeholder="Correo electrónico"
                          value={loginEmail}
                          onChange={(e) => {
                            setLoginEmail(e.target.value);
                            if (loginErrors.email) {
                              setLoginErrors((c) => ({ ...c, email: undefined }));
                            }
                          }}
                        />
                      </div>
                      {loginErrors.email && (
                        <p className="prf-error" role="alert">
                          {loginErrors.email}
                        </p>
                      )}
                    </div>

                    <div className={`prf-input-group${loginErrors.password ? " has-error" : ""}`}>
                      <div className="prf-input-box">
                        <span className="prf-field-icon">
                          <LockFieldIcon />
                        </span>
                        <input
                          type={showLoginPass ? "text" : "password"}
                          aria-label="Contraseña de acceso"
                          placeholder="Contraseña"
                          value={loginPassword}
                          onChange={(e) => {
                            setLoginPassword(e.target.value);
                            if (loginErrors.password) {
                              setLoginErrors((c) => ({ ...c, password: undefined }));
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="prf-eye-btn"
                          aria-label={showLoginPass ? "Ocultar contraseña" : "Mostrar contraseña"}
                          aria-pressed={showLoginPass}
                          onClick={() => setShowLoginPass((v) => !v)}
                        >
                          <EyeToggleIcon visible={showLoginPass} />
                        </button>
                      </div>
                      {loginErrors.password && (
                        <p className="prf-error" role="alert">
                          {loginErrors.password}
                        </p>
                      )}
                    </div>

                    {loginErrors.submit && (
                      <div className="prf-submit-error" role="alert">
                        {loginErrors.submit}
                      </div>
                    )}

                    <button type="submit" className="prf-submit-btn" disabled={loginLoading}>
                      <span>{loginLoading ? "Ingresando..." : "Iniciar sesión"}</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  </form>
                )}

                <div className="prf-benefits-box">
                  <img src={`${assetBase}/ayuda/corgi_ok.png`} alt="" />
                  <div className="prf-benefits-copy">
                    <div className="prf-benefits-pill-wrap">
                      <span className="prf-benefits-pill">
                        Con tu cuenta
                        <br />
                        puedes:
                      </span>
                      <Sparks className="is-mini" />
                    </div>
                    <ul>
                      <li>
                        <span className="prf-benefit-check">
                          <CheckMiniIcon />
                        </span>
                        <span>Seguir tus pedidos.</span>
                      </li>
                      <li>
                        <span className="prf-benefit-check">
                          <CheckMiniIcon />
                        </span>
                        <span>Guardar tus productos favoritos.</span>
                      </li>
                      <li>
                        <span className="prf-benefit-check">
                          <CheckMiniIcon />
                        </span>
                        <span>Recibir recomendaciones personalizadas.</span>
                      </li>
                    </ul>
                  </div>
                </div>
              </section>
            </div>

            <section className="prf-why-banner" aria-label="Beneficios de tener una cuenta">
              <div className="prf-why-icon">
                <Sparks className="is-why" />
                <svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
                  <path
                    d="M22 21v-3a10 10 0 0 1 20 0v3"
                    stroke="#0B5C44"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                  <rect
                    x="13"
                    y="21"
                    width="38"
                    height="33"
                    rx="7"
                    stroke="#0B5C44"
                    strokeWidth="3.5"
                    fill="#F4FBF7"
                  />
                  <circle cx="26.5" cy="34" r="2.1" fill="#0B5C44" />
                  <circle cx="32" cy="31.5" r="2.2" fill="#0B5C44" />
                  <circle cx="37.5" cy="34" r="2.1" fill="#0B5C44" />
                  <path
                    d="M32 37.2c-3.4 0-5.8 2.4-5.8 5.2 0 1.8 1.3 3 3 3 1 0 1.8-.4 2.8-.4s1.8.4 2.8.4c1.7 0 3-1.2 3-3 0-2.8-2.4-5.2-5.8-5.2Z"
                    fill="#0B5C44"
                  />
                </svg>
              </div>
              <div className="prf-why-copy">
                <h2>¿Por qué tener una cuenta?</h2>
                <p>
                  Gestiona tus compras, accede a promociones exclusivas y recibe contenido útil para
                  el cuidado de tu mascota.
                </p>
              </div>
              <Sparks className="is-why-right" />
            </section>
        </>
      </main>

      <FooterComponent showNewsletter />
    </div>
  );
}
