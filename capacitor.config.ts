import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nightcookie3954.cadence',
  appName: 'Cadence',
  webDir: 'dist',
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_cadence',
      iconColor: '#e2663c',
    },
  },
};

export default config;
