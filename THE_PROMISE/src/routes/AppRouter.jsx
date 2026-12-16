import { useEffect, useState, useCallback, useRef } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import Login from '../pages/auth/Login';
import ProtectedRoute from './ProtectedRoute';
import { supabase } from '../services/supabase';
import {
  registerGuest,
  listGuestsWithDetails,
  updatePaymentStatus,
  deleteGuest,
  buildWhatsAppInviteUrl,
  getMyGuestTicket,
  validateAndCheckInQr,
} from '../services/guestService';

const INVITE_CACHE_KEY = 'the_promise_guest_invites_v1';

function readInviteCache() {
  try {
    const raw = localStorage.getItem(INVITE_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeInviteCache(map) {
  try {
    localStorage.setItem(INVITE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignorar errores de cuota o almacenamiento privado
  }
}

function QrScannerCard({ onCheckInSuccess }) {
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualToken, setManualToken] = useState('');
  const [checking, setChecking] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const scannerRef = useRef(null);
  const lastScannedRef = useRef('');
  const readerId = 'qr-door-reader';

  const processToken = useCallback(async (tokenValue) => {
    const clean = (tokenValue || '').trim();
    if (!clean || checking) return;
    setChecking(true);
    setCameraError('');
    try {
      const res = await validateAndCheckInQr(clean);
      setScanResult(res);
      if (res.allowed) {
        setManualToken('');
        await onCheckInSuccess?.();
      }
    } catch (err) {
      setScanResult({
        allowed: false,
        reason: err.message || 'Error al validar el código QR.',
      });
    } finally {
      setChecking(false);
    }
  }, [checking, onCheckInSuccess]);

  useEffect(() => {
    if (!cameraActive) return undefined;

    const html5Qr = new Html5Qrcode(readerId);
    scannerRef.current = html5Qr;
    lastScannedRef.current = '';

    html5Qr
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          if (decodedText && decodedText !== lastScannedRef.current) {
            lastScannedRef.current = decodedText;
            processToken(decodedText);
          }
        },
        () => {}
      )
      .catch((err) => {
        setCameraError(err?.message || 'No se pudo iniciar la cámara. Usa la validación manual.');
        setCameraActive(false);
      });

    return () => {
      html5Qr
        .stop()
        .then(() => html5Qr.clear())
        .catch(() => {});
    };
  }, [cameraActive, processToken]);

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    await processToken(manualToken);
  };

  return (
    <section className="panel-card">
      <h2>Control de Acceso en Puerta (Escáner QR)</h2>

      <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        {!cameraActive ? (
          <button type="button" className="btn-gold" onClick={() => setCameraActive(true)}>
            Encender cámara QR
          </button>
        ) : (
          <button type="button" className="btn-outline" onClick={() => setCameraActive(false)}>
            Detener cámara
          </button>
        )}
      </div>

      {cameraError && (
        <p style={{ color: 'var(--color-hope-red)', marginBottom: '0.75rem', fontWeight: 500 }}>
          {cameraError}
        </p>
      )}

      <div
        id={readerId}
        style={{
          display: cameraActive ? 'block' : 'none',
          maxWidth: '340px',
          marginBottom: '1rem',
          borderRadius: '10px',
          overflow: 'hidden',
          border: '1px solid var(--border-gold)',
        }}
      />

      <form onSubmit={handleManualSubmit} className="guest-form-grid">
        <input
          type="text"
          placeholder="Pegar o escribir token QR manualmente"
          value={manualToken}
          onChange={(e) => setManualToken(e.target.value)}
        />
        <button type="submit" className="btn-primary" disabled={checking}>
          {checking ? 'Validando...' : 'Validar entrada'}
        </button>
      </form>

      {scanResult && (
        <div
          className="invite-result-box"
          style={{
            borderColor: scanResult.allowed ? '#2ecc71' : 'var(--color-hope-red)',
          }}
        >
          <div className="invite-details">
            <strong
              style={{
                fontSize: '1.08rem',
                color: scanResult.allowed ? '#7ef2ad' : '#ff9488',
              }}
            >
              {scanResult.allowed ? 'ACCESO PERMITIDO' : 'ACCESO DENEGADO'}
            </strong>
            <span>{scanResult.reason}</span>
            {scanResult.guest && (
              <span className="admin-meta" style={{ margin: 0 }}>
                Invitado: {scanResult.guest.full_name} ({scanResult.guest.email})
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function GuestCurtainPanel({ guest, cachedInvite, onClose, onShareWhatsApp }) {
  const [qrImage, setQrImage] = useState('');
  const tokenValue = cachedInvite?.qr_token || guest.ticket?.qr_token || '';
  const tempPassword = cachedInvite?.temp_password || '';

  useEffect(() => {
    let active = true;
    if (!tokenValue) {
      setQrImage('');
      return undefined;
    }
    QRCode.toDataURL(tokenValue, { width: 200, margin: 1 })
      .then((url) => {
        if (active) setQrImage(url);
      })
      .catch(() => {
        if (active) setQrImage('');
      });
    return () => {
      active = false;
    };
  }, [tokenValue]);

  const handleDownload = () => {
    if (!qrImage) return;
    const link = document.createElement('a');
    link.href = qrImage;
    const safeName = guest.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.download = `qr-${safeName || 'invitado'}.png`;
    link.click();
  };

  return (
    <div className="invite-result-box" style={{ marginTop: '0.75rem' }}>
      {qrImage ? (
        <div className="invite-qr-frame">
          <img src={qrImage} alt={`QR de ${guest.full_name}`} />
        </div>
      ) : (
        <p className="admin-meta">Sin token QR disponible para este registro.</p>
      )}

      <div className="invite-details">
        <strong style={{ fontSize: '1.05rem' }}>Información y acceso de {guest.full_name}</strong>
        <span className="admin-meta" style={{ margin: 0 }}>Correo: {guest.email}</span>
        {guest.phone && (
          <span className="admin-meta" style={{ margin: 0 }}>Teléfono: {guest.phone}</span>
        )}
        <div>
          <span className="admin-meta" style={{ margin: 0, marginRight: '0.4rem' }}>Contraseña temporal:</span>
          {tempPassword ? (
            <span className="temp-pass-badge">{tempPassword}</span>
          ) : (
            <span className="admin-meta" style={{ margin: 0 }}>No guardada en este navegador</span>
          )}
        </div>
        {tokenValue && (
          <span className="admin-meta" style={{ margin: 0, wordBreak: 'break-all' }}>
            Token QR: {tokenValue}
          </span>
        )}

        <div style={{ marginTop: '0.5rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn-gold" onClick={() => onShareWhatsApp(guest)}>
            Compartir por WhatsApp
          </button>
          {qrImage && (
            <button type="button" className="btn-outline" onClick={handleDownload}>
              Descargar QR
            </button>
          )}
          <button type="button" className="btn-outline" onClick={onClose}>
            Cerrar cortina
          </button>
        </div>
      </div>
    </div>
  );
}

function AdminHome({ profile, onLogout }) {
  const [guests, setGuests] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('0');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [inviteCache, setInviteCache] = useState(() => readInviteCache());
  const [openCurtainId, setOpenCurtainId] = useState(null);

  const loadGuests = useCallback(async () => {
    setLoadingList(true);
    try {
      const rows = await listGuestsWithDetails();
      setGuests(rows);
    } catch (err) {
      setErrorMsg(err.message || 'Error al cargar invitados.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const rows = await listGuestsWithDetails();
        if (active) {
          setGuests(rows);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(err.message || 'Error al cargar invitados.');
        }
      } finally {
        if (active) {
          setLoadingList(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const handleCreateGuest = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');
    setSubmitting(true);

    try {
      const result = await registerGuest({
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        amount: Number(amount) || 0,
      });

      const nextCache = {
        ...inviteCache,
        [result.guest.id]: {
          qr_token: result.qr_token,
          temp_password: result.credentials?.temp_password || '',
        },
      };
      setInviteCache(nextCache);
      writeInviteCache(nextCache);
      setOpenCurtainId(result.guest.id);

      const { data: { user } } = await supabase.auth.getUser();
      await supabase.from('invitation_logs').insert({
        guest_id: result.guest.id,
        channel: 'WhatsApp',
        status: 'generated',
        shared_by: user?.id || null,
      });

      setFullName('');
      setEmail('');
      setPhone('');
      setAmount('0');
      setFeedback('Invitado registrado. Su cortina de QR y credenciales queda guardada aunque recargues.');
      await loadGuests();
    } catch (err) {
      setErrorMsg(err.message || 'No se pudo registrar el invitado.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePayment = async (payment) => {
    if (!payment) return;
    setErrorMsg('');
    const nextStatus = payment.status === 'paid' ? 'pending' : 'paid';
    try {
      await updatePaymentStatus(payment.id, nextStatus);
      await loadGuests();
    } catch (err) {
      setErrorMsg(err.message || 'No se pudo actualizar el pago.');
    }
  };

  const handleDeleteGuest = async (guest) => {
    const confirmed = window.confirm(`¿Eliminar a "${guest.full_name}" y su registro de invitado?`);
    if (!confirmed) return;

    setErrorMsg('');
    setFeedback('');
    setDeletingId(guest.id);
    try {
      await deleteGuest(guest.id);
      const nextCache = { ...inviteCache };
      delete nextCache[guest.id];
      setInviteCache(nextCache);
      writeInviteCache(nextCache);
      if (openCurtainId === guest.id) {
        setOpenCurtainId(null);
      }
      setFeedback(`Se eliminó a ${guest.full_name}.`);
      await loadGuests();
    } catch (err) {
      setErrorMsg(err.message || 'No se pudo eliminar al invitado.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleShareWhatsApp = async (guest) => {
    setErrorMsg('');
    const url = buildWhatsAppInviteUrl({
      phone: guest.phone,
      fullName: guest.full_name,
      email: guest.email,
      tempPassword: inviteCache[guest.id]?.temp_password,
      appUrl: window.location.origin,
    });

    window.open(url, '_blank', 'noopener,noreferrer');

    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from('invitation_logs').insert({
        guest_id: guest.id,
        channel: 'WhatsApp',
        status: 'shared',
        shared_by: user?.id || null,
      });

      if (error) throw error;
    } catch (err) {
      setErrorMsg(err.message || 'No se pudo guardar el registro de envío.');
    }
  };

  const toggleCurtain = (guestId) => {
    setOpenCurtainId((prev) => (prev === guestId ? null : guestId));
  };

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div>
          <span className="admin-kicker">✦ 🎄 THE PROMISE — Christmas Night 🎄 ✦</span>
          <h1>Dashboard del Administrador</h1>
          <p className="admin-meta">Sesión activa: {profile?.full_name || 'Administrador'}</p>
        </div>
        <button type="button" className="btn-outline" onClick={onLogout}>
          Cerrar sesión
        </button>
      </header>

      <QrScannerCard onCheckInSuccess={loadGuests} />

      <section className="panel-card">
        <h2>Registrar nuevo invitado</h2>
        <form onSubmit={handleCreateGuest} className="guest-form-grid">
          <input
            type="text"
            placeholder="Nombre completo"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <input
            type="email"
            placeholder="Correo electrónico"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            type="tel"
            placeholder="Teléfono (ej. 593999999999)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="Valor de entrada"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <button type="submit" className="btn-primary" disabled={submitting} style={{ gridColumn: '1 / -1' }}>
            {submitting ? 'Registrando invitado...' : 'Crear invitado y generar QR'}
          </button>
        </form>

        {feedback && <p style={{ color: 'var(--color-champagne-gold)', marginTop: '0.85rem', fontWeight: 500 }}>{feedback}</p>}
        {errorMsg && <p style={{ color: 'var(--color-hope-red)', marginTop: '0.85rem', fontWeight: 500 }}>{errorMsg}</p>}
      </section>

      <section className="panel-card">
        <h2>Invitados registrados ({guests.length})</h2>
        {loadingList ? (
          <p className="admin-meta">Cargando invitados...</p>
        ) : guests.length === 0 ? (
          <p className="admin-meta">Aún no hay invitados registrados.</p>
        ) : (
          <div className="guest-list">
            {guests.map((g) => {
              const payStatus = g.payment?.status || 'pending';
              const isOpen = openCurtainId === g.id;
              return (
                <div key={g.id} className="guest-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                    <div>
                      <strong style={{ fontSize: '1rem' }}>{g.full_name}</strong>
                      <span className="admin-meta" style={{ marginLeft: '0.5rem' }}>{g.email}</span>
                      <div style={{ marginTop: '0.45rem' }}>
                        <span className={`status-pill ${payStatus === 'paid' ? 'status-paid' : 'status-pending'}`}>
                          Pago: {payStatus} (${g.payment?.amount ?? 0})
                        </span>
                        <span className="status-pill status-ticket">
                          Entrada: {g.ticket?.status || 'active'}
                        </span>
                      </div>
                    </div>
                    <div className="guest-actions">
                      <button type="button" className="btn-gold" onClick={() => toggleCurtain(g.id)}>
                        {isOpen ? 'Ocultar información' : 'Ver información'}
                      </button>
                      <button type="button" className="btn-gold" onClick={() => handleShareWhatsApp(g)}>
                        Compartir por WhatsApp
                      </button>
                      {g.payment && (
                        <button type="button" className="btn-outline" onClick={() => handleTogglePayment(g.payment)}>
                          {payStatus === 'paid' ? 'Marcar pendiente' : 'Marcar pagado'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-danger"
                        disabled={deletingId === g.id}
                        onClick={() => handleDeleteGuest(g)}
                      >
                        {deletingId === g.id ? 'Eliminando...' : 'Eliminar'}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <GuestCurtainPanel
                      guest={g}
                      cachedInvite={inviteCache[g.id]}
                      onShareWhatsApp={handleShareWhatsApp}
                      onClose={() => setOpenCurtainId(null)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function GuestHome({ profile, onLogout }) {
  const [info, setInfo] = useState(null);
  const [qrUrl, setQrUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const details = await getMyGuestTicket(user.id);
        if (!active) return;

        setInfo(details);
        const tokenValue = details.ticket?.qr_token || details.ticket?.id;
        if (tokenValue) {
          const generated = await QRCode.toDataURL(tokenValue, { width: 240, margin: 1 });
          if (active) setQrUrl(generated);
        }
      } catch (err) {
        if (active) setErrorMsg(err.message || 'No se pudo cargar tu entrada.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const handleDownloadMyQr = () => {
    if (!qrUrl) return;
    const link = document.createElement('a');
    link.href = qrUrl;
    link.download = 'mi-entrada-the-promise.png';
    link.click();
  };

  const payStatus = info?.payment?.status || 'pending';
  const ticketStatus = info?.ticket?.status || 'active';

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div>
          <span className="admin-kicker">✦ 🎄 THE PROMISE — Christmas Night 🎄 ✦</span>
          <h1>Mi Entrada Digital</h1>
          <p className="admin-meta">Bienvenido/a, {profile?.full_name || 'Invitado'}</p>
        </div>
        <button type="button" className="btn-outline" onClick={onLogout}>
          Cerrar sesión
        </button>
      </header>

      {loading ? (
        <section className="panel-card">
          <p className="admin-meta">Cargando tu pase de acceso...</p>
        </section>
      ) : errorMsg ? (
        <section className="panel-card">
          <p style={{ color: 'var(--color-hope-red)' }}>{errorMsg}</p>
        </section>
      ) : (
        <section className="panel-card">
          <h2>Tu Pase QR de Acceso</h2>
          <div className="invite-result-box" style={{ marginTop: '0.5rem' }}>
            {qrUrl ? (
              <div className="invite-qr-frame">
                <img src={qrUrl} alt="Mi código QR" />
              </div>
            ) : (
              <p className="admin-meta">Aún no se ha generado tu código QR.</p>
            )}

            <div className="invite-details">
              <strong style={{ fontSize: '1.15rem' }}>{info?.guest?.full_name}</strong>
              <span className="admin-meta" style={{ margin: 0 }}>Correo: {info?.guest?.email}</span>

              <div style={{ marginTop: '0.4rem' }}>
                <span className={`status-pill ${payStatus === 'paid' ? 'status-paid' : 'status-pending'}`}>
                  Pago: {payStatus === 'paid' ? 'Pagado' : 'Pendiente'} (${info?.payment?.amount ?? 0})
                </span>
                <span className="status-pill status-ticket">
                  Entrada: {ticketStatus === 'active' ? 'Activa' : ticketStatus === 'used' ? 'Utilizada' : 'Revocada'}
                </span>
              </div>

              {payStatus !== 'paid' && (
                <p style={{ color: '#ff9488', fontSize: '0.9rem', margin: '0.35rem 0 0' }}>
                  Recuerda completar tu pago para habilitar el ingreso en puerta.
                </p>
              )}

              {qrUrl && (
                <div style={{ marginTop: '0.65rem' }}>
                  <button type="button" className="btn-gold" onClick={handleDownloadMyQr}>
                    Descargar mi QR
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default function AppRouter({ session, profile, onAuthChange, onLogout }) {
  const user = session?.user || null;
  const homePath = profile?.role === 'admin' ? '/admin' : '/guest';

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={
            user && !profile?.must_change_password ? (
              <Navigate to={homePath} replace />
            ) : (
              <Login onSuccess={onAuthChange} />
            )
          }
        />

        <Route
          path="/admin"
          element={
            <ProtectedRoute user={user} profile={profile} allowedRole="admin">
              <AdminHome profile={profile} onLogout={onLogout} />
            </ProtectedRoute>
          }
        />

        <Route
          path="/guest"
          element={
            <ProtectedRoute user={user} profile={profile} allowedRole="guest">
              <GuestHome profile={profile} onLogout={onLogout} />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to={user ? homePath : '/login'} replace />} />
      </Routes>
    </BrowserRouter>
  );
}