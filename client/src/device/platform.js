// Web or Android app? Everything that behaves differently inside the Capacitor app asks here.
import { Capacitor } from '@capacitor/core';

export const isNative = () => Capacitor.isNativePlatform();
