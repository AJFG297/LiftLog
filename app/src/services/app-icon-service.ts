import { AppIconKey } from '@/models/app-icon';
import { getNativeAppIcon, isAppIconSupported, setNativeAppIcon } from '~/modules/native-lib/src/ForzaAppIconModule';

/**
 * The launcher icon the OS shows. It is the source of truth for the `appIcon` setting, which is never
 * written to preferences: a reinstall resets the icon, and the setting follows.
 */
export class AppIconService {
  isSupported(): boolean {
    return isAppIconSupported();
  }

  getIcon(): AppIconKey {
    return getNativeAppIcon();
  }

  /** Resolves `false` when the platform declined the change. */
  setIcon(icon: AppIconKey): Promise<boolean> {
    return setNativeAppIcon(icon);
  }
}
