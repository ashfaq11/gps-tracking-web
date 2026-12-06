import { Routes } from '@angular/router';

import { adminGuard, authGuard, featureGuard, geofenceGuard, guestGuard } from './core/auth.guard';

/**
 * Feature screens are lazy: the map pulls in Leaflet, which is most of the
 * bundle, and someone who only reads the device list should not pay for it.
 */
export const routes: Routes = [
  {
    path: 'track/:code',
    title: 'Track - GPS Tracking',
    loadComponent: () => import('./features/track/track').then((m) => m.Track),
  },
  // Public: no sign-in needed (Play Store and the DPDP Act ask for these to be reachable by anyone).
  ...(['privacy', 'terms'] as const).map((kind) => ({
    path: kind,
    data: { kind },
    title: `${kind === 'privacy' ? 'Privacy Policy' : 'Terms of Service'} - GPS Tracking`,
    loadComponent: () => import('./features/legal/legal').then((m) => m.Legal),
  })),
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Sign in - GPS Tracking',
    loadComponent: () => import('./features/login/login').then((m) => m.Login),
  },
  {
    path: 'signup',
    canActivate: [guestGuard],
    title: 'Sign up - GPS Tracking',
    loadComponent: () => import('./features/signup/signup').then((m) => m.Signup),
  },
  {
    path: '',
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        title: 'Dashboard - GPS Tracking',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'map',
        title: 'Live map - GPS Tracking',
        loadComponent: () => import('./features/live-map/live-map').then((m) => m.LiveMap),
      },
      {
        path: 'devices',
        title: 'Devices - GPS Tracking',
        loadComponent: () => import('./features/devices/devices').then((m) => m.Devices),
      },
      {
        path: 'history',
        canActivate: [featureGuard('history')],
        title: 'History - GPS Tracking',
        loadComponent: () => import('./features/history/history').then((m) => m.History),
      },
      {
        path: 'reports',
        loadComponent: () =>
          import('./features/reports/reports-page').then((m) => m.ReportsPage),
        title: 'Reports - GPS Tracking',
      },
      {
        path: 'position-storage',
        canActivate: [adminGuard],
        title: 'Daily Position Storage - GPS Tracking',
        loadComponent: () => import('./features/position-storage/position-storage').then((m) => m.PositionStorage),
      },
      {
        path: 'notifications',
        title: 'Notifications - GPS Tracking',
        loadComponent: () =>
          import('./features/notifications/notifications').then((m) => m.Notifications),
      },
      {
        path: 'geofences',
        canActivate: [geofenceGuard],
        title: 'Geofence report - GPS Tracking',
        loadComponent: () =>
          import('./features/geofence-report/geofence-report-page').then((m) => m.GeofenceReportPage),
      },
      {
        path: 'users',
        canActivate: [adminGuard],
        title: 'Users - GPS Tracking',
        loadComponent: () => import('./features/users/users').then((m) => m.Users),
      },
      {
        path: 'trackers',
        canActivate: [adminGuard],
        title: 'Trackers - GPS Tracking',
        loadComponent: () => import('./features/trackers/trackers').then((m) => m.Trackers),
      },
      {
        path: 'logs',
        canActivate: [adminGuard],
        title: 'Server logs - GPS Tracking',
        loadComponent: () => import('./features/logs/logs').then((m) => m.Logs),
      },
      {
        path: 'system',
        canActivate: [adminGuard],
        title: 'System health - GPS Tracking',
        loadComponent: () => import('./features/system/system-health').then((m) => m.SystemHealthPage),
      },
      {
        path: 'security',
        canActivate: [adminGuard],
        title: 'Security overview - GPS Tracking',
        loadComponent: () => import('./features/security/security-dashboard').then((m) => m.SecurityDashboard),
      },
      {
        path: 'audit',
        canActivate: [adminGuard],
        title: 'Audit log - GPS Tracking',
        loadComponent: () => import('./features/audit/audit-log').then((m) => m.AuditLog),
      },
      {
        path: 'crashes',
        canActivate: [adminGuard],
        title: 'App crashes - GPS Tracking',
        loadComponent: () => import('./features/crashes/crashes-page').then((m) => m.CrashesPage),
      },
      {
        path: 'renewals',
        canActivate: [adminGuard],
        title: 'Renewals - GPS Tracking',
        loadComponent: () => import('./features/renewals/renewals').then((m) => m.Renewals),
      },
      {
        path: 'support',
        title: 'Support - GPS Tracking',
        loadComponent: () => import('./features/support/support-page').then((m) => m.SupportPage),
      },
      {
        path: 'attention',
        canActivate: [adminGuard],
        title: 'Trackers needing attention - GPS Tracking',
        loadComponent: () => import('./features/attention/attention').then((m) => m.Attention),
      },
      {
        path: 'archive-vehicles',
        canActivate: [adminGuard],
        title: 'Archive vehicles - GPS Tracking',
        loadComponent: () =>
          import('./features/archive/archive-vehicles').then((m) => m.ArchiveVehicles),
      },
      {
        path: 'tracker-rate',
        canActivate: [adminGuard],
        title: 'Tracker report rate - GPS Tracking',
        loadComponent: () => import('./features/tracker-rate/tracker-rate').then((m) => m.TrackerRate),
      },
      {
        path: 'announcements',
        canActivate: [adminGuard],
        title: 'Announcements - GPS Tracking',
        loadComponent: () =>
          import('./features/announcements/announcements').then((m) => m.Announcements),
      },
      {
        path: 'engine-log',
        canActivate: [adminGuard],
        title: 'Engine log - GPS Tracking',
        loadComponent: () => import('./features/engine-log/engine-log').then((m) => m.EngineLog),
      },
      {
        path: 'order',
        canActivate: [featureGuard('shop')],
        title: 'Order a tracker - GPS Tracking',
        loadComponent: () => import('./features/shop/order-page').then((m) => m.OrderPage),
      },
      {
        path: 'orders',
        canActivate: [adminGuard],
        title: 'Orders - GPS Tracking',
        loadComponent: () => import('./features/shop/orders-admin').then((m) => m.OrdersAdmin),
      },
      {
        path: 'saved-places',
        title: 'Saved places - GPS Tracking',
        loadComponent: () =>
          import('./features/saved-places/saved-places-page').then((m) => m.SavedPlacesPage),
      },
      {
        path: 'settings',
        title: 'Settings - GPS Tracking',
        loadComponent: () => import('./features/settings/settings').then((m) => m.Settings),
      },
      {
        path: 'devices/:deviceId',
        title: 'Device - GPS Tracking',
        loadComponent: () =>
          import('./features/device-detail/device-detail').then((m) => m.DeviceDetail),
      },
    ],
  },
  {
    path: '**',
    title: 'Not found - GPS Tracking',
    loadComponent: () => import('./features/not-found/not-found').then((m) => m.NotFound),
  },
];
