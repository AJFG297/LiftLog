import { NativeModule, requireOptionalNativeModule } from 'expo';
import { AppIconKey, DEFAULT_APP_ICON, isAppIconKey } from '@/models/app-icon';

declare class ForzaAppIconNativeModule extends NativeModule {
  isSupported(): boolean;
  getIcon(): string;
  setIcon(key: AppIconKey): Promise<boolean>;
}

// Optional: web, tests and binaries built before the module existed have no ForzaAppIcon, and then the
// app icon picker is simply hidden.
const module = requireOptionalNativeModule<ForzaAppIconNativeModule>('ForzaAppIcon');

export function isAppIconSupported(): boolean {
  return module?.isSupported() ?? false;
}

export function getNativeAppIcon(): AppIconKey {
  const icon = module?.getIcon();
  return isAppIconKey(icon) ? icon : DEFAULT_APP_ICON;
}

export async function setNativeAppIcon(icon: AppIconKey): Promise<boolean> {
  if (!module) {
    return false;
  }
  return module.setIcon(icon);
}
