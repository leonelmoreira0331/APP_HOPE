import { useState } from 'react';
import { supabase } from '../../services/supabase';

export default function Login({ onSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [needsPasswordChange, setNeedsPasswordChange] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      setLoading(false);
      setError('Correo o contraseña incorrectos.');
      return;
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', data.user.id)
      .single();

    setLoading(false);

    if (profile?.must_change_password) {
      setNeedsPasswordChange(true);
      return;
    }

    onSuccess?.();
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const { error: updateErr } = await supabase.auth.updateUser({ password: newPassword });
    if (updateErr) {
      setLoading(false);
      setError(updateErr.message);
      return;
    }

    const { data: { user } } = await supabase.auth.getUser();
    await supabase
      .from('profiles')
      .update({ must_change_password: false })
      .eq('id', user.id);

    setLoading(false);
    setNeedsPasswordChange(false);
    onSuccess?.();
  };

  if (needsPasswordChange) {
    return (
      <form onSubmit={handleChangePassword} className="auth-card">
        <span className="auth-subtitle">SEGURIDAD DE CUENTA</span>
        <h2 className="auth-title">Cambia tu contraseña temporal</h2>
        <input
          type="password"
          placeholder="Nueva contraseña (mín. 6 caracteres)"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          minLength={6}
          required
        />
        {error && <p style={{ color: 'var(--color-hope-red)', fontSize: '0.9rem' }}>{error}</p>}
        <button type="submit" disabled={loading}>
          {loading ? 'Guardando...' : 'Guardar contraseña'}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleLogin} className="auth-card">
      <span className="auth-subtitle">THE PROMISE</span>
      <h1 className="auth-title">Christmas Night</h1>
      <input
        type="email"
        placeholder="Correo electrónico"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
      />
      <input
        type="password"
        placeholder="Contraseña"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />
      {error && <p style={{ color: 'var(--color-hope-red)', fontSize: '0.9rem' }}>{error}</p>}
      <button type="submit" disabled={loading}>
        {loading ? 'Ingresando...' : 'Iniciar sesión'}
      </button>
    </form>
  );
}