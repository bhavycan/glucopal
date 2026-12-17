import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Placeholder from './pages/Placeholder.jsx';

function RequireAuth({ children }) {
  const { user } = useAuth();
  return user ? children : <Navigate to="/login" replace />;
}

export default function App({ pages = {} }) {
  const page = (name, title) => pages[name] || <Placeholder title={title} text="Coming soon" />;
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route path="/today" element={page('today', 'Today')} />
        <Route path="/meds" element={page('meds', 'Medicines')} />
        <Route path="/checkin" element={page('checkin', 'Check-in')} />
        <Route path="/history" element={page('history', 'History')} />
        <Route path="/ai-lab" element={page('aiLab', 'AI Lab')} />
        <Route path="/scan" element={page('scan', 'Scan pill')} />
        <Route path="/twin" element={page('twin', 'Digital twin')} />
        <Route path="/meal" element={page('meal', 'Snap your meal')} />
        <Route path="/report" element={page('report', 'Doctor report')} />
      </Route>
      <Route path="*" element={<Navigate to="/today" replace />} />
    </Routes>
  );
}
