import { supabase } from './supabase';

async function sha256Hex(value) {
  const encoded = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function registerGuest({ full_name, email, phone, amount = 0 }) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Sesión de administrador no encontrada.');
  }

  const { data, error } = await supabase.functions.invoke('create-guest', {
    body: { full_name, email, phone, amount },
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  });

  if (error) {
    throw new Error(error.message || 'No se pudo registrar al invitado.');
  }

  if (data?.error) {
    throw new Error(data.error);
  }

  return data;
}

export async function listGuestsWithDetails() {
  const { data: guests, error: guestsErr } = await supabase
    .from('guests')
    .select('*')
    .order('created_at', { ascending: false });

  if (guestsErr) throw guestsErr;

  const { data: payments, error: payErr } = await supabase
    .from('payments')
    .select('*');

  if (payErr) throw payErr;

  const { data: tickets, error: tickErr } = await supabase
    .from('tickets')
    .select('*');

  if (tickErr) throw tickErr;

  return guests.map((g) => {
    const payment = payments.find((p) => p.guest_id === g.id) || null;
    const ticket = tickets.find((t) => t.guest_id === g.id) || null;
    return { ...g, payment, ticket };
  });
}

export async function updatePaymentStatus(paymentId, status, paymentMethod = 'Efectivo') {
  const { data: { user } } = await supabase.auth.getUser();
  const payload = {
    status,
    payment_method: status === 'paid' ? paymentMethod : null,
    paid_at: status === 'paid' ? new Date().toISOString() : null,
    registered_by: user?.id || null,
  };

  const { error } = await supabase
    .from('payments')
    .update(payload)
    .eq('id', paymentId);

  if (error) throw error;
}

export async function deleteGuest(guestId) {
  await supabase.from('invitation_logs').delete().eq('guest_id', guestId);
  await supabase.from('payments').delete().eq('guest_id', guestId);
  await supabase.from('tickets').delete().eq('guest_id', guestId);

  const { error } = await supabase
    .from('guests')
    .delete()
    .eq('id', guestId);

  if (error) throw error;
}

export function buildWhatsAppInviteUrl({ phone, fullName, email, tempPassword, appUrl }) {
  const cleanPhone = (phone || '').replace(/\D/g, '');
  const credentialsMessage = tempPassword
    ? [
      'Tus credenciales de acceso ya están listas:',
      '',
      `🌐 *Ingresa aquí:* ${appUrl}/login`,
      `📧 *Usuario:* ${email}`,
      `🔑 *Contraseña temporal:* ${tempPassword}`,
    ]
    : [
      'Tu acceso está listo:',
      '',
      `🌐 *Ingresa aquí:* ${appUrl}/login`,
      `📧 *Usuario:* ${email}`,
      '🔑 Solicita tu contraseña temporal al administrador.',
    ];
  const text = [
    '✨🎄 *THE PROMISE — Christmas Night* 🎄✨',
    '',
    `¡Hola *${fullName}*! Nos alegra invitarte a una noche especial.`,
    ...credentialsMessage,
    '',
    '📌 *Pasos para ver tu entrada:*',
    '1. Entra al enlace con tu usuario y contraseña temporal.',
    '2. Cambia tu contraseña por una personal.',
    '3. En tu panel verás tu *Código QR personal* y el estado de tu entrada.',
    '',
    '¡Te esperamos! 🥂✨',
  ].join('\n');

  const encoded = encodeURIComponent(text);
  return cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export async function getMyGuestTicket(userId) {
  const { data: guest, error: guestErr } = await supabase
    .from('guests')
    .select('*')
    .eq('user_id', userId)
    .single();

  if (guestErr) throw guestErr;

  const { data: payment } = await supabase
    .from('payments')
    .select('*')
    .eq('guest_id', guest.id)
    .maybeSingle();

  const { data: ticket } = await supabase
    .from('tickets')
    .select('*')
    .eq('guest_id', guest.id)
    .maybeSingle();

  return { guest, payment, ticket };
}

export async function validateAndCheckInQr(rawToken) {
  const token = (rawToken || '').trim();
  if (!token) {
    return { allowed: false, reason: 'Ingresa o escanea un código QR válido.' };
  }

  const tokenHash = await sha256Hex(token);

  const { data: ticket, error: ticketErr } = await supabase
    .from('tickets')
    .select('*, guests(*)')
    .or(`qr_token.eq.${token},token_hash.eq.${tokenHash}`)
    .maybeSingle();

  if (ticketErr) throw ticketErr;
  if (!ticket) {
    return { allowed: false, reason: 'Código QR no encontrado.' };
  }

  if (ticket.status === 'used') {
    return { allowed: false, reason: 'Esta entrada ya fue utilizada.', guest: ticket.guests };
  }

  if (ticket.status !== 'active') {
    return { allowed: false, reason: `Entrada no válida (estado: ${ticket.status}).`, guest: ticket.guests };
  }

  const { data: payment } = await supabase
    .from('payments')
    .select('*')
    .eq('guest_id', ticket.guest_id)
    .maybeSingle();

  if (payment?.status !== 'paid') {
    return { allowed: false, reason: 'El invitado tiene el pago pendiente.', guest: ticket.guests };
  }

  const { data: { user } } = await supabase.auth.getUser();

  const { error: updateErr } = await supabase
    .from('tickets')
    .update({
      status: 'used',
      used_at: new Date().toISOString(),
      checked_in_by: user?.id || null,
    })
    .eq('id', ticket.id);

  if (updateErr) throw updateErr;

  return {
    allowed: true,
    reason: 'Acceso concedido. Entrada marcada como utilizada.',
    guest: ticket.guests,
  };
}