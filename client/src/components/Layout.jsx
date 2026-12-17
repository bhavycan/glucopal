import { NavLink, Outlet } from 'react-router-dom';
import { TodayIcon, PillIcon, CheckinIcon, HistoryIcon, BrainIcon } from './Icons.jsx';
import Assistant from './Assistant.jsx';

export const DISCLAIMER = 'GlucoPal is a study project, not medical advice. Always follow your doctor.';

export function Footer() {
  return <p className="footer-note">{DISCLAIMER}</p>;
}

const TABS = [
  ['/today', 'Today', TodayIcon],
  ['/meds', 'Meds', PillIcon],
  ['/checkin', 'Check-in', CheckinIcon],
  ['/history', 'History', HistoryIcon],
  ['/ai-lab', 'AI Lab', BrainIcon],
];

export default function Layout() {
  return (
    <div className="app">
      <Outlet />
      <Footer />
      <Assistant />
      <nav className="tabbar" aria-label="Main">
        {TABS.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : undefined)}>
            <Icon />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
