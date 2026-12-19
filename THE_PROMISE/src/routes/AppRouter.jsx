import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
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
import quitoLogo from '../assets/Quito_10 Mark.png';
import '../pages/auth/AdminDashboard.css';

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

function normalizeScanResponse(res) {
  if (!res) {
    return {
      kind: 'denied',
      title: 'ACCESO DENEGADO',
      reason: 'No se recibió respuesta al validar el QR.',
      guest: null,
    };
  }

  const rawText = `${res.reason || ''} ${res.message || ''} ${res.status || ''}`.toLowerCase();
  const paymentStatus = (res.payment?.status || res.payment_status || '').toLowerCase();
  const ticketStatus = (res.ticket?.status || res.ticket_status || '').toLowerCase();

  const isAlreadyUsed =
    res.already_used === true ||
    ticketStatus === 'used' ||
    rawText.includes('used') ||
    rawText.includes('utilizad') ||
    rawText.includes('ya fue') ||
    rawText.includes('ya lo usaron');

  const isUnpaid =
    res.unpaid === true ||
    paymentStatus === 'pending' ||
    paymentStatus === 'unpaid' ||
    rawText.includes('pending') ||
    rawText.includes('unpaid') ||
    rawText.includes('no pagad') ||
    rawText.includes('pago pendiente');

  if (res.allowed && !isAlreadyUsed && !isUnpaid) {
    return {
      kind: 'allowed',
      title: 'ACCESO PERMITIDO',
      reason: res.reason || 'Entrada válida y pagada.',
      guest: res.guest || null,
    };
  }

  if (isAlreadyUsed) {
    return {
      kind: 'used',
      title: 'QR YA UTILIZADO',
      reason: res.reason || 'Esta entrada ya fue utilizada anteriormente.',
      guest: res.guest || null,
    };
  }

  if (isUnpaid) {
    return {
      kind: 'unpaid',
      title: 'ENTRADA NO PAGADA',
      reason: res.reason || 'El invitado aún tiene el pago pendiente.',
      guest: res.guest || null,
    };
  }

  return {
    kind: 'denied',
    title: 'ACCESO DENEGADO',
    reason: res.reason || res.message || 'Código QR no válido.',
    guest: res.guest || null,
  };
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
      const normalized = normalizeScanResponse(res);
      setScanResult(normalized);

      if (normalized.kind === 'unpaid') {
        window.alert(`⚠️ ENTRADA NO PAGADA\n${normalized.reason}`);
      } else if (normalized.kind === 'used') {
        window.alert(`🚫 QR YA UTILIZADO\n${normalized.reason}`);
      } else if (normalized.kind === 'allowed') {
        setManualToken('');
        await onCheckInSuccess?.();
      }
    } catch (err) {
      const msg = err?.message || 'Error al validar el código QR.';
      setScanResult({
        kind: 'denied',
        title: 'ACCESO DENEGADO',
        reason: msg,
        guest: null,
      });
      window.alert(`❌ ERROR AL VALIDAR QR\n${msg}`);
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
      <h2 className="panel-title">+ Control de Acceso en Puerta (Escáner QR)</h2>

      <div className="qr-scanner-controls">
        {!cameraActive ? (
          <button type="button" className="btn-gold" onClick={() => setCameraActive(true)}>
            Encender cámara QR
          </button>
        ) : (
          <button type="button" className="btn-ghost" onClick={() => setCameraActive(false)}>
            Detener cámara
          </button>
        )}
      </div>

      {cameraError && <p className="admin-error">{cameraError}</p>}

      <div
        id={readerId}
        className="qr-reader-frame"
        style={{ display: cameraActive ? 'block' : 'none' }}
      />

      <form onSubmit={handleManualSubmit} className="qr-manual-row">
        <input
          className="admin-input"
          type="text"
          placeholder="Pegar o escribir token QR manualmente"
          value={manualToken}
          onChange={(e) => setManualToken(e.target.value)}
        />
        <button type="submit" className="btn-crimson" disabled={checking}>
          {checking ? 'Validando...' : 'Validar entrada'}
        </button>
      </form>

      {scanResult && (
        <div
          role="alert"
          className={`scan-result-box scan-result-box--${scanResult.kind}`}
        >
          <strong className="scan-result-title">
            {scanResult.title}
          </strong>
          <span className="admin-meta">{scanResult.reason}</span>
          {scanResult.guest && (
            <span className="admin-meta">
              Invitado: {scanResult.guest.full_name} ({scanResult.guest.email})
            </span>
          )}
        </div>
      )}
    </section>
  );
}

function GuestCurtainPanel({ guest, cachedInvite, onClose }) {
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
    <div className="guest-drawer">
      {qrImage ? (
        <div className="guest-qr-box">
          <img src={qrImage} alt={`QR de ${guest.full_name}`} />
        </div>
      ) : (
        <p className="admin-meta">Sin token QR disponible para este registro.</p>
      )}

      <div className="guest-drawer-details">
        <h4>Información y acceso de {guest.full_name}</h4>
        <p>Correo: {guest.email}</p>
        {guest.phone && <p>Teléfono: {guest.phone}</p>}
        <p>
          Contraseña temporal:{' '}
          {tempPassword ? (
            <code className="temp-pass-code">{tempPassword}</code>
          ) : (
            'No guardada en este navegador'
          )}
        </p>
        {tokenValue && <p>Token QR: {tokenValue}</p>}

        <div className="guest-drawer-actions">
          {qrImage && (
            <button type="button" className="btn-ghost" onClick={handleDownload}>
              Descargar QR
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={onClose}>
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
  const [searchQuery, setSearchQuery] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');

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

  const stats = useMemo(() => {
    const total = guests.length;
    const paid = guests.filter((g) => g.payment?.status === 'paid').length;
    const pending = total - paid;
    const used = guests.filter((g) => g.ticket?.status === 'used').length;
    return { total, paid, pending, used };
  }, [guests]);

  const filteredGuests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return guests.filter((g) => {
      const payStatus = g.payment?.status || 'pending';
      if (paymentFilter === 'paid' && payStatus !== 'paid') return false;
      if (paymentFilter === 'pending' && payStatus === 'paid') return false;
      if (!q) return true;
      return (
        (g.full_name || '').toLowerCase().includes(q) ||
        (g.email || '').toLowerCase().includes(q)
      );
    });
  }, [guests, searchQuery, paymentFilter]);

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
    <div className="admin-page">
      <div className="admin-container">
        <header className="admin-header">
          <div className="admin-brand">
            <img src={quitoLogo} alt="Logo HOPE Quito" className="admin-brand-logo" />
            <div>
              <p className="admin-eyebrow">THE PROMISE · Christmas Night</p>
              <h1 className="admin-title">
                Dashboard del Administrador
                <span className="admin-badge-role">Admin</span>
              </h1>
            </div>
          </div>

          <div className="admin-user-bar">
            <span>
              Sesión activa: <strong>{profile?.full_name || 'Administrador'}</strong>
            </span>
            <button type="button" className="btn-logout" onClick={onLogout}>
              Cerrar sesión
            </button>
          </div>
        </header>

        <section className="admin-kpis" aria-label="Resumen de invitados">
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Total invitados</span>
            </div>
            <strong className="kpi-value">{stats.total}</strong>
          </div>
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Pagados</span>
              <span className="badge badge--paid">{stats.paid} pagados</span>
            </div>
            <strong className="kpi-value">{stats.paid}</strong>
          </div>
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Pendientes</span>
              <span className="badge badge--entry">{stats.pending} pendiente</span>
            </div>
            <strong className="kpi-value">{stats.pending}</strong>
          </div>
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Entradas usadas</span>
              <span className="badge badge--pending">{stats.used} ingresados</span>
            </div>
            <strong className="kpi-value">{stats.used}</strong>
          </div>
        </section>

        <div className="admin-actions-grid">
          <QrScannerCard onCheckInSuccess={loadGuests} />

          <section className="panel-card">
            <h2 className="panel-title">+ Registrar nuevo invitado</h2>
            <form onSubmit={handleCreateGuest}>
              <div className="form-grid-2x2">
                <input
                  className="admin-input"
                  type="text"
                  placeholder="Nombre completo"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
                <input
                  className="admin-input"
                  type="email"
                  placeholder="Correo electrónico"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <input
                  className="admin-input"
                  type="tel"
                  placeholder="Teléfono (ej. 593999999999)"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <input
                  className="admin-input"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Monto ($)"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <button type="submit" className="btn-crimson w-full" disabled={submitting}>
                {submitting ? 'Registrando invitado...' : 'Crear invitado y generar QR'}
              </button>
            </form>

            {feedback && <p className="admin-feedback">{feedback}</p>}
            {errorMsg && <p className="admin-error">{errorMsg}</p>}
          </section>
        </div>

        <section className="panel-card">
          <h2 className="panel-title">Invitados registrados ({filteredGuests.length})</h2>

          <div className="guests-toolbar">
            <div className="search-wrap">
              <input
                className="admin-input"
                type="text"
                placeholder="Buscar por nombre o correo..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="filter-pills">
              <button
                type="button"
                className={`filter-pill ${paymentFilter === 'all' ? 'active' : ''}`}
                onClick={() => setPaymentFilter('all')}
              >
                Todos ({stats.total})
              </button>
              <button
                type="button"
                className={`filter-pill ${paymentFilter === 'paid' ? 'active' : ''}`}
                onClick={() => setPaymentFilter('paid')}
              >
                Pagados ({stats.paid})
              </button>
              <button
                type="button"
                className={`filter-pill ${paymentFilter === 'pending' ? 'active' : ''}`}
                onClick={() => setPaymentFilter('pending')}
              >
                Pendientes ({stats.pending})
              </button>
            </div>
          </div>

          {loadingList ? (
            <p className="admin-meta">Cargando invitados...</p>
          ) : filteredGuests.length === 0 ? (
            <p className="admin-meta">No hay invitados que coincidan con el filtro.</p>
          ) : (
            <div className="guests-list">
              {filteredGuests.map((g) => {
                const payStatus = g.payment?.status || 'pending';
                const isOpen = openCurtainId === g.id;
                return (
                  <div key={g.id} className="guest-card">
                    <div className="guest-row">
                      <div className="guest-info">
                        <div className="guest-identity">
                          <span className="guest-name">{g.full_name}</span>
                          <span className="guest-email">{g.email}</span>
                        </div>
                        <div className="guest-badges">
                          <span className={`badge ${payStatus === 'paid' ? 'badge--paid' : 'badge--pending'}`}>
                            Pago: {payStatus} (${g.payment?.amount ?? 0})
                          </span>
                          <span className="badge badge--entry">
                            Entrada: {g.ticket?.status || 'active'}
                          </span>
                        </div>
                      </div>

                      <div className="guest-actions">
                        <button type="button" className="btn-ghost" onClick={() => toggleCurtain(g.id)}>
                          {isOpen ? 'Ocultar información' : 'Ver información'}
                        </button>
                        <button type="button" className="btn-gold" onClick={() => handleShareWhatsApp(g)}>
                          Compartir por WhatsApp
                        </button>
                        {g.payment && (
                          <button type="button" className="btn-ghost" onClick={() => handleTogglePayment(g.payment)}>
                            {payStatus === 'paid' ? 'Marcar pendiente' : 'Marcar pagado'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-danger-outline"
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
    <div className="admin-page">
      <div className="admin-container">
        <header className="admin-header">
          <div className="admin-brand">
            <img src={quitoLogo} alt="Logo HOPE Quito" className="admin-brand-logo" />
            <div>
              <p className="admin-eyebrow">THE PROMISE · Christmas Night</p>
              <h1 className="admin-title">Mi Entrada Digital</h1>
            </div>
          </div>

          <div className="admin-user-bar">
            <span>
              Bienvenido/a, <strong>{profile?.full_name || 'Invitado'}</strong>
            </span>
            <button type="button" className="btn-logout" onClick={onLogout}>
              Cerrar sesión
            </button>
          </div>
        </header>

        {loading ? (
          <section className="panel-card">
            <p className="admin-meta">Cargando tu pase de acceso...</p>
          </section>
        ) : errorMsg ? (
          <section className="panel-card">
            <p className="admin-error">{errorMsg}</p>
          </section>
        ) : (
          <section className="panel-card">
            <h2 className="panel-title">Tu Pase QR de Acceso</h2>
            <div className="guest-drawer">
              {qrUrl ? (
                <div className="guest-qr-box">
                  <img src={qrUrl} alt="Mi código QR" />
                </div>
              ) : (
                <p className="admin-meta">Aún no se ha generado tu código QR.</p>
              )}

              <div className="guest-drawer-details">
                <h4>{info?.guest?.full_name}</h4>
                <p>Correo: {info?.guest?.email}</p>

                <div className="guest-badges" style={{ marginTop: '4px' }}>
                  <span className={`badge ${payStatus === 'paid' ? 'badge--paid' : 'badge--pending'}`}>
                    Pago: {payStatus === 'paid' ? 'Pagado' : 'Pendiente'} (${info?.payment?.amount ?? 0})
                  </span>
                  <span className="badge badge--entry">
                    Entrada: {ticketStatus === 'active' ? 'Activa' : ticketStatus === 'used' ? 'Utilizada' : 'Revocada'}
                  </span>
                </div>

                {payStatus !== 'paid' && (
                  <p className="admin-error" style={{ marginTop: '6px' }}>
                    Recuerda completar tu pago para habilitar el ingreso en puerta.
                  </p>
                )}

                {qrUrl && (
                  <div className="guest-drawer-actions">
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