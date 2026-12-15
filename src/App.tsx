import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BrandingProvider } from './context/BrandingContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppShell } from './components/Layout/AppShell';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { UsersClassesPage } from './pages/UsersClassesPage';
import { QuestionBankPage } from './pages/QuestionBankPage';
import { DocxImportPage } from './pages/DocxImportPage';
import { ExamBuilderPage } from './pages/ExamBuilderPage';
import { ExamListPage } from './pages/ExamListPage';
import { ExamRoomPage } from './pages/ExamRoomPage';
import { GradingResultsPage } from './pages/GradingResultsPage';
import { ProctorDashboardPage } from './pages/ProctorDashboardPage';
import { AnnouncementsPage } from './pages/AnnouncementsPage';
import { ReportsBackupPage } from './pages/ReportsBackupPage';
import { SettingsPage } from './pages/SettingsPage';
import { ExamCardsPage } from './pages/ExamCardsPage';
import type { UserRole } from './types';

function ProtectedRoute({
  children,
  allowedRoles,
  withShell = true,
}: {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
  withShell?: boolean;
}) {
  const { firebaseUser, profile, authReady } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <p className="text-sm text-slate-500">Memuat sesi aplikasi...</p>
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    return <Navigate to="/" replace />;
  }

  return withShell ? <AppShell>{children}</AppShell> : <>{children}</>;
}

function PublicLoginRoute() {
  const { firebaseUser, profile, authReady } = useAuth();
  if (authReady && firebaseUser && profile) {
    return <Navigate to="/" replace />;
  }
  return <LoginPage />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <BrandingProvider>
            <AuthProvider>
              <BrowserRouter>
                <Routes>
                  <Route path="/login" element={<PublicLoginRoute />} />

                  <Route
                    path="/"
                    element={
                      <ProtectedRoute>
                        <DashboardPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/exams"
                    element={
                      <ProtectedRoute allowedRoles={['super_admin', 'admin', 'guru', 'peserta']}>
                        <ExamListPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/exam-room/:examId"
                    element={
                      <ProtectedRoute
                        allowedRoles={['super_admin', 'admin', 'guru', 'peserta']}
                        withShell={false}
                      >
                        <ExamRoomPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/question-bank"
                    element={
                      <ProtectedRoute allowedRoles={['super_admin', 'admin', 'guru']}>
                        <QuestionBankPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/import-docx"
                    element={
                      <ProtectedRoute allowedRoles={['super_admin', 'admin', 'guru']}>
                        <DocxImportPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/exam-builder"
                    element={
                      <ProtectedRoute allowedRoles={['super_admin', 'admin', 'guru']}>
                        <ExamBuilderPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/proctor"
                    element={
                      <ProtectedRoute allowedRoles={['super_admin', 'admin', 'pengawas']}>
                        <ProctorDashboardPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/exam-cards"
                    element={
                      <ProtectedRoute
                        allowedRoles={['super_admin', 'admin', 'guru', 'pengawas', 'peserta']}
                      >
                        <ExamCardsPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/grading"
                    element={
                      <ProtectedRoute allowedRoles={['super_admin', 'admin', 'guru', 'peserta']}>
                        <GradingResultsPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/users"
                    element={
                      <ProtectedRoute allowedRoles={['super_admin', 'admin']}>
                        <UsersClassesPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/announcements"
                    element={
                      <ProtectedRoute>
                        <AnnouncementsPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/reports"
                    element={
                      <ProtectedRoute allowedRoles={['super_admin', 'admin', 'guru']}>
                        <ReportsBackupPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/settings"
                    element={
                      <ProtectedRoute allowedRoles={['super_admin']}>
                        <SettingsPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </BrowserRouter>
            </AuthProvider>
          </BrandingProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
