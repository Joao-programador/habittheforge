import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsProvider } from "@/context/SettingsContext";
import { AntiHabitsProvider } from "@/context/AntiHabitsContext";
import { AntiHabitsModal } from "@/components/AntiHabitsModal";
import { AuthProvider, ProtectedRoute } from "@/hooks/useAuth";
import { useIsMobile } from "@/hooks/use-mobile";
import Dashboard from "./pages/Dashboard";
import Habits from "./pages/Habits";
import Settings from "./pages/Settings";
import Achievements from "./pages/Achievements";
import Planner from "./pages/Planner";
import Todos from "./pages/Todos";
import Journal from "./pages/Journal";
import Auth from "./pages/Auth";
import NotFound from "./pages/NotFound";

const Reading = lazy(() => import("./pages/Reading"));

const queryClient = new QueryClient();

const protectedRoutes = [
  { path: "/", element: <Dashboard /> },
  { path: "/habits", element: <Habits /> },
  { path: "/planner", element: <Planner /> },
  { path: "/todos", element: <Todos /> },
  { path: "/journal", element: <Journal /> },
  {
    path: "/reading",
    element: (
      <Suspense fallback={<div className="min-h-screen bg-background" />}>
        <Reading />
      </Suspense>
    ),
  },
  { path: "/achievements", element: <Achievements /> },
  { path: "/settings", element: <Settings /> },
];

const App = () => {
  const isMobile = useIsMobile();
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <SettingsProvider>
            <AntiHabitsProvider>
              <TooltipProvider>
                <Toaster />
                <Sonner
                  position={isMobile ? "top-center" : "top-right"}
                  offset={isMobile ? 14 : undefined}
                  richColors
                />
                <AntiHabitsModal />
                <Routes>
                  <Route path="/auth" element={<Auth />} />
                  {protectedRoutes.map((r) => (
                    <Route
                      key={r.path}
                      path={r.path}
                      element={<ProtectedRoute>{r.element}</ProtectedRoute>}
                    />
                  ))}
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </TooltipProvider>
            </AntiHabitsProvider>
          </SettingsProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
};

export default App;
