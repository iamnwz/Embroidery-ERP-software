import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { PageFade, spring } from '../ui/motion';
import { BrandMark } from '../Brand';
import { Home, Boxes, ArrowLeftRight, Building2, Tags, TrendingUp, FileText, Settings, Menu, FileSpreadsheet, LogOut, ClipboardList, Factory, Users, HardHat, Receipt, LayoutGrid } from 'lucide-react';
import { useStore } from '../../store/store';
import { GlobalSearch } from '../GlobalSearch';
import { YearExportModal } from '../YearExport';
import { supabase } from '../../lib/supabase';
import { flush, hasUnsaved, useSaveStatus } from '../../store/cloud';
import { confirmAction } from '../ui';

/** Small "All saved / Saving… / Not saved" line in the sidebar */
function SaveStatus() {
  const { state, pending, message } = useSaveStatus();
  if (state === 'error')
    return (
      <span className="save-status err" title={message}>
        ● Not saved — retrying{pending ? ` (${pending})` : ''}
      </span>
    );
  if (state === 'saving') return <span className="save-status busy">● Saving…</span>;
  return <span className="save-status ok">● All changes saved</span>;
}

async function logOut() {
  if (hasUnsaved()) {
    const ok = await flush();
    if (!ok && !(await confirmAction('Some changes are not saved yet (no internet?). Log out anyway and lose them?', 'Log out'))) return;
  }
  await supabase?.auth.signOut();
}

export const NAV = [
  { to: '/', label: 'Dashboard', icon: Home },
  { to: '/inventory', label: 'Inventory', icon: Boxes },
  { to: '/stock', label: 'Stock', icon: ArrowLeftRight },
  { to: '/companies', label: 'Companies', icon: Building2 },
  { to: '/rates', label: 'Rate List', icon: Tags },
  { to: '/orders', label: 'Orders', icon: ClipboardList, section: 'Orders' },
  { to: '/production', label: 'Production', icon: Factory },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/employees', label: 'Staff & pay', icon: HardHat, section: 'Staff' },
  { to: '/expenses', label: 'Expenses', icon: Receipt, section: 'Money' },
  { to: '/profit', label: 'Monthly Profit', icon: TrendingUp },
  { to: '/reports', label: 'Reports', icon: FileText, section: ' ' },
];

/** Phones: the screens used every day, one tap away at the bottom of the screen */
const TABS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/inventory', label: 'Inventory', icon: Boxes },
  { to: '/stock', label: 'Stock', icon: ArrowLeftRight },
  { to: '/orders', label: 'Orders', icon: ClipboardList },
  { to: '/employees', label: 'Staff', icon: HardHat },
];

function BottomNav({ onMore, moreActive }: { onMore: () => void; moreActive: boolean }) {
  return (
    <nav className="bottom-nav" aria-label="Main">
      {TABS.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon size={21} strokeWidth={1.9} />
          <span>{label}</span>
        </NavLink>
      ))}
      <button type="button" className={moreActive ? 'active' : ''} onClick={onMore}>
        <LayoutGrid size={21} strokeWidth={1.9} />
        <span>More</span>
      </button>
    </nav>
  );
}

export function Layout() {
  const factoryName = useStore((s) => s.settings.factoryName);
  const [open, setOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const current = [...NAV, { to: '/settings', label: 'Settings' }].find((i) => (i.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(i.to)));
  const name = factoryName || 'Embroidery Factory';
  const reduce = useReducedMotion();
  const inTabs = TABS.some((t) => (t.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(t.to)));

  return (
    <div className={`app ${open ? 'nav-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <BrandMark size={34} />
          <div>
            <strong>{name}</strong>
            <span>Stock, orders & staff</span>
          </div>
        </div>
        <GlobalSearch />
        <nav className="nav">
          {NAV.map(({ to, label, icon: Icon, section }) => (
            <div key={to} className="nav-entry">
              {section && <div className="nav-section">{section.trim()}</div>}
              <NavLink to={to} end={to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
                {({ isActive }) => (
                  <>
                    {isActive && <motion.span className="nav-pill" layoutId="nav-pill" transition={reduce ? { duration: 0 } : spring} aria-hidden />}
                    <Icon size={18} strokeWidth={1.8} />
                    <span className="nav-label">{label}</span>
                  </>
                )}
              </NavLink>
            </div>
          ))}
        </nav>
        <div className="nav-foot">
          <button className="nav-item nav-export" onClick={() => setExportOpen(true)}>
            <FileSpreadsheet size={17} strokeWidth={1.8} />
            Yearly Excel
          </button>
          <NavLink to="/settings" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
            <Settings size={16} strokeWidth={1.8} />
            Settings & backup
          </NavLink>
          <div className="save-row">
            <SaveStatus />
            <button className="link-btn small" onClick={logOut} title="Log out">
              <LogOut size={14} /> Log out
            </button>
          </div>
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />
      <div className="main">
        <header className="topbar">
          <button className="icon-btn" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu size={20} />
          </button>
          <strong>{current?.label}</strong>
        </header>
        <main className="content">
          <PageFade id={loc.pathname}>
            <Outlet />
          </PageFade>
        </main>
      </div>
      <BottomNav onMore={() => setOpen(true)} moreActive={!inTabs} />
      {exportOpen && <YearExportModal onClose={() => setExportOpen(false)} />}
    </div>
  );
}
