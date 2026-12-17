import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { AuthProvider } from './auth/AuthContext.jsx';
import App from './App.jsx';
import Today from './pages/Today.jsx';
import Meds from './pages/Meds.jsx';
import Checkin from './pages/Checkin.jsx';
import History from './pages/History.jsx';
import AiLab from './pages/AiLab.jsx';
import ScanPill from './pages/ScanPill.jsx';
import DigitalTwin from './pages/DigitalTwin.jsx';
import MealSnap from './pages/MealSnap.jsx';
import DoctorReport from './pages/DoctorReport.jsx';
import './theme.css';

import { isNative } from './device/platform.js';
import { initNativeNotifications } from './device/notifications.js';

if (isNative()) {
  // Android app: no service worker; reminders are local notifications that open the dose.
  initNativeNotifications((doseId) => {
    window.history.pushState({}, '', `/today?dose=${doseId}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }).catch(() => {});
} else {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App pages={{ today: <Today />, meds: <Meds />, checkin: <Checkin />, history: <History />, aiLab: <AiLab />, scan: <ScanPill />, twin: <DigitalTwin />, meal: <MealSnap />, report: <DoctorReport /> }} />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
