import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nexuscrm.saas',
  appName: 'NexusCRM Cloud',
  webDir: 'dist/public',
  server: {
    url: 'https://eunomiape.tech',
    androidScheme: 'https',
    cleartext: true,
    allowNavigation: ['eunomiape.tech', '*.eunomiape.tech', '*'],
  },
  android: {
    allowMixedContent: true,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    appendUserAgent: 'NexusCRM-Android-APK',
  },
};

export default config;
