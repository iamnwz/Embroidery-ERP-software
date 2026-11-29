import { HashRouter, Route, Routes, Navigate } from 'react-router-dom';
import { Layout } from './components/layout/Layout';
import { ToastHost } from './components/ui/toast';
import { ConfirmHost } from './components/ui';
import { AuthGate } from './components/AuthGate';
import Dashboard from './pages/Dashboard';
import InventoryPage from './pages/InventoryPage';
import StockMovesPage from './pages/StockMovesPage';
import CompaniesPage from './pages/CompaniesPage';
import RatesPage from './pages/RatesPage';
import OrdersPage from './pages/OrdersPage';
import ProductionPage from './pages/ProductionPage';
import CustomersPage from './pages/CustomersPage';
import EmployeesPage from './pages/EmployeesPage';
import ExpensesPage from './pages/ExpensesPage';
import ProfitPage from './pages/ProfitPage';
import ReportsPage from './pages/ReportsPage';
import SettingsPage from './pages/SettingsPage';

// Stock management version. The earlier modules (orders, customers, production, employees,
// salaries, expenses) are not part of this version; their code is in git history (commit 92bd191)
// and their database tables are kept unchanged.
export default function App() {
  return (
    <HashRouter>
      <AuthGate>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/stock" element={<StockMovesPage />} />
            <Route path="/stock-in" element={<Navigate to="/stock?view=in" replace />} />
            <Route path="/stock-out" element={<Navigate to="/stock?view=out" replace />} />
            <Route path="/companies" element={<CompaniesPage />} />
            <Route path="/rates" element={<RatesPage />} />
            <Route path="/machines" element={<Navigate to="/expenses?machine=all" replace />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/production" element={<ProductionPage />} />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/employees" element={<EmployeesPage />} />
            <Route path="/expenses" element={<ExpensesPage />} />
            <Route path="/profit" element={<ProfitPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AuthGate>
      <ToastHost />
      <ConfirmHost />
    </HashRouter>
  );
}
