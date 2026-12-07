import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import { auth } from "./lib/api";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Assistant from "./pages/Assistant";
import Inbox from "./pages/Inbox";
import Orders from "./pages/Orders";
import Invoices from "./pages/Invoices";
import InvoicePrint from "./pages/InvoicePrint";
import Products from "./pages/Products";
import Customers from "./pages/Customers";
import Settings from "./pages/Settings";
import Landing from "./pages/Landing";
import DemoPhone from "./pages/DemoPhone";
import Integrations from "./pages/Integrations";
import Billing from "./pages/Billing";

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

/** Signed-in users get the app; visitors see the marketing site at "/" and are sent to sign-in elsewhere. */
function Protected({ children }: { children: React.ReactElement }) {
  const { pathname } = useLocation();
  if (auth.token) return children;
  return pathname === "/" ? <Landing /> : <Navigate to="/login" replace />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login mode="login" />} />
          <Route path="/signup" element={<Login mode="register" />} />
          <Route path="/invoices/:id/print" element={<Protected><InvoicePrint /></Protected>} />
          <Route element={<Protected><Layout /></Protected>}>
            <Route index element={<Dashboard />} />
            <Route path="assistant" element={<Assistant />} />
            <Route path="inbox" element={<Inbox />} />
            <Route path="orders" element={<Orders />} />
            <Route path="orders/:id" element={<Orders />} />
            <Route path="invoices" element={<Invoices />} />
            <Route path="products" element={<Products />} />
            <Route path="customers" element={<Customers />} />
            <Route path="settings" element={<Settings />} />
            <Route path="demo-phone" element={<DemoPhone />} />
            <Route path="integrations" element={<Integrations />} />
            <Route path="billing" element={<Billing />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
