import Administration from './pages/Administration';
import VerifyApproval from './pages/VerifyApproval';
import Gallery from './pages/Gallery';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import Overview from './pages/Overview';
import Layout, { SettingsPage } from './components/Layout';
import { Loading } from './components/ui';
import AthleteProfile from './pages/AthleteProfile';
import CompetitionDetail from './pages/CompetitionDetail';
import CompetitionNew from './pages/CompetitionNew';
import Competitions from './pages/Competitions';
import GymAthlete from './pages/GymAthlete';
import GymExercises from './pages/GymExercises';
import GymHome from './pages/GymHome';
import GymPlanForm from './pages/GymPlanForm';
import GymSession from './pages/GymSession';
import MyGym from './pages/MyGym';
import Intelligence from './pages/Intelligence';
import ApplicationDetail from './pages/ApplicationDetail';
import ApplicationNew from './pages/ApplicationNew';
import ApplicationsList from './pages/ApplicationsList';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Recovery from './pages/Recovery';
import Analytics from './pages/Analytics';
import Reports from './pages/Reports';
import MySports from './pages/MySports';
import SessionDetail from './pages/SessionDetail';
import SessionNew from './pages/SessionNew';
import SportDetail from './pages/SportDetail';
import SportsList from './pages/SportsList';
import Notifications from './pages/Notifications';

function RequireAuth() {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <Outlet />;
}

function DepartmentOverview() {
  const { user } = useAuth();
  return user?.role === 'DIRECTOR' || user?.role === 'HOD' ? <Overview /> : <Navigate to="/" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/verify" element={<VerifyApproval />} />
      <Route path="/login" element={<Login />} />
      <Route path="/forgot-password" element={<Recovery />} />
      <Route path="/reset-password" element={<Recovery />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="admin/:section" element={<Administration />} />
          <Route path="applications" element={<ApplicationsList />} />
          <Route path="applications/new" element={<ApplicationNew />} />
          <Route path="applications/:id" element={<ApplicationDetail />} />
          <Route path="my-sports" element={<MySports />} />
          <Route path="sports" element={<SportsList />} />
          <Route path="sports/:id" element={<SportDetail />} />
          <Route path="sessions/new" element={<SessionNew />} />
          <Route path="sessions/:id" element={<SessionDetail />} />
          <Route path="gallery" element={<Gallery />} />
          <Route path="competitions" element={<Competitions />} />
          <Route path="competitions/new" element={<CompetitionNew />} />
          <Route path="competitions/:id" element={<CompetitionDetail />} />
          <Route path="intelligence" element={<Intelligence />} />
          <Route path="intelligence/athletes/:id" element={<AthleteProfile />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="overview" element={<DepartmentOverview />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="reports" element={<Reports />} />
          <Route path="my-gym" element={<MyGym />} />
          <Route path="gym" element={<GymHome />} />
          <Route path="gym/exercises" element={<GymExercises />} />
          <Route path="gym/athletes/:id" element={<GymAthlete />} />
          <Route path="gym/plans/new" element={<GymPlanForm />} />
          <Route path="gym/plans/:id/edit" element={<GymPlanForm />} />
          <Route path="gym/sessions/:id" element={<GymSession />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
