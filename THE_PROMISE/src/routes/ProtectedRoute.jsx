import { Navigate } from 'react-router-dom';

export default function ProtectedRoute({ user, profile, allowedRole, children }) {
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRole && profile?.role !== allowedRole) {
    const fallback = profile?.role === 'admin' ? '/admin' : '/guest';
    return <Navigate to={fallback} replace />;
  }

  return children;
}