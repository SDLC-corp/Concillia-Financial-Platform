import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, Link } from 'react-router-dom';
import { AppProvider, useApp } from './app-context.jsx';
import Layout from './components/Layout.jsx';
import { Loading, Empty } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Close from './pages/Close.jsx';
import Reconciliations from './pages/Reconciliations.jsx';
import ReconDetail from './pages/ReconDetail.jsx';
import Matching from './pages/Matching.jsx';
import Journals from './pages/Journals.jsx';
import JournalForm from './pages/JournalForm.jsx';
import JournalDetail from './pages/JournalDetail.jsx';
import AuditTrail from './pages/AuditTrail.jsx';
import Admin from './pages/Admin.jsx';
import './styles.css';

function Protected({ children }) {
  const { user, meta, booting } = useApp();
  if (booting) return <div className="boot"><Loading label="Starting Concillia…" /></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (!meta) return <div className="boot"><Loading /></div>;
  return children;
}

const NotFound = () => (
  <Empty icon="alert" title="Page not found">
    <Link to="/">Back to the dashboard</Link>
  </Empty>
);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            element={
              <Protected>
                <Layout />
              </Protected>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="close" element={<Close />} />
            <Route path="recons" element={<Reconciliations />} />
            <Route path="recons/:id" element={<ReconDetail />} />
            <Route path="matching" element={<Matching />} />
            <Route path="matching/:accountId" element={<Matching />} />
            <Route path="journals" element={<Journals />} />
            <Route path="journals/new" element={<JournalForm />} />
            <Route path="journals/:id" element={<JournalDetail />} />
            <Route path="journals/:id/edit" element={<JournalForm />} />
            <Route path="audit" element={<AuditTrail />} />
            <Route path="admin" element={<Admin />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </AppProvider>
    </BrowserRouter>
  </StrictMode>,
);
