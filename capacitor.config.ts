import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.slipnote.app',
  appName: 'ช่วยจด',
  webDir: 'dist',
  android: {
    backgroundColor: '#111211',
    allowMixedContent: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#111211',
    },
  },
};

export default config;
