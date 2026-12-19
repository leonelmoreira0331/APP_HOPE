import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Mail, Lock, Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "../../services/supabase";
import quitoLogo from "C:/Users/PC/Desktop/APP_HOPE/THE_PROMISE/src/assets/Quito_05 Logo.png";
import "./Login.css";

const REMEMBERED_EMAIL_KEY = "the_promise_remembered_email";

export default function Login() {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  useEffect(() => {
    const savedEmail = localStorage.getItem(REMEMBERED_EMAIL_KEY);
    if (savedEmail) {
      setEmail(savedEmail);
      setRememberMe(true);
    }
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");
    setLoading(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setErrorMsg("Correo o contraseña incorrectos. Verifica tus datos.");
        return;
      }

      if (rememberMe) {
        localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim());
      } else {
        localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      }

      navigate("/admin", { replace: true });
    } catch {
      setErrorMsg("No se pudo conectar con el servidor. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    if (!email.trim()) {
      setErrorMsg("Escribe primero tu correo electrónico para enviarte el enlace.");
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/login`,
      });

      if (error) {
        setErrorMsg("No se pudo enviar el correo de recuperación.");
        return;
      }

      setInfoMsg("Te enviamos un enlace para restablecer tu contraseña.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="login-page">
      <div className="login-bokeh" aria-hidden="true">
        <span className="bokeh-dot bokeh-1" />
        <span className="bokeh-dot bokeh-2" />
        <span className="bokeh-dot bokeh-3" />
        <span className="bokeh-dot bokeh-4" />
      </div>

      <section className="login-card" aria-label="Iniciar sesión">
        <header className="login-header">
          <div className="login-brand-icon">
            <img
              src={quitoLogo}
              alt="Logo HOPE Quito"
              className="login-logo-img"
            />
          </div>
          <p className="login-eyebrow">THE PROMISE</p>
          <h1 className="login-title">Christmas Night</h1>
          <p className="login-subtitle">Iniciar sesión para acceder al evento</p>
        </header>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          {errorMsg && (
            <div className="login-alert login-alert--error" role="alert">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="login-alert login-alert--info" role="status">
              {infoMsg}
            </div>
          )}

          <div className="login-field">
            <label htmlFor="login-email">Correo electrónico</label>
            <div className="login-input-wrap">
              <Mail className="login-input-icon" size={17} />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="tu@correo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="login-field">
            <label htmlFor="login-password">Contraseña</label>
            <div className="login-input-wrap">
              <Lock className="login-input-icon" size={17} />
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="login-toggle-pass"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>

          <div className="login-meta">
            <label className="login-checkbox">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
              />
              <span>Recordarme</span>
            </label>

            <button
              type="button"
              className="login-link-btn"
              onClick={handleForgotPassword}
              disabled={loading}
            >
              ¿Olvidaste tu contraseña?
            </button>
          </div>

          <button type="submit" className="login-submit" disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="login-spinner" size={18} />
                <span>Ingresando...</span>
              </>
            ) : (
              "Iniciar sesión"
            )}
          </button>
        </form>

        <footer className="login-footer">
          <p>Acceso exclusivo para invitados y equipo</p>
          <span>THE PROMISE · 2026</span>
        </footer>
      </section>
    </main>
  );
}