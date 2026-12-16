import { useEffect, useState, useCallback } from 'react';
import { supabase } from './services/supabase';
import AppRouter from './routes/AppRouter';

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadUserAndProfile = useCallback(async (currentSession) => {
    setSession(currentSession);

    if (!currentSession?.user) {
      setProfile(null);
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', currentSession.user.id)
      .single();

    if (!error) {
      setProfile(data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      loadUserAndProfile(initialSession);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      loadUserAndProfile(nextSession);
    });

    return () => subscription.unsubscribe();
  }, [loadUserAndProfile]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
  };

  if (loading) {
    return <div style={{ padding: '2rem', textAlign: 'center' }}>Cargando...</div>;
  }

  return (
    <AppRouter
      session={session}
      profile={profile}
      onAuthChange={async () => {
        const { data: { session: freshSession } } = await supabase.auth.getSession();
        await loadUserAndProfile(freshSession);
      }}
      onLogout={handleLogout}
    />
  );
}